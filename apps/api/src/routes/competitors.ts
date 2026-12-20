import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { scopedDb } from "@sector/db";
import { inspectBrandSite, runAudit, type BrandSnapshot } from "@sector/crawler";
import { authenticate, requireRole } from "../auth/middleware.js";
import { requireFeature } from "../auth/plan.js";
import { normalizeUrl } from "./audit.js";
import { isSafePublicUrl } from "../lib/ssrf.js";
import { withAuditSlot, BUSY } from "../lib/audit-slots.js";

export type BrandInspector = (url: string, signal: AbortSignal) => Promise<BrandSnapshot>;
/** The same 0-100 visibility score as the website check, so NGOs compare like with like. */
export type PeerScorer = (url: string, signal: AbortSignal) => Promise<number>;
const auditScore: PeerScorer = async (url, signal) => (await runAudit(url, { allowUrl: isSafePublicUrl, signal })).score;

export async function registerCompetitorRoutes(app: FastifyInstance, inspect: BrandInspector = inspectBrandSite, score: PeerScorer | null = auditScore): Promise<void> {
  app.post("/brand/compare", { preHandler: [authenticate, requireRole(["owner", "staff"]), requireFeature("peer_comparison")], config: { rateLimit: { max: 5, timeWindow: "10 minutes" } } }, async (req, reply) => {
    const input = z.object({ peers: z.array(z.string().trim().min(1).max(2048)).min(1).max(2) }).safeParse(req.body);
    if (!input.success) return reply.status(400).send({ error: "invalid_input", message: "Choose one or two public website addresses." });
    const profile = await scopedDb(req.auth!.organizationId).organizationProfile.get();
    if (!profile?.websiteUrl) return reply.status(400).send({ error: "website_required", message: "Save your own website in Organization Profile first." });
    const urls = [profile.websiteUrl, ...input.data.peers].map(normalizeUrl);
    if (urls.some((url) => !url) || new Set(urls.map((url) => url ? new URL(url).hostname.replace(/^www\./, "") : "")).size !== urls.length) return reply.status(400).send({ error: "invalid_input", message: "Use different public websites for your organization and each peer." });
    if (!(await Promise.all(urls.map((url) => isSafePublicUrl(url!)))).every(Boolean)) return reply.status(400).send({ error: "url_not_allowed", message: "Only public HTTP or HTTPS websites can be compared." });
    const slot = await withAuditSlot(async () => {
      const rows: { own: boolean; requestedUrl: string; snapshot: BrandSnapshot | null; score: number | null; error: string | null }[] = [];
      for (const [index, url] of urls.entries()) {
        let visibility: number | null = null;
        try { visibility = score ? await score(url!, AbortSignal.timeout(20_000)) : null; } catch { /* The comparison still shows the signals without a score. */ }
        try { rows.push({ own: index === 0, requestedUrl: url!, snapshot: await inspect(url!, AbortSignal.timeout(12_000)), score: visibility, error: null }); }
        catch { rows.push({ own: index === 0, requestedUrl: url!, snapshot: null, score: visibility, error: "Could not check this website. It may block automated requests, require JavaScript or be unavailable." }); }
      }
      return rows;
    });
    if (!slot) return reply.status(503).send(BUSY);
    return { sites: slot.value, method: "Delivered homepage HTML only. The score is the same 0 to 100 check as your own website check. These six observable signals do not measure brand quality, search rankings, traffic or social reach. Compare organizations serving similar audiences. Results are not stored." };
  });
}
