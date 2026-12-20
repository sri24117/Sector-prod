import "../env.js";
import { eq } from "drizzle-orm";
import { rawDb, pool, schema, platformAdmin } from "@sector/db";

// INTERNAL OPS ONLY. Grants or revokes access to the cross-organization admin panel
// (/admin/ngos). There is deliberately no HTTP route for this.
//   npm run platform-admin -- --list
//   npm run platform-admin -- --grant <email> --by "<your name>"
//   npm run platform-admin -- --revoke <email>
// The person must already have a normal SEctOr account (sign up first).
const args = process.argv.slice(2).filter((a, i) => !(i === 0 && a === "--")); // pnpm may pass a literal "--"
const flag = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };

async function userIdFor(email: string) {
  const [u] = await rawDb.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email.toLowerCase()));
  return u?.id ?? null;
}

if (args[0] === "--list") {
  const rows = await platformAdmin.list();
  for (const r of rows) console.log(`${r.email}  ${r.name}  granted by ${r.grantedBy} on ${r.createdAt.toISOString().slice(0, 10)}`);
  if (rows.length === 0) console.log("No platform admins.");
} else if (args[0] === "--grant" && args[1] && flag("--by")) {
  const id = await userIdFor(args[1]);
  if (!id) { console.error(`No account for ${args[1]}. They need to sign up first.`); process.exitCode = 1; }
  else console.log((await platformAdmin.grant(id, flag("--by")!)) ? `Granted platform admin to ${args[1]}.` : `${args[1]} is already a platform admin.`);
} else if (args[0] === "--revoke" && args[1]) {
  const id = await userIdFor(args[1]);
  console.log(id && (await platformAdmin.revoke(id)) ? `Revoked platform admin from ${args[1]}.` : `${args[1]} was not a platform admin.`);
} else {
  console.error('usage: platform-admin --list | --grant <email> --by "<name>" | --revoke <email>');
  process.exitCode = 1;
}
await pool.end();
