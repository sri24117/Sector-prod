import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { rawDb, pool, schema } from "../src/client.js";
import { scopedDb } from "../src/tenant-scope.js";
import { revokeSession, revokeUserSessions, pruneSessions, isSessionActive } from "../src/sessions.js";
import { eq } from "drizzle-orm";

// docs/specs/database.md §2-§4: score model, approval queue, AI usage, session revocation.

const orgA = crypto.randomUUID();
const orgB = crypto.randomUUID();
let userId: string;

beforeAll(async () => {
  await rawDb.insert(schema.organizations).values([{ id: orgA, name: "A" }, { id: orgB, name: "B" }]);
  const [u] = await rawDb.insert(schema.users).values({ email: `h-${orgA}@example.org`, passwordHash: "x", name: "U" }).returning();
  userId = u!.id;
});

afterAll(async () => {
  await pool.query("DELETE FROM organizations WHERE id = ANY($1)", [[orgA, orgB]]);
  await pool.query("DELETE FROM users WHERE id = $1", [userId]);
  await pool.end();
});

const draft = (org: string) => scopedDb(org).contentAssets.create({ kind: "post", title: "t", body: "b", status: "draft", createdBy: userId });

describe("score model", () => {
  it("defaults to the quick-audit model and accepts an explicit one", async () => {
    const a = await scopedDb(orgA).audits.create({ url: "https://a.org", score: 65, runAt: new Date(), checks: [] });
    expect(a.audit.scoreModel).toBe(schema.QUICK_AUDIT_SCORE_MODEL);
    const b = await scopedDb(orgA).audits.create({ url: "https://a.org", score: 70, runAt: new Date(), scoreModel: "unified-1", checks: [] });
    expect(b.audit.scoreModel).toBe("unified-1");
  });
  it("rejects a score outside 0-100", async () => {
    await expect(scopedDb(orgA).audits.create({ url: "https://a.org", score: 101, runAt: new Date(), checks: [] })).rejects.toThrow();
    await expect(scopedDb(orgA).audits.create({ url: "https://a.org", score: -1, runAt: new Date(), checks: [] })).rejects.toThrow();
  });
});

describe("approval queue", () => {
  it("approves a draft at its revision and stamps who and when", async () => {
    const asset = await draft(orgA);
    expect(await scopedDb(orgA).contentAssets.reviewQueue()).toEqual(expect.arrayContaining([expect.objectContaining({ id: asset.id })]));
    const approved = await scopedDb(orgA).contentAssets.approve(asset.id, asset.revision, userId);
    expect(approved).toMatchObject({ status: "approved", approvedBy: userId });
    expect(approved!.approvedAt).toBeInstanceOf(Date);
    expect((await scopedDb(orgA).contentAssets.reviewQueue()).map((r) => r.id)).not.toContain(asset.id);
  });
  it("refuses a stale revision or a second approval", async () => {
    const asset = await draft(orgA);
    expect(await scopedDb(orgA).contentAssets.approve(asset.id, asset.revision + 1, userId)).toBeNull();
    await scopedDb(orgA).contentAssets.approve(asset.id, asset.revision, userId);
    expect(await scopedDb(orgA).contentAssets.approve(asset.id, asset.revision, userId)).toBeNull();
  });
  it("editing clears the approval", async () => {
    const asset = await draft(orgA);
    await scopedDb(orgA).contentAssets.approve(asset.id, asset.revision, userId);
    const edited = await scopedDb(orgA).contentAssets.edit(asset.id, asset.revision, { title: "t2", body: "b2", beneficiaryRefs: [], facts: [] });
    expect(edited).toMatchObject({ status: "draft", approvedBy: null, approvedAt: null });
  });
  it("another organization cannot approve or see the draft", async () => {
    const asset = await draft(orgA);
    expect(await scopedDb(orgB).contentAssets.approve(asset.id, asset.revision, userId)).toBeNull();
    expect((await scopedDb(orgB).contentAssets.reviewQueue()).map((r) => r.id)).not.toContain(asset.id);
    expect((await scopedDb(orgA).contentAssets.findById(asset.id))!.status).toBe("draft");
  });
  it("the database refuses an unknown status", async () => {
    const asset = await draft(orgA);
    await expect(rawDb.update(schema.contentAssets).set({ status: "published" }).where(eq(schema.contentAssets.id, asset.id))).rejects.toThrow();
  });
  it("the older transition() path still stamps approvedAt", async () => {
    const asset = await draft(orgA);
    const row = await scopedDb(orgA).contentAssets.transition(asset.id, asset.revision, ["draft"], "approved");
    expect(row!.approvedAt).toBeInstanceOf(Date);
  });
});

describe("ai usage", () => {
  it("sums only this organization's usage since a date", async () => {
    const since = new Date(Date.now() - 1000);
    await scopedDb(orgA).aiUsage.record({ userId, provider: "anthropic", model: "m", inputTokens: 100, outputTokens: 50 });
    await scopedDb(orgA).aiUsage.record({ userId, provider: "anthropic", model: "m", inputTokens: 10, outputTokens: 5 });
    await scopedDb(orgB).aiUsage.record({ userId, provider: "anthropic", model: "m", inputTokens: 999, outputTokens: 999 });
    expect(await scopedDb(orgA).aiUsage.tokensSince(since)).toEqual({ inputTokens: 110, outputTokens: 55, calls: 2 });
    expect(await scopedDb(orgA).aiUsage.tokensSince(new Date(Date.now() + 60_000))).toEqual({ inputTokens: 0, outputTokens: 0, calls: 0 });
  });
  it("rejects negative token counts", async () => {
    await expect(scopedDb(orgA).aiUsage.record({ userId, provider: "p", model: "m", inputTokens: -1, outputTokens: 0 })).rejects.toThrow();
  });
});

describe("session revocation", () => {
  const session = async (tokenHash: string, expiresInMs = 86_400_000) =>
    (await rawDb.insert(schema.sessions).values({ tokenHash, userId, expiresAt: new Date(Date.now() + expiresInMs) }).returning())[0]!;
  const get = async (tokenHash: string) => (await rawDb.select().from(schema.sessions).where(eq(schema.sessions.tokenHash, tokenHash)))[0]!;

  it("revokes one session and pulls its expiry back so expiry-only checks reject it", async () => {
    const t = `t-${crypto.randomUUID()}`;
    await session(t);
    expect(await revokeSession(t, "logout")).toBe(true);
    const row = await get(t);
    expect(row.revokedReason).toBe("logout");
    expect(row.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
    expect(isSessionActive(row)).toBe(false);
    expect(await revokeSession(t, "logout")).toBe(false);
  });
  it("revokes all of a user's sessions except the caller's", async () => {
    const keep = `k-${crypto.randomUUID()}`, other = `o-${crypto.randomUUID()}`;
    await session(keep); await session(other);
    expect(await revokeUserSessions(userId, "logout_all", { exceptTokenHash: keep })).toBeGreaterThanOrEqual(1);
    expect(isSessionActive(await get(keep))).toBe(true);
    expect(isSessionActive(await get(other))).toBe(false);
  });
  it("prunes long-dead sessions and keeps live ones", async () => {
    const dead = `d-${crypto.randomUUID()}`, live = `l-${crypto.randomUUID()}`;
    await session(dead, -40 * 86_400_000); await session(live);
    expect(await pruneSessions(30)).toBeGreaterThanOrEqual(1);
    expect((await rawDb.select().from(schema.sessions).where(eq(schema.sessions.tokenHash, dead))).length).toBe(0);
    expect(isSessionActive(await get(live))).toBe(true);
    await expect(pruneSessions(0)).rejects.toThrow();
  });
  it("rejects an unknown revoke reason", async () => {
    const t = `r-${crypto.randomUUID()}`;
    await session(t);
    await expect(rawDb.update(schema.sessions).set({ revokedReason: "because" as never }).where(eq(schema.sessions.tokenHash, t))).rejects.toThrow();
  });
});
