import "../env.js";
import { eq } from "drizzle-orm";
import { rawDb, pool, schema } from "@sector/db";
import { SETTABLE_PLANS, normalizePlan } from "@sector/shared/plans";

// INTERNAL OPS ONLY (ADR-0006: manual invoicing). Sets an organization's plan after you
// have invoiced it and checked it is an NGO, CSR team, foundation or social enterprise.
//   npm run set-plan -- <organizationId> <free|starter|growth|pro|max> [--until YYYY-MM-DD]
//     (pilot/paid mean Growth). Without --until the plan has no end date; with it, the
//     organization counts as Free from that day (UTC midnight).
//   npm run set-plan -- --list        organizations with plan, end date, type and website
const args = process.argv.slice(2);
const [arg, plan] = args;
const untilIdx = args.indexOf("--until");
const untilArg = untilIdx !== -1 ? args[untilIdx + 1] : undefined;

if (arg === "--list") {
  const rows = await rawDb.select({ id: schema.organizations.id, name: schema.organizations.name, plan: schema.organizations.plan, until: schema.organizations.planExpiresAt, type: schema.organizationProfiles.orgType, site: schema.organizationProfiles.websiteUrl })
    .from(schema.organizations).leftJoin(schema.organizationProfiles, eq(schema.organizationProfiles.organizationId, schema.organizations.id));
  const now = Date.now();
  for (const r of rows) {
    const until = r.until ? `${r.until.toISOString().slice(0, 10)}${r.until.getTime() <= now ? " LAPSED" : ""}` : "-";
    console.log(`${r.id}  ${r.plan.padEnd(7)}  ${until.padEnd(17)}  ${(r.type ?? "-").padEnd(17)}  ${r.name}  ${r.site ?? ""}`);
  }
} else {
  const until = untilArg ? new Date(`${untilArg}T00:00:00Z`) : null;
  if (!arg || !plan || !SETTABLE_PLANS.includes(plan) || (untilIdx !== -1 && (!untilArg || Number.isNaN(until!.getTime())))) {
    console.error("usage: set-plan <organizationId> <free|starter|growth|pro|max> [--until YYYY-MM-DD]  |  set-plan --list"); process.exit(1);
  }
  const [org] = await rawDb.update(schema.organizations).set({ plan, planExpiresAt: until, updatedAt: new Date() }).where(eq(schema.organizations.id, arg)).returning();
  if (!org) { console.error(`No organization ${arg}`); await pool.end(); process.exit(1); }
  const [profile] = await rawDb.select().from(schema.organizationProfiles).where(eq(schema.organizationProfiles.organizationId, arg));
  console.log(`${org.name}: plan = ${org.plan}${normalizePlan(org.plan) !== org.plan ? ` (counts as ${normalizePlan(org.plan)})` : ""}, ${until ? `until ${untilArg}` : "no end date"} (type: ${profile?.orgType ?? "not given"}, website: ${profile?.websiteUrl ?? "none"})`);
}
await pool.end();
