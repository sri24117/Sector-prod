import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { scopedDb } from "@sector/db";
import { mediaFile } from "@sector/shared/media-file";
import { authenticate, requireRole } from "../auth/middleware.js";
import { requireFeature } from "../auth/plan.js";
import { missingConsent, type AssetKind } from "../content/consent.js";
import { enqueueReportJob } from "../lib/report-queue.js";

async function approvedAsset(org: string, id: string) {
  const db = scopedDb(org);
  const asset = await db.contentAssets.findById(id);
  if (!asset || !["approved", "exported"].includes(asset.status)) return null;
  const missing = missingConsent(asset.beneficiaryRefs, asset.kind as AssetKind, await db.consentRecords.listActive());
  return missing.length ? null : asset;
}

export async function registerMediaRoutes(app: FastifyInstance) {
  const read = [authenticate, requireFeature("design_video")];
  const write = [...read, requireRole(["owner", "staff"])];
  app.get("/media/jobs", { preHandler: read }, req => scopedDb(req.auth!.organizationId).media.list());
  app.post("/media/jobs", { preHandler: write, config: {rateLimit: {max: 8, timeWindow: "1 hour"}} }, async (req, reply) => {
    const input = z.object({assetId: z.string().min(1).max(128), format: z.enum(["png", "mp4"])}).strict().safeParse(req.body);
    if (!input.success) return reply.code(400).send({message: "Choose approved content and a format."});
    const organizationId = req.auth!.organizationId;
    const asset = await approvedAsset(organizationId, input.data.assetId);
    if (!asset) return reply.code(409).send({message: "Approve the content and confirm active consent first."});
    const db = scopedDb(organizationId);
    const job = await db.media.create({assetId: asset.id, assetRevision: asset.revision, title: asset.title, format: input.data.format});
    try { await enqueueReportJob("media", { reportId: job.id, organizationId }, "media-" + job.id); }
    catch { await db.media.update(job.id, "failed", "Worker queue unavailable."); return reply.code(503).send({message: "Could not queue the export."}); }
    return reply.code(202).send(job);
  });
  app.get<{Params: {id: string}}>("/media/jobs/:id/file", {preHandler: write}, async (req, reply) => {
    const org = req.auth!.organizationId;
    const job = await scopedDb(org).media.get(req.params.id);
    if (!job || job.status !== "done") return reply.code(404).send({message: "File unavailable."});
    const current = await approvedAsset(org, job.assetId);
    if (current?.revision !== job.assetRevision) return reply.code(409).send({message: "Content or consent has changed. Review and export again."});
    const path = mediaFile(job.id, job.format);
    if (!await stat(path).catch(() => null)) return reply.code(410).send({message: "File expired. Create another export."});
    return reply.header("cache-control", "private, no-store").header("content-disposition", 'attachment; filename="update.' + job.format + '"').type(job.format === "png" ? "image/png" : "video/mp4").send(createReadStream(path));
  });
}

