import { describe, it, expect, beforeAll, afterAll } from "vitest";
import Fastify, { type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import { pool, rawDb, schema } from "@sector/db";
import { registerAuthRoutes } from "../src/routes/auth.js";
import { registerAuthDecorators } from "../src/auth/middleware.js";
import { LEGAL_VERSION } from "../src/lib/legal.js";
import { eq } from "drizzle-orm";
import type { EmailMessage, EmailTransport } from "@sector/connectors";

// Runs against a REAL Postgres (DATABASE_URL), same as packages/db's
// tenant-isolation tests — signup/login hit argon2 and real transactions,
// mocking them would test very little. CLAUDE.md §8: happy path, a
// failure path, and unauthorized/cross-tenant access, all covered below.

let app: FastifyInstance;
const sent: EmailMessage[] = [];
const fakeEmail: EmailTransport = { async send(m) { sent.push(m); return { id: "e" }; }, async health() { return { ok: true }; } };

beforeAll(async () => {
  app = Fastify();
  await app.register(cookie);
  registerAuthDecorators(app);
  await registerAuthRoutes(app, { emailTransport: fakeEmail });
  await app.ready();
});

afterAll(async () => {
  await pool.query(
    "TRUNCATE organizations, users, memberships, organization_profiles, sessions, security_event_log CASCADE",
  );
  await app.close();
  await pool.end();
});

function cookieHeaderFrom(setCookieHeaders: string[] | undefined): string {
  const target = (setCookieHeaders ?? []).find((c) => c.startsWith("sector_session="));
  if (!target) throw new Error("No session cookie in response");
  return target.split(";")[0]!;
}

describe("POST /auth/signup", () => {
  it("happy path: creates org + owner user, sets a session cookie", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/auth/signup",
      payload: {
        acceptTerms: true,
        organizationName: "Test NGO",
        name: "Owner Person",
        email: "owner@test-ngo.org",
        password: "a-long-enough-password",
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.role).toBe("owner");
    expect(res.cookies.some((c) => c.name === "sector_session")).toBe(true);
  });

  it("rejects a duplicate email with 409, not a 500", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/auth/signup",
      payload: {
        acceptTerms: true,
        organizationName: "Second Org",
        name: "Someone Else",
        email: "owner@test-ngo.org", // same as above
        password: "another-long-password",
      },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe("signup_unavailable");
  });

  it("a duplicate signup does not confirm the account exists, and the account holder is told instead", async () => {
    sent.length = 0;
    const res = await app.inject({
      method: "POST",
      url: "/auth/signup",
      payload: { acceptTerms: true, organizationName: "Probe Org", name: "Prober", email: "OWNER@test-ngo.org", password: "another-long-password" },
    });
    expect(res.statusCode).toBe(409);
    expect(res.body).not.toMatch(/already exists|email_taken|taken/i);
    expect(res.cookies.some((c) => c.name === "sector_session")).toBe(false);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe("owner@test-ngo.org");
    expect(sent[0]!.idempotencyKey).toMatch(/^signup-attempt:/);
    const orgs = await rawDb.select().from(schema.organizations).where(eq(schema.organizations.name, "Probe Org"));
    expect(orgs).toHaveLength(0);
    const events = await rawDb.select().from(schema.securityEventLog).where(eq(schema.securityEventLog.action, "signup_duplicate_email"));
    expect(events.at(-1)?.detail).toBe("notice_sent");
  });

  it("rejects a too-short password with 400 before touching the database", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/auth/signup",
      payload: {
        acceptTerms: true,
        organizationName: "Org",
        name: "N",
        email: "short-pw@test.org",
        password: "short",
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("invalid_input");
  });
});

describe("POST /auth/signup: Terms and Privacy acceptance", () => {
  const payload = (email: string, extra: object) => ({ organizationName: "Terms NGO", name: "T", email, password: "a-long-enough-password", ...extra });
  const usersWith = (email: string) => rawDb.select().from(schema.users).where(eq(schema.users.email, email));

  it("records the acceptance time and version on the new user", async () => {
    const before = Date.now();
    const res = await app.inject({ method: "POST", url: "/auth/signup", payload: payload("accepts@terms-ngo.org", { acceptTerms: true }) });
    expect(res.statusCode).toBe(201);
    const [user] = await usersWith("accepts@terms-ngo.org");
    expect(user!.termsVersion).toBe(LEGAL_VERSION);
    expect(user!.termsAcceptedAt).toBeInstanceOf(Date);
    expect(user!.termsAcceptedAt!.getTime()).toBeGreaterThanOrEqual(before - 1000);
  });

  it.each([
    ["missing", {}],
    ["false", { acceptTerms: false }],
    ["a truthy string", { acceptTerms: "true" }],
  ])("refuses with 400 and creates nothing when acceptance is %s", async (_label, extra) => {
    const email = `refused-${_label.replace(/\s/g, "-")}@terms-ngo.org`;
    const res = await app.inject({ method: "POST", url: "/auth/signup", payload: payload(email, extra) });
    expect(res.statusCode).toBe(400);
    expect(res.cookies.some((c) => c.name === "sector_session")).toBe(false);
    expect(await usersWith(email)).toHaveLength(0);
  });

  it("names the reason when the box is not ticked", async () => {
    const res = await app.inject({ method: "POST", url: "/auth/signup", payload: payload("unticked@terms-ngo.org", { acceptTerms: false }) });
    expect(res.json().error).toBe("terms_not_accepted");
  });
});

describe("POST /auth/login", () => {
  it("wrong password returns 401 with a generic message (no email-existence leak)", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "owner@test-ngo.org", password: "definitely-wrong" },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().message).toBe("Incorrect email or password.");
  });

  it("unknown email returns the SAME 401 message as wrong password", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "no-such-user@test.org", password: "whatever-12345" },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().message).toBe("Incorrect email or password.");
  });

  it("correct credentials succeed and issue a usable session", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "owner@test-ngo.org", password: "a-long-enough-password" },
    });
    expect(res.statusCode).toBe(200);
    expect(res.cookies.some((c) => c.name === "sector_session")).toBe(true);
  });
});

describe("GET /auth/me and cross-tenant isolation", () => {
  it("returns 401 with no session cookie", async () => {
    const res = await app.inject({ method: "GET", url: "/auth/me" });
    expect(res.statusCode).toBe(401);
  });

  it("two different orgs' owners each see ONLY their own org via /auth/me", async () => {
    const signupA = await app.inject({
      method: "POST",
      url: "/auth/signup",
      payload: {
        acceptTerms: true,
        organizationName: "Org Alpha",
        name: "Alpha Owner",
        email: "alpha@example.org",
        password: "alpha-password-123",
      },
    });
    const signupB = await app.inject({
      method: "POST",
      url: "/auth/signup",
      payload: {
        acceptTerms: true,
        organizationName: "Org Beta",
        name: "Beta Owner",
        email: "beta@example.org",
        password: "beta-password-123",
      },
    });

    const cookieA = cookieHeaderFrom(signupA.cookies.map((c) => `${c.name}=${c.value}`));
    const cookieB = cookieHeaderFrom(signupB.cookies.map((c) => `${c.name}=${c.value}`));

    const meA = await app.inject({ method: "GET", url: "/auth/me", headers: { cookie: cookieA } });
    const meB = await app.inject({ method: "GET", url: "/auth/me", headers: { cookie: cookieB } });

    expect(meA.json().organizationName).toBe("Org Alpha");
    expect(meB.json().organizationName).toBe("Org Beta");
    // The actual guarantee: A's org id never appears in B's response or vice versa.
    expect(meA.json().organizationId).not.toBe(meB.json().organizationId);
  });
});

describe("POST /auth/logout", () => {
  it("invalidates the session so a subsequent /auth/me is 401", async () => {
    const login = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "owner@test-ngo.org", password: "a-long-enough-password" },
    });
    const sessionCookie = cookieHeaderFrom(login.cookies.map((c) => `${c.name}=${c.value}`));

    const logout = await app.inject({
      method: "POST",
      url: "/auth/logout",
      headers: { cookie: sessionCookie },
    });
    expect(logout.statusCode).toBe(204);

    const meAfter = await app.inject({ method: "GET", url: "/auth/me", headers: { cookie: sessionCookie } });
    expect(meAfter.statusCode).toBe(401);
  });
});

describe("session revocation", () => {
  async function signupCookie(email: string, org: string): Promise<string> {
    const res = await app.inject({ method: "POST", url: "/auth/signup", payload: { acceptTerms: true, organizationName: org, name: "Person", email, password: "a-long-enough-password" } });
    expect(res.statusCode).toBe(201);
    return cookieHeaderFrom(res.cookies.map((c) => `${c.name}=${c.value}`));
  }
  async function loginCookie(email: string): Promise<string> {
    const res = await app.inject({ method: "POST", url: "/auth/login", payload: { email, password: "a-long-enough-password" } });
    return cookieHeaderFrom(res.cookies.map((c) => `${c.name}=${c.value}`));
  }
  const me = (cookie: string) => app.inject({ method: "GET", url: "/auth/me", headers: { cookie } });

  it("lists only the caller's live sessions and marks the current one", async () => {
    const laptop = await signupCookie("sessions-a@test-ngo.org", "Sessions A");
    const phone = await loginCookie("sessions-a@test-ngo.org");
    await signupCookie("sessions-b@test-ngo.org", "Sessions B");
    const res = await app.inject({ method: "GET", url: "/auth/sessions", headers: { cookie: phone } });
    expect(res.statusCode).toBe(200);
    const rows = res.json() as { id: string; current: boolean }[];
    expect(rows).toHaveLength(2);
    expect(rows.filter((r) => r.current)).toHaveLength(1);
    expect(rows[0]!.current).toBe(true); // newest first: the phone login
    expect((await me(laptop)).statusCode).toBe(200);
  });

  it("requires a session", async () => {
    expect((await app.inject({ method: "GET", url: "/auth/sessions" })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: "/auth/sessions/revoke-others" })).statusCode).toBe(401);
  });

  it("revokes one session; the revoked token stops working", async () => {
    const laptop = await loginCookie("sessions-a@test-ngo.org");
    const phone = await loginCookie("sessions-a@test-ngo.org");
    const list = (await app.inject({ method: "GET", url: "/auth/sessions", headers: { cookie: laptop } })).json() as { id: string; current: boolean }[];
    const laptopId = list.find((r) => r.current)!.id;
    const del = await app.inject({ method: "DELETE", url: `/auth/sessions/${laptopId}`, headers: { cookie: phone } });
    expect(del.statusCode).toBe(204);
    expect((await me(laptop)).statusCode).toBe(401);
    expect((await me(phone)).statusCode).toBe(200);
  });

  it("cannot revoke another user's session: 404, and it keeps working", async () => {
    const victim = await loginCookie("sessions-b@test-ngo.org");
    const attacker = await loginCookie("sessions-a@test-ngo.org");
    const victimId = ((await app.inject({ method: "GET", url: "/auth/sessions", headers: { cookie: victim } })).json() as { id: string; current: boolean }[]).find((r) => r.current)!.id;
    const del = await app.inject({ method: "DELETE", url: `/auth/sessions/${victimId}`, headers: { cookie: attacker } });
    expect(del.statusCode).toBe(404);
    expect((await me(victim)).statusCode).toBe(200);
  });

  it("revoke-others signs out every other device of the caller only", async () => {
    const keep = await loginCookie("sessions-a@test-ngo.org");
    const other = await loginCookie("sessions-a@test-ngo.org");
    const otherUser = await loginCookie("sessions-b@test-ngo.org");
    const res = await app.inject({ method: "POST", url: "/auth/sessions/revoke-others", headers: { cookie: keep } });
    expect(res.statusCode).toBe(200);
    expect(res.json().revoked).toBeGreaterThanOrEqual(1);
    expect((await me(keep)).statusCode).toBe(200);
    expect((await me(other)).statusCode).toBe(401);
    expect((await me(otherUser)).statusCode).toBe(200);
  });

  it("deletes an expired session row when it is presented", async () => {
    const cookie = await loginCookie("sessions-b@test-ngo.org");
    const token = cookie.split("=")[1]!;
    const { hashSessionToken } = await import("../src/auth/session.js");
    await rawDb.update(schema.sessions).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.sessions.tokenHash, hashSessionToken(token)));
    expect((await me(cookie)).statusCode).toBe(401);
    const left = await rawDb.select().from(schema.sessions).where(eq(schema.sessions.tokenHash, hashSessionToken(token)));
    expect(left).toHaveLength(0);
  });
});
