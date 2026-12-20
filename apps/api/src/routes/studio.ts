import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { scopedDb } from "@sector/db";
import { imagesFromEnv, NotConfiguredError, PictureRefusedError, providerFromEnv, type ImageProvider, type LlmProvider } from "@sector/ai";
import { brandLook, emptySlide, FORMATS, isHexColour, pictureIds, TEXT_LIMITS, type DesignFormat, type Slide } from "@sector/shared/studio";
import { authenticate, logSecurityEvent, requireRole } from "../auth/middleware.js";
import { requireFeature } from "../auth/plan.js";
import { missingConsent, missingPhotoConsent } from "../content/consent.js";
import { draftDesign, namesPerson, picturePrompt, placePhotos, readBrandGuide } from "../content/studio-ai.js";
import { entitlementsFor } from "../lib/plan-config.js";
import { allowanceFor } from "./content.js";

// Design studio (ADR-0008): brand files, and posters, carousels and reels drafted from a brief.
// A design's title, caption, revision and approval are a content_assets row, so the monthly limit,
// consent, calendar and export rules are the ones every other draft follows.

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_FILES = 200;
/** HUMAN DECISION REQUIRED: the monthly number of AI pictures per organization. 30 is a placeholder. */
const aiPictureLimit = () => { const v = process.env.STUDIO_AI_PICTURES_PER_MONTH; return v && /^\d{1,4}$/.test(v) ? Number(v) : 30; };

/** The file's type from its first bytes. Its name and the browser's claim are not trusted; SVG is not accepted. */
export function sniff(data: Buffer): string | null {
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (data.length > 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "image/jpeg";
  if (data.subarray(0, 4).toString("latin1") === "RIFF" && data.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  if (data.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  if (!data.includes(0)) { try { new TextDecoder("utf-8", { fatal: true }).decode(data); return "text/plain"; } catch { /* not text */ } }
  return null;
}

const people = z.array(z.string().trim().min(2).max(200)).max(10);
const slideInput = z.object({
  layout: z.enum(["picture", "statement", "number"]), headline: z.string().max(400), body: z.string().max(400), figure: z.string().max(40),
  pictureId: z.string().max(64).nullable(), pictureIdea: z.string().max(600),
}).strict();
const formats = Object.keys(FORMATS) as [DesignFormat, ...DesignFormat[]];
const FIELD_NAMES = { headline: "headline", body: "supporting text", figure: "number" } as const;

/** Why a design can't be approved yet, in plain words, or null. */
function notReady(format: DesignFormat, slides: readonly Slide[]): string | null {
  const { minSlides, maxSlides } = FORMATS[format];
  if (slides.length < minSlides || slides.length > maxSlides) return `Use between ${minSlides} and ${maxSlides} slides.`;
  for (const [i, s] of slides.entries()) {
    const where = slides.length > 1 ? `Slide ${i + 1}` : "The poster";
    if (s.layout === "number" && !s.figure.trim()) return `${where} needs a number.`;
    if (s.layout !== "number" && !s.headline.trim()) return `${where} needs a headline.`;
    for (const key of ["headline", "body", "figure"] as const) {
      if (s[key].trim().length > TEXT_LIMITS[key]) return `${where} has too much text. Keep the ${FIELD_NAMES[key]} to ${TEXT_LIMITS[key]} characters.`;
    }
  }
  return null;
}

export async function registerStudioRoutes(app: FastifyInstance, providers: { llm?: LlmProvider; images?: ImageProvider } = {}): Promise<void> {
  const read = [authenticate, requireFeature("design_video")];
  const write = [authenticate, requireRole(["owner", "staff"]), requireFeature("design_video")];
  const writer = () => { try { return providers.llm ?? providerFromEnv(); } catch (e) { if (e instanceof NotConfiguredError) return null; throw e; } };
  const painter = () => providers.images ?? imagesFromEnv();
  const bad = (reply: FastifyReply, message: string) => reply.status(400).send({ error: "invalid_input", message });

  /** Every picture must be this organization's own, and everyone in it needs an active photo consent. */
  async function checkPictures(org: string, ids: string[]): Promise<{ status: 400 | 409; error: string; message: string } | null> {
    const db = scopedDb(org), files = (await db.brandFiles.list()).filter((f) => ids.includes(f.id));
    if (files.length !== ids.length || files.some((f) => f.kind !== "photo" && f.kind !== "ai_picture")) return { status: 400, error: "invalid_input", message: "Choose pictures from your own library." };
    const missing = missingPhotoConsent(files.flatMap((f) => f.people), await db.consentRecords.listActive());
    return missing.length ? { status: 409, error: "consent_required", message: `Record photo consent for ${missing.join(", ")} before using this photo.` } : null;
  }

  app.get("/studio", { preHandler: read }, async (req) => {
    const db = scopedDb(req.auth!.organizationId);
    const [org, kit, files, designs, consents] = await Promise.all([db.organization.get(), db.brandKit.get(), db.brandFiles.list(), db.studio.list(), db.consentRecords.listActive()]);
    const ent = await entitlementsFor(org);
    const [posts, aiPictures] = await Promise.all([db.contentAssets.countSince(ent.periodStart, "posts"), db.brandFiles.countAiSince(ent.periodStart)]);
    const peopleIn = new Map(files.map((f) => [f.id, f.people]));
    return {
      brand: { voice: kit?.voice ?? "", designNotes: designNotes(kit?.tokens), ...brandLook(org!.name, kit?.tokens) },
      files: files.map((f) => ({ ...f, missingConsentFor: missingPhotoConsent(f.people, consents) })),
      designs: designs.map(({ design, asset }) => ({
        id: design.id, assetId: asset.id, format: design.format, slides: design.slides, approvedBrand: asset.status === "draft" ? null : design.approvedBrand,
        title: asset.title, caption: asset.body, status: asset.status, revision: asset.revision, aiDrafted: asset.model !== "manual", createdAt: asset.createdAt,
        missingConsentFor: [...new Set([
          ...missingConsent(asset.beneficiaryRefs, "social_post", consents),
          ...missingPhotoConsent(pictureIds(design.slides).flatMap((id) => peopleIn.get(id) ?? []), consents),
        ])],
      })),
      ai: { writing: !!writer(), pictures: !!painter(), picturesUsed: aiPictures, pictureLimit: aiPictureLimit() },
      posts: { used: posts, allowance: ent.config.limits.socialPosts, resetsAt: ent.periodEnd.toISOString() },
    };
  });

  // Brand storage is shared by the workspace. Creating designs and AI guide extraction retain their studio gates.
  const storageWrite = [authenticate, requireRole(["owner", "staff"])];
  const designNotes = (tokens: unknown) => {
    const value = tokens && typeof tokens === "object" && "designNotes" in tokens && tokens.designNotes;
    return typeof value === "string" ? value : "";
  };
  app.get("/storage/brand", { preHandler: authenticate }, async (req) => {
    const db = scopedDb(req.auth!.organizationId);
    const [org, kit, files, consents] = await Promise.all([db.organization.get(), db.brandKit.get(), db.brandFiles.list(), db.consentRecords.listActive()]);
    const ent = await entitlementsFor(org);
    return {
      brand: { voice: kit?.voice ?? "", designNotes: designNotes(kit?.tokens), ...brandLook(org!.name, kit?.tokens) },
      files: files.map(f => ({ ...f, missingConsentFor: missingPhotoConsent(f.people, consents) })),
      ai: { writing: ent.features.design_video && !!writer() },
    };
  });

  // ---- Brand kit ----
  app.put("/studio/brand", { preHandler: storageWrite }, async (req, reply) => {
    const colour = z.string().refine(isHexColour);
    const p = z.object({ voice: z.string().trim().min(10).max(4000), designNotes: z.string().max(4000).optional(), primary: colour, accent: colour, logoId: z.string().max(64).nullable() }).strict().safeParse(req.body);
    if (!p.success) return bad(reply, "Describe how you write in 10 or more characters, and choose two colours.");
    const db = scopedDb(req.auth!.organizationId), { voice, primary, accent, logoId } = p.data;
    if (logoId && !(await db.brandFiles.list()).some((f) => f.id === logoId && f.kind === "logo")) return bad(reply, "Choose a logo from your own files.");
    const old = (await db.brandKit.get())?.tokens;
    await db.brandKit.upsert({ voice, tokens: { ...(old && typeof old === "object" ? old : {}), ...(p.data.designNotes !== undefined ? { designNotes: p.data.designNotes } : {}), primary, accent, logoId } });
    return { saved: true };
  });

  // Files arrive as base64 in JSON, so no upload plugin is needed; hence the larger body limit.
  app.post("/studio/files", { preHandler: storageWrite, bodyLimit: 7 * 1024 * 1024, config: { rateLimit: { max: 60, timeWindow: "1 hour" } } }, async (req, reply) => {
    const p = z.object({ kind: z.enum(["logo", "photo", "guide"]), name: z.string().trim().min(1).max(120), data: z.string().min(4), people: people.default([]), noPeople: z.boolean().optional() }).strict().safeParse(req.body);
    if (!p.success) return bad(reply, "Choose a file to add.");
    const { kind, name } = p.data, data = Buffer.from(p.data.data, "base64"), mime = sniff(data);
    if (!data.length || data.length > MAX_FILE_BYTES) return bad(reply, "Files can be up to 5 MB.");
    const image = !!mime?.startsWith("image/");
    if (kind === "guide" ? !mime || image : !image) return bad(reply, kind === "guide" ? "Add the brand guide as a PDF or a text file." : "Use a PNG, JPEG or WebP picture.");
    // Saying nothing about who is in a photo must not read as "nobody".
    if (kind === "photo" && !p.data.people.length && p.data.noPeople !== true) return bad(reply, "Name the people in this photo, or confirm that nobody can be identified.");
    const file = await scopedDb(req.auth!.organizationId).brandFiles.create({ kind, name, mime: mime!, data, people: kind === "photo" ? p.data.people : [], createdBy: req.auth!.userId }, MAX_FILES);
    return file ? reply.status(201).send(file) : reply.status(409).send({ error: "library_full", message: `Your library holds ${MAX_FILES} files. Remove some you no longer need.` });
  });
  app.get<{ Params: { id: string } }>("/studio/files/:id", { preHandler: authenticate }, async (req, reply) => {
    const file = await scopedDb(req.auth!.organizationId).brandFiles.get(req.params.id);
    if (!file) return reply.status(404).send({ error: "not_found", message: "File not found." });
    return reply.header("cache-control", "private, no-store").header("x-content-type-options", "nosniff").header("content-security-policy", "default-src 'none'; sandbox")
      .header("content-disposition", file.mime.startsWith("image/") ? "inline" : "attachment").type(file.mime).send(file.data);
  });
  app.delete<{ Params: { id: string } }>("/studio/files/:id", { preHandler: storageWrite }, async (req, reply) => {
    const db = scopedDb(req.auth!.organizationId), id = req.params.id;
    const [kit, designs] = await Promise.all([db.brandKit.get(), db.studio.list()]);
    if (designs.some(({ design }) => pictureIds(design.slides).includes(id) || design.approvedBrand?.logoId === id)) return reply.status(409).send({ error: "in_use", message: "A design uses this file. Change that design first." });
    if (!await db.brandFiles.remove(id)) return reply.status(404).send({ error: "not_found", message: "File not found." });
    const tokens = kit?.tokens as Record<string, unknown> | null | undefined;
    if (kit && tokens?.logoId === id) await db.brandKit.upsert({ voice: kit.voice, tokens: { ...tokens, logoId: null } });
    return reply.status(204).send();
  });

  // Suggestions only: the team reviews them and saves through PUT /studio/brand.
  app.post<{ Params: { id: string } }>("/studio/files/:id/read", { preHandler: write, config: { rateLimit: { max: 10, timeWindow: "1 hour" } } }, async (req, reply) => {
    const p = z.object({ noPersonalDetails: z.literal(true) }).safeParse(req.body);
    if (!p.success) return bad(reply, "Confirm that this guide has no personal details about donors or the people you work with.");
    const db = scopedDb(req.auth!.organizationId), file = await db.brandFiles.get(req.params.id);
    if (!file || file.kind !== "guide") return reply.status(404).send({ error: "not_found", message: "Brand guide not found." });
    const llm = writer();
    if (!llm) return reply.status(501).send({ error: "not_yet_available", message: "AI drafting is not set up yet. You can fill in your brand by hand." });
    try { return await readBrandGuide(llm, { mime: file.mime, data: file.data! }, (await db.consentRecords.list()).map((c) => c.subjectName)); }
    catch (err) { req.log.error({ err }, "brand guide reading failed"); return reply.status(502).send({ error: "generation_failed", message: "Could not read this guide. Try again, or fill in your brand by hand." }); }
  });

  // ---- AI pictures ----
  app.post("/studio/pictures", { preHandler: write, config: { rateLimit: { max: 20, timeWindow: "1 hour" } } }, async (req, reply) => {
    const p = z.object({ idea: z.string().trim().min(5).max(600) }).strict().safeParse(req.body);
    if (!p.success) return bad(reply, "Describe the picture in a few words.");
    const auth = req.auth!, db = scopedDb(auth.organizationId), images = painter();
    if (!images) return reply.status(501).send({ error: "not_yet_available", message: "AI pictures are not set up yet. Use one of your own photos." });
    const [org, kit, files, consents, designs] = await Promise.all([db.organization.get(), db.brandKit.get(), db.brandFiles.list(), db.consentRecords.list(), db.studio.list()]);
    const known = [...consents.map((c) => c.subjectName), ...files.flatMap((f) => f.people), ...designs.flatMap((d) => d.asset.beneficiaryRefs)];
    if (namesPerson(p.data.idea, known)) return bad(reply, "Describe a place or an object, without naming anyone. AI pictures should not show people.");
    const ent = await entitlementsFor(org), limit = aiPictureLimit();
    const slot = await db.brandFiles.reserveAi(p.data.idea.slice(0, 120), auth.userId, limit, ent.periodStart);
    if (!slot) return reply.status(429).send({ error: "picture_limit_reached", message: `You've made this month's ${limit} AI pictures. You can still use your own photos.`, resetsAt: ent.periodEnd.toISOString() });
    try {
      const { image } = await images.create(picturePrompt(p.data.idea, brandLook("", kit?.tokens)));
      if (sniff(image) !== "image/jpeg" || image.length > MAX_FILE_BYTES) throw new Error("Unexpected picture file");
      return reply.status(201).send(await db.brandFiles.fillAi(slot.id, image));
    } catch (err) {
      await db.brandFiles.releaseAi(slot.id);
      if (err instanceof PictureRefusedError) return reply.status(422).send({ error: "picture_refused", message: "The picture service declined this description. Try describing it another way." });
      req.log.error({ err }, "picture generation failed");
      return reply.status(502).send({ error: "generation_failed", message: "Could not make the picture. It does not count towards this month." });
    }
  });

  // ---- Designs ----
  app.post("/studio/designs", { preHandler: write, config: { rateLimit: { max: 30, timeWindow: "1 hour" } } }, async (req, reply) => {
    const p = z.object({
      format: z.enum(formats), mode: z.enum(["ai", "blank"]), message: z.string().trim().min(3).max(600),
      facts: z.array(z.string().trim().min(1).max(1000)).max(20).default([]), people: people.default([]), noPeople: z.boolean().optional(),
      photoIds: z.array(z.string().max(64)).max(8).default([]),
    }).strict().safeParse(req.body);
    if (!p.success) return bad(reply, "Choose a format and say what you want to share.");
    const { format, mode, message, facts } = p.data, photoIds = [...new Set(p.data.photoIds)];
    if (!p.data.people.length && p.data.noPeople !== true) return bad(reply, "Name the people this features, or confirm that nobody is identified.");
    if (mode === "ai" && !facts.length) return bad(reply, "Add at least one fact, so the draft does not have to guess.");
    const auth = req.auth!, db = scopedDb(auth.organizationId), llm = mode === "ai" ? writer() : null;
    if (mode === "ai" && !llm) return reply.status(501).send({ error: "not_yet_available", message: "AI drafting is not set up yet. Start with a blank design instead." });
    const refused = await checkPictures(auth.organizationId, photoIds);
    if (refused) return reply.status(refused.status).send(refused);
    const org = await db.organization.get(), limit = await allowanceFor(org, "social_post");
    if (limit.denied) return reply.status(403).send(limit.denied);
    // Checked before the paid call, and again under the organization lock when saving.
    if ((await db.contentAssets.countSince(limit.since, limit.counter)) >= limit.allowance) return reply.status(429).send(limit.reached);

    let draft: { title: string; caption: string; slides: Slide[]; model: string };
    if (llm) {
      try {
        const [kit, files, consents] = await Promise.all([db.brandKit.get(), db.brandFiles.list(), db.consentRecords.list()]);
        const names = [...new Set([...p.data.people, ...files.filter((f) => photoIds.includes(f.id)).flatMap((f) => f.people), ...consents.map((c) => c.subjectName)])];
        draft = await draftDesign(llm, { name: org!.name, voice: kit?.voice || "clear, warm, factual" }, { format, message, facts, photoIds }, names);
      } catch (err) {
        req.log.error({ err }, "design drafting failed");
        return reply.status(502).send({ error: "generation_failed", message: "Could not draft the design. It does not count towards this month. Try again." });
      }
    } else {
      const { minSlides, maxSlides } = FORMATS[format];
      const slides = Array.from({ length: Math.max(minSlides, Math.min(photoIds.length, maxSlides)) }, () => emptySlide());
      slides[0] = { ...slides[0]!, headline: message.slice(0, TEXT_LIMITS.headline) };
      draft = { title: message.slice(0, 120), caption: message, slides: placePhotos(slides, photoIds), model: "manual" };
    }
    const saved = await db.studio.create(
      { kind: "social_post", title: draft.title, body: draft.caption, facts: facts.length ? facts : [message], beneficiaryRefs: p.data.people, status: "draft", createdBy: auth.userId, model: draft.model },
      { format, slides: draft.slides }, limit.allowance, limit.since);
    if (!saved) return reply.status(429).send(limit.reached);
    return reply.status(201).send({ id: saved.design.id, assetId: saved.asset.id, title: saved.asset.title });
  });

  app.patch<{ Params: { id: string } }>("/studio/designs/:id", { preHandler: write }, async (req, reply) => {
    const p = z.object({ revision: z.number().int().positive(), title: z.string().trim().min(3).max(120), caption: z.string().trim().min(3).max(5000), slides: z.array(slideInput).min(1).max(8) }).strict().safeParse(req.body);
    if (!p.success) return bad(reply, "Give the design a title and a caption of at least three characters.");
    const auth = req.auth!, db = scopedDb(auth.organizationId), found = await db.studio.get(req.params.id);
    if (!found) return reply.status(404).send({ error: "not_found", message: "Design not found." });
    const { minSlides, maxSlides } = FORMATS[found.design.format as DesignFormat], { slides, title, caption, revision } = p.data;
    if (slides.length < minSlides || slides.length > maxSlides) return bad(reply, `Use between ${minSlides} and ${maxSlides} slides.`);
    const refused = await checkPictures(auth.organizationId, pictureIds(slides));
    if (refused) return reply.status(refused.status).send(refused);
    const saved = await db.studio.edit(found.design.id, found.asset.id, revision, { title, body: caption, slides });
    return saved ? { id: saved.design.id, revision: saved.asset.revision } : reply.status(409).send({ error: "stale_revision", message: "Someone else changed this design. Reload it before saving." });
  });

  app.post<{ Params: { id: string } }>("/studio/designs/:id/approve", { preHandler: write }, async (req, reply) => {
    const p = z.object({ revision: z.number().int().positive() }).strict().safeParse(req.body);
    if (!p.success) return bad(reply, "Reload the design, then approve it.");
    const auth = req.auth!, db = scopedDb(auth.organizationId), found = await db.studio.get(req.params.id);
    if (!found) return reply.status(404).send({ error: "not_found", message: "Design not found." });
    const problem = notReady(found.design.format as DesignFormat, found.design.slides);
    if (problem) return reply.status(409).send({ error: "not_ready", message: problem });
    const [org, kit] = await Promise.all([db.organization.get(), db.brandKit.get()]);
    const saved = await db.studio.approve(found.design.id, found.asset.id, p.data.revision, brandLook(org!.name, kit?.tokens));
    if (!saved) return reply.status(409).send({ error: "stale_revision", message: "This design changed or is already approved. Reload it." });
    await logSecurityEvent({ organizationId: auth.organizationId, userId: auth.userId, action: "design_approved", result: "success", detail: saved.design.id });
    return { id: saved.design.id, status: "approved" };
  });
}
