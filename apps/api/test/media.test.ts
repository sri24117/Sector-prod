import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { pool, rawDb, schema, scopedDb } from "@sector/db";
import { mediaFile } from "@sector/shared/media-file";

// Design and video exports: plan and role gates, approval and consent before use, tenant isolation.
const enqueue = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => undefined));
vi.mock("../src/lib/report-queue.js", async (original) => ({ ...(await original<object>()), enqueueReportJob: enqueue }));
const { buildApp } = await import("../src/app.js");

let app: FastifyInstance; let n = 0;
const dir = mkdtempSync(join(tmpdir(), "sector-media-api-"));

async function org(plan: string) {
  const res = await app.inject({ method: "POST", url: "/auth/signup", remoteAddress: `192.0.2.${++n}`, payload: { acceptTerms: true, organizationName: `Media ${n}`, name: "Owner", email: `media${n}@example.org`, password: "long-enough-password", websiteUrl: `https://media${n}.example.org` } });
  expect(res.statusCode).toBe(201);
  const c = res.cookies.find((x) => x.name === "sector_session")!;
  const { organizationId: orgId, userId } = res.json() as { organizationId: string; userId: string };
  await rawDb.update(schema.organizations).set({ plan }).where(eq(schema.organizations.id, orgId));
  return { cookie: `${c.name}=${c.value}`, orgId, userId, ip: `198.51.100.${n}` };
}
type Org = Awaited<ReturnType<typeof org>>;
const call = (o: Org, method: "GET" | "POST", url: string, payload?: unknown) => app.inject({ method, url, remoteAddress: o.ip, headers: { cookie: o.cookie }, payload: payload as never });
async function asset(o: Org, over: Partial<typeof schema.contentAssets.$inferInsert> = {}) {
  const [a] = await rawDb.insert(schema.contentAssets).values({ organizationId: o.orgId, kind: "social_post", title: "Every child can read", body: "b", status: "approved", createdBy: o.userId, ...over }).returning();
  return a!;
}
async function finishedJob(o: Org, assetId: string) {
  const job = await scopedDb(o.orgId).media.create({ assetId, assetRevision: 1, title: "t", format: "png" });
  await scopedDb(o.orgId).media.update(job.id, "done");
  writeFileSync(mediaFile(job.id, "png"), "png-bytes");
  return job.id;
}

beforeAll(async () => { vi.stubEnv("MEDIA_STORAGE_DIR", dir); app = await buildApp(); await app.ready(); });
beforeEach(() => { enqueue.mockReset(); enqueue.mockResolvedValue(undefined); });
afterAll(async () => {
  await pool.query("TRUNCATE organizations, users, memberships, organization_profiles, sessions, security_event_log, funnel_events CASCADE");
  await app.close(); await pool.end(); vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true });
});

describe("media exports", () => {
  it("queues approved content and serves the finished file as a private download", async () => {
    const o = await org("pro"); const a = await asset(o);
    const res = await call(o, "POST", "/media/jobs", { assetId: a.id, format: "png" });
    expect(res.statusCode).toBe(202);
    const { id } = res.json() as { id: string };
    expect(enqueue).toHaveBeenCalledWith("media", { reportId: id, organizationId: o.orgId }, "media-" + id);
    expect((await call(o, "GET", `/media/jobs/${id}/file`)).statusCode).toBe(404); // still queued
    const file = await call(o, "GET", `/media/jobs/${await finishedJob(o, a.id)}/file`);
    expect(file.statusCode).toBe(200);
    expect(file.headers).toMatchObject({ "content-type": "image/png", "cache-control": "private, no-store" });
    expect(file.body).toBe("png-bytes");
  });

  it("refuses visitors without a session, plans below Pro, and viewers", async () => {
    expect((await app.inject({ method: "GET", url: "/media/jobs" })).statusCode).toBe(401);
    const growth = await org("growth");
    expect((await call(growth, "POST", "/media/jobs", { assetId: (await asset(growth)).id, format: "png" })).statusCode).toBe(403);
    const o = await org("pro"); const a = await asset(o); const done = await finishedJob(o, a.id);
    await rawDb.update(schema.memberships).set({ role: "viewer" }).where(eq(schema.memberships.userId, o.userId));
    expect((await call(o, "GET", "/media/jobs")).statusCode).toBe(200);
    expect((await call(o, "POST", "/media/jobs", { assetId: a.id, format: "png" })).statusCode).toBe(403);
    expect((await call(o, "GET", `/media/jobs/${done}/file`)).statusCode).toBe(403);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("refuses drafts and bad input, and records a failed job when the queue is down", async () => {
    const o = await org("pro");
    expect((await call(o, "POST", "/media/jobs", { assetId: (await asset(o, { status: "draft" })).id, format: "png" })).statusCode).toBe(409);
    const a = await asset(o);
    expect((await call(o, "POST", "/media/jobs", { assetId: a.id, format: "gif" })).statusCode).toBe(400);
    expect(enqueue).not.toHaveBeenCalled();
    enqueue.mockRejectedValueOnce(new Error("redis down"));
    expect((await call(o, "POST", "/media/jobs", { assetId: a.id, format: "mp4" })).statusCode).toBe(503);
    expect((await call(o, "GET", "/media/jobs")).json()).toMatchObject([{ status: "failed", format: "mp4" }]);
  });

  it("CONSENT: needs an active consent to create an export, and again to download it", async () => {
    const o = await org("pro"); const a = await asset(o, { beneficiaryRefs: ["Asha Devi"] });
    expect((await call(o, "POST", "/media/jobs", { assetId: a.id, format: "png" })).statusCode).toBe(409);
    const [consent] = await rawDb.insert(schema.consentRecords).values({ organizationId: o.orgId, subjectName: "Asha Devi", scope: "story" }).returning();
    expect((await call(o, "POST", "/media/jobs", { assetId: a.id, format: "png" })).statusCode).toBe(202);
    const done = await finishedJob(o, a.id);
    expect((await call(o, "GET", `/media/jobs/${done}/file`)).statusCode).toBe(200);
    await rawDb.update(schema.consentRecords).set({ revokedAt: new Date() }).where(eq(schema.consentRecords.id, consent!.id));
    expect((await call(o, "GET", `/media/jobs/${done}/file`)).statusCode).toBe(409);
  });

  it("refuses a download after the content was edited, and says when the file has expired", async () => {
    const o = await org("pro"); const a = await asset(o); const done = await finishedJob(o, a.id);
    rmSync(mediaFile(done, "png"));
    expect((await call(o, "GET", `/media/jobs/${done}/file`)).statusCode).toBe(410);
    await rawDb.update(schema.contentAssets).set({ revision: 2 }).where(eq(schema.contentAssets.id, a.id));
    expect((await call(o, "GET", `/media/jobs/${done}/file`)).statusCode).toBe(409);
  });

  it("CROSS-TENANT: another organization can't list, use or download", async () => {
    const o = await org("pro"); const other = await org("pro"); const a = await asset(o); const done = await finishedJob(o, a.id);
    expect((await call(other, "GET", "/media/jobs")).json()).toEqual([]);
    expect((await call(other, "POST", "/media/jobs", { assetId: a.id, format: "png" })).statusCode).toBe(409);
    expect((await call(other, "GET", `/media/jobs/${done}/file`)).statusCode).toBe(404);
    expect(enqueue).not.toHaveBeenCalled();
  });
});
