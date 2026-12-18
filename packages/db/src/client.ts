import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema.js";

// Raw client: no automatic tenant scoping. Used inside organization repositories
// and by auth/operations code that legitimately establishes an organization context.
// Application handlers must use scopedDb() or withContentPacks(); repository
// implementations enforce explicit organization filters. See CLAUDE.md §3.

const globalForDb = globalThis as unknown as { pgPool?: pg.Pool };

export const pool =
  globalForDb.pgPool ??
  new pg.Pool({
    connectionString: process.env.DATABASE_URL,
  });

if (process.env.NODE_ENV !== "production") {
  globalForDb.pgPool = pool;
}

export const rawDb = drizzle(pool, { schema });
export { schema };
