import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { pool, rawDb, schema } from "@sector/db";
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from "@sector/shared/demo";
import { seedPlanDemos } from "../src/lib/seed-plans.js";
import { buildApp } from "../src/app.js";

const clear = () => pool.query("TRUNCATE organizations, users CASCADE");
let app: Awaited<ReturnType<typeof buildApp>>;
beforeAll(async () => { app = await buildApp(); await app.ready(); });
beforeEach(async () => { await clear(); });
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => { await clear(); await app.close(); await pool.end(); });

describe("non-destructive plan demos", () => {
  it("seeds five separate logins through real auth and keeps API gates and tenancy", async () => {
    await seedPlanDemos();
    for (const account of DEMO_ACCOUNTS) {
      const login = await app.inject({ method: "POST", url: "/auth/login", payload: { email: account.email, password: DEMO_PASSWORD } });
      expect(login.statusCode).toBe(200);
      const headers = { cookie: login.cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join("; ") };
      const me = await app.inject({ url: "/auth/me", headers });
      expect(me.json()).toMatchObject({ organizationId: account.organizationId, plan: account.plan });
      const content = await app.inject({ url: "/content", headers });
      expect(content.statusCode).toBe(["free", "starter"].includes(account.plan) ? 403 : 200);
      if (!["free", "starter"].includes(account.plan)) {
        const assets = content.json();
        expect(assets).toHaveLength(3);
        expect(assets.every((asset: { id: string; model: string }) => asset.id.startsWith(account.organizationId) && asset.model === "demo-seed")).toBe(true);
        expect(assets.find((asset: { id: string }) => asset.id === `${account.organizationId}-approved`).status).toBe("approved");
        expect(assets.find((asset: { id: string }) => asset.id === `${account.organizationId}-draft`).status).toBe("draft");
      }
      const audit = (await app.inject({ url: `/audits/${account.organizationId}-audit`, headers })).json();
      expect(audit.findings.map((finding: { checkId: string }) => finding.checkId).sort()).toEqual(["schema", "faq_pairs", "heading_hierarchy", "front_loaded_stat", "llms_txt", "robots_txt_ai_block", "freshness"].sort());
      expect((await app.inject({ url: "/connections/postiz", headers })).statusCode).toBe(["pro", "max"].includes(account.plan) ? 200 : 403);
      const caps = (await app.inject({ url: "/organization/capabilities", headers })).json();
      expect(caps.workflows).toHaveLength(12);
      expect(caps.connections).toEqual({ wordpress: false, postiz: false });
      expect(caps.workflows.find((row: { id: string }) => row.id === "ad_grants").status).toBe(account.plan === "max" ? "unavailable" : "locked");
    }
  });
  it("preserves the original demo, edited drafts, passwords and sessions across repeated seeds", async () => {
    await rawDb.insert(schema.organizations).values({ id: "original-demo", name: "Original (Demo)", plan: "pro" });
    await seedPlanDemos();
    const starter = DEMO_ACCOUNTS[2]!;
    await rawDb.update(schema.contentAssets).set({ body: "Owner's saved work", revision: 7 }).where(eq(schema.contentAssets.id, `${starter.organizationId}-draft`));
    const [before] = await rawDb.select().from(schema.users).where(eq(schema.users.id, starter.userId));
    const login = await app.inject({ method: "POST", url: "/auth/login", payload: { email: starter.email, password: DEMO_PASSWORD } });
    await seedPlanDemos();
    expect((await rawDb.select().from(schema.users))).toHaveLength(5);
    expect((await rawDb.select().from(schema.organizations))).toHaveLength(6);
    expect((await rawDb.select().from(schema.contentAssets))).toHaveLength(9);
    expect((await rawDb.select().from(schema.users).where(eq(schema.users.id, starter.userId)))[0]!.passwordHash).toBe(before!.passwordHash);
    expect((await rawDb.select().from(schema.contentAssets).where(eq(schema.contentAssets.id, `${starter.organizationId}-draft`)))[0]).toMatchObject({ body: "Owner's saved work", revision: 7 });
    expect((await rawDb.select().from(schema.organizations).where(eq(schema.organizations.id, "original-demo")))[0]!.plan).toBe("pro");
    expect((await app.inject({ url: "/auth/me", headers: { cookie: login.cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join("; ") } })).statusCode).toBe(200);
  });
  it("refuses production without writing a row", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await expect(seedPlanDemos()).rejects.toThrow("production");
    expect(await rawDb.select().from(schema.organizations)).toHaveLength(0);
  });
  it("refuses remote destinations and connection-string host overrides before opening a transaction", async () => {
    const transaction = vi.spyOn(rawDb, "transaction");
    try {
      for (const destination of ["postgresql://demo:demo@db.example.com/production", "postgresql://demo:demo@localhost/db?host=db.example.com", "postgresql://demo:demo@127.0.0.1/db?HOSTADDR=203.0.113.1"]) {
        vi.stubEnv("DATABASE_URL", destination);
        await expect(seedPlanDemos()).rejects.toThrow(/Remote databases are refused/);
      }
      expect(transaction).not.toHaveBeenCalled();
    } finally { transaction.mockRestore(); }
  });
  it("refuses missing URLs and changed pool destinations before any transaction", async () => {
    const transaction = vi.spyOn(rawDb, "transaction");
    try {
      vi.stubEnv("DATABASE_URL", undefined);
      await expect(seedPlanDemos()).rejects.toThrow("explicit local DATABASE_URL");
      vi.stubEnv("DATABASE_URL", "postgresql://demo:demo@localhost:5432/a-different-local-db");
      await expect(seedPlanDemos()).rejects.toThrow("pool destination differs");
      expect(transaction).not.toHaveBeenCalled();
    } finally { transaction.mockRestore(); }
  });
  it("rolls back the whole seed on an existing real email or organization collision", async () => {
    await rawDb.insert(schema.users).values({ id: "real-owner", email: DEMO_ACCOUNTS[2]!.email, name: "Existing owner", passwordHash: "preserve-me" });
    await expect(seedPlanDemos()).rejects.toThrow("Refusing to overwrite");
    expect(await rawDb.select().from(schema.organizations)).toHaveLength(0);
    expect((await rawDb.select().from(schema.users))[0]!.passwordHash).toBe("preserve-me");
  });
  it("refuses a reparented demo membership rather than adopting another tenant", async () => {
    await seedPlanDemos();
    await rawDb.insert(schema.organizations).values({ id: "other-tenant", name: "Another NGO" });
    await rawDb.update(schema.memberships).set({ organizationId: "other-tenant" }).where(eq(schema.memberships.userId, DEMO_ACCOUNTS[1]!.userId));
    await expect(seedPlanDemos()).rejects.toThrow("Refusing to overwrite");
    expect((await rawDb.select().from(schema.memberships).where(eq(schema.memberships.userId, DEMO_ACCOUNTS[1]!.userId)))[0]!.organizationId).toBe("other-tenant");
  });
  it("refuses child-record ID collisions before creating a cross-tenant calendar reference", async () => {
    await rawDb.insert(schema.organizations).values({ id: "other-tenant", name: "Existing NGO" });
    await rawDb.insert(schema.contentAssets).values({ id: "sector-demo-starter-approved", organizationId: "other-tenant", kind: "social_post", title: "Existing private draft", body: "Must stay private", createdBy: "other-owner" });
    await expect(seedPlanDemos()).rejects.toThrow("another organization");
    expect(await rawDb.select().from(schema.organizations)).toHaveLength(1);
    expect(await rawDb.select().from(schema.calendarItems)).toHaveLength(0);
  });
});
