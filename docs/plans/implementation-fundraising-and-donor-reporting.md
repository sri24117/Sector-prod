# Implementation plan: fundraising outcomes and donor reporting

Date: 2026-12-17. Status: PROPOSED; documentation deliverable, not a record of completed implementation.

Contract: [feature specification](feature-spec-fundraising-and-donor-reporting.md). Current pricing: [Starter launch decision](starter-audit-offer-2026-12-17.md). Existing architecture: one web/API/worker, PostgreSQL and Redis. No new framework, service, auth design or payment processor in R1/R2.

Next-build addendum, 2026-12-18: start with [Monthly Content Packs](feature-spec-monthly-content-packs.md), reusing P0 and the CampaignGroup foundation of P1 below. Its M0–M3 slices deliver the seven-item checklist, reviews and concierge manual-delivery tracking first. Fundraising result records, programme evidence and donor reporting remain later proposed work; they are not prerequisites for the pack pilot.

## Objective and first release

Deliver a manual, evidence-backed workflow: programme facts → reviewed donor update → campaign goal/link → reported result → next monthly update. First release is R1 + R2. Ship small vertical slices behind server-controlled per-organisation pilot flags; preserve the ordinary content/calendar paths.

The current baseline has no campaign grouping, donation attribution, programme evidence store or donor-report version store. Migration 0010 belongs to the pricing change. Read the live journal when implementing; do not pre-allocate or rewrite migration numbers in this plan.

## Build sequence

| PR  | Slice and work                           | Main changes                                                                                                                              | Must pass before proceeding                                                                                       |
| --- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| P0  | Contract and regression baseline         | Agree D01/D02, fixtures, shared input/state contracts, pilot capabilities, review current quota/export transaction boundaries             | Existing five-tier pricing/auth/content/calendar/Postiz tests; no production migration or paid API call           |
| P1  | Goal-led campaign vertical slice         | CampaignGroup/Item/WorkflowRequestReceipt; scoped repos, group APIs, campaign list/detail and direct link preview                         | AC01, AC02, AC04, AC08, AC12; unchanged legacy POST /campaigns                                                    |
| P2  | Organisation-reported campaign results   | Monthly result/correction model, source/review/void APIs, labelled result cards                                                           | AC03, AC04, AC08, AC11; unknown/zero/money precision and concurrency cases                                        |
| P3  | Programme evidence vertical slice        | ProgrammeUpdate schema/repo, structured aggregate forms, review/revision handling                                                         | Same-month source selection, no automatic impact claims, tenant and review tests                                  |
| P4  | Donor-update builder and guarded exports | donor_update kind, report version/snapshot model, deterministic template, shared quota/consent services, review and PDF/text endpoints/UI | AC05–AC09, AC11; stale-source, revoked-consent, concurrent quota and direct-route bypass tests                    |
| P5  | Integrated pilot and operator handoff    | Dashboard next actions, truthful readiness, synthetic per-plan seeds, accessibility, rollback/runbook and acceptance record               | AC01–AC12 in an integrated API/browser journey; full required checks and controlled pilot evidence                |
| P6  | Document readiness                       | Only after D04; metadata/reference UI and in-app recorded-date reminders, no file uploads or legal status engine                          | No path updates fcraConfirmedAt or opens unavailable Ads; review/date/role/source-link tests                      |
| P7+ | Verified outcomes and automation         | Only after D05/D06; per-provider adapter and reconciliation, then CRM/outbound work as separately approved                                | Authenticated/deduplicated sandbox events, refund/out-of-order/unmatched cases, followed by controlled live proof |

P6/P7 are later releases, not hidden prerequisites for P1–P5. Do not estimate calendar delivery dates until P0 confirms actual dependencies and a vertical slice has been measured.

## P0 — establish contracts without changing the offer

- [ ] Read the current shared plan table and pricing contract; protect Starter's one-time scope, annual subscription prices, 30-day credit, Growth's 15-piece allowance and Pro/Max waitlist status.
- [ ] Reuse existing content and distribution gates. Add pilot capability booleans, not a second plan table. Pilot inclusion never overrides a missing entitlement or role.
- [ ] Define deterministic shared schemas for campaign goals, reporting month, metrics, result assurance, source references, report fingerprints and standard errors.
- [ ] Record which routes presently own quota admission, content revision, consent reads and export transitions. Specify the shared transaction/lock key used by all paths before adding a report path.
- [ ] Create fixture scenarios: Growth owner, Growth viewer, Free, audit-only Starter, Pro/Max with missing providers, two different organisations, exhausted allowance, unknown/zero results, stale facts and revoked consent.
- [ ] Approve D01/D02 once for the named first-release contract; routine implementation details within that contract do not require repeated product approval. D03–D06 gate only their stated dependent work.

## P1/P2 — campaign planning and manual results

- [ ] Generate additive migrations and current Drizzle snapshots for the proposed campaign/receipt/result records; test fresh and upgraded databases. Existing calendar items stay ungrouped.
- [ ] Extend scopedDb with scoped group/item/result methods. Use compound tenant constraints plus validated joins for supplied foreign IDs.
- [ ] Implement group create/edit/archive, item attachment and request receipts in atomic transactions. Do not accept client-supplied organisation, verified assurance, actor, review timestamp or immutable IDs.
- [ ] Keep POST /campaigns payload/response intact; new grouping lives under /campaign-groups. Do not introduce a public redirect/tracking endpoint.
- [ ] Implement pure direct-link preview with HTTPS/safety checks, controlled tags and a non-modifying fallback for unknown signed URL contracts. No provider call or API key is needed.
- [ ] Add result draft/review/void/correction. Constrain root grain and one successor per predecessor. Serialize concurrent corrections, and retain the source/provenance chain.
- [ ] Store monetary values exactly as integer paise; expose JSON decimal strings. Test ₹0, paise precision, large bigint values, negative/fractional input, unknown values and invalid date/month boundaries. Validate coverageThrough and preserve partial-period labels in summaries and exports.
- [ ] Build campaign list/detail cards with target versus organisation-reported result. Never show conversion rate, traffic, independently verified donations or publication without the required source.

## P3/P4 — programme evidence and donor updates

- [ ] Implement structured monthly programme facts, internal review and revision invalidation. Keep activity/output/outcome definitions visible in the form.
- [ ] Keep evidence aggregate-only. Source links are restricted references; do not fetch them, mirror files, expose credentials or send their content to an LLM.
- [ ] Add donor_update exhaustively to validated asset kinds, consent mapping, API DTOs, shared/web labels and tests. Generic content creation and social distribution must reject this report-only type.
- [ ] Extract only the concrete content validation/admission/consent operations needed by both existing routes and reports; do not build a new workflow framework or generic report engine.
- [ ] Make all manual/AI/report first-draft creation share the same atomic quota lock. Reuse the original report asset for edits/new report versions so corrections do not consume new pieces.
- [ ] Add report source selection, source snapshots, canonical fingerprints and immutable approved version snapshots. Reject unreviewed, cross-tenant, wrong-month, voided or pending-correction sources.
- [ ] Create the first donor-update template deterministically. Distinguish campaign financial results from programme activities/outcomes. Insert "Not recorded" for missing values; never fill gaps with invented metrics.
- [ ] Build a report editor/review route using existing shell, fields and content services. Generic library actions route report assets here; generic APIs cannot bypass report source checks.
- [ ] Implement approval and repeatable PDF/text export with current source/asset/consent validation. Coordinate source-edit and consent-revocation paths with the same export gate; never hold the gate while calling an external provider.
- [ ] Render PDF with installed PDFKit, reusing the existing FCRA PDF implementation as a technical reference only. The new report is a donor update, not a legal eligibility report. Test font coverage, wrapping, page breaks and long values; no remote assets or scripts.
- [ ] Exclude raw private evidence URLs/consent records from donor-facing output. Retain enough public-safe source labels and snapshot values for reproducibility.

## Existing files expected to change

| Area               | Existing files                                                                                                                        | Purpose                                                                      |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Data               | packages/db/src/schema.ts; packages/db/src/tenant-scope.ts; packages/db/drizzle/meta                                                  | Additive models, tenant-safe repositories and constraints                    |
| API assembly       | apps/api/src/app.ts                                                                                                                   | Register new route modules and dependency-injected test boundaries           |
| Campaigns/calendar | apps/api/src/routes/campaigns.ts; apps/api/src/routes/calendar.ts                                                                     | Backward compatibility, grouping hooks and exclusion of report-only assets   |
| Content/consent    | apps/api/src/routes/content.ts; apps/api/src/content/consent.ts                                                                       | Shared quota/revision/consent operations and report-kind bypass protection   |
| Capabilities/help  | apps/api/src/routes/capabilities.ts; apps/api/src/routes/assistant.ts                                                                 | Role/plan/pilot-aware availability and grounded guidance                     |
| Shared exports     | packages/shared/package.json                                                                                                          | Export the new domain contracts explicitly                                   |
| Studios            | apps/web/src/lib/content-studio.tsx; apps/web/src/lib/content.ts; apps/web/src/app/campaigns/page.tsx                                 | Evidence/report entry points, kind labels and campaign views                 |
| Shell/dashboard    | apps/web/src/lib/ui.tsx; apps/web/src/app/layout.tsx; apps/web/src/app/dashboard/page.tsx                                             | Integrate routes without losing mounted navigation; one actionable next step |
| Readiness/styles   | apps/web/src/lib/capabilities.ts; apps/web/src/lib/plan-readiness.tsx; packages/shared/src/readiness.ts; apps/web/src/app/globals.css | Truthful availability and responsive existing design system                  |
| Fixtures/docs      | apps/api/src/lib/seed-plans.ts; README.md                                                                                             | Clearly synthetic examples and reproducible local testing                    |

The shared pricing table is a dependency to test, not an instruction to reprice or invent Pro/Max allowances. Verify current paths before editing; keep unrelated integrations and historical audit reports untouched.

## Proposed new files

| Area                | Files                                                                                                                                                                                                                                           |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared contracts    | packages/shared/src/campaign-outcomes.ts; packages/shared/src/programme-evidence.ts; packages/shared/src/donor-reports.ts                                                                                                                       |
| API routes          | apps/api/src/routes/campaign-groups.ts; apps/api/src/routes/campaign-results.ts; apps/api/src/routes/programme-updates.ts; apps/api/src/routes/donor-reports.ts                                                                                 |
| Domain services     | apps/api/src/lib/campaign-results.ts; apps/api/src/lib/donor-reports.ts; apps/api/src/lib/donor-report-pdf.ts; a small shared content-admission/review service only where both call sites need it                                               |
| Web                 | apps/web/src/app/reports/donor/page.tsx and focused campaign/evidence/report components under apps/web/src/lib; keep /content and /campaigns as existing entry points                                                                           |
| Tests               | Domain contracts under packages/shared/test; scoped/concurrency tests under packages/db/test; apps/api/test/campaign-groups.test.ts, campaign-results.test.ts, programme-updates.test.ts, donor-reports.test.ts and donor-report-system.test.ts |
| Deployment evidence | Additive generated migration(s); docs/runbooks/fundraising-reporting-pilot.md; output/audits/fundraising-reporting-acceptance-<date>.md                                                                                                         |

These are file-level proposals, not stubs to generate in advance. Create each module with the first working vertical slice. No connector is needed until P7.

## Transaction and API implementation checklist

- [ ] Map request → authenticate → plan/role/pilot gate → strict validation → scoped resource checks → optimistic revision → transaction/admission → receipt/security event → response.
- [ ] Commit request receipt with the affected rows. Replay after response loss returns original IDs; changed-body reuse and stale correction heads return 409.
- [ ] Keep link preview pure and non-mutating. Distinguish current approved source values from historic snapshots and pending corrections.
- [ ] Read the source version and consent state again at report approval/export. Do not rely on a browser-supplied "ready" boolean or an earlier capability response.
- [ ] An export/approval failure changes no quota, approved snapshot or external system; error messages preserve user input and identify only permitted blockers.
- [ ] Use bounded cursor lists and payload schemas; do not load all organisations or all historical snapshots into dashboard cards.
- [ ] PDF responses use a blob/binary client path with credentials and normal API error handling, not the JSON-only api helper as though it returns a PDF.

## Test matrix

| Level                       | Required cases                                                                                                                                                                                                    |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared literal/domain tests | Five-tier gates; goal/target compatibility; INR exactness; month boundaries; missing versus zero; metric-kind/source rules; canonical fingerprint ordering                                                        |
| DB integration              | Same-tenant foreign references; root/correction uniqueness; atomic request replay; stale revision conflicts; one remaining content piece across concurrent report/manual creation; rollback after partial failure |
| API integration             | Owner/staff happy path; viewer/Free/Starter denial; cross-tenant negative cases for every supplied ID; source edits/revocation; generic-route bypass; unsupported report-to-Postiz handoff                        |
| End-to-end system           | Campaign and evidence creation → reviewed manual result → deterministic report → edit/review → download → source correction → blocked export → revised report; no provider key                                    |
| PDF/rendering               | Matching preview/export numbers and provenance, escaping, long text, missing data, zero/large money values, pagination and supported fonts                                                                        |
| Browser                     | Portrait, landscape and desktop; long org names; keyboard/dialog behavior; empty/loading/error/retry; retained input; repeated export; manual path with unavailable providers                                     |
| Regression                  | Existing Starter invoice credit, plan demo logins, manual content/consent/calendar, full website reports, research unavailability, WordPress restore, Postiz idempotency and FCRA gates                           |

Run DB-backed API checks sequentially when they share the package test database. Do not run mutation jobs against that same database in parallel. Use a separate fixture database and fake connectors; test setup must not enable live provider credentials accidentally.

Required engineering commands: the affected package checks during each slice, then pnpm test, pnpm typecheck, pnpm lint and pnpm build at the release boundary. Never equate compilation or mocked tests with a verified real donation/provider outcome. Record browser and real pilot evidence separately.

## P5 — pilot, rollout and rollback

- [ ] Refresh the existing plan demos with unmistakably fictional campaigns, reported totals and evidence. No ordinary demo user bypasses role, tenant, plan, consent or quota gates.
- [ ] Provide a local seed/test guide and operator runbook. Unavailable connectors remain honestly unavailable, and the manual route stays usable.
- [ ] Before a real-data production pilot, resolve D03 retention/erasure, back up the database and obtain the existing production-deployment authorisation. Local/synthetic implementation can proceed without changing live data.
- [ ] Apply additive migrations, then deploy API with pilot UI off. Verify old clients and ungrouped calendar items. Enable the selected entitled organisation only after smoke checks.
- [ ] Observe the real user's previous process and new process: preparation/review time, corrections, exported report quality, voluntary repeat use and actual renewal interest. Report what was observed, not a projected uplift.
- [ ] Roll back by disabling the relevant pilot flag, preserving existing content/calendar access and all stored evidence. Keep the schema additive; no down-migration or evidence deletion during an incident. Deploy a compatible API if financial/source guards change.
- [ ] For future connectors, a rollback pauses admission/side effects and preserves deduplication/uncertain-event records. Never clear an idempotency ledger as a retry shortcut.

## Later work stays separate

P6 document readiness starts only after document types, readers/reviewers and retention are decided. Start with references and in-app reminders, not file storage or a compliance certification engine. Review status must not mutate FCRA confirmation.

P7 provider sync starts only after selecting an NGO-owned provider and verifying current official API/webhook contracts. Separate NGO donations from SEctOr billing. Specify signature validation, account-to-tenant binding, test/live boundaries, duplicate/out-of-order/refund reconciliation and unknown campaign attribution before any live ingestion.

AI text assistance, donor CRM sync, NGO outbound messaging, formal receipts and filing automation each need their named cost/privacy/permission/domain decisions. Existing Resend platform mail and incomplete Google Ads wiring are not assumed to supply those features.

## Definition of done and handoff

P1–P5 are done when AC01–AC12 are met, no old plan or content workflow regresses, a five-tier demo and complete manual report journey are reproducible, implementation/review findings are resolved, and the acceptance record distinguishes local fixtures, real-data pilot results and unverified integrations. The first implementation task is P0, followed immediately by the P1 campaign vertical slice; R3/R4 are not bundled into that first pull request.
