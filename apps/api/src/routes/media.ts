import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { scopedDb } from "@sector/db";
import { mediaFile } from "@sector/shared/media-file";
import { FORMATS, pictureIds, type DesignFormat } from "@sector/shared/studio";
import { authenticate, requireRole } from "../auth/middleware.js";
import { requireFeature } from "../auth/plan.js";
import { missingConsent, missingPhotoConsent, type AssetKind } from "../content/consent.js";
import { enqueueReportJob } from "../lib/report-queue.js";

async function approvedAsset(org: string, id: string) {
  const db = scopedDb(org);
  const asset = await db.contentAssets.findById(id);
  if (!asset || !["approved", "exported"].includes(asset.status)) return null;
  const [active, design] = await Promise.all([db.consentRecords.listActive(), db.studio.forAsset(id)]);
  const shown = design ? pictureIds(design.slides) : [];
  const people = shown.length ? (await db.brandFiles.list()).filter((f) => shown.includes(f.id)).flatMap((f) => f.people) : [];
  if (missingConsent(asset.beneficiaryRefs, asset.kind as AssetKind, active).length || missingPhotoConsent(people, active).length) return null;
  return { ...asset, design };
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
    const db = scopedDb(organizationId), { design } = asset;
    // A design decides its own file type: pictures for posters and carousels, a video for reels.
    if (design && FORMATS[design.format as DesignFormat].file !== input.data.format) return reply.code(400).send({message: "Choose the file type for this design."});
    const job = await db.media.create({assetId: asset.id, assetRevision: asset.revision, title: asset.title, format: input.data.format, pages: design?.format === "carousel" ? design.slides.length : 1});
    try { await enqueueReportJob("media", { reportId: job.id, organizationId }, "media-" + job.id); }
    catch { await db.media.update(job.id, "failed", "Worker queue unavailable."); return reply.code(503).send({message: "Could not queue the export."}); }
    return reply.code(202).send(job);
  });
  app.get<{Params: {id: string}; Querystring: {slide?: string}}>("/media/jobs/:id/file", {preHandler: write}, async (req, reply) => {
    const org = req.auth!.organizationId;
    const job = await scopedDb(org).media.get(req.params.id);
    if (!job || job.status !== "done") return reply.code(404).send({message: "File unavailable."});
    const slide = Number(req.query.slide ?? 1);
    if (!Number.isInteger(slide) || slide < 1 || slide > job.pages) return reply.code(404).send({message: "File unavailable."});
    const current = await approvedAsset(org, job.assetId);
    if (current?.revision !== job.assetRevision) return reply.code(409).send({message: "Content or consent has changed. Review and export again."});
    const path = mediaFile(job.id, job.format, slide);
    if (!await stat(path).catch(() => null)) return reply.code(410).send({message: "File expired. Create another export."});
    return reply.header("cache-control", "private, no-store").header("content-disposition", 'attachment; filename="' + (job.pages > 1 ? "slide-" + slide : "update") + '.' + job.format + '"').type(job.format === "png" ? "image/png" : "video/mp4").send(createReadStream(path));
  });
}

