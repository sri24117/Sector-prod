import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Writable } from "node:stream";
import Fastify, { type FastifyInstance } from "fastify";
import { eq, sql } from "drizzle-orm";
import { describeError, errorForLog, isUniqueViolation, pool, rawDb, schema } from "@sector/db";
import { buildApp } from "../src/app.js";
import { sendDuplicateSignupEmail } from "../src/lib/email.js";

let app: FastifyInstance, n = 0;
const password = "long-enough-password";
const cookieOf = (res: { cookies: { name: string; value: string }[] }) => { const c = res.cookies.find((x) => x.name === "sector_session")!; return `${c.name}=${c.value}`; };
const call = (cookie: string, method: "GET" | "POST" | "DELETE", url: string) => app.inject({ method, url, headers: { cookie } });
async function person() {
  const email = `device${++n}@example.org`;
  const signup = await app.inject({ method: "POST", url: "/auth/signup", remoteAddress: `192.0.2.${n}`, payload: { acceptTerms: true, organizationName: `Device ${n}`, name: "O", email, password } });
  const login = async () => cookieOf(await app.inject({ method: "POST", url: "/auth/login", remoteAddress: `192.0.2.${n}`, payload: { email, password } }));
  return { email, userId: signup.json().userId as string, laptop: cookieOf(signup), login };
}
const list = async (cookie: string) => (await call(cookie, "GET", "/auth/sessions")).json() as { id: string; current: boolean }[];

beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await pool.query("TRUNCATE organizations, users, sessions, security_event_log CASCADE"); await app.close(); await pool.end(); });

describe("signed-in devices", () => {
  it("lists only the caller's devices and signs out one or all others", async () => {
    const a = await person(), phone = await a.login(), office = await a.login();
    expect((await app.inject({ method: "GET", url: "/auth/sessions" })).statusCode).toBe(401);
    const rows = await list(phone);
    expect(rows).toHaveLength(3); expect(rows.filter((r) => r.current)).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toMatch(/token/i);
    const officeId = (await list(office)).find((r) => r.current)!.id;
    expect((await call(phone, "DELETE", `/auth/sessions/${officeId}`)).statusCode).toBe(204);
    expect((await call(office, "GET", "/auth/me")).statusCode).toBe(401);
    expect((await call(phone, "POST", "/auth/sessions/revoke-others")).json()).toEqual({ revoked: 1 });
    expect((await call(a.laptop, "GET", "/auth/me")).statusCode).toBe(401);
    expect((await call(phone, "GET", "/auth/me")).statusCode).toBe(200);
  });

  it("another person's device can't be seen or signed out", async () => {
    const a = await person(), b = await person(), target = (await list(a.laptop))[0]!.id;
    expect((await call(b.laptop, "DELETE", `/auth/sessions/${target}`)).statusCode).toBe(404);
    expect((await call(b.laptop, "POST", "/auth/sessions/revoke-others")).json()).toEqual({ revoked: 0 });
    expect((await call(a.laptop, "GET", "/auth/me")).statusCode).toBe(200);
  });

  it("refuses an expired session and deletes it", async () => {
    const a = await person();
    await rawDb.update(schema.sessions).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.sessions.userId, a.userId));
    expect((await call(a.laptop, "GET", "/auth/me")).statusCode).toBe(401);
    expect(await rawDb.select().from(schema.sessions).where(eq(schema.sessions.userId, a.userId))).toEqual([]);
  });
});

describe("signing up with an email that has an account", () => {
  it("creates nothing, stays neutral, and tells the account holder once an hour", async () => {
    const a = await person();
    const again = await app.inject({ method: "POST", url: "/auth/signup", remoteAddress: "192.0.2.200", payload: { acceptTerms: true, organizationName: "Copy", name: "X", email: a.email.toUpperCase(), password } });
    expect(again.statusCode).toBe(409); expect(again.json().error).toBe("signup_unavailable"); expect(again.cookies).toEqual([]);
    expect(await rawDb.select().from(schema.organizations).where(eq(schema.organizations.name, "Copy"))).toEqual([]);
    expect(await rawDb.select().from(schema.securityEventLog).where(eq(schema.securityEventLog.action, "signup_duplicate_email"))).toHaveLength(1);

    const sent: { to: string; text: string; html: string; idempotencyKey?: string }[] = [];
    const transport = { send: async (m: (typeof sent)[number]) => { sent.push(m); return { id: "1" }; } };
    const now = new Date("2026-12-20T10:05:00Z");
    for (const at of [now, new Date("2026-12-20T10:50:00Z")]) await sendDuplicateSignupEmail({ userId: "u1", to: a.email, name: "<b>O</b>" }, { transport: transport as never, appUrl: "https://app.test", now: at });
    expect(sent[0]).toMatchObject({ to: a.email, text: expect.stringContaining("https://app.test/login") });
    expect(sent[0]!.html).not.toContain("<b>O</b>");
    expect(new Set(sent.map((m) => m.idempotencyKey)).size).toBe(1);
  });
});

describe("database errors", () => {
  it("are recognised, and never put query values into logs or stored reasons", async () => {
    const a = await person();
    const err = await rawDb.insert(schema.users).values({ email: a.email, name: "Private Person", passwordHash: "secret-hash" }).catch((e: unknown) => e);
    expect(isUniqueViolation(err)).toBe(true); expect(isUniqueViolation(new Error("other"))).toBe(false);
    const other = await rawDb.execute(sql`select * from missing_table where x = ${"Private Person"}`).catch((e: unknown) => e);
    let logged = "";
    const { log } = Fastify({ logger: { serializers: { err: errorForLog }, stream: new Writable({ write(chunk, _enc, done) { logged += String(chunk); done(); } }) } });
    for (const e of [err, other]) { log.error({ err: e }, "failed"); log.error(e, "failed"); logged += describeError(e); }
    expect(logged).toContain("missing_table"); expect(logged).toContain("23505");
    expect(logged).not.toMatch(/Private Person|secret-hash|device\d+@/);
  });
});
