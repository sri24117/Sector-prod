import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { rawDb, schema } from "./client.js";

// The mechanism docs/security/security.md calls "HUMAN DECISION REQUIRED
// before the first tenant table ships." Chosen: a hand-written, narrow
// repository per organizationId rather than a generic query-interceptor —
// Drizzle doesn't have Prisma's `$extends` middleware hook, and a narrow
// repository is arguably more auditable anyway: every method below is the
// literal line that enforces isolation for that operation, reviewable in
// one file rather than trusted to a generic wrapper's correctness.
//
// Rule for anyone adding a method here: every WHERE clause on a
// tenant-scoped table MUST include `eq(table.organizationId, organizationId)`
// (or, for `organizations` itself, `eq(organizations.id, organizationId)`).
// Any lookup by a caller-supplied id (not just organizationId) must filter
// by BOTH id and organizationId — otherwise it's an IDOR: an attacker in
// org A guessing/enumerating org B's membership id would otherwise still
// get org B's row back. See tenant-isolation.test.ts for what this guards
// against.

export class CrossTenantAccessError extends Error {
  constructor(detail: string) {
    super(
      `Refused: ${detail}. This is exactly the class of bug CLAUDE.md §3 ` +
        `calls stop-everything — do not catch and retry.`,
    );
    this.name = "CrossTenantAccessError";
  }
}

export function scopedDb(organizationId: string) {
  if (!organizationId) {
    throw new Error("scopedDb() requires a non-empty organizationId");
  }

  return {
    organization: {
      get: () =>
        rawDb
          .select()
          .from(schema.organizations)
          .where(eq(schema.organizations.id, organizationId))
          .then((rows) => rows[0] ?? null),
    },

    organizationProfile: {
      save: (name: string | undefined, fields: Partial<Omit<typeof schema.organizationProfiles.$inferInsert, "id" | "organizationId">>) => rawDb.transaction(async (tx) => {
        if (name !== undefined) {
          await tx.update(schema.organizations).set({ name, updatedAt: new Date() }).where(eq(schema.organizations.id, organizationId));
        }
        if (Object.keys(fields).length > 0) {
          await tx.insert(schema.organizationProfiles).values({ ...fields, organizationId })
            .onConflictDoUpdate({ target: schema.organizationProfiles.organizationId, set: { ...fields, organizationId, updatedAt: new Date() } });
        }
      }),
      get: () =>
        rawDb
          .select()
          .from(schema.organizationProfiles)
          .where(eq(schema.organizationProfiles.organizationId, organizationId))
          .then((rows) => rows[0] ?? null),

      upsert: (data: Partial<typeof schema.organizationProfiles.$inferInsert>) => {
        if (data.organizationId && data.organizationId !== organizationId) {
          throw new CrossTenantAccessError("organizationProfile.upsert organizationId mismatch");
        }
        return rawDb
          .insert(schema.organizationProfiles)
          .values({ ...data, organizationId })
          .onConflictDoUpdate({
            target: schema.organizationProfiles.organizationId,
            set: { ...data, organizationId, updatedAt: new Date() },
          })
          .returning();
      },
    },

    memberships: {
      findMany: () =>
        rawDb.select().from(schema.memberships).where(eq(schema.memberships.organizationId, organizationId)),

      // Lookup by id, but STILL filtered by organizationId — an id alone,
      // if caller-supplied, is exactly the IDOR risk this whole module
      // exists to prevent.
      findById: (membershipId: string) =>
        rawDb
          .select()
          .from(schema.memberships)
          .where(and(eq(schema.memberships.id, membershipId), eq(schema.memberships.organizationId, organizationId)))
          .then((rows) => rows[0] ?? null),
    },

    invitations: {
      // Lock the organization before counting reservations. Accepting an invitation
      // takes the same lock, so pending -> member never creates a free seat mid-read.
      admit: (input: { email: string; role: "owner" | "staff" | "viewer"; tokenHash: string; expiresAt: Date; createdBy: string }, seatLimit: number | null) => rawDb.transaction(async (tx) => {
        await tx.select({ id: schema.organizations.id }).from(schema.organizations)
          .where(eq(schema.organizations.id, organizationId)).for("update");
        const email = input.email.toLowerCase(), now = new Date();
        const [member] = await tx.select({ id: schema.memberships.id }).from(schema.memberships)
          .innerJoin(schema.users, eq(schema.users.id, schema.memberships.userId))
          .where(and(eq(schema.memberships.organizationId, organizationId), eq(schema.users.email, email))).limit(1);
        if (member) return { error: "already_member" } as const;
        const pending = await tx.select().from(schema.invitations)
          .where(and(eq(schema.invitations.organizationId, organizationId), isNull(schema.invitations.usedAt)));
        const previous = pending.find((invite) => invite.email === email);
        if (previous && previous.expiresAt > now) return { error: "invite_already_pending" } as const;
        const members = await tx.select({ id: schema.memberships.id }).from(schema.memberships)
          .where(eq(schema.memberships.organizationId, organizationId));
        if (seatLimit !== null && members.length + pending.filter((invite) => invite.expiresAt > now).length >= seatLimit) {
          return { error: "seat_limit_reached" } as const;
        }
        const publicFields = { id: schema.invitations.id, email: schema.invitations.email, role: schema.invitations.role,
          expiresAt: schema.invitations.expiresAt, createdAt: schema.invitations.createdAt };
        // Rotate an expired reservation instead of leaving an invisible unique-index
        // conflict. The old link stops matching; the replacement gets a fresh TTL.
        const [invitation] = previous
          ? await tx.update(schema.invitations).set({ ...input, email, createdAt: now })
            .where(and(eq(schema.invitations.organizationId, organizationId), eq(schema.invitations.id, previous.id), isNull(schema.invitations.usedAt)))
            .returning(publicFields)
          : await tx.insert(schema.invitations).values({ ...input, email, organizationId }).returning(publicFields);
        return { invitation: invitation! };
      }),
      create: (input: {
        email: string;
        role: "owner" | "staff" | "viewer";
        tokenHash: string;
        expiresAt: Date;
        createdBy: string;
      }) =>
        rawDb
          .insert(schema.invitations)
          .values({
            organizationId,
            email: input.email.toLowerCase(),
            role: input.role,
            tokenHash: input.tokenHash,
            expiresAt: input.expiresAt,
            createdBy: input.createdBy,
          })
          .returning({
            id: schema.invitations.id,
            email: schema.invitations.email,
            role: schema.invitations.role,
            expiresAt: schema.invitations.expiresAt,
            createdAt: schema.invitations.createdAt,
          })
          .then((r) => r[0]!),

      listPending: () =>
        rawDb
          .select({
            id: schema.invitations.id,
            email: schema.invitations.email,
            role: schema.invitations.role,
            expiresAt: schema.invitations.expiresAt,
            createdAt: schema.invitations.createdAt,
          })
          .from(schema.invitations)
          .where(
            and(
              eq(schema.invitations.organizationId, organizationId),
              isNull(schema.invitations.usedAt),
              gt(schema.invitations.expiresAt, new Date()),
            ),
          )
          .orderBy(desc(schema.invitations.createdAt)),

      revoke: (invitationId: string) =>
        rawDb
          .delete(schema.invitations)
          .where(and(eq(schema.invitations.id, invitationId), eq(schema.invitations.organizationId, organizationId)))
          .returning({ id: schema.invitations.id })
          .then((r) => r[0] ?? null),
    },

    // ---- Slice 3 ----
    audits: {
      // Persists an audit and its findings atomically, both stamped with this org.
      // scoreModel defaults to the 7-check free-audit formula (docs/specs/database.md §2).
      create: (input: { url: string; score: number; runAt: Date; scoreModel?: string; checks: { checkId: string; weight: number; passed: boolean; detail: string }[] }) =>
        rawDb.transaction(async (tx) => {
          const [audit] = await tx.insert(schema.audits).values({ organizationId, url: input.url, score: input.score, runAt: input.runAt, ...(input.scoreModel ? { scoreModel: input.scoreModel } : {}) }).returning();
          const rows = input.checks.length
            ? await tx.insert(schema.findings).values(input.checks.map((c) => ({ ...c, organizationId, auditId: audit!.id }))).returning()
            : [];
          return { audit: audit!, findings: rows };
        }),
      list: () => rawDb.select().from(schema.audits).where(eq(schema.audits.organizationId, organizationId)).orderBy(desc(schema.audits.createdAt)),
      findById: (auditId: string) =>
        rawDb.select().from(schema.audits).where(and(eq(schema.audits.id, auditId), eq(schema.audits.organizationId, organizationId))).then((r) => r[0] ?? null),
      latest: () =>
        rawDb.select().from(schema.audits).where(eq(schema.audits.organizationId, organizationId)).orderBy(desc(schema.audits.createdAt)).limit(1).then((r) => r[0] ?? null),
    },
    findings: {
      listByAudit: (auditId: string) =>
        rawDb.select().from(schema.findings).where(and(eq(schema.findings.auditId, auditId), eq(schema.findings.organizationId, organizationId))),
      findById: (findingId: string) =>
        rawDb.select().from(schema.findings).where(and(eq(schema.findings.id, findingId), eq(schema.findings.organizationId, organizationId))).then((r) => r[0] ?? null),
    },
    platformConnections: {
      get: (provider: string) =>
        rawDb.select().from(schema.platformConnections).where(and(eq(schema.platformConnections.provider, provider), eq(schema.platformConnections.organizationId, organizationId))).then((r) => r[0] ?? null),
      upsert: (data: { provider: string; siteUrl: string; credentialsEncrypted: string; status?: string }) =>
        rawDb.insert(schema.platformConnections).values({ ...data, organizationId })
          .onConflictDoUpdate({ target: [schema.platformConnections.organizationId, schema.platformConnections.provider], set: { siteUrl: data.siteUrl, credentialsEncrypted: data.credentialsEncrypted, status: data.status ?? "connected", updatedAt: new Date() } })
          .returning().then((r) => r[0]!),
    },
    remediationLogs: {
      findById: (logId: string) => rawDb.select().from(schema.remediationLogs).where(and(eq(schema.remediationLogs.id, logId), eq(schema.remediationLogs.organizationId, organizationId))).then((r) => r[0] ?? null),
      begin: (findingId: string, payload: unknown, beforeScore: number) => rawDb.transaction(async (tx) => {
        await tx.select({ id: schema.organizations.id }).from(schema.organizations).where(eq(schema.organizations.id, organizationId)).for("update");
        const [previous] = await tx.select().from(schema.remediationLogs).where(and(eq(schema.remediationLogs.organizationId, organizationId), eq(schema.remediationLogs.findingId, findingId), eq(schema.remediationLogs.platform, "wordpress"))).orderBy(desc(schema.remediationLogs.createdAt)).limit(1);
        if (previous) return { previous };
        const [log] = await tx.insert(schema.remediationLogs).values({ organizationId, findingId, payload, beforeScore, platform: "wordpress", action: "apply_jsonld_schema", status: "applying" }).returning();
        return { log: log! };
      }),
      update: (logId: string, data: { status: string; detail?: string; afterScore?: number }) => rawDb.update(schema.remediationLogs).set(data).where(and(eq(schema.remediationLogs.id, logId), eq(schema.remediationLogs.organizationId, organizationId))).returning().then((r) => r[0] ?? null),
      create: (data: Omit<typeof schema.remediationLogs.$inferInsert, "organizationId" | "id" | "createdAt">) =>
        rawDb.insert(schema.remediationLogs).values({ ...data, organizationId }).returning().then((r) => r[0]!),
      list: () => rawDb.select().from(schema.remediationLogs).where(eq(schema.remediationLogs.organizationId, organizationId)).orderBy(desc(schema.remediationLogs.createdAt)),
    },

    // ---- Slice 4 ----
    adGrantAccount: {
      get: () => rawDb.select().from(schema.adGrantAccounts).where(eq(schema.adGrantAccounts.organizationId, organizationId)).then((r) => r[0] ?? null),
      upsert: (googleCustomerId: string, status = "invited") =>
        rawDb.insert(schema.adGrantAccounts).values({ organizationId, googleCustomerId, status })
          .onConflictDoUpdate({ target: schema.adGrantAccounts.organizationId, set: { googleCustomerId, status } }).returning().then((r) => r[0]!),
    },
    complianceAlerts: {
      createMany: (rows: Omit<typeof schema.complianceAlerts.$inferInsert, "organizationId" | "id" | "createdAt">[]) =>
        rows.length ? rawDb.insert(schema.complianceAlerts).values(rows.map((r) => ({ ...r, organizationId }))).returning() : Promise.resolve([]),
      listOpen: () => rawDb.select().from(schema.complianceAlerts).where(and(eq(schema.complianceAlerts.organizationId, organizationId), isNull(schema.complianceAlerts.resolvedAt))).orderBy(desc(schema.complianceAlerts.createdAt)),
      resolveAllOpenForAccount: (accountId: string) =>
        rawDb.update(schema.complianceAlerts).set({ resolvedAt: new Date() }).where(and(eq(schema.complianceAlerts.organizationId, organizationId), eq(schema.complianceAlerts.accountId, accountId), isNull(schema.complianceAlerts.resolvedAt))),
    },

    // ---- Slice 5 ----
    brandKit: {
      get: () => rawDb.select().from(schema.brandKits).where(eq(schema.brandKits.organizationId, organizationId)).then((r) => r[0] ?? null),
      upsert: (data: { voice: string; tokens?: unknown }) =>
        rawDb.insert(schema.brandKits).values({ organizationId, voice: data.voice, tokens: data.tokens ?? null })
          .onConflictDoUpdate({ target: schema.brandKits.organizationId, set: { voice: data.voice, tokens: data.tokens ?? null, updatedAt: new Date() } }).returning().then((r) => r[0]!),
    },
    consentRecords: {
      create: (data: { subjectName: string; scope: string; evidenceNote?: string }) =>
        rawDb.insert(schema.consentRecords).values({ ...data, organizationId }).returning().then((r) => r[0]!),
      list: () => rawDb.select().from(schema.consentRecords).where(eq(schema.consentRecords.organizationId, organizationId)),
      // Active = not revoked. Names are compared case-insensitively in app code.
      listActive: () => rawDb.select().from(schema.consentRecords).where(and(eq(schema.consentRecords.organizationId, organizationId), isNull(schema.consentRecords.revokedAt))),
      revoke: (consentId: string) =>
        rawDb.update(schema.consentRecords).set({ revokedAt: new Date() }).where(and(eq(schema.consentRecords.id, consentId), eq(schema.consentRecords.organizationId, organizationId))).returning().then((r) => r[0] ?? null),
    },
    calendar: {
      createMany: (entries: Omit<typeof schema.calendarItems.$inferInsert, "id" | "organizationId" | "createdAt">[]) =>
        entries.length ? rawDb.insert(schema.calendarItems).values(entries.map((entry) => ({ ...entry, organizationId }))).returning() : Promise.resolve([]),
      list: () => rawDb.select({ item: schema.calendarItems, asset: schema.contentAssets }).from(schema.calendarItems)
        .innerJoin(schema.contentAssets, and(eq(schema.calendarItems.contentAssetId, schema.contentAssets.id), eq(schema.contentAssets.organizationId, organizationId)))
        .where(eq(schema.calendarItems.organizationId, organizationId)).orderBy(schema.calendarItems.date),
      create: (data: Omit<typeof schema.calendarItems.$inferInsert, "id" | "organizationId" | "createdAt">) => rawDb.insert(schema.calendarItems).values({ ...data, organizationId }).returning().then((r) => r[0]!),
      update: (itemId: string, data: Partial<Pick<typeof schema.calendarItems.$inferInsert, "date" | "channel" | "objective" | "assignee">>) => rawDb.update(schema.calendarItems).set(data)
        .where(and(eq(schema.calendarItems.organizationId, organizationId), eq(schema.calendarItems.id, itemId))).returning().then((r) => r[0] ?? null),
      remove: (itemId: string) => rawDb.delete(schema.calendarItems).where(and(eq(schema.calendarItems.organizationId, organizationId), eq(schema.calendarItems.id, itemId))).returning().then((r) => r[0] ?? null),
    },
    contentAssets: {
      createWithinAllowance: (data: Omit<typeof schema.contentAssets.$inferInsert, "organizationId" | "id" | "createdAt">, allowance: number | null, since: Date) => rawDb.transaction(async (tx) => {
        await tx.select({ id: schema.organizations.id }).from(schema.organizations).where(eq(schema.organizations.id, organizationId)).for("update");
        const rows = await tx.select({ id: schema.contentAssets.id }).from(schema.contentAssets).where(and(eq(schema.contentAssets.organizationId, organizationId), gte(schema.contentAssets.createdAt, since)));
        if (allowance !== null && rows.length >= allowance) return null;
        return tx.insert(schema.contentAssets).values({ ...data, organizationId }).returning().then((r) => r[0]!);
      }),
      edit: (assetId: string, revision: number, data: Pick<typeof schema.contentAssets.$inferInsert, "title" | "body" | "beneficiaryRefs" | "facts">) => rawDb.update(schema.contentAssets)
        .set({ ...data, revision: revision + 1, status: "draft", approvedBy: null, approvedAt: null }).where(and(eq(schema.contentAssets.id, assetId), eq(schema.contentAssets.organizationId, organizationId), eq(schema.contentAssets.revision, revision))).returning().then((r) => r[0] ?? null),
      // Moving to "approved" through here stamps approvedAt (approvedBy stays null); prefer approve() below.
      transition: (assetId: string, revision: number, from: string[], status: string) => rawDb.update(schema.contentAssets).set(status === "approved" ? { status, approvedAt: new Date() } : { status })
        .where(and(eq(schema.contentAssets.id, assetId), eq(schema.contentAssets.organizationId, organizationId), eq(schema.contentAssets.revision, revision), inArray(schema.contentAssets.status, from))).returning().then((r) => r[0] ?? null),
      create: (data: Omit<typeof schema.contentAssets.$inferInsert, "organizationId" | "id" | "createdAt">) =>
        rawDb.insert(schema.contentAssets).values({ ...data, organizationId }).returning().then((r) => r[0]!),
      findById: (assetId: string) =>
        rawDb.select().from(schema.contentAssets).where(and(eq(schema.contentAssets.id, assetId), eq(schema.contentAssets.organizationId, organizationId))).then((r) => r[0] ?? null),
      list: () => rawDb.select().from(schema.contentAssets).where(eq(schema.contentAssets.organizationId, organizationId)).orderBy(desc(schema.contentAssets.createdAt)),
      countSince: (since: Date) => rawDb.select({ id: schema.contentAssets.id }).from(schema.contentAssets)
        .where(and(eq(schema.contentAssets.organizationId, organizationId), gte(schema.contentAssets.createdAt, since))).then((r) => r.length),
      countWithStatus: (status: string) => rawDb.select({ id: schema.contentAssets.id }).from(schema.contentAssets)
        .where(and(eq(schema.contentAssets.organizationId, organizationId), eq(schema.contentAssets.status, status))).then((r) => r.length),
      // The human approval gate (docs/specs/database.md §3): draft -> approved only at the revision the
      // reviewer saw, stamped with who and when. Null if stale, not a draft, or another org's asset.
      approve: (assetId: string, revision: number, userId: string) => rawDb.update(schema.contentAssets)
        .set({ status: "approved", approvedBy: userId, approvedAt: new Date() })
        .where(and(eq(schema.contentAssets.id, assetId), eq(schema.contentAssets.organizationId, organizationId), eq(schema.contentAssets.revision, revision), eq(schema.contentAssets.status, "draft")))
        .returning().then((r) => r[0] ?? null),
      // Drafts waiting for a person, oldest first.
      reviewQueue: () => rawDb.select().from(schema.contentAssets)
        .where(and(eq(schema.contentAssets.organizationId, organizationId), eq(schema.contentAssets.status, "draft"))).orderBy(asc(schema.contentAssets.createdAt)),
      setStatus: (assetId: string, status: string) =>
        rawDb.update(schema.contentAssets).set({ status }).where(and(eq(schema.contentAssets.id, assetId), eq(schema.contentAssets.organizationId, organizationId))).returning().then((r) => r[0] ?? null),
    },

    // Per-organization LLM usage for the monthly cap (docs/specs/database.md §3).
    aiUsage: {
      record: (row: { userId: string; contentAssetId?: string | null; provider: string; model: string; inputTokens: number; outputTokens: number }) =>
        rawDb.insert(schema.aiUsage).values({ ...row, organizationId }).returning().then((r) => r[0]!),
      tokensSince: (since: Date) => rawDb.select({
        inputTokens: sql<number>`coalesce(sum(${schema.aiUsage.inputTokens}), 0)::int`,
        outputTokens: sql<number>`coalesce(sum(${schema.aiUsage.outputTokens}), 0)::int`,
        calls: sql<number>`count(*)::int`,
      }).from(schema.aiUsage).where(and(eq(schema.aiUsage.organizationId, organizationId), gte(schema.aiUsage.createdAt, since))).then((r) => r[0]!),
    },

    // ---- Full report (spec 2026-10-04-full-report-design.md) ----
    siteVerification: {
      get: () => rawDb.select().from(schema.siteVerifications).where(eq(schema.siteVerifications.organizationId, organizationId)).then((r) => r[0] ?? null),
      // One row per org. A different host (website changed) issues a fresh token and clears verification.
      ensure: async (host: string) => {
        const [row] = await rawDb.select().from(schema.siteVerifications).where(eq(schema.siteVerifications.organizationId, organizationId));
        if (row && row.host === host) return row;
        const token = randomBytes(18).toString("base64url");
        return rawDb.insert(schema.siteVerifications).values({ organizationId, host, token })
          .onConflictDoUpdate({ target: schema.siteVerifications.organizationId, set: { host, token, method: null, verifiedAt: null } })
          .returning().then((r) => r[0]!);
      },
      markVerified: (method: "wordpress" | "meta" | "dns") =>
        rawDb.update(schema.siteVerifications).set({ method, verifiedAt: new Date() }).where(eq(schema.siteVerifications.organizationId, organizationId)).returning().then((r) => r[0] ?? null),
    },
    reports: {
      admit: (data: { siteUrl: string; createdBy: string }, dailyLimit: number) => rawDb.transaction(async (tx) => {
        await tx.select({ id: schema.organizations.id }).from(schema.organizations).where(eq(schema.organizations.id, organizationId)).for("update");
        const rows = await tx.select({ status: schema.reports.status, createdAt: schema.reports.createdAt }).from(schema.reports)
          .where(and(eq(schema.reports.organizationId, organizationId), gt(schema.reports.createdAt, new Date(Date.now() - 86_400_000))));
        if (rows.some((r) => ["queued", "running"].includes(r.status) && r.createdAt.getTime() > Date.now() - 15 * 60_000)) return { error: "report_in_progress" } as const;
        if (rows.length >= dailyLimit) return { error: "daily_limit" } as const;
        const [report] = await tx.insert(schema.reports).values({ ...data, organizationId }).returning({ id: schema.reports.id, status: schema.reports.status, siteUrl: schema.reports.siteUrl, createdAt: schema.reports.createdAt });
        return { report: report! };
      }),
      create: (data: { siteUrl: string; createdBy: string }) =>
        rawDb.insert(schema.reports).values({ ...data, organizationId }).returning({ id: schema.reports.id, status: schema.reports.status, siteUrl: schema.reports.siteUrl, createdAt: schema.reports.createdAt }).then((r) => r[0]!),
      // Listing never loads the heavy html/pdf columns.
      list: () => rawDb.select({ id: schema.reports.id, siteUrl: schema.reports.siteUrl, status: schema.reports.status, error: schema.reports.error, summary: schema.reports.summary, createdAt: schema.reports.createdAt, finishedAt: schema.reports.finishedAt })
        .from(schema.reports).where(eq(schema.reports.organizationId, organizationId)).orderBy(desc(schema.reports.createdAt)).limit(50),
      findById: (reportId: string) => rawDb.select({ id: schema.reports.id, siteUrl: schema.reports.siteUrl, status: schema.reports.status, error: schema.reports.error, summary: schema.reports.summary, createdAt: schema.reports.createdAt, finishedAt: schema.reports.finishedAt })
        .from(schema.reports).where(and(eq(schema.reports.id, reportId), eq(schema.reports.organizationId, organizationId))).then((r) => r[0] ?? null),
      html: (reportId: string) => rawDb.select({ html: schema.reports.html }).from(schema.reports)
        .where(and(eq(schema.reports.id, reportId), eq(schema.reports.organizationId, organizationId), eq(schema.reports.status, "done"))).then((r) => r[0]?.html ?? null),
      pdf: (reportId: string) => rawDb.select({ pdf: schema.reports.pdf, siteUrl: schema.reports.siteUrl, createdAt: schema.reports.createdAt }).from(schema.reports)
        .where(and(eq(schema.reports.id, reportId), eq(schema.reports.organizationId, organizationId), eq(schema.reports.status, "done"))).then((r) => r[0] ?? null),
      // A report older than 15 minutes that never finished (worker restarted mid-job) no longer blocks new ones.
      activeCount: () => rawDb.select({ id: schema.reports.id }).from(schema.reports)
        .where(and(eq(schema.reports.organizationId, organizationId), inArray(schema.reports.status, ["queued", "running"]), gt(schema.reports.createdAt, new Date(Date.now() - 15 * 60_000)))).then((r) => r.length),
      countSince: (since: Date) => rawDb.select({ id: schema.reports.id }).from(schema.reports)
        .where(and(eq(schema.reports.organizationId, organizationId), gt(schema.reports.createdAt, since))).then((r) => r.length),
      // Used by the worker, which receives the organizationId with the job.
      update: (reportId: string, set: Partial<Pick<typeof schema.reports.$inferInsert, "status" | "error" | "summary" | "html" | "pdf" | "finishedAt">>) =>
        rawDb.update(schema.reports).set(set).where(and(eq(schema.reports.id, reportId), eq(schema.reports.organizationId, organizationId))).returning({ id: schema.reports.id }).then((r) => r[0] ?? null),
    },
    // Research audit (specs/2026-10-13-research-audit-design.md). `update` cannot set releasedAt: only
    // apps/api/src/lib/research-release.ts does, so an audit cannot become visible by accident.
    researchAudits: {
      create: (data: { siteUrl: string; platform?: string | null; createdBy: string }) =>
        rawDb.insert(schema.researchAudits).values({ ...data, organizationId }).returning().then((r) => r[0]!),
      findById: (auditId: string) =>
        rawDb.select().from(schema.researchAudits).where(and(eq(schema.researchAudits.id, auditId), eq(schema.researchAudits.organizationId, organizationId))).then((r) => r[0] ?? null),
      list: () =>
        rawDb.select().from(schema.researchAudits).where(eq(schema.researchAudits.organizationId, organizationId)).orderBy(desc(schema.researchAudits.createdAt)).limit(50),
      activeCount: () => rawDb.select({ id: schema.researchAudits.id }).from(schema.researchAudits)
        .where(and(eq(schema.researchAudits.organizationId, organizationId), inArray(schema.researchAudits.status, ["queued", "running"]), gt(schema.researchAudits.createdAt, new Date(Date.now() - 60 * 60_000)))).then((r) => r.length),
      countSince: (since: Date) => rawDb.select({ id: schema.researchAudits.id }).from(schema.researchAudits)
        .where(and(eq(schema.researchAudits.organizationId, organizationId), gt(schema.researchAudits.createdAt, since))).then((r) => r.length),
      update: (auditId: string, set: Partial<Pick<typeof schema.researchAudits.$inferInsert, "error" | "platform" | "seoScore" | "aioScore" | "uiuxScore" | "brandScore" | "overallScore" | "layerWeights" | "pillarWeights" | "summary" | "scoreModel"> & { status: "queued" | "running" | "in_review" | "failed" }>) => {
        if ((set.status as string | undefined) === "released") throw new Error("release_forbidden"); // release goes through research-release.ts only
        const { status, error, platform, seoScore, aioScore, uiuxScore, brandScore, overallScore, layerWeights, pillarWeights, summary, scoreModel } = set;
        const allowed = Object.fromEntries(Object.entries({ status, error, platform, seoScore, aioScore, uiuxScore, brandScore, overallScore, layerWeights, pillarWeights, summary, scoreModel }).filter(([, v]) => v !== undefined));
        return rawDb.update(schema.researchAudits).set(allowed).where(and(eq(schema.researchAudits.id, auditId), eq(schema.researchAudits.organizationId, organizationId))).returning({ id: schema.researchAudits.id }).then((r) => r[0] ?? null);
      },
      addFindings: async (auditId: string, rows: Omit<typeof schema.researchFindings.$inferInsert, "id" | "auditId" | "organizationId">[]) => {
        const own = await rawDb.select({ id: schema.researchAudits.id }).from(schema.researchAudits)
          .where(and(eq(schema.researchAudits.id, auditId), eq(schema.researchAudits.organizationId, organizationId)));
        if (!own[0]) throw new Error("audit_not_found");
        if (rows.length === 0) return 0;
        await rawDb.insert(schema.researchFindings).values(rows.map((r) => ({ ...r, auditId, organizationId })));
        return rows.length;
      },
      findings: (auditId: string) => rawDb.select().from(schema.researchFindings)
        .where(and(eq(schema.researchFindings.auditId, auditId), eq(schema.researchFindings.organizationId, organizationId))),
      // Only a released audit's findings ever reach the organization.
      releasedFindings: async (auditId: string) => {
        const released = await rawDb.select({ id: schema.researchAudits.id }).from(schema.researchAudits)
          .where(and(eq(schema.researchAudits.id, auditId), eq(schema.researchAudits.organizationId, organizationId), eq(schema.researchAudits.status, "released"), isNotNull(schema.researchAudits.releasedAt)));
        if (!released[0]) return null;
        return rawDb.select().from(schema.researchFindings)
          .where(and(eq(schema.researchFindings.auditId, auditId), eq(schema.researchFindings.organizationId, organizationId)));
      },
    },
  };
}

export type ScopedDb = ReturnType<typeof scopedDb>;
