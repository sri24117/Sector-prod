import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { pool, rawDb, schema } from "@sector/db";
import { extractBrandSnapshot } from "@sector/crawler";
import type { EmailCampaignDraft, EmailToolGateway } from "@sector/connectors";
import { buildApp } from "../src/app.js";

const createDraft = vi.fn(async (_credentials: { apiKey: string }, _draft: EmailCampaignDraft) => "campaign-1");
const emailTool: EmailToolGateway = {
  async audiences(credentials) { if (credentials.apiKey === "rejected-key") throw Object.assign(new Error("401"), { name: "EmailToolError", status: 401 }); return [{ id: "list-1", name: "Supporters" }, { id: "list-2", name: "Volunteers" }]; },
  createDraft,
  async findDraft() { return null; },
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
beforeAll(async () => { app = await buildApp({ emailTools: () => emailTool, brandInspector: inspector, peerScorer: async (url) => (url.includes("example.org") ? 55 : 70) }); await app.ready(); alpha = await signup("alpha"); beta = await signup("beta"); });
afterAll(async () => { await app.close(); await pool.query("TRUNCATE organizations, users, sessions, security_event_log CASCADE"); await pool.end(); });

describe("workspace access and plan readiness", () => {
  it("uses the same entitlement matrix for Free, Starter, Growth and Pro", async () => {
    for (const value of ["free", "starter", "growth", "pro"]) {
      await plan(alpha, value);
      const capabilities = await call(alpha, "GET", "/organization/capabilities");
      expect(capabilities.statusCode).toBe(200);
      const paidContent = ["growth", "pro"].includes(value);
      expect(capabilities.json()).toMatchObject({ plan: value, features: { social_posts: { included: paidContent }, email_tool: { included: paidContent }, peer_comparison: { included: value === "pro" }, full_report: { included: value !== "free" } } });
      expect((await call(alpha, "GET", "/content")).statusCode).toBe(paidContent ? 200 : 403);
      expect((await call(alpha, "GET", "/connections/email-tool")).statusCode).toBe(paidContent ? 200 : 403);
      expect((await call(alpha, "GET", "/auth/me")).json().features.peer_comparison).toBe(value === "pro");
      expect(capabilities.body).not.toContain("credentialsEncrypted");
    }
    expect((await app.inject({ method: "POST", url: "/assistant", payload: { message: "hello" } })).statusCode).toBe(401);
  });
  it("gives honest plan-aware guide replies without calling an LLM", async () => {
    await plan(alpha, "free");
    const result = await call(alpha, "POST", "/assistant", { message: "How do I write a draft?" });
    expect(result.statusCode).toBe(200); expect(result.json().text).toContain("Growth"); expect(result.json().mode).toBe("product-guide");
    expect((await call(alpha, "POST", "/assistant", { message: "a".repeat(1201) })).statusCode).toBe(400);
  });
});

describe("email campaigns to the NGO's own email tool", () => {
  const campaign = (account: Account, beneficiaryRefs: string[] = []) => call(account, "POST", "/content", { kind: "email_campaign", title: "Join our winter drive", body: "Last winter you helped us share 300 blankets.\n\nThis year we need 500.", facts: ["Demo register: 300 blankets in 2025."], beneficiaryRefs, noBeneficiaryIdentified: beneficiaryRefs.length === 0 });
  it("lets owners connect Mailchimp or Brevo on Growth and stores the key encrypted", async () => {
    await plan(alpha, "starter");
    expect((await call(alpha, "POST", "/connections/email-tool", { provider: "brevo", apiKey: "test-brevo-key" })).statusCode).toBe(403);
    await plan(alpha, "growth");
    expect((await call(alpha, "POST", "/connections/email-tool", { provider: "zoho", apiKey: "test-brevo-key" })).statusCode).toBe(400);
    expect((await call(alpha, "POST", "/connections/email-tool", { provider: "brevo", apiKey: "rejected-key" })).statusCode).toBe(502);
    const connected = await call(alpha, "POST", "/connections/email-tool", { provider: "brevo", apiKey: "test-brevo-key" });
    expect(connected.statusCode).toBe(201); expect(connected.json()).toMatchObject({ provider: "brevo", audienceId: null, audiences: [{ id: "list-1" }, { id: "list-2" }] });
    const [row] = await rawDb.select().from(schema.platformConnections).where(eq(schema.platformConnections.organizationId, alpha.org));
    expect(row!.credentialsEncrypted).not.toContain("test-brevo-key");
    expect((await call(alpha, "GET", "/connections/email-tool")).body).not.toContain("test-brevo-key");
    expect((await call(alpha, "PATCH", "/connections/email-tool", { audienceId: "someone-elses-list" })).statusCode).toBe(400);
    expect((await call(alpha, "PATCH", "/connections/email-tool", { audienceId: "list-2" })).json().audienceId).toBe("list-2");
  });
  it("creates an approved, current campaign as a draft once per version, never for another organization", async () => {
    const asset = await campaign(alpha); expect(asset.statusCode).toBe(201); assetId = asset.json().id;
    const send = { revision: 1, confirm: true };
    expect((await call(alpha, "POST", `/content/${assetId}/email-draft`, send)).statusCode).toBe(409); // not approved
    await call(alpha, "POST", `/content/${assetId}/approve`, { revision: 1 });
    expect((await call(alpha, "POST", `/content/${assetId}/email-draft`, { revision: 1 })).statusCode).toBe(400); // no confirmation
    expect((await call(alpha, "POST", `/content/${assetId}/email-draft`, { ...send, revision: 2 })).statusCode).toBe(409);
    await plan(beta, "growth"); expect((await call(beta, "POST", `/content/${assetId}/email-draft`, send)).statusCode).toBe(404);
    const first = await call(alpha, "POST", `/content/${assetId}/email-draft`, send);
    expect(first.statusCode).toBe(201); expect(first.json()).toMatchObject({ provider: "brevo", campaignId: "campaign-1", duplicate: false });
    expect(createDraft).toHaveBeenCalledTimes(1);
    expect(createDraft.mock.calls[0]![1]).toMatchObject({ audienceId: "list-2", subject: "Join our winter drive", previewText: "Last winter you helped us share 300 blankets." });
    expect(createDraft.mock.calls[0]![1].html).toContain("<p>This year we need 500.</p>");
    const again = await call(alpha, "POST", `/content/${assetId}/email-draft`, send);
    expect(again.statusCode).toBe(200); expect(again.json().duplicate).toBe(true); expect(createDraft).toHaveBeenCalledTimes(1);
    expect((await call(alpha, "GET", `/content/${assetId}/email-drafts`)).json()).toHaveLength(1);
  });
  it("only sends email campaigns, rechecks consent, and blocks viewers", async () => {
    const post = await call(alpha, "POST", "/content", { kind: "social_post", title: "Not an email", body: "A post.", facts: ["Fictional."], beneficiaryRefs: [], noBeneficiaryIdentified: true });
    await call(alpha, "POST", `/content/${post.json().id}/approve`, { revision: 1 });
    expect((await call(alpha, "POST", `/content/${post.json().id}/email-draft`, { revision: 1, confirm: true })).statusCode).toBe(404);
    const story = await campaign(alpha, ["Demo Person"]); const id = story.json().id;
    await call(alpha, "POST", `/content/${id}/approve`, { revision: 1 });
    await call(beta, "POST", "/consents", { subjectName: "Demo Person", scope: "all", evidenceNote: "Another organization's permission" });
    expect((await call(alpha, "POST", `/content/${id}/email-draft`, { revision: 1, confirm: true })).statusCode).toBe(403);
    await rawDb.update(schema.memberships).set({ role: "viewer" }).where(eq(schema.memberships.userId, alpha.user));
    expect((await call(alpha, "POST", `/content/${assetId}/email-draft`, { revision: 1, confirm: true })).statusCode).toBe(403);
    expect((await call(alpha, "DELETE", "/connections/email-tool")).statusCode).toBe(403);
    await rawDb.update(schema.memberships).set({ role: "owner" }).where(eq(schema.memberships.userId, alpha.user));
  });
  it("reports a provider failure without recording a draft, and disconnects cleanly", async () => {
    await plan(alpha, "pro"); // Growth's 2 campaigns this month are used above
    const asset = await campaign(alpha); const id = asset.json().id;
    await call(alpha, "POST", `/content/${id}/approve`, { revision: 1 });
    createDraft.mockRejectedValueOnce(new Error("timed out"));
    expect((await call(alpha, "POST", `/content/${id}/email-draft`, { revision: 1, confirm: true })).statusCode).toBe(502);
    expect((await call(alpha, "GET", `/content/${id}/email-drafts`)).json()).toHaveLength(0);
    expect((await call(alpha, "DELETE", "/connections/email-tool")).json()).toEqual({ connected: false });
    expect((await call(alpha, "POST", `/content/${id}/email-draft`, { revision: 1, confirm: true })).statusCode).toBe(409);
  });
});

describe("public website comparison", () => {
  it("fetches the caller's website and supplied peers, with their scores, evidence and an honest scope", async () => {
    await plan(alpha, "pro");
    const response = await call(alpha, "POST", "/brand/compare", { peers: ["https://example.com/"] });
    expect(response.statusCode).toBe(200); expect(response.json().sites).toHaveLength(2);
    expect(response.json().sites[0].requestedUrl).toBe("https://example.org/");
    expect(response.json().sites.map((site: { score: number }) => site.score)).toEqual([55, 70]);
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
