import "../env.js";
import { pool } from "@sector/db";
import { sendRenewalReminders, upcomingRenewals } from "../lib/renewals.js";

// Ops: which invoice-paid plans need a renewal invoice. Run daily (cron) with --email.
//   pnpm --filter @sector/api renewals             list terms ending in 14 days, in grace, or lapsed
//   pnpm --filter @sector/api renewals -- --email  also email owners (once per term) a week before and in grace
const day = (d: Date) => d.toISOString().slice(0, 10);
try {
  const rows = await upcomingRenewals();
  if (!rows.length) console.log("No paid plans end in the next 14 days.");
  for (const r of rows) {
    const when = r.state === "ending_soon" ? `ends ${day(r.termEnd)} (${r.daysLeft} days)` : r.state === "in_grace" ? `ended ${day(r.termEnd)}, works until ${day(r.lapsesAt)} (${r.daysLeft} days)` : `LAPSED ${day(r.lapsesAt)}, now on the free check`;
    console.log(`${r.organizationId}  ${r.planName}  ${when}  ${r.organizationName}  ${r.owners.map((o) => `<${o.email}>`).join(" ") || "(no owner)"}`);
  }
  if (process.argv.includes("--email")) {
    const res = await sendRenewalReminders();
    console.log(res.notConfigured ? "Email is not configured (RESEND_API_KEY, EMAIL_FROM): nothing sent." : `Reminders sent: ${res.sent}; skipped (already sent, no owner, or lapsed): ${res.skipped}.`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : "Renewal check failed.");
  process.exitCode = 1;
} finally { await pool.end(); }
