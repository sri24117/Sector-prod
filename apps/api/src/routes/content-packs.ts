import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { withContentPacks, type PackRepository } from "@sector/db";
import {
  PACK_SLOTS,
  canonical,
  realDate,
  briefBlockers,
  manifestBlockers,
  type PackBrief,
  type PackFile,
  type DeliveryMode,
} from "@sector/shared/content-packs";
import {
  CONTENT_ALLOWANCE,
  monthStartIst,
  normalizePlan,
} from "@sector/shared/plans";
import { authenticate, requireRole } from "../auth/middleware.js";
import { requireFeature } from "../auth/plan.js";
import {
  PackError,
  packPilot,
  fingerprint,
  loadPack,
  findItem,
  assertActive,
  expectRevision,
  sourceFingerprint,
  itemState,
  packView,
} from "../lib/content-packs.js";

const text = z.string().trim().max(2000);
const revision = z.number().int().positive();
const date = z.string().refine(realDate, "Use a real YYYY-MM-DD date.");
const mode = z.enum(["scripts_only", "concierge_rendered"]);
const role = z.enum(["image", "caption", "video", "transcript", "text", "pdf"]);
const requirements = z
  .array(z.object({ role, count: z.number().int().min(1).max(25) }).strict())
  .max(6)
  .refine(
    (rs) =>
      new Set(rs.map((r) => r.role)).size === rs.length &&
      rs.reduce((sum, r) => sum + r.count, 0) <= 25,
  );
const briefInput = z
  .object({
    objective: text.default(""),
    audience: text.default(""),
    language: z.string().trim().max(120).default(""),
    facts: z
      .array(
        z
          .object({
            text: text.min(1),
            source: text.min(1),
            from: date,
            to: date,
          })
          .strict()
          .refine(
            (f) => f.from <= f.to,
            "Reporting end must follow its start.",
          ),
      )
      .max(20)
      .default([]),
    scope: z
      .object({
        description: text,
        outputs: z
          .object({
            carousel_script: requirements.optional(),
            reel_script: requirements.optional(),
            impact_story: requirements.optional(),
            case_study: requirements.optional(),
          })
          .strict(),
      })
      .strict()
      .default({ description: "", outputs: {} }),
  })
  .strict();
const createInput = z
  .object({
    name: z.string().trim().min(3).max(120),
    period: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
      .refine((p) => Number(p.slice(0, 4)) >= 1900),
    templateKey: z.literal("seven_asset_v1"),
    deliveryMode: mode,
    brief: briefInput,
  })
  .strict();
const editInput = z
  .object({
    expectedRevision: revision,
    name: z.string().trim().min(3).max(120).optional(),
    brief: briefInput.optional(),
    deliveryMode: mode.optional(),
    applyBrandSnapshot: z.boolean().optional(),
    lifecycle: z.literal("archived").optional(),
  })
  .strict();
const itemInput = z
  .object({
    expectedItemRevision: revision,
    sourceAssetId: z.string().max(120).nullable().optional(),
    quotedBeneficiaryRefs: z
      .array(z.string().trim().min(2).max(200))
      .max(10)
      .optional(),
    assigneeUserId: z.string().max(120).nullable().optional(),
    dueDate: date.nullable().optional(),
  })
  .strict();
const draftInput = z
  .object({
    expectedItemRevision: revision,
    title: z.string().trim().min(3).max(120),
    body: z.string().trim().min(3).max(20000),
    facts: z.array(z.string().trim().min(1).max(1000)).min(1).max(20),
    beneficiaryRefs: z.array(z.string().trim().min(2).max(200)).max(10),
    noBeneficiaryIdentified: z.boolean().optional(),
  })
  .strict()
  .refine(
    (d) => d.beneficiaryRefs.length || d.noBeneficiaryIdentified === true,
    "Declare the people featured, or confirm nobody is identified.",
  );
const decision = z.enum(["approved", "changes_requested", "withdrawn"]);
const reviewInput = z
  .object({
    expectedBriefRevision: revision,
    expectedItemRevision: revision,
    expectedAssetRevision: revision,
    decision,
    note: text.optional(),
    attested: z.boolean().optional(),
    artifactVersionId: z.string().max(120).optional(),
  })
  .strict();
const briefReviewInput = z
  .object({
    expectedRevision: revision,
    expectedBriefRevision: revision,
    decision,
    note: text.optional(),
    attested: z.boolean().optional(),
  })
  .strict();
const fileInput = z
  .object({
    role,
    filename: z.string().trim().min(1).max(200),
    reportedMimeType: z.string().trim().min(3).max(120),
    reportedSha256: z.string().regex(/^[a-fA-F0-9]{64}$/),
    reportedDurationSeconds: z.number().positive().max(86400).optional(),
    reportedWidth: z.number().int().positive().max(20000).optional(),
    reportedHeight: z.number().int().positive().max(20000).optional(),
    restrictedReference: z.string().trim().min(3).max(2048),
  })
  .strict();
const artifactInput = z
  .object({
    expectedItemRevision: revision,
    sourceCopyReviewId: z.string().max(120),
    files: z
      .array(fileInput)
      .max(25)
      .refine(
        (files) =>
          new Set(files.map((f) => f.filename.toLowerCase())).size ===
            files.length &&
          new Set(
            files.map((f) => `${f.role}:${f.reportedSha256.toLowerCase()}`),
          ).size === files.length,
        "Each file entry must identify a distinct output; duplicated entries cannot satisfy output counts.",
      ),
    productionNote: text.optional(),
  })
  .strict();
const deliveryInput = z
  .object({
    deliveryKind: z.enum(["text", "files"]),
    materialReviewId: z.string().max(120),
    artifactVersionId: z.string().max(120).optional(),
    deliveredAt: z.string().datetime({ offset: true }),
    deliveryReference: z.string().trim().min(3).max(2048),
    supersedesId: z.string().max(120).optional(),
    correctionReason: text.min(3).optional(),
  })
  .strict();
const params = (req: FastifyRequest) =>
  req.params as { id: string; itemId: string };
function parse<S extends z.ZodTypeAny>(schema: S, value: unknown): z.output<S> {
  const p = schema.safeParse(value);
  if (!p.success)
    throw new PackError(
      400,
      "invalid_input",
      p.error.issues
        .map((i) => `${i.path.join(".") || "Input"}: ${i.message}`)
        .slice(0, 4)
        .join(" "),
    );
  return p.data;
}
function requireConcierge(organizationId: string, plan: string) {
  if (!packPilot(organizationId, plan).concierge)
    throw new PackError(
      403,
      "concierge_required",
      "Rendered packs require a separately enabled concierge pilot.",
    );
}

export async function registerContentPackRoutes(app: FastifyInstance) {
  const pilot = async (req: FastifyRequest, reply: FastifyReply) => {
    const available = await withContentPacks(
      req.auth!.organizationId,
      async (repo) =>
        packPilot(req.auth!.organizationId, (await repo.organization()).plan),
    );
    if (!available.enabled)
      return reply
        .status(403)
        .send({
          error: "pilot_required",
          message:
            "Monthly packs are an organization pilot. Ask your coordinator to enable access.",
        });
  };
  const read = [authenticate, requireFeature("content"), pilot];
  const write = [...read, requireRole(["owner", "staff"])];
  const owner = [...read, requireRole(["owner"])];
  const handle =
    (
      fn: (req: FastifyRequest, repo: PackRepository) => Promise<unknown>,
      status = 200,
    ) =>
    async (req: FastifyRequest, reply: FastifyReply) => {
      try {
        return reply
          .status(status)
          .send(
            await withContentPacks(req.auth!.organizationId, (repo) =>
              fn(req, repo),
            ),
          );
      } catch (e) {
        if (e instanceof PackError)
          return reply
            .status(e.statusCode)
            .send({ error: e.code, message: e.message });
        throw e;
      }
    };
  const once = async (
    req: FastifyRequest,
    repo: PackRepository,
    operation: string,
    action: () => Promise<{ id: string }>,
  ) => {
    const key = req.headers["idempotency-key"];
    if (typeof key !== "string" || key.length < 8 || key.length > 200)
      throw new PackError(
        400,
        "idempotency_required",
        "Supply an Idempotency-Key of 8–200 characters.",
      );
    const keyHash = fingerprint(key),
      bodyHash = fingerprint(req.body);
    const previous = await repo.receipt(operation, keyHash);
    if (previous) {
      if (previous.requestBodyHash !== bodyHash)
        throw new PackError(
          409,
          "idempotency_conflict",
          "This request key was already used for different input.",
        );
      return previous.resultIds;
    }
    const result = await action();
    await repo.saveReceipt({
      operation,
      requestKeyHash: keyHash,
      requestBodyHash: bodyHash,
      resultIds: result,
    });
    return result;
  };
  app.get(
    "/content-packs",
    { preHandler: read },
    handle(async (req, repo) => {
      const query = parse(
        z.object({ after: z.string().max(120).optional() }).strict(),
        req.query,
      );
      const groups = await repo.list(query.after),
        org = await repo.organization();
      const entries = [];
      for (const group of groups.slice(0, 20)) {
        const view = packView(
          await loadPack(repo, group.id),
          req.auth!.role === "viewer",
          packPilot(req.auth!.organizationId, org.plan).concierge,
        );
        entries.push({
          id: view.id,
          name: view.name,
          period: view.period,
          deliveryMode: view.deliveryMode,
          lifecycle: view.lifecycle,
          counters: view.counters,
        });
      }
      return {
        entries,
        nextCursor: groups.length > 20 ? groups[19]!.id : null,
      };
    }),
  );
  app.post(
    "/content-packs",
    { preHandler: write },
    handle(async (req, repo) => {
      const data = parse(createInput, req.body);
      if (data.deliveryMode === "concierge_rendered")
        requireConcierge(
          req.auth!.organizationId,
          (await repo.organization()).plan,
        );
      return once(req, repo, "pack:create", async () => {
        const brand = await repo.brand();
        const { objective, audience, ...brief } = data.brief;
        const group = await repo.createGroup({
          ...data,
          objective,
          audience,
          brief: {
            ...brief,
            brand: brand ? { voice: brand.voice, tokens: brand.tokens } : null,
          },
          createdBy: req.auth!.userId,
        });
        await repo.createItems(
          PACK_SLOTS.map((slot) => ({
            campaignGroupId: group.id,
            slotKey: slot.key,
            type: slot.type,
          })),
        );
        return { id: group.id };
      });
    }, 201),
  );
  app.get(
    "/content-packs/:id",
    { preHandler: read },
    handle(async (req, repo) => {
      const pack = await loadPack(repo, params(req).id),
        org = await repo.organization();
      const brand = await repo.brand();
      return {
        ...packView(
          pack,
          req.auth!.role === "viewer",
          packPilot(req.auth!.organizationId, org.plan).concierge,
        ),
        brandChanged:
          canonical(pack.brief.brand) !==
          canonical(
            brand ? { voice: brand.voice, tokens: brand.tokens } : null,
          ),
        members: req.auth!.role === "viewer" ? [] : await repo.members(),
      };
    }),
  );
  app.patch(
    "/content-packs/:id",
    { preHandler: write },
    handle(async (req, repo) => {
      const data = parse(editInput, req.body),
        pack = await loadPack(repo, params(req).id);
      assertActive(pack);
      expectRevision(pack.group.revision, data.expectedRevision);
      if (data.deliveryMode === "concierge_rendered")
        requireConcierge(
          req.auth!.organizationId,
          (await repo.organization()).plan,
        );
      const brief = data.brief
        ? { ...data.brief, brand: pack.brief.brand }
        : { ...pack.brief };
      if (data.applyBrandSnapshot) {
        const brand = await repo.brand();
        brief.brand = brand
          ? { voice: brand.voice, tokens: brand.tokens }
          : null;
      }
      const material =
        canonical(brief) !== canonical(pack.brief) ||
        (data.deliveryMode !== undefined &&
          data.deliveryMode !== pack.group.deliveryMode);
      const { objective, audience, ...stored } = brief;
      return repo.updateGroup(pack.group.id, {
        name: data.name ?? pack.group.name,
        objective,
        audience,
        brief: stored,
        deliveryMode: data.deliveryMode ?? pack.group.deliveryMode,
        lifecycle: data.lifecycle ?? pack.group.lifecycle,
        revision: pack.group.revision + 1,
        briefRevision: pack.group.briefRevision + Number(material),
      });
    }),
  );
  app.patch(
    "/content-packs/:id/items/:itemId",
    { preHandler: write },
    handle(async (req, repo) => {
      const data = parse(itemInput, req.body),
        pack = await loadPack(repo, params(req).id),
        item = findItem(pack, params(req).itemId);
      assertActive(pack);
      expectRevision(item.revision, data.expectedItemRevision);
      const sourceAssetId =
        data.sourceAssetId === undefined
          ? item.sourceAssetId
          : data.sourceAssetId;
      if (sourceAssetId) {
        const asset = (await repo.assets([sourceAssetId]))[0];
        if (!asset)
          throw new PackError(404, "not_found", "Source draft not found.");
        if (asset.kind !== PACK_SLOTS.find((s) => s.key === item.slotKey)!.kind)
          throw new PackError(
            400,
            "incompatible_source",
            "Choose a draft with the matching content kind.",
          );
        if (
          pack.items.some(
            (i) => i.id !== item.id && i.sourceAssetId === sourceAssetId,
          )
        )
          throw new PackError(
            409,
            "duplicate_source",
            "Each slot needs its own distinct source draft.",
          );
        const norm = (v: string) => v.trim().toLowerCase().replace(/\s+/g, " ");
        if (
          (data.quotedBeneficiaryRefs ?? item.quotedBeneficiaryRefs).some(
            (n) => !asset.beneficiaryRefs.map(norm).includes(norm(n)),
          )
        )
          throw new PackError(
            400,
            "invalid_quote_declaration",
            "Quote declarations must also appear in the source's beneficiary declarations.",
          );
      } else if (
        (data.quotedBeneficiaryRefs ?? item.quotedBeneficiaryRefs).length
      )
        throw new PackError(
          400,
          "invalid_quote_declaration",
          "Attach a source before declaring its quotes, or clear the quote declaration.",
        );
      if (
        data.assigneeUserId &&
        !(await repo.members()).some(
          (m) => m.userId === data.assigneeUserId && m.role !== "viewer",
        )
      )
        throw new PackError(
          404,
          "not_found",
          "Choose an active owner or staff member of this organization.",
        );
      const { expectedItemRevision: _, ...fields } = data;
      return repo.updateItem(item.id, {
        ...fields,
        revision: item.revision + 1,
      });
    }),
  );
  app.post(
    "/content-packs/:id/items/:itemId/draft",
    { preHandler: write },
    handle(async (req, repo) => {
      const data = parse(draftInput, req.body),
        { id, itemId } = params(req);
      return once(req, repo, `pack:${id}:${itemId}:draft`, async () => {
        const pack = await loadPack(repo, id),
          item = findItem(pack, itemId);
        assertActive(pack);
        expectRevision(item.revision, data.expectedItemRevision);
        if (item.sourceAssetId)
          throw new PackError(
            409,
            "source_exists",
            "This item already has a source. Edit or detach it first.",
          );
        const org = await repo.organization();
        const {
          expectedItemRevision: _,
          noBeneficiaryIdentified: _declaration,
          ...fields
        } = data;
        const asset = await repo.createAsset(
          {
            ...fields,
            kind: PACK_SLOTS.find((s) => s.key === item.slotKey)!.kind,
            createdBy: req.auth!.userId,
            status: "draft",
            model: "manual",
          },
          CONTENT_ALLOWANCE[normalizePlan(org.plan)],
          monthStartIst(),
        );
        if (!asset)
          throw new PackError(
            429,
            "content_allowance_reached",
            "Your monthly content allowance has been reached.",
          );
        await repo.updateItem(item.id, {
          sourceAssetId: asset.id,
          revision: item.revision + 1,
        });
        return { id: asset.id };
      });
    }, 201),
  );
  app.post(
    "/content-packs/:id/brief-reviews",
    { preHandler: owner },
    handle(async (req, repo) => {
      const data = parse(briefReviewInput, req.body),
        { id } = params(req);
      return once(req, repo, `pack:${id}:brief-review`, async () => {
        const pack = await loadPack(repo, id);
        assertActive(pack);
        expectRevision(pack.group.revision, data.expectedRevision);
        expectRevision(pack.group.briefRevision, data.expectedBriefRevision);
        if (data.decision === "approved") {
          const blockers = briefBlockers(
            pack.brief,
            pack.group.deliveryMode as DeliveryMode,
          );
          if (blockers.length || !data.attested)
            throw new PackError(
              409,
              "brief_incomplete",
              [
                ...blockers,
                ...(!data.attested
                  ? ["Confirm that you accept this brief and delivery scope."]
                  : []),
              ].join(" "),
            );
        }
        const r = await repo.createReview({
          campaignGroupId: id,
          stage: "brief",
          decision: data.decision,
          briefRevision: pack.group.briefRevision,
          snapshot: {
            brief: pack.brief,
            deliveryMode: pack.group.deliveryMode,
          },
          actorId: req.auth!.userId,
          note: data.note,
        });
        return { id: r.id };
      });
    }, 201),
  );
  for (const stage of ["copy", "final"] as const)
    app.post(
      `/content-packs/:id/items/:itemId/${stage}-reviews`,
      { preHandler: owner },
      handle(async (req, repo) => {
        const data = parse(reviewInput, req.body),
          { id, itemId } = params(req);
        return once(
          req,
          repo,
          `pack:${id}:${itemId}:${stage}-review`,
          async () => {
            const pack = await loadPack(repo, id),
              item = findItem(pack, itemId);
            assertActive(pack);
            const org = await repo.organization(),
              state = itemState(
                pack,
                item,
                packPilot(req.auth!.organizationId, org.plan).concierge,
              );
            expectRevision(
              pack.group.briefRevision,
              data.expectedBriefRevision,
            );
            expectRevision(item.revision, data.expectedItemRevision);
            expectRevision(state.asset?.revision, data.expectedAssetRevision);
            if (stage === "final") {
              requireConcierge(req.auth!.organizationId, org.plan);
              if (pack.group.deliveryMode !== "concierge_rendered")
                throw new PackError(
                  409,
                  "wrong_mode",
                  "Scripts-only packs do not approve finished files.",
                );
              if (
                !state.artifact ||
                state.artifact.id !== data.artifactVersionId
              )
                throw new PackError(
                  409,
                  "stale_revision",
                  "Review the latest manifest version.",
                );
            }
            if (data.decision === "approved") {
              const reasons =
                stage === "copy"
                  ? [
                      ...briefBlockers(
                        pack.brief,
                        pack.group.deliveryMode as DeliveryMode,
                      ),
                      ...(!state.briefAccepted
                        ? ["Accept the current brief first."]
                        : []),
                      ...state.consentReasons,
                    ]
                  : [
                      ...state.renderReadiness.reasons,
                      ...(!state.artifactCurrent
                        ? ["Files must reference the current accepted copy."]
                        : []),
                      ...manifestBlockers(
                        state.artifact!.files as unknown as PackFile[],
                        pack.brief.scope.outputs[
                          item.type as keyof typeof pack.brief.scope.outputs
                        ] ?? [],
                      ),
                    ];
              if (!data.attested)
                reasons.push(
                  stage === "copy"
                    ? "Confirm the facts and beneficiary/quote declarations have been checked."
                    : "Confirm you reviewed the external files against the accepted copy, with no undeclared people, unsupported figures, beneficiary photos, identifiable footage or voices.",
                );
              if (reasons.length)
                throw new PackError(409, "review_blocked", reasons.join(" "));
              if (stage === "copy") await repo.approveAsset(state.asset!.id);
            }
            const r = await repo.createReview({
              campaignGroupId: id,
              deliverableId: itemId,
              stage,
              decision: data.decision,
              briefRevision: pack.group.briefRevision,
              assetId: state.asset!.id,
              assetRevision: state.asset!.revision,
              assetFingerprint: sourceFingerprint(pack, item),
              artifactVersionId: stage === "final" ? state.artifact!.id : null,
              artifactFingerprint:
                stage === "final" ? state.artifact!.manifestFingerprint : null,
              snapshot: {
                brief: pack.brief,
                deliveryMode: pack.group.deliveryMode,
                source: state.asset!,
                quotedBeneficiaryRefs: item.quotedBeneficiaryRefs,
                attested: data.attested === true,
              },
              actorId: req.auth!.userId,
              note: data.note,
            });
            return { id: r.id };
          },
        );
      }, 201),
    );
  app.post(
    "/content-packs/:id/items/:itemId/artifacts",
    { preHandler: write },
    handle(async (req, repo) => {
      const data = parse(artifactInput, req.body),
        { id, itemId } = params(req);
      requireConcierge(
        req.auth!.organizationId,
        (await repo.organization()).plan,
      );
      return once(req, repo, `pack:${id}:${itemId}:artifact`, async () => {
        const pack = await loadPack(repo, id),
          item = findItem(pack, itemId);
        assertActive(pack);
        expectRevision(item.revision, data.expectedItemRevision);
        if (pack.group.deliveryMode !== "concierge_rendered")
          throw new PackError(
            409,
            "wrong_mode",
            "This pack contains scripts only.",
          );
        const source = await repo.review(data.sourceCopyReviewId);
        if (
          !source ||
          source.campaignGroupId !== id ||
          source.deliverableId !== itemId ||
          source.stage !== "copy" ||
          source.decision !== "approved"
        )
          throw new PackError(
            404,
            "not_found",
            "Accepted copy review not found for this item.",
          );
        const r = await repo.createArtifact({
          deliverableId: itemId,
          version:
            Math.max(
              0,
              ...pack.artifacts
                .filter((a) => a.deliverableId === itemId)
                .map((a) => a.version),
            ) + 1,
          sourceCopyReviewId: source.id,
          briefRevision: source.briefRevision,
          assetRevision: source.assetRevision!,
          files: data.files,
          manifestFingerprint: fingerprint({
            files: data.files,
            sourceCopyReviewId: source.id,
            productionNote: data.productionNote,
          }),
          productionNote: data.productionNote,
          createdBy: req.auth!.userId,
        });
        return { id: r.id };
      });
    }, 201),
  );
  for (const kind of ["render", "handoff"] as const)
    app.get(
      `/content-packs/:id/items/:itemId/${kind}-readiness`,
      { preHandler: read },
      handle(async (req, repo) => {
        const pack = await loadPack(repo, params(req).id),
          item = findItem(pack, params(req).itemId),
          org = await repo.organization();
        return itemState(
          pack,
          item,
          packPilot(req.auth!.organizationId, org.plan).concierge,
        )[kind === "render" ? "renderReadiness" : "handoffReadiness"];
      }),
    );
  app.post(
    "/content-packs/:id/items/:itemId/deliveries",
    { preHandler: write },
    handle(async (req, repo) => {
      const data = parse(deliveryInput, req.body),
        { id, itemId } = params(req);
      if (Date.parse(data.deliveredAt) > Date.now())
        throw new PackError(
          400,
          "future_delivery",
          "Record an already performed handoff, using its actual time.",
        );
      if (Boolean(data.supersedesId) !== Boolean(data.correctionReason))
        throw new PackError(
          400,
          "invalid_correction",
          "A correction needs both its previous record and a reason.",
        );
      return once(req, repo, `pack:${id}:${itemId}:delivery`, async () => {
        const pack = await loadPack(repo, id),
          item = findItem(pack, itemId),
          org = await repo.organization();
        const state = itemState(
          pack,
          item,
          packPilot(req.auth!.organizationId, org.plan).concierge,
        );
        const material = await repo.review(data.materialReviewId);
        if (
          !material ||
          material.campaignGroupId !== id ||
          material.deliverableId !== itemId ||
          material.decision !== "approved" ||
          material.stage !== (data.deliveryKind === "text" ? "copy" : "final")
        )
          throw new PackError(
            404,
            "not_found",
            "Approved material review not found for this item.",
          );
        if (
          data.deliveryKind === "files" &&
          (!data.artifactVersionId ||
            material.artifactVersionId !== data.artifactVersionId)
        )
          throw new PackError(
            400,
            "invalid_material",
            "The delivered file version must match its historical final review.",
          );
        if (data.deliveryKind === "text" && data.artifactVersionId)
          throw new PackError(
            400,
            "invalid_material",
            "A text handoff cannot reference a file version.",
          );
        if (data.supersedesId) {
          const previous = await repo.delivery(data.supersedesId);
          if (!previous || previous.deliverableId !== itemId)
            throw new PackError(
              404,
              "not_found",
              "Previous delivery record not found.",
            );
          if (await repo.deliverySuccessor(previous.id))
            throw new PackError(
              409,
              "correction_exists",
              "Correct the latest record in this delivery chain.",
            );
        } else if (await repo.initialDelivery(itemId, data.materialReviewId))
          throw new PackError(
            409,
            "delivery_exists",
            "This material has a delivery record. Append a correction or redelivery to its latest record.",
          );
        const reasons = [...state.handoffReadiness.reasons];
        const current =
          pack.group.deliveryMode === "scripts_only"
            ? state.copyReview
            : state.finalReview;
        if (
          current?.id !== material.id ||
          data.deliveryKind !==
            (pack.group.deliveryMode === "scripts_only" ? "text" : "files")
        )
          reasons.push(
            "Reported material differs from the currently accepted delivery version.",
          );
        const r = await repo.createDelivery({
          ...data,
          deliveredAt: new Date(data.deliveredAt),
          deliverableId: itemId,
          recordedBy: req.auth!.userId,
          eligibilityAtRecordTime: {
            allowed: reasons.length === 0,
            reasons,
            checkedAt: new Date().toISOString(),
          },
        });
        return { id: r.id };
      });
    }, 201),
  );
  app.get(
    "/content-packs/:id/items/:itemId/history",
    { preHandler: read },
    handle(async (req, repo) => {
      const query = parse(
        z
          .object({
            before: z
              .string()
              .max(256)
              .regex(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z~[a-zA-Z0-9-]+$/)
              .optional(),
          })
          .strict(),
        req.query,
      );
      const [beforeDate, beforeId] = query.before?.split("~") ?? [];
      if (beforeDate && Number.isNaN(Date.parse(beforeDate)))
        throw new PackError(400, "invalid_input", "Invalid history cursor.");
      const pack = await loadPack(repo, params(req).id),
        item = findItem(pack, params(req).itemId);
      const events = await repo.historyIndex(
        pack.group.id,
        item.id,
        beforeDate ? { at: new Date(beforeDate), id: beforeId! } : undefined,
      );
      const page = events.slice(0, 30);
      const reviews = await repo.historyReviews(
        page.filter((e) => e.event === "review").map((e) => e.id),
      );
      const artifacts = await repo.historyArtifacts(
        page.filter((e) => e.event === "artifact").map((e) => e.id),
      );
      const deliveries = await repo.historyDeliveries(
        page.filter((e) => e.event === "delivery").map((e) => e.id),
      );
      const entries = page.map((e) => ({
        ...reviews.find((r) => r.id === e.id),
        ...artifacts.find((a) => a.id === e.id),
        ...deliveries.find((d) => d.id === e.id),
        ...e,
      }));
      return {
        entries:
          req.auth!.role === "viewer"
            ? entries.map((e) => ({
                id: e.id,
                event: e.event,
                at: e.at,
                stage: e.stage,
                decision: e.decision,
                version: e.version,
              }))
            : entries,
        nextCursor:
          events.length > 30
            ? `${page[29]!.at.toISOString()}~${page[29]!.id}`
            : null,
      };
    }),
  );
}
