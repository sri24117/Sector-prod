import pg from "pg";

// The worker opens outside websites in a browser, so it connects with its own Postgres role that can
// reach only what its jobs use. It has no access to users, sessions, consent records, payments or
// stored connection keys. `migrate` applies this whenever WORKER_DATABASE_URL is set; applying it
// again first removes every table right the role holds, so this list is always the whole truth.
//
// A worker job that needs a new table or column fails until it is added here. services/workers/test/
// worker-role.test.ts runs every job as this role.

interface Grant { table: string; select?: true | string[]; insert?: true; update?: string[] }

export const WORKER_GRANTS: readonly Grant[] = [
  // Every job: the organization's name, plan dates and limits. Monthly refresh: the website address only.
  { table: "organizations", select: true },
  { table: "organization_profiles", select: ["organization_id", "website_url"] },
  { table: "plan_configs", select: true },
  // Website reports, monthly scores and research scans
  { table: "reports", select: true, update: ["status", "error", "summary", "html", "pdf", "finished_at"] },
  { table: "audits", select: true, insert: true },
  { table: "findings", select: true, insert: true },
  { table: "research_audits", select: true, update: ["status", "error", "platform", "seo_score", "aio_score", "uiux_score", "brand_score", "overall_score", "layer_weights", "pillar_weights", "summary"] },
  { table: "research_findings", insert: true },
  { table: "impact_reports", select: true, update: ["status", "error", "html", "pdf", "finished_at"] },
  // Design exports
  { table: "media_jobs", select: true, update: ["status", "error"] },
  { table: "content_assets", select: true },
  { table: "studio_designs", select: true },
  { table: "brand_files", select: true },
];

const ROLE_NAME = /^[a-z_][a-z0-9_]{0,62}$/;

export function parseWorkerUrl(url: string): { role: string; password: string } {
  const parsed = new URL(url), role = decodeURIComponent(parsed.username), password = decodeURIComponent(parsed.password);
  if (!ROLE_NAME.test(role)) throw new Error("WORKER_DATABASE_URL: use a plain lowercase user name, such as sector_worker.");
  if (password.length < 16) throw new Error("WORKER_DATABASE_URL: use a password of at least 16 characters.");
  return { role, password };
}

type Client = Pick<pg.ClientBase, "query" | "escapeIdentifier" | "escapeLiteral">;

/** Creates or updates the role and resets its rights to WORKER_GRANTS. Run as the database owner. */
export async function applyWorkerRole(client: Client, { role, password }: { role: string; password: string }): Promise<void> {
  if (!ROLE_NAME.test(role)) throw new Error("Refusing that worker role name.");
  const { rows: [current] } = await client.query<{ me: string; db: string }>("SELECT current_user AS me, current_database() AS db");
  if (current!.me === role) throw new Error("WORKER_DATABASE_URL must not use the database owner's login.");
  const r = client.escapeIdentifier(role), list = (columns: string[]) => columns.map((c) => client.escapeIdentifier(c)).join(", ");
  await client.query("BEGIN");
  try {
    // Roles are shared by every database on the server; the lock keeps parallel runs from colliding.
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('sector-worker-role', 0))");
    const { rowCount } = await client.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [role]);
    if (!rowCount) await client.query(`CREATE ROLE ${r}`);
    await client.query(`ALTER ROLE ${r} WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD ${client.escapeLiteral(password)}`);
    await client.query(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${r}`); // also clears column rights
    await client.query(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${r}`);
    await client.query(`GRANT CONNECT ON DATABASE ${client.escapeIdentifier(current!.db)} TO ${r}`);
    await client.query(`GRANT USAGE ON SCHEMA public TO ${r}`);
    for (const g of WORKER_GRANTS) {
      const rights = [
        ...(g.select ? [g.select === true ? "SELECT" : `SELECT (${list(g.select)})`] : []),
        ...(g.insert ? ["INSERT"] : []),
        ...(g.update ? [`UPDATE (${list(g.update)})`] : []),
      ];
      await client.query(`GRANT ${rights.join(", ")} ON public.${client.escapeIdentifier(g.table)} TO ${r}`);
    }
    await client.query("COMMIT");
  } catch (err) { await client.query("ROLLBACK"); throw err; }
}

/** "ok" when the login works and is really restricted. Reads nothing but its own rights. */
export async function workerLoginStatus(url: string | undefined): Promise<"ok" | "failed" | "owner" | "unset"> {
  if (!url) return "unset";
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 3000 });
  try {
    await client.connect();
    const { rows } = await client.query<{ users: boolean; reports: boolean }>("SELECT has_table_privilege('users', 'SELECT') AS users, has_table_privilege('reports', 'SELECT') AS reports");
    return rows[0]!.users ? "owner" : rows[0]!.reports ? "ok" : "failed";
  } catch { return "failed"; } finally { await client.end().catch(() => undefined); }
}
