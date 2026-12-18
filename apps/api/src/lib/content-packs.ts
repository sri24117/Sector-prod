import { createHash } from "node:crypto";
import type { PackRepository } from "@sector/db";
import {
  canonical,
  briefBlockers,
  manifestBlockers,
  PACK_SLOTS,
  type PackBrief,
  type PackFile,
  type DeliveryMode,
} from "@sector/shared/content-packs";
import { hasFeature } from "@sector/shared/plans";
import { missingConsent, type AssetKind } from "../content/consent.js";

export const fingerprint = (value: unknown) =>
  createHash("sha256").update(canonical(value)).digest("hex");
export class PackError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
export function packPilot(organizationId: string, plan: string) {
  const enabled = (key: string) =>
    (process.env[key] ?? "")
      .split(",")
      .map((v) => v.trim())
      .includes(organizationId);
  const demo =
    process.env.NODE_ENV !== "production" &&
    process.env.ENABLE_DEMO_CONTENT_PACKS === "true" &&
    ["sector-demo-growth", "sector-demo-pro", "sector-demo-max"].includes(
      organizationId,
    );
  return {
    enabled:
      hasFeature(plan, "content") &&
      (demo || enabled("CONTENT_PACK_PILOT_ORG_IDS")),
    concierge:
      hasFeature(plan, "content") &&
      (demo || enabled("CONTENT_PACK_CONCIERGE_ORG_IDS")),
  };
}
export async function loadPack(repo: PackRepository, id: string) {
  const group = await repo.group(id);
  if (!group) throw new PackError(404, "not_found", "Monthly pack not found.");
  const items = await repo.items(id);
  items.sort(
    (a, b) =>
      PACK_SLOTS.findIndex((s) => s.key === a.slotKey) -
      PACK_SLOTS.findIndex((s) => s.key === b.slotKey),
  );
  const ids = items.map((i) => i.id);
  const assets = await repo.assets(
    items.flatMap((i) => (i.sourceAssetId ? [i.sourceAssetId] : [])),
  );
  const reviews = await repo.reviews(id),
    artifacts = await repo.artifacts(ids);
  const deliveries = await repo.deliveries(
      items.map((i) => ({
        id: i.id,
        materialReviewId:
          reviews.find(
            (r) =>
              r.deliverableId === i.id &&
              r.stage ===
                (group.deliveryMode === "scripts_only" ? "copy" : "final"),
          )?.id ?? null,
      })),
    ),
    consents = await repo.consents();
  return {
    group,
    items,
    assets,
    reviews,
    artifacts,
    deliveries,
    consents,
    brief: {
      ...group.brief,
      objective: group.objective,
      audience: group.audience,
    } as unknown as PackBrief,
  };
}
export type LoadedPack = Awaited<ReturnType<typeof loadPack>>;
export type PackItem = LoadedPack["items"][number];
export function findItem(pack: LoadedPack, id: string): PackItem {
  const item = pack.items.find((i) => i.id === id);
  if (!item) throw new PackError(404, "not_found", "Pack item not found.");
  return item;
}
export function assertActive(pack: LoadedPack) {
  if (pack.group.lifecycle !== "active")
    throw new PackError(
      409,
      "pack_archived",
      "This pack is archived. Its history remains available.",
    );
}
export function expectRevision(actual: number | undefined, expected: number) {
  if (actual !== expected)
    throw new PackError(
      409,
      "stale_revision",
      "This version changed. Reload the pack, review the changes and try again. Your input has been kept.",
    );
}
export function sourceFingerprint(pack: LoadedPack, item: PackItem) {
  const asset = pack.assets.find((a) => a.id === item.sourceAssetId);
  return asset
    ? fingerprint({
        briefRevision: pack.group.briefRevision,
        kind: asset.kind,
        title: asset.title,
        body: asset.body,
        facts: asset.facts,
        beneficiaryRefs: asset.beneficiaryRefs,
        quotedBeneficiaryRefs: item.quotedBeneficiaryRefs,
      })
    : null;
}
export function itemState(
  pack: LoadedPack,
  item: PackItem,
  conciergeEnabled = true,
) {
  const { group } = pack;
  const briefReview = pack.reviews.find((r) => r.stage === "brief");
  const briefAccepted =
    briefReview?.decision === "approved" &&
    briefReview.briefRevision === group.briefRevision;
  const asset = pack.assets.find((a) => a.id === item.sourceAssetId);
  const copyReview = pack.reviews.find(
    (r) => r.deliverableId === item.id && r.stage === "copy",
  );
  const copyAccepted =
    briefAccepted &&
    !!asset &&
    copyReview?.decision === "approved" &&
    copyReview.briefRevision === group.briefRevision &&
    copyReview.assetId === asset.id &&
    copyReview.assetRevision === asset.revision &&
    copyReview.assetFingerprint === sourceFingerprint(pack, item);
  const artifact = pack.artifacts.find((a) => a.deliverableId === item.id);
  const finalReview = pack.reviews.find(
    (r) => r.deliverableId === item.id && r.stage === "final",
  );
  const artifactCurrent =
    !!artifact &&
    copyAccepted &&
    artifact.sourceCopyReviewId === copyReview?.id;
  const filesComplete =
    !!artifact &&
    manifestBlockers(
      artifact.files as unknown as PackFile[],
      pack.brief.scope.outputs[
        item.type as keyof typeof pack.brief.scope.outputs
      ] ?? [],
    ).length === 0;
  const finalAccepted =
    artifactCurrent &&
    filesComplete &&
    finalReview?.decision === "approved" &&
    finalReview.artifactVersionId === artifact.id &&
    finalReview.artifactFingerprint === artifact.manifestFingerprint &&
    finalReview.assetFingerprint === sourceFingerprint(pack, item) &&
    finalReview.briefRevision === group.briefRevision;
  const consentReasons: string[] = [];
  if (asset) {
    const knownKind = ["social_post", "case_study", "quote"].includes(
      asset.kind,
    );
    const active = pack.consents.filter((c) => c.revokedAt === null);
    if (
      !knownKind ||
      missingConsent(asset.beneficiaryRefs, asset.kind as AssetKind, active)
        .length
    )
      consentReasons.push(
        "Active story consent is required for the declared people.",
      );
    const norm = (v: string) => v.trim().toLowerCase().replace(/\s+/g, " ");
    if (
      item.quotedBeneficiaryRefs.some(
        (name) => !asset.beneficiaryRefs.map(norm).includes(norm(name)),
      ) ||
      missingConsent(item.quotedBeneficiaryRefs, "quote", active).length
    )
      consentReasons.push(
        "Declared quotes need active quote consent and a matching source declaration.",
      );
  }
  const base = [
    ...briefBlockers(pack.brief, group.deliveryMode as DeliveryMode),
  ];
  if (group.lifecycle !== "active") base.push("Pack is archived.");
  if (!briefAccepted)
    base.push("Owner acceptance of the current brief is needed.");
  if (!asset) base.push("Attach or create a draft for this item.");
  if (!copyAccepted)
    base.push("Owner review of the current source copy is needed.");
  base.push(...consentReasons);
  if (group.deliveryMode === "concierge_rendered" && !conciergeEnabled)
    base.push("Concierge pilot access is not enabled.");
  const handoff = [...base];
  if (group.deliveryMode === "concierge_rendered") {
    if (!artifactCurrent)
      handoff.push("Register files for the current accepted copy.");
    if (artifact)
      handoff.push(
        ...manifestBlockers(
          artifact.files as unknown as PackFile[],
          pack.brief.scope.outputs[
            item.type as keyof typeof pack.brief.scope.outputs
          ] ?? [],
        ),
      );
    if (!finalAccepted)
      handoff.push(
        "Owner approval of the exact current file version is needed.",
      );
  }
  const check = (reasons: string[]) => ({
    allowed: reasons.length === 0,
    reasons: [...new Set(reasons)],
    checkedAt: new Date().toISOString(),
  });
  const deliveries = pack.deliveries.filter((d) => d.deliverableId === item.id);
  // Archive closes future production; it does not itself make a past delivery unsafe.
  const needsFollowUp = (reasons: string[]) =>
    reasons.some((reason) => reason !== "Pack is archived.");
  const followUp =
    deliveries.length > 0 &&
    (needsFollowUp(handoff) || deliveries.some((d) => d.hasRisk));
  const label = followUp
    ? "Action required"
    : group.lifecycle === "archived"
      ? "Archived"
      : deliveries.length
        ? "Delivered — manually recorded"
        : consentReasons.length
          ? "Consent needed"
          : !briefAccepted
            ? "Brief needed"
            : !asset
              ? "Draft needed"
              : !copyAccepted
                ? "Copy review needed"
                : base.length
                  ? "Action required"
                  : group.deliveryMode === "scripts_only"
                    ? "Ready for manual handoff"
                    : !artifact
                      ? "Ready for local rendering"
                      : finalAccepted
                        ? "Ready for manual handoff"
                        : "Final review needed";
  return {
    asset,
    copyReview,
    finalReview,
    artifact,
    briefAccepted,
    copyAccepted,
    finalAccepted,
    artifactCurrent,
    filesComplete,
    consentReasons,
    renderReadiness: check(
      group.deliveryMode === "concierge_rendered"
        ? base
        : [...base, "This pack contains scripts only."],
    ),
    handoffReadiness: check(handoff),
    delivered: deliveries.length > 0,
    followUp,
    label,
  };
}
export function packView(
  pack: LoadedPack,
  viewer: boolean,
  concierge: boolean,
) {
  const items = pack.items.map((item) => {
    const state = itemState(pack, item, concierge);
    return {
      ...item,
      ...state,
      asset: viewer
        ? state.asset
          ? {
              id: state.asset.id,
              revision: state.asset.revision,
              title: state.asset.title,
            }
          : null
        : state.asset,
      copyReview: state.copyReview
        ? {
            id: state.copyReview.id,
            decision: state.copyReview.decision,
            assetRevision: state.copyReview.assetRevision,
          }
        : null,
      finalReview: state.finalReview
        ? { id: state.finalReview.id, decision: state.finalReview.decision }
        : null,
      artifact: state.artifact
        ? {
            id: state.artifact.id,
            version: state.artifact.version,
            sourceCopyReviewId: state.artifact.sourceCopyReviewId,
            ...(viewer
              ? {}
              : {
                  files: state.artifact.files,
                  productionNote: state.artifact.productionNote,
                }),
          }
        : null,
      quotedBeneficiaryRefs: viewer ? [] : item.quotedBeneficiaryRefs,
    };
  });
  return {
    ...pack.group,
    brief: pack.brief,
    items,
    counters: {
      total: 7,
      copyApproved: items.filter((i) => i.copyAccepted).length,
      filesApproved: items.filter((i) => i.finalAccepted).length,
      manuallyDelivered: items.filter((i) => i.delivered).length,
      followUp: items.filter((i) => i.followUp).length,
    },
    briefAccepted: items[0]?.briefAccepted ?? false,
  };
}
