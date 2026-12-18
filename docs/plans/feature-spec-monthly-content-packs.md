# Feature specification: Monthly Content Packs

Date: 2026-12-18. Status: IMPLEMENTED for local pilot testing after the owner's direction to continue implementation. Production rollout and two-customer validation remain pending.

This document defines the implementation contract. See [the pilot runbook](monthly-content-packs-runbook.md) for the implemented boundaries, verification and remaining production decisions. Existing pricing and entitlement decisions remain authoritative. No production migration, new storage service or external publishing action is authorised by this local implementation.

## 1. Goal and first useful outcome

Give an NGO and its authorised production helper one place to supply a monthly brief, track seven agreed deliverables, approve the correct versions and record manual delivery.

The first useful outcome is: "I can see this month's seven items, what each needs from me, which scripts I approved and which finished files were delivered."

Validate with two paying concierge customers. Rendering and file delivery remain manual during the pilot. A seven-item pack is a deliverable template, not an assertion that SEctOr currently renders videos, hosts media or publishes content.

## 2. Fit with the existing application and specifications

Current baseline:

- Content Studio already supports manual/optional AI drafts, source facts, brand voice, revisions, human approval, consent records and text export.
- Campaign Studio's existing POST /campaigns creates calendar items for one draft across channels. It does not create a persistent campaign or monthly pack.
- ContentAsset currently has social_post, case_study and quote kinds. Monthly packs can reuse these kinds; a new AI model or content kind is not required.
- The existing owner/staff/viewer roles, organisation isolation, content allowance and optional Postiz draft gates remain in force.

Reuse the proposed CampaignGroup foundation in [campaign lifecycle spec 02](../superpowers/specs/2026-11-28-mvp-next/02-campaign-studio-lifecycle.md). A content pack is a CampaignGroup with kind monthly_pack and template seven_asset_v1; it is not a parallel campaign entity or a separate CRM. CampaignItem grouping for calendar entries can be added later; a pack checklist does not require it.

The broader [fundraising/reporting specification](feature-spec-fundraising-and-donor-reporting.md) and [implementation plan](implementation-fundraising-and-donor-reporting.md) remain proposed later work. Reuse their tenant-safe campaign and request-receipt contracts, but do not require donation tracking, ProgrammeUpdate or DonorReportVersion before this pack can ship.

## 3. Commercial and access boundary

Preserve [current pricing](starter-audit-offer-2026-12-17.md): Starter ₹1,999 once; Growth ₹5,999/month; Pro ₹12,999/month; Max ₹21,999/month, plus GST, with the existing annual prices and waitlists. Do not rename plans, alter the Starter upgrade credit or replace the existing 15-piece Growth allowance.

The pilot uses existing content entitlement (Growth/Pro/Max) plus server-controlled organisation rollout flags. Free and audit-only Starter cannot access pack records. A separate concierge-enabled flag permits rendered-pack mode only for organisations with an agreed manual service scope. A subscription name alone does not promise rendered deliverables or activate an unlaunched service.

| Mode               | Customer promise inside the pilot                                                                           | Completion unit                                          |
| ------------------ | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| scripts_only       | Seven agreed written drafts/scripts and their reviewed copy                                                 | Copy approvals and manually recorded text handoffs       |
| concierge_rendered | The agreed mix of finished files, prepared locally and delivered through the NGO's approved private channel | Final-file approvals and manually recorded file handoffs |

Mode, language, output formats, slide/duration limits, revision-round policy and turnaround are captured in the brief and explicitly accepted by the NGO owner. Illustrative scope might be five slides/carousel, reels up to 30 seconds, one language and one revision round; these are examples, not new pricing promises or hard-coded subscription limits.

Creating a pack creates seven empty checklist rows and consumes no pieces. Attaching an existing draft, reviewing, recording an artifact or recording delivery consumes none. Creating each distinct new ContentAsset consumes one piece under the existing server-time calendar-month allowance. Edits and reusing an existing asset do not create extra pieces. The pack's reporting month cannot backdate quota usage. No hidden one-pack-per-month entitlement is introduced; accidental duplicates are prevented by request receipts, not a new billing rule.

## 4. Seven-item template

The server owns slot identity, order and type. A new seven_asset_v1 pack has exactly these slots. Slots cannot be silently removed or retyped in the first release.

| Slot keys              | Items | Existing source asset kind | Copy deliverable                   | Proposed rendered-mode baseline, to accept in the brief |
| ---------------------- | ----: | -------------------------- | ---------------------------------- | ------------------------------------------------------- |
| carousel_1, carousel_2 |     2 | social_post                | Slide-by-slide script plus caption | Ordered PNG/JPEG slides plus caption text               |
| reel_1, reel_2         |     2 | social_post                | Scene/script text plus caption     | MP4, caption and readable transcript                    |
| impact_1, impact_2     |     2 | social_post                | Factual impact-story copy          | Approved story text plus one agreed graphic             |
| case_study_1           |     1 | case_study                 | Sourced narrative                  | PDF plus editable text                                  |

One distinct primary source asset is required per slot within a pack. Facts can be reused across formats, but the same unchanged draft cannot fill two slots and count as two distinct deliverables. Reusing an earlier month's asset is explicit and still requires a new pack-specific review. Do not promise seven independent original stories when several formats use the same programme evidence.

The term impact story is a format label. Session/attendance outputs are not automatically described as measured outcomes or causal impact. Unsupported figures must be corrected before approval, not filled by AI.

## 5. User journey

1. In Campaign Studio choose Monthly packs, then Create pack. Select month, mode and template, enter a name and save an initial brief. Creating a draft pack must not require seven complete stories up front.
2. Supply objective, audience, language, brand snapshot, source facts/references, agreed output scope and who is responsible. Sensitive/raw media is not uploaded into SEctOr in this release.
3. The NGO owner accepts the current brief. Each slot shows its next incomplete step. An assignee must be an active owner/staff member of this organisation.
4. Attach an existing draft or choose Create draft for this item. The existing Content Studio remains the editor; a return link restores the pack/item context.
5. The NGO owner reviews the source copy against the brief. One pack review action can reuse the existing content-approval service and record the pack-specific acceptance in the same transaction. Do not require two identical approval clicks. Existing generic approval alone does not constitute pack-specific acceptance.
6. In scripts-only mode, accepted copy can proceed to a manual text handoff after a fresh readiness check. In rendered mode, an authorised helper checks readiness, renders locally and registers a manifest for the finished file version.
7. The NGO owner reviews those actual files through the agreed private channel and records final approval for the exact manifest/version. SEctOr labels this as a human review of externally held files.
8. The helper checks current handoff readiness, delivers manually and records what was delivered and when. The app records this event; it does not send files, post to social accounts or prove that an external message was received.
9. Corrections and redeliveries append history. The overview shows copy approvals, final approvals and manual deliveries separately, with stale/consent/follow-up warnings beside the affected item.

Concierge staff have no implicit platform-admin access. The NGO must authorise an ordinary staff membership under existing seat limits. The current single-organisation account model is preserved; do not create a cross-NGO operator dashboard or allow client-selected tenant switching.

## 6. Brief, source and revision rules

The initial brief may be incomplete. Before copy approval it needs objective, audience, one primary language, source facts with reporting dates/source labels, an accepted brand snapshot and agreed delivery scope. Store only aggregate programme facts in the brief; names/quotes are declared on the source draft using current consent rules.

Store objective/audience once in CampaignGroup. The brief API object assembles those columns with the typed brief JSON; do not create independently editable duplicate values. Review snapshots are intentional immutable historical copies. Fingerprints include the brief revision, asset kind/body/facts/beneficiary declarations and the slot's quotedBeneficiaryRefs, using one shared canonical contract.

Capture the actual voice/tokens used from BrandKit as a snapshot. Later global brand-kit edits show a notice, but do not silently rewrite an accepted pack. Applying a new brand snapshot is an explicit brief revision.

Material changes to facts, audience, objective, language, mode, brand or output scope increment briefRevision and invalidate current acceptance/readiness of affected work. Source copy changes are detected using ContentAsset.revision and a canonical body/facts/beneficiary-declaration fingerprint. Changes to assignee or due date do not silently approve or alter copy. Period is immutable after pack creation; archive and create a corrected pack if it was wrong.

Each pack/deliverable edit also uses an optimistic row revision. Review APIs take expected brief, asset and deliverable revisions; stale requests return 409 and preserve input. Historical review snapshots remain visible as historical facts, never current approvals for a changed version.

Period is a validated YYYY-MM value; due dates are real Gregorian YYYY-MM-DD dates and do not imply publication. Store server instants in UTC and display local dates/times in Asia/Kolkata. Late manual delivery may fall outside the pack month; reject future delivery instants rather than adjusting timestamps silently.

## 7. State and approval contract

Persist only the pack lifecycle active/archived and the underlying domain records. Compute readiness from current references, not a client-submitted completed flag or a global campaign-approved status.

| Display state                 | Meaning / next action                                                                              |
| ----------------------------- | -------------------------------------------------------------------------------------------------- |
| Brief needed                  | Required inputs or owner acceptance missing                                                        |
| Draft needed                  | Slot has no valid source asset                                                                     |
| Copy review needed            | Current source/brief has not been accepted for this slot                                           |
| Consent needed                | Current declared use lacks active consent; show the appropriate existing consent action            |
| Copy approved                 | The owner accepted this source revision and brief; this is not a rendered asset                    |
| Ready for local rendering     | Rendered mode has current accepted copy/brief/consent; no claim that a renderer job is running     |
| Final review needed           | A rendered manifest exists without current owner approval                                          |
| Files approved                | Exact manifest and its source references were accepted; no delivery implied                        |
| Ready for manual handoff      | Mode-appropriate current approval and consent checks pass                                          |
| Delivered — manually recorded | A human recorded delivery; not publication, reach, receipt or a conversion                         |
| Action required               | Source/brief changed, consent was revoked, or reported delivery conflicts with current eligibility |

Copy/final approvals are owner-only for the pilot; staff prepare drafts, register manifests and record handoffs. Viewers receive permitted summaries and history without write/review/export controls or private references. No new reviewer role is introduced.

Approval records pin the brief revision, source asset revision/fingerprint and, for final approval, the immutable artifact manifest/fingerprint. A changes-requested or withdrawn review is a new event. It never edits an earlier approval into a different decision.

Pack counters distinguish seven slots from files/slides and count distinct slots, not the number of review events or redeliveries. A delivered slot can later need action; preserve its historical manual-delivery count while displaying the current blocker. Scripts-only completion must never display seven finished visual assets.

Compute render readiness separately from handoff readiness. Starting local rendering requires current accepted copy/brief/consent, but cannot require the final artifact that rendering will produce. Rendered-file handoff readiness additionally requires the exact current final-file approval. Readiness endpoints return allowed plus reasons and checkedAt; a blocked read still returns an inspectable 200 response rather than hiding the recovery information behind a failed request.

Archiving stops new production/approval actions but retains read access and permits authorised append-only records/corrections for past manual handoffs. Archive does not erase history or remove current source/consent warnings. Ordinary content export and entitled Postiz draft handoff retain their existing gates; neither action automatically accepts a pack script, approves a finished file or proves pack delivery.

## 8. Consent, media and external-delivery boundary

Recheck current source consent at copy acceptance, readiness, final approval and before the helper initiates handoff. Reuse missingConsent for the source asset's existing kind; unknown kinds fail closed. If a draft includes a direct beneficiary quote, declare quotedBeneficiaryRefs on the slot, require them to be a subset of the draft's beneficiaryRefs and additionally check quote/all scope. Changing that declaration invalidates the current source acceptance.

For the initial rendered pilot, use brand assets, illustrations and aggregate graphics; beneficiary photographs, identifiable footage and voices are unsupported. Any named text still needs the appropriate current story/quote consent. The helper and final reviewer attest that the files match the approved copy and do not introduce undeclared people, figures or prohibited media. The app cannot infer compliance by inspecting an externally held MP4.

Using real beneficiary photo/video/audio later requires an explicit media-consent/rights contract, per-person asset links, storage-residency/retention decisions and render/export rechecks. Do not assume the current photo field or an unexamined all flag proves every intended video/audio use is authorised. Keep raw identifiable beneficiary data within the project's India-hosted storage policy.

This release stores no media bytes. Manifest references are restricted text, never a filesystem read path, remote fetch target, iframe, public bucket link or unguarded download endpoint. There is no R2/S3 integration, 2 GB entitlement, server video renderer or automatic delivery job. Any actual pilot file channel must be selected and authorised separately; synthetic local fixtures can prove the workflow without it.

A staff-supplied SHA-256 or MIME/duration is operator-reported until the server has an approved byte-ingestion path. Human final approval identifies the files reviewed, but does not turn those fields into server-verified measurements.

Off-app rendering/delivery cannot be technically stopped or recalled by these APIs. If a past delivery is reported after consent/source status changed, retain the report with an automatic follow-up-required flag rather than manufacturing an eligible delivery or erasing the event. Store claimed deliveredAt and server recordedAt separately. Do not reconstruct historical consent validity from the current row or promise that a readiness check reserves future permission.

## 9. Proposed data model

Every table has organizationId and scoped indexes. Compound tenant constraints and scoped repositories validate all supplied foreign IDs. A UUID is never authorisation. These models are proposed; allocate migrations only when implementation starts.

| Record                 | Minimum proposed fields                                                                                                                                                                                                                                                       | Invariants                                                                                                                                                                                 |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| CampaignGroup          | id, organizationId, kind general/monthly_pack, name, objective, audience, lifecycle, revision, createdBy/At, updatedAt; pack fields period, templateKey, deliveryMode, brief JSON, briefRevision                                                                              | Reuse the campaign foundation. Pack fields required for monthly_pack; period/template immutable; material brief changes increment briefRevision                                            |
| PackDeliverable        | id, organizationId, campaignGroupId, slotKey, type, sourceAssetId nullable, quotedBeneficiaryRefs, assigneeUserId nullable, dueDate nullable, revision, createdAt, updatedAt                                                                                                  | Unique pack/slot; exactly seven server-created slots; no duplicate non-null primary asset within one pack; supplied members/assets must belong to this organisation                        |
| PackReview             | id, organizationId, campaignGroupId, deliverableId nullable, stage brief/copy/final, decision approved/changes_requested/withdrawn, briefRevision, assetId/revision/fingerprint nullable, artifactVersionId/fingerprint nullable, snapshot, actorId, createdAt, note nullable | Append-only; owner-only; brief stage has no slot, copy/final stages require one; final needs the mode-appropriate manifest; snapshot freezes accepted copy/scope, not an alternate editor  |
| PackArtifactVersion    | id, organizationId, deliverableId, version, sourceCopyReviewId, briefRevision, assetRevision, files JSON, manifestFingerprint, createdBy/At, productionNote nullable                                                                                                          | Immutable version; unique deliverable/version; files declare role, filename, reported hash/MIME and applicable slide/duration/dimensions; restricted reference never fetched by server     |
| PackDeliveryRecord     | id, organizationId, deliverableId, deliveryKind text/files, materialReviewId, artifactVersionId nullable, deliveredAt, recordedAt, recordedBy, deliveryReference, eligibilityAtRecordTime, supersedesId nullable, correctionReason nullable                                   | Append-only manual evidence; unique initial record per slot/material version; corrections form one non-branching chain; future deliveredAt rejected; current flags are computed separately |
| WorkflowRequestReceipt | id, organizationId, operation, requestKeyHash, requestBodyHash, resultIds, createdAt                                                                                                                                                                                          | Reuse the single receipt model proposed in the reporting spec; unique org/operation/key; commit atomically; no duplicate parallel receipt table                                            |

Initial payload bounds are proposed engineering safeguards, not paid-plan limits: names 120 chars; notes/facts text bounded to 2,000 chars/entry; up to 20 brief facts; references 2,048 chars; manifest up to 25 file entries; paginate histories. Render limits and revision-round promises come from the accepted scope, not these input caps.

ContentAsset stays the editable copy source. Immutable review snapshots preserve what was accepted after later edits; archive snapshots are not independently editable drafts. Audit logs contain record IDs/revisions, not full beneficiary data or private links. Sensitive snapshots/private references are restricted to the organisation's owner/staff.

Initial-pack creation inserts one CampaignGroup, seven PackDeliverables and a receipt in one transaction. Do not create empty content assets, calendar entries, render jobs, payments or publication records as a side effect. Existing ungrouped content/calendar data is not backfilled into packs.

## 10. Proposed API and errors

Use existing authentication, content entitlement and role checks plus pilot flags. Free/Starter receive 403 plan_required; an otherwise entitled non-pilot organisation receives 403 pilot_required. Cross-tenant or wrong-kind IDs return 404. All unsafe mutations are owner/staff except explicit owner-only reviews.

| Endpoint                                               | Contract                                                                                                                                  |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| GET /content-packs                                     | Cursor-paginated own-organisation groups filtered to monthly_pack, with derived counters                                                  |
| POST /content-packs                                    | Create group/initial brief/seven empty slots atomically; rendered mode needs separate concierge enablement                                |
| GET /content-packs/:id                                 | Brief, slots, permitted review/history summaries, computed readiness and next action                                                      |
| PATCH /content-packs/:id                               | Expected row revision plus brief/metadata edits or archive; enforce material briefRevision changes                                        |
| PATCH /content-packs/:id/items/:itemId                 | Expected item revision; attach/detach same-tenant compatible draft, assignee, due date or quote declaration; never set status/approval    |
| POST /content-packs/:id/items/:itemId/draft            | Explicitly create one compatible ContentAsset under shared atomic content quota admission, then attach; idempotent                        |
| POST /content-packs/:id/brief-reviews                  | Owner decision for exact brief revision                                                                                                   |
| POST /content-packs/:id/items/:itemId/copy-reviews     | Owner decision for exact brief/source/item revisions; reuse source approval logic transactionally                                         |
| POST /content-packs/:id/items/:itemId/artifacts        | Register an immutable external-file manifest; never upload/fetch/render bytes; stale source manifests are labelled and cannot be approved |
| POST /content-packs/:id/items/:itemId/final-reviews    | Owner review of an exact manifest and current accepted source; rendered mode only                                                         |
| GET /content-packs/:id/items/:itemId/render-readiness  | Current copy/brief/consent checks for local rendering; rendered mode only; no final-artifact prerequisite                                 |
| GET /content-packs/:id/items/:itemId/handoff-readiness | Current mode-specific approval/consent/material blockers and checkedAt; not a future permission token                                     |
| POST /content-packs/:id/items/:itemId/deliveries       | Record a human-reported handoff/correction with current eligibility flags; no email/file/social side effect                               |
| GET /content-packs/:id/items/:itemId/history           | Bounded permitted review/artifact/manual-delivery history                                                                                 |

Creation, review, artifact/version registration and delivery operations require Idempotency-Key. Same key/body returns committed IDs; changed-body reuse returns 409 idempotency_conflict. Revision conflicts return 409 stale_revision. New quota admissions return the existing allowance error when exhausted. Missing source/consent/review produces a clear blocker, never a fake success. Keep strict object validation; clients cannot submit organisation, actor, trusted status or server timestamps.

The manual-delivery endpoint is the historical exception to a ready-only write: it records an already performed human action, derives any current blocker/follow-up flag on the server and never manufactures a current approval. Stale sources or missing consent make current render/handoff readiness false and block final approval. Replays of delivery records do not send or authorise anything externally.

### Example: create a draft pack

```json
{
  "name": "January supporter content",
  "period": "2027-01",
  "templateKey": "seven_asset_v1",
  "deliveryMode": "scripts_only",
  "brief": {
    "objective": "Invite support for the reading programme",
    "audience": "Existing local supporters",
    "language": "English",
    "facts": []
  }
}
```

The example saves an incomplete pack, not seven generated drafts. The response is 201 with pack ID, seven stable slot IDs, briefRevision and missing-input reasons. An owner cannot approve an incomplete brief. Additional scope/brand inputs are collected before approval.

### Example: register a locally rendered reel

```json
{
  "expectedItemRevision": 4,
  "sourceCopyReviewId": "review-from-this-organisation",
  "files": [
    {
      "role": "video",
      "filename": "reading-update-v1.mp4",
      "reportedMimeType": "video/mp4",
      "reportedSha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "reportedDurationSeconds": 24,
      "reportedWidth": 1080,
      "reportedHeight": 1920,
      "restrictedReference": "Operator-held pilot file; reviewed through the agreed private channel"
    }
  ],
  "productionNote": "Text/brand graphics only; caption and transcript will be included before final review."
}
```

This is a valid draft manifest, not a delivery or a complete reel package. Final approval requires every output required by the accepted scope (including caption/transcript), a current accepted source, media declarations and active consent where applicable. Adding/changing files creates a new artifact version; a final approval of v1 cannot approve v2.

## 11. Integration and implementation rules

- Keep POST /campaigns and the current Content Studio/calendar journeys backward-compatible. Pack UI deep-links to them without silently planning or posting anything.
- Put pack domain validation/readiness in shared pure contracts and mutations in scoped API services. Do not introduce an agent framework, separate workflow service, cross-tenant console or a new public API surface beyond the authenticated pack routes.
- All new-asset creation paths must share the current allowance policy and one per-org transactional admission boundary, including concurrent normal content and pack-draft creation. Replay receipts before attempting another quota admission.
- Re-read current source/brief/consent at review/readiness transitions; coordinated source-edit and consent-mutation boundaries must not permit a stale successful approval. Never hold a DB lock over external rendering, file review or delivery.
- No automatic AI generation when a pack opens. Manual editing works without a model key; the existing optional generation path remains bound by its quota/privacy rules and must not silently alter source facts.
- No media storage/provider is selected by this spec. Private binary upload, server-side file verification, controlled downloads and sandboxed render workers require a separate storage/media contract and ADR where the repo requires one.
- No MCP server, WhatsApp broadcast, payment webhook, donor CRM, new donor-report builder, social publication worker or R2 quota is part of this implementation.

## 12. UI and quality bar

Entry: Campaign Studio → Monthly packs. Keep the existing manual-planning entry visible. Reuse AppShell and design tokens rather than adding a new navigation system.

Pack list: month, name, mode, next action and separate counts for copy-approved, files-approved and manually delivered slots. Empty state explains that pack creation does not generate content or consume the allowance.

Pack detail: brief summary and acceptance; seven ordered cards; each card shows type, assignee, due date, exact source revision, blocker and one primary next action. Owner review panels identify the accepted copy versus a particular rendered-file version. Private references are never shown to viewers.

Do not show a visual preview/play button when the application has not retrieved a safe preview. Use explicit text such as "Files held outside SEctOr—review through the agreed private channel". Never label a registered manifest as uploaded, scanned, server-verified or delivered.

Support 320/390/768/1024/1440 CSS px and phone landscape. Use stacked editable cards, not a compressed spreadsheet. Require labelled inputs, visible focus, keyboard operation, dialog focus return, text statuses, 44 px touch targets, long-name wrapping and no horizontal page overflow. Loading/unknown is not zero; preserve input on validation, stale revision, quota and network errors.

## 13. Build order and concrete files

| Slice                   | Implement                                                                                                                                 | Proof before proceeding                                                                                                                              |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| M0 — first coding task  | CampaignGroup pack fields, PackDeliverable, WorkflowRequestReceipt; create/list/detail/edit brief; seven cards and attach existing drafts | One real UI-to-DB pack with seven slots, no quota use, retry safety, tenant/plan/role denial and unchanged legacy planning                           |
| M1 — copy review        | PackReview, brief acceptance, source revision/quote checks, create-draft quota path, owner copy review and material-change invalidation   | One complete scripts-only approval path; concurrent admission allows only the remaining piece; direct generic approval cannot bypass pack acceptance |
| M2 — concierge tracking | PackArtifactVersion, PackDeliveryRecord, human final review and manual handoff records                                                    | Script/final distinction, stale manifest denial, truthful post-revocation historical delivery and no external side effects                           |
| M3 — pilot acceptance   | Plan-aware demo fixtures, accessibility, error recovery, operator instructions and measured two-customer production cycle                 | Full acceptance matrix, required engineering checks and separate fixture versus real-pilot evidence                                                  |

Expected existing files to touch: packages/db/src/schema.ts and tenant-scope.ts; apps/api/src/app.ts and routes/content.ts; apps/api/src/content/consent.ts only for shared guard reuse; apps/api/src/routes/capabilities.ts; apps/web/src/app/campaigns/page.tsx; apps/web/src/lib/content-studio.tsx, content.ts, capabilities.ts, workspace.tsx and ui.tsx; apps/web/src/app/globals.css; apps/api/src/lib/seed-plans.ts. Preserve the shared pricing/allowance values.

Proposed new files: packages/shared/src/content-packs.ts (plus package export); apps/api/src/routes/content-packs.ts; apps/api/src/lib/content-packs.ts; focused pack list/detail/review components under apps/web/src/lib/content-packs/; shared contract tests and apps/api/test/content-packs.test.ts, content-pack-reviews.test.ts, content-pack-delivery.test.ts and content-pack-system.test.ts. Add generated migrations/snapshots incrementally after reading the current journal. Create modules with their working slice, not an empty future scaffolding tree.

## 14. Acceptance criteria and tests

| ID   | Given / when / then                                                                                                                                                                                                                                    |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| MP01 | An entitled pilot staff member creates a pack; one group and exactly seven unique ordered slots are committed, with zero new content assets or allowance use.                                                                                          |
| MP02 | The create request is repeated/concurrent; one receipt and one pack exist. Changed-body reuse of the same key returns 409.                                                                                                                             |
| MP03 | A staff member attaches a draft from another tenant or reuses one asset for two slots; the request fails without leaking data or partially changing the pack.                                                                                          |
| MP04 | One content piece remains and normal content/pack creation race; one new asset is admitted. Pack month and repeated clicks cannot bypass the current month's allowance.                                                                                |
| MP05 | Owner accepts the exact brief/copy; editing source facts/text, quote declarations, language or agreed scope makes current approvals stale while history remains unchanged.                                                                             |
| MP06 | A current source needs story/quote consent; missing/revoked consent blocks ready-for-render/handoff and final approval. Unknown kinds fail closed.                                                                                                     |
| MP07 | A reel script is approved; no finished-file approval/delivery is inferred. A changed or incomplete artifact manifest cannot reuse an earlier final approval.                                                                                           |
| MP08 | A helper records an off-app delivery; the UI labels it manually reported, keeps deliveredAt/recordedAt distinct and never claims publication, receipt or conversions.                                                                                  |
| MP09 | A past delivery is reported after consent revocation/source changes; history is retained with follow-up required, not displayed as an eligible current handoff. Corrections/redeliveries do not inflate distinct delivered slots above seven.          |
| MP10 | Free/Starter/non-pilot/viewer/staff users attempt disallowed reads, writes, owner reviews, private-reference reads or concierge mode; server gates deny them consistently. Every supplied resource/receipt/review/member ID has cross-tenant coverage. |
| MP11 | Portrait, landscape, desktop and keyboard users create a pack, complete a source review and record final/manual stages; empty/error/stale/long-data states remain usable.                                                                              |
| MP12 | Existing content, consent, calendar, Postiz draft deduplication, Starter invoice credit, five-tier demos and current audit/report workflows still pass. Disabling the feature restores old navigation paths without deleting data.                     |

Test pure readiness/state/fingerprint rules against literal expectations; use DB constraints and concurrency tests for uniqueness/quota/replay; API tests for happy, denied, stale and partial-failure paths; one browser journey for both modes. Use synthetic local manifests, not real beneficiary media or live messaging. Run tests sharing the package integration DB sequentially. Show a meaningful guard defect makes its test fail before claiming sampled coverage.

At the release boundary run pnpm test, pnpm typecheck, pnpm lint and pnpm build, then record browser evidence. Mocked manifests do not prove file-byte validation, real rendering, cloud storage or actual delivery. Pilot acceptance additionally measures preparation/revision hours, files the NGO used, timeliness and renewal interest.

## 15. Rollout, decisions and definition of done

Deploy additive schema/API first with UI flags off. Test fresh and upgraded databases; do not rewrite old migrations or backfill fabricated packs. Enable selected entitled organisations only after local acceptance. Archive through ordinary UI; no destructive down-migration or evidence cleanup during rollback. Disable pack/concierge flags independently while preserving existing manual content/calendar work and truthful historical records.

| Decision                       | Proposed treatment                                                                                                                 | Blocks                                                          |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Pack schema/workflow           | Approve this contract by directing its implementation; M0 is the first vertical slice                                              | M0–M3                                                           |
| Commercial scope               | Current prices/allowances unchanged; every concierge pilot needs agreed output formats, limits, language, revisions and turnaround | A real paid concierge promise, not synthetic M0/M1 work         |
| File channel and data handling | NGO-authorised private handoff and project India-hosting policy; no raw beneficiary media in initial rendered pilot                | Real rendered-file review/delivery; not local metadata fixtures |
| Retention/erasure              | Follow the repo's policy process; determine review/artifact/delivery evidence retention before a real-data production pilot        | Production personal-data pilot                                  |
| Automatic media/rendering      | Storage, protected downloads, binary verification, broader consent and isolated render capacity need a separate contract/ADR       | Later automation only                                           |

Definition of done: an entitled NGO can track the seven agreed items, accept exact source and finished-file versions where applicable, and inspect truthful manual-delivery history, while current plan, quota, role, consent and tenant gates hold and no unimplemented rendering/storage/publication capability is implied.
