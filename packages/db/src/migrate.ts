import "./env.js";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { rawDb, pool } from "./client.js";
import { applyWorkerRole, parseWorkerUrl } from "./worker-role.js";

async function main() {
  console.log("Running migrations...");
  await migrate(rawDb, { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
  console.log("Migrations complete.");
  // The worker's least-privilege role follows the schema (docs/specs/database.md §1).
  if (process.env.WORKER_DATABASE_URL) {
    const opts = parseWorkerUrl(process.env.WORKER_DATABASE_URL);
    const client = await pool.connect();
    try { await applyWorkerRole(client, opts); } finally { client.release(); }
    console.log(`Worker role ${opts.role} applied.`);
  } else {
    console.log("WORKER_DATABASE_URL not set: worker role not applied (the worker will need the owner URL).");
  }
  await pool.end();
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
