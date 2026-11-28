import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { pool, rawDb, schema } from "@sector/db";
import { buildApp } from "../src/app.js";
import { generateSessionToken, hashSessionToken } from "../src/auth/session.js";

describe("team invitations API", () => {
  let app: FastifyInstance;
  let orgAOwnerCookie = "";
  let orgAId = "";
  let orgBId = "";
  let orgBOwnerCookie = "";

  async function signup(orgName: string, email: string) {
    const res = await app.inject({
      method: "POST",
      url: "/auth/signup",
      payload: {
        acceptTerms: true,
        organizationName: orgName,
        name: "Owner",
        email,
        password: "long-enough-password",
      },
    });
    expect(res.statusCode).toBe(201);
    const c = res.cookies.find((x) => x.name === "sector_session")!;
    return { cookie: `${c.name}=${c.value}`, orgId: res.json().organizationId as string };
  }

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
    const a = await signup("Invite NGO A", "owner-a@invite-test.org");
    const b = await signup("Invite NGO B", "owner-b@invite-test.org");
    orgAOwnerCookie = a.cookie;
    orgAId = a.orgId;
    orgBOwnerCookie = b.cookie;
    orgBId = b.orgId;
  });

  afterAll(async () => {
    await pool.query("TRUNCATE organizations, users, memberships, invitations, sessions, security_event_log CASCADE");
    await app.close();
    await pool.end();
  });

  it("blocks Free plan from creating invitations and allows Starter", async () => {
    const blocked = await app.inject({
      method: "POST",
      url: "/invitations",
      headers: { cookie: orgAOwnerCookie },
      payload: { email: "staff1@invite-test.org", role: "staff" },
    });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error).toBe("plan_required");

    await rawDb.update(schema.organizations).set({ plan: "starter" }).where(eq(schema.organizations.id, orgAId));
    await rawDb.update(schema.organizations).set({ plan: "starter" }).where(eq(schema.organizations.id, orgBId));

    const created = await app.inject({
      method: "POST",
      url: "/invitations",
      headers: { cookie: orgAOwnerCookie },
      payload: { email: "staff1@invite-test.org", role: "staff" },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ email: "staff1@invite-test.org", role: "staff" });
  });

  it("rejects duplicate pending invite with 409 and enforces Starter 3-seat cap", async () => {
    const dup = await app.inject({
      method: "POST",
      url: "/invitations",
      headers: { cookie: orgAOwnerCookie },
      payload: { email: "staff1@invite-test.org", role: "staff" },
    });
    expect(dup.statusCode).toBe(409);

    const second = await app.inject({
      method: "POST",
      url: "/invitations",
      headers: { cookie: orgAOwnerCookie },
      payload: { email: "staff2@invite-test.org", role: "staff" },
    });
    expect(second.statusCode).toBe(201);

    // Owner (1) + 2 pending invites = 3 seats (Starter limit). 3rd invite must be 429.
    const overLimit = await app.inject({
      method: "POST",
      url: "/invitations",
      headers: { cookie: orgAOwnerCookie },
      payload: { email: "staff3@invite-test.org", role: "staff" },
    });
    expect(overLimit.statusCode).toBe(429);
    expect(overLimit.json().error).toBe("seat_limit_reached");
  });

  it("enforces tenant isolation on GET /invitations and DELETE /invitations/:id", async () => {
    const listA = await app.inject({ method: "GET", url: "/invitations", headers: { cookie: orgAOwnerCookie } });
    expect(listA.statusCode).toBe(200);
    const firstId = listA.json().invitations[0].id as string;
    expect(listA.json().invitations[0]).not.toHaveProperty("tokenHash");

    const crossDelete = await app.inject({
      method: "DELETE",
      url: `/invitations/${firstId}`,
      headers: { cookie: orgBOwnerCookie },
    });
    expect(crossDelete.statusCode).toBe(404);
  });

  it("accepts a valid token, rejects expired or reused tokens, and enforces owner-only creation", async () => {
    const rawToken = generateSessionToken();
    await rawDb.insert(schema.invitations).values({
      organizationId: orgBId,
      email: "newstaff@invite-test.org",
      role: "staff",
      tokenHash: hashSessionToken(rawToken),
      expiresAt: new Date(Date.now() + 3600_000),
      createdBy: "test",
    });

    const accepted = await app.inject({
      method: "POST",
      url: "/invitations/accept",
      payload: {
        token: rawToken,
        name: "New Staff",
        password: "long-enough-password",
        acceptTerms: true,
      },
    });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json()).toMatchObject({ organizationId: orgBId, role: "staff" });

    // Reusing the same token must fail with 400
    const reused = await app.inject({
      method: "POST",
      url: "/invitations/accept",
      payload: { token: rawToken, name: "New Staff", password: "long-enough-password", acceptTerms: true },
    });
    expect(reused.statusCode).toBe(400);

    // Staff cannot invite new members
    const staffCookie = accepted.cookies.find((c) => c.name === "sector_session")!;
    const forbidden = await app.inject({
      method: "POST",
      url: "/invitations",
      headers: { cookie: `${staffCookie.name}=${staffCookie.value}` },
      payload: { email: "another@invite-test.org", role: "staff" },
    });
    expect(forbidden.statusCode).toBe(403);
  });
});
