import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { pool, rawDb, schema, scopedDb } from "@sector/db";
import { currentMonthIst } from "@sector/shared/impact";
import { buildApp } from "../src/app.js";

// Impact and donor reporting add-ons (docs/plans/build-plan-branded-report-addons-media-2026-12-19.md, section 2):
// add-on gating, validation, owner review, frozen report snapshots, roles and tenant isolation.
let app: FastifyInstance; let n = 0;
const queued: { reportId: string; organizationId: string; kind?: "impact" }[] = [];
const month = currentMonthIst();

async function org(plan: string, addons: { addon: string; expiresAt?: Date | null }[] = []) {
  const res = await app.inject({ method: "POST", url: "/auth/signup", remoteAddress: `192.0.2.${++n}`, payload: { acceptTerms: true, organizationName: `Impact ${n}`, name: "Owner", email: `impact${n}@example.org`, password: "long-enough-password", websiteUrl: `https://impact${n}.example.org` } });
  expect(res.statusCode).toBe(201);
  const c = res.cookies.find((x) => x.name === "sector_session")!;
  const orgId = res.json().organizationId as string; const userId = res.json().userId as string;
  await rawDb.update(schema.organizations).set({ plan }).where(eq(schema.organizations.id, orgId));
  for (const a of addons) await rawDb.insert(schema.organizationAddons).values({ organizationId: orgId, addon: a.addon, expiresAt: a.expiresAt ?? null });
  return { cookie: `${c.name}=${c.value}`, orgId, userId };
}
const call = (cookie: string, method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, payload?: unknown) =>
  app.inject({ method, url, remoteAddress: "198.51.100.88", headers: { cookie }, payload: payload as never });
const both = [{ addon: "impact_reporting" }, { addon: "donor_reporting" }];

beforeAll(async () => { app = await buildApp({ reportQueue: { add: async (job) => { queued.push(job); } } }); await app.ready(); });
afterAll(async () => {
  await pool.query("TRUNCATE organizations, users, memberships, organization_profiles, sessions, security_event_log, funnel_events CASCADE");
  await app.close(); await pool.end();
});

describe("add-on gating", () => {
  it("refuses impact data without the add-on, on Free, and after the add-on ends", async () => {
    const none = await org("growth");
    expect((await call(none.cookie, "GET", "/impact/programs")).json().error).toBe("addon_required");
    const free = await org("free", [{ addon: "impact_reporting" }]);
    const r = await call(free.cookie, "POST", "/impact/programs", { name: "Reading" });
    expect(r.statusCode).toBe(403);
    expect(r.json().message).toMatch(/paid plans/);
    const lapsed = await org("growth", [{ addon: "impact_reporting", expiresAt: new Date(Date.now() - 1000) }]);
    expect((await call(lapsed.cookie, "GET", "/impact/programs")).statusCode).toBe(403);
  });

  it("lists add-ons with no price promised", async () => {
    const a = await org("starter", [{ addon: "impact_reporting" }]);
    const body = (await call(a.cookie, "GET", "/addons")).json();
    expect(body.addons.find((x: { addon: string }) => x.addon === "impact_reporting")).toMatchObject({ active: true, price: { monthly: null, annual: null } });
    expect(body.addons.find((x: { addon: string }) => x.addon === "donor_reporting").active).toBe(false);
  });
});

describe("programmes, indicators and results", () => {
  let A: Awaited<ReturnType<typeof org>>; let B: Awaited<ReturnType<typeof org>>;
  let programId = ""; let indicatorId = ""; let resultId = "";

  it("creates a programme and validates indicators", async () => {
    A = await org("growth", both); B = await org("growth", both);
    const p = await call(A.cookie, "POST", "/impact/programs", { name: "Reading circles", csrArea: "ii" });
    expect(p.statusCode).toBe(201); programId = p.json().id;
    expect((await call(A.cookie, "POST", "/impact/programs", { name: "X", csrArea: "xx" })).statusCode).toBe(400);
    expect((await call(A.cookie, "POST", `/impact/programs/${programId}/indicators`, { name: "Reading level", kind: "outcome", unit: "percent" })).json().message).toMatch(/measured/);
    expect((await call(A.cookie, "POST", `/impact/programs/${programId}/indicators`, { name: "Sessions", kind: "activity", unit: "count", target: "12.5" })).statusCode).toBe(400);
    const i = await call(A.cookie, "POST", `/impact/programs/${programId}/indicators`, { name: "Sessions", kind: "activity", unit: "count", target: 100 });
    expect(i.statusCode).toBe(201); expect(i.json().target).toBe(100); indicatorId = i.json().id;
  });

  it("saves one value per month, refuses future months and bad values, and clears review on change", async () => {
    expect((await call(A.cookie, "PUT", `/impact/indicators/${indicatorId}/results/2999-01`, { value: 3, sourceLabel: "Register" })).statusCode).toBe(400);
    expect((await call(A.cookie, "PUT", `/impact/indicators/${indicatorId}/results/${month}`, { value: "3.5", sourceLabel: "Register" })).statusCode).toBe(400);
    const r = await call(A.cookie, "PUT", `/impact/indicators/${indicatorId}/results/${month}`, { value: "30", sourceLabel: "Attendance register" });
    expect(r.statusCode).toBe(200); resultId = r.json().id;
    expect((await call(A.cookie, "POST", `/impact/results/${resultId}/review`)).json().reviewed).toBe(true);
    const again = await call(A.cookie, "PUT", `/impact/indicators/${indicatorId}/results/${month}`, { value: "31", sourceLabel: "Attendance register" });
    expect(again.json()).toMatchObject({ id: resultId, value: 31, reviewed: false });
    await call(A.cookie, "POST", `/impact/results/${resultId}/review`);
  });

  it("only owners review; viewers read but cannot write", async () => {
    await rawDb.update(schema.memberships).set({ role: "staff" }).where(eq(schema.memberships.userId, A.userId));
    expect((await call(A.cookie, "POST", `/impact/results/${resultId}/review`)).statusCode).toBe(403);
    await rawDb.update(schema.memberships).set({ role: "viewer" }).where(eq(schema.memberships.userId, A.userId));
    expect((await call(A.cookie, "GET", "/impact/programs")).statusCode).toBe(200);
    expect((await call(A.cookie, "POST", "/impact/programs", { name: "No" })).statusCode).toBe(403);
    expect((await call(A.cookie, "PUT", `/impact/indicators/${indicatorId}/results/${month}`, { value: 1, sourceLabel: "x" })).statusCode).toBe(403);
    await rawDb.update(schema.memberships).set({ role: "owner" }).where(eq(schema.memberships.userId, A.userId));
  });

  it("CROSS-TENANT: another organization's ids answer 404 and change nothing", async () => {
    expect((await call(B.cookie, "PATCH", `/impact/programs/${programId}`, { name: "Taken" })).statusCode).toBe(404);
    expect((await call(B.cookie, "POST", `/impact/programs/${programId}/indicators`, { name: "X", kind: "activity", unit: "count" })).statusCode).toBe(404);
    expect((await call(B.cookie, "PUT", `/impact/indicators/${indicatorId}/results/${month}`, { value: 1, sourceLabel: "x" })).statusCode).toBe(404);
    expect((await call(B.cookie, "POST", `/impact/results/${resultId}/review`)).statusCode).toBe(404);
    expect((await call(B.cookie, "DELETE", `/impact/results/${resultId}`)).statusCode).toBe(404);
    expect((await call(B.cookie, "POST", "/impact/reports", { kind: "impact", from: month, to: month, programIds: [programId] })).statusCode).toBe(404);
    expect(await scopedDb(B.orgId).impact.programs.get(programId)).toBeNull();
    expect((await scopedDb(A.orgId).impact.programs.get(programId))!.name).toBe("Reading circles");
    expect((await call(B.cookie, "GET", `/impact/results?from=${month}&to=${month}`)).json()).toEqual([]);
  });

  it("summarises reviewed results only", async () => {
    const s = (await call(A.cookie, "GET", `/impact/summary?from=${month}&to=${month}`)).json();
    expect(s.programmes[0].indicators[0]).toMatchObject({ total: 31, progressPercent: 31 });
    expect((await call(A.cookie, "GET", "/impact/summary?from=2026-05&to=2026-01")).statusCode).toBe(400);
  });

  it("queues an impact report with a frozen snapshot, and a CSR report for donor add-on holders", async () => {
    const r = await call(A.cookie, "POST", "/impact/reports", { kind: "impact", from: month, to: month });
    expect(r.statusCode).toBe(202);
    expect(queued.at(-1)).toEqual({ reportId: r.json().id, organizationId: A.orgId, kind: "impact" });
    const row = await scopedDb(A.orgId).impact.reports.findById(r.json().id);
    expect((row!.snapshot as { programmes: { indicators: { total: number }[] }[] }).programmes[0]!.indicators[0]!.total).toBe(31);
    await scopedDb(A.orgId).impact.reports.update(r.json().id, { status: "done", finishedAt: new Date() });
    expect((await call(A.cookie, "POST", "/impact/reports", { kind: "impact", template: "csr", from: month, to: month })).statusCode).toBe(400);
    expect((await call(A.cookie, "POST", "/impact/reports", { kind: "donor", template: "csr", from: month, to: month })).json().message).toMatch(/funder/);
    const csr = await call(A.cookie, "POST", "/impact/reports", { kind: "donor", template: "csr", from: month, to: month, funderName: "Acme Ltd", amountSanctioned: "500000" });
    expect(csr.statusCode).toBe(202);
    expect(await scopedDb(B.orgId).impact.reports.findById(csr.json().id)).toBeNull();
    expect((await call(B.cookie, "GET", `/impact/reports/${csr.json().id}/pdf`)).statusCode).toBe(404);
  });

  it("donor reports need the donor add-on", async () => {
    const c = await org("growth", [{ addon: "impact_reporting" }]);
    const p = (await call(c.cookie, "POST", "/impact/programs", { name: "Food" })).json();
    const i = (await call(c.cookie, "POST", `/impact/programs/${p.id}/indicators`, { name: "Meals", kind: "output", unit: "count" })).json();
    const r = (await call(c.cookie, "PUT", `/impact/indicators/${i.id}/results/${month}`, { value: 5, sourceLabel: "Kitchen log" })).json();
    await call(c.cookie, "POST", `/impact/results/${r.id}/review`);
    const res = await call(c.cookie, "POST", "/impact/reports", { kind: "donor", from: month, to: month, funderName: "Acme" });
    expect(res.statusCode).toBe(403); expect(res.json().addon).toBe("donor_reporting");
  });
});
