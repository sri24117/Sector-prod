import { and, asc, desc, eq, gte, inArray, lte, or, isNull, ne } from "drizzle-orm";
import { rawDb, schema } from "./client.js";

// CROSS-TENANT, READ-ONLY. This is the one deliberate exception to scopedDb()
// (tenant-scope.ts): the platform-admin panel compares organizations, so it has to read
// across them. Rules for this file (docs/plans/feature-spec-platform-admin-ngo-ranking.md):
//
// 1. Callers MUST have passed requirePlatformAdmin (apps/api/src/auth/platform-admin.ts).
//    Nothing here checks the caller; that gate is the enforcing line.
// 2. Read-only. No method writes organization data. The only writes are to platform_admins,
//    and those are called only from the ops script, never from a route.
// 3. Aggregates and scores only. No user emails, content bodies, consent records, donor or
//    beneficiary data leave this module (SEctOr is a DPDP data processor for each NGO).
//    Report rows exclude html/pdf/summary.
// 4. Org-facing routes never import this module. tenant-isolation.test.ts still covers them.

const orgTypeOrUnset = (orgTypes: string[] | undefined) =>
  orgTypes?.length ? or(inArray(schema.organizationProfiles.orgType, orgTypes), isNull(schema.organizationProfiles.orgType)) : undefined;

export const platformAdmin = {
  isAdmin: (userId: string) =>
    rawDb.select({ userId: schema.platformAdmins.userId }).from(schema.platformAdmins)
      .where(eq(schema.platformAdmins.userId, userId)).limit(1).then((r) => r.length === 1),

  // ---- ops script only ----
  grant: (userId: string, grantedBy: string) =>
    rawDb.insert(schema.platformAdmins).values({ userId, grantedBy }).onConflictDoNothing()
      .returning({ userId: schema.platformAdmins.userId }).then((r) => r.length === 1),
  revoke: (userId: string) =>
    rawDb.delete(schema.platformAdmins).where(eq(schema.platformAdmins.userId, userId))
      .returning({ userId: schema.platformAdmins.userId }).then((r) => r.length === 1),
  list: () =>
    rawDb.select({ userId: schema.platformAdmins.userId, email: schema.users.email, name: schema.users.name, grantedBy: schema.platformAdmins.grantedBy, createdAt: schema.platformAdmins.createdAt })
      .from(schema.platformAdmins).innerJoin(schema.users, eq(schema.users.id, schema.platformAdmins.userId))
      .orderBy(asc(schema.platformAdmins.createdAt)),

  // ---- panel reads ----
  /** Organizations to rank. CSR companies sign up too; pass orgTypes to keep them out. Unset org types stay in. */
  organizations: (opts: { orgTypes?: string[] } = {}) =>
    rawDb.select({
      id: schema.organizations.id, name: schema.organizations.name, plan: schema.organizations.plan, createdAt: schema.organizations.createdAt,
      orgType: schema.organizationProfiles.orgType, websiteUrl: schema.organizationProfiles.websiteUrl,
    }).from(schema.organizations)
      .leftJoin(schema.organizationProfiles, eq(schema.organizationProfiles.organizationId, schema.organizations.id))
      .where(orgTypeOrUnset(opts.orgTypes))
      .orderBy(asc(schema.organizations.name)),

  organization: (organizationId: string) =>
    rawDb.select({
      id: schema.organizations.id, name: schema.organizations.name, plan: schema.organizations.plan, createdAt: schema.organizations.createdAt,
      orgType: schema.organizationProfiles.orgType, websiteUrl: schema.organizationProfiles.websiteUrl,
    }).from(schema.organizations)
      .leftJoin(schema.organizationProfiles, eq(schema.organizationProfiles.organizationId, schema.organizations.id))
      .where(eq(schema.organizations.id, organizationId)).then((r) => r[0] ?? null),

  /** Website audit scores since a date, oldest first. */
  auditScores: (since: Date, organizationIds?: string[]) =>
    rawDb.select({ organizationId: schema.audits.organizationId, score: schema.audits.score, at: schema.audits.runAt })
      .from(schema.audits)
      .where(and(gte(schema.audits.runAt, since), organizationIds ? inArray(schema.audits.organizationId, organizationIds) : undefined))
      .orderBy(asc(schema.audits.runAt)),

  /** Each organization's most recent audit, however old. */
  latestAuditScores: (organizationIds?: string[]) =>
    rawDb.selectDistinctOn([schema.audits.organizationId], { organizationId: schema.audits.organizationId, score: schema.audits.score, at: schema.audits.runAt })
      .from(schema.audits)
      .where(organizationIds ? inArray(schema.audits.organizationId, organizationIds) : undefined)
      .orderBy(schema.audits.organizationId, desc(schema.audits.runAt)),

  /**
   * Posting proxy: calendar days of content that was exported out of SEctOr to be published.
   * SEctOr does not record actual publishing yet, so this is "planned and handed over", not "live".
   * The join repeats organization_id so an item can never count a different org's asset.
   */
  postingDays: (fromDay: string, toDay: string, organizationIds?: string[]) =>
    rawDb.select({ organizationId: schema.calendarItems.organizationId, day: schema.calendarItems.date })
      .from(schema.calendarItems)
      .innerJoin(schema.contentAssets, and(eq(schema.contentAssets.id, schema.calendarItems.contentAssetId), eq(schema.contentAssets.organizationId, schema.calendarItems.organizationId)))
      .where(and(
        eq(schema.contentAssets.status, "exported"),
        gte(schema.calendarItems.date, fromDay), lte(schema.calendarItems.date, toDay),
        organizationIds ? inArray(schema.calendarItems.organizationId, organizationIds) : undefined,
      )),

  /**
   * Monthly impact figures. The impact tables are being added on a separate branch; until that
   * lands there is nothing to read, and the ranking re-weights over website and posting.
   * WIRE HERE when the impact branch merges: return { organizationId, month: "YYYY-MM", value }.
   */
  impactMonths: async (_fromMonth: string, _organizationIds?: string[]): Promise<{ organizationId: string; month: string; value: number }[]> => [],

  /** Latest full reports for one organization. Metadata only: never html, pdf or summary. */
  recentReports: (organizationId: string, limit = 10) =>
    rawDb.select({ id: schema.reports.id, siteUrl: schema.reports.siteUrl, status: schema.reports.status, createdAt: schema.reports.createdAt, finishedAt: schema.reports.finishedAt })
      .from(schema.reports).where(eq(schema.reports.organizationId, organizationId))
      .orderBy(desc(schema.reports.createdAt)).limit(limit),

  /** Latest research audits for one organization: scores and status only, failed ones left out. */
  recentResearchAudits: (organizationId: string, limit = 10) =>
    rawDb.select({
      id: schema.researchAudits.id, status: schema.researchAudits.status, overallScore: schema.researchAudits.overallScore,
      seoScore: schema.researchAudits.seoScore, aioScore: schema.researchAudits.aioScore, uiuxScore: schema.researchAudits.uiuxScore, brandScore: schema.researchAudits.brandScore,
      createdAt: schema.researchAudits.createdAt, releasedAt: schema.researchAudits.releasedAt,
    }).from(schema.researchAudits)
      .where(and(eq(schema.researchAudits.organizationId, organizationId), ne(schema.researchAudits.status, "failed")))
      .orderBy(desc(schema.researchAudits.createdAt)).limit(limit),
};
