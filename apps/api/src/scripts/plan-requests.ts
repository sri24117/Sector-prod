import "../env.js";
import { desc, eq } from "drizzle-orm";
import { pool, rawDb, schema } from "@sector/db";
import { isPlanRequestStatus, type PlanRequestStatus } from "../lib/plan-request-lifecycle.js";
import { quotePlanRequest, transitionPlanRequest } from "../lib/plan-invoicing.js";

const [id, action, organizationId] = process.argv.slice(2);
try {
  if (id === "--list") {
    if (action && !isPlanRequestStatus(action)) throw new Error(`Unknown status ${action}.`);
    const query = rawDb.select().from(schema.planRequests);
    const rows = action ? await query.where(eq(schema.planRequests.status, action)).orderBy(desc(schema.planRequests.createdAt)) : await query.orderBy(desc(schema.planRequests.createdAt));
    if (!rows.length) console.log("No plan requests found.");
    for (const row of rows) {
      // Requests sent from the plan page carry their organization. For one from the public pricing
      // page, show the organization of an account with the same email, as a lead to confirm by hand.
      let org = row.organizationId ? `org=${row.organizationId}` : "org=unlinked";
      if (!row.organizationId) {
        const matches = await rawDb.select({ organizationId: schema.memberships.organizationId }).from(schema.users)
          .innerJoin(schema.memberships, eq(schema.memberships.userId, schema.users.id)).where(eq(schema.users.email, row.email.toLowerCase()));
        if (matches.length) org += ` (same email as org ${matches.map((m) => m.organizationId).join(", ")}; confirm before invoicing)`;
      }
      console.log(`${row.id}  ${row.status}  ${row.plan}  ${row.billingCycle}  subtotal=${row.invoiceSubtotal ?? 'not invoiced'}  credit=${row.creditAmount}  ${org}  ${row.organizationName}  ${row.contactName} <${row.email}>`);
    }
  } else if (id && action === "quote" && organizationId) {
    const estimate = await quotePlanRequest(id, organizationId);
    console.log(`Base Rs ${estimate.base}; Starter credit Rs ${estimate.credit}; invoice Rs ${estimate.subtotal} + GST.`);
    if (estimate.creditExpiresAt) console.log(`Growth payment must be recorded by ${estimate.creditExpiresAt}. Quote only; no credit reserved and nothing charged.`);
  } else if (id && action && (action === "activate" || isPlanRequestStatus(action))) {
    const updated = await transitionPlanRequest({ requestId: id, action: action === "activate" ? "activated" : action as PlanRequestStatus, organizationId });
    console.log(`${updated.id}: ${updated.status}; plan=${updated.plan}; invoice=${updated.invoiceSubtotal ?? 'not invoiced'} + GST; credit=${updated.creditAmount}.`);
  } else throw new Error("usage: plan-request --list [status] | <id> quote <organizationId> | <id> contacted | <id> invoiced [organizationId] | <id> paid | <id> activate [organizationId] | <id> declined");
} catch (error) {
  console.error(error instanceof Error ? error.message : "Plan request operation failed.");
  process.exitCode = 1;
} finally { await pool.end(); }
