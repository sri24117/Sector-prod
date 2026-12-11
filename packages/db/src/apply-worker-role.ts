import "./env.js";
import { pool } from "./client.js";
import { applyWorkerRole, parseWorkerUrl } from "./worker-role.js";

// `pnpm --filter @sector/db worker-role`: creates or updates the worker's Postgres role from
// WORKER_DATABASE_URL, connected as the owner (DATABASE_URL). Run after a restore or to rotate
// the worker's password. `migrate` runs the same step. See docs/specs/database.md §1.
async function main() {
  const url = process.env.WORKER_DATABASE_URL;
  if (!url) throw new Error("WORKER_DATABASE_URL is not set");
  const client = await pool.connect();
  try {
    const opts = parseWorkerUrl(url);
    await applyWorkerRole(client, opts);
    console.log(`Worker role ${opts.role} applied.`);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Applying the worker role failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
