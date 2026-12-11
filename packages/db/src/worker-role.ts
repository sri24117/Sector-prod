import type pg from "pg";

// The worker's least-privilege Postgres role (docs/specs/database.md §1). The worker runs Chromium
// on untrusted websites, so it connects as this role and can touch only the tables below.
// To give the worker a new table, add it here AND explain why in the spec's table.
// Applying is idempotent: it revokes everything the role holds in `public`, then grants exactly this.

export interface TableGrant {
  table: string;
  privileges: ("SELECT" | "INSERT" | "DELETE")[];
  /** Column-level UPDATE: the only columns the worker may change. */
  updateColumns?: string[];
}

export const WORKER_GRANTS: readonly TableGrant[] = [
  // Full report job (services/workers/src/report/run.ts)
  { table: "reports", privileges: ["SELECT"], updateColumns: ["status", "error", "summary", "html", "pdf", "finished_at"] },
  { table: "organizations", privileges: ["SELECT"] },
  // Daily Ad Grants compliance sweep (packages/ad-grants run.ts / schedule.ts). organization_profiles is
  // broader than needed (PAN, FCRA number): narrow to (organization_id, fcra_confirmed_at) once the FCRA
  // gate stops selecting every column. See the spec's "known widening".
  { table: "organization_profiles", privileges: ["SELECT"] },
  { table: "ad_grant_accounts", privileges: ["SELECT"] },
  { table: "compliance_alerts", privileges: ["SELECT", "INSERT"], updateColumns: ["resolved_at"] },
];

const IDENT = /^[a-z_][a-z0-9_]{0,62}$/;

export function parseWorkerUrl(url: string): { role: string; password: string } {
  const u = new URL(url);
  const role = decodeURIComponent(u.username);
  const password = decodeURIComponent(u.password);
  if (!IDENT.test(role)) throw new Error("WORKER_DATABASE_URL: the user name must be a plain lowercase identifier (for example sector_worker)");
  if (!password || password === "CHANGE_ME") throw new Error("WORKER_DATABASE_URL: set a real password for the worker role");
  return { role, password };
}

type Queryable = Pick<pg.ClientBase, "query" | "escapeIdentifier" | "escapeLiteral">;

export async function applyWorkerRole(client: Queryable, opts: { role: string; password: string }): Promise<void> {
  const { role, password } = opts;
  if (!IDENT.test(role)) throw new Error(`refusing worker role name "${role}"`);
  const { rows } = await client.query<{ me: string; db: string }>("select current_user as me, current_database() as db");
  if (rows[0]!.me === role) throw new Error("the worker role must not be the database owner role");
  const r = client.escapeIdentifier(role);
  const db = client.escapeIdentifier(rows[0]!.db);

  // CREATE ROLE is cluster-wide; tolerate a concurrent creator (parallel test databases, two deploys).
  await client.query(`DO $$ BEGIN CREATE ROLE ${r} NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$`);
  await client.query(`ALTER ROLE ${r} WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 10 PASSWORD ${client.escapeLiteral(password)}`);
  await client.query(`ALTER ROLE ${r} SET statement_timeout = '60s'`);
  await client.query(`ALTER ROLE ${r} SET idle_in_transaction_session_timeout = '60s'`);

  await client.query("BEGIN");
  try {
    // Table-level REVOKE ALL also removes column privileges, so this resets to nothing.
    await client.query(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${r}`);
    await client.query(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${r}`);
    await client.query(`GRANT CONNECT ON DATABASE ${db} TO ${r}`);
    await client.query(`GRANT USAGE ON SCHEMA public TO ${r}`);
    for (const g of WORKER_GRANTS) {
      const t = `public.${client.escapeIdentifier(g.table)}`;
      if (g.privileges.length) await client.query(`GRANT ${g.privileges.join(", ")} ON ${t} TO ${r}`);
      if (g.updateColumns?.length) await client.query(`GRANT UPDATE (${g.updateColumns.map((c) => client.escapeIdentifier(c)).join(", ")}) ON ${t} TO ${r}`);
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  }
}
