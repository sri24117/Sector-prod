import "./env.js";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { rawDb, pool } from "./client.js";
import { applyWorkerRole, parseWorkerUrl } from "./worker-role.js";

async function main() {
  console.log("Running migrations...");
  await migrate(rawDb, { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
  console.log("Migrations complete.");
  // New tables start out invisible to the worker, so its rights are reset after every migration.
  if (process.env.WORKER_DATABASE_URL) {
    const client = await pool.connect();
    try { await applyWorkerRole(client, parseWorkerUrl(process.env.WORKER_DATABASE_URL)); } finally { client.release(); }
    console.log("Worker database access updated.");
  } else if (process.env.NODE_ENV === "production") console.warn("WORKER_DATABASE_URL is not set: the worker has no restricted login.");
  await pool.end();
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
