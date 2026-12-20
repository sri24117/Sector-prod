import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { pool, rawDb, schema, scopedDb } from "@sector/db";
import { FULL_REPORT_TOTAL, planTermEnd } from "@sector/shared/plans";
import { buildApp } from "../src/app.js";
import { transitionPlanRequest } from "../src/lib/plan-invoicing.js";

// Starter is a one-time purchase for one website, and monthly or annual plans stop counting when
// their paid term ends (audit 2026-12-19, finding H2).
let app: FastifyInstance; let n = 0;
const SITE = "https://limits.example.org/";

async function org(plan: string, planExpiresAt: Date | null = null) {
  const res = await app.inject({ method: "POST", url: "/auth/signup", remoteAddress: `192.0.2.${++n}`, payload: { acceptTerms: true, organizationName: `Limits ${n}`, name: "Owner", email: `limits${n}@example.org`, password: "long-enough-password", websiteUrl: SITE } });
  expect(res.statusCode).toBe(201);
  const c = res.cookies.find((x) => x.name === "sector_session")!;
  const orgId = res.json().organizationId as string;
  await rawDb.update(schema.organizations).set({ plan, planExpiresAt }).where(eq(schema.organizations.id, orgId));
  await scopedDb(orgId).siteVerification.ensure("limits.example.org");
  await scopedDb(orgId).siteVerification.markVerified("meta");
  return { cookie: `${c.name}=${c.value}`, orgId };
}
const call = (cookie: string, method: "GET" | "POST" | "PATCH", url: string, payload?: unknown) =>
  app.inject({ method, url, remoteAddress: "198.51.100.77", headers: { cookie }, payload: payload as never });
// Marks every unfinished report done, so the next request is not refused as "in progress".
const finishAll = async (orgId: string) => {
  for (const row of await rawDb.select().from(schema.reports).where(eq(schema.reports.organizationId, orgId))) {
    if (row.status !== "done" && row.status !== "failed") await scopedDb(orgId).reports.update(row.id, { status: "done", finishedAt: new Date() });
  }
};

beforeAll(async () => { app = await buildApp({ reportQueue: { add: async () => undefined } }); await app.ready(); });
afterAll(async () => {
  await pool.query("TRUNCATE organizations, users, memberships, organization_profiles, sessions, security_event_log, reports, site_verifications, plan_requests, funnel_events CASCADE");
  await app.close(); await pool.end();
});

describe("Starter allowance", () => {
  it("allows the Starter number of full reports, then refuses with a plain reason", async () => {
    const s = await org("starter");
    const limit = FULL_REPORT_TOTAL.starter!;
    for (let i = 0; i < limit; i++) {
      expect((await call(s.cookie, "POST", "/reports")).statusCode).toBe(202);
      await finishAll(s.orgId);
    }
    const over = await call(s.cookie, "POST", "/reports");
    expect(over.statusCode).toBe(403);
    expect(over.json().error).toBe("plan_report_limit");
    expect((await call(s.cookie, "GET", "/organization/plan")).json().fullReportAllowance).toBe(limit);
  });

  it("does not count failed reports against the allowance", async () => {
    const s = await org("starter");
    for (let i = 0; i < FULL_REPORT_TOTAL.starter! + 1; i++) {
      expect((await call(s.cookie, "POST", "/reports")).statusCode).toBe(202);
      for (const row of await rawDb.select().from(schema.reports).where(eq(schema.reports.organizationId, s.orgId))) {
        if (row.status === "queued") await scopedDb(s.orgId).reports.update(row.id, { status: "failed", finishedAt: new Date() });
      }
    }
  });

  it("keeps a verified Starter organization on one website", async () => {
    const s = await org("starter");
    const moved = await call(s.cookie, "PATCH", "/organization/profile", { websiteUrl: "https://another-ngo.example.org" });
    expect(moved.statusCode).toBe(409);
    expect(moved.json().error).toBe("website_locked");
    expect((await call(s.cookie, "PATCH", "/organization/profile", { websiteUrl: "https://www.limits.example.org/about" })).statusCode).toBe(200); // same site
  });

  it("does not lock the website on Growth", async () => {
    const g = await org("growth");
    expect((await call(g.cookie, "PATCH", "/organization/profile", { websiteUrl: "https://another-ngo.example.org" })).statusCode).toBe(200);
  });
});

describe("paid terms", () => {
  it("a lapsed Growth term counts as Free for features and on the plan screen", async () => {
    const g = await org("growth", new Date(Date.now() - 60_000));
    const report = await call(g.cookie, "POST", "/reports");
    expect(report.statusCode).toBe(403); expect(report.json().error).toBe("plan_required");
    expect((await call(g.cookie, "GET", "/content")).statusCode).toBe(403);
    const plan = (await call(g.cookie, "GET", "/organization/plan")).json();
    expect(plan).toMatchObject({ plan: "free", expiredPlan: "Growth" });
  });

  it("a Growth term that has not ended keeps working", async () => {
    const g = await org("growth", new Date(Date.now() + 86_400_000));
    expect((await call(g.cookie, "GET", "/content")).statusCode).toBe(200);
  });

  it("term end is one period after payment plus grace; legacy one-time purchases have no end date", () => {
    const paid = new Date("2026-12-01T10:00:00Z");
    expect(planTermEnd("monthly", paid)!.toISOString()).toBe("2027-01-08T10:00:00.000Z");
    expect(planTermEnd("annual", paid)!.toISOString()).toBe("2027-12-08T10:00:00.000Z");
    expect(planTermEnd("one_time", paid)).toBeNull();
  });

  it("activation records the term end for monthly Growth and annual Starter", async () => {
    const paidAt = new Date("2026-12-01T10:00:00Z");
    for (const [plan, cycle, end] of [["growth", "monthly", "2027-01-08T10:00:00.000Z"], ["starter", "annual", "2027-12-08T10:00:00.000Z"]] as const) {
      const id = crypto.randomUUID();
      await rawDb.insert(schema.organizations).values({ id, name: `Term ${plan}` });
      const [req] = await rawDb.insert(schema.planRequests).values({ organizationName: "Term", contactName: "Owner", email: `term-${plan}@example.org`, plan, billingCycle: cycle }).returning();
      for (const action of ["contacted", "invoiced", "paid", "activated"] as const) {
        await transitionPlanRequest({ requestId: req!.id, action, organizationId: id, now: paidAt });
      }
      const [row] = await rawDb.select().from(schema.organizations).where(eq(schema.organizations.id, id));
      expect(row!.plan).toBe(plan);
      expect(row!.planExpiresAt?.toISOString() ?? null).toBe(end);
    }
  });

  it("an early Growth renewal continues from the current term instead of cutting it short", async () => {
    const id = crypto.randomUUID();
    await rawDb.insert(schema.organizations).values({ id, name: "Renewal", plan: "growth", planExpiresAt: new Date("2027-01-08T10:00:00Z") });
    const [req] = await rawDb.insert(schema.planRequests).values({ organizationName: "Renewal", contactName: "Owner", email: "renewal@example.org", plan: "growth", billingCycle: "monthly" }).returning();
    const now = new Date("2027-01-03T09:00:00Z");
    for (const action of ["contacted", "invoiced", "paid", "activated"] as const) {
      await transitionPlanRequest({ requestId: req!.id, action, organizationId: id, now });
    }
    const [row] = await rawDb.select().from(schema.organizations).where(eq(schema.organizations.id, id));
    expect(row!.planExpiresAt!.toISOString()).toBe("2027-02-08T10:00:00.000Z");
  });

  it("a lapsed Growth customer can buy Starter", async () => {
    const id = crypto.randomUUID();
    await rawDb.insert(schema.organizations).values({ id, name: "Lapsed", plan: "growth", planExpiresAt: new Date("2026-01-01T00:00:00Z") });
    const [req] = await rawDb.insert(schema.planRequests).values({ organizationName: "Lapsed", contactName: "Owner", email: "lapsed@example.org", plan: "starter", billingCycle: "monthly" }).returning();
    for (const action of ["contacted", "invoiced", "paid", "activated"] as const) {
      await transitionPlanRequest({ requestId: req!.id, action, organizationId: id });
    }
    const [row] = await rawDb.select().from(schema.organizations).where(eq(schema.organizations.id, id));
    expect(row).toMatchObject({ plan: "starter", planExpiresAt: expect.any(Date) });
  });
});
