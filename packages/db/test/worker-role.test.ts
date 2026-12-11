import { describe, it, expect, beforeAll, afterAll } from "vitest";
import pg from "pg";
import { rawDb, pool, schema } from "../src/client.js";
import { applyWorkerRole, parseWorkerUrl } from "../src/worker-role.js";

// docs/specs/database.md §1: the worker's role can do exactly what the worker's code needs and
// nothing else. Runs against real Postgres, connected AS the role.

const ROLE = "sector_worker_test";
const PASSWORD = "worker-test-password";
const orgId = crypto.randomUUID();
let reportId: string;
let accountId: string;
let worker: pg.Client;

const denied = (p: Promise<unknown>) => expect(p).rejects.toThrow(/permission denied/);

beforeAll(async () => {
  const client = await pool.connect();
  try { await applyWorkerRole(client, { role: ROLE, password: PASSWORD }); } finally { client.release(); }
  await rawDb.insert(schema.organizations).values({ id: orgId, name: "Worker Test NGO" });
  const [r] = await rawDb.insert(schema.reports).values({ organizationId: orgId, siteUrl: "https://example.org", createdBy: "u1" }).returning();
  reportId = r!.id;
  const [a] = await rawDb.insert(schema.adGrantAccounts).values({ organizationId: orgId, googleCustomerId: "123" }).returning();
  accountId = a!.id;
  const url = new URL(process.env.DATABASE_URL!);
  url.username = ROLE; url.password = PASSWORD;
  worker = new pg.Client({ connectionString: url.toString() });
  await worker.connect();
});

afterAll(async () => {
  await worker?.end();
  await pool.query("DELETE FROM organizations WHERE id = $1", [orgId]);
  await pool.end();
});

describe("worker role: allowed", () => {
  it("reads and finishes a report", async () => {
    const { rows } = await worker.query("SELECT id, site_url, status FROM reports WHERE id = $1 AND organization_id = $2", [reportId, orgId]);
    expect(rows).toHaveLength(1);
    const upd = await worker.query("UPDATE reports SET status = 'done', summary = '{}'::jsonb, html = '<p>', pdf = '\\x00'::bytea, finished_at = now() WHERE id = $1 AND organization_id = $2 RETURNING id", [reportId, orgId]);
    expect(upd.rowCount).toBe(1);
  });
  it("reads the organization name", async () => {
    const { rows } = await worker.query("SELECT name FROM organizations WHERE id = $1", [orgId]);
    expect(rows[0].name).toBe("Worker Test NGO");
  });
  it("runs the Ad Grants sweep tables", async () => {
    await worker.query("SELECT * FROM organization_profiles WHERE organization_id = $1", [orgId]);
    await worker.query("SELECT * FROM ad_grant_accounts WHERE organization_id = $1", [orgId]);
    await worker.query("INSERT INTO compliance_alerts (id, organization_id, account_id, rule_id, metric, metric_value, threshold, message) VALUES (gen_random_uuid()::text, $1, $2, 'ctr', 'ctr', '1', '5', 'low')", [orgId, accountId]);
    const upd = await worker.query("UPDATE compliance_alerts SET resolved_at = now() WHERE organization_id = $1 AND account_id = $2 AND resolved_at IS NULL", [orgId, accountId]);
    expect(upd.rowCount).toBe(1);
  });
});

describe("worker role: denied", () => {
  it("cannot read accounts, sessions, credentials or memberships", async () => {
    await denied(worker.query("SELECT password_hash FROM users LIMIT 1"));
    await denied(worker.query("SELECT token_hash FROM sessions LIMIT 1"));
    await denied(worker.query("SELECT credentials_encrypted FROM platform_connections LIMIT 1"));
    await denied(worker.query("SELECT * FROM memberships LIMIT 1"));
    await denied(worker.query("SELECT * FROM password_reset_tokens LIMIT 1"));
    await denied(worker.query("SELECT * FROM content_assets LIMIT 1"));
  });
  it("cannot write outside its columns", async () => {
    await denied(worker.query("UPDATE reports SET organization_id = 'other' WHERE id = $1", [reportId]));
    await denied(worker.query("UPDATE reports SET created_by = 'x' WHERE id = $1", [reportId]));
    await denied(worker.query("DELETE FROM reports WHERE id = $1", [reportId]));
    await denied(worker.query("INSERT INTO reports (id, organization_id, site_url, created_by) VALUES ('r', $1, 'https://x', 'u')", [orgId]));
    await denied(worker.query("UPDATE organizations SET plan = 'paid' WHERE id = $1", [orgId]));
    await denied(worker.query("UPDATE organization_profiles SET fcra_confirmed_at = now()"));
    await denied(worker.query("INSERT INTO audits (id, organization_id, url, score, run_at) VALUES ('a', $1, 'https://x', 1, now())", [orgId]));
    await denied(worker.query("UPDATE compliance_alerts SET message = 'x'"));
  });
  it("cannot create tables", async () => {
    await denied(worker.query("CREATE TABLE worker_owned (id int)"));
  });
});

describe("applyWorkerRole", () => {
  it("is idempotent and resets stray grants", async () => {
    await pool.query(`GRANT SELECT ON users TO ${ROLE}`);
    const client = await pool.connect();
    try { await applyWorkerRole(client, { role: ROLE, password: PASSWORD }); } finally { client.release(); }
    await denied(worker.query("SELECT id FROM users LIMIT 1"));
  });
  it("refuses the owner role and odd names", async () => {
    const client = await pool.connect();
    try {
      const { rows } = await client.query("select current_user as me");
      await expect(applyWorkerRole(client, { role: rows[0].me, password: "x" })).rejects.toThrow(/owner/);
      await expect(applyWorkerRole(client, { role: "bad name; drop", password: "x" })).rejects.toThrow(/refusing/);
    } finally { client.release(); }
  });
  it("parses WORKER_DATABASE_URL and rejects the placeholder password", () => {
    expect(parseWorkerUrl("postgresql://sector_worker:s%40cret@db:5432/sector")).toEqual({ role: "sector_worker", password: "s@cret" });
    expect(() => parseWorkerUrl("postgresql://sector_worker:CHANGE_ME@db/sector")).toThrow(/real password/);
    expect(() => parseWorkerUrl("postgresql://Robert';--:pw@db/sector")).toThrow(/identifier/);
  });
});
