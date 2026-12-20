import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { pool, rawDb, schema } from "@sector/db";
import { seedPlanDemos } from "../src/lib/seed-plans.js";
import { buildApp } from "../src/app.js";

let app: Awaited<ReturnType<typeof buildApp>>;
let cookie: string;
const org = "sector-demo-starter";
const caps = () => app.inject({ url: "/organization/capabilities", headers: { cookie } });
beforeAll(async () => {
  await seedPlanDemos(); app = await buildApp(); await app.ready();
  const login = await app.inject({ method: "POST", url: "/auth/login", payload: { email: "starter@demo.sector.local", password: "demo-password-2026" } });
  cookie = login.cookies.map((item) => `${item.name}=${item.value}`).join("; ");
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => { await pool.query("TRUNCATE organizations, users CASCADE"); await app.close(); await pool.end(); });

describe("runtime capability contract", () => {
  it("requires authentication and exposes only safe configuration flags", async () => {
    expect((await app.inject({ url: "/organization/capabilities" })).statusCode).toBe(401);
    vi.stubEnv("RESEND_API_KEY", "never-disclose-resend"); vi.stubEnv("EMAIL_FROM", "demo@example.test");
    vi.stubEnv("ANTHROPIC_API_KEY", "never-disclose-ai"); vi.stubEnv("LLM_PROVIDER", "anthropic"); vi.stubEnv("LLM_MODEL", "test-model");
    const response = await caps();
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ plan: "starter", services: { email: true, credentialStorage: true }, content: { generation: true } });
    expect(response.json().connections).toEqual({ wordpress: false, emailTool: false });
    expect(response.body).not.toContain("never-disclose"); expect(response.body).not.toContain("credentialsEncrypted"); expect(response.body).not.toContain("demo@example.test");
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", "invalid"); vi.stubEnv("EMAIL_FROM", " ");
    expect((await caps()).json().services).toEqual({ email: false, credentialStorage: false });
  });
  it("uses only this organization's matching ownership and WordPress connection", async () => {
    await rawDb.insert(schema.siteVerifications).values({ organizationId: "sector-demo-growth", host: "example.org", token: "other-tenant-token", verifiedAt: new Date() });
    expect((await caps()).json().site.verified).toBe(false);
    await rawDb.insert(schema.siteVerifications).values({ organizationId: org, host: "example.org", token: "own-token-not-for-capabilities", verifiedAt: new Date() });
    const own = await caps(); expect(own.json().site.verified).toBe(true); expect(own.body).not.toContain("own-token");
    await rawDb.insert(schema.platformConnections).values({ organizationId: org, provider: "wordpress", siteUrl: "https://another.example/", credentialsEncrypted: "never-disclose-encrypted" });
    let value = (await caps()).json();
    expect(value.connections).toEqual({ wordpress: true, emailTool: false }); expect(value.site.wordpressMatches).toBe(false);
    expect(value.workflows.find((row: { id: string }) => row.id === "wordpress").status).toBe("setup");
    await rawDb.update(schema.platformConnections).set({ siteUrl: "https://example.org/" }).where(eq(schema.platformConnections.organizationId, org));
    value = (await caps()).json(); expect(value.site.wordpressMatches).toBe(true);
    expect(value.workflows.find((row: { id: string }) => row.id === "wordpress").status).toBe("configured");
    await rawDb.update(schema.organizationProfiles).set({ websiteUrl: "https://new.example.org/" }).where(eq(schema.organizationProfiles.organizationId, org));
    value = (await caps()).json(); expect(value.site.verified).toBe(false); expect(value.site.wordpressMatches).toBe(false);
  });
});

describe("public plan table", () => {
  it("serves names, prices, badge and limits from plan_configs, with no session", async () => {
    const response = await app.inject({ url: "/plans" });
    expect(response.statusCode).toBe(200);
    const growth = response.json().plans.find((p: { plan: string }) => p.plan === "growth");
    expect(growth).toMatchObject({ name: "Growth", monthlyPrice: 3999, annualPrice: 39999, badge: "Recommended", limits: { socialPosts: 15, emailCampaigns: 2, teamMembers: 3 } });
  });
});
