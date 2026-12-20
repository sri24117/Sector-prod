import { request } from "undici";

// The NGO's own email tool (pricing handoff, 20 Dec 2026): SEctOr drafts the campaign, then creates
// it as an unsent DRAFT in the NGO's Mailchimp or Brevo account. SEctOr never sends email itself;
// the NGO's team reviews and sends it from their own tool. API hosts are fixed: a stored key can
// only ever go to the provider it belongs to. Zoho Campaigns needs OAuth and is not built yet
// (docs/integrations/integrations.md).

export const EMAIL_TOOL_PROVIDERS = ["mailchimp", "brevo"] as const;
export type EmailToolProvider = (typeof EMAIL_TOOL_PROVIDERS)[number];
export const EMAIL_TOOL_NAMES: Readonly<Record<EmailToolProvider, string>> = { mailchimp: "Mailchimp", brevo: "Brevo" };

export interface EmailToolCredentials { apiKey: string }
export interface EmailAudience { id: string; name: string }
export interface EmailCampaignDraft { audienceId: string; subject: string; previewText: string; title: string; html: string; text: string; fromName: string }

export interface EmailToolGateway {
  /** Lists the mailing lists (Mailchimp audiences, Brevo lists). Doubles as the key check. */
  audiences(credentials: EmailToolCredentials): Promise<EmailAudience[]>;
  /** Creates an unsent draft campaign and returns the provider's campaign id. */
  createDraft(credentials: EmailToolCredentials, draft: EmailCampaignDraft): Promise<string>;
}

export class EmailToolError extends Error {
  constructor(message: string, readonly status: number) { super(message); this.name = "EmailToolError"; }
}

type Call = (method: "GET" | "POST" | "PUT", path: string, body?: unknown) => Promise<unknown>;

function caller(base: string, headers: Record<string, string>): Call {
  return async (method, path, body) => {
    const response = await request(`${base}${path}`, {
      method, maxRedirections: 0, signal: AbortSignal.timeout(15_000),
      headers: { ...headers, accept: "application/json", ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.body.text();
    if (response.statusCode < 200 || response.statusCode >= 300) throw new EmailToolError(`Email tool returned HTTP ${response.statusCode}.`, response.statusCode);
    try { return text ? JSON.parse(text) : {}; } catch { throw new EmailToolError("Email tool returned an unreadable response.", 502); }
  };
}

/** Mailchimp keys end in their data centre ("…-us21"); only that shape is accepted. */
export function mailchimpDataCenter(apiKey: string): string | null {
  return /^[0-9a-f]{32}-([a-z]{2,4}\d{1,3})$/.exec(apiKey.trim())?.[1] ?? null;
}

export function mailchimpGateway(baseOverride?: (dc: string) => string): EmailToolGateway {
  function call(credentials: EmailToolCredentials): Call {
    const dc = mailchimpDataCenter(credentials.apiKey);
    if (!dc) throw new EmailToolError("That is not a Mailchimp API key.", 400);
    const base = baseOverride ? baseOverride(dc) : `https://${dc}.api.mailchimp.com/3.0`;
    return caller(base, { authorization: `Basic ${Buffer.from(`sector:${credentials.apiKey.trim()}`).toString("base64")}` });
  }
  const lists = async (credentials: EmailToolCredentials) => {
    const out = await call(credentials)("GET", "/lists?count=100&fields=lists.id,lists.name,lists.campaign_defaults") as { lists?: { id?: unknown; name?: unknown; campaign_defaults?: { from_name?: unknown; from_email?: unknown } }[] };
    return (out.lists ?? []).filter((l) => typeof l.id === "string" && typeof l.name === "string");
  };
  return {
    async audiences(credentials) { return (await lists(credentials)).map((l) => ({ id: l.id as string, name: l.name as string })); },
    async createDraft(credentials, draft) {
      const list = (await lists(credentials)).find((l) => l.id === draft.audienceId);
      if (!list) throw new EmailToolError("The chosen Mailchimp audience no longer exists.", 409);
      const replyTo = typeof list.campaign_defaults?.from_email === "string" ? list.campaign_defaults.from_email : undefined;
      const fromName = typeof list.campaign_defaults?.from_name === "string" && list.campaign_defaults.from_name ? list.campaign_defaults.from_name : draft.fromName;
      const api = call(credentials);
      const created = await api("POST", "/campaigns", {
        type: "regular", recipients: { list_id: draft.audienceId },
        settings: { subject_line: draft.subject, preview_text: draft.previewText, title: draft.title, from_name: fromName, ...(replyTo ? { reply_to: replyTo } : {}) },
      }) as { id?: unknown };
      if (typeof created.id !== "string") throw new EmailToolError("Mailchimp did not return a campaign id.", 502);
      await api("PUT", `/campaigns/${encodeURIComponent(created.id)}/content`, { html: draft.html, plain_text: draft.text });
      return created.id;
    },
  };
}

export function brevoGateway(base = "https://api.brevo.com/v3"): EmailToolGateway {
  const call = (credentials: EmailToolCredentials) => caller(base, { "api-key": credentials.apiKey.trim() });
  return {
    async audiences(credentials) {
      const out = await call(credentials)("GET", "/contacts/lists?limit=50&offset=0") as { lists?: { id?: unknown; name?: unknown }[] };
      return (out.lists ?? []).filter((l) => typeof l.id === "number" && typeof l.name === "string").map((l) => ({ id: String(l.id), name: l.name as string }));
    },
    async createDraft(credentials, draft) {
      const api = call(credentials);
      const senders = await api("GET", "/senders") as { senders?: { id?: unknown; active?: unknown }[] };
      const sender = (senders.senders ?? []).find((s) => typeof s.id === "number" && s.active !== false);
      if (!sender) throw new EmailToolError("Add and verify a sender in Brevo first.", 409);
      const listId = Number(draft.audienceId);
      if (!Number.isInteger(listId)) throw new EmailToolError("The chosen Brevo list is not valid.", 409);
      // No scheduledAt: Brevo keeps the campaign as a draft until the NGO sends or schedules it.
      const created = await api("POST", "/emailCampaigns", {
        name: draft.title, subject: draft.subject, previewText: draft.previewText, sender: { id: sender.id },
        htmlContent: draft.html, recipients: { listIds: [listId] },
      }) as { id?: unknown };
      if (typeof created.id !== "number" && typeof created.id !== "string") throw new EmailToolError("Brevo did not return a campaign id.", 502);
      return String(created.id);
    },
  };
}

export function emailToolGateway(provider: EmailToolProvider): EmailToolGateway {
  return provider === "mailchimp" ? mailchimpGateway() : brevoGateway();
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Plain draft text to simple, safe email HTML: one paragraph per blank-line block. */
export function emailHtml(text: string): string {
  return text.trim().split(/\n\s*\n/).map((block) => `<p>${escapeHtml(block.trim()).replace(/\n/g, "<br>")}</p>`).join("\n");
}
