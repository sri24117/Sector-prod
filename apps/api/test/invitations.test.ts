import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { and, eq } from "drizzle-orm";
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

  it("rejects an existing account in another organization without consuming its token or breaking its session", async () => {
    const token = generateSessionToken();
    const [invitation] = await rawDb.insert(schema.invitations).values({ organizationId: orgAId,
      email: "owner-b@invite-test.org", role: "staff", tokenHash: hashSessionToken(token),
      expiresAt: new Date(Date.now() + 3600_000), createdBy: "test" }).returning();
    const before = await app.inject({ method: "GET", url: "/auth/me", headers: { cookie: orgBOwnerCookie } });
    expect(before.statusCode).toBe(200);
    const rejected = await app.inject({ method: "POST", url: "/invitations/accept", payload: { token } });
    expect(rejected.statusCode).toBe(409);
    expect(rejected.json().error).toBe("account_organization_conflict");
    expect(rejected.cookies).toHaveLength(0);
    const [saved] = await rawDb.select().from(schema.invitations).where(eq(schema.invitations.id, invitation!.id));
    expect(saved!.usedAt).toBeNull();
    const memberships = await rawDb.select().from(schema.memberships).where(eq(schema.memberships.userId, before.json().userId));
    expect(memberships).toHaveLength(1);
    const after = await app.inject({ method: "GET", url: "/auth/me", headers: { cookie: orgBOwnerCookie } });
    expect(after.statusCode).toBe(200);
    expect(after.json().organizationId).toBe(orgBId);
  });

  it("replaces an expired reservation, invalidates its old link and keeps other organizations isolated", async () => {
    const token = generateSessionToken(), email = "expired@invite-test.org";
    const [expired] = await rawDb.insert(schema.invitations).values({ organizationId: orgBId, email,
      role: "staff", tokenHash: hashSessionToken(token), expiresAt: new Date(Date.now() - 3600_000), createdBy: "test" }).returning();
    const [other] = await rawDb.insert(schema.invitations).values({ organizationId: orgAId, email,
      role: "viewer", tokenHash: hashSessionToken(generateSessionToken()), expiresAt: new Date(Date.now() - 3600_000), createdBy: "test" }).returning();
    const replacement = await app.inject({ method: "POST", url: "/invitations", headers: { cookie: orgBOwnerCookie }, payload: { email, role: "viewer" } });
    expect(replacement.statusCode).toBe(201);
    expect(replacement.json()).toMatchObject({ id: expired!.id, role: "viewer" });
    const list = await app.inject({ method: "GET", url: "/invitations", headers: { cookie: orgBOwnerCookie } });
    expect(list.json().invitations.some((row: { id: string }) => row.id === expired!.id)).toBe(true);
    const [saved] = await rawDb.select().from(schema.invitations).where(eq(schema.invitations.id, expired!.id));
    expect(saved!.tokenHash).not.toBe(hashSessionToken(token));
    expect(saved!.expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect((await app.inject({ method: "POST", url: "/invitations/accept", payload: { token } })).statusCode).toBe(400);
    const [untouched] = await rawDb.select().from(schema.invitations).where(eq(schema.invitations.id, other!.id));
    expect(untouched!.tokenHash).toBe(other!.tokenHash);
    expect(untouched!.expiresAt).toEqual(other!.expiresAt);
  });

  it("admits only the remaining seat when owner invitations arrive concurrently", async () => {
    const owner = await signup("Concurrent NGO", "race-owner@invite-test.org");
    await rawDb.update(schema.organizations).set({ plan: "starter" }).where(eq(schema.organizations.id, owner.orgId));
    const invite = (email: string) => app.inject({ method: "POST", url: "/invitations", headers: { cookie: owner.cookie }, payload: { email, role: "staff" } });
    expect((await invite("reserved@race-test.org")).statusCode).toBe(201);
    const results = await Promise.all([invite("a@race-test.org"), invite("b@race-test.org")]);
    expect(results.map((result) => result.statusCode).sort()).toEqual([201, 429]);
    const list = await app.inject({ method: "GET", url: "/invitations", headers: { cookie: owner.cookie } });
    expect(list.json().memberCount + list.json().invitations.length).toBe(3);
    const duplicate = await Promise.all([invite("a@race-test.org"), invite("b@race-test.org")]);
    expect(duplicate.some((result) => result.statusCode === 201)).toBe(false);
    expect((await rawDb.select().from(schema.invitations).where(and(eq(schema.invitations.organizationId, owner.orgId), eq(schema.invitations.email, "reserved@race-test.org"))))).toHaveLength(1);
  });

  it("keeps a new recipient in one organization when two invitation acceptances race", async () => {
    const owners = await Promise.all([signup("Join race A", "join-a@invite-test.org"), signup("Join race B", "join-b@invite-test.org")]);
    const email = "join-race@invite-test.org", tokens = [generateSessionToken(), generateSessionToken()];
    const invitations = await rawDb.insert(schema.invitations).values(owners.map((owner, i) => ({
      organizationId: owner.orgId, email, role: "staff" as const, tokenHash: hashSessionToken(tokens[i]!),
      expiresAt: new Date(Date.now() + 3600_000), createdBy: "test",
    }))).returning();
    const results = await Promise.all(tokens.map((token, i) => app.inject({ method: "POST", url: "/invitations/accept",
      remoteAddress: `127.0.0.${i + 20}`, payload: { token, name: "Concurrent recipient", password: "long-enough-password", acceptTerms: true } })));
    expect(results.map((result) => result.statusCode).sort()).toEqual([200, 409]);
    const accepted = results.find((result) => result.statusCode === 200)!;
    const cookie = accepted.cookies.find((item) => item.name === "sector_session")!;
    const session = await app.inject({ method: "GET", url: "/auth/me", headers: { cookie: `${cookie.name}=${cookie.value}` } });
    expect(session.statusCode).toBe(200);
    expect(await rawDb.select().from(schema.memberships).where(eq(schema.memberships.userId, session.json().userId))).toHaveLength(1);
    for (const invitation of invitations) {
      const [saved] = await rawDb.select().from(schema.invitations).where(eq(schema.invitations.id, invitation.id));
      expect(saved!.usedAt !== null).toBe(invitation.organizationId === session.json().organizationId);
    }
  });
});
