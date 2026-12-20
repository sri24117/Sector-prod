import { readFileSync } from "node:fs";
import { afterAll, expect, it } from "vitest";
import { pool } from "@sector/db";
import { hasFeature, normalizePlan } from "@sector/shared/plans";

afterAll(async () => { await pool.end(); });
it("migrates historical tiers and invoices once without downgrading their access or inventing payment dates", async () => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Temporary tables shadow the real ones only for this connection. The
    // migration's self-reference is redirected to its temporary request table.
    await client.query(`CREATE TEMP TABLE organizations (id text primary key, plan text not null);
      CREATE TEMP TABLE plan_requests (id text primary key, organization_id text, plan text not null, billing_cycle text not null, status text not null,
       CONSTRAINT plan_requests_plan_ck CHECK (plan in ('starter','growth','pro')),
       CONSTRAINT plan_requests_billing_cycle_ck CHECK (billing_cycle in ('monthly','annual')));`);
    await client.query("INSERT INTO organizations VALUES ('s','starter'),('g','growth'),('p','pro'),('f','free'),('l','pilot'),('paid','paid')");
    await client.query("INSERT INTO plan_requests VALUES ('s','s','starter','monthly','activated'),('g','g','growth','annual','invoiced'),('p','p','pro','monthly','paid'),('r','f','starter','annual','requested')");
    const migration = readFileSync(new URL("../../../packages/db/drizzle/0010_nebulous_colleen_wing.sql", import.meta.url), "utf8").replace('REFERENCES "public"."plan_requests"', 'REFERENCES "plan_requests"');
    await client.query(migration);
    expect((await client.query("SELECT id, plan FROM organizations ORDER BY id")).rows).toEqual([
      { id: "f", plan: "free" }, { id: "g", plan: "pro" }, { id: "l", plan: "pilot" }, { id: "p", plan: "max" }, { id: "paid", plan: "paid" }, { id: "s", plan: "growth" },
    ]);
    expect((await client.query("SELECT id, plan, billing_cycle, invoice_subtotal, paid_at FROM plan_requests ORDER BY id")).rows).toEqual([
      { id: "g", plan: "pro", billing_cycle: "annual", invoice_subtotal: 116999, paid_at: null },
      { id: "p", plan: "max", billing_cycle: "monthly", invoice_subtotal: 21999, paid_at: null },
      { id: "r", plan: "growth", billing_cycle: "annual", invoice_subtotal: null, paid_at: null },
      { id: "s", plan: "growth", billing_cycle: "monthly", invoice_subtotal: 5999, paid_at: null },
    ]);
    // Tiers that migration 0010 wrote still read correctly after the 20 Dec 2026 pricing: Max counts as Pro.
    expect(hasFeature("growth", "social_posts")).toBe(true);
    expect(hasFeature("max", "peer_comparison")).toBe(true);
    expect(normalizePlan("max")).toBe("pro");
    expect(normalizePlan("pilot")).toBe("growth");
    await client.query("INSERT INTO plan_requests (id, plan, billing_cycle, status) VALUES ('new','starter','one_time','requested')");
    await expect(client.query("INSERT INTO plan_requests (id, plan, billing_cycle, status) VALUES ('invalid','starter','monthly','requested')")).rejects.toThrow("plan_requests_billing_cycle_ck");
  } finally { await client.query("ROLLBACK"); client.release(); }
});
