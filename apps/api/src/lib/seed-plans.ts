import { and, eq, inArray, or, sql } from "drizzle-orm";
import { pool, rawDb, schema } from "@sector/db";
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from "@sector/shared/demo";
import { PACK_SLOTS } from "@sector/shared/content-packs";
import { hashPassword } from "../auth/password.js";

// Additive and transactional: never delete users, reset a password, overwrite a
// draft, confirm a real organization's FCRA or touch the original demo account.
export async function seedPlanDemos(): Promise<void> {
  if (process.env.NODE_ENV === "production") throw new Error("Plan demos cannot be seeded in production.");
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("Plan demos require an explicit local DATABASE_URL; PostgreSQL environment defaults are refused.");
  const destination = new URL(connectionString);
  if (!["postgresql:", "postgres:"].includes(destination.protocol) || !["localhost", "127.0.0.1", "[::1]"].includes(destination.hostname) ||
    [...destination.searchParams.keys()].some((name) => ["host", "hostaddr", "port", "service", "servicefile", "connectionstring"].includes(name.toLowerCase()))) {
    throw new Error("Plan demos require a loopback PostgreSQL database URL with no destination overrides. Remote databases are refused.");
  }
  if (pool.options.connectionString !== connectionString) throw new Error("The database pool destination differs from DATABASE_URL. Restart with an explicit local database before seeding demos.");
  await rawDb.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('sector-demo-plans-v1', 0))`);
    for (const account of DEMO_ACCOUNTS) {
      const users = await tx.select().from(schema.users).where(or(eq(schema.users.id, account.userId), eq(schema.users.email, account.email)));
      const [org] = await tx.select().from(schema.organizations).where(eq(schema.organizations.id, account.organizationId));
      const memberships = await tx.select().from(schema.memberships).where(or(eq(schema.memberships.userId, account.userId), eq(schema.memberships.organizationId, account.organizationId)));
      const user = users[0];
      if (users.length > 1 || (user && (user.id !== account.userId || user.email !== account.email)) ||
        (org && org.name !== account.organizationName) ||
        (memberships.length > 0 && (memberships.length !== 1 || memberships[0]!.userId !== account.userId || memberships[0]!.organizationId !== account.organizationId || memberships[0]!.role !== "owner")) ||
        (!!user !== !!org) || (!!user && memberships.length !== 1)) {
        throw new Error(`Refusing to overwrite an existing account or organization for ${account.email}. No demo data was changed.`);
      }
      const reserved = ["membership", "profile", "audit", "brand", "approved", "draft", "consent", "calendar", "ads", "alert", "pack-scripts_only", "pack-concierge_rendered"].map((suffix) => `${account.organizationId}-${suffix}`);
      for (const mode of ["scripts_only", "concierge_rendered"]) reserved.push(...PACK_SLOTS.map((slot) => `${account.organizationId}-pack-${mode}-${slot.key}`));
      reserved.push(...["schema", "faq_pairs", "heading_hierarchy", "front_loaded_stat", "llms_txt", "robots_txt_ai_block", "freshness"].map((check) => `${account.organizationId}-finding-${check}`));
      for (const table of [schema.memberships, schema.organizationProfiles, schema.audits, schema.findings, schema.brandKits, schema.contentAssets, schema.calendarItems, schema.adGrantAccounts, schema.complianceAlerts, schema.campaignGroups, schema.packDeliverables]) {
        const existingRows = await tx.select({ organizationId: table.organizationId }).from(table).where(inArray(table.id, reserved));
        if (existingRows.some((row) => row.organizationId !== account.organizationId)) throw new Error(`Refusing a demo record ID already owned by another organization for ${account.email}. No demo data was changed.`);
      }
    }
    const passwordHash = await hashPassword(DEMO_PASSWORD);
    for (const account of DEMO_ACCOUNTS) {
      const orgId = account.organizationId;
      await tx.insert(schema.organizations).values({ id: orgId, name: account.organizationName, plan: account.plan }).onConflictDoNothing();
      // These exact local demo identities keep their named plan on re-seed.
      await tx.update(schema.organizations).set({ plan: account.plan }).where(and(eq(schema.organizations.id, orgId), eq(schema.organizations.name, account.organizationName)));
      await tx.insert(schema.users).values({ id: account.userId, email: account.email, name: "Demo owner", passwordHash }).onConflictDoNothing();
      await tx.insert(schema.memberships).values({ id: `${orgId}-membership`, userId: account.userId, organizationId: orgId, role: "owner" }).onConflictDoNothing();
      await tx.insert(schema.organizationProfiles).values({ id: `${orgId}-profile`, organizationId: orgId, websiteUrl: "https://example.org/", orgType: "ngo",
        // An explicitly fictional sample for testing the Max FCRA gate, never a
        // real verification. The seed is unavailable in production.
        fcraSelfDeclared: account.plan === "max", fcraRegistrationNo: account.plan === "max" ? "DEMO-NOT-A-REAL-REGISTRATION" : null,
        fcraConfirmedAt: account.plan === "max" ? new Date("2026-01-01T00:00:00Z") : null,
      }).onConflictDoNothing();
      const checks = [
        { checkId: "schema", weight: 20, passed: false }, { checkId: "faq_pairs", weight: 20, passed: false },
        { checkId: "heading_hierarchy", weight: 15, passed: false }, { checkId: "front_loaded_stat", weight: 15, passed: false },
        { checkId: "llms_txt", weight: 5, passed: false }, { checkId: "robots_txt_ai_block", weight: 15, passed: true },
        { checkId: "freshness", weight: 10, passed: true },
      ];
      await tx.insert(schema.audits).values({ id: `${orgId}-audit`, organizationId: orgId, url: "https://example.org/", score: 25, runAt: new Date() }).onConflictDoNothing();
      await tx.insert(schema.findings).values(checks.map((check) => ({ ...check, id: `${orgId}-finding-${check.checkId}`, organizationId: orgId, auditId: `${orgId}-audit`, detail: "Fictional demo snapshot. Run a new audit to obtain current evidence." }))).onConflictDoNothing();
      if (!["free", "starter"].includes(account.plan)) {
        await tx.insert(schema.brandKits).values({ id: `${orgId}-brand`, organizationId: orgId, voice: "Warm, specific and factual. Use only supplied facts and name the source. Never invent quotes or outcomes." }).onConflictDoNothing();
        await tx.insert(schema.contentAssets).values([
          { id: `${orgId}-approved`, organizationId: orgId, kind: "social_post", title: "Demo reading-circle update", body: "Our fictional reading program held 12 sessions with 40 participants. Volunteers can help plan the next session.", facts: ["Synthetic demo register: 12 sessions and 40 participants."], beneficiaryRefs: [], status: "approved", createdBy: account.userId, model: "demo-seed" },
          { id: `${orgId}-draft`, organizationId: orgId, kind: "social_post", title: "Demo volunteer invitation", body: "Help us plan the next fictional reading-circle session. Contact the demo team to join.", facts: ["Synthetic demo: volunteer registration is open."], beneficiaryRefs: [], status: "draft", createdBy: account.userId, model: "demo-seed" },
          { id: `${orgId}-consent`, organizationId: orgId, kind: "case_study", title: "Demo story — consent needed", body: "Demo Learner A attended the fictional reading circle. This sample deliberately has no consent record, so export must be refused.", facts: ["Synthetic demo case, not a real person."], beneficiaryRefs: ["Demo Learner A"], status: "approved", createdBy: account.userId, model: "demo-seed" },
        ]).onConflictDoNothing();
        const date = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
        await tx.insert(schema.calendarItems).values({ id: `${orgId}-calendar`, organizationId: orgId, contentAssetId: `${orgId}-approved`, date, channel: "facebook", objective: "Share a fictional program update", assignee: "Demo owner" }).onConflictDoNothing();
        const [brand] = await tx.select().from(schema.brandKits).where(eq(schema.brandKits.organizationId, orgId));
        for (const deliveryMode of ["scripts_only", "concierge_rendered"]) {
          const packId = `${orgId}-pack-${deliveryMode}`;
          const inserted = await tx.insert(schema.campaignGroups).values({
            id: packId, organizationId: orgId, kind: "monthly_pack", name: deliveryMode === "scripts_only" ? "Demo · monthly scripts & stories" : "Demo · concierge file review",
            objective: "Invite volunteers to the fictional reading circle", audience: "Fictional local supporters", period: date.slice(0, 7), templateKey: "seven_asset_v1", deliveryMode,
            brief: { language: "English", facts: [{ text: "12 fictional sessions and 40 fictional participants. Outputs, not measured causal impact.", source: "Synthetic demo programme register", from: `${date.slice(0, 7)}-01`, to: date }], brand: brand ? { voice: brand.voice, tokens: brand.tokens } : null,
              scope: { description: "Synthetic pilot example only: one language, one revision round, within the month. Confirm an actual scope with each NGO before delivery.", outputs: { carousel_script: [{ role: "image", count: 5 }, { role: "caption", count: 1 }], reel_script: [{ role: "video", count: 1 }, { role: "caption", count: 1 }, { role: "transcript", count: 1 }], impact_story: [{ role: "text", count: 1 }, { role: "image", count: 1 }], case_study: [{ role: "pdf", count: 1 }, { role: "text", count: 1 }] } } }, createdBy: account.userId,
          }).onConflictDoNothing().returning({ id: schema.campaignGroups.id });
          if (inserted.length) await tx.insert(schema.packDeliverables).values(PACK_SLOTS.map((slot, index) => ({ id: `${packId}-${slot.key}`, organizationId: orgId, campaignGroupId: packId, slotKey: slot.key, type: slot.type, sourceAssetId: index === 0 ? `${orgId}-approved` : null })));
        }
      }
      if (account.plan === "max") {
        await tx.insert(schema.adGrantAccounts).values({ id: `${orgId}-ads`, organizationId: orgId, googleCustomerId: "1234567890", status: "invited" }).onConflictDoNothing();
        await tx.insert(schema.complianceAlerts).values({ id: `${orgId}-alert`, organizationId: orgId, accountId: `${orgId}-ads`, ruleId: "ctr_5pct", metric: "account_ctr_last_30d", metricValue: "3.8%", threshold: "5.0%", message: "Demo alert only: sample click-through rate is 3.8%. This is fictional data, not a live Google Ads result." }).onConflictDoNothing();
      }
    }
  });
}
