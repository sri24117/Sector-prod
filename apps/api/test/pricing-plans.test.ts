import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { MockAgent, getGlobalDispatcher, setGlobalDispatcher, type Dispatcher } from "undici";
import { pool, rawDb, schema, scopedDb } from "@sector/db";
import { brevoGateway, emailHtml, mailchimpDataCenter, mailchimpGateway } from "@sector/connectors";
import { buildApp } from "../src/app.js";
import { clearPlanConfigCache, entitlementsFor } from "../src/lib/plan-config.js";
import { admitDomainCheck, resetDomainChecks, DOMAIN_CHECKS_PER_HOUR } from "../src/lib/free-check-limit.js";

// The pricing handoff (20 Dec 2026): the plan table, its fallbacks, the free check's per-domain
// limit, the shareable report and the email tool connectors.
let app: FastifyInstance;
let n = 0;
const call = (cookie: string, url: string) => app.inject({ url, headers: { cookie } });
async function org(plan: string) {
  n += 1;
  const r = await app.inject({ method: "POST", url: "/auth/signup", remoteAddress: `203.0.113.${n}`, payload: { acceptTerms: true, organizationName: `Pricing ${n}`, name: "O", email: `p${n}@pricing.test`, password: "long-enough-password", websiteUrl: "https://example.org/" } });
  expect(r.statusCode).toBe(201);
  const c = r.cookies.find((x) => x.name === "sector_session")!;
  const orgId = r.json().organizationId as string;
  await rawDb.update(schema.organizations).set({ plan }).where(eq(schema.organizations.id, orgId));
  return { cookie: `${c.name}=${c.value}`, orgId };
}

beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await pool.query("TRUNCATE organizations, users, sessions, security_event_log CASCADE"); await app.close(); await pool.end(); });

describe("plan table", () => {
  afterEach(async () => {
    await rawDb.update(schema.planConfigs).set({ limits: (await import("@sector/shared/plans")).DEFAULT_PLAN_CONFIGS.growth.limits, name: "Growth" }).where(eq(schema.planConfigs.plan, "growth"));
    clearPlanConfigCache();
  });
  it("is seeded by migration 0018 with the handoff's rows", async () => {
    const rows = await rawDb.select().from(schema.planConfigs);
    expect(rows.map((r) => [r.plan, r.monthlyPrice, r.annualPrice, r.badge]).sort()).toEqual([["free", 0, 0, null], ["growth", 3999, 39999, "Recommended"], ["pro", 7999, 79999, null], ["starter", 1499, 14999, null]]);
  });
  it("enforces a changed limit without a release, and falls back to the defaults for an invalid row", async () => {
    const growth = (await rawDb.select().from(schema.planConfigs).where(eq(schema.planConfigs.plan, "growth")))[0]!;
    await rawDb.update(schema.planConfigs).set({ limits: { ...(growth.limits as object), socialPosts: 20 } }).where(eq(schema.planConfigs.plan, "growth"));
    clearPlanConfigCache();
    expect((await entitlementsFor({ plan: "growth", billingAnchorAt: null })).config.limits.socialPosts).toBe(20);
    await rawDb.update(schema.planConfigs).set({ limits: { socialPosts: "lots" } }).where(eq(schema.planConfigs.plan, "growth"));
    clearPlanConfigCache();
    expect((await entitlementsFor({ plan: "growth", billingAnchorAt: null })).config.limits.socialPosts).toBe(15);
  });
  it("lets operations switch a tool off for a plan, and the gate follows", async () => {
    const growth = (await rawDb.select().from(schema.planConfigs).where(eq(schema.planConfigs.plan, "growth")))[0]!;
    await rawDb.update(schema.planConfigs).set({ limits: { ...(growth.limits as object), socialCalendar: false } }).where(eq(schema.planConfigs.plan, "growth"));
    clearPlanConfigCache();
    const o = await org("growth");
    expect((await call(o.cookie, "/calendar")).statusCode).toBe(403);
    expect((await call(o.cookie, "/auth/me")).json().features.social_calendar).toBe(false);
  });
});

describe("free Visibility Check limits", () => {
  it("allows a few checks of one website an hour, whatever the visitor's address", () => {
    resetDomainChecks();
    const t = Date.now();
    for (let i = 0; i < DOMAIN_CHECKS_PER_HOUR; i++) expect(admitDomainCheck("https://www.example.org/", t + i)).toBe(true);
    expect(admitDomainCheck("https://example.org/about", t + 10)).toBe(false); // same domain, with or without www
    expect(admitDomainCheck("https://another.example/", t + 10)).toBe(true);
    expect(admitDomainCheck("https://example.org/", t + 60 * 60_000 + 1)).toBe(true); // an hour later
    resetDomainChecks();
  });
  it("answers 429 on the public route once the domain is used up", async () => {
    resetDomainChecks();
    for (let i = 0; i < DOMAIN_CHECKS_PER_HOUR; i++) admitDomainCheck("https://example.org/");
    const r = await app.inject({ method: "POST", url: "/audit", remoteAddress: "203.0.113.250", payload: { url: "example.org" } });
    expect(r.statusCode).toBe(429); expect(r.json().error).toBe("domain_rate_limited");
    resetDomainChecks();
  });
});

describe("shareable visibility report", () => {
  it("is monthly on Growth, quarterly on Pro, and shows only this organization's data", async () => {
    {
      const s = await org("starter");
      expect((await call(s.cookie, "/visibility-report")).statusCode).toBe(403);
    }
    const g = await org("growth"), other = await org("growth");
    await scopedDb(g.orgId).audits.create({ url: "https://example.org/", score: 40, runAt: new Date(), checks: [{ checkId: "schema", weight: 20, passed: false, detail: "x" }, { checkId: "faq_pairs", weight: 20, passed: true, detail: "y" }], funderTrust: [{ id: "contact", passed: true, detail: "Found" }] });
    await scopedDb(other.orgId).audits.create({ url: "https://other.example/", score: 99, runAt: new Date(), checks: [] });
    const month = await call(g.cookie, "/visibility-report");
    expect(month.statusCode).toBe(200);
    expect(month.json()).toMatchObject({ period: "month", score: { latest: { score: 40 }, checksPassed: 1, checksTotal: 2, toFix: ["schema"] }, funderTrust: { latest: [{ id: "contact", passed: true }] }, registration: null });
    expect(month.body).not.toContain("other.example");
    expect((await call(g.cookie, "/visibility-report?period=quarter")).statusCode).toBe(403);
    const p = await org("pro");
    const quarter = await call(p.cookie, "/visibility-report?period=quarter");
    expect(quarter.statusCode).toBe(200); expect(quarter.json().period).toBe("quarter"); expect(quarter.json().registration).toMatchObject({ fcraConfirmed: false });
    expect((await app.inject({ url: "/visibility-report" })).statusCode).toBe(401);
  });
});

describe("email tool connectors (no network: undici MockAgent)", () => {
  let previous: Dispatcher; let agent: MockAgent;
  beforeAll(() => { previous = getGlobalDispatcher(); agent = new MockAgent(); agent.disableNetConnect(); setGlobalDispatcher(agent); });
  afterAll(() => { setGlobalDispatcher(previous); });
  const key = `${"a".repeat(32)}-us21`;

  it("only accepts a real Mailchimp key shape, and turns text into safe HTML", () => {
    expect(mailchimpDataCenter(key)).toBe("us21");
    expect(mailchimpDataCenter("abc-us21")).toBeNull();
    expect(mailchimpDataCenter(`${"a".repeat(32)}-us21.evil.example`)).toBeNull();
    expect(emailHtml("Hi <b>there</b>\nfriend\n\nSecond")).toBe("<p>Hi &lt;b&gt;there&lt;/b&gt;<br>friend</p>\n<p>Second</p>");
  });

  it("creates a Mailchimp campaign for the chosen audience and fills its content, without sending", async () => {
    const mc = agent.get("https://us21.api.mailchimp.com");
    const lists = { lists: [{ id: "L1", name: "Supporters", campaign_defaults: { from_name: "Asha Trust", from_email: "hello@asha.example" } }] };
    mc.intercept({ path: /\/3\.0\/lists/, method: "GET" }).reply(200, lists).times(2);
    let created: Record<string, unknown> | null = null, content: Record<string, unknown> | null = null;
    mc.intercept({ path: "/3.0/campaigns", method: "POST" }).reply(200, (opts) => { created = JSON.parse(String(opts.body)); return { id: "C1" }; });
    mc.intercept({ path: "/3.0/campaigns/C1/content", method: "PUT" }).reply(200, (opts) => { content = JSON.parse(String(opts.body)); return {}; });
    const gateway = mailchimpGateway();
    expect(await gateway.audiences({ apiKey: key })).toEqual([{ id: "L1", name: "Supporters" }]);
    expect(await gateway.createDraft({ apiKey: key }, { audienceId: "L1", subject: "Winter drive", previewText: "Help", title: "Winter drive (SEctOr)", html: "<p>Hi</p>", text: "Hi", fromName: "Fallback" })).toBe("C1");
    expect(created).toMatchObject({ type: "regular", recipients: { list_id: "L1" }, settings: { subject_line: "Winter drive", from_name: "Asha Trust", reply_to: "hello@asha.example" } });
    expect(content).toEqual({ html: "<p>Hi</p>", plain_text: "Hi" });
    expect(JSON.stringify(created)).not.toContain("send");
  });

  it("creates a Brevo campaign with no schedule (a draft) and needs a verified sender", async () => {
    const brevo = agent.get("https://api.brevo.com");
    brevo.intercept({ path: /\/v3\/contacts\/lists/, method: "GET" }).reply(200, { lists: [{ id: 7, name: "Donors" }] });
    brevo.intercept({ path: "/v3/senders", method: "GET" }).reply(200, { senders: [{ id: 3, active: true }] });
    let created: Record<string, unknown> | null = null;
    brevo.intercept({ path: "/v3/emailCampaigns", method: "POST" }).reply(201, (opts) => { created = JSON.parse(String(opts.body)); return { id: 42 }; });
    const gateway = brevoGateway();
    expect(await gateway.audiences({ apiKey: "xkeysib-test" })).toEqual([{ id: "7", name: "Donors" }]);
    expect(await gateway.createDraft({ apiKey: "xkeysib-test" }, { audienceId: "7", subject: "S", previewText: "P", title: "T", html: "<p>B</p>", text: "B", fromName: "N" })).toBe("42");
    expect(created).toMatchObject({ subject: "S", sender: { id: 3 }, recipients: { listIds: [7] } });
    expect(created).not.toHaveProperty("scheduledAt");
    brevo.intercept({ path: "/v3/senders", method: "GET" }).reply(200, { senders: [] });
    await expect(gateway.createDraft({ apiKey: "xkeysib-test" }, { audienceId: "7", subject: "S", previewText: "P", title: "T", html: "", text: "", fromName: "N" })).rejects.toThrow("sender");
  });

  it("reports a rejected key as a 401 from the provider", async () => {
    agent.get("https://api.brevo.com").intercept({ path: /\/v3\/contacts\/lists/, method: "GET" }).reply(401, { message: "Key not found" });
    await expect(brevoGateway().audiences({ apiKey: "wrong" })).rejects.toMatchObject({ status: 401 });
  });
});
