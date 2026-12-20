import { LEGAL_VERSION } from "./legal.js";
import { billingConfig } from "./billing.js";

// What must be true before real organizations use a server, checked from its own settings. "stop" means
// don't go live; "note" is allowed but worth knowing. Values are never printed, only setting names.

export interface Finding { level: "stop" | "note"; message: string }
export interface Probes { pendingMigrations: string[] | null; redis: boolean; workerLogin: "ok" | "failed" | "owner" | "unset" }

const set = (v: string | undefined) => !!v?.trim();
const weak = (v: string | undefined) => !v || v.length < 16 || /change_me|password|^sector$/i.test(v);

export function releaseFindings(env: NodeJS.ProcessEnv, probes: Probes, legalVersion = LEGAL_VERSION): Finding[] {
  const out: Finding[] = [], stop = (message: string) => out.push({ level: "stop", message }), note = (message: string) => out.push({ level: "note", message });

  if (/-draft$/.test(legalVersion)) stop("The Terms and Privacy Policy are still drafts with open blanks. Finish docs/legal/*.md, then change the version there and in apps/api/src/lib/legal.ts.");
  if (env.NODE_ENV !== "production") stop("NODE_ENV is not production.");
  for (const name of ["APP_URL", "NEXT_PUBLIC_API_URL"]) if (!/^https:\/\/[^/]+\.[^/]+/.test(env[name] ?? "") || /localhost|example/.test(env[name] ?? "")) stop(`${name} must be your public https:// address.`);
  let dbPassword = "";
  try { dbPassword = decodeURIComponent(new URL(env.DATABASE_URL ?? "").password); } catch { /* reported as weak below */ }
  if (weak(dbPassword)) stop("DATABASE_URL needs a database password of at least 16 characters.");
  if (Buffer.from(env.CREDENTIAL_ENCRYPTION_KEY ?? "", "base64").length !== 32) stop("CREDENTIAL_ENCRYPTION_KEY must be 32 random bytes in base64 (openssl rand -base64 32).");
  if (set(env.ALLOW_PRIVATE_TARGETS)) stop("ALLOW_PRIVATE_TARGETS must not be set: it lets audits reach your private network.");
  if (env.ENABLE_DEMO_CONTENT_PACKS === "true") stop("ENABLE_DEMO_CONTENT_PACKS must be off.");
  if (!set(env.RESEND_API_KEY) || !set(env.EMAIL_FROM)) stop("RESEND_API_KEY and EMAIL_FROM are needed, or nobody can reset a password or accept an invitation by email.");
  if (!set(env.MEDIA_STORAGE_DIR)) stop("MEDIA_STORAGE_DIR is not set.");

  if (probes.pendingMigrations === null) stop("The database can't be reached.");
  else if (probes.pendingMigrations.length) stop(`Database migrations are missing: ${probes.pendingMigrations.join(", ")}. Run npm run migrate.`);
  if (!probes.redis) stop("Redis can't be reached, so reports and designs would never be made.");
  if (probes.workerLogin === "unset") stop("WORKER_DATABASE_URL is not set, so the worker has no restricted database login.");
  if (probes.workerLogin === "owner") stop("WORKER_DATABASE_URL can read the users table. Use a separate login and run npm run migrate.");
  if (probes.workerLogin === "failed") stop("WORKER_DATABASE_URL can't log in. Run npm run migrate to create it.");

  if (!set(env.PLAN_REQUEST_NOTIFY_TO)) note("PLAN_REQUEST_NOTIFY_TO is not set: check for invoice requests by hand (npm run plan-request -- --list requested).");
  if (!set(env.EMAIL_REPLY_TO)) note("EMAIL_REPLY_TO is not set: replies to SEctOr's emails reach nobody.");
  const { razorpay, disabledReason, seller } = billingConfig(env);
  if (!seller.complete) note("SELLER_LEGAL_NAME, SELLER_ADDRESS, SELLER_GSTIN or INVOICE_SAC_CODE is missing: tax invoices can't be issued from the app.");
  if (disabledReason && disabledReason !== "not_configured") note(`Online payment is off (${disabledReason}). Customers can still ask for an invoice.`);
  else if (!razorpay) note("Online payment is not set up. Customers can still ask for an invoice.");
  else if (!razorpay.livemode) note("Razorpay is in test mode: no real money is collected.");
  else if (!razorpay.webhookSecret) stop("RAZORPAY_WEBHOOK_SECRET is missing: a payment could be taken without the plan starting.");
  const llm = ["LLM_PROVIDER", "ANTHROPIC_API_KEY", "LLM_MODEL"].filter((k) => set(env[k])).length, images = ["IMAGE_PROVIDER", "OPENAI_API_KEY", "IMAGE_MODEL"].filter((k) => set(env[k])).length;
  if (llm % 3) stop("AI writing is half set up: LLM_PROVIDER, ANTHROPIC_API_KEY and LLM_MODEL go together.");
  else if (!llm) note("AI writing is off. Plans that promise AI-drafted posts can't deliver them yet.");
  if (images % 3) stop("AI pictures are half set up: IMAGE_PROVIDER, OPENAI_API_KEY and IMAGE_MODEL go together.");
  else if (!images) note("AI pictures are off. The Design studio still works with your customers' own photos.");
  return out;
}
