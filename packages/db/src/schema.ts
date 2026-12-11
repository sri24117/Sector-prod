import { pgTable, pgEnum, text, boolean, timestamp, uniqueIndex, index, integer, jsonb, customType, check } from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";

// Ported from the original Prisma schema (see ADR-0002 addendum for why).
// Same scope: Slice 2 (org onboarding + auth) plus the auth infrastructure
// ADR-0005/security.md require (sessions, security event log). Audit/
// Finding/RemediationLog etc. from architecture.md §11 are intentionally
// not here — separate scope, see CLAUDE.md §6.

export const membershipRole = pgEnum("membership_role", ["owner", "staff", "viewer"]);

export const organizations = pgTable("organizations", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  name: text("name").notNull(),
  // free | pilot | paid. Set only by ops after invoicing (apps/api/src/scripts/set-plan.ts,
  // ADR-0006 manual invoicing). Gates the full report.
  plan: text("plan").notNull().default("free"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Self-declared at signup per Slice 2's stated objective. Nothing here is
// independently verified in Phase 0-1 — see the equivalent note that was
// on the original Prisma model. Skill 7 (Ad Grants) must still treat FCRA
// status as unconfirmed until a real verification step exists.
export const organizationProfiles = pgTable("organization_profiles", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: text("organization_id")
    .notNull()
    .unique()
    .references(() => organizations.id, { onDelete: "cascade" }),
  fcraSelfDeclared: boolean("fcra_self_declared").notNull().default(false),
  // Set ONLY by an internal ops action (packages/db confirm-fcra script) —
  // never by an org-facing route. Ad Grants gates on THIS, not the self-declaration.
  fcraConfirmedAt: timestamp("fcra_confirmed_at", { withTimezone: true }),
  fcraRegistrationNo: text("fcra_registration_no"),
  panNumber: text("pan_number"),
  section12ANumber: text("section_12a_number"),
  section80GNumber: text("section_80g_number"),
  websiteUrl: text("website_url"),
  // Self-declared at signup: ngo | csr | foundation | social_enterprise. Ops read it before set-plan.
  orgType: text("org_type"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const users = pgTable("users", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  // When this person accepted the Terms of Service and Privacy Policy at signup, and which version
  // (apps/api/src/lib/legal.ts). Null for accounts created before acceptance was recorded.
  termsAcceptedAt: timestamp("terms_accepted_at", { withTimezone: true }),
  termsVersion: text("terms_version"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Phase 0-1 simplification (named, not silent): one membership per user.
// Signup creates exactly one Organization + one `owner` Membership. See
// apps/api's auth routes — no invite/multi-org-switch flow is built.
export const memberships = pgTable(
  "memberships",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    role: membershipRole("role").notNull().default("staff"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("memberships_user_org_unique").on(table.userId, table.organizationId),
    index("memberships_org_idx").on(table.organizationId),
  ],
);

// Opaque server-side session per ADR-0005 (chosen over short-lived JWTs).
// Only a SHA-256 hash of the session token is stored, never the raw token
// — same principle as a password hash. See apps/api/src/auth.
export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    tokenHash: text("token_hash").notNull().unique(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Set by packages/db/src/sessions.ts, which also pulls expiresAt back to now so any check on
    // expiresAt alone already rejects a revoked session (docs/specs/database.md §4).
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedReason: text("revoked_reason").$type<SessionRevokeReason>(),
  },
  (table) => [
    index("sessions_user_idx").on(table.userId),
    index("sessions_expires_idx").on(table.expiresAt),
    index("sessions_user_active_idx").on(table.userId).where(sql`revoked_at is null`),
    check("sessions_revoked_reason_ck", sql`${table.revokedReason} is null or ${table.revokedReason} in ('logout','logout_all','password_reset','membership_removed','admin')`),
  ],
);

export const SESSION_REVOKE_REASONS = ["logout", "logout_all", "password_reset", "membership_removed", "admin"] as const;
export type SessionRevokeReason = (typeof SESSION_REVOKE_REASONS)[number];

// Team invitations (Slice 4). Only SHA-256 hash of the invite token is stored.
export const invitations = pgTable(
  "invitations",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: membershipRole("role").notNull().default("staff"),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("invitations_org_idx").on(table.organizationId),
    uniqueIndex("invitations_org_email_active")
      .on(table.organizationId, table.email)
      .where(sql`${table.usedAt} is null`),
  ],
);

// security.md "Audit logging": every external action and every
// cross-tenant access attempt (blocked or not) is logged. Named
// SecurityEventLog, not "AuditLog", to avoid colliding with the future
// Skill-1 `Audit` (SEO/GEO website audit) entity from architecture.md §11.
export const securityEventLog = pgTable(
  "security_event_log",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    organizationId: text("organization_id"),
    userId: text("user_id"),
    action: text("action").notNull(),
    result: text("result").notNull(),
    detail: text("detail"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("security_event_log_org_idx").on(table.organizationId),
    index("security_event_log_created_idx").on(table.createdAt),
  ],
);

// Phase 0-1 Goal #1 (docs/product/product.md): measure whether the free audit
// converts to next-step actions. Anonymous funnel facts only: no IP, no email,
// no user agent. `url` is the audited site, `organizationId` is set only once
// a signed-up org exists.
export const funnelEvents = pgTable(
  "funnel_events",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    event: text("event").notNull(),
    url: text("url"),
    organizationId: text("organization_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("funnel_events_event_created_idx").on(table.event, table.createdAt)],
);

// Password reset (the link is emailed by Resend, see apps/api/src/lib/email.ts;
// scripts/reset-link.ts is the ops fallback). Same principle as sessions: only the
// SHA-256 of the token is stored, so a DB read alone can never produce a working
// reset link. Single use, short expiry.
export const passwordResetTokens = pgTable(
  "password_reset_tokens",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    tokenHash: text("token_hash").notNull().unique(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("password_reset_tokens_user_idx").on(table.userId)],
);

// Public request for a manual invoice (Starter) or founding-member waitlist
// place (Growth/Pro). This is deliberately not a payment or subscription row:
// Phase 0-1 invoices and bank/UPI reconciliation stay with SEctOr operations.
export const planRequests = pgTable(
  "plan_requests",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    organizationId: text("organization_id").references(() => organizations.id, { onDelete: "set null" }),
    organizationName: text("organization_name").notNull(),
    contactName: text("contact_name").notNull(),
    email: text("email").notNull(),
    plan: text("plan").notNull(),
    billingCycle: text("billing_cycle").notNull(),
    notes: text("notes"),
    status: text("status").notNull().default("requested"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("plan_requests_status_created_idx").on(table.status, table.createdAt),
    index("plan_requests_email_idx").on(table.email),
    check("plan_requests_plan_ck", sql`${table.plan} in ('starter','growth','pro')`),
    check("plan_requests_billing_cycle_ck", sql`${table.billingCycle} in ('monthly','annual')`),
    check("plan_requests_status_ck", sql`${table.status} in ('requested','contacted','invoiced','paid','activated','declined')`),
  ],
);

export const organizationsRelations = relations(organizations, ({ one, many }) => ({
  profile: one(organizationProfiles, {
    fields: [organizations.id],
    references: [organizationProfiles.organizationId],
  }),
  memberships: many(memberships),
  planRequests: many(planRequests),
}));

export const usersRelations = relations(users, ({ many }) => ({
  memberships: many(memberships),
  sessions: many(sessions),
}));

export const membershipsRelations = relations(memberships, ({ one }) => ({
  user: one(users, { fields: [memberships.userId], references: [users.id] }),
  organization: one(organizations, {
    fields: [memberships.organizationId],
    references: [organizations.id],
  }),
}));

export const planRequestsRelations = relations(planRequests, ({ one }) => ({
  organization: one(organizations, {
    fields: [planRequests.organizationId],
    references: [organizations.id],
  }),
}));


// ---------------- Slice 3: audits, findings, connections, remediation ----------------
const id = () => text("id").primaryKey().$defaultFn(() => crypto.randomUUID());
const orgRef = () => text("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" });
const created = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

// score_model names the formula behind `score` (docs/specs/database.md §2): scores from different
// models must not be compared. 'quick-2026-10' is the 7-check free-audit formula.
export const QUICK_AUDIT_SCORE_MODEL = "quick-2026-10";
export const audits = pgTable("audits", {
  id: id(), organizationId: orgRef(), url: text("url").notNull(), score: integer("score").notNull(),
  scoreModel: text("score_model").notNull().default(QUICK_AUDIT_SCORE_MODEL),
  runAt: timestamp("run_at", { withTimezone: true }).notNull(), createdAt: created(),
}, (t) => [
  index("audits_org_created_idx").on(t.organizationId, t.createdAt),
  check("audits_score_range_ck", sql`${t.score} between 0 and 100`),
]);

export const findings = pgTable("findings", {
  id: id(), organizationId: orgRef(),
  auditId: text("audit_id").notNull().references(() => audits.id, { onDelete: "cascade" }),
  checkId: text("check_id").notNull(), weight: integer("weight").notNull(),
  passed: boolean("passed").notNull(), detail: text("detail").notNull(), createdAt: created(),
}, (t) => [index("findings_org_idx").on(t.organizationId), index("findings_audit_idx").on(t.auditId)]);

// Credentials are AES-256-GCM encrypted at rest (security.md); one row per org per provider.
export const platformConnections = pgTable("platform_connections", {
  id: id(), organizationId: orgRef(), provider: text("provider").notNull(),
  status: text("status").notNull().default("connected"), siteUrl: text("site_url"),
  credentialsEncrypted: text("credentials_encrypted").notNull(),
  createdAt: created(), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("platform_conn_org_provider").on(t.organizationId, t.provider)]);

export const remediationLogs = pgTable("remediation_logs", {
  id: id(), organizationId: orgRef(), findingId: text("finding_id").notNull(),
  platform: text("platform").notNull(), action: text("action").notNull(),
  payload: jsonb("payload"), beforeScore: integer("before_score"), afterScore: integer("after_score"),
  status: text("status").notNull(), detail: text("detail"), createdAt: created(),
}, (t) => [index("remediation_org_idx").on(t.organizationId), index("remediation_org_finding_created_idx").on(t.organizationId, t.findingId, t.createdAt)]);

// ---------------- Slice 4: Ad Grants ----------------
export const adGrantAccounts = pgTable("ad_grant_accounts", {
  id: id(), organizationId: orgRef().unique(), googleCustomerId: text("google_customer_id").notNull(),
  status: text("status").notNull().default("invited"), createdAt: created(),
});

export const complianceAlerts = pgTable("compliance_alerts", {
  id: id(), organizationId: orgRef(),
  accountId: text("account_id").notNull().references(() => adGrantAccounts.id, { onDelete: "cascade" }),
  ruleId: text("rule_id").notNull(), metric: text("metric").notNull(), metricValue: text("metric_value").notNull(),
  threshold: text("threshold").notNull(), message: text("message").notNull(),
  createdAt: created(), resolvedAt: timestamp("resolved_at", { withTimezone: true }),
}, (t) => [
  index("compliance_alerts_org_idx").on(t.organizationId),
  index("compliance_alerts_account_open_idx").on(t.accountId).where(sql`resolved_at is null`),
]);

// ---------------- Slice 5: brand kit, consent, content ----------------
export const brandKits = pgTable("brand_kits", {
  id: id(), organizationId: orgRef().unique(), voice: text("voice").notNull().default(""),
  tokens: jsonb("tokens"), createdAt: created(), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const consentRecords = pgTable("consent_records", {
  id: id(), organizationId: orgRef(), subjectName: text("subject_name").notNull(),
  scope: text("scope").notNull(), evidenceNote: text("evidence_note"),
  grantedAt: timestamp("granted_at", { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
}, (t) => [index("consent_org_idx").on(t.organizationId)]);

export const contentAssets = pgTable("content_assets", {
  id: id(), organizationId: orgRef(), kind: text("kind").notNull(), title: text("title").notNull(),
  body: text("body").notNull(), beneficiaryRefs: jsonb("beneficiary_refs").$type<string[]>().notNull().default([]),
  status: text("status").notNull().default("draft"), createdBy: text("created_by").notNull(),
  model: text("model"), createdAt: created(),
  revision: integer("revision").notNull().default(1),
  facts: jsonb("facts").$type<string[]>().notNull().default([]),
  // Who approved this revision and when (docs/specs/database.md §3). Null while a draft;
  // editing resets both with the status.
  approvedBy: text("approved_by"),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
}, (t) => [
  index("content_org_created_idx").on(t.organizationId, t.createdAt),
  index("content_org_status_created_idx").on(t.organizationId, t.status, t.createdAt),
  check("content_assets_status_ck", sql`${t.status} in ('draft','approved','exported')`),
]);

// One row per LLM call, for the per-organization monthly cap. Counts and model names only:
// never prompt or output text (CLAUDE.md §5).
export const aiUsage = pgTable("ai_usage", {
  id: id(), organizationId: orgRef(), userId: text("user_id").notNull(),
  contentAssetId: text("content_asset_id").references(() => contentAssets.id, { onDelete: "set null" }),
  provider: text("provider").notNull(), model: text("model").notNull(),
  inputTokens: integer("input_tokens").notNull(), outputTokens: integer("output_tokens").notNull(),
  createdAt: created(),
}, (t) => [
  index("ai_usage_org_created_idx").on(t.organizationId, t.createdAt),
  check("ai_usage_tokens_ck", sql`${t.inputTokens} >= 0 and ${t.outputTokens} >= 0`),
]);

// ---------------- Full report (docs/superpowers/specs/2026-10-04-full-report-design.md) ----------------
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

// Proof that an organization controls the website its full reports run on.
export const siteVerifications = pgTable("site_verifications", {
  id: id(), organizationId: orgRef().unique(), host: text("host").notNull(), token: text("token").notNull(),
  method: text("method"), verifiedAt: timestamp("verified_at", { withTimezone: true }), createdAt: created(),
});

export const reports = pgTable("reports", {
  id: id(), organizationId: orgRef(), siteUrl: text("site_url").notNull(),
  status: text("status").notNull().default("queued"), // queued | running | done | failed
  error: text("error"), summary: jsonb("summary"), html: text("html"), pdf: bytea("pdf"),
  createdBy: text("created_by").notNull(), createdAt: created(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
}, (t) => [index("reports_org_created_idx").on(t.organizationId, t.createdAt)]);

// ---------------- Research audit (docs/superpowers/specs/2026-10-13-research-audit-design.md) ----------------
// The owner's curated library of proven organizations. Global (not organization-owned): written only by the
// owner's import script, read-only for the product.
export const referenceSources = pgTable("reference_sources", {
  id: id(), name: text("name").notNull(),
  orgType: text("org_type").notNull(), // ngo | foundation | csr
  cause: text("cause"), region: text("region"), url: text("url").notNull(),
  retrievedOn: timestamp("retrieved_on", { withTimezone: true }).notNull(),
  strengths: jsonb("strengths").notNull(), // { seo?: string[], aio?: string[], uiux?: string[], brand?: string[] }
  createdAt: created(),
});

export const researchAudits = pgTable("research_audits", {
  id: id(), organizationId: orgRef(), siteUrl: text("site_url").notNull(), platform: text("platform"),
  status: text("status").notNull().default("queued"), // queued | running | in_review | released | failed
  error: text("error"),
  seoScore: integer("seo_score"), aioScore: integer("aio_score"), uiuxScore: integer("uiux_score"), brandScore: integer("brand_score"), overallScore: integer("overall_score"),
  layerWeights: jsonb("layer_weights"), pillarWeights: jsonb("pillar_weights"), summary: jsonb("summary"),
  createdBy: text("created_by").notNull(), createdAt: created(),
  releasedAt: timestamp("released_at", { withTimezone: true }),
  scoreModel: text("score_model"), // null = scored before score models were recorded
}, (t) => [
  index("research_audits_org_created_idx").on(t.organizationId, t.createdAt),
  check("research_audits_status_ck", sql`${t.status} in ('queued','running','in_review','released','failed')`),
  check("research_audits_score_range_ck", sql`coalesce(${t.seoScore}, 0) between 0 and 100 and coalesce(${t.aioScore}, 0) between 0 and 100 and coalesce(${t.uiuxScore}, 0) between 0 and 100 and coalesce(${t.brandScore}, 0) between 0 and 100 and coalesce(${t.overallScore}, 0) between 0 and 100`),
]);

export const researchFindings = pgTable("research_findings", {
  id: id(), auditId: text("audit_id").notNull().references(() => researchAudits.id, { onDelete: "cascade" }), organizationId: orgRef(),
  pillar: text("pillar").notNull(), layer: text("layer").notNull(), checkId: text("check_id").notNull(),
  result: text("result").notNull(), evidence: text("evidence"),
  sourceId: text("source_id").references(() => referenceSources.id, { onDelete: "set null" }),
  sourceUrl: text("source_url"), sourceName: text("source_name"),
  fix: text("fix"), effort: text("effort"), points: integer("points").notNull().default(0),
}, (t) => [
  index("research_findings_audit_idx").on(t.auditId),
  check("research_findings_pillar_ck", sql`${t.pillar} in ('seo','aio','uiux','brand')`),
  check("research_findings_layer_ck", sql`${t.layer} in ('rules','reference','peer')`),
  check("research_findings_result_ck", sql`${t.result} in ('pass','fail','could_not_check')`),
  // Honesty rule: a benchmark comparison must cite a source.
  check("research_findings_source_ck", sql`${t.layer} = 'rules' or ${t.sourceUrl} is not null`),
]);

// The owner's overrides. The original AI output is never overwritten; every change is recorded here.
export const reviewEdits = pgTable("review_edits", {
  id: id(), auditId: text("audit_id").notNull().references(() => researchAudits.id, { onDelete: "cascade" }), organizationId: orgRef(),
  target: text("target").notNull(), oldValue: jsonb("old_value"), newValue: jsonb("new_value"),
  note: text("note").notNull(), createdAt: created(),
}, (t) => [index("review_edits_audit_idx").on(t.auditId)]);
// Starter calendar plans manual posting; no scheduler or publication claims.
export const calendarItems = pgTable("calendar_items", {
  id: id(), organizationId: orgRef(),
  contentAssetId: text("content_asset_id").notNull().references(() => contentAssets.id, { onDelete: "cascade" }),
  date: text("date").notNull(), channel: text("channel").notNull(),
  objective: text("objective").notNull(), assignee: text("assignee").notNull(),
  createdAt: created(),
}, (t) => [index("calendar_org_date_idx").on(t.organizationId, t.date), index("calendar_content_asset_idx").on(t.contentAssetId)]);
