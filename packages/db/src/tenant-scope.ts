import { sql, and, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, ne } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { rawDb, schema } from "./client.js";
import { planInForce } from "./plan-term.js";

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

// Email campaigns and posts have separate monthly limits (plan_configs).
function counterFilter(counter: "posts" | "email_campaigns") {
  return counter === "email_campaigns" ? eq(schema.contentAssets.kind, "email_campaign") : ne(schema.contentAssets.kind, "email_campaign");
}

// Everything about a brand file except its bytes.
const brandFileInfo = { id: schema.brandFiles.id, kind: schema.brandFiles.kind, name: schema.brandFiles.name, mime: schema.brandFiles.mime, people: schema.brandFiles.people, createdAt: schema.brandFiles.createdAt };

// A report takes at most 8 minutes, so one still unfinished after 30 was interrupted (the worker restarted
// mid-job). Ending it lets the customer try again, and failed reports do not count towards the plan.
const failInterruptedReports = (db: Pick<typeof rawDb, "update">, organizationId: string) =>
  db.update(schema.reports)
    .set({ status: "failed", error: "This report was interrupted before it finished. It does not count towards your plan. Create it again.", finishedAt: new Date() })
    .where(and(eq(schema.reports.organizationId, organizationId), inArray(schema.reports.status, ["queued", "running"]), lte(schema.reports.createdAt, new Date(Date.now() - 30 * 60_000))));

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
          .then((rows) => (rows[0] ? planInForce(rows[0]) : null)),
    },

    // Drafts of approved email campaigns created in the NGO's own email tool.
    emailCampaignHandoffs: {
      // Reserves this version's one draft before the provider is called, under the organization lock.
      // "done": it exists. "wait": an attempt started moments ago. "check": an earlier attempt never
      // confirmed, so look for its draft first. "create": nothing has been tried yet.
      claim: (key: { contentAssetId: string; revision: number; provider: string; createdBy: string }, waitMs: number) => rawDb.transaction(async (tx) => {
        await tx.select({ id: schema.organizations.id }).from(schema.organizations).where(eq(schema.organizations.id, organizationId)).for("update");
        const [existing] = await tx.select().from(schema.emailCampaignHandoffs).where(and(eq(schema.emailCampaignHandoffs.organizationId, organizationId), eq(schema.emailCampaignHandoffs.contentAssetId, key.contentAssetId), eq(schema.emailCampaignHandoffs.revision, key.revision), eq(schema.emailCampaignHandoffs.provider, key.provider)));
        if (!existing) {
          const [handoff] = await tx.insert(schema.emailCampaignHandoffs).values({ ...key, organizationId }).returning();
          return { state: "create" as const, handoff: handoff! };
        }
        if (existing.externalId) return { state: "done" as const, handoff: existing };
        if (existing.attemptedAt.getTime() > Date.now() - waitMs) return { state: "wait" as const, handoff: existing };
        await tx.update(schema.emailCampaignHandoffs).set({ attemptedAt: new Date() }).where(and(eq(schema.emailCampaignHandoffs.organizationId, organizationId), eq(schema.emailCampaignHandoffs.id, existing.id)));
        return { state: "check" as const, handoff: existing };
      }),
      confirm: (handoffId: string, externalId: string) => rawDb.update(schema.emailCampaignHandoffs).set({ externalId })
        .where(and(eq(schema.emailCampaignHandoffs.organizationId, organizationId), eq(schema.emailCampaignHandoffs.id, handoffId))),
      // Only after the provider clearly created nothing.
      release: (handoffId: string) => rawDb.delete(schema.emailCampaignHandoffs)
        .where(and(eq(schema.emailCampaignHandoffs.organizationId, organizationId), eq(schema.emailCampaignHandoffs.id, handoffId), isNull(schema.emailCampaignHandoffs.externalId))),
      countBetween: (from: Date, to: Date) => rawDb.select({ id: schema.emailCampaignHandoffs.id }).from(schema.emailCampaignHandoffs)
        .where(and(eq(schema.emailCampaignHandoffs.organizationId, organizationId), isNotNull(schema.emailCampaignHandoffs.externalId), gte(schema.emailCampaignHandoffs.createdAt, from), lt(schema.emailCampaignHandoffs.createdAt, to))).then((r) => r.length),
      listForAsset: (contentAssetId: string) => rawDb.select().from(schema.emailCampaignHandoffs)
        .where(and(eq(schema.emailCampaignHandoffs.organizationId, organizationId), eq(schema.emailCampaignHandoffs.contentAssetId, contentAssetId), isNotNull(schema.emailCampaignHandoffs.externalId)))
        .orderBy(desc(schema.emailCampaignHandoffs.createdAt)),
    },

    organizationProfile: {
      // The one profile field the worker's login may read.
      websiteUrl: () => rawDb.select({ websiteUrl: schema.organizationProfiles.websiteUrl }).from(schema.organizationProfiles)
        .where(eq(schema.organizationProfiles.organizationId, organizationId)).then((r) => r[0]?.websiteUrl ?? null),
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
      create: (input: { url: string; score: number; runAt: Date; checks: { checkId: string; weight: number; passed: boolean; detail: string }[]; funderTrust?: { id: string; passed: boolean; detail: string }[] }) =>
        rawDb.transaction(async (tx) => {
          const [audit] = await tx.insert(schema.audits).values({ organizationId, url: input.url, score: input.score, runAt: input.runAt, funderTrust: input.funderTrust ?? null }).returning();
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
      // Deletes the stored (encrypted) credentials outright; change history in remediation_logs is kept.
      remove: (provider: string) =>
        rawDb.delete(schema.platformConnections).where(and(eq(schema.platformConnections.provider, provider), eq(schema.platformConnections.organizationId, organizationId)))
          .returning({ id: schema.platformConnections.id }).then((r) => r[0] ?? null),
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

    // ---- Slice 5 ----
    brandKit: {
      get: () => rawDb.select().from(schema.brandKits).where(eq(schema.brandKits.organizationId, organizationId)).then((r) => r[0] ?? null),
      upsert: (data: { voice: string; tokens?: unknown }) =>
        rawDb.insert(schema.brandKits).values({ organizationId, voice: data.voice, tokens: data.tokens ?? null })
          .onConflictDoUpdate({ target: schema.brandKits.organizationId, set: { voice: data.voice, ...(data.tokens === undefined ? {} : { tokens: data.tokens }), updatedAt: new Date() } }).returning().then((r) => r[0]!),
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
    media: {
      list: () => rawDb.select().from(schema.mediaJobs).where(eq(schema.mediaJobs.organizationId, organizationId)).orderBy(desc(schema.mediaJobs.createdAt)).limit(50),
      get: (id: string) => rawDb.select().from(schema.mediaJobs).where(and(eq(schema.mediaJobs.organizationId, organizationId), eq(schema.mediaJobs.id, id))).then(rows => rows[0]),
      create: (values: Pick<typeof schema.mediaJobs.$inferInsert, "assetId" | "assetRevision" | "title" | "format" | "pages">) => rawDb.insert(schema.mediaJobs).values({ ...values, organizationId }).returning().then(rows => rows[0]!),
      update: (id: string, status: string, error: string | null = null) => rawDb.update(schema.mediaJobs).set({status, error}).where(and(eq(schema.mediaJobs.organizationId, organizationId), eq(schema.mediaJobs.id, id))),
    },
    // ---- Design studio (ADR-0008) ----
    brandFiles: {
      // Never selects the bytes: lists stay small.
      list: () => rawDb.select(brandFileInfo).from(schema.brandFiles)
        .where(and(eq(schema.brandFiles.organizationId, organizationId), isNull(schema.brandFiles.deletedAt), isNotNull(schema.brandFiles.data))).orderBy(desc(schema.brandFiles.createdAt)),
      get: (fileId: string) => rawDb.select().from(schema.brandFiles)
        .where(and(eq(schema.brandFiles.organizationId, organizationId), eq(schema.brandFiles.id, fileId), isNull(schema.brandFiles.deletedAt), isNotNull(schema.brandFiles.data))).then((r) => r[0] ?? null),
      // Counts and inserts under the organization lock, so parallel uploads cannot pass the limit.
      create: (data: Omit<typeof schema.brandFiles.$inferInsert, "organizationId" | "id" | "createdAt" | "deletedAt">, limit: number) => rawDb.transaction(async (tx) => {
        await tx.select({ id: schema.organizations.id }).from(schema.organizations).where(eq(schema.organizations.id, organizationId)).for("update");
        const rows = await tx.select({ id: schema.brandFiles.id }).from(schema.brandFiles).where(and(eq(schema.brandFiles.organizationId, organizationId), isNull(schema.brandFiles.deletedAt)));
        if (rows.length >= limit) return null;
        return tx.insert(schema.brandFiles).values({ ...data, organizationId }).returning(brandFileInfo).then((r) => r[0]!);
      }),
      countAiSince: (since: Date) => rawDb.select({ id: schema.brandFiles.id }).from(schema.brandFiles)
        .where(and(eq(schema.brandFiles.organizationId, organizationId), eq(schema.brandFiles.kind, "ai_picture"), gte(schema.brandFiles.createdAt, since))).then((r) => r.length),
      // Takes one of the month's AI pictures before the paid call. A failed call releases it.
      reserveAi: (name: string, createdBy: string, limit: number, since: Date) => rawDb.transaction(async (tx) => {
        await tx.select({ id: schema.organizations.id }).from(schema.organizations).where(eq(schema.organizations.id, organizationId)).for("update");
        const rows = await tx.select({ id: schema.brandFiles.id }).from(schema.brandFiles).where(and(eq(schema.brandFiles.organizationId, organizationId), eq(schema.brandFiles.kind, "ai_picture"), gte(schema.brandFiles.createdAt, since)));
        if (rows.length >= limit) return null;
        return tx.insert(schema.brandFiles).values({ organizationId, kind: "ai_picture", name, mime: "image/jpeg", createdBy }).returning(brandFileInfo).then((r) => r[0]!);
      }),
      fillAi: (fileId: string, data: Buffer) => rawDb.update(schema.brandFiles).set({ data })
        .where(and(eq(schema.brandFiles.organizationId, organizationId), eq(schema.brandFiles.id, fileId), eq(schema.brandFiles.kind, "ai_picture"))).returning(brandFileInfo).then((r) => r[0] ?? null),
      releaseAi: (fileId: string) => rawDb.delete(schema.brandFiles)
        .where(and(eq(schema.brandFiles.organizationId, organizationId), eq(schema.brandFiles.id, fileId), eq(schema.brandFiles.kind, "ai_picture"), isNull(schema.brandFiles.data))),
      remove: (fileId: string) => rawDb.update(schema.brandFiles).set({ data: null, people: [], name: "Removed", deletedAt: new Date() })
        .where(and(eq(schema.brandFiles.organizationId, organizationId), eq(schema.brandFiles.id, fileId), isNull(schema.brandFiles.deletedAt))).returning({ id: schema.brandFiles.id }).then((r) => r[0] ?? null),
    },
    studio: {
      list: () => rawDb.select({ design: schema.studioDesigns, asset: schema.contentAssets }).from(schema.studioDesigns)
        .innerJoin(schema.contentAssets, and(eq(schema.contentAssets.id, schema.studioDesigns.contentAssetId), eq(schema.contentAssets.organizationId, organizationId)))
        .where(eq(schema.studioDesigns.organizationId, organizationId)).orderBy(desc(schema.contentAssets.createdAt)),
      get: (designId: string) => rawDb.select({ design: schema.studioDesigns, asset: schema.contentAssets }).from(schema.studioDesigns)
        .innerJoin(schema.contentAssets, and(eq(schema.contentAssets.id, schema.studioDesigns.contentAssetId), eq(schema.contentAssets.organizationId, organizationId)))
        .where(and(eq(schema.studioDesigns.organizationId, organizationId), eq(schema.studioDesigns.id, designId))).then((r) => r[0] ?? null),
      forAsset: (assetId: string) => rawDb.select().from(schema.studioDesigns)
        .where(and(eq(schema.studioDesigns.organizationId, organizationId), eq(schema.studioDesigns.contentAssetId, assetId))).then((r) => r[0] ?? null),
      // A design is one post: same monthly counter and lock as contentAssets.createWithinAllowance.
      create: (asset: Omit<typeof schema.contentAssets.$inferInsert, "organizationId" | "id" | "createdAt">, design: Pick<typeof schema.studioDesigns.$inferInsert, "format" | "slides">, allowance: number, since: Date) => rawDb.transaction(async (tx) => {
        await tx.select({ id: schema.organizations.id }).from(schema.organizations).where(eq(schema.organizations.id, organizationId)).for("update");
        const rows = await tx.select({ id: schema.contentAssets.id }).from(schema.contentAssets).where(and(eq(schema.contentAssets.organizationId, organizationId), gte(schema.contentAssets.createdAt, since), counterFilter("posts")));
        if (rows.length >= allowance) return null;
        const [saved] = await tx.insert(schema.contentAssets).values({ ...asset, organizationId }).returning();
        const [row] = await tx.insert(schema.studioDesigns).values({ ...design, contentAssetId: saved!.id, organizationId }).returning();
        return { design: row!, asset: saved! };
      }),
      // Words and slides change together, on one revision, and any change needs approval again.
      edit: (designId: string, assetId: string, revision: number, data: { title: string; body: string; slides: (typeof schema.studioDesigns.$inferInsert)["slides"] }) => rawDb.transaction(async (tx) => {
        const [asset] = await tx.update(schema.contentAssets).set({ title: data.title, body: data.body, revision: revision + 1, status: "draft" })
          .where(and(eq(schema.contentAssets.organizationId, organizationId), eq(schema.contentAssets.id, assetId), eq(schema.contentAssets.revision, revision))).returning();
        if (!asset) return null;
        const [design] = await tx.update(schema.studioDesigns).set({ slides: data.slides, approvedBrand: null, updatedAt: new Date() })
          .where(and(eq(schema.studioDesigns.organizationId, organizationId), eq(schema.studioDesigns.id, designId), eq(schema.studioDesigns.contentAssetId, assetId))).returning();
        if (!design) throw new CrossTenantAccessError("design does not belong to this draft");
        return { design, asset };
      }),
      approve: (designId: string, assetId: string, revision: number, look: NonNullable<(typeof schema.studioDesigns.$inferInsert)["approvedBrand"]>) => rawDb.transaction(async (tx) => {
        const [asset] = await tx.update(schema.contentAssets).set({ status: "approved" })
          .where(and(eq(schema.contentAssets.organizationId, organizationId), eq(schema.contentAssets.id, assetId), eq(schema.contentAssets.revision, revision), eq(schema.contentAssets.status, "draft"))).returning();
        if (!asset) return null;
        const [design] = await tx.update(schema.studioDesigns).set({ approvedBrand: look })
          .where(and(eq(schema.studioDesigns.organizationId, organizationId), eq(schema.studioDesigns.id, designId), eq(schema.studioDesigns.contentAssetId, assetId))).returning();
        if (!design) throw new CrossTenantAccessError("design does not belong to this draft");
        return { design, asset };
      }),
    },
    contentAssets: {
      // `allowance` is the monthly limit for the counter this asset belongs to: email campaigns
      // ("email_campaign") and posts (every other kind) are counted separately.
      createWithinAllowance: (data: Omit<typeof schema.contentAssets.$inferInsert, "organizationId" | "id" | "createdAt">, allowance: number | null, since: Date) => rawDb.transaction(async (tx) => {
        await tx.select({ id: schema.organizations.id }).from(schema.organizations).where(eq(schema.organizations.id, organizationId)).for("update");
        const rows = await tx.select({ id: schema.contentAssets.id }).from(schema.contentAssets).where(and(eq(schema.contentAssets.organizationId, organizationId), gte(schema.contentAssets.createdAt, since), counterFilter(data.kind === "email_campaign" ? "email_campaigns" : "posts")));
        if (allowance !== null && rows.length >= allowance) return null;
        return tx.insert(schema.contentAssets).values({ ...data, organizationId }).returning().then((r) => r[0]!);
      }),
      edit: (assetId: string, revision: number, data: Pick<typeof schema.contentAssets.$inferInsert, "title" | "body" | "beneficiaryRefs" | "facts">) => rawDb.update(schema.contentAssets)
        .set({ ...data, revision: revision + 1, status: "draft" }).where(and(eq(schema.contentAssets.id, assetId), eq(schema.contentAssets.organizationId, organizationId), eq(schema.contentAssets.revision, revision))).returning().then((r) => r[0] ?? null),
      transition: (assetId: string, revision: number, from: string[], status: string) => rawDb.update(schema.contentAssets).set({ status })
        .where(and(eq(schema.contentAssets.id, assetId), eq(schema.contentAssets.organizationId, organizationId), eq(schema.contentAssets.revision, revision), inArray(schema.contentAssets.status, from))).returning().then((r) => r[0] ?? null),
      create: (data: Omit<typeof schema.contentAssets.$inferInsert, "organizationId" | "id" | "createdAt">) =>
        rawDb.insert(schema.contentAssets).values({ ...data, organizationId }).returning().then((r) => r[0]!),
      findById: (assetId: string) =>
        rawDb.select().from(schema.contentAssets).where(and(eq(schema.contentAssets.id, assetId), eq(schema.contentAssets.organizationId, organizationId))).then((r) => r[0] ?? null),
      list: () => rawDb.select().from(schema.contentAssets).where(eq(schema.contentAssets.organizationId, organizationId)).orderBy(desc(schema.contentAssets.createdAt)),
      countSince: (since: Date, counter: "posts" | "email_campaigns" = "posts") => rawDb.select({ id: schema.contentAssets.id }).from(schema.contentAssets)
        .where(and(eq(schema.contentAssets.organizationId, organizationId), gte(schema.contentAssets.createdAt, since), counterFilter(counter))).then((r) => r.length),
      countWithStatus: (status: string) => rawDb.select({ id: schema.contentAssets.id }).from(schema.contentAssets)
        .where(and(eq(schema.contentAssets.organizationId, organizationId), eq(schema.contentAssets.status, status))).then((r) => r.length),
      setStatus: (assetId: string, status: string) =>
        rawDb.update(schema.contentAssets).set({ status }).where(and(eq(schema.contentAssets.id, assetId), eq(schema.contentAssets.organizationId, organizationId))).returning().then((r) => r[0] ?? null),
    },

    // Write (chat-style drafting): the chat history and the per-draft change count.
    writeMessages: {
      add: (data: { contentAssetId: string | null; role: "user" | "assistant"; kind: "message" | "change"; text: string; createdBy: string }) =>
        rawDb.insert(schema.writeMessages).values({ ...data, organizationId }).returning().then((r) => r[0]!),
      recent: (limit = 50) => rawDb.select().from(schema.writeMessages).where(eq(schema.writeMessages.organizationId, organizationId))
        .orderBy(desc(schema.writeMessages.createdAt)).limit(limit).then((rows) => rows.reverse()),
      countChanges: (assetId: string) => rawDb.select({ id: schema.writeMessages.id }).from(schema.writeMessages)
        .where(and(eq(schema.writeMessages.organizationId, organizationId), eq(schema.writeMessages.contentAssetId, assetId), eq(schema.writeMessages.kind, "change"), eq(schema.writeMessages.role, "user"))).then((r) => r.length),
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
    // Self-serve payments. Writes happen only in apps/api/src/lib/billing.ts (inside the payment
    // transaction); org-facing reads go through here and always filter by organizationId.
    payments: {
      list: () => rawDb.select({ id: schema.payments.id, status: schema.payments.status, totalPaise: schema.payments.totalPaise, invoiceNumber: schema.payments.invoiceNumber,
        livemode: schema.payments.livemode, paidAt: schema.payments.paidAt, createdAt: schema.payments.createdAt, planRequestId: schema.payments.planRequestId })
        .from(schema.payments).where(eq(schema.payments.organizationId, organizationId)).orderBy(desc(schema.payments.createdAt)).limit(50),
      findById: (paymentId: string) => rawDb.select().from(schema.payments)
        .where(and(eq(schema.payments.id, paymentId), eq(schema.payments.organizationId, organizationId))).then((r) => r[0] ?? null),
      findByOrderId: (orderId: string) => rawDb.select().from(schema.payments)
        .where(and(eq(schema.payments.providerOrderId, orderId), eq(schema.payments.organizationId, organizationId))).then((r) => r[0] ?? null),
    },
    reports: {
      // What counts towards a plan's total: every report that did not fail.
      countUsed: () => rawDb.select({ id: schema.reports.id }).from(schema.reports)
        .where(and(eq(schema.reports.organizationId, organizationId), ne(schema.reports.status, "failed"))).then((r) => r.length),
      admit: (data: { siteUrl: string; createdBy: string }, dailyLimit: number, totalLimit: number | null = null) => rawDb.transaction(async (tx) => {
        await tx.select({ id: schema.organizations.id }).from(schema.organizations).where(eq(schema.organizations.id, organizationId)).for("update");
        await failInterruptedReports(tx, organizationId); // otherwise they would use up the plan's allowance
        const rows = await tx.select({ status: schema.reports.status, createdAt: schema.reports.createdAt }).from(schema.reports)
          .where(and(eq(schema.reports.organizationId, organizationId), gt(schema.reports.createdAt, new Date(Date.now() - 86_400_000))));
        if (rows.some((r) => ["queued", "running"].includes(r.status) && r.createdAt.getTime() > Date.now() - 15 * 60_000)) return { error: "report_in_progress" } as const;
        if (rows.length >= dailyLimit) return { error: "daily_limit" } as const;
        if (totalLimit !== null) {
          // Lifetime allowance (Starter): every report that did not fail counts, under the same organization lock.
          const used = await tx.select({ id: schema.reports.id }).from(schema.reports)
            .where(and(eq(schema.reports.organizationId, organizationId), ne(schema.reports.status, "failed")));
          if (used.length >= totalLimit) return { error: "plan_report_limit" } as const;
        }
        const [report] = await tx.insert(schema.reports).values({ ...data, organizationId }).returning({ id: schema.reports.id, status: schema.reports.status, siteUrl: schema.reports.siteUrl, createdAt: schema.reports.createdAt });
        return { report: report! };
      }),
      create: (data: { siteUrl: string; createdBy: string }) =>
        rawDb.insert(schema.reports).values({ ...data, organizationId }).returning({ id: schema.reports.id, status: schema.reports.status, siteUrl: schema.reports.siteUrl, createdAt: schema.reports.createdAt }).then((r) => r[0]!),
      // Listing never loads the heavy html/pdf columns.
      list: async () => {
        await failInterruptedReports(rawDb, organizationId);
        return rawDb.select({ id: schema.reports.id, siteUrl: schema.reports.siteUrl, status: schema.reports.status, error: schema.reports.error, summary: schema.reports.summary, createdAt: schema.reports.createdAt, finishedAt: schema.reports.finishedAt })
          .from(schema.reports).where(eq(schema.reports.organizationId, organizationId)).orderBy(desc(schema.reports.createdAt)).limit(50);
      },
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
      update: (auditId: string, set: Partial<Pick<typeof schema.researchAudits.$inferInsert, "error" | "platform" | "seoScore" | "aioScore" | "uiuxScore" | "brandScore" | "overallScore" | "layerWeights" | "pillarWeights" | "summary"> & { status: "queued" | "running" | "in_review" | "failed" }>) => {
        if ((set.status as string | undefined) === "released") throw new Error("release_forbidden"); // release goes through research-release.ts only
        const { status, error, platform, seoScore, aioScore, uiuxScore, brandScore, overallScore, layerWeights, pillarWeights, summary } = set;
        const allowed = Object.fromEntries(Object.entries({ status, error, platform, seoScore, aioScore, uiuxScore, brandScore, overallScore, layerWeights, pillarWeights, summary }).filter(([, v]) => v !== undefined));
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

    // ---- Add-ons, impact and donor reporting (build plan 2026-12-19). Every lookup by a caller-supplied
    // id filters by that id AND organizationId; child rows check their parent belongs to this organization.
    addons: {
      withDatabaseTime: () => rawDb.select({ addon: schema.organizationAddons.addon, activeFrom: schema.organizationAddons.activeFrom, expiresAt: schema.organizationAddons.expiresAt, checkedAt: sql<string>`now()`.mapWith((value: string) => new Date(value)) })
        .from(schema.organizationAddons).where(eq(schema.organizationAddons.organizationId, organizationId)),
      list: () => rawDb.select({ addon: schema.organizationAddons.addon, activeFrom: schema.organizationAddons.activeFrom, expiresAt: schema.organizationAddons.expiresAt })
        .from(schema.organizationAddons).where(eq(schema.organizationAddons.organizationId, organizationId)),
    },
    impact: {
      programs: {
        list: (includeArchived = false) => rawDb.select().from(schema.impactPrograms)
          .where(includeArchived ? eq(schema.impactPrograms.organizationId, organizationId) : and(eq(schema.impactPrograms.organizationId, organizationId), isNull(schema.impactPrograms.archivedAt)))
          .orderBy(schema.impactPrograms.createdAt),
        get: (programId: string) => rawDb.select().from(schema.impactPrograms)
          .where(and(eq(schema.impactPrograms.id, programId), eq(schema.impactPrograms.organizationId, organizationId))).then((r) => r[0] ?? null),
        count: () => rawDb.select({ id: schema.impactPrograms.id }).from(schema.impactPrograms)
          .where(and(eq(schema.impactPrograms.organizationId, organizationId), isNull(schema.impactPrograms.archivedAt))).then((r) => r.length),
        create: (data: { name: string; description: string | null; csrArea: string | null; createdBy: string }) =>
          rawDb.insert(schema.impactPrograms).values({ ...data, organizationId }).returning().then((r) => r[0]!),
        update: (programId: string, set: Partial<Pick<typeof schema.impactPrograms.$inferInsert, "name" | "description" | "csrArea" | "archivedAt">>) =>
          rawDb.update(schema.impactPrograms).set({ ...set, updatedAt: new Date() })
            .where(and(eq(schema.impactPrograms.id, programId), eq(schema.impactPrograms.organizationId, organizationId))).returning().then((r) => r[0] ?? null),
      },
      indicators: {
        list: (programIds?: string[]) => rawDb.select().from(schema.impactIndicators)
          .where(and(eq(schema.impactIndicators.organizationId, organizationId), isNull(schema.impactIndicators.archivedAt), ...(programIds ? [inArray(schema.impactIndicators.programId, programIds.length ? programIds : ["-"])] : [])))
          .orderBy(schema.impactIndicators.createdAt),
        get: (indicatorId: string) => rawDb.select().from(schema.impactIndicators)
          .where(and(eq(schema.impactIndicators.id, indicatorId), eq(schema.impactIndicators.organizationId, organizationId))).then((r) => r[0] ?? null),
        countFor: (programId: string) => rawDb.select({ id: schema.impactIndicators.id }).from(schema.impactIndicators)
          .where(and(eq(schema.impactIndicators.programId, programId), eq(schema.impactIndicators.organizationId, organizationId), isNull(schema.impactIndicators.archivedAt))).then((r) => r.length),
        /** Null when the programme is not this organization's (or is archived). */
        create: async (data: { programId: string; name: string; kind: string; unit: string; target: string | null; measurementMethod: string | null }) => {
          const [own] = await rawDb.select({ id: schema.impactPrograms.id }).from(schema.impactPrograms)
            .where(and(eq(schema.impactPrograms.id, data.programId), eq(schema.impactPrograms.organizationId, organizationId), isNull(schema.impactPrograms.archivedAt)));
          if (!own) return null;
          return rawDb.insert(schema.impactIndicators).values({ ...data, organizationId }).returning().then((r) => r[0]!);
        },
        update: (indicatorId: string, set: Partial<Pick<typeof schema.impactIndicators.$inferInsert, "name" | "target" | "measurementMethod" | "archivedAt">>) =>
          rawDb.update(schema.impactIndicators).set(set)
            .where(and(eq(schema.impactIndicators.id, indicatorId), eq(schema.impactIndicators.organizationId, organizationId))).returning().then((r) => r[0] ?? null),
      },
      results: {
        list: (fromMonth: string, toMonth: string) => rawDb.select().from(schema.impactResults)
          .where(and(eq(schema.impactResults.organizationId, organizationId), gte(schema.impactResults.month, fromMonth), lte(schema.impactResults.month, toMonth))),
        get: (resultId: string) => rawDb.select().from(schema.impactResults)
          .where(and(eq(schema.impactResults.id, resultId), eq(schema.impactResults.organizationId, organizationId))).then((r) => r[0] ?? null),
        /** One value per indicator and month. Saving again replaces the value and clears its review. Null when the indicator is not this organization's. */
        save: async (data: { indicatorId: string; month: string; value: string; sourceLabel: string; note: string | null; enteredBy: string }) => {
          const [own] = await rawDb.select({ id: schema.impactIndicators.id }).from(schema.impactIndicators)
            .where(and(eq(schema.impactIndicators.id, data.indicatorId), eq(schema.impactIndicators.organizationId, organizationId), isNull(schema.impactIndicators.archivedAt)));
          if (!own) return null;
          return rawDb.insert(schema.impactResults).values({ ...data, organizationId })
            .onConflictDoUpdate({
              target: [schema.impactResults.indicatorId, schema.impactResults.month],
              set: { value: data.value, sourceLabel: data.sourceLabel, note: data.note, enteredBy: data.enteredBy, reviewedBy: null, reviewedAt: null, updatedAt: new Date() },
              setWhere: eq(schema.impactResults.organizationId, organizationId),
            })
            .returning().then((r) => r[0] ?? null);
        },
        review: (resultId: string, userId: string) => rawDb.update(schema.impactResults).set({ reviewedBy: userId, reviewedAt: new Date() })
          .where(and(eq(schema.impactResults.id, resultId), eq(schema.impactResults.organizationId, organizationId))).returning().then((r) => r[0] ?? null),
        remove: (resultId: string) => rawDb.delete(schema.impactResults)
          .where(and(eq(schema.impactResults.id, resultId), eq(schema.impactResults.organizationId, organizationId))).returning({ id: schema.impactResults.id }).then((r) => r[0] ?? null),
      },
      reports: {
        create: (data: { kind: string; template: string; periodFrom: string; periodTo: string; params: unknown; snapshot: unknown; createdBy: string }) =>
          rawDb.insert(schema.impactReports).values({ ...data, organizationId })
            .returning({ id: schema.impactReports.id, kind: schema.impactReports.kind, template: schema.impactReports.template, periodFrom: schema.impactReports.periodFrom, periodTo: schema.impactReports.periodTo, status: schema.impactReports.status, createdAt: schema.impactReports.createdAt })
            .then((r) => r[0]!),
        list: () => rawDb.select({ id: schema.impactReports.id, kind: schema.impactReports.kind, template: schema.impactReports.template, periodFrom: schema.impactReports.periodFrom, periodTo: schema.impactReports.periodTo, status: schema.impactReports.status, error: schema.impactReports.error, createdAt: schema.impactReports.createdAt, finishedAt: schema.impactReports.finishedAt })
          .from(schema.impactReports).where(eq(schema.impactReports.organizationId, organizationId)).orderBy(desc(schema.impactReports.createdAt)).limit(50),
        /** Full row for the worker (snapshot included), never the PDF bytes. */
        findById: (reportId: string) => rawDb.select({ id: schema.impactReports.id, kind: schema.impactReports.kind, template: schema.impactReports.template, periodFrom: schema.impactReports.periodFrom, periodTo: schema.impactReports.periodTo, params: schema.impactReports.params, snapshot: schema.impactReports.snapshot, status: schema.impactReports.status, error: schema.impactReports.error, createdAt: schema.impactReports.createdAt, finishedAt: schema.impactReports.finishedAt })
          .from(schema.impactReports).where(and(eq(schema.impactReports.id, reportId), eq(schema.impactReports.organizationId, organizationId))).then((r) => r[0] ?? null),
        html: (reportId: string) => rawDb.select({ html: schema.impactReports.html }).from(schema.impactReports)
          .where(and(eq(schema.impactReports.id, reportId), eq(schema.impactReports.organizationId, organizationId), eq(schema.impactReports.status, "done"))).then((r) => r[0]?.html ?? null),
        pdf: (reportId: string) => rawDb.select({ pdf: schema.impactReports.pdf, kind: schema.impactReports.kind, periodTo: schema.impactReports.periodTo }).from(schema.impactReports)
          .where(and(eq(schema.impactReports.id, reportId), eq(schema.impactReports.organizationId, organizationId), eq(schema.impactReports.status, "done"))).then((r) => r[0] ?? null),
        activeCount: () => rawDb.select({ id: schema.impactReports.id }).from(schema.impactReports)
          .where(and(eq(schema.impactReports.organizationId, organizationId), inArray(schema.impactReports.status, ["queued", "running"]), gt(schema.impactReports.createdAt, new Date(Date.now() - 15 * 60_000)))).then((r) => r.length),
        countSince: (since: Date) => rawDb.select({ id: schema.impactReports.id }).from(schema.impactReports)
          .where(and(eq(schema.impactReports.organizationId, organizationId), gt(schema.impactReports.createdAt, since))).then((r) => r.length),
        update: (reportId: string, set: Partial<Pick<typeof schema.impactReports.$inferInsert, "status" | "error" | "html" | "pdf" | "finishedAt">>) =>
          rawDb.update(schema.impactReports).set(set).where(and(eq(schema.impactReports.id, reportId), eq(schema.impactReports.organizationId, organizationId))).returning({ id: schema.impactReports.id }).then((r) => r[0] ?? null),
      },
    },
  };
}

export type ScopedDb = ReturnType<typeof scopedDb>;
