import {
  and,
  desc,
  eq,
  gt,
  gte,
  inArray,
  lt,
  ne,
  notExists,
  or,
  sql,
} from "drizzle-orm";
import { planInForce } from "./plan-term.js";
import { alias, type AnyPgColumn } from "drizzle-orm/pg-core";
import { rawDb } from "./client.js";
import * as s from "./schema.js";

/** One scoped transaction and the SAME organization lock used by normal quota admission.
 * Only this repository touches raw pack tables. No caller-selected tenant or actor override. */
export function withContentPacks<T>(
  organizationId: string,
  run: (repo: PackRepository) => Promise<T>,
): Promise<T> {
  if (!organizationId) throw new Error("Organization required");
  return rawDb.transaction(async (tx) => {
    await tx
      .select({ id: s.organizations.id })
      .from(s.organizations)
      .where(eq(s.organizations.id, organizationId))
      .for("update");
    return run(packRepository(tx, organizationId));
  });
}
type Transaction = Parameters<Parameters<typeof rawDb.transaction>[0]>[0];
function packRepository(tx: Transaction, organizationId: string) {
  const scope = (table: { organizationId: AnyPgColumn }) =>
    eq(table.organizationId, organizationId);
  return {
    organization: () =>
      tx
        .select()
        .from(s.organizations)
        .where(eq(s.organizations.id, organizationId))
        .then((r) => planInForce(r[0]!)),
    list: (after?: string) =>
      tx
        .select()
        .from(s.campaignGroups)
        .where(
          and(
            scope(s.campaignGroups),
            eq(s.campaignGroups.kind, "monthly_pack"),
            after ? gt(s.campaignGroups.id, after) : undefined,
          ),
        )
        .orderBy(s.campaignGroups.id)
        .limit(21),
    group: (id: string) =>
      tx
        .select()
        .from(s.campaignGroups)
        .where(
          and(
            scope(s.campaignGroups),
            eq(s.campaignGroups.id, id),
            eq(s.campaignGroups.kind, "monthly_pack"),
          ),
        )
        .then((r) => r[0]),
    items: (id: string) =>
      tx
        .select()
        .from(s.packDeliverables)
        .where(
          and(
            scope(s.packDeliverables),
            eq(s.packDeliverables.campaignGroupId, id),
          ),
        ),
    reviews: (id: string) =>
      tx
        .selectDistinctOn([s.packReviews.stage, s.packReviews.deliverableId])
        .from(s.packReviews)
        .where(and(scope(s.packReviews), eq(s.packReviews.campaignGroupId, id)))
        .orderBy(
          s.packReviews.stage,
          s.packReviews.deliverableId,
          desc(s.packReviews.createdAt),
          desc(s.packReviews.id),
        ),
    review: (id: string) =>
      tx
        .select()
        .from(s.packReviews)
        .where(and(scope(s.packReviews), eq(s.packReviews.id, id)))
        .then((r) => r[0]),
    artifacts: (ids: string[]) =>
      ids.length
        ? tx
            .selectDistinctOn([s.packArtifactVersions.deliverableId])
            .from(s.packArtifactVersions)
            .where(
              and(
                scope(s.packArtifactVersions),
                inArray(s.packArtifactVersions.deliverableId, ids),
              ),
            )
            .orderBy(
              s.packArtifactVersions.deliverableId,
              desc(s.packArtifactVersions.version),
            )
        : Promise.resolve([]),
    deliveries: (items: { id: string; materialReviewId: string | null }[]) => {
      if (!items.length) return Promise.resolve([]);
      const t = s.packDeliveryRecords,
        next = alias(t, "successor");
      const expected = sql`case ${sql.join(
        items.map(
          (i) =>
            sql`when ${t.deliverableId} = ${i.id} then ${i.materialReviewId}`,
        ),
        sql` `,
      )} else null end`;
      const successors = tx
        .select({ id: next.id })
        .from(next)
        .where(and(scope(next), eq(next.supersedesId, t.id)));
      return tx
        .select({
          deliverableId: t.deliverableId,
          hasRisk: sql<boolean>`bool_or(${t.materialReviewId} is distinct from (${expected}) or exists (select 1 from jsonb_array_elements_text(${t.eligibilityAtRecordTime}->'reasons') as blocker(reason) where reason <> 'Pack is archived.'))`,
        })
        .from(t)
        .where(
          and(
            scope(t),
            inArray(
              t.deliverableId,
              items.map((i) => i.id),
            ),
            notExists(successors),
          ),
        )
        .groupBy(t.deliverableId);
    },
    delivery: (id: string) =>
      tx
        .select()
        .from(s.packDeliveryRecords)
        .where(
          and(scope(s.packDeliveryRecords), eq(s.packDeliveryRecords.id, id)),
        )
        .then((r) => r[0]),
    deliverySuccessor: (id: string) =>
      tx
        .select({ id: s.packDeliveryRecords.id })
        .from(s.packDeliveryRecords)
        .where(
          and(
            scope(s.packDeliveryRecords),
            eq(s.packDeliveryRecords.supersedesId, id),
          ),
        )
        .limit(1)
        .then((r) => r[0]),
    initialDelivery: (itemId: string, reviewId: string) =>
      tx
        .select({ id: s.packDeliveryRecords.id })
        .from(s.packDeliveryRecords)
        .where(
          and(
            scope(s.packDeliveryRecords),
            eq(s.packDeliveryRecords.deliverableId, itemId),
            eq(s.packDeliveryRecords.materialReviewId, reviewId),
            sql`${s.packDeliveryRecords.supersedesId} is null`,
          ),
        )
        .limit(1)
        .then((r) => r[0]),
    historyIndex: (
      groupId: string,
      itemId: string,
      before?: { at: Date; id: string },
    ) => {
      // Match the precision returned to JavaScript so tied timestamps paginate exactly.
      const events = tx
        .select({
          id: s.packReviews.id,
          event: sql<string>`'review'`.as("event"),
          at: sql<Date>`date_trunc('milliseconds', ${s.packReviews.createdAt})`
            .mapWith(s.packReviews.createdAt)
            .as("at"),
        })
        .from(s.packReviews)
        .where(
          and(
            scope(s.packReviews),
            eq(s.packReviews.campaignGroupId, groupId),
            or(
              eq(s.packReviews.deliverableId, itemId),
              eq(s.packReviews.stage, "brief"),
            ),
          ),
        )
        .unionAll(
          tx
            .select({
              id: s.packArtifactVersions.id,
              event: sql<string>`'artifact'`.as("event"),
              at: sql<Date>`date_trunc('milliseconds', ${s.packArtifactVersions.createdAt})`
                .mapWith(s.packArtifactVersions.createdAt)
                .as("at"),
            })
            .from(s.packArtifactVersions)
            .where(
              and(
                scope(s.packArtifactVersions),
                eq(s.packArtifactVersions.deliverableId, itemId),
              ),
            ),
        )
        .unionAll(
          tx
            .select({
              id: s.packDeliveryRecords.id,
              event: sql<string>`'delivery'`.as("event"),
              at: sql<Date>`date_trunc('milliseconds', ${s.packDeliveryRecords.recordedAt})`
                .mapWith(s.packDeliveryRecords.recordedAt)
                .as("at"),
            })
            .from(s.packDeliveryRecords)
            .where(
              and(
                scope(s.packDeliveryRecords),
                eq(s.packDeliveryRecords.deliverableId, itemId),
              ),
            ),
        )
        .as("history");
      return tx
        .select()
        .from(events)
        .where(
          before
            ? or(
                lt(events.at, before.at),
                and(eq(events.at, before.at), lt(events.id, before.id)),
              )
            : undefined,
        )
        .orderBy(desc(events.at), desc(events.id))
        .limit(31);
    },
    historyReviews: (ids: string[]) =>
      ids.length
        ? tx
            .select()
            .from(s.packReviews)
            .where(and(scope(s.packReviews), inArray(s.packReviews.id, ids)))
        : Promise.resolve([]),
    historyArtifacts: (ids: string[]) =>
      ids.length
        ? tx
            .select()
            .from(s.packArtifactVersions)
            .where(
              and(
                scope(s.packArtifactVersions),
                inArray(s.packArtifactVersions.id, ids),
              ),
            )
        : Promise.resolve([]),
    historyDeliveries: (ids: string[]) =>
      ids.length
        ? tx
            .select()
            .from(s.packDeliveryRecords)
            .where(
              and(
                scope(s.packDeliveryRecords),
                inArray(s.packDeliveryRecords.id, ids),
              ),
            )
        : Promise.resolve([]),
    // Locks close copy-edit / consent-revocation races during an acceptance transaction.
    assets: (ids: string[]) =>
      ids.length
        ? tx
            .select()
            .from(s.contentAssets)
            .where(
              and(scope(s.contentAssets), inArray(s.contentAssets.id, ids)),
            )
            .for("update")
        : Promise.resolve([]),
    consents: () =>
      tx
        .select()
        .from(s.consentRecords)
        .where(scope(s.consentRecords))
        .for("share"),
    members: () =>
      tx
        .select({ userId: s.memberships.userId, role: s.memberships.role })
        .from(s.memberships)
        .where(scope(s.memberships)),
    brand: () =>
      tx
        .select()
        .from(s.brandKits)
        .where(scope(s.brandKits))
        .then((r) => r[0] ?? null),
    receipt: (operation: string, key: string) =>
      tx
        .select()
        .from(s.workflowRequestReceipts)
        .where(
          and(
            scope(s.workflowRequestReceipts),
            eq(s.workflowRequestReceipts.operation, operation),
            eq(s.workflowRequestReceipts.requestKeyHash, key),
          ),
        )
        .then((r) => r[0]),
    saveReceipt: (
      data: Omit<
        typeof s.workflowRequestReceipts.$inferInsert,
        "id" | "organizationId" | "createdAt"
      >,
    ) =>
      tx.insert(s.workflowRequestReceipts).values({ ...data, organizationId }),
    createGroup: (
      data: Omit<typeof s.campaignGroups.$inferInsert, "organizationId">,
    ) =>
      tx
        .insert(s.campaignGroups)
        .values({ ...data, organizationId })
        .returning()
        .then((r) => r[0]!),
    createItems: (
      data: Omit<typeof s.packDeliverables.$inferInsert, "organizationId">[],
    ) =>
      tx
        .insert(s.packDeliverables)
        .values(data.map((d) => ({ ...d, organizationId })))
        .returning(),
    updateGroup: (
      id: string,
      data: Partial<
        Pick<
          typeof s.campaignGroups.$inferInsert,
          | "name"
          | "objective"
          | "audience"
          | "brief"
          | "briefRevision"
          | "revision"
          | "lifecycle"
          | "deliveryMode"
        >
      >,
    ) =>
      tx
        .update(s.campaignGroups)
        .set({ ...data, updatedAt: new Date() })
        .where(and(scope(s.campaignGroups), eq(s.campaignGroups.id, id)))
        .returning()
        .then((r) => r[0]!),
    updateItem: (
      id: string,
      data: Partial<
        Pick<
          typeof s.packDeliverables.$inferInsert,
          | "sourceAssetId"
          | "quotedBeneficiaryRefs"
          | "assigneeUserId"
          | "dueDate"
          | "revision"
        >
      >,
    ) =>
      tx
        .update(s.packDeliverables)
        .set({ ...data, updatedAt: new Date() })
        .where(and(scope(s.packDeliverables), eq(s.packDeliverables.id, id)))
        .returning()
        .then((r) => r[0]!),
    approveAsset: (id: string) =>
      tx
        .update(s.contentAssets)
        .set({ status: "approved" })
        .where(and(scope(s.contentAssets), eq(s.contentAssets.id, id))),
    createAsset: async (
      data: Omit<
        typeof s.contentAssets.$inferInsert,
        "organizationId" | "id" | "createdAt"
      >,
      allowance: number | null,
      since: Date,
    ) => {
      const rows = await tx
        .select({ id: s.contentAssets.id })
        .from(s.contentAssets)
        .where(
          and(
            scope(s.contentAssets),
            gte(s.contentAssets.createdAt, since),
            data.kind === "email_campaign" ? eq(s.contentAssets.kind, "email_campaign") : ne(s.contentAssets.kind, "email_campaign"),
          ),
        );
      if (allowance !== null && rows.length >= allowance) return null;
      return tx
        .insert(s.contentAssets)
        .values({ ...data, organizationId })
        .returning()
        .then((r) => r[0]!);
    },
    createReview: (
      data: Omit<
        typeof s.packReviews.$inferInsert,
        "id" | "organizationId" | "createdAt"
      >,
    ) =>
      tx
        .insert(s.packReviews)
        .values({ ...data, organizationId, createdAt: sql`clock_timestamp()` })
        .returning()
        .then((r) => r[0]!),
    createArtifact: (
      data: Omit<
        typeof s.packArtifactVersions.$inferInsert,
        "id" | "organizationId" | "createdAt"
      >,
    ) =>
      tx
        .insert(s.packArtifactVersions)
        .values({ ...data, organizationId, createdAt: sql`clock_timestamp()` })
        .returning()
        .then((r) => r[0]!),
    createDelivery: (
      data: Omit<
        typeof s.packDeliveryRecords.$inferInsert,
        "id" | "organizationId" | "recordedAt"
      >,
    ) =>
      tx
        .insert(s.packDeliveryRecords)
        .values({ ...data, organizationId, recordedAt: sql`clock_timestamp()` })
        .returning()
        .then((r) => r[0]!),
  };
}
export type PackRepository = ReturnType<typeof packRepository>;
