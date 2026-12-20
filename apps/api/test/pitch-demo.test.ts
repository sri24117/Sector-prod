import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { pool, rawDb, schema } from "@sector/db";
import { PITCH_DEMO } from "@sector/shared/demo";
import { buildApp } from "../src/app.js";
import { seedPitchDemo } from "../src/lib/seed-pitch-demo.js";

// The shared sales demo: seeded with fictional data, opened with one click, and read-only.
let app: FastifyInstance;
const wipe = () => pool.query("TRUNCATE organizations, users, memberships, organization_profiles, sessions, security_event_log, audits, findings, remediation_logs, brand_kits, consent_records, content_assets, calendar_items CASCADE");
beforeAll(async () => { await wipe(); app = await buildApp(); await app.ready(); });
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => { await wipe(); await app.close(); await pool.end(); });

async function openDemo() {
  const r = await app.inject({ method: "POST", url: "/auth/demo" });
  const c = r.cookies.find((x) => x.name === "sector_session");
  return { r, cookie: c ? `${c.name}=${c.value}` : "" };
}

describe("pitch demo", () => {
  it("stays closed until switched on, and until it is seeded", async () => {
    expect((await openDemo()).r.statusCode).toBe(404);
    vi.stubEnv("PITCH_DEMO_ENABLED", "true");
    expect((await openDemo()).r.statusCode).toBe(404); // not seeded yet
  });

  it("seeds a fictional NGO with an improving score, then opens it read-only", async () => {
    await seedPitchDemo();
    await seedPitchDemo(); // re-running rebuilds it, nothing duplicates
    vi.stubEnv("PITCH_DEMO_ENABLED", "true");
    const { r, cookie } = await openDemo();
    expect(r.statusCode).toBe(200);
    const me = (await app.inject({ method: "GET", url: "/auth/me", headers: { cookie } })).json();
    expect(me).toMatchObject({ organizationId: PITCH_DEMO.organizationId, readOnlyDemo: true, plan: "growth", websiteUrl: "https://nirmala-learning.example/" });
    const audits = (await app.inject({ method: "GET", url: "/audits", headers: { cookie } })).json() as { score: number }[];
    expect(audits.map((a) => a.score).sort((x, y) => x - y)).toEqual([35, 65, 85]);

    for (const [method, url, payload] of [["POST", "/audits", {}], ["PATCH", "/organization/profile", { websiteUrl: "https://real-ngo.org" }], ["POST", "/billing/checkout", { plan: "starter", billingCycle: "one_time", buyerStateCode: "36" }]] as const) {
      const res = await app.inject({ method, url, headers: { cookie }, payload });
      expect(res.statusCode).toBe(403);
      expect(res.json().error).toBe("demo_read_only");
    }
    const [profile] = await rawDb.select().from(schema.organizationProfiles).where(eq(schema.organizationProfiles.organizationId, PITCH_DEMO.organizationId));
    expect(profile!.websiteUrl).toBe("https://nirmala-learning.example/");
  });

  it("has no password anyone can use, and never touches a real organization or account", async () => {
    const login = await app.inject({ method: "POST", url: "/auth/login", payload: { email: PITCH_DEMO.email, password: "demo-password-2026" } });
    expect(login.statusCode).toBe(401);
    await rawDb.update(schema.organizations).set({ readOnlyDemo: false }).where(eq(schema.organizations.id, PITCH_DEMO.organizationId));
    vi.stubEnv("PITCH_DEMO_ENABLED", "true");
    expect((await openDemo()).r.statusCode).toBe(404); // a demo ID that isn't read-only is never opened
    await expect(seedPitchDemo()).rejects.toThrow("Refusing");
  });
});
