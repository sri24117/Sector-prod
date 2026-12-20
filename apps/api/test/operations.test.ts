import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { pool, rawDb, schema, scopedDb } from "@sector/db";
import { buildApp } from "../src/app.js";
import { LEGAL_VERSION } from "../src/lib/legal.js";
import { exportOrganization, removeOrganization } from "../src/lib/org-data.js";
import { releaseFindings, type Probes } from "../src/lib/release-check.js";

let app: FastifyInstance, n = 0;
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await pool.query("TRUNCATE organizations, users, sessions, security_event_log, plan_requests CASCADE"); await app.close(); await pool.end(); });

async function org() {
  const name = `Data Trust ${++n}`;
  const res = await app.inject({ method: "POST", url: "/auth/signup", remoteAddress: `192.0.2.${n}`, payload: { acceptTerms: true, organizationName: name, name: "Asha Owner", email: `data${n}@example.org`, password: "long-enough-password" } });
  const id = res.json().organizationId as string, userId = res.json().userId as string, db = scopedDb(id), c = res.cookies.find((x) => x.name === "sector_session")!;
  await db.platformConnections.upsert({ provider: "wordpress", siteUrl: "https://x.org", credentialsEncrypted: "SEALED-KEY" });
  await db.consentRecords.create({ subjectName: "Meera Beneficiary", scope: "photo" });
  await db.brandFiles.create({ kind: "photo", name: "p.png", mime: "image/png", data: Buffer.from("PHOTO"), createdBy: userId }, 9);
  const made = (await db.studio.create({ kind: "social_post", title: "t", body: "Draft words", createdBy: userId }, { format: "poster", slides: [] }, 99, new Date(0)))!;
  await db.calendar.create({ contentAssetId: made.asset.id, date: "2027-01-05", channel: "email", objective: "o", assignee: "a" });
  return { id, userId, name, cookie: `${c.name}=${c.value}` };
}
const request = (organizationId: string, status: string) => rawDb.insert(schema.planRequests).values({ organizationId, organizationName: "x", contactName: "Asha Owner", email: "a@example.org", plan: "growth", billingCycle: "monthly", status }).returning().then((r) => r[0]!);
const rowsLeft = async (id: string) => {
  const data = await exportOrganization(id);
  return data ? Object.keys(data.tables) : null;
};

describe("an organization's data", () => {
  it("exports everything it stored, without passwords, login tokens or saved keys, and nobody else's", async () => {
    const a = await org(), b = await org();
    const text = JSON.stringify(await exportOrganization(a.id));
    for (const expected of ["Meera Beneficiary", "Draft words", "Asha Owner", Buffer.from("PHOTO").toString("base64")]) expect(text).toContain(expected);
    expect(text).not.toMatch(/SEALED-KEY|argon2|password_hash|token_hash/);
    expect(text).not.toContain(b.id); expect(text).not.toContain(b.name);
    expect(await exportOrganization("missing")).toBeNull();
  });

  it("removes one organization completely and signs its people out, leaving others alone", async () => {
    const a = await org(), b = await org(); await request(a.id, "requested");
    await expect(removeOrganization(a.id, b.name)).rejects.toThrow(/does not match/);
    expect(await rowsLeft(a.id)).toContain("content_assets");
    const result = await removeOrganization(a.id, a.name);
    expect(result).toMatchObject({ invoicesKept: 0, removed: { organizations: 1, users: 1, plan_requests: 1 } });
    expect(await rowsLeft(a.id)).toBeNull();
    const { rows } = await pool.query("SELECT count(*)::int AS n FROM content_assets WHERE organization_id = $1", [a.id]);
    expect(rows[0].n).toBe(0);
    expect((await app.inject({ method: "GET", url: "/auth/me", headers: { cookie: a.cookie } })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/auth/me", headers: { cookie: b.cookie } })).statusCode).toBe(200);
  });

  it("keeps only invoice records when it was ever invoiced", async () => {
    const a = await org(), invoiced = await request(a.id, "activated"); await request(a.id, "contacted");
    const result = await removeOrganization(a.id, a.name);
    expect(result.invoicesKept).toBe(1);
    expect(await rowsLeft(a.id)).toEqual(["plan_requests", "security_event_log"]);
    const [left] = await rawDb.select().from(schema.organizations).where(eq(schema.organizations.id, a.id));
    expect(left).toMatchObject({ name: "Closed organization", plan: "free" });
    expect((await rawDb.select().from(schema.planRequests).where(eq(schema.planRequests.organizationId, a.id))).map((r) => r.id)).toEqual([invoiced.id]);
    expect(await rawDb.select().from(schema.users).where(eq(schema.users.id, a.userId))).toEqual([]);
  });
});

describe("release check", () => {
  const good = { NODE_ENV: "production", APP_URL: "https://app.sector.org", NEXT_PUBLIC_API_URL: "https://api.sector.org", DATABASE_URL: "postgresql://sector:Zk81mQv0pLr7Tn2x@db/sector", CREDENTIAL_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"), RESEND_API_KEY: "re_x", EMAIL_FROM: "a@b.org", MEDIA_STORAGE_DIR: "/x" };
  const up: Probes = { pendingMigrations: [], redis: true, workerLogin: "ok" };
  const stops = (env: object, probes: Partial<Probes> = {}, version = "2027-01-10") => releaseFindings({ ...good, ...env } as NodeJS.ProcessEnv, { ...up, ...probes }, version).filter((f) => f.level === "stop").map((f) => f.message).join("\n");

  it("passes a complete setup and stops on each dangerous gap", () => {
    expect(stops({})).toBe("");
    expect(stops({}, {}, "2026-10-24-draft")).toMatch(/drafts/);
    expect(stops({ APP_URL: "http://localhost:3000" })).toMatch(/APP_URL/);
    expect(stops({ DATABASE_URL: "postgresql://sector:CHANGE_ME@db/sector" })).toMatch(/password/);
    expect(stops({ ALLOW_PRIVATE_TARGETS: "1" })).toMatch(/private network/);
    expect(stops({ RESEND_API_KEY: "" })).toMatch(/RESEND/);
    expect(stops({ LLM_PROVIDER: "anthropic" })).toMatch(/half set up/);
    expect(stops({}, { pendingMigrations: ["0020_x"] })).toMatch(/0020_x/);
    expect(stops({}, { pendingMigrations: null, redis: false, workerLogin: "owner" }).split("\n")).toHaveLength(3);
  });
  it("never prints a secret", () => {
    const all = JSON.stringify(releaseFindings({ ...good, ALLOW_PRIVATE_TARGETS: "1", ANTHROPIC_API_KEY: "sk-secret" } as never, { ...up, workerLogin: "failed" }));
    for (const secret of ["Zk81mQv0pLr7Tn2x", "re_x", "sk-secret", good.CREDENTIAL_ENCRYPTION_KEY]) expect(all).not.toContain(secret);
  });
  it("a final legal version can't still have blanks", () => {
    const gaps = ["terms-of-service.md", "privacy-policy.md"].map((f) => readFileSync(new URL(`../../../docs/legal/${f}`, import.meta.url), "utf8")).join("").includes("[[HUMAN DECISION REQUIRED");
    expect(gaps && !LEGAL_VERSION.endsWith("-draft")).toBe(false);
  });
});
