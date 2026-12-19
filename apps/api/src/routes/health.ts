import type { FastifyInstance } from "fastify";
import { migrationStatus, pool } from "@sector/db";

// Watched by the deployment runbook after every deploy and by the external
// uptime monitor (docs/runbooks/uptime-and-backups.md). It answers 503 when
// Postgres is unreachable, so a monitor sees a dead database, not just a dead
// process. Never echoes the underlying error.
const DB_TIMEOUT_MS = 2_000;

export async function registerHealthRoutes(app: FastifyInstance): Promise<void> {
  app.get("/health", async (_request, reply) => {
    const database = await Promise.race([
      pool.query("SELECT 1").then(() => "ok" as const),
      new Promise<"unreachable">((r) => setTimeout(() => r("unreachable"), DB_TIMEOUT_MS)),
    ]).catch(() => "unreachable" as const);
    const ok = database === "ok";
    return reply.status(ok ? 200 : 503).send({
      status: ok ? "ok" : "degraded",
      service: "sector-api",
      database,
      timestamp: new Date().toISOString(),
    });
  });

  // Deploy readiness, checked by the deployment runbook after migrating. Fails while any
  // committed migration is missing, so a half-migrated deploy is caught before traffic
  // reaches code that needs the new tables. Uptime monitors keep using the lighter /health.
  app.get("/health/ready", async (_request, reply) => {
    try {
      const m = await Promise.race([
        migrationStatus(pool),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), DB_TIMEOUT_MS)),
      ]);
      const ok = m.pending.length === 0;
      return reply.status(ok ? 200 : 503).send({ status: ok ? "ready" : "migrations_pending", migrations: { expected: m.expected, applied: m.applied, pending: m.pending } });
    } catch {
      return reply.status(503).send({ status: "degraded", database: "unreachable" });
    }
  });
}
