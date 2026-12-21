import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { scopedDb } from "@sector/db";
import { NotConfiguredError, providerFromEnv, type LlmProvider } from "@sector/ai";
import { planRequiredMessage } from "@sector/shared/plans";
import { authenticate, requireRole } from "../auth/middleware.js";
import { entitlementsFor, loadPlanConfigs } from "../lib/plan-config.js";
import { CHANNELS, LANGUAGES, extractFacts, needsBeneficiaryDeclaration, reviseText, writeDraft, type DraftKind } from "../lib/drafting.js";

// Write: the chat-style drafting screen (Growth and above). One message in, a list of facts back,
// then a draft. A draft uses one from the month's allowance; facts and changes use none, and each
// draft takes at most MAX_CHANGES changes. Every rule of /content/generate applies: facts only,
// beneficiary names never sent to the provider, consent checked at export, nothing posted.
export const MAX_CHANGES = 10;
const KIND_BY_CHIP = { post: "social_post", email: "email_campaign", story: "case_study" } as const satisfies Record<string, DraftKind>;
const chip = z.enum(["post", "email", "story"]);
const names = z.array(z.string().trim().min(2).max(200)).max(10).default([]);
const style = { language: z.enum(Object.keys(LANGUAGES) as [keyof typeof LANGUAGES]).default("en"), channel: z.enum(Object.keys(CHANNELS) as [keyof typeof CHANNELS]).optional() };

export async function registerWriteRoutes(app: FastifyInstance, providerOverride?: LlmProvider): Promise<void> {
  const plan = async (req: FastifyRequest, reply: FastifyReply) => {
    const ent = await entitlementsFor(await scopedDb(req.auth!.organizationId).organization.get());
    if (!ent.features.social_posts && !ent.features.email_campaigns) await reply.status(403).send({ error: "plan_required", message: planRequiredMessage("social_posts", await loadPlanConfigs()) });
  };
  const read = [authenticate, plan];
  const write = [authenticate, requireRole(["owner", "staff"]), plan];
  const provider = (reply: FastifyReply): LlmProvider | null => {
    try { return providerOverride ?? providerFromEnv(); } catch (e) {
      if (e instanceof NotConfiguredError) { void reply.status(501).send({ error: "not_yet_available", message: "AI writing is not switched on yet. You can still write drafts yourself in the draft library." }); return null; }
      throw e;
    }
  };

  app.get("/write/history", { preHandler: read }, async (req) => {
    const db = scopedDb(req.auth!.organizationId);
    const messages = await db.writeMessages.recent(50);
    const ids = [...new Set(messages.map((m) => m.contentAssetId).filter((id): id is string => !!id))];
    const drafts = (await Promise.all(ids.map((id) => db.contentAssets.findById(id)))).filter((a) => a !== null);
    return { messages, drafts, maxChanges: MAX_CHANGES };
  });

  // Step 1: what happened -> topic, facts and at most one question. Uses no draft.
  app.post("/write/facts", { preHandler: write, config: { rateLimit: { max: 60, timeWindow: "1 hour" } } }, async (req, reply) => {
    const p = z.object({ message: z.string().trim().min(3).max(4000), kind: chip, beneficiaries: names }).safeParse(req.body);
    if (!p.success) return reply.status(400).send({ error: "invalid_input", message: "Tell me what happened in up to 4,000 characters." });
    const llm = provider(reply); if (!llm) return reply;
    const auth = req.auth!, db = scopedDb(auth.organizationId);
    try {
      const out = await extractFacts({ message: p.data.message, kind: KIND_BY_CHIP[p.data.kind], beneficiaries: p.data.beneficiaries, organizationId: auth.organizationId }, llm);
      await db.writeMessages.add({ contentAssetId: null, role: "user", kind: "message", text: p.data.message, createdBy: auth.userId });
      if (out.question) await db.writeMessages.add({ contentAssetId: null, role: "assistant", kind: "message", text: out.question, createdBy: auth.userId });
      return { topic: out.topic, facts: out.facts, question: out.question };
    } catch (err) {
      req.log.error({ err }, "write facts failed");
      return reply.status(502).send({ error: "generation_failed", message: "I couldn't read that just now. Please try again." });
    }
  });

  // Step 2: facts -> one draft. Uses one draft from the month's allowance.
  app.post("/write/draft", { preHandler: write, config: { rateLimit: { max: 30, timeWindow: "1 hour" } } }, async (req, reply) => {
    const p = z.object({
      kind: chip, topic: z.string().trim().min(3).max(300), facts: z.array(z.string().trim().min(1).max(1000)).min(1).max(20),
      beneficiaries: names, noBeneficiaryIdentified: z.boolean().optional(), ...style,
    }).safeParse(req.body);
    if (!p.success) return reply.status(400).send({ error: "invalid_input", message: "A draft needs a topic and at least one fact." });
    const kind = KIND_BY_CHIP[p.data.kind];
    if (needsBeneficiaryDeclaration(kind, p.data.beneficiaries, p.data.noBeneficiaryIdentified)) {
      return reply.status(400).send({ error: "beneficiary_declaration_required", message: "Tell me who this features, or confirm that it names nobody you help." });
    }
    const llm = provider(reply); if (!llm) return reply;
    const auth = req.auth!, db = scopedDb(auth.organizationId);
    try {
      const out = await writeDraft({ kind, topic: p.data.topic, facts: p.data.facts, beneficiaries: p.data.beneficiaries, organizationId: auth.organizationId, userId: auth.userId, style: { language: p.data.language, channel: p.data.channel } }, llm);
      if (!out.ok) return reply.status(out.status).send(out.body);
      await db.writeMessages.add({ contentAssetId: out.asset.id, role: "assistant", kind: "message", text: out.asset.body, createdBy: auth.userId });
      return reply.status(201).send({ draft: out.asset, changesLeft: MAX_CHANGES });
    } catch (err) {
      req.log.error({ err }, "write draft failed");
      return reply.status(502).send({ error: "generation_failed", message: "I couldn't write that draft just now. Please try again." });
    }
  });

  // Step 3: one change to a draft, saved as a new revision. Uses no draft; capped per draft.
  app.post("/write/:id/revise", { preHandler: write, config: { rateLimit: { max: 60, timeWindow: "1 hour" } } }, async (req, reply) => {
    const p = z.object({ instruction: z.string().trim().min(2).max(500), revision: z.number().int().positive(), ...style }).safeParse(req.body);
    if (!p.success) return reply.status(400).send({ error: "invalid_input", message: "Say what to change in up to 500 characters." });
    const auth = req.auth!, db = scopedDb(auth.organizationId), id = (req.params as { id: string }).id;
    const asset = await db.contentAssets.findById(id);
    if (!asset) return reply.status(404).send({ error: "not_found", message: "Draft not found." });
    if (asset.status !== "draft") return reply.status(409).send({ error: "invalid_state", message: "This draft is already approved. Start a new one to change it." });
    if (asset.revision !== p.data.revision) return reply.status(409).send({ error: "stale_revision", message: "This draft changed in another session. Reload it first." });
    const used = await db.writeMessages.countChanges(id);
    if (used >= MAX_CHANGES) return reply.status(429).send({ error: "change_limit_reached", message: `This draft has had its ${MAX_CHANGES} changes. Edit it by hand in the draft library, or start a new one.` });
    const llm = provider(reply); if (!llm) return reply;
    try {
      const out = await reviseText({ kind: asset.kind as DraftKind, body: asset.body, facts: asset.facts, beneficiaries: asset.beneficiaryRefs, instruction: p.data.instruction, organizationId: auth.organizationId, style: { language: p.data.language, channel: p.data.channel } }, llm);
      const saved = await db.contentAssets.edit(id, asset.revision, { title: asset.title, body: out.text, beneficiaryRefs: asset.beneficiaryRefs, facts: asset.facts });
      if (!saved) return reply.status(409).send({ error: "stale_revision", message: "This draft changed in another session. Reload it first." });
      await db.writeMessages.add({ contentAssetId: id, role: "user", kind: "change", text: p.data.instruction, createdBy: auth.userId });
      await db.writeMessages.add({ contentAssetId: id, role: "assistant", kind: "change", text: saved.body, createdBy: auth.userId });
      return { draft: saved, changesLeft: MAX_CHANGES - used - 1 };
    } catch (err) {
      req.log.error({ err }, "write revise failed");
      return reply.status(502).send({ error: "generation_failed", message: "I couldn't make that change just now. Please try again." });
    }
  });
}
