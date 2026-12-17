import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";

// Read only the local DB connection. Loading the entire .env into test workers
// would enable real AI/email credentials in tests meant to exercise missing setup.
const envPath = fileURLToPath(new URL("../../../.env", import.meta.url));
const localDatabaseUrl = existsSync(envPath) ? parseEnv(readFileSync(envPath, "utf8")).DATABASE_URL : undefined;
const databaseUrl = () => process.env.DATABASE_URL ?? localDatabaseUrl ?? "postgresql://sector:sector@localhost:5432/sector";

// Each package's test suite gets its OWN database, so suites that TRUNCATE
// (and turbo running packages in parallel) can't wipe each other's rows.
export function testDbUrl(name: string): string {
  const base = databaseUrl();
  return base.replace(/\/[^/?]+(\?.*)?$/, `/${name}$1`);
}

export async function ensureTestDb(name: string): Promise<void> {
  const admin = new pg.Client({ connectionString: databaseUrl() });
  await admin.connect();
  const exists = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
  if (exists.rowCount === 0) await admin.query(`CREATE DATABASE "${name}"`);
  await admin.end();
  const pool = new pg.Pool({ connectionString: testDbUrl(name) });
  await migrate(drizzle(pool), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
  await pool.end();
}
