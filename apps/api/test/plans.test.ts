import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { pool, rawDb, schema, scopedDb } from "@sector/db";
import type { LlmProvider } from "@sector/ai";
import { buildApp } from "../src/app.js";

// Plan tiers (docs/product/product.md "Pricing and plans"): each gated area is open to its plan,
// locked (403 plan_required) below it, and never leaks across organizations.
let app: FastifyInstance;
let failNext = false;
const fake: LlmProvider = { async complete() { if (failNext) { failNext = false; throw new Error("provider down"); } return { text: "A short draft.", model: "fake-model" }; } };
const call = (cookie: string, method: "GET" | "POST" | "PUT", url: string, payload?: unknown) => app.inject({ method, url, headers: { cookie }, payload: payload as never });
let n = 0;
async function org(plan: string) {
  n += 1;
  const r = await app.inject({ method: "POST", url: "/auth/signup", payload: { acceptTerms: true, organizationName: `Org ${n}`, name: "O", email: `o${n}@plans.test`, password: "long-enough-password" }, remoteAddress: `198.51.100.${n}` }); // own client address: signup is rate limited per client
  expect(r.statusCode).toBe(201);
  const c = r.cookies.find((x) => x.name === "sector_session")!;
  const orgId = r.json().organizationId as string;
  await rawDb.update(schema.organizations).set({ plan }).where(eq(schema.organizations.id, orgId));
  return { cookie: `${c.name}=${c.value}`, orgId };
}
const gen = (cookie: string) => call(cookie, "POST", "/content/generate", { kind: "social_post", topic: "Monthly update", facts: ["We ran a health camp"] });
const locked = (r: { statusCode: number; json: () => { error: string; message: string } }, plan: RegExp) => {
  expect(r.statusCode).toBe(403); expect(r.json().error).toBe("plan_required"); expect(r.json().message).toMatch(plan);
};

beforeAll(async () => { app = await buildApp({ llmProvider: fake, reportQueue: { add: async () => undefined } }); await app.ready(); });
afterAll(async () => { await pool.query("TRUNCATE organizations, users, memberships, organization_profiles, sessions, security_event_log, reports, site_verifications, funnel_events CASCADE"); await app.close(); await pool.end(); });

describe("full report", () => {
  it("is locked on free; every paid tier and the legacy names pass the plan gate", async () => {
    locked(await call((await org("free")).cookie, "POST", "/reports"), /Starter/);
    for (const plan of ["starter", "growth", "pro", "max", "pilot", "paid"]) {
      const r = await call((await org(plan)).cookie, "POST", "/reports");
      expect(r.json().error, plan).toBe("site_not_verified"); // past the plan gate, stopped by the next rule
    }
  });
  it("an unknown stored plan gets no paid access", async () => { locked(await call((await org("enterprise")).cookie, "POST", "/reports"), /Starter/); });
  it("needs a session", async () => { expect((await app.inject({ method: "POST", url: "/reports" })).statusCode).toBe(401); });
});

describe("live WordPress fixes", () => {
  async function finding(orgId: string, checkId: string) {
    const { findings } = await scopedDb(orgId).audits.create({ url: "https://x.example.org/", score: 50, runAt: new Date(), checks: [{ checkId, weight: 10, passed: false, detail: "missing" }] });
    return findings[0]!.id;
  }
  it("connect and the schema fix are locked on free, but manual fix packages stay open", async () => {
    const free = await org("free");
    locked(await call(free.cookie, "POST", "/connections/wordpress", { siteUrl: "https://x.example.org", username: "a", applicationPassword: "b" }), /Starter/);
    locked(await call(free.cookie, "POST", `/findings/${await finding(free.orgId, "schema")}/remediate`), /Starter/);
    const manual = await call(free.cookie, "POST", `/findings/${await finding(free.orgId, "robots")}/remediate`);
    expect(manual.statusCode).toBe(200); expect(manual.json().mode).toBe("manual");
  });
  it("starter passes the plan gate (stops at the next rule)", async () => {
    const s = await org("starter");
    expect((await call(s.cookie, "POST", `/findings/${await finding(s.orgId, "schema")}/remediate`)).json().error).toBe("no_connection");
    expect((await call(s.cookie, "POST", "/connections/wordpress", { siteUrl: "not a url", username: "a", applicationPassword: "b" })).json().error).toBe("url_not_allowed");
  });
  it("CROSS-TENANT: another organization's finding is not found, even for a paid org", async () => {
    const a = await org("growth"); const b = await org("growth");
    expect((await call(b.cookie, "POST", `/findings/${await finding(a.orgId, "schema")}/remediate`)).statusCode).toBe(404);
  });
});

describe("brand kit, consent records and content", () => {
  it("keeps Starter to the website tools across content, calendar, email tool, peers, report and invitations", async () => {
    const account = await org("starter");
    for (const url of ["/content", "/brand-kit", "/consents", "/calendar", "/connections/email-tool", "/visibility-report"]) {
      const response = await call(account.cookie, "GET", url);
      expect(response.statusCode, url).toBe(403);
      expect(response.json().error, url).toBe("plan_required");
    }
    for (const url of ["/brand/compare", "/invitations"]) {
      const response = await call(account.cookie, "POST", url, {});
      expect(response.statusCode, url).toBe(403);
      expect(response.json().error, url).toBe("plan_required");
    }
  });
  it("is locked on free for every route", async () => {
    const f = await org("free");
    for (const [m, u, body] of [["GET", "/brand-kit"], ["PUT", "/brand-kit", { voice: "Warm and plain language." }], ["GET", "/consents"], ["POST", "/consents", { subjectName: "Asha Devi", scope: "story", evidenceNote: "signed form" }], ["GET", "/content"]] as const) {
      locked(await call(f.cookie, m, u, body), /Growth/);
    }
    locked(await gen(f.cookie), /Growth/);
  });
  it("is open on Growth, Pro, Max and legacy pilot", async () => {
    for (const plan of ["growth", "pro", "max", "pilot"]) expect((await call((await org(plan)).cookie, "GET", "/content")).statusCode, plan).toBe(200);
  });
  it("needs a session", async () => { expect((await app.inject({ method: "GET", url: "/content" })).statusCode).toBe(401); });
});

describe("content allowance", () => {
  const seed = async (orgId: string, count: number, createdAt?: Date) => {
    for (let i = 0; i < count; i++) {
      const a = await scopedDb(orgId).contentAssets.create({ kind: "social_post", title: "t", body: "b", status: "draft", createdBy: "u" });
      if (createdAt) await rawDb.update(schema.contentAssets).set({ createdAt }).where(eq(schema.contentAssets.id, a.id));
    }
  };

  it("Growth gets 15 a month; the 16th is refused with a clear message", async () => {
    const s = await org("growth");
    await seed(s.orgId, 14);
    expect((await gen(s.cookie)).statusCode).toBe(201); // the 15th
    const r = await gen(s.cookie);
    expect(r.statusCode).toBe(429); expect(r.json().error).toBe("content_allowance_reached"); expect(r.json().message).toMatch(/^You've used this month's drafts\. They reset on \d{1,2} \w+ \d{4}, or move up a plan\.$/);
  });
  it("legacy pilot gets the same allowance as Growth", async () => {
    const p = await org("pilot"); await seed(p.orgId, 15);
    expect((await gen(p.cookie)).statusCode).toBe(429);
  });
  it("a failed generation is not counted", async () => {
    const s = await org("growth"); await seed(s.orgId, 14);
    failNext = true;
    expect((await gen(s.cookie)).statusCode).toBe(502);
    expect((await gen(s.cookie)).statusCode).toBe(201);
  });
  it("last month's content and other organizations' content are not counted", async () => {
    const s = await org("growth"); const other = await org("growth");
    await seed(s.orgId, 20, new Date(Date.now() - 62 * 86_400_000));
    await seed(other.orgId, 15);
    expect((await gen(s.cookie)).statusCode).toBe(201);
  });
  it("Pro gets 40 a month, and the retired Max counts as Pro", async () => {
    for (const plan of ["pro", "max"]) {
      const o = await org(plan); await seed(o.orgId, 39);
      expect((await gen(o.cookie)).statusCode, plan).toBe(201);
      expect((await gen(o.cookie)).statusCode, plan).toBe(429);
    }
  });
  it("counts email campaigns separately: Growth gets 2, Pro 6, and posts do not use them up", async () => {
    const email = (cookie: string) => call(cookie, "POST", "/content/generate", { kind: "email_campaign", topic: "Join our winter drive", facts: ["We collected 300 blankets last year"], noBeneficiaryIdentified: true });
    const g = await org("growth"); await seed(g.orgId, 15);
    expect((await email(g.cookie)).statusCode).toBe(201);
    expect((await email(g.cookie)).statusCode).toBe(201);
    const third = await email(g.cookie);
    expect(third.statusCode).toBe(429); expect(third.json().message).toContain("You've used this month's drafts.");
    expect((await gen(g.cookie)).statusCode).toBe(429); // the 15 posts are a separate counter
    const p = await org("pro");
    for (let i = 0; i < 6; i++) expect((await email(p.cookie)).statusCode).toBe(201);
    expect((await email(p.cookie)).statusCode).toBe(429);
  });
  it("resets on the billing date, not the 1st: drafts from before this billing month are not counted", async () => {
    const o = await org("growth");
    const now = Date.now();
    await rawDb.update(schema.organizations).set({ billingAnchorAt: new Date(now - 2 * 86_400_000) }).where(eq(schema.organizations.id, o.orgId));
    await seed(o.orgId, 15, new Date(now - 3 * 86_400_000)); // three days ago: the previous billing month
    expect((await gen(o.cookie)).statusCode).toBe(201);
  });
  it("Starter has no drafts at all", async () => {
    const o = await org("starter");
    locked(await call(o.cookie, "POST", "/content", { kind: "email_campaign", title: "Hello", body: "Body text", facts: ["A fact"], beneficiaryRefs: [], noBeneficiaryIdentified: true }), /Growth/);
  });
});

describe("retired features", () => {
  it("Ad Grants, Campaign Studio and Postiz routes are gone on every plan", async () => {
    const o = await org("pro");
    for (const [m, u] of [["GET", "/ad-grants/alerts"], ["POST", "/ad-grants/compliance/run"], ["POST", "/campaigns"], ["GET", "/connections/postiz"]] as const) {
      expect((await call(o.cookie, m, u, {})).statusCode, u).toBe(404);
    }
  });
});
