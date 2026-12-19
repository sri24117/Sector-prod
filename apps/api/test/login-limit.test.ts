import { describe, it, expect, beforeAll, afterAll } from "vitest";
import Fastify, { type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import { pool } from "@sector/db";
import { registerAuthRoutes } from "../src/routes/auth.js";
import { registerAuthDecorators } from "../src/auth/middleware.js";
import { MAX_FAILED_LOGINS_PER_ACCOUNT, resetLoginLimitForTests } from "../src/auth/login-limit.js";

// Security review 2026-10, finding M4: password guessing must be limited per account,
// not only per IP address. Real Postgres, real argon2 (see auth.test.ts).

let app: FastifyInstance;
const login = (email: string, password: string) => app.inject({ method: "POST", url: "/auth/login", payload: { email, password } });
const signup = (email: string, organizationName: string) => app.inject({
  method: "POST", url: "/auth/signup",
  payload: { acceptTerms: true, organizationName, name: "Owner", email, password: "a-long-enough-password" },
});

beforeAll(async () => {
  app = Fastify();
  await app.register(cookie);
  registerAuthDecorators(app);
  await registerAuthRoutes(app);
  await app.ready();
  resetLoginLimitForTests();
  expect((await signup("guessed@limit-ngo.org", "Limit NGO")).statusCode).toBe(201);
  expect((await signup("neighbour@other-ngo.org", "Other NGO")).statusCode).toBe(201);
});

afterAll(async () => {
  await pool.query("TRUNCATE organizations, users, memberships, organization_profiles, sessions, security_event_log CASCADE");
  await app.close();
  await pool.end();
});

describe("per-account login limit", () => {
  it("blocks an account after too many wrong passwords, even with the right one", async () => {
    for (let i = 0; i < MAX_FAILED_LOGINS_PER_ACCOUNT; i++) expect((await login("guessed@limit-ngo.org", `wrong-${i}`)).statusCode).toBe(401);
    const res = await login("Guessed@Limit-NGO.org", "a-long-enough-password");
    expect(res.statusCode).toBe(429);
    expect(res.json()).toMatchObject({ error: "too_many_attempts" });
  }, 60_000);

  it("does not lock out a different account", async () => {
    expect((await login("neighbour@other-ngo.org", "a-long-enough-password")).statusCode).toBe(200);
  });

  it("treats an unknown email the same way, so the limit reveals nothing", async () => {
    for (let i = 0; i < MAX_FAILED_LOGINS_PER_ACCOUNT; i++) expect((await login("nobody@nowhere-ngo.org", `wrong-${i}`)).statusCode).toBe(401);
    expect((await login("nobody@nowhere-ngo.org", "anything")).statusCode).toBe(429);
  }, 60_000);

  it("a successful login clears earlier failures", async () => {
    resetLoginLimitForTests();
    for (let i = 0; i < MAX_FAILED_LOGINS_PER_ACCOUNT - 1; i++) await login("neighbour@other-ngo.org", `wrong-${i}`);
    expect((await login("neighbour@other-ngo.org", "a-long-enough-password")).statusCode).toBe(200);
    expect((await login("neighbour@other-ngo.org", "wrong-again")).statusCode).toBe(401);
  }, 60_000);
});
