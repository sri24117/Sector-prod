import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { pool, rawDb, schema } from "@sector/db";
import { extractBrandSnapshot } from "@sector/crawler";
import type { PostizGateway, PostizReceipt } from "@sector/connectors";
import type { DeliveryStore } from "../src/lib/delivery-store.js";
import { buildApp } from "../src/app.js";

const deliveries = new Map<string, { state: "pending" | "complete"; receipts?: PostizReceipt[] }>();
const store: DeliveryStore = {
  async get(key) { return deliveries.get(key) ?? null; },
  async claim(key) { if (deliveries.has(key)) return false; deliveries.set(key, { state: "pending" }); return true; },
  async complete(key, receipts) { deliveries.set(key, { state: "complete", receipts }); },
};
const draft = vi.fn(async () => [{ postId: "post-1", integration: "channel-1" }]);
const postiz: PostizGateway = {
  async channels() { return [{ id: "channel-1", identifier: "linkedin", name: "Demo NGO", disabled: false }]; }, draft,
};
const inspector = vi.fn(async (url: string) => extractBrandSnapshot('<html><head><title>Community education and reading</title><meta name="description" content="We help rural communities build reading habits through local volunteer programs."></head><body><main><h1>Learning together</h1><h2>Our impact</h2><p>120 students joined this year.</p><a href="/donate">Donate</a></main></body></html>', url));
let app: FastifyInstance;
type Account = { cookie: string; org: string; user: string };
async function signup(tag: string): Promise<Account> {
  const response = await app.inject({ method: "POST", url: "/auth/signup", remoteAddress: `192.0.2.${tag === "alpha" ? 1 : 2}`, payload: { acceptTerms: true, organizationName: `Studio ${tag}`, name: "Demo owner", email: `${tag}@studio.test`, password: "long-enough-password", websiteUrl: "https://example.org/" } });
  expect(response.statusCode).toBe(201);
  const session = response.cookies.find((cookie) => cookie.name === "sector_session")!;
  return { cookie: `${session.name}=${session.value}`, org: response.json().organizationId, user: response.json().userId };
}
const call = (account: Account, method: "GET" | "POST" | "PUT" | "PATCH", url: string, payload?: unknown) => app.inject({ method, url, headers: { cookie: account.cookie }, payload: payload as never });
const plan = (account: Account, value: string) => rawDb.update(schema.organizations).set({ plan: value }).where(eq(schema.organizations.id, account.org));
let alpha: Account, beta: Account, assetId: string;
beforeAll(async () => { app = await buildApp({ postiz, deliveries: store, brandInspector: inspector }); await app.ready(); alpha = await signup("alpha"); beta = await signup("beta"); });
afterAll(async () => { await app.close(); await pool.query("TRUNCATE organizations, users, sessions, security_event_log CASCADE"); await pool.end(); });

describe("workspace access and plan readiness", () => {
  it("uses the same entitlement matrix for Free, Starter, Growth and Pro", async () => {
    for (const value of ["free", "starter", "growth", "pro"]) {
      await plan(alpha, value);
      const capabilities = await call(alpha, "GET", "/organization/capabilities");
      expect(capabilities.statusCode).toBe(200);
      expect(capabilities.json()).toMatchObject({ plan: value, features: { content: { included: value !== "free" }, distribution: { included: ["growth", "pro"].includes(value) }, ad_grants: { included: value === "pro" } } });
      expect((await call(alpha, "GET", "/content")).statusCode).toBe(value === "free" ? 403 : 200);
      expect((await call(alpha, "GET", "/connections/postiz")).statusCode).toBe(["growth", "pro"].includes(value) ? 200 : 403);
      expect(capabilities.body).not.toContain("credentialsEncrypted");
    }
    expect((await app.inject({ method: "POST", url: "/assistant", payload: { message: "hello" } })).statusCode).toBe(401);
  });
  it("gives honest plan-aware guide replies without calling an LLM", async () => {
    await plan(alpha, "free");
    const result = await call(alpha, "POST", "/assistant", { message: "How do I write a draft?" });
    expect(result.statusCode).toBe(200); expect(result.json().text).toContain("Starter"); expect(result.json().mode).toBe("product-guide");
    expect((await call(alpha, "POST", "/assistant", { message: "a".repeat(1201) })).statusCode).toBe(400);
  });
});

describe("content to campaign to Postiz", () => {
  it("persists one calendar entry per selected channel, without duplicating content", async () => {
    await plan(alpha, "starter");
    const asset = await call(alpha, "POST", "/content", { kind: "social_post", title: "November reading update", body: "120 students joined our reading circles.", facts: ["Demo program register, November: 120 students."], beneficiaryRefs: [], noBeneficiaryIdentified: true });
    expect(asset.statusCode).toBe(201); assetId = asset.json().id;
    const input = { contentAssetId: assetId, revision: 1, channels: ["facebook", "linkedin", "facebook"], date: "2026-12-03", objective: "Invite local volunteers", assignee: "Demo owner" };
    const response = await call(alpha, "POST", "/campaigns", input);
    expect(response.statusCode).toBe(201); expect(response.json().entries).toHaveLength(2);
    expect((await call(alpha, "GET", "/calendar")).json()).toHaveLength(2);
    expect((await call(alpha, "GET", "/content")).json()).toHaveLength(1);
    expect((await call(alpha, "POST", "/campaigns", { ...input, date: "2026-02-30" })).statusCode).toBe(400);
    expect((await call(alpha, "POST", "/campaigns", { ...input, revision: 2 })).statusCode).toBe(409);
    await plan(beta, "starter"); expect((await call(beta, "POST", "/campaigns", input)).statusCode).toBe(404);
  });
  it("requires Growth, owner setup, approval, current revision and own connected channels", async () => {
    expect((await call(alpha, "POST", "/connections/postiz", { apiKey: "test-api-key" })).statusCode).toBe(403);
    await plan(alpha, "growth");
    expect((await call(alpha, "POST", "/connections/postiz", { apiKey: "test-api-key" })).statusCode).toBe(201);
    const connection = await call(alpha, "GET", "/connections/postiz"); expect(connection.body).not.toContain("test-api-key");
    const send = { revision: 1, integrationIds: ["channel-1"], confirm: true };
    expect((await call(alpha, "POST", `/content/${assetId}/postiz-draft`, send)).statusCode).toBe(409);
    await call(alpha, "POST", `/content/${assetId}/approve`, { revision: 1 });
    expect((await call(alpha, "POST", `/content/${assetId}/postiz-draft`, { ...send, revision: 2 })).statusCode).toBe(409);
    expect((await call(alpha, "POST", `/content/${assetId}/postiz-draft`, { ...send, integrationIds: ["another-workspace"] })).statusCode).toBe(400);
    await plan(beta, "growth"); expect((await call(beta, "POST", `/content/${assetId}/postiz-draft`, send)).statusCode).toBe(404);
    const first = await call(alpha, "POST", `/content/${assetId}/postiz-draft`, send);
    expect(first.statusCode).toBe(201); expect(first.json().status).toBe("draft");
    const again = await call(alpha, "POST", `/content/${assetId}/postiz-draft`, send);
    expect(again.statusCode).toBe(200); expect(again.json().duplicate).toBe(true); expect(draft).toHaveBeenCalledTimes(1);
  });
  it("blocks viewers and rechecks consent even after approval", async () => {
    const asset = await call(alpha, "POST", "/content", { kind: "case_study", title: "A fictional community story", body: "Demo Person helped create a reading circle.", facts: ["A fictional story for testing."], beneficiaryRefs: ["Demo Person"] });
    const id = asset.json().id; await call(alpha, "POST", `/content/${id}/approve`, { revision: 1 });
    const send = { revision: 1, integrationIds: ["channel-1"], confirm: true };
    expect((await call(alpha, "POST", `/content/${id}/postiz-draft`, send)).statusCode).toBe(403);
    await call(beta, "POST", "/consents", { subjectName: "Demo Person", scope: "all", evidenceNote: "Another organization's permission" });
    expect((await call(alpha, "POST", `/content/${id}/postiz-draft`, send)).statusCode).toBe(403);
    const permission = await call(alpha, "POST", "/consents", { subjectName: "Demo Person", scope: "story", evidenceNote: "Test-only fictional permission" });
    await call(alpha, "POST", `/consents/${permission.json().id}/revoke`);
    expect((await call(alpha, "POST", `/content/${id}/postiz-draft`, send)).statusCode).toBe(403);
    await rawDb.update(schema.memberships).set({ role: "viewer" }).where(eq(schema.memberships.userId, alpha.user));
    expect((await call(alpha, "POST", `/content/${assetId}/postiz-draft`, send)).statusCode).toBe(403);
    expect((await call(alpha, "POST", "/connections/postiz", { apiKey: "another-test-key" })).statusCode).toBe(403);
    await rawDb.update(schema.memberships).set({ role: "owner" }).where(eq(schema.memberships.userId, alpha.user));
  });
  it("keeps an uncertain external outcome blocked instead of sending a second time", async () => {
    const item = await call(alpha, "POST", "/content", { kind: "social_post", title: "Uncertain handoff test", body: "Test text for a provider timeout.", facts: ["Fictional test data."], beneficiaryRefs: [], noBeneficiaryIdentified: true });
    await call(alpha, "POST", `/content/${item.json().id}/approve`, { revision: 1 });
    draft.mockRejectedValueOnce(new Error("Timed out after possible receipt"));
    const send = { revision: 1, integrationIds: ["channel-1"], confirm: true };
    expect((await call(alpha, "POST", `/content/${item.json().id}/postiz-draft`, send)).statusCode).toBe(502);
    expect((await call(alpha, "POST", `/content/${item.json().id}/postiz-draft`, send)).statusCode).toBe(409);
    expect(draft).toHaveBeenCalledTimes(2);
  });
});

describe("public website comparison", () => {
  it("fetches the caller's website and supplied peers, with evidence and an honest scope", async () => {
    const response = await call(alpha, "POST", "/brand/compare", { peers: ["https://example.com/"] });
    expect(response.statusCode).toBe(200); expect(response.json().sites).toHaveLength(2);
    expect(response.json().sites[0].requestedUrl).toBe("https://example.org/");
    expect(response.json().sites[0].snapshot.signals.find((signal: { id: string }) => signal.id === "impact").evidence).toBe("120 students");
    expect(response.json().method).toContain("do not measure brand quality");
    expect((await call(alpha, "POST", "/brand/compare", { peers: ["file:///etc/passwd"] })).statusCode).toBe(400);
    expect((await call(alpha, "POST", "/brand/compare", { peers: ["https://example.org/"] })).statusCode).toBe(400);
    inspector.mockRejectedValueOnce(new Error("blocked"));
    const failed = await call(alpha, "POST", "/brand/compare", { peers: ["https://example.net/"] });
    expect(failed.json().sites[0].snapshot).toBeNull(); expect(failed.json().sites[0].error).toContain("Could not check");
    await plan(beta, "free"); expect((await call(beta, "POST", "/brand/compare", { peers: ["https://example.net/"] })).statusCode).toBe(403);
  });
});
