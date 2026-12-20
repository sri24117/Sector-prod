import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { pool, rawDb, schema } from "@sector/db";
import { brevoGateway, mailchimpGateway, type EmailToolGateway, type EmailToolProvider } from "@sector/connectors";
import { buildApp } from "../src/app.js";

// One approved version makes one draft in the NGO's email tool, whatever fails on the way. The fake
// providers keep real state over HTTP, so a duplicate shows up as a second campaign.
interface Campaign { id: string; title: string; html: string; createdAt: string }
let campaigns: Campaign[] = [];
let fail: { create?: "lost" | 400 | 500; content?: boolean; search?: boolean } = {};
let provider: Server, base = "", app: FastifyInstance, n = 0;

beforeAll(async () => {
  provider = createServer((req, res) => {
    let raw = ""; req.on("data", (d) => { raw += d; });
    req.on("end", () => {
      const body = raw ? JSON.parse(raw) : {}, url = new URL(req.url!, "http://x"), path = url.pathname;
      const send = (status: number, value: unknown) => { res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value)); };
      const create = (title: string, html: string) => {
        if (typeof fail.create === "number") return send(fail.create, {});
        const made = { id: String(campaigns.length + 1), title, html, createdAt: new Date().toISOString() };
        campaigns.push(made);
        if (fail.create === "lost") return req.socket.destroy(); // saved, but the answer never arrives
        send(201, { id: path.includes("emailCampaigns") ? Number(made.id) : made.id });
      };
      if (path === "/lists") return send(200, { lists: [{ id: "l1", name: "Supporters", campaign_defaults: { from_email: "a@b.org", from_name: "NGO" } }] });
      if (path === "/contacts/lists") return send(200, { lists: [{ id: 7, name: "Supporters" }] });
      if (path === "/senders") return send(200, { senders: [{ id: 1, active: true }] });
      if (req.method === "GET" && (path === "/campaigns" || path === "/emailCampaigns")) {
        if (fail.search) return send(500, {});
        return send(200, { campaigns: [...campaigns].reverse().map((c) => path === "/campaigns" ? { id: c.id, settings: { title: c.title } } : { id: Number(c.id), name: c.title, createdAt: c.createdAt }) });
      }
      if (req.method === "POST" && path === "/campaigns") return create(body.settings.title, "");
      if (req.method === "POST" && path === "/emailCampaigns") return create(body.name, body.htmlContent);
      const found = campaigns.find((c) => path === `/campaigns/${c.id}/content`);
      if (found && req.method === "GET") return send(200, { html: found.html });
      if (found && req.method === "PUT") { if (fail.content) return send(500, {}); found.html = body.html; return send(200, {}); }
      send(404, {});
    });
  });
  await new Promise<void>((done) => provider.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
  const gateways: Record<EmailToolProvider, EmailToolGateway> = { mailchimp: mailchimpGateway(() => base), brevo: brevoGateway(base) };
  app = await buildApp({ emailTools: (id) => gateways[id] });
  await app.ready();
});
beforeEach(() => { campaigns = []; fail = {}; });
afterEach(async () => { await pool.query("DROP TRIGGER IF EXISTS lose_write ON email_campaign_handoffs"); });
afterAll(async () => {
  await pool.query("DROP FUNCTION IF EXISTS lose_write()");
  await pool.query("TRUNCATE organizations, users, sessions, security_event_log CASCADE");
  await app.close(); await pool.end(); provider.close();
});

async function approved(tool: EmailToolProvider) {
  const remoteAddress = `192.0.2.${++n}`; // connecting a tool is rate limited per address
  const signup = await app.inject({ method: "POST", url: "/auth/signup", remoteAddress, payload: { acceptTerms: true, organizationName: `Once ${n}`, name: "O", email: `once${n}@example.org`, password: "long-enough-password" } });
  const cookie = signup.cookies.find((c) => c.name === "sector_session")!, org = signup.json().organizationId as string;
  await rawDb.update(schema.organizations).set({ plan: "growth" }).where(eq(schema.organizations.id, org));
  const call = (method: "GET" | "POST", url: string, payload?: unknown) => app.inject({ method, url, remoteAddress, headers: { cookie: `${cookie.name}=${cookie.value}` }, payload: payload as never });
  expect((await call("POST", "/connections/email-tool", { provider: tool, apiKey: tool === "mailchimp" ? `${"a".repeat(32)}-us1` : "brevo-key-1" })).statusCode).toBe(201);
  const id = (await call("POST", "/content", { kind: "email_campaign", title: "Winter drive", body: "We need 500 blankets.", facts: ["Register"], beneficiaryRefs: [], noBeneficiaryIdentified: true })).json().id as string;
  await call("POST", `/content/${id}/approve`, { revision: 1 });
  return {
    send: () => call("POST", `/content/${id}/email-draft`, { revision: 1, confirm: true }),
    drafts: async () => (await call("GET", `/content/${id}/email-drafts`)).json() as unknown[],
    later: () => pool.query("UPDATE email_campaign_handoffs SET attempted_at = now() - interval '3 minutes' WHERE content_asset_id = $1", [id]),
  };
}

describe("one draft per approved version", () => {
  for (const tool of ["mailchimp", "brevo"] as const) {
    it(`${tool}: finds the draft whose confirmation was lost, instead of making another`, async () => {
      const c = await approved(tool); fail = { create: "lost" };
      const first = await c.send();
      expect(first.statusCode).toBe(502);
      expect(first.json()).toMatchObject({ error: "email_draft_unconfirmed", message: expect.stringMatching(/two minutes/) });
      expect(await c.drafts()).toEqual([]);
      fail = {};
      expect((await c.send()).statusCode).toBe(409); // too soon to know
      await c.later();
      const again = await c.send();
      expect(again.statusCode).toBe(200);
      expect(again.json()).toMatchObject({ duplicate: true, recovered: true, campaignId: "1" });
      expect(campaigns).toHaveLength(1);
      expect(campaigns[0]!.html).toContain("500 blankets");
      expect((await c.send()).json()).toMatchObject({ duplicate: true, recovered: false });
    });
  }

  it("recovers when the provider succeeds but saving its id here fails", async () => {
    const c = await approved("brevo");
    await pool.query("CREATE OR REPLACE FUNCTION lose_write() RETURNS trigger AS $$ BEGIN IF NEW.external_id IS NOT NULL THEN RAISE EXCEPTION 'lost write'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql");
    await pool.query("CREATE TRIGGER lose_write BEFORE INSERT OR UPDATE ON email_campaign_handoffs FOR EACH ROW EXECUTE FUNCTION lose_write()");
    expect((await c.send()).statusCode).toBe(502);
    await pool.query("DROP TRIGGER lose_write ON email_campaign_handoffs");
    await c.later();
    expect((await c.send()).statusCode).toBe(200);
    expect(campaigns).toHaveLength(1);
  });

  it("mailchimp: adds the text to a draft left empty, but never replaces text already there", async () => {
    const empty = await approved("mailchimp"); fail = { content: true };
    expect((await empty.send()).json()).toMatchObject({ error: "email_draft_unconfirmed" });
    fail = {}; await empty.later();
    expect((await empty.send()).statusCode).toBe(200);
    expect(campaigns).toHaveLength(1); expect(campaigns[0]!.html).toContain("500 blankets");

    const edited = await approved("mailchimp"); fail = { create: "lost" };
    await edited.send(); fail = {}; campaigns[1]!.html = "<p>Rewritten by the team</p>"; await edited.later();
    expect((await edited.send()).statusCode).toBe(200);
    expect(campaigns[1]!.html).toBe("<p>Rewritten by the team</p>");
  });

  it("tries again at once after a clear refusal, and makes the draft later if none was found", async () => {
    const c = await approved("brevo"); fail = { create: 400 };
    expect((await c.send()).statusCode).toBe(409);
    fail = {};
    expect((await c.send()).statusCode).toBe(201);
    const d = await approved("brevo"); fail = { create: 500 };
    expect((await d.send()).statusCode).toBe(502);
    fail = {}; await d.later();
    expect((await d.send()).statusCode).toBe(201);
    expect(campaigns).toHaveLength(2);
  });

  it("creates nothing while it cannot check for an earlier draft", async () => {
    const c = await approved("brevo"); fail = { create: "lost" };
    await c.send(); await c.later(); fail = { search: true };
    expect((await c.send()).statusCode).toBe(502);
    expect(campaigns).toHaveLength(1);
  });

  it("makes one draft when two people press the button together", async () => {
    const c = await approved("brevo");
    const codes = (await Promise.all([c.send(), c.send()])).map((r) => r.statusCode);
    expect(codes).toContain(201); expect(codes.some((code) => code === 200 || code === 409)).toBe(true);
    expect(campaigns).toHaveLength(1);
  });

  it("CROSS-TENANT: another organization can't use or see the draft, even with the same title", async () => {
    const a = await approved("brevo"), b = await approved("brevo"); fail = { create: "lost" };
    await a.send(); await b.send(); fail = {}; await a.later(); await b.later();
    expect((await b.send()).json().campaignId).toBe("2");
    expect((await a.send()).json().campaignId).toBe("1");
    expect(await a.drafts()).toHaveLength(1);
  });
});
