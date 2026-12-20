import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { and, eq } from "drizzle-orm";
import { platformAdmin, pool, rawDb, schema } from "@sector/db";
import { buildApp } from "../src/app.js";

// Platform-admin panel: gate, logging, cross-org ranking, and that tenant isolation for normal
// routes is unchanged (docs/plans/feature-spec-platform-admin-ngo-ranking.md).
describe("platform admin panel", () => {
  let app: FastifyInstance;
  const users: Record<string, { cookie: string; orgId: string; userId: string }> = {};
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);

  async function signup(key: string, orgName: string, email: string) {
    const res = await app.inject({ method: "POST", url: "/auth/signup", payload: { acceptTerms: true, organizationName: orgName, name: "Owner", email, password: "long-enough-password" } });
    expect(res.statusCode).toBe(201);
    const c = res.cookies.find((x) => x.name === "sector_session")!;
    const [u] = await rawDb.select().from(schema.users).where(eq(schema.users.email, email));
    users[key] = { cookie: `${c.name}=${c.value}`, orgId: res.json().organizationId as string, userId: u!.id };
  }
  const get = (key: string | null, url: string) => app.inject({ method: "GET", url, headers: key ? { cookie: users[key]!.cookie } : {} });
  const events = (userId: string, action: string) => rawDb.select().from(schema.securityEventLog)
    .where(and(eq(schema.securityEventLog.userId, userId), eq(schema.securityEventLog.action, action)));

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
    await signup("ops", "SEctOr Ops", "ops@platform-admin-test.org");
    await signup("rising", "Rising NGO", "owner@rising-test.org");
    await signup("flat", "Flat NGO", "owner@flat-test.org");
    await signup("csr", "Acme CSR", "csr@acme-test.org");
    await rawDb.update(schema.organizationProfiles).set({ orgType: "csr" }).where(eq(schema.organizationProfiles.organizationId, users.csr!.orgId));
    // Synthetic signals only. Rising: 50 -> 75 over the window; Flat: 75 -> 75. Both post the same.
    await rawDb.insert(schema.audits).values([
      { organizationId: users.rising!.orgId, url: "https://rising.example.org/", score: 50, runAt: daysAgo(80) },
      { organizationId: users.rising!.orgId, url: "https://rising.example.org/", score: 75, runAt: daysAgo(3) },
      { organizationId: users.flat!.orgId, url: "https://flat.example.org/", score: 75, runAt: daysAgo(80) },
      { organizationId: users.flat!.orgId, url: "https://flat.example.org/", score: 75, runAt: daysAgo(3) },
      { organizationId: users.csr!.orgId, url: "https://acme.example.com/", score: 99, runAt: daysAgo(3) },
    ]);
    for (const key of ["rising", "flat"] as const) {
      for (const n of [70, 40, 10]) {
        const [asset] = await rawDb.insert(schema.contentAssets).values({ organizationId: users[key]!.orgId, kind: "social_post", title: "t", body: "b", status: "exported", createdBy: users[key]!.userId }).returning();
        await rawDb.insert(schema.calendarItems).values({ organizationId: users[key]!.orgId, contentAssetId: asset!.id, date: daysAgo(n).toISOString().slice(0, 10), channel: "instagram", objective: "awareness", assignee: "Owner" });
      }
    }
    await platformAdmin.grant(users.ops!.userId, "test");
  });

  afterAll(async () => {
    await pool.query("TRUNCATE organizations, users, memberships, sessions, security_event_log, platform_admins CASCADE");
    await app.close();
    await pool.end();
  });

  it("refuses unauthenticated requests", async () => {
    expect((await get(null, "/admin/ngos")).statusCode).toBe(401);
  });

  it("hides the panel from an organization owner and logs the attempt", async () => {
    const res = await get("rising", "/admin/ngos");
    expect(res.statusCode).toBe(404);
    expect(JSON.stringify(res.json())).not.toContain("Flat NGO");
    expect((await get("rising", `/admin/ngos/${users.flat!.orgId}`)).statusCode).toBe(404);
    expect((await events(users.rising!.userId, "platform_admin_denied")).length).toBe(2);
  });

  it("ranks NGOs across organizations for a platform admin, movers first, CSR companies left out", async () => {
    const res = await get("ops", "/admin/ngos");
    expect(res.statusCode).toBe(200);
    const body = res.json();
    const names = body.ngos.map((n: { name: string }) => n.name);
    expect(names.indexOf("Rising NGO")).toBeLessThan(names.indexOf("Flat NGO"));
    expect(names).not.toContain("Acme CSR");
    const rising = body.ngos.find((n: { name: string }) => n.name === "Rising NGO");
    expect(rising.facts.websiteChange).toBe(25);
    expect(rising.facts.postsPerMonth).toBe(1);
    expect(rising.missing).toEqual(["impact"]);
    expect(body.impactAvailable).toBe(false);
    expect(body.config.weights).toEqual({ website: 0.4, impact: 0.35, posting: 0.25 });
    // Aggregates only: no emails or content bodies leave the panel.
    expect(res.body).not.toContain("@rising-test.org");
    expect((await events(users.ops!.userId, "platform_admin_access")).length).toBeGreaterThanOrEqual(1);
  });

  it("can leave thin-data organizations off the shortlist", async () => {
    const body = (await get("ops", "/admin/ngos?includeThin=false&limit=10")).json();
    expect(body.ngos.every((n: { thinData: boolean }) => !n.thinData)).toBe(true);
    expect(body.ngos.map((n: { name: string }) => n.name)).not.toContain("SEctOr Ops");
  });

  it("validates query input", async () => {
    expect((await get("ops", "/admin/ngos?limit=0")).statusCode).toBe(400);
  });

  it("shows one NGO's trend lines and latest reports, and logs which NGO was opened", async () => {
    const res = await get("ops", `/admin/ngos/${users.rising!.orgId}`);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.organization.name).toBe("Rising NGO");
    expect(body.trends.websiteScore.map((p: { score: number }) => p.score)).toEqual([50, 75]);
    expect(body.trends.postsPerMonth.reduce((a: number, p: { count: number }) => a + p.count, 0)).toBe(3);
    expect(Array.isArray(body.reports)).toBe(true);
    const logged = await events(users.ops!.userId, "platform_admin_access");
    expect(logged.some((e) => e.detail?.includes(`target=${users.rising!.orgId}`))).toBe(true);
    expect((await get("ops", `/admin/ngos/${crypto.randomUUID()}`)).statusCode).toBe(404);
  });

  it("does not widen a platform admin's normal routes: they still see only their own organization", async () => {
    const audits = (await get("ops", "/audits")).json() as { url: string }[];
    expect(audits).toEqual([]);
    const me = (await get("ops", "/auth/me")).json();
    expect(me.organizationId).toBe(users.ops!.orgId);
  });

  it("stops access as soon as the grant is revoked", async () => {
    await platformAdmin.revoke(users.ops!.userId);
    expect((await get("ops", "/admin/ngos")).statusCode).toBe(404);
    await platformAdmin.grant(users.ops!.userId, "test");
  });
});
