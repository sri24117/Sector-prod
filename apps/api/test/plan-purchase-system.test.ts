import { afterAll, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { rawDb, schema, pool } from "@sector/db";
import { buildApp } from "../src/app.js";
import { transitionPlanRequest } from "../src/lib/plan-invoicing.js";

afterAll(async () => { vi.unstubAllEnvs(); await pool.query("TRUNCATE organizations, users, plan_requests, security_event_log CASCADE"); await pool.end(); });
it("uses a public request, reconciled ops payments and real API gates to go Free → Starter → Growth → Pro, by invoice", async () => {
  vi.stubEnv("RESEND_API_KEY", ""); vi.stubEnv("EMAIL_FROM", "");
  const app = await buildApp(); await app.ready();
  try {
    const email = "owner@purchase-system.test";
    const signup = await app.inject({ method: "POST", url: "/auth/signup", payload: { organizationName: "Purchase system test", name: "Owner", email, password: "long-enough-password", acceptTerms: true } });
    expect(signup.statusCode).toBe(201);
    const organizationId = signup.json().organizationId;
    const cookie = signup.cookies.map((item) => `${item.name}=${item.value}`).join("; ");
    const get = (url: string) => app.inject({ url, headers: { cookie } });
    expect((await get("/organization/plan")).json().plan).toBe("free");
    for (const [plan, billingCycle, expectedSubtotal, expectedContentStatus, now] of [
      // Relative to today: a monthly plan now has a term end (one month after payment plus grace),
      // so fixed past dates would make this test fail once that term ended.
      ["starter", "monthly", 1499, 403, new Date(Date.now() - 14 * 86_400_000)],
      ["growth", "monthly", 3999, 200, new Date()],
      ["pro", "annual", 79999, 200, new Date()],
    ] as const) {
      const response = await app.inject({ method: "POST", url: "/plan-requests", payload: { organizationName: "Purchase system test", contactName: "Owner", email, plan, billingCycle } });
      expect(response.statusCode).toBe(202);
      const [created] = await rawDb.select().from(schema.planRequests).where(and(eq(schema.planRequests.plan, plan), eq(schema.planRequests.email, email)));
      const requestId = created!.id;
      await transitionPlanRequest({ requestId, action: "contacted", now });
      const invoice = await transitionPlanRequest({ requestId, action: "invoiced", organizationId, now });
      expect(invoice.invoiceSubtotal).toBe(expectedSubtotal);
      expect((await get("/organization/plan")).json().plan).toBe({ starter: "free", growth: "starter", pro: "growth" }[plan]);
      await transitionPlanRequest({ requestId, action: "paid", now });
      await transitionPlanRequest({ requestId, action: "activated", now });
      expect((await get("/organization/plan")).json()).toMatchObject({ plan, contentAllowance: { starter: 0, growth: 15, pro: 40 }[plan], emailCampaignAllowance: { starter: 0, growth: 2, pro: 6 }[plan] });
      expect((await rawDb.select().from(schema.organizations).where(eq(schema.organizations.id, organizationId)))[0]!.billingAnchorAt).toEqual(now);
      expect((await get("/content")).statusCode).toBe(expectedContentStatus);
      const report = await app.inject({ method: "POST", url: "/reports", headers: { cookie } });
      expect(report.json().error).toBe("site_not_verified");
      expect((await get("/brand/compare")).statusCode).toBe(404); // POST-only route: proves no GET leaks
      expect((await get("/visibility-report?period=quarter")).statusCode).toBe(plan === "pro" ? 200 : 403);
    }
  } finally { await app.close(); }
});
