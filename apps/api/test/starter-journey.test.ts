import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { and, eq } from "drizzle-orm";
import { pool, rawDb, schema, scopedDb } from "@sector/db";
import { buildApp } from "../src/app.js";
import { transitionPlanRequest } from "../src/lib/plan-invoicing.js";
import { startMockWordPress, type MockWp } from "./helpers/mock-wordpress.js";
import { buildActions } from "../../../services/workers/src/report/analysis.js";
import { renderReportHtml } from "../../../services/workers/src/report/render.js";
import type { ReportData } from "../../../services/workers/src/report/types.js";

// The paid journey a Starter customer takes, end to end, in order, through the real API and a
// real database: free audit → signup → Starter request → ops marks it paid → ownership →
// full report → WordPress fix → live re-check → restore. Each step is also tested on its own
// elsewhere; this file exists so a change that breaks the hand-off BETWEEN steps fails CI
// before it reaches a paying NGO. What it cannot prove: the real WordPress plugin, a real
// Chromium crawl, and email delivery (see docs/runbooks/go-live-checklist.md).

let app: FastifyInstance; let wp: MockWp;
const APP_PASSWORD = "abcd efgh ijkl mnop";
const EMAIL = "owner@journey-ngo.org";
const queued: { reportId: string; organizationId: string }[] = [];
let ip = 0;
const from = () => `203.0.113.${++ip}`; // spread requests so per-IP limits do not interfere

let cookie = ""; let orgId = ""; let reportId = ""; let findingId = ""; let logId = "";
const call = (method: "GET" | "POST", url: string, payload?: unknown, as = cookie) =>
  app.inject({ method, url, remoteAddress: from(), headers: as ? { cookie: as } : {}, payload: payload as never });

beforeAll(async () => {
  vi.stubEnv("RESEND_API_KEY", ""); vi.stubEnv("EMAIL_FROM", "");
  wp = await startMockWordPress({ username: "admin", appPassword: APP_PASSWORD });
  app = await buildApp({ reportQueue: { add: async (job) => { queued.push(job); } } });
  await app.ready();
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await pool.query("TRUNCATE organizations, users, memberships, organization_profiles, sessions, security_event_log, plan_requests, reports, site_verifications, funnel_events CASCADE");
  await wp.close(); await app.close(); await pool.end();
});

describe("Starter journey, end to end", () => {
  it("1. a visitor runs the free audit without an account and sees the missing organization details", async () => {
    const res = await call("POST", "/audit", { url: wp.url }, "");
    expect(res.statusCode).toBe(200);
    const schemaCheck = res.json().checks.find((c: { checkId: string }) => c.checkId === "schema");
    expect(schemaCheck.passed).toBe(false);
  });

  it("2. they create an account for that website and start on Free", async () => {
    const res = await call("POST", "/auth/signup", { acceptTerms: true, organizationName: "Journey NGO", name: "Owner", email: EMAIL, password: "long-enough-password", websiteUrl: wp.url }, "");
    expect(res.statusCode).toBe(201);
    orgId = res.json().organizationId;
    cookie = res.cookies.filter((c) => c.name === "sector_session").map((c) => `${c.name}=${c.value}`).join("; ");
    expect((await call("GET", "/organization/plan")).json().plan).toBe("free");
    expect((await call("POST", "/reports")).statusCode).toBe(403); // the full report is paid
  });

  it("3. they request Starter; nothing unlocks until operations records the payment", async () => {
    const req = await call("POST", "/plan-requests", { organizationName: "Journey NGO", contactName: "Owner", email: EMAIL, plan: "starter", billingCycle: "one_time" });
    expect(req.statusCode).toBe(202);
    const [row] = await rawDb.select().from(schema.planRequests).where(and(eq(schema.planRequests.email, EMAIL), eq(schema.planRequests.plan, "starter")));
    const now = new Date();
    await transitionPlanRequest({ requestId: row!.id, action: "contacted", now });
    const invoice = await transitionPlanRequest({ requestId: row!.id, action: "invoiced", organizationId: orgId, now });
    expect(invoice.invoiceSubtotal).toBe(1999);
    expect((await call("GET", "/organization/plan")).json().plan).toBe("free");
    await transitionPlanRequest({ requestId: row!.id, action: "paid", now });
    await transitionPlanRequest({ requestId: row!.id, action: "activated", now });
    expect((await call("GET", "/organization/plan")).json().plan).toBe("starter");
  });

  it("4. the full report waits for proof of ownership, which connecting WordPress gives", async () => {
    expect((await call("POST", "/reports")).json().error).toBe("site_not_verified");
    const conn = await call("POST", "/connections/wordpress", { siteUrl: wp.url, username: "admin", applicationPassword: APP_PASSWORD });
    expect(conn.statusCode).toBe(201);
    expect(JSON.stringify(conn.json())).not.toContain(APP_PASSWORD);
    const check = await call("POST", "/site-verification/check");
    expect(check.statusCode).toBe(200);
    expect(check.json()).toMatchObject({ verified: true, method: "wordpress" });
  });

  it("5. the full report is queued for this organization, and the finished report is theirs alone", async () => {
    const res = await call("POST", "/reports");
    expect(res.statusCode).toBe(202);
    reportId = res.json().id;
    expect(queued.at(-1)).toEqual({ reportId, organizationId: orgId });
    // Stand-in for the worker: the real renderer on facts shaped like the mock site.
    const data: ReportData = {
      siteUrl: wp.url, organizationName: "Journey NGO", generatedAt: new Date().toISOString(),
      pages: [{ url: wp.url, status: 200, title: "Journey NGO", metaDescription: "", canonical: wp.url, lang: "en", hasViewport: true, h1: 1, h2: 0, jsonLdTypes: [], images: 0, imagesMissingAlt: 0, words: 300, internalLinks: [], socialLinks: [], og: {} }],
      brokenLinks: [], unreachable: [], lighthouse: [], axe: [], screenshots: {}, social: [], notes: [],
    };
    await scopedDb(orgId).reports.update(reportId, { status: "done", html: renderReportHtml(data, buildActions(data)), pdf: Buffer.from("%PDF-1.4 journey"), finishedAt: new Date() });
    const html = await call("GET", `/reports/${reportId}/html`);
    expect(html.statusCode).toBe(200);
    expect(html.body).toContain("Journey NGO");
    expect(html.body).toContain("Tell search engines who you are");
    expect((await call("GET", `/reports/${reportId}/pdf`)).headers["content-type"]).toContain("application/pdf");
  });

  it("6. SEctOr fixes the organization details on WordPress and confirms it live", async () => {
    const audit = await call("POST", "/audits", { url: wp.url });
    expect(audit.statusCode).toBe(201);
    findingId = audit.json().findings.find((f: { checkId: string }) => f.checkId === "schema").id;
    const proposal = await call("GET", `/findings/${findingId}/proposal`);
    expect(proposal.statusCode).toBe(200);
    const fix = await call("POST", `/findings/${findingId}/remediate`, { approvalToken: proposal.json().approvalToken });
    expect(fix.statusCode).toBe(200);
    expect(fix.json()).toMatchObject({ mode: "applied", status: "verified" });
    expect(fix.json().afterScore).toBeGreaterThan(fix.json().beforeScore);
    expect(wp.state.jsonLd).toMatchObject({ name: "Journey NGO" });
    logId = fix.json().remediationLogId;
  });

  it("7. they can put the site back exactly as it was", async () => {
    const restored = await call("POST", `/remediations/${logId}/restore`, { confirm: true });
    expect(restored.statusCode).toBe(200);
    expect(restored.json().status).toBe("restored");
    expect(wp.state.jsonLd).toBe(null);
  });

  it("8. another organization cannot see any of it", async () => {
    const other = await call("POST", "/auth/signup", { acceptTerms: true, organizationName: "Other NGO", name: "Other", email: "owner@other-journey.org", password: "long-enough-password" }, "");
    const otherCookie = other.cookies.filter((c) => c.name === "sector_session").map((c) => `${c.name}=${c.value}`).join("; ");
    expect((await call("GET", `/reports/${reportId}/html`, undefined, otherCookie)).statusCode).toBe(404);
    expect((await call("GET", `/findings/${findingId}/proposal`, undefined, otherCookie)).statusCode).toBeGreaterThanOrEqual(403);
    expect((await call("POST", `/remediations/${logId}/restore`, { confirm: true }, otherCookie)).statusCode).toBeGreaterThanOrEqual(403);
    expect((await call("GET", "/remediations", undefined, otherCookie)).json()).toEqual([]);
  });
});
