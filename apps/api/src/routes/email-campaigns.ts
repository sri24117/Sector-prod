import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { scopedDb } from "@sector/db";
import {
  EMAIL_TOOL_NAMES, EMAIL_TOOL_PROVIDERS, EmailToolError, emailHtml, emailToolGateway,
  type EmailToolGateway, type EmailToolProvider,
} from "@sector/connectors";
import { authenticate, requireRole, logSecurityEvent } from "../auth/middleware.js";
import { requireFeature } from "../auth/plan.js";
import { decryptJson, encryptJson } from "../lib/crypto.js";
import { missingConsent } from "../content/consent.js";

// Email campaigns (pricing handoff, 20 Dec 2026): drafted in SEctOr, then created as an unsent
// draft in the NGO's own Mailchimp or Brevo account. SEctOr never sends email. The NGO's team
// reviews and sends it from their tool. Growth and above (plan_configs.emailToolConnection).

interface StoredEmailTool { provider: EmailToolProvider; apiKey: string; audienceId: string | null }
const ROW = "email_tool";
/** Longer than one attempt can take, and time for a new draft to show up in the provider's list. */
const CONFIRM_WAIT_MS = 2 * 60_000;
const HOME: Record<EmailToolProvider, string> = { mailchimp: "https://mailchimp.com", brevo: "https://www.brevo.com" };

export async function registerEmailCampaignRoutes(app: FastifyInstance, gatewayOverride?: (provider: EmailToolProvider) => EmailToolGateway): Promise<void> {
  const gateway = (provider: EmailToolProvider) => gatewayOverride?.(provider) ?? emailToolGateway(provider);
  const read = [authenticate, requireFeature("email_tool")];
  const owner = [authenticate, requireRole(["owner"]), requireFeature("email_tool")];
  const write = [authenticate, requireRole(["owner", "staff"]), requireFeature("email_tool")];

  async function stored(organizationId: string): Promise<StoredEmailTool | null> {
    const row = await scopedDb(organizationId).platformConnections.get(ROW);
    if (!row || row.status !== "connected") return null;
    return decryptJson<StoredEmailTool>(row.credentialsEncrypted);
  }
  const providerError = (err: unknown) => err instanceof EmailToolError && err.status === 401
    ? { status: 400, body: { error: "email_tool_rejected_key", message: "Your email tool did not accept that key. Check it and try again." } }
    : err instanceof EmailToolError && err.status < 500 && err.status !== 429
      ? { status: 409, body: { error: "email_tool_refused", message: err.message } }
      : { status: 502, body: { error: "email_tool_unavailable", message: "Your email tool did not answer. Try again in a few minutes." } };

  app.get("/connections/email-tool", { preHandler: read }, async (req, reply) => {
    const tool = await stored(req.auth!.organizationId);
    if (!tool) return { connected: false, providers: EMAIL_TOOL_PROVIDERS.map((id) => ({ id, name: EMAIL_TOOL_NAMES[id] })) };
    try {
      const audiences = await gateway(tool.provider).audiences(tool);
      return { connected: true, provider: tool.provider, providerName: EMAIL_TOOL_NAMES[tool.provider], audienceId: tool.audienceId, audiences };
    } catch (err) { const e = providerError(err); return reply.status(e.status).send(e.body); }
  });

  // Owners connect the tool. The key is checked by listing the mailing lists, then stored encrypted.
  app.post("/connections/email-tool", { preHandler: owner, config: { rateLimit: { max: 10, timeWindow: "10 minutes" } } }, async (req, reply) => {
    const input = z.object({ provider: z.enum(EMAIL_TOOL_PROVIDERS), apiKey: z.string().trim().min(8).max(500) }).safeParse(req.body);
    if (!input.success) return reply.status(400).send({ error: "invalid_input", message: "Choose Mailchimp or Brevo and paste its API key." });
    let audiences;
    try { audiences = await gateway(input.data.provider).audiences(input.data); } catch (err) { const e = providerError(err); return reply.status(e.status).send(e.body); }
    const audienceId = audiences.length === 1 ? audiences[0]!.id : null;
    await scopedDb(req.auth!.organizationId).platformConnections.upsert({ provider: ROW, siteUrl: HOME[input.data.provider], credentialsEncrypted: encryptJson({ ...input.data, audienceId } satisfies StoredEmailTool) });
    await logSecurityEvent({ ...req.auth!, action: "email_tool_connected", result: "success", detail: input.data.provider });
    return reply.status(201).send({ connected: true, provider: input.data.provider, providerName: EMAIL_TOOL_NAMES[input.data.provider], audienceId, audiences });
  });

  app.patch("/connections/email-tool", { preHandler: owner }, async (req, reply) => {
    const input = z.object({ audienceId: z.string().trim().min(1).max(100) }).safeParse(req.body);
    if (!input.success) return reply.status(400).send({ error: "invalid_input", message: "Choose a mailing list." });
    const tool = await stored(req.auth!.organizationId);
    if (!tool) return reply.status(409).send({ error: "not_connected", message: "Connect your email tool first." });
    let audiences;
    try { audiences = await gateway(tool.provider).audiences(tool); } catch (err) { const e = providerError(err); return reply.status(e.status).send(e.body); }
    if (!audiences.some((a) => a.id === input.data.audienceId)) return reply.status(400).send({ error: "unknown_list", message: "That mailing list is not in your email tool." });
    await scopedDb(req.auth!.organizationId).platformConnections.upsert({ provider: ROW, siteUrl: HOME[tool.provider], credentialsEncrypted: encryptJson({ ...tool, audienceId: input.data.audienceId }) });
    return { connected: true, provider: tool.provider, providerName: EMAIL_TOOL_NAMES[tool.provider], audienceId: input.data.audienceId, audiences };
  });

  app.delete("/connections/email-tool", { preHandler: owner }, async (req) => {
    await scopedDb(req.auth!.organizationId).platformConnections.upsert({ provider: ROW, siteUrl: "https://sector.invalid", status: "disconnected", credentialsEncrypted: encryptJson({}) });
    await logSecurityEvent({ ...req.auth!, action: "email_tool_disconnected", result: "success" });
    return { connected: false };
  });

  // Creates the approved campaign as an unsent draft in the NGO's email tool, once per version.
  app.post("/content/:id/email-draft", { preHandler: write, config: { rateLimit: { max: 20, timeWindow: "1 hour" } } }, async (req, reply) => {
    const input = z.object({ revision: z.number().int().positive(), confirm: z.literal(true) }).safeParse(req.body);
    if (!input.success) return reply.status(400).send({ error: "invalid_input", message: "Confirm that you reviewed this version." });
    const auth = req.auth!, db = scopedDb(auth.organizationId);
    const asset = await db.contentAssets.findById((req.params as { id: string }).id);
    if (!asset || asset.kind !== "email_campaign") return reply.status(404).send({ error: "not_found", message: "Email campaign not found." });
    if (asset.revision !== input.data.revision) return reply.status(409).send({ error: "stale_revision", message: "This campaign changed. Review the latest version first." });
    if (asset.status === "draft") return reply.status(409).send({ error: "not_approved", message: "Approve this campaign before sending it to your email tool." });
    const missing = missingConsent(asset.beneficiaryRefs, "email_campaign", await db.consentRecords.listActive());
    if (missing.length) {
      await logSecurityEvent({ organizationId: auth.organizationId, userId: auth.userId, action: "email_draft_blocked_no_consent", result: "denied", detail: asset.id });
      return reply.status(403).send({ error: "consent_required", message: "Blocked: no active consent on file for the people featured.", missingConsentFor: missing });
    }
    const tool = await stored(auth.organizationId);
    if (!tool) return reply.status(409).send({ error: "not_connected", message: "Connect your email tool first." });
    if (!tool.audienceId) return reply.status(409).send({ error: "list_required", message: "Choose the mailing list for your campaigns first." });
    const org = await db.organization.get();
    const lines = asset.body.trim().split("\n"), name = EMAIL_TOOL_NAMES[tool.provider];
    const { state, handoff } = await db.emailCampaignHandoffs.claim({ contentAssetId: asset.id, revision: asset.revision, provider: tool.provider, createdBy: auth.userId }, CONFIRM_WAIT_MS);
    const answer = (status: 200 | 201, campaignId: string | null, duplicate: boolean, recovered = false) => reply.status(status).send({ provider: tool.provider, providerName: name, campaignId, duplicate, recovered });
    if (state === "done") return answer(200, handoff.externalId, true);
    if (state === "wait") return reply.status(409).send({ error: "email_draft_in_progress", message: `SEctOr is still confirming this draft with ${name}. Wait two minutes, then try again.` });

    // The reference makes the title unique, so a later search can't pick up a different campaign.
    const draft = {
      audienceId: tool.audienceId, subject: asset.title, title: `${asset.title} (SEctOr ${handoff.id.slice(0, 8)}, version ${asset.revision})`,
      previewText: (lines[0] ?? "").slice(0, 140), html: emailHtml(asset.body), text: asset.body, fromName: org?.name ?? "SEctOr",
    };
    const unconfirmed = () => reply.status(502).send({ error: "email_draft_unconfirmed", message: `${name} did not confirm the draft, so it may or may not be there. Wait two minutes, then try again. SEctOr will look for it before making another.` });
    let campaignId: string | null = null, recovered = false;
    if (state === "check") {
      // If the search fails the handoff stays open, so nothing is created on a guess.
      try { campaignId = await gateway(tool.provider).findDraft(tool, draft, new Date(handoff.createdAt.getTime() - 60 * 60_000)); recovered = campaignId !== null; }
      catch (err) { req.log.error({ err }, "email draft search failed"); return unconfirmed(); }
    }
    if (!campaignId) {
      try { campaignId = await gateway(tool.provider).createDraft(tool, draft); }
      catch (err) {
        if (!(err instanceof EmailToolError) || err.mayExist) { req.log.error({ err }, "email draft not confirmed"); return unconfirmed(); }
        await db.emailCampaignHandoffs.release(handoff.id);
        const e = providerError(err); return reply.status(e.status).send(e.body);
      }
    }
    try { await db.emailCampaignHandoffs.confirm(handoff.id, campaignId); }
    catch (err) { req.log.error({ err }, "email draft id not saved"); return unconfirmed(); }
    await logSecurityEvent({ organizationId: auth.organizationId, userId: auth.userId, action: recovered ? "email_draft_recovered" : "email_draft_created", result: "success", detail: `${asset.id}:${asset.revision}:${tool.provider}` });
    return answer(recovered ? 200 : 201, campaignId, recovered, recovered);
  });

  app.get("/content/:id/email-drafts", { preHandler: read }, async (req) =>
    scopedDb(req.auth!.organizationId).emailCampaignHandoffs.listForAsset((req.params as { id: string }).id));
}
