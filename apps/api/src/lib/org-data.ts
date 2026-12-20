import { pool } from "@sector/db";

// Returning and removing one organization's data (privacy policy, "Your rights" and the Data Processing
// Addendum). Operations only: apps/api/src/scripts/org-data.ts. Tables are found from the database
// itself, so a new table with an organization_id can't be forgotten.

/** Never handed over: they unlock accounts or other systems. */
const SECRET_COLUMNS = new Set(["password_hash", "token_hash", "credentials_encrypted"]);
/** Tax records. Indian GST law sets how long invoices are kept, so closing an account leaves them. */
const INVOICE_TABLES = ["payments", "plan_requests"];
/** Kept for security review. It holds record ids and actions, not content. */
const AUDIT_TABLE = "security_event_log";

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;

async function orgTables(): Promise<string[]> {
  const { rows } = await pool.query<{ t: string }>("SELECT c.table_name AS t FROM information_schema.columns c JOIN information_schema.tables b USING (table_schema, table_name) WHERE c.table_schema = 'public' AND c.column_name = 'organization_id' AND b.table_type = 'BASE TABLE' ORDER BY 1");
  return rows.map((r) => r.t);
}
const clean = (row: Record<string, unknown>) => Object.fromEntries(Object.entries(row).filter(([k]) => !SECRET_COLUMNS.has(k)).map(([k, v]) => [k, Buffer.isBuffer(v) ? { base64: v.toString("base64") } : v]));

export async function exportOrganization(organizationId: string): Promise<{ exportedAt: string; organization: unknown; people: unknown[]; tables: Record<string, unknown[]> } | null> {
  const { rows: [org] } = await pool.query("SELECT * FROM organizations WHERE id = $1", [organizationId]);
  if (!org) return null;
  const tables: Record<string, unknown[]> = {};
  for (const table of await orgTables()) {
    const { rows } = await pool.query(`SELECT * FROM ${quote(table)} WHERE organization_id = $1`, [organizationId]);
    if (rows.length) tables[table] = rows.map(clean);
  }
  const { rows: people } = await pool.query("SELECT u.* FROM users u JOIN memberships m ON m.user_id = u.id WHERE m.organization_id = $1", [organizationId]);
  return { exportedAt: new Date().toISOString(), organization: clean(org), people: people.map(clean), tables };
}

export interface RemovalResult { removed: Record<string, number>; invoicesKept: number }

/**
 * Permanently removes the organization, its members and everything they stored. If it was ever invoiced,
 * an emptied "Closed organization" record stays so its tax records still belong to something.
 * `confirmName` must match exactly: ids are easy to mix up.
 */
export async function removeOrganization(organizationId: string, confirmName: string): Promise<RemovalResult> {
  const tables = await orgTables(), client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows: [org] } = await client.query<{ name: string }>("SELECT name FROM organizations WHERE id = $1 FOR UPDATE", [organizationId]);
    if (!org) throw new Error("No organization has that id.");
    if (org.name !== confirmName) throw new Error("The name does not match this organization. Nothing was removed.");
    const { rows: members } = await client.query<{ id: string }>("SELECT user_id AS id FROM memberships WHERE organization_id = $1", [organizationId]);
    const { rows: [kept] } = await client.query<{ n: number }>("SELECT count(*)::int AS n FROM payments WHERE organization_id = $1 AND status IN ('paid', 'needs_review')", [organizationId]);
    const { rows: [invoiced] } = await client.query<{ n: number }>("SELECT count(*)::int AS n FROM plan_requests WHERE organization_id = $1 AND status IN ('invoiced', 'paid', 'activated')", [organizationId]);
    const invoicesKept = kept!.n + invoiced!.n, removed: Record<string, number> = {};
    const note = async (name: string, sql: string, values: unknown[]) => { const { rowCount } = await client.query(sql, values); if (rowCount) removed[name] = (removed[name] ?? 0) + rowCount; };

    if (invoicesKept) {
      // Requests that never became an invoice are ordinary contact details, so they go.
      await note("payments", "DELETE FROM payments WHERE organization_id = $1 AND status NOT IN ('paid', 'needs_review')", [organizationId]);
      await note("plan_requests", "DELETE FROM plan_requests r WHERE organization_id = $1 AND status NOT IN ('invoiced', 'paid', 'activated') AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.plan_request_id = r.id) AND NOT EXISTS (SELECT 1 FROM plan_requests c WHERE c.credit_source_request_id = r.id)", [organizationId]);
      // Some tables point at each other, so repeat until a pass removes the last of them.
      let left = tables.filter((t) => !INVOICE_TABLES.includes(t) && t !== AUDIT_TABLE);
      while (left.length) {
        const blocked: string[] = [];
        for (const table of left) {
          await client.query("SAVEPOINT step");
          try { await note(table, `DELETE FROM ${quote(table)} WHERE organization_id = $1`, [organizationId]); await client.query("RELEASE SAVEPOINT step"); }
          catch (err) { if ((err as { code?: string }).code !== "23503") throw err; await client.query("ROLLBACK TO SAVEPOINT step"); blocked.push(table); }
        }
        if (blocked.length === left.length) throw new Error(`Could not remove: ${blocked.join(", ")}. Nothing was removed.`);
        left = blocked;
      }
      await client.query("UPDATE organizations SET name = 'Closed organization', plan = 'free', plan_expires_at = NULL, updated_at = now() WHERE id = $1", [organizationId]);
    } else {
      await note("plan_requests", "DELETE FROM plan_requests WHERE organization_id = $1", [organizationId]);
      await note("funnel_events", "DELETE FROM funnel_events WHERE organization_id = $1", [organizationId]);
      await note("organizations", "DELETE FROM organizations WHERE id = $1", [organizationId]); // everything else cascades
    }
    // People go only when they belong to no other organization. Their sessions and reset links cascade.
    await note("users", "DELETE FROM users u WHERE u.id = ANY($1) AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = u.id)", [members.map((m) => m.id)]);
    await client.query("INSERT INTO security_event_log (id, organization_id, action, result, detail) VALUES ($1, $2, 'organization_removed', 'success', $3)", [crypto.randomUUID(), organizationId, `invoices_kept=${invoicesKept}`]);
    await client.query("COMMIT");
    return { removed, invoicesKept };
  } catch (err) { await client.query("ROLLBACK"); throw err; } finally { client.release(); }
}
