import "../env.js";
import { Redis } from "ioredis";
import { migrationStatus, pool, workerLoginStatus } from "@sector/db";
import { releaseFindings } from "../lib/release-check.js";

// Run on the server before letting real organizations in, and after every change to its settings:
//   docker compose run --rm api npm run release-check
// Exit code 1 when anything must be fixed first. Reads only; changes nothing.

async function redisAnswers(): Promise<boolean> {
  const redis = new Redis(process.env.REDIS_URL ?? "", { lazyConnect: true, maxRetriesPerRequest: 0, connectTimeout: 3000, retryStrategy: () => null });
  redis.on("error", () => undefined);
  try { await redis.connect(); return (await redis.ping()) === "PONG"; } catch { return false; } finally { redis.disconnect(); }
}

const findings = releaseFindings(process.env, { pendingMigrations: await migrationStatus(pool).then((m) => m.pending).catch(() => null), redis: await redisAnswers(), workerLogin: await workerLoginStatus(process.env.WORKER_DATABASE_URL) });
const stops = findings.filter((f) => f.level === "stop"), notes = findings.filter((f) => f.level === "note");
for (const f of stops) console.log(`FIX FIRST  ${f.message}`);
for (const f of notes) console.log(`NOTE       ${f.message}`);
console.log(stops.length ? `\nNot ready: ${stops.length} to fix first.` : "\nReady, as far as settings can show. Finish the acceptance tests in docs/runbooks/go-live-checklist.md.");
await pool.end().catch(() => undefined);
process.exit(stops.length ? 1 : 0);
