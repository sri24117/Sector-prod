import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { scopedDb } from "@sector/db";
import { postizGateway, TEXT_POSTIZ_PLATFORMS, type PostizCredentials, type PostizGateway } from "@sector/connectors";
import { authenticate, requireRole, logSecurityEvent } from "../auth/middleware.js";
import { requireFeature } from "../auth/plan.js";
import { decryptJson, encryptJson } from "../lib/crypto.js";
import { redisDeliveryStore, type DeliveryStore } from "../lib/delivery-store.js";
import { missingConsent, type AssetKind } from "../content/consent.js";

export async function registerCampaignRoutes(app: FastifyInstance, overrides: { postiz?: PostizGateway; deliveries?: DeliveryStore } = {}): Promise<void> {
  const write = [authenticate, requireRole(["owner", "staff"]), requireFeature("content")];
  const connectedRead = [authenticate, requireFeature("distribution")];
  const owner = [authenticate, requireRole(["owner"]), requireFeature("distribution")];
  const gateway = () => overrides.postiz ?? postizGateway();
  const store = overrides.deliveries ?? redisDeliveryStore();
  const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => { const parsed = new Date(`${value}T00:00:00Z`); return !isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value); });

  app.post("/campaigns", { preHandler: write }, async (req, reply) => {
    const input = z.object({ contentAssetId: z.string().min(1), revision: z.number().int().positive(), date,
      channels: z.array(z.enum(["facebook", "instagram", "email", "website", "linkedin"])).min(1).max(5),
      objective: z.string().trim().min(3).max(300), assignee: z.string().trim().min(1).max(120),
    }).safeParse(req.body);
    if (!input.success) return reply.status(400).send({ error: "invalid_input", message: "Choose a draft, a valid date, channels, objective and responsible person." });
    const db = scopedDb(req.auth!.organizationId), asset = await db.contentAssets.findById(input.data.contentAssetId);
    if (!asset) return reply.status(404).send({ error: "not_found", message: "Draft not found." });
    if (asset.revision !== input.data.revision) return reply.status(409).send({ error: "stale_revision", message: "The draft changed. Reload before planning it." });
    const { channels, revision: _revision, ...entry } = input.data;
    const entries = await db.calendar.createMany([...new Set(channels)].map((channel) => ({ ...entry, channel })));
    return reply.status(201).send({ entries });
  });

  app.get("/connections/postiz", { preHandler: connectedRead }, async (req, reply) => {
    const connection = await scopedDb(req.auth!.organizationId).platformConnections.get("postiz");
    if (!connection || connection.status !== "connected") return { connected: false, channels: [] };
    try {
      const channels = await gateway().channels(decryptJson<PostizCredentials>(connection.credentialsEncrypted));
      return { connected: true, channels: channels.map((channel) => ({ ...channel, supported: !channel.disabled && (TEXT_POSTIZ_PLATFORMS as readonly string[]).includes(channel.identifier) })) };
    } catch { return reply.status(502).send({ error: "provider_unavailable", message: "Could not load Postiz channels. Check the key and workspace in Postiz." }); }
  });
  app.post("/connections/postiz", { preHandler: owner, config: { rateLimit: { max: 10, timeWindow: "10 minutes" } } }, async (req, reply) => {
    const input = z.object({ apiKey: z.string().trim().min(8).max(2000) }).safeParse(req.body);
    if (!input.success) return reply.status(400).send({ error: "invalid_input", message: "Enter the API key for this organization's dedicated Postiz workspace." });
    try { await gateway().channels(input.data); }
    catch { return reply.status(400).send({ error: "connection_failed", message: "Could not verify the Postiz key. Check the workspace and API endpoint." }); }
    await scopedDb(req.auth!.organizationId).platformConnections.upsert({ provider: "postiz", siteUrl: "https://postiz.com", credentialsEncrypted: encryptJson(input.data) });
    await logSecurityEvent({ ...req.auth!, action: "postiz_connected", result: "success" });
    return reply.status(201).send({ connected: true });
  });
  app.delete("/connections/postiz", { preHandler: owner }, async (req, reply) => {
    await scopedDb(req.auth!.organizationId).platformConnections.upsert({ provider: "postiz", siteUrl: "https://postiz.com", status: "disconnected", credentialsEncrypted: encryptJson({}) });
    await logSecurityEvent({ ...req.auth!, action: "postiz_disconnected", result: "success" });
    return reply.status(204).send();
  });

  app.post("/content/:id/postiz-draft", { preHandler: [...write, requireFeature("distribution")], config: { rateLimit: { max: 20, timeWindow: "1 hour" } } }, async (req, reply) => {
    const input = z.object({ revision: z.number().int().positive(), integrationIds: z.array(z.string().min(1).max(200)).min(1).max(5), confirm: z.literal(true) }).safeParse(req.body);
    if (!input.success) return reply.status(400).send({ error: "invalid_input", message: "Review the draft and confirm its selected channels." });
    const auth = req.auth!, db = scopedDb(auth.organizationId);
    const [asset, connection, consents] = await Promise.all([db.contentAssets.findById((req.params as { id: string }).id), db.platformConnections.get("postiz"), db.consentRecords.listActive()]);
    if (!asset) return reply.status(404).send({ error: "not_found", message: "Draft not found." });
    if (asset.revision !== input.data.revision || asset.status === "draft") return reply.status(409).send({ error: "review_required", message: "Review and approve the current draft before sending it to Postiz." });
    const missing = missingConsent(asset.beneficiaryRefs, asset.kind as AssetKind, consents);
    if (missing.length) return reply.status(403).send({ error: "consent_required", message: "Active consent is required for everyone featured.", missingConsentFor: missing });
    if (!connection || connection.status !== "connected") return reply.status(409).send({ error: "not_connected", message: "Connect this organization's Postiz workspace first." });
    const credentials = decryptJson<PostizCredentials>(connection.credentialsEncrypted), ids = [...new Set(input.data.integrationIds)].sort();
    let channels;
    try { channels = (await gateway().channels(credentials)).filter((channel) => ids.includes(channel.id)); }
    catch { return reply.status(502).send({ error: "provider_unavailable", message: "Could not verify the selected Postiz channels." }); }
    if (channels.length !== ids.length || channels.some((channel) => channel.disabled || !(TEXT_POSTIZ_PLATFORMS as readonly string[]).includes(channel.identifier))) return reply.status(400).send({ error: "channel_not_allowed", message: "Select connected text channels from this organization's Postiz workspace. Image/video channels need a manual handoff." });
    // Channel verification is a network call. Re-read authorization state after it
    // so an edit or revocation during that wait cannot send an outdated version.
    const [latest, active] = await Promise.all([db.contentAssets.findById(asset.id), db.consentRecords.listActive()]);
    if (!latest || latest.revision !== asset.revision || latest.status === "draft") return reply.status(409).send({ error: "review_required", message: "The draft changed during review. Approve its latest version before sending it." });
    const revoked = missingConsent(latest.beneficiaryRefs, latest.kind as AssetKind, active);
    if (revoked.length) return reply.status(403).send({ error: "consent_required", message: "Consent changed during review. Check the current permissions before sending.", missingConsentFor: revoked });
    const key = createHash("sha256").update(JSON.stringify([auth.organizationId, connection.id, asset.id, asset.revision, ids])).digest("hex");
    try {
      const previous = await store.get(key);
      if (previous?.state === "complete") return { status: "draft", receipts: previous.receipts, duplicate: true };
      if (previous || !await store.claim(key)) return reply.status(409).send({ error: "reconciliation_required", message: "This handoff is pending or its outcome is uncertain. Check Postiz with operations before retrying." });
    } catch { return reply.status(503).send({ error: "store_unavailable", message: "The handoff could not be safely recorded. No content was sent." }); }
    try {
      const receipts = await gateway().draft(credentials, asset.body, channels);
      await store.complete(key, receipts);
      await logSecurityEvent({ ...auth, action: "postiz_draft_created", result: "success", detail: `${asset.id}:${asset.revision}:${key}` });
      return reply.status(201).send({ status: "draft", receipts, duplicate: false });
    } catch {
      await logSecurityEvent({ ...auth, action: "postiz_draft_uncertain", result: "error", detail: key });
      return reply.status(502).send({ error: "reconciliation_required", message: "Postiz may have received this draft. Check Postiz with operations before retrying; SEctOr will not automatically send it again." });
    }
  });
}
