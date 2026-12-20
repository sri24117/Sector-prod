import { and, eq, ne, sql } from "drizzle-orm";
import { planInForce, rawDb, schema } from "@sector/db";
import { PLANS, isPlanBillingCycle, planPrice, planRank, planTermEnd, PLAN_GRACE_DAYS, normalizePlan, type Plan, type BillingCycle } from "@sector/shared/plans";
import { canTransitionPlanRequest, isPlanRequestStatus, type PlanRequestStatus } from "./plan-request-lifecycle.js";

import { loadPlanConfigs } from "./plan-config.js";
const STARTER_CREDIT_DAYS = 30;

export type Transaction = Parameters<Parameters<typeof rawDb.transaction>[0]>[0];
type Request = typeof schema.planRequests.$inferSelect;
export interface InvoiceQuote { base: number; credit: number; subtotal: number; creditSourceRequestId: string | null; creditExpiresAt: string | null }

function purchase(request: Request) {
  // Requests made under the old pricing (Max, one-time Starter) cannot be invoiced or activated: decline them and ask for a new request.
  if (!(PLANS as readonly string[]).includes(request.plan) || !isPlanBillingCycle(request.plan as Plan, request.billingCycle)) throw new Error("Invalid stored plan or billing cycle.");
  return { plan: request.plan as Plan, cycle: request.billingCycle as BillingCycle };
}

function withinWindow(paidAt: Date | null, now: Date): boolean {
  return paidAt !== null && now.getTime() >= paidAt.getTime() && now.getTime() <= paidAt.getTime() + STARTER_CREDIT_DAYS * 86_400_000;
}

async function quote(tx: Transaction, request: Request, organizationId: string, _now: Date): Promise<InvoiceQuote> {
  const { plan, cycle } = purchase(request);
  const base = planPrice(plan, cycle, await loadPlanConfigs());
  if (request.invoiceSubtotal !== null) {
    const [source] = request.creditSourceRequestId ? await tx.select().from(schema.planRequests).where(and(eq(schema.planRequests.id, request.creditSourceRequestId), eq(schema.planRequests.organizationId, organizationId))) : [];
    return { base: request.invoiceSubtotal + request.creditAmount, credit: request.creditAmount, subtotal: request.invoiceSubtotal, creditSourceRequestId: request.creditSourceRequestId, creditExpiresAt: source?.paidAt ? new Date(source.paidAt.getTime() + STARTER_CREDIT_DAYS * 86_400_000).toISOString() : null };
  }
  return { base, credit: 0, subtotal: base, creditSourceRequestId: null, creditExpiresAt: null };
}

export async function quotePlanRequest(requestId: string, organizationId: string, now = new Date()): Promise<InvoiceQuote> {
  return rawDb.transaction(async (tx) => {
    const [request] = await tx.select().from(schema.planRequests).where(eq(schema.planRequests.id, requestId));
    if (!request) throw new Error("Plan request not found.");
    if (request.organizationId && request.organizationId !== organizationId) throw new Error("Request belongs to a different organization.");
    if (!(await tx.select({ id: schema.organizations.id }).from(schema.organizations).where(eq(schema.organizations.id, organizationId))).length) throw new Error("Organization not found.");
    return quote(tx, request, organizationId, now);
  });
}

// Internal operations only. No public route calls this function. The database
// uniqueness constraints are a second guard against simultaneous credit claims.
export async function transitionPlanRequest(input: TransitionInput): Promise<Request> {
  return rawDb.transaction((tx) => transitionPlanRequestInTx(tx, input));
}

type TransitionInput = { requestId: string; action: PlanRequestStatus; organizationId?: string; now?: Date };

// The same rules inside a caller's transaction, so a verified online payment (lib/billing.ts) can
// record the payment, mark the request paid and activate the plan in one commit or none.
export async function transitionPlanRequestInTx(tx: Transaction, input: TransitionInput): Promise<Request> {
  const now = input.now ?? new Date();
  {
    const [initial] = await tx.select().from(schema.planRequests).where(eq(schema.planRequests.id, input.requestId));
    if (!initial) throw new Error("Plan request not found.");
    const organizationId = input.organizationId ?? initial.organizationId;
    if (organizationId) await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`plan-invoice:${organizationId}`}))`);
    const [request] = await tx.select().from(schema.planRequests).where(eq(schema.planRequests.id, input.requestId)).for("update");
    if (!request || !isPlanRequestStatus(request.status) || !canTransitionPlanRequest(request.status, input.action)) throw new Error(`Cannot move ${request?.status ?? 'missing'} to ${input.action}.`);
    if (request.organizationId && request.organizationId !== organizationId) throw new Error("Request belongs to a different organization.");

    const changes: Partial<typeof schema.planRequests.$inferInsert> = { status: input.action, updatedAt: now };
    if (["invoiced", "paid", "activated"].includes(input.action)) {
      const { plan, cycle } = purchase(request);
      if (!organizationId) throw new Error("Organization ID is required for invoicing, payment and activation.");
      const [organization] = await tx.select().from(schema.organizations).where(eq(schema.organizations.id, organizationId)).for("update");
      if (!organization) throw new Error("Organization not found.");
      changes.organizationId = organizationId;
      if (input.action === "invoiced") {
        const estimate = await quote(tx, request, organizationId, now);
        Object.assign(changes, { invoiceSubtotal: estimate.subtotal, creditAmount: estimate.credit, creditSourceRequestId: estimate.creditSourceRequestId });
      }
      if (input.action === "paid") {
        if (request.invoiceSubtotal === null) throw new Error("An invoice subtotal must be recorded before payment.");
        if (request.creditSourceRequestId) {
          const [source] = await tx.select().from(schema.planRequests).where(and(eq(schema.planRequests.id, request.creditSourceRequestId), eq(schema.planRequests.organizationId, organizationId)));
          if (!source || source.plan !== "starter" || source.billingCycle !== "one_time" || source.status !== "activated" || !withinWindow(source.paidAt, now)) throw new Error("Starter credit has expired or is not eligible. Decline this request and issue a new invoice.");
          const [priorGrowth] = await tx.select({ id: schema.planRequests.id }).from(schema.planRequests).where(and(eq(schema.planRequests.organizationId, organizationId), eq(schema.planRequests.plan, "growth"), ne(schema.planRequests.id, request.id), sql`${schema.planRequests.status} in ('paid', 'activated')`));
          if (priorGrowth) throw new Error("Starter credit is only for the first Growth payment.");
        }
        changes.paidAt = now;
      }
      if (input.action === "activated") {
        // A lapsed term counts as Free here too, so a former Growth customer can buy Starter.
        if (planRank(normalizePlan(planInForce(organization, now).plan)) > planRank(plan)) throw new Error("Activation would downgrade this organization. Use the explicit set-plan operation to change an existing higher plan.");
        // Monthly and annual terms end one period after payment (plus grace); a renewal is a new request
        // activated the same way. A one-time Starter has no end date: its report allowance limits it instead.
        // An early renewal of the same plan continues from the current term's end instead of cutting it short.
        const paid = request.paidAt ?? now, currentEnd = organization.planExpiresAt;
        const continuing = normalizePlan(organization.plan) === plan && currentEnd !== null && currentEnd.getTime() > paid.getTime();
        const termEnd = planTermEnd(cycle, continuing ? new Date(currentEnd!.getTime() - PLAN_GRACE_DAYS * 86_400_000) : paid);
        await tx.update(schema.organizations).set({ plan, billingAnchorAt: continuing ? organization.billingAnchorAt ?? paid : now, planExpiresAt: termEnd, updatedAt: now }).where(eq(schema.organizations.id, organizationId));
      }
    }
    const [updated] = await tx.update(schema.planRequests).set(changes).where(eq(schema.planRequests.id, request.id)).returning();
    await tx.insert(schema.securityEventLog).values({ organizationId: organizationId ?? null, action: `plan_request_${input.action}`, result: "success", detail: `request=${request.id};plan=${request.plan};credit=${updated!.creditAmount}` });
    return updated!;
  }
}
