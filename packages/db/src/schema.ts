import { pgTable, pgEnum, text, boolean, timestamp, uniqueIndex, index, integer, jsonb, numeric, customType, check, foreignKey, type AnyPgColumn } from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";

// Implemented Drizzle models; ADR-0002 records the original Prisma-to-Drizzle change.
// The migration journal records additions to auth, audits, content, billing and
// monthly packs. Proposed entities in architecture.md are not all implemented.

export const membershipRole = pgEnum("membership_role", ["owner", "staff", "viewer"]);

export const organizations = pgTable("organizations", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  name: text("name").notNull(),
  // free | starter | growth | pro (legacy pilot/paid/max still read as Growth/Pro). Set only by operations
  // after invoicing (apps/api/src/scripts/set-plan.ts, ADR-0006 manual invoicing). Limits: plan_configs.
  plan: text("plan").notNull().default("free"),
  // End of the paid term (set at activation from the payment date, see apps/api/src/lib/plan-invoicing.ts).
  // Null = no end date (Free, Starter, or a plan ops set by hand). After it passes the organization counts as Free.
  planExpiresAt: timestamp("plan_expires_at", { withTimezone: true }),
  // The billing date: monthly draft counters reset on this day of the month (Asia/Kolkata).
  // Set when a paid plan is activated. Null means the counters reset on the 1st.
  billingAnchorAt: timestamp("billing_anchor_at", { withTimezone: true }),
  // The sales demo workspace (scripts/seed-pitch-demo.ts). The API refuses every change made from
  // a read-only demo session (auth/middleware.ts), so a shared demo can't crawl, connect or buy.
  readOnlyDemo: boolean("read_only_demo").notNull().default(false),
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
  // MCA CSR-1 registration number (needed to receive CSR funds). Self-declared; printed on CSR donor reports.
  csr1RegistrationNo: text("csr1_registration_no"),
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
  },
  (table) => [index("sessions_user_idx").on(table.userId), index("sessions_expires_idx").on(table.expiresAt)],
);

// Platform operators (SEctOr staff) who may open the cross-organization admin panel
// (docs/plans/feature-spec-platform-admin-ngo-ranking.md). Deliberately NOT a membership role:
// these users keep their one normal membership and every org-facing route stays scoped to it.
// Rows are written only by the internal ops script apps/api/src/scripts/platform-admin.ts,
// never by an HTTP route.
export const platformAdmins = pgTable("platform_admins", {
  userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  grantedBy: text("granted_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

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

// Public request for one-time Starter, a manual Growth invoice, or Pro/Max
// waitlist access. Invoice/payment/credit reconciliation stays with operations:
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
    paidAt: timestamp("paid_at", { withTimezone: true }),
    invoiceSubtotal: integer("invoice_subtotal"),
    creditAmount: integer("credit_amount").notNull().default(0),
    creditSourceRequestId: text("credit_source_request_id").references((): AnyPgColumn => planRequests.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("plan_requests_status_created_idx").on(table.status, table.createdAt),
    index("plan_requests_email_idx").on(table.email),
    check("plan_requests_plan_ck", sql`${table.plan} in ('starter','growth','pro','max')`),
    // 'max' and Starter 'one_time' are kept for requests made before the 20 Dec 2026 pricing; the API accepts
    // only starter, growth and pro, monthly or annual, for new requests.
    check("plan_requests_billing_cycle_ck", sql`(${table.plan} = 'starter' and ${table.billingCycle} = 'one_time') or (${table.plan} in ('starter','growth','pro','max') and ${table.billingCycle} in ('monthly','annual'))`),
    check("plan_requests_credit_ck", sql`(${table.creditAmount} = 0 and ${table.creditSourceRequestId} is null) or (${table.creditAmount} = 1999 and ${table.creditSourceRequestId} is not null and ${table.organizationId} is not null and ${table.plan} = 'growth' and ${table.billingCycle} = 'monthly')`),
    check("plan_requests_subtotal_ck", sql`${table.invoiceSubtotal} is null or ${table.invoiceSubtotal} >= 0`),
    uniqueIndex("plan_requests_credit_source_idx").on(table.creditSourceRequestId).where(sql`${table.status} <> 'declined'`),
    uniqueIndex("plan_requests_credit_org_idx").on(table.organizationId).where(sql`${table.creditAmount} > 0 and ${table.status} <> 'declined'`),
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

export const audits = pgTable("audits", {
  id: id(), organizationId: orgRef(), url: text("url").notNull(), score: integer("score").notNull(),
  runAt: timestamp("run_at", { withTimezone: true }).notNull(), createdAt: created(),
  // Funder trust check (not part of the score): the signals a funder looks for, as found on the homepage.
  funderTrust: jsonb("funder_trust").$type<{ id: string; passed: boolean; detail: string }[]>(),
}, (t) => [index("audits_org_idx").on(t.organizationId)]);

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
}, (t) => [index("remediation_org_idx").on(t.organizationId)]);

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
}, (t) => [index("compliance_alerts_org_idx").on(t.organizationId)]);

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
}, (t) => [index("content_org_idx").on(t.organizationId), uniqueIndex("content_id_org_unique").on(t.id, t.organizationId)]);

// Monthly content packs: immutable reviews/manifests/handoffs; copy stays in content_assets.
export const campaignGroups = pgTable("campaign_groups", {
  id: id(), organizationId: orgRef(), kind: text("kind").notNull().default("monthly_pack"),
  name: text("name").notNull(), objective: text("objective").notNull(), audience: text("audience").notNull(),
  lifecycle: text("lifecycle").notNull().default("active"), revision: integer("revision").notNull().default(1),
  period: text("period").notNull(), templateKey: text("template_key").notNull(), deliveryMode: text("delivery_mode").notNull(),
  brief: jsonb("brief").$type<Record<string, unknown>>().notNull(), briefRevision: integer("brief_revision").notNull().default(1),
  createdBy: text("created_by").notNull(), createdAt: created(), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("campaign_group_id_org").on(t.id, t.organizationId), index("campaign_group_org_idx").on(t.organizationId, t.id),
  check("campaign_group_lifecycle_ck", sql`${t.lifecycle} in ('active','archived')`),
  check("campaign_group_mode_ck", sql`${t.deliveryMode} in ('scripts_only','concierge_rendered')`),
  check("campaign_group_template_ck", sql`${t.kind} = 'monthly_pack' and ${t.templateKey} = 'seven_asset_v1'`),
]);
export const packDeliverables = pgTable("pack_deliverables", {
  id: id(), organizationId: orgRef(), campaignGroupId: text("campaign_group_id").notNull(),
  slotKey: text("slot_key").notNull(), type: text("type").notNull(), sourceAssetId: text("source_asset_id"),
  quotedBeneficiaryRefs: jsonb("quoted_beneficiary_refs").$type<string[]>().notNull().default([]),
  assigneeUserId: text("assignee_user_id"), dueDate: text("due_date"), revision: integer("revision").notNull().default(1),
  createdAt: created(), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("pack_item_id_org").on(t.id, t.organizationId), uniqueIndex("pack_slot_unique").on(t.campaignGroupId, t.slotKey),
  uniqueIndex("pack_source_unique").on(t.campaignGroupId, t.sourceAssetId), index("pack_item_org_idx").on(t.organizationId, t.campaignGroupId),
  foreignKey({ columns: [t.campaignGroupId, t.organizationId], foreignColumns: [campaignGroups.id, campaignGroups.organizationId] }).onDelete("cascade"),
  foreignKey({ columns: [t.sourceAssetId, t.organizationId], foreignColumns: [contentAssets.id, contentAssets.organizationId] }),
  foreignKey({ columns: [t.assigneeUserId, t.organizationId], foreignColumns: [memberships.userId, memberships.organizationId] }),
]);
export const packReviews = pgTable("pack_reviews", {
  id: id(), organizationId: orgRef(), campaignGroupId: text("campaign_group_id").notNull(), deliverableId: text("deliverable_id"),
  stage: text("stage").notNull(), decision: text("decision").notNull(), briefRevision: integer("brief_revision").notNull(),
  assetId: text("asset_id"), assetRevision: integer("asset_revision"), assetFingerprint: text("asset_fingerprint"),
  artifactVersionId: text("artifact_version_id"), artifactFingerprint: text("artifact_fingerprint"),
  snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(), actorId: text("actor_id").notNull(),
  createdAt: created(), note: text("note"),
}, (t) => [uniqueIndex("pack_review_id_org").on(t.id, t.organizationId), index("pack_review_org_idx").on(t.organizationId, t.campaignGroupId),
  foreignKey({ columns: [t.campaignGroupId, t.organizationId], foreignColumns: [campaignGroups.id, campaignGroups.organizationId] }).onDelete("cascade"),
  foreignKey({ columns: [t.deliverableId, t.organizationId], foreignColumns: [packDeliverables.id, packDeliverables.organizationId] }).onDelete("cascade"),
  check("pack_review_stage_ck", sql`(${t.stage} = 'brief' and ${t.deliverableId} is null) or (${t.stage} in ('copy','final') and ${t.deliverableId} is not null)`),
  check("pack_review_decision_ck", sql`${t.decision} in ('approved','changes_requested','withdrawn')`),
]);
export const packArtifactVersions = pgTable("pack_artifact_versions", {
  id: id(), organizationId: orgRef(), deliverableId: text("deliverable_id").notNull(), version: integer("version").notNull(),
  sourceCopyReviewId: text("source_copy_review_id").notNull(), briefRevision: integer("brief_revision").notNull(), assetRevision: integer("asset_revision").notNull(),
  files: jsonb("files").$type<Record<string, unknown>[]>().notNull(), manifestFingerprint: text("manifest_fingerprint").notNull(),
  createdBy: text("created_by").notNull(), createdAt: created(), productionNote: text("production_note"),
}, (t) => [uniqueIndex("pack_artifact_id_org").on(t.id, t.organizationId), uniqueIndex("pack_artifact_version_unique").on(t.deliverableId, t.version),
  index("pack_artifact_org_idx").on(t.organizationId, t.deliverableId),
  foreignKey({ columns: [t.deliverableId, t.organizationId], foreignColumns: [packDeliverables.id, packDeliverables.organizationId] }).onDelete("cascade"),
  foreignKey({ columns: [t.sourceCopyReviewId, t.organizationId], foreignColumns: [packReviews.id, packReviews.organizationId] }),
]);
export const packDeliveryRecords = pgTable("pack_delivery_records", {
  id: id(), organizationId: orgRef(), deliverableId: text("deliverable_id").notNull(), deliveryKind: text("delivery_kind").notNull(),
  materialReviewId: text("material_review_id").notNull(), artifactVersionId: text("artifact_version_id"),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }).notNull(), recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(), recordedBy: text("recorded_by").notNull(),
  deliveryReference: text("delivery_reference").notNull(), eligibilityAtRecordTime: jsonb("eligibility_at_record_time").$type<{ allowed: boolean; reasons: string[]; checkedAt: string }>().notNull(),
  supersedesId: text("supersedes_id").references((): AnyPgColumn => packDeliveryRecords.id), correctionReason: text("correction_reason"),
}, (t) => [uniqueIndex("pack_delivery_successor_unique").on(t.supersedesId),
  uniqueIndex("pack_delivery_initial_unique").on(t.deliverableId, t.materialReviewId).where(sql`${t.supersedesId} is null`),
  index("pack_delivery_org_idx").on(t.organizationId, t.deliverableId),
  foreignKey({ columns: [t.deliverableId, t.organizationId], foreignColumns: [packDeliverables.id, packDeliverables.organizationId] }).onDelete("cascade"),
  foreignKey({ columns: [t.materialReviewId, t.organizationId], foreignColumns: [packReviews.id, packReviews.organizationId] }),
  foreignKey({ columns: [t.artifactVersionId, t.organizationId], foreignColumns: [packArtifactVersions.id, packArtifactVersions.organizationId] }),
  check("pack_delivery_kind_ck", sql`${t.deliveryKind} in ('text','files')`),
]);
export const workflowRequestReceipts = pgTable("workflow_request_receipts", {
  id: id(), organizationId: orgRef(), operation: text("operation").notNull(), requestKeyHash: text("request_key_hash").notNull(),
  requestBodyHash: text("request_body_hash").notNull(), resultIds: jsonb("result_ids").$type<{ id: string }>().notNull(), createdAt: created(),
}, (t) => [uniqueIndex("workflow_receipt_unique").on(t.organizationId, t.operation, t.requestKeyHash)]);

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
}, (t) => [
  index("research_audits_org_created_idx").on(t.organizationId, t.createdAt),
  check("research_audits_status_ck", sql`${t.status} in ('queued','running','in_review','released','failed')`),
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
// Growth calendar plans manual posting; no scheduler or publication claims.
export const calendarItems = pgTable("calendar_items", {
  id: id(), organizationId: orgRef(),
  contentAssetId: text("content_asset_id").notNull().references(() => contentAssets.id, { onDelete: "cascade" }),
  date: text("date").notNull(), channel: text("channel").notNull(),
  objective: text("objective").notNull(), assignee: text("assignee").notNull(),
  createdAt: created(),
}, (t) => [index("calendar_org_date_idx").on(t.organizationId, t.date)]);

// ---------------- Self-serve payments (Razorpay, ADR-0006 update of 2026-12-19) ----------------
// One row per Razorpay order. A payment always belongs to one organization and one plan request;
// the plan request keeps the existing invoiced -> paid -> activated rules (lib/plan-invoicing.ts).
// Amounts are integer paise. Seller details are copied in when the invoice number is issued, so a
// later change of address or GSTIN never rewrites an invoice already issued.
export const payments = pgTable("payments", {
  id: id(), organizationId: orgRef(),
  planRequestId: text("plan_request_id").notNull().references(() => planRequests.id),
  provider: text("provider").notNull().default("razorpay"),
  providerOrderId: text("provider_order_id").notNull(),
  providerPaymentId: text("provider_payment_id"),
  livemode: boolean("livemode").notNull(),
  status: text("status").notNull().default("created"), // created | paid | needs_review | abandoned
  reviewReason: text("review_reason"),
  currency: text("currency").notNull().default("INR"),
  taxablePaise: integer("taxable_paise").notNull(),
  cgstPaise: integer("cgst_paise").notNull(),
  sgstPaise: integer("sgst_paise").notNull(),
  igstPaise: integer("igst_paise").notNull(),
  totalPaise: integer("total_paise").notNull(),
  buyerName: text("buyer_name").notNull(),
  buyerEmail: text("buyer_email").notNull(),
  buyerGstin: text("buyer_gstin"),
  buyerStateCode: text("buyer_state_code").notNull(),
  invoiceNumber: text("invoice_number"),
  invoicedAt: timestamp("invoiced_at", { withTimezone: true }),
  seller: jsonb("seller"),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  createdAt: created(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("payments_provider_order_idx").on(t.provider, t.providerOrderId),
  uniqueIndex("payments_provider_payment_idx").on(t.provider, t.providerPaymentId),
  uniqueIndex("payments_invoice_number_idx").on(t.invoiceNumber),
  index("payments_org_created_idx").on(t.organizationId, t.createdAt),
  check("payments_status_ck", sql`${t.status} in ('created','paid','needs_review','abandoned')`),
  check("payments_amounts_ck", sql`${t.taxablePaise} >= 0 and ${t.cgstPaise} >= 0 and ${t.sgstPaise} >= 0 and ${t.igstPaise} >= 0 and ${t.totalPaise} = ${t.taxablePaise} + ${t.cgstPaise} + ${t.sgstPaise} + ${t.igstPaise}`),
  check("payments_paid_ck", sql`${t.status} <> 'paid' or (${t.providerPaymentId} is not null and ${t.paidAt} is not null and ${t.invoiceNumber} is not null)`),
]);

// One gapless invoice series per financial year ("SEC/26-27"). Incremented inside the same
// transaction that marks a payment paid, so a rolled-back payment never uses up a number.
export const invoiceCounters = pgTable("invoice_counters", {
  series: text("series").primaryKey(),
  lastNumber: integer("last_number").notNull(),
});

// ---------------- Plans and limits (pricing handoff, 20 Dec 2026) ----------------
// The one config table for plan names, prices and limits, so they can change without a code
// release. Not organization data, so it has no organizationId. The API validates each row and
// falls back to DEFAULT_PLAN_CONFIGS in packages/shared/src/plans.ts for a missing or invalid one.
export const planConfigs = pgTable("plan_configs", {
  plan: text("plan").primaryKey(),
  name: text("name").notNull(),
  monthlyPrice: integer("monthly_price").notNull(),
  annualPrice: integer("annual_price").notNull(),
  badge: text("badge"),
  limits: jsonb("limits").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check("plan_configs_plan_ck", sql`${t.plan} in ('free','starter','growth','pro')`),
  check("plan_configs_price_ck", sql`${t.monthlyPrice} >= 0 and ${t.annualPrice} >= 0`),
]);

// One email-tool draft per approved campaign version and provider. The unique key makes the
// handoff idempotent: a repeated request returns the existing draft instead of creating another.
// The row is written before the provider is called. While external_id is null the outcome is not
// known, and the provider must be searched before anything is created again.
export const emailCampaignHandoffs = pgTable("email_campaign_handoffs", {
  id: id(), organizationId: orgRef(),
  contentAssetId: text("content_asset_id").notNull(),
  revision: integer("revision").notNull(),
  provider: text("provider").notNull(),
  externalId: text("external_id"),
  createdBy: text("created_by").notNull(),
  createdAt: created(),
  attemptedAt: timestamp("attempted_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("email_handoff_once").on(t.organizationId, t.contentAssetId, t.revision, t.provider),
  foreignKey({ name: "email_handoff_asset_fk", columns: [t.contentAssetId, t.organizationId], foreignColumns: [contentAssets.id, contentAssets.organizationId] }).onDelete("cascade"),
  check("email_handoff_provider_ck", sql`${t.provider} in ('mailchimp','brevo')`),
]);
// ---------------- Add-ons, impact and donor reporting (docs/plans/build-plan-branded-report-addons-media-2026-12-19.md) ----------------
// Paid add-ons on top of a plan. Written only by ops (apps/api/src/scripts/set-addon.ts), like organizations.plan.
export const organizationAddons = pgTable("organization_addons", {
  id: id(), organizationId: orgRef(), addon: text("addon").notNull(),
  activeFrom: timestamp("active_from", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }), // null = no end date
  note: text("note"), createdAt: created(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("organization_addons_org_addon_uq").on(t.organizationId, t.addon)]);

// Aggregate programme data only: no beneficiary names, photos or quotes (CLAUDE.md section 5).
export const impactPrograms = pgTable("impact_programs", {
  id: id(), organizationId: orgRef(), name: text("name").notNull(), description: text("description"),
  csrArea: text("csr_area"), // Companies Act Schedule VII clause code (packages/shared/src/impact.ts), or null
  createdBy: text("created_by").notNull(), createdAt: created(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
}, (t) => [index("impact_programs_org_idx").on(t.organizationId)]);

export const impactIndicators = pgTable("impact_indicators", {
  id: id(), organizationId: orgRef(),
  programId: text("program_id").notNull().references(() => impactPrograms.id, { onDelete: "cascade" }),
  name: text("name").notNull(), kind: text("kind").notNull(), unit: text("unit").notNull(), // activity|output|outcome; count|inr|percent
  target: numeric("target", { precision: 16, scale: 2 }), measurementMethod: text("measurement_method"),
  createdAt: created(), archivedAt: timestamp("archived_at", { withTimezone: true }),
}, (t) => [
  index("impact_indicators_org_program_idx").on(t.organizationId, t.programId),
  check("impact_indicators_kind_check", sql`${t.kind} in ('activity', 'output', 'outcome')`),
  check("impact_indicators_unit_check", sql`${t.unit} in ('count', 'inr', 'percent')`),
]);

// One value per indicator and calendar month (Asia/Kolkata), "YYYY-MM". Changing a value clears its review.
export const impactResults = pgTable("impact_results", {
  id: id(), organizationId: orgRef(),
  indicatorId: text("indicator_id").notNull().references(() => impactIndicators.id, { onDelete: "cascade" }),
  month: text("month").notNull(), value: numeric("value", { precision: 16, scale: 2 }).notNull(),
  sourceLabel: text("source_label").notNull(), note: text("note"),
  enteredBy: text("entered_by").notNull(), reviewedBy: text("reviewed_by"), reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  createdAt: created(), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("impact_results_indicator_month_uq").on(t.indicatorId, t.month),
  index("impact_results_org_month_idx").on(t.organizationId, t.month),
  check("impact_results_month_check", sql`${t.month} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
  check("impact_results_value_check", sql`${t.value} >= 0`),
]);

// Impact and donor report PDFs. Separate from `reports` (website reports), as the donor-reporting spec requires.
// `snapshot` freezes the figures when the report is requested, so later edits never change it.
export const impactReports = pgTable("impact_reports", {
  id: id(), organizationId: orgRef(),
  kind: text("kind").notNull(), template: text("template").notNull(), // impact|donor; general|csr
  periodFrom: text("period_from").notNull(), periodTo: text("period_to").notNull(),
  params: jsonb("params").notNull(), snapshot: jsonb("snapshot").notNull(),
  status: text("status").notNull().default("queued"), // queued | running | done | failed
  error: text("error"), html: text("html"), pdf: bytea("pdf"),
  createdBy: text("created_by").notNull(), createdAt: created(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
}, (t) => [index("impact_reports_org_created_idx").on(t.organizationId, t.createdAt)]);

export const mediaJobs = pgTable("media_jobs", {
  id: id(), organizationId: orgRef(), assetId: text("asset_id").notNull().references(() => contentAssets.id, { onDelete: "cascade" }),
  assetRevision: integer("asset_revision").notNull(), format: text("format").notNull(), title: text("title").notNull(),
  status: text("status").notNull().default("queued"), error: text("error"), createdAt: created(),
  pages: integer("pages").notNull().default(1),
}, t => [index("media_jobs_org_created_idx").on(t.organizationId, t.createdAt)]);

// ---------------- Design studio (ADR-0008) ----------------
// Logos, photos, brand guides and AI-made pictures. `people` lists everyone identifiable in a photo:
// each needs an active photo consent before the picture can be used. Removing a file clears its bytes
// and keeps the row, so deleting AI pictures does not reset the monthly count.
export const brandFiles = pgTable("brand_files", {
  id: id(), organizationId: orgRef(), kind: text("kind").notNull(), name: text("name").notNull(), mime: text("mime").notNull(),
  data: bytea("data"), people: jsonb("people").$type<string[]>().notNull().default([]),
  createdBy: text("created_by").notNull(), createdAt: created(), deletedAt: timestamp("deleted_at", { withTimezone: true }),
}, (t) => [index("brand_files_org_kind_idx").on(t.organizationId, t.kind, t.createdAt),
  check("brand_files_kind_ck", sql`${t.kind} in ('logo','photo','guide','ai_picture')`)]);

// Same shapes as packages/shared/src/studio.ts; the API's typecheck fails if the two drift apart.
export interface StudioSlide { layout: "picture" | "statement" | "number"; headline: string; body: string; figure: string; pictureId: string | null; pictureIdea: string }
export interface StudioLook { name: string; primary: string; accent: string; logoId: string | null }

// The visual half of a draft. Its title, caption, revision and approval live in content_assets, so one
// approval covers both. `approvedBrand` freezes the colours and logo the approver saw.
export const studioDesigns = pgTable("studio_designs", {
  id: id(), organizationId: orgRef(), contentAssetId: text("content_asset_id").notNull().unique(),
  format: text("format").notNull(), slides: jsonb("slides").$type<StudioSlide[]>().notNull(),
  approvedBrand: jsonb("approved_brand").$type<StudioLook>(),
  createdAt: created(), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("studio_designs_org_idx").on(t.organizationId),
  foreignKey({ name: "studio_design_asset_fk", columns: [t.contentAssetId, t.organizationId], foreignColumns: [contentAssets.id, contentAssets.organizationId] }).onDelete("cascade"),
  check("studio_designs_format_ck", sql`${t.format} in ('poster','carousel','reel')`)]);

// Write (chat-style drafting): what was said in the Write box, for the chat history and the cap on
// changes per draft. The drafts themselves stay in content_assets.
export const writeMessages = pgTable("write_messages", {
  id: id(), organizationId: orgRef(), contentAssetId: text("content_asset_id"),
  role: text("role").notNull(), kind: text("kind").notNull(), text: text("text").notNull(),
  createdBy: text("created_by").notNull(), createdAt: created(),
}, (t) => [index("write_messages_org_idx").on(t.organizationId, t.createdAt),
  foreignKey({ name: "write_message_asset_fk", columns: [t.contentAssetId, t.organizationId], foreignColumns: [contentAssets.id, contentAssets.organizationId] }).onDelete("cascade"),
  check("write_messages_role_ck", sql`${t.role} in ('user','assistant')`),
  check("write_messages_kind_ck", sql`${t.kind} in ('message','change')`)]);
