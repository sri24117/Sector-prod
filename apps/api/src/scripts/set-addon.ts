import "../env.js";
import { and, eq } from "drizzle-orm";
import { rawDb, pool, schema } from "@sector/db";
import { ADDONS, isAddon } from "@sector/shared/addons";

// INTERNAL OPS ONLY (ADR-0006: manual invoicing). Turns a paid add-on on or off after invoicing.
//   pnpm --filter @sector/api set-addon <organizationId> <impact_reporting|donor_reporting> [--until YYYY-MM-DD]
//   pnpm --filter @sector/api set-addon <organizationId> <addon> --remove
//   pnpm --filter @sector/api set-addon --list
// An add-on only counts while the organization's plan in force is paid (packages/shared/src/addons.ts).
const args = process.argv.slice(2);
const [orgId, addon] = args;
const untilIdx = args.indexOf("--until");
const untilArg = untilIdx !== -1 ? args[untilIdx + 1] : undefined;
const usage = `usage: set-addon <organizationId> <${ADDONS.join("|")}> [--until YYYY-MM-DD | --remove]  |  set-addon --list`;

try {
  if (orgId === "--list") {
    const rows = await rawDb.select({ org: schema.organizationAddons.organizationId, addon: schema.organizationAddons.addon, until: schema.organizationAddons.expiresAt, name: schema.organizations.name })
      .from(schema.organizationAddons).innerJoin(schema.organizations, eq(schema.organizations.id, schema.organizationAddons.organizationId));
    const now = Date.now();
    for (const r of rows) console.log(`${r.org}  ${r.addon.padEnd(17)}  ${r.until ? `${r.until.toISOString().slice(0, 10)}${r.until.getTime() <= now ? " LAPSED" : ""}` : "-"}  ${r.name}`);
  } else {
    const until = untilArg ? new Date(`${untilArg}T00:00:00Z`) : null;
    if (!orgId || !addon || !isAddon(addon) || (untilIdx !== -1 && (!untilArg || Number.isNaN(until!.getTime())))) { console.error(usage); process.exitCode = 1; }
    else if (args.includes("--remove")) {
      const gone = await rawDb.delete(schema.organizationAddons).where(and(eq(schema.organizationAddons.organizationId, orgId), eq(schema.organizationAddons.addon, addon))).returning();
      console.log(gone.length ? `Removed ${addon} from ${orgId}.` : `${orgId} did not have ${addon}.`);
    } else {
      const [org] = await rawDb.select({ id: schema.organizations.id, name: schema.organizations.name }).from(schema.organizations).where(eq(schema.organizations.id, orgId));
      if (!org) { console.error(`No organization ${orgId}.`); process.exitCode = 1; }
      else {
        await rawDb.insert(schema.organizationAddons).values({ organizationId: orgId, addon, expiresAt: until })
          .onConflictDoUpdate({ target: [schema.organizationAddons.organizationId, schema.organizationAddons.addon], set: { expiresAt: until, activeFrom: new Date(), updatedAt: new Date() } });
        console.log(`${org.name}: ${addon} on${until ? ` until ${untilArg}` : " with no end date"}.`);
      }
    }
  }
} finally {
  await pool.end();
}
