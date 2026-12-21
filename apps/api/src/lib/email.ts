import { createHash } from "node:crypto";
import { resendEmail, type EmailTransport } from "@sector/connectors";
import { PLAN_NAMES, planPrice, type Plan, type BillingCycle, type PlanConfigs } from "@sector/shared/plans";

// SEctOr's own transactional email. The provider adapter lives in
// packages/connectors/email (Resend); this file only reads config and writes the
// message the MVP needs — the password-reset link.
//
// Env: RESEND_API_KEY + EMAIL_FROM required, EMAIL_REPLY_TO optional. Unset =>
// emailTransportFromEnv() returns null and callers fall back to the ops script
// (`pnpm --filter @sector/api reset-link -- <email> --print`).

export function emailTransportFromEnv(env: NodeJS.ProcessEnv = process.env): EmailTransport | null {
  const apiKey = env.RESEND_API_KEY?.trim();
  const fromAddress = env.EMAIL_FROM?.trim();
  if (!apiKey || !fromAddress) return null;
  return resendEmail({ apiKey, fromAddress, replyTo: env.EMAIL_REPLY_TO?.trim() || undefined });
}

export function passwordResetLink(token: string, appUrl = process.env.APP_URL ?? "http://localhost:3000"): string {
  return `${appUrl.replace(/\/+$/, "")}/reset-password?token=${encodeURIComponent(token)}`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/**
 * Sends the one-hour, single-use reset link. Returns false when no provider is
 * configured (the caller then says nothing to the user and ops can still issue a
 * link); throws EmailError when the provider refused, so the caller can log it.
 * The raw token is never logged or put in the idempotency key — only its hash,
 * matching how it is stored in password_reset_tokens.
 */
export async function sendPasswordResetEmail(input: { to: string; name: string; token: string; appUrl?: string }): Promise<boolean> {
  const transport = emailTransportFromEnv();
  if (!transport) return false;

  const link = passwordResetLink(input.token, input.appUrl);
  const name = escapeHtml(input.name);

  await transport.send({
    to: input.to,
    subject: "Reset your SEctOr password",
    text: [
      `Hi ${input.name},`,
      "",
      "Choose a new SEctOr password:",
      link,
      "",
      "The link works once and expires in one hour. If you did not ask for it, ignore this email — your password has not changed.",
      "",
      "SEctOr",
    ].join("\n"),
    // No images, no remote fonts, no tracking pixel: the page that opens from this
    // link must not load third-party content (docs/design/brief/03-screen-specs.md P06).
    html: [
      '<div style="font-family:system-ui,-apple-system,sans-serif;max-width:32rem;line-height:1.5;color:#1a1a1a">',
      `<p>Hi ${name},</p>`,
      "<p>Choose a new SEctOr password:</p>",
      `<p><a href="${link}" style="display:inline-block;background:#1a1a1a;color:#fff;padding:.75rem 1.25rem;border-radius:.375rem;text-decoration:none">Choose a new password</a></p>`,
      `<p style="font-size:.875rem;color:#555">If the button does not work, open this address:<br><a href="${link}">${link}</a></p>`,
      "<p style=\"font-size:.875rem;color:#555\">The link works once and expires in one hour. If you did not ask for it, ignore this email — your password has not changed.</p>",
      "<p>SEctOr</p>",
      "</div>",
    ].join(""),
    idempotencyKey: `password-reset:${createHash("sha256").update(input.token).digest("hex")}`,
  });

  return true;
}

export interface PlanRequestEmailInput {
  requestId: string;
  organizationName: string;
  contactName: string;
  email: string;
  plan: Exclude<Plan, "free">;
  billingCycle: BillingCycle;
  notes?: string;
  /** Live prices from plan_configs; defaults when omitted. */
  configs?: PlanConfigs;
}

/**
 * Confirms a persisted invoice request to the NGO and, when configured,
 * notifies the SEctOr ops inbox. Persistence is the source of truth: email is a
 * best-effort notification and callers must not discard the request if it fails.
 */
export async function sendPlanRequestEmails(
  input: PlanRequestEmailInput,
  deps: { transport?: EmailTransport | null; notifyTo?: string } = {},
): Promise<{ acknowledgementSent: boolean; opsNotificationSent: boolean }> {
  const transport = deps.transport === undefined ? emailTransportFromEnv() : deps.transport;
  if (!transport) return { acknowledgementSent: false, opsNotificationSent: false };

  const notifyTo = deps.notifyTo === undefined ? process.env.PLAN_REQUEST_NOTIFY_TO?.trim() : deps.notifyTo.trim();
  const planName = PLAN_NAMES[input.plan];
  const amount = planPrice(input.plan, input.billingCycle, input.configs);
  const price = amount.toLocaleString("en-IN");
  const cadence = input.billingCycle === "annual" ? "per year" : "per month";
  const requestKey = `plan-request:${input.requestId}`;

  const acknowledgement = transport.send({
    to: input.email,
    subject: `SEctOr ${planName} request received`,
    text: [
      `Hi ${input.contactName},`,
      "",
      `We received ${input.organizationName}'s request for the ${planName} plan at Rs ${price} + GST ${cadence}.`,
      "Nothing has been charged. The SEctOr team will contact you to confirm the organization details and arrange the manual invoice.",
      "",
      `Reference: ${input.requestId}`,
      "",
      "SEctOr",
    ].join("\n"),
    html: [
      '<div style="font-family:system-ui,-apple-system,sans-serif;max-width:34rem;line-height:1.5;color:#1a1a1a">',
      `<p>Hi ${escapeHtml(input.contactName)},</p>`,
      `<p>We received ${escapeHtml(input.organizationName)}&apos;s request for the <strong>${escapeHtml(planName)}</strong> plan at <strong>Rs ${price} + GST ${cadence}</strong>.</p>`,
      "<p>Nothing has been charged. The SEctOr team will contact you to confirm the organization details and arrange the manual invoice.</p>",
      `<p style="font-size:.875rem;color:#555">Reference: ${escapeHtml(input.requestId)}</p>`,
      "<p>SEctOr</p>",
      "</div>",
    ].join(""),
    idempotencyKey: `${requestKey}:ack`,
  });

  const opsNotification = notifyTo
    ? transport.send({
        to: notifyTo,
        subject: `New ${planName} request — ${input.organizationName}`,
        text: [
          `Request: ${input.requestId}`,
          `Organization: ${input.organizationName}`,
          `Contact: ${input.contactName} <${input.email}>`,
          `Plan: ${planName}`,
          `Billing: ${input.billingCycle} (Rs ${price} + GST ${cadence})`,
          `Notes: ${input.notes || "—"}`,
          "",
          "Use the plan-request ops script to move this request through contacted, invoiced, paid and activated.",
        ].join("\n"),
        idempotencyKey: `${requestKey}:ops`,
      })
    : null;

  const results = await Promise.allSettled([acknowledgement, ...(opsNotification ? [opsNotification] : [])]);
  const failed = results.find((result) => result.status === "rejected");
  if (failed?.status === "rejected") throw failed.reason;

  return { acknowledgementSent: true, opsNotificationSent: Boolean(opsNotification) };
}

export function invitationLink(token: string, appUrl = process.env.APP_URL ?? "http://localhost:3000"): string {
  return `${appUrl.replace(/\/+$/, "")}/invitations/accept?token=${encodeURIComponent(token)}`;
}

/**
 * Sends a 72-hour, single-use team invitation link. Returns false when no email
 * provider is configured (caller persists the invite and surfaces emailSent=false).
 */
export async function sendInvitationEmail(input: {
  to: string;
  organizationName: string;
  role: string;
  token: string;
  appUrl?: string;
}): Promise<boolean> {
  const transport = emailTransportFromEnv();
  if (!transport) return false;

  const link = invitationLink(input.token, input.appUrl);
  const orgName = escapeHtml(input.organizationName);
  const roleLabel = escapeHtml(input.role);

  await transport.send({
    to: input.to,
    subject: `You've been invited to ${input.organizationName} on SEctOr`,
    text: [
      `You have been invited to join ${input.organizationName} on SEctOr as ${input.role}.`,
      "",
      "Accept your invitation:",
      link,
      "",
      "This invitation link works once and expires in 72 hours.",
      "",
      "SEctOr",
    ].join("\n"),
    html: [
      '<div style="font-family:system-ui,-apple-system,sans-serif;max-width:32rem;line-height:1.5;color:#1a1a1a">',
      `<p>You have been invited to join <strong>${orgName}</strong> on SEctOr as <strong>${roleLabel}</strong>.</p>`,
      `<p><a href="${link}" style="display:inline-block;background:#087A50;color:#fff;padding:.75rem 1.25rem;border-radius:.375rem;text-decoration:none">Accept invitation</a></p>`,
      `<p style="font-size:.875rem;color:#555">If the button does not work, open this address:<br><a href="${link}">${link}</a></p>`,
      '<p style="font-size:.875rem;color:#555">This invitation works once and expires in 72 hours.</p>',
      "<p>SEctOr</p>",
      "</div>",
    ].join(""),
    idempotencyKey: `invitation:${createHash("sha256").update(input.token).digest("hex")}`,
  });

  return true;
}

// ---------------- Self-serve sales emails (2026-12-19) ----------------
// Same rules as above: best effort, never the source of truth, nothing sent without RESEND_API_KEY
// and EMAIL_FROM, and each send carries an idempotency key so a retried webhook can't email twice.

function appLink(path: string, appUrl = process.env.APP_URL ?? "http://localhost:3000"): string {
  return `${appUrl.replace(/\/+$/, "")}${path}`;
}

function rupees(paise: number): string {
  return `Rs ${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const WRAP_START = '<div style="font-family:system-ui,-apple-system,sans-serif;max-width:34rem;line-height:1.5;color:#1a1a1a">';
const button = (href: string, label: string) =>
  `<p><a href="${href}" style="display:inline-block;background:#087A50;color:#fff;padding:.75rem 1.25rem;border-radius:.375rem;text-decoration:none">${escapeHtml(label)}</a></p>`;

export interface PaymentEmailInput {
  paymentId: string;
  to: string;
  contactName: string;
  organizationName: string;
  planName: string;
  totalPaise: number;
  invoiceNumber?: string | null;
  livemode: boolean;
}

/** After a captured payment: the plan is active, with the invoice number and a link to the GST invoice. */
export async function sendPaymentReceiptEmail(input: PaymentEmailInput, deps: { transport?: EmailTransport | null; appUrl?: string } = {}): Promise<boolean> {
  const transport = deps.transport === undefined ? emailTransportFromEnv() : deps.transport;
  if (!transport) return false;
  const link = appLink(`/billing/invoice/${encodeURIComponent(input.paymentId)}`, deps.appUrl);
  const test = input.livemode ? [] : ["TEST MODE: no money moved and this is not a tax invoice."];
  await transport.send({
    to: input.to,
    subject: `${input.livemode ? "" : "[Test] "}Payment received: SEctOr ${input.planName}`,
    text: [
      `Hi ${input.contactName},`, "",
      `Thank you. We received ${rupees(input.totalPaise)} (including GST) for ${input.organizationName}'s ${input.planName} plan, and the plan is active now.`,
      `Invoice: ${input.invoiceNumber ?? "being issued"}`, `Your GST invoice: ${link}`, ...test, "", "SEctOr",
    ].join("\n"),
    html: [
      WRAP_START, `<p>Hi ${escapeHtml(input.contactName)},</p>`,
      `<p>Thank you. We received <strong>${rupees(input.totalPaise)}</strong> (including GST) for ${escapeHtml(input.organizationName)}&apos;s <strong>${escapeHtml(input.planName)}</strong> plan, and the plan is active now.</p>`,
      `<p>Invoice: ${escapeHtml(input.invoiceNumber ?? "being issued")}</p>`, button(link, "View your GST invoice"),
      ...test.map((line) => `<p style="font-size:.875rem;color:#8a4b00">${line}</p>`), "<p>SEctOr</p></div>",
    ].join(""),
    idempotencyKey: `payment-receipt:${input.paymentId}`,
  });
  return true;
}

/**
 * Razorpay reported a failed attempt (nothing was taken), or the payment was taken but needs a
 * person before the plan switches on. The second case also notifies the ops inbox when set.
 */
export async function sendPaymentProblemEmail(
  input: PaymentEmailInput & { kind: "failed" | "needs_review"; attemptId: string },
  deps: { transport?: EmailTransport | null; appUrl?: string; notifyTo?: string } = {},
): Promise<boolean> {
  const transport = deps.transport === undefined ? emailTransportFromEnv() : deps.transport;
  if (!transport) return false;
  const planLink = appLink("/plan", deps.appUrl);
  const failed = input.kind === "failed";
  const lines = failed
    ? [`Your payment of ${rupees(input.totalPaise)} for the ${input.planName} plan didn't go through, so nothing was charged.`,
       `You can try again from your plan page: ${planLink}`,
       "If it keeps failing, reply to this email and we'll send you an invoice to pay by bank transfer instead."]
    : [`We received your payment of ${rupees(input.totalPaise)} for the ${input.planName} plan. We're checking it by hand before your plan switches on, usually within one working day.`,
       "You don't need to pay again. We'll email you as soon as it's done."];
  const sends = [transport.send({
    to: input.to,
    subject: failed ? `Your SEctOr payment didn't go through` : `We're confirming your SEctOr payment`,
    text: [`Hi ${input.contactName},`, "", ...lines, "", "SEctOr"].join("\n"),
    html: [WRAP_START, `<p>Hi ${escapeHtml(input.contactName)},</p>`, ...lines.map((line) => `<p>${escapeHtml(line)}</p>`), ...(failed ? [button(planLink, "Try again")] : []), "<p>SEctOr</p></div>"].join(""),
    idempotencyKey: `payment-${input.kind}:${input.attemptId}`,
  })];
  const notifyTo = deps.notifyTo === undefined ? process.env.PLAN_REQUEST_NOTIFY_TO?.trim() : deps.notifyTo.trim();
  if (!failed && notifyTo) sends.push(transport.send({
    to: notifyTo,
    subject: `Payment needs review: ${input.organizationName}`,
    text: [`Payment row: ${input.paymentId}`, `Razorpay payment: ${input.attemptId}`, `Organization: ${input.organizationName}`, `Plan: ${input.planName}`, `Amount: ${rupees(input.totalPaise)}`, "",
      "The plan was not activated. Check the review reason on the payments row, then activate with the plan-request ops script or refund in the Razorpay dashboard."].join("\n"),
    idempotencyKey: `payment-needs_review-ops:${input.attemptId}`,
  }));
  const results = await Promise.allSettled(sends);
  const rejected = results.find((r) => r.status === "rejected");
  if (rejected?.status === "rejected") throw rejected.reason;
  return true;
}

/** Right after signup: one link straight to the first audit. */
/**
 * Tells an account holder that someone tried to sign up with their email. The person signing up sees
 * only a neutral message. Same key within an hour, so repeated attempts send one email.
 */
export async function sendDuplicateSignupEmail(input: { userId: string; to: string; name: string }, deps: { transport?: EmailTransport | null; appUrl?: string; now?: Date } = {}): Promise<boolean> {
  const transport = deps.transport === undefined ? emailTransportFromEnv() : deps.transport;
  if (!transport) return false;
  const login = appLink("/login", deps.appUrl), reset = appLink("/forgot-password", deps.appUrl);
  await transport.send({
    to: input.to,
    subject: "You already have a SEctOr account",
    text: [`Hi ${input.name},`, "", "Someone tried to create a SEctOr account with this email address. You already have one, so nothing was created or changed.",
      `If it was you, log in: ${login}`, `Forgotten your password? Choose a new one: ${reset}`, "", "If it wasn't you, you can ignore this email.", "", "SEctOr"].join("\n"),
    html: [WRAP_START, `<p>Hi ${escapeHtml(input.name)},</p>`,
      "<p>Someone tried to create a SEctOr account with this email address. You already have one, so nothing was created or changed.</p>",
      button(login, "Log in"), `<p>Forgotten your password? <a href="${reset}">Choose a new one</a>.</p>`,
      "<p>If it wasn&apos;t you, you can ignore this email.</p>", "<p>SEctOr</p></div>"].join(""),
    idempotencyKey: `duplicate-signup:${input.userId}:${(deps.now ?? new Date()).toISOString().slice(0, 13)}`,
  });
  return true;
}

export async function sendWelcomeEmail(input: { userId: string; to: string; name: string; organizationName: string }, deps: { transport?: EmailTransport | null; appUrl?: string } = {}): Promise<boolean> {
  const transport = deps.transport === undefined ? emailTransportFromEnv() : deps.transport;
  if (!transport) return false;
  const link = appLink("/welcome", deps.appUrl);
  await transport.send({
    to: input.to,
    subject: "Welcome to SEctOr: see your website's score",
    text: [`Hi ${input.name},`, "", `Welcome to SEctOr. ${input.organizationName}'s first audit takes under a minute and shows how easily search engines and AI assistants can find and describe your work.`,
      `Run it here: ${link}`, "", "SEctOr"].join("\n"),
    html: [WRAP_START, `<p>Hi ${escapeHtml(input.name)},</p>`,
      `<p>Welcome to SEctOr. ${escapeHtml(input.organizationName)}&apos;s first audit takes under a minute and shows how easily search engines and AI assistants can find and describe your work.</p>`,
      button(link, "Run your first audit"), "<p>SEctOr</p></div>"].join(""),
    idempotencyKey: `welcome:${input.userId}`,
  });
  return true;
}

/**
 * Renewal notice for an invoice-paid plan (no auto-renewal). "soon": the paid term ends within a
 * week. "grace": it has ended and the plan keeps working until the grace period ends.
 * One send per organization, term and kind: the caller records sends (lib/renewals.ts).
 */
export async function sendRenewalReminderEmail(
  input: { to: string; name: string; organizationId: string; organizationName: string; planName: string; termEnd: Date; lapsesAt: Date; kind: "soon" | "grace" },
  deps: { transport?: EmailTransport | null; appUrl?: string } = {},
): Promise<boolean> {
  const transport = deps.transport === undefined ? emailTransportFromEnv() : deps.transport;
  if (!transport) return false;
  const day = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
  const link = appLink("/plan#current-plan", deps.appUrl);
  const lines = input.kind === "soon"
    ? [`${input.organizationName}'s ${input.planName} plan is paid until ${day(input.termEnd)}. It doesn't renew by itself.`,
       `To keep it going, ask for your renewal invoice from your plan page: ${link}`,
       `If it isn't paid by then, your plan keeps working until ${day(input.lapsesAt)}, then your account moves to the free check. Your audits, reports and drafts are kept.`]
    : [`${input.organizationName}'s ${input.planName} plan was paid until ${day(input.termEnd)}. It keeps working until ${day(input.lapsesAt)}.`,
       `Ask for your renewal invoice from your plan page to keep it going: ${link}`,
       "After that date your account moves to the free check. Your audits, reports and drafts are kept, and paying the invoice switches everything back on."];
  await transport.send({
    to: input.to,
    subject: input.kind === "soon" ? `Your SEctOr ${input.planName} plan is due for renewal` : `Your SEctOr ${input.planName} plan has ended: renew by ${day(input.lapsesAt)}`,
    text: [`Hi ${input.name},`, "", ...lines, "", "SEctOr"].join("\n"),
    html: [WRAP_START, `<p>Hi ${escapeHtml(input.name)},</p>`, ...lines.map((line) => `<p>${escapeHtml(line)}</p>`), button(link, "Ask for my renewal invoice"), "<p>SEctOr</p></div>"].join(""),
    idempotencyKey: `renewal-${input.kind}:${input.organizationId}:${input.termEnd.toISOString()}:${input.to}`,
  });
  return true;
}
