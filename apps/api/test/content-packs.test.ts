import { beforeAll, afterAll, it, expect } from "vitest";
import { eq } from "drizzle-orm";
import { rawDb, pool, schema, scopedDb } from "@sector/db";
import { buildApp } from "../src/app.js";
import type { FastifyInstance } from "fastify";
let app: FastifyInstance,
  ip = 0;
const draft = {
  title: "Reading-circle update",
  body: "Our fictional programme held twelve sessions.",
  facts: ["Synthetic register: twelve sessions"],
  beneficiaryRefs: [],
  noBeneficiaryIdentified: true,
};
const brief = {
  objective: "Invite supporters to volunteer",
  audience: "Existing local supporters",
  language: "English",
  facts: [
    {
      text: "12 fictional sessions",
      source: "Synthetic register",
      from: "2026-12-01",
      to: "2026-12-15",
    },
  ],
  scope: {
    description: "Scripts only, one language, one revision round, by month end",
    outputs: {
      carousel_script: [{ role: "text", count: 1 }],
      reel_script: [
        { role: "video", count: 1 },
        { role: "caption", count: 1 },
        { role: "transcript", count: 1 },
      ],
      impact_story: [{ role: "text", count: 1 }],
      case_study: [{ role: "text", count: 1 }],
    },
  },
};
const file = {
  role: "text",
  filename: "approved-copy.txt",
  reportedMimeType: "text/plain",
  reportedSha256: "a".repeat(64),
  restrictedReference: "PRIVATE-OPERATOR-REFERENCE",
};
beforeAll(async () => {
  app = await buildApp({ logger: process.env.DEBUG_PACKS === "true" });
  await app.ready();
});
afterAll(async () => {
  delete process.env.CONTENT_PACK_PILOT_ORG_IDS;
  delete process.env.CONTENT_PACK_CONCIERGE_ORG_IDS;
  await pool.query("TRUNCATE organizations, users CASCADE");
  await app.close();
  await pool.end();
});
async function org(plan = "growth", pilot = true, concierge = true) {
  const r = await app.inject({
    method: "POST",
    url: "/auth/signup",
    remoteAddress: `192.0.2.${++ip}`,
    payload: {
      name: "Pack coordinator",
      email: `pack-${ip}@example.org`,
      password: "long-pilot-password",
      organizationName: `Pack NGO ${ip}`,
      acceptTerms: true,
    },
  });
  expect(r.statusCode).toBe(201);
  const id = r.json().organizationId as string;
  await rawDb
    .update(schema.organizations)
    .set({ plan })
    .where(eq(schema.organizations.id, id));
  if (pilot)
    process.env.CONTENT_PACK_PILOT_ORG_IDS = `${process.env.CONTENT_PACK_PILOT_ORG_IDS ?? ""},${id}`;
  if (concierge)
    process.env.CONTENT_PACK_CONCIERGE_ORG_IDS = `${process.env.CONTENT_PACK_CONCIERGE_ORG_IDS ?? ""},${id}`;
  const c = r.cookies.find((c) => c.name === "sector_session")!;
  await scopedDb(id).brandKit.upsert({
    voice: "Warm and factual. Only report the supplied aggregate evidence.",
    tokens: { primary: "#087a50" },
  });
  return {
    id,
    cookie: `${c.name}=${c.value}`,
    userId: r.json().userId as string,
  };
}
type Org = Awaited<ReturnType<typeof org>>;
const call = (
  a: Org,
  method: "GET" | "POST" | "PATCH",
  url: string,
  payload?: unknown,
  key = crypto.randomUUID(),
) =>
  app.inject({
    method,
    url,
    headers: { cookie: a.cookie, "idempotency-key": key },
    payload: payload as never,
  });
async function create(a: Org, deliveryMode = "scripts_only", key?: string) {
  const r = await call(
    a,
    "POST",
    "/content-packs",
    {
      name: "December supporter stories",
      period: "2026-12",
      templateKey: "seven_asset_v1",
      deliveryMode,
      brief,
    },
    key,
  );
  expect(r.statusCode, r.body).toBe(201);
  return r.json().id as string;
}
const detail = async (a: Org, id: string) =>
  (await call(a, "GET", `/content-packs/${id}`)).json();
async function prepare(a: Org, mode = "scripts_only", named = false) {
  const id = await create(a, mode),
    root = `/content-packs/${id}`;
  let p = await detail(a, id),
    item = p.items[0];
  expect(
    (
      await call(a, "POST", `${root}/brief-reviews`, {
        expectedRevision: p.revision,
        expectedBriefRevision: p.briefRevision,
        decision: "approved",
        attested: true,
      })
    ).statusCode,
  ).toBe(201);
  const result = await call(a, "POST", `${root}/items/${item.id}/draft`, {
    ...draft,
    expectedItemRevision: item.revision,
    ...(named
      ? { body: "Asha joined twelve sessions.", beneficiaryRefs: ["Asha"] }
      : {}),
  });
  expect(result.statusCode, result.body).toBe(201);
  if (named)
    await call(a, "POST", "/consents", {
      subjectName: "Asha",
      scope: "story",
      evidenceNote: "Synthetic story consent",
    });
  p = await detail(a, id);
  item = p.items[0];
  const path = `${root}/items/${item.id}`;
  const reviewBody = {
    expectedBriefRevision: p.briefRevision,
    expectedItemRevision: item.revision,
    expectedAssetRevision: item.asset.revision,
    decision: "approved",
    attested: true,
  };
  const review = await call(a, "POST", `${path}/copy-reviews`, reviewBody);
  expect(review.statusCode, review.body).toBe(201);
  return {
    id,
    root,
    path,
    itemId: item.id,
    review: review.json().id as string,
    reviewBody,
  };
}
it("creates exactly seven empty rows, consumes zero quota and receipts serialize concurrent retries", async () => {
  const a = await org(),
    key = crypto.randomUUID();
  const ids = await Promise.all([
    create(a, "scripts_only", key),
    create(a, "scripts_only", key),
  ]);
  expect(ids[0]).toBe(ids[1]);
  const p = await detail(a, ids[0]!);
  expect(p.items).toHaveLength(7);
  expect(new Set(p.items.map((i: { slotKey: string }) => i.slotKey)).size).toBe(
    7,
  );
  expect(
    p.items.every((i: { sourceAssetId: unknown }) => i.sourceAssetId === null),
  ).toBe(true);
  expect((await call(a, "GET", "/content")).json()).toHaveLength(0);
  const r = await call(
    a,
    "POST",
    "/content-packs",
    {
      name: "Changed input",
      period: "2026-12",
      templateKey: "seven_asset_v1",
      deliveryMode: "scripts_only",
      brief,
    },
    key,
  );
  expect(r.statusCode).toBe(409);
  expect(r.json().error).toBe("idempotency_conflict");
  expect((await call(a, "GET", "/content-packs")).json().entries).toHaveLength(
    1,
  );
});
it("gates all plans, per-org pilots, concierge flags and anonymous users", async () => {
  expect(
    (await app.inject({ method: "GET", url: "/content-packs" })).statusCode,
  ).toBe(401);
  for (const plan of ["free", "starter"]) {
    const a = await org(plan);
    const r = await call(a, "GET", "/content-packs");
    expect(r.statusCode).toBe(403);
    expect(r.json().error).toBe("plan_required");
  }
  for (const plan of ["growth", "pro", "max"]) {
    const a = await org(plan, false);
    const r = await call(a, "GET", "/content-packs");
    expect(r.json().error).toBe("pilot_required");
  }
  const a = await org("growth", true, false);
  expect(
    (
      await call(a, "POST", "/content-packs", {
        name: "No concierge entitlement",
        period: "2026-12",
        templateKey: "seven_asset_v1",
        deliveryMode: "concierge_rendered",
        brief,
      })
    ).json().error,
  ).toBe("concierge_required");
  const id = await create(a);
  const old = process.env.CONTENT_PACK_PILOT_ORG_IDS;
  process.env.CONTENT_PACK_PILOT_ORG_IDS = "";
  expect((await call(a, "GET", `/content-packs/${id}`)).statusCode).toBe(403);
  process.env.CONTENT_PACK_PILOT_ORG_IDS = old;
  expect((await detail(a, id)).items).toHaveLength(7);
});
it("rejects tenant/actor/status injection, impossible dates, missing receipt keys and incomplete approval", async () => {
  const a = await org();
  expect(
    (
      await call(a, "POST", "/content-packs", {
        name: "Injected org",
        period: "2026-12",
        templateKey: "seven_asset_v1",
        deliveryMode: "scripts_only",
        brief,
        organizationId: "other",
      })
    ).statusCode,
  ).toBe(400);
  expect(
    (
      await app.inject({
        method: "POST",
        url: "/content-packs",
        headers: { cookie: a.cookie },
        payload: {
          name: "No request key",
          period: "2026-12",
          templateKey: "seven_asset_v1",
          deliveryMode: "scripts_only",
          brief,
        },
      })
    ).statusCode,
  ).toBe(400);
  const r = await call(a, "POST", "/content-packs", {
    name: "Incomplete initial brief",
    period: "2026-12",
    templateKey: "seven_asset_v1",
    deliveryMode: "scripts_only",
    brief: {},
  });
  expect(r.statusCode, r.body).toBe(201);
  const p = await detail(a, r.json().id);
  expect(
    (
      await call(a, "POST", `/content-packs/${p.id}/brief-reviews`, {
        expectedRevision: 1,
        expectedBriefRevision: 1,
        decision: "approved",
        attested: true,
      })
    ).json().error,
  ).toBe("brief_incomplete");
  expect(
    (
      await call(a, "PATCH", `/content-packs/${p.id}/items/${p.items[0].id}`, {
        expectedItemRevision: 1,
        dueDate: "2026-02-30",
      })
    ).statusCode,
  ).toBe(400);
  expect(
    (
      await call(a, "PATCH", `/content-packs/${p.id}`, {
        expectedRevision: 1,
        period: "2027-01",
      })
    ).statusCode,
  ).toBe(400);
});
it("tenant checks cover group, item, source, member, reviews, manifests, history and delivery", async () => {
  const a = await org(),
    b = await org();
  const x = await prepare(a, "concierge_rendered"),
    bId = await create(b),
    bPack = await detail(b, bId);
  for (const suffix of [
    "",
    `/items/${x.itemId}/history`,
    `/items/${x.itemId}/render-readiness`,
    `/items/${x.itemId}/handoff-readiness`,
  ])
    expect((await call(b, "GET", `${x.root}${suffix}`)).statusCode).toBe(404);
  const itemPath = `/content-packs/${bId}/items/${bPack.items[0].id}`;
  const aPack = await detail(a, x.id);
  expect(
    (
      await call(b, "PATCH", itemPath, {
        expectedItemRevision: 1,
        sourceAssetId: aPack.items[0].asset.id,
      })
    ).statusCode,
  ).toBe(404);
  expect(
    (
      await call(b, "PATCH", itemPath, {
        expectedItemRevision: 1,
        assigneeUserId: a.userId,
      })
    ).statusCode,
  ).toBe(404);
  expect(
    (await call(b, "GET", `/content-packs/${bId}/items/${x.itemId}/history`))
      .statusCode,
  ).toBe(404);
  expect(
    (
      await call(b, "POST", `${itemPath}/artifacts`, {
        expectedItemRevision: 1,
        sourceCopyReviewId: x.review,
        files: [file],
      })
    ).statusCode,
  ).toBe(409); // scripts mode fails closed before a foreign review is used
  expect(
    (
      await call(b, "POST", `${itemPath}/deliveries`, {
        deliveryKind: "text",
        materialReviewId: x.review,
        deliveredAt: new Date().toISOString(),
        deliveryReference: "Foreign reference",
      })
    ).statusCode,
  ).toBe(404);
});
it("requires distinct compatible assets; attach/reuse costs no extra pieces; staff prepare but only owners review", async () => {
  const a = await org(),
    x = await prepare(a),
    p = await detail(a, x.id);
  const second = `${x.root}/items/${p.items[1].id}`;
  expect(
    (
      await call(a, "PATCH", second, {
        expectedItemRevision: 1,
        sourceAssetId: p.items[0].asset.id,
      })
    ).json().error,
  ).toBe("duplicate_source");
  expect(
    (
      await call(a, "PATCH", `${x.root}/items/${p.items[6].id}`, {
        expectedItemRevision: 1,
        sourceAssetId: p.items[0].asset.id,
      })
    ).json().error,
  ).toBe("incompatible_source");
  await rawDb
    .update(schema.memberships)
    .set({ role: "staff" })
    .where(eq(schema.memberships.organizationId, a.id));
  expect(
    (await call(a, "POST", `${x.path}/copy-reviews`, x.reviewBody)).statusCode,
  ).toBe(403);
  expect(
    (
      await call(a, "POST", `${second}/draft`, {
        ...draft,
        expectedItemRevision: 1,
      })
    ).statusCode,
  ).toBe(201);
  await rawDb
    .update(schema.memberships)
    .set({ role: "viewer" })
    .where(eq(schema.memberships.organizationId, a.id));
  expect(
    (
      await call(a, "PATCH", second, {
        expectedItemRevision: 2,
        dueDate: "2026-12-31",
      })
    ).statusCode,
  ).toBe(403);
  expect((await call(a, "GET", x.root)).statusCode).toBe(200);
});
it("normal and pack draft admissions compete atomically for the final Growth piece", async () => {
  const a = await org(),
    id = await create(a),
    p = await detail(a, id);
  for (let i = 0; i < 14; i++)
    expect(
      (await call(a, "POST", "/content", { ...draft, kind: "social_post" }))
        .statusCode,
    ).toBe(201);
  const results = await Promise.all([
    call(a, "POST", "/content", { ...draft, kind: "social_post" }),
    call(a, "POST", `/content-packs/${id}/items/${p.items[0].id}/draft`, {
      ...draft,
      expectedItemRevision: 1,
    }),
  ]);
  expect(results.map((r) => r.statusCode).sort()).toEqual([201, 429]);
  expect((await call(a, "GET", "/content")).json()).toHaveLength(15);
});
it("copy acceptance is pack-specific, stale writes fail and source edits preserve historical snapshots", async () => {
  const a = await org(),
    x = await prepare(a);
  let p = await detail(a, x.id),
    item = p.items[0];
  expect(item.copyAccepted).toBe(true);
  expect(item.handoffReadiness.allowed).toBe(true);
  expect(item.finalAccepted).toBe(false);
  expect(
    (
      await call(a, "POST", `${x.path}/copy-reviews`, {
        ...x.reviewBody,
        expectedItemRevision: 1,
      })
    ).json().error,
  ).toBe("stale_revision");
  await call(a, "PATCH", `/content/${item.asset.id}`, {
    ...draft,
    body: "Corrected programme facts now need another review.",
    revision: item.asset.revision,
  });
  await call(a, "POST", `/content/${item.asset.id}/approve`, { revision: 2 });
  p = await detail(a, x.id);
  expect(p.items[0].copyAccepted).toBe(false);
  expect(
    (await call(a, "GET", `${x.path}/handoff-readiness`)).json().allowed,
  ).toBe(false);
  const h = (await call(a, "GET", `${x.path}/history`)).json();
  expect(
    h.entries.find((e: { id: string }) => e.id === x.review).snapshot.source
      .body,
  ).toBe(draft.body);
});
it("brief and quote declaration edits stale approvals; cosmetic metadata and later global brand edits do not", async () => {
  const a = await org(),
    x = await prepare(a);
  let p = await detail(a, x.id);
  expect(
    (
      await call(a, "PATCH", x.path, {
        expectedItemRevision: p.items[0].revision,
        dueDate: "2026-12-31",
      })
    ).statusCode,
  ).toBe(200);
  expect((await detail(a, x.id)).items[0].copyAccepted).toBe(true);
  await scopedDb(a.id).brandKit.upsert({
    voice:
      "An updated global voice which does not silently change the accepted snapshot.",
  });
  p = await detail(a, x.id);
  expect(p.brandChanged).toBe(true);
  expect(p.items[0].handoffReadiness.allowed).toBe(true);
  await call(a, "PATCH", x.root, {
    expectedRevision: p.revision,
    applyBrandSnapshot: true,
  });
  p = await detail(a, x.id);
  expect(p.briefRevision).toBe(2);
  expect(p.items[0].copyAccepted).toBe(false);
  expect(p.briefAccepted).toBe(false);
  expect(
    (
      await call(a, "PATCH", x.root, {
        expectedRevision: 1,
        name: "Old browser tab",
      })
    ).statusCode,
  ).toBe(409);
});
it("story permission alone does not permit a quote; revocation blocks readiness and later approvals", async () => {
  const a = await org(),
    x = await prepare(a, "scripts_only", true);
  let p = await detail(a, x.id);
  expect(
    (
      await call(a, "PATCH", x.path, {
        expectedItemRevision: p.items[0].revision,
        quotedBeneficiaryRefs: ["Unknown person"],
      })
    ).statusCode,
  ).toBe(400);
  await call(a, "PATCH", x.path, {
    expectedItemRevision: p.items[0].revision,
    quotedBeneficiaryRefs: ["Asha"],
  });
  p = await detail(a, x.id);
  expect(p.items[0].copyAccepted).toBe(false);
  expect(p.items[0].label).toBe("Consent needed");
  const rb = { ...x.reviewBody, expectedItemRevision: p.items[0].revision };
  expect((await call(a, "POST", `${x.path}/copy-reviews`, rb)).statusCode).toBe(
    409,
  );
  const consent = await call(a, "POST", "/consents", {
    subjectName: "Asha",
    scope: "quote",
    evidenceNote: "Synthetic quote permission",
  });
  expect((await call(a, "POST", `${x.path}/copy-reviews`, rb)).statusCode).toBe(
    201,
  );
  await call(a, "POST", `/consents/${consent.json().id}/revoke`);
  expect(
    (await call(a, "GET", `${x.path}/handoff-readiness`)).json().allowed,
  ).toBe(false);
});
it("render readiness precedes files; final approval requires current complete manifests and exact versions", async () => {
  const a = await org(),
    x = await prepare(a, "concierge_rendered"),
    p = await detail(a, x.id);
  expect(
    (await call(a, "GET", `${x.path}/render-readiness`)).json().allowed,
  ).toBe(true);
  expect(
    (await call(a, "GET", `${x.path}/handoff-readiness`)).json().allowed,
  ).toBe(false);
  const artifact = async (files: unknown[]) =>
    call(a, "POST", `${x.path}/artifacts`, {
      expectedItemRevision: p.items[0].revision,
      sourceCopyReviewId: x.review,
      files,
    });
  const empty = await artifact([]);
  expect(empty.statusCode).toBe(201);
  expect(
    (
      await call(a, "POST", `${x.path}/final-reviews`, {
        ...x.reviewBody,
        artifactVersionId: empty.json().id,
      })
    ).statusCode,
  ).toBe(409);
  const first = await artifact([file]);
  expect(
    (
      await call(a, "POST", `${x.path}/final-reviews`, {
        ...x.reviewBody,
        artifactVersionId: first.json().id,
      })
    ).statusCode,
  ).toBe(201);
  expect((await detail(a, x.id)).items[0].handoffReadiness.allowed).toBe(true);
  const second = await artifact([{ ...file, reportedSha256: "b".repeat(64) }]);
  expect(second.statusCode).toBe(201);
  expect((await detail(a, x.id)).items[0].finalAccepted).toBe(false);
  expect(
    (
      await call(a, "POST", `${x.path}/final-reviews`, {
        ...x.reviewBody,
        artifactVersionId: first.json().id,
      })
    ).json().error,
  ).toBe("stale_revision");
  await call(a, "PATCH", `/content/${p.items[0].asset.id}`, {
    ...draft,
    revision: 1,
    body: "Changed after external rendering.",
  });
  expect(
    (
      await call(a, "POST", `${x.path}/final-reviews`, {
        ...x.reviewBody,
        expectedAssetRevision: 2,
        artifactVersionId: second.json().id,
      })
    ).statusCode,
  ).toBe(409);
});
it("external references stay private to owner/staff; viewers cannot write, review or see snapshots", async () => {
  const a = await org(),
    x = await prepare(a, "concierge_rendered"),
    p = await detail(a, x.id);
  const artifact = await call(a, "POST", `${x.path}/artifacts`, {
    expectedItemRevision: p.items[0].revision,
    sourceCopyReviewId: x.review,
    files: [file],
  });
  expect(artifact.statusCode).toBe(201);
  await rawDb
    .update(schema.memberships)
    .set({ role: "viewer" })
    .where(eq(schema.memberships.organizationId, a.id));
  for (const url of [x.root, `${x.path}/history`]) {
    const r = await call(a, "GET", url);
    expect(r.statusCode).toBe(200);
    expect(r.body).not.toContain("PRIVATE-OPERATOR");
    expect(r.body).not.toContain(draft.body);
    expect(r.body).not.toContain("snapshot");
  }
  expect(
    (
      await call(a, "POST", `${x.path}/artifacts`, {
        expectedItemRevision: 2,
        sourceCopyReviewId: x.review,
        files: [file],
      })
    ).statusCode,
  ).toBe(403);
});
it("manual delivery is idempotent, rejects future times and correction branching, counters count distinct slots", async () => {
  const a = await org(),
    x = await prepare(a),
    key = crypto.randomUUID();
  const data = {
    deliveryKind: "text",
    materialReviewId: x.review,
    deliveredAt: new Date(Date.now() - 1000).toISOString(),
    deliveryReference: "Private manual handoff reference",
  };
  const r = await call(a, "POST", `${x.path}/deliveries`, data, key);
  expect(r.statusCode, r.body).toBe(201);
  expect(
    (await call(a, "POST", `${x.path}/deliveries`, data, key)).json().id,
  ).toBe(r.json().id);
  expect(
    (await call(a, "POST", `${x.path}/deliveries`, data)).json().error,
  ).toBe("delivery_exists");
  expect(
    (
      await call(a, "POST", `${x.path}/deliveries`, {
        ...data,
        deliveredAt: new Date(Date.now() + 60000).toISOString(),
      })
    ).json().error,
  ).toBe("future_delivery");
  const correction = {
    ...data,
    supersedesId: r.json().id,
    correctionReason: "Corrected manual reference",
    deliveryReference: "Correct reference",
  };
  expect(
    (await call(a, "POST", `${x.path}/deliveries`, correction)).statusCode,
  ).toBe(201);
  expect(
    (await call(a, "POST", `${x.path}/deliveries`, correction)).json().error,
  ).toBe("correction_exists");
  const p = await detail(a, x.id);
  expect(p.counters.manuallyDelivered).toBe(1);
  expect(p.counters.filesApproved).toBe(0);
  expect(p.items[0].label).toBe("Delivered — manually recorded");
  await call(a, "PATCH", x.root, {
    expectedRevision: p.revision,
    lifecycle: "archived",
  });
  const archived = await detail(a, x.id);
  expect(archived.counters.manuallyDelivered).toBe(1);
  expect(archived.counters.followUp).toBe(0);
  expect(archived.items[0].handoffReadiness.allowed).toBe(false);
});
it("retains a late reported handoff after consent revocation with follow-up, including after archive", async () => {
  const a = await org(),
    x = await prepare(a, "scripts_only", true);
  const p = await detail(a, x.id);
  const consents = (await call(a, "GET", "/consents")).json();
  await call(a, "POST", `/consents/${consents[0].id}/revoke`);
  await call(a, "PATCH", x.root, {
    expectedRevision: p.revision,
    lifecycle: "archived",
  });
  const d = await call(a, "POST", `${x.path}/deliveries`, {
    deliveryKind: "text",
    materialReviewId: x.review,
    deliveredAt: new Date(Date.now() - 60000).toISOString(),
    deliveryReference: "Handoff reported late after revocation",
  });
  expect(d.statusCode, d.body).toBe(201);
  const h = (await call(a, "GET", `${x.path}/history`)).json();
  expect(
    h.entries.find((e: { id: string }) => e.id === d.json().id)
      .eligibilityAtRecordTime.allowed,
  ).toBe(false);
  const after = await detail(a, x.id);
  expect(after.counters.manuallyDelivered).toBe(1);
  expect(after.counters.followUp).toBe(1);
  expect(
    (await call(a, "POST", `${x.path}/copy-reviews`, x.reviewBody)).json()
      .error,
  ).toBe("pack_archived");
});
it("completes all seven rendered items, records handoffs, and preserves seven historical deliveries after a source edit", async () => {
  const a = await org(),
    x = await prepare(a, "concierge_rendered");
  let p = await detail(a, x.id);
  for (let index = 0; index < 7; index++) {
    let item = p.items[index],
      path = `${x.root}/items/${item.id}`;
    if (!item.asset) {
      const r = await call(a, "POST", `${path}/draft`, {
        ...draft,
        title: `Synthetic deliverable ${index + 1}`,
        expectedItemRevision: item.revision,
      });
      expect(r.statusCode, r.body).toBe(201);
      p = await detail(a, x.id);
      item = p.items[index];
      expect(
        (
          await call(a, "POST", `${path}/copy-reviews`, {
            expectedBriefRevision: p.briefRevision,
            expectedItemRevision: item.revision,
            expectedAssetRevision: item.asset.revision,
            decision: "approved",
            attested: true,
          })
        ).statusCode,
      ).toBe(201);
      p = await detail(a, x.id);
      item = p.items[index];
    }
    const outputs =
      brief.scope.outputs[item.type as keyof typeof brief.scope.outputs];
    const files = outputs.flatMap((r, roleIndex) =>
      Array.from({ length: r.count }, (_, count) => ({
        ...file,
        role: r.role,
        filename: `output-${index}-${roleIndex}-${count}`,
        reportedSha256: (index * 10 + roleIndex + 1)
          .toString(16)
          .padStart(64, "0"),
        reportedMimeType: r.role === "video" ? "video/mp4" : "text/plain",
        ...(r.role === "video"
          ? {
              reportedWidth: 1080,
              reportedHeight: 1920,
              reportedDurationSeconds: 20,
            }
          : {}),
      })),
    );
    const artifact = await call(a, "POST", `${path}/artifacts`, {
      expectedItemRevision: item.revision,
      sourceCopyReviewId: item.copyReview.id,
      files,
    });
    expect(artifact.statusCode, artifact.body).toBe(201);
    const final = await call(a, "POST", `${path}/final-reviews`, {
      expectedBriefRevision: p.briefRevision,
      expectedItemRevision: item.revision,
      expectedAssetRevision: item.asset.revision,
      artifactVersionId: artifact.json().id,
      decision: "approved",
      attested: true,
    });
    expect(final.statusCode, final.body).toBe(201);
    expect(
      (
        await call(a, "POST", `${path}/deliveries`, {
          deliveryKind: "files",
          materialReviewId: final.json().id,
          artifactVersionId: artifact.json().id,
          deliveredAt: new Date().toISOString(),
          deliveryReference: `Synthetic off-app handoff ${index + 1}`,
        })
      ).statusCode,
    ).toBe(201);
    p = await detail(a, x.id);
  }
  expect(p.counters).toEqual({
    total: 7,
    copyApproved: 7,
    filesApproved: 7,
    manuallyDelivered: 7,
    followUp: 0,
  });
  await call(a, "PATCH", `/content/${p.items[0].asset.id}`, {
    ...draft,
    revision: p.items[0].asset.revision,
    body: "Corrected programme evidence after delivery.",
  });
  p = await detail(a, x.id);
  expect(p.counters).toEqual({
    total: 7,
    copyApproved: 6,
    filesApproved: 6,
    manuallyDelivered: 7,
    followUp: 1,
  });
});
it("receipts prevent duplicate draft admissions/reviews/manifests and unsupported source kinds fail closed", async () => {
  const a = await org(),
    x = await prepare(a, "concierge_rendered");
  const p = await detail(a, x.id),
    item = p.items[1],
    path = `${x.root}/items/${item.id}`;
  const key = crypto.randomUUID(),
    body = { ...draft, expectedItemRevision: item.revision };
  const drafts = await Promise.all([
    call(a, "POST", `${path}/draft`, body, key),
    call(a, "POST", `${path}/draft`, body, key),
  ]);
  expect(drafts.every((r) => r.statusCode === 201)).toBe(true);
  expect(drafts[0]!.json().id).toBe(drafts[1]!.json().id);
  expect((await call(a, "GET", "/content")).json()).toHaveLength(2);
  const artifactBody = {
      expectedItemRevision: p.items[0].revision,
      sourceCopyReviewId: x.review,
      files: [file],
    },
    artifactKey = crypto.randomUUID();
  const artifacts = await Promise.all([
    call(a, "POST", `${x.path}/artifacts`, artifactBody, artifactKey),
    call(a, "POST", `${x.path}/artifacts`, artifactBody, artifactKey),
  ]);
  expect(artifacts[0]!.json().id).toBe(artifacts[1]!.json().id);
  expect((await detail(a, x.id)).items[0].artifact.version).toBe(1);
  expect(
    (
      await call(a, "POST", `${x.path}/artifacts`, {
        ...artifactBody,
        files: [file, file],
      })
    ).statusCode,
  ).toBe(400);
  await rawDb
    .update(schema.contentAssets)
    .set({ kind: "unknown" })
    .where(eq(schema.contentAssets.id, p.items[0].asset.id));
  expect(
    (await call(a, "GET", `${x.path}/render-readiness`)).json().allowed,
  ).toBe(false);
  expect(
    (await call(a, "POST", `${x.path}/copy-reviews`, x.reviewBody)).statusCode,
  ).toBe(409);
});
it("history cursors paginate tied timestamps without losing or repeating events", async () => {
  const a = await org(),
    x = await prepare(a),
    at = new Date("2026-01-01T00:00:00Z");
  await rawDb
    .insert(schema.packReviews)
    .values(
      Array.from({ length: 42 }, (_, i) => ({
        id: `tie-${String(i).padStart(4, "0")}`,
        organizationId: a.id,
        campaignGroupId: x.id,
        stage: "brief",
        decision: "changes_requested",
        briefRevision: 1,
        snapshot: {},
        actorId: a.userId,
        createdAt: at,
      })),
    );
  const first = (await call(a, "GET", `${x.path}/history`)).json();
  expect(first.entries).toHaveLength(30);
  expect(first.nextCursor).toBeTruthy();
  const second = (
    await call(
      a,
      "GET",
      `${x.path}/history?before=${encodeURIComponent(first.nextCursor)}`,
    )
  ).json();
  expect(second.entries).toHaveLength(14);
  expect(second.nextCursor).toBeNull();
  expect(
    new Set(
      [...first.entries, ...second.entries].map((e: { id: string }) => e.id),
    ).size,
  ).toBe(44);
});
