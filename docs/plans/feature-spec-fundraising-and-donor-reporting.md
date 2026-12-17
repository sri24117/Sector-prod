# Feature specification: fundraising outcomes and donor reporting

Date: 2026-12-17. Status: PROPOSED implementation contract.

Requested deliverable: a specification and build plan for embedding the founder's fundraising, reporting, readiness and automation ideas into SEctOr. This specification defines proposed behavior; it does not claim the features are implemented or approve a production deployment. Companion: [execution plan](implementation-fundraising-and-donor-reporting.md).

## 1. Goal, user and product boundary

Help an NGO communications generalist turn programme evidence into an approved donor update and an outreach campaign, then record what actually happened. The first useful outcome is: "I prepared this month's donor update and can show the evidence behind its figures."

The primary user remains the NGO comms/generalist staff member. An owner reviews evidence and manages access. Programme staff supply aggregate facts; fundraising staff reconcile campaign results. A viewer reads permitted summaries without export or mutation rights. Finance/legal workflows are supporting inputs, not a new primary product.

Purchasing hypotheses to test: less time assembling donor updates; fewer corrections and approval chases; clearer campaign follow-up. The screenshot's willingness-to-pay ratings are hypotheses, not validated demand or a new product KPI.

Non-goals for the first release: donor CRM, payment collection, recurring giving, tax receipts, statutory filing, legal eligibility decisions, automated publication/email, donor-level tracking, cookies/pixels/redirect analytics, payment attribution, government verification, causal impact studies, new infrastructure or mandatory AI.

## 2. Baseline and relationship to existing plans

| Area                 | Implemented baseline                                                                      | Proposed extension                                                                             |
| -------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Content Studio       | Facts, manual/optional AI drafts, brand voice, revision approval, consent gates, download | Structured programme evidence and a donor-update workflow                                      |
| Campaign Studio      | POST /campaigns inserts calendar items for one draft across channels                      | Persistent campaign groups, goals, destination links and monthly organisation-reported results |
| Brand & Peers        | Ephemeral comparison of six public homepage signals                                       | Keep as supporting website research; link from the audit journey                               |
| Organization Profile | Self-declared statutory fields; operations-confirmed FCRA is separate                     | Later document metadata, internal review and recorded-date reminders                           |
| Dashboard            | Audit-oriented next action and runtime readiness                                          | A next action linked to the current campaign/report blocker                                    |
| Integrations         | Optional Postiz draft handoff; live Ads gateway unavailable                               | Later independently scoped donation/form connectors                                            |

Extend [campaign lifecycle spec 02](../superpowers/specs/2026-11-28-mvp-next/02-campaign-studio-lifecycle.md), reusing its CampaignGroup/CampaignItem concepts and backward-compatible endpoint strategy. Do not create a parallel FundraisingCampaign model. Manual publication history from that spec is a separate later slice, not a prerequisite for recording programme evidence.

Extend [outcome-history spec 07](../superpowers/specs/2026-11-28-mvp-next/07-next-actions-and-outcomes.md). Its OutcomeEvent represents product transitions such as exports and verified fixes. Financial totals and programme results must not be written into that event as generic "success" counts.

The [2026-12-17 pricing decision](starter-audit-offer-2026-12-17.md) supersedes older tier names: Free; Starter ₹1,999 once; Growth ₹5,999/month; Pro ₹12,999/month; Max ₹21,999/month, plus GST. Existing annual prices, allowances, upgrade credit and waitlist promises remain unchanged. No new pricing or higher-tier promise is confirmed here.

## 3. Release slices and dependencies

| Slice | Deliverable                                                                        | External dependency                                       | Exit condition                                                                                          |
| ----- | ---------------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| R0    | Shared contracts, pilot flags, fixtures and compatibility tests                    | None                                                      | Five-tier/role matrix and existing routes are protected                                                 |
| R1    | Campaign goals, tagged destination links and reviewed manual monthly results       | NGO supplies its destination URL and source evidence      | One campaign can be planned and its organisation-reported result inspected without invented attribution |
| R2    | Programme evidence → deterministic donor-update draft → approval → PDF/text export | None; manual path uses existing stack                     | A sourced report is exported, and stale facts or revoked consent block a later export                   |
| R3    | Document readiness metadata and in-app recorded-date reminders                     | Founder confirms access and review policy                 | A team can see missing/needs-review/date-passed documents without implying legal certification          |
| R4    | Verified payment/form sync, optional AI assistance, CRM and outbound automation    | Separate provider, privacy, cost and permission decisions | Provider-specific acceptance and reconciliation proof                                                   |

The first customer pilot is R1 + R2. R1 and R2 work without a paid API, configured LLM, connected Postiz, live Google Ads, or a new service. R3/R4 decisions must not delay the manual reporting pilot.

## 4. User journeys

### Campaign planning and results

1. In Campaign Studio choose "Create campaign". Enter name, objective, audience, goal (donations, volunteer signups or enquiries), optional target and dates.
2. Add a destination URL and preview the final link. Show one link per selected channel, with campaign/source/medium tags where the destination supports them.
3. Attach existing drafts/calendar items. Continue editing and approving in Content Studio. Creating a campaign or link consumes no content pieces.
4. Export an approved pack or use the existing permitted Postiz draft handoff. Planned, exported, staged and human-confirmed publication remain distinct states.
5. Record a monthly result with its reporting period, metric, value, source reference/note and explicit review. The result label is "Organisation-reported", including after internal review.
6. Open the evidence behind a displayed result or append a correction. Archive a campaign without erasing its content or evidence.

An ungrouped "Plan without a campaign" path and the existing POST /campaigns contract remain available. Existing calendar entries are not silently grouped, published or attributed.

### Programme evidence and donor update

1. In Content Studio open "Programme evidence" and add a monthly update: programme label, reporting month, observations and aggregate metrics with sources.
2. Distinguish activity (sessions held), output (participants completing training) and outcome (measured change, with method and measurement date). Attendance alone is not automatically described as impact.
3. Review the facts. Select reviewed updates and optional reviewed campaign results for the same reporting month.
4. Choose "Prepare donor update". A deterministic template inserts approved facts and provenance. Missing data says "Not recorded"; zero is used only when explicitly recorded.
5. Edit the narrative, declare anyone featured and review the complete version. Changing source evidence or report copy makes approval stale.
6. Download a PDF or text after server-side approval, source-version and current-consent checks. Save the approved version's snapshot and retain a visible history.

The PDF contains organisation/period, programme evidence, separately labelled campaign results, team-written learning/next steps and public-safe source labels. Private evidence URLs, credentials, consent notes and raw donor details do not appear in donor-facing exports.

## 5. Measurement and truthfulness contract

| Fact                        | R1/R2 source                        | Required label / limitation                                                        |
| --------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------- |
| Campaign target             | User-set target                     | A target is not money raised or a forecast                                         |
| Tagged link                 | URL builder                         | Link prepared; no measured click count                                             |
| Draft/export/Postiz receipt | Existing workflow state/receipt     | Never presented as publication, reach or a conversion                              |
| Donation amount/count       | Reviewed manual summary with source | Organisation-reported; not payment-provider verified or attributable to a channel  |
| Volunteer/enquiry count     | Reviewed manual summary with source | Organisation-reported; no individual identity tracking                             |
| Programme metric            | Reviewed programme update           | Reported activity/output/outcome and measurement method; no inferred causal impact |
| No result supplied          | No current reviewed source          | Not recorded, not zero                                                             |

R1 has no click collector or public redirect endpoint. UTM parameters alone do not prove donation completion or causation. Do not invent click/conversion-rate charts, divide by an unknown denominator, add incompatible units, count superseded revisions twice, or total different currencies.

Display manual campaign results separately; do not calculate an organisation-wide money total by adding campaigns whose underlying sources may overlap. Likewise, attendance counts are not unique beneficiaries or donors. Aggregate-only inputs cannot establish deduplicated people counts or cross-campaign transaction reconciliation; those claims are outside R1/R2.

R1 money is INR only, represented as integer paise in PostgreSQL bigint and decimal strings in JSON. Reject negative/fractional paise and unsafe numeric coercion. Count metrics are non-negative integers. Reporting periods are calendar months in Asia/Kolkata; instants are stored in UTC. Result/evidence inputs include a coverageThrough date within that month and no later than today in Asia/Kolkata. A date earlier than month-end stays visibly partial/month-to-date, including in exports; time passing does not silently make the source a complete month.

Manual result grain is campaign + reporting month + metric. There is one root per grain and one non-branching correction chain. The dashboard uses the latest reviewed, non-voided result; a pending correction is visible and blocks fresh report approval/export referencing that series until resolved. Results remain organisation-reported after internal review. A later connector cannot let a browser submit provider-verified assurance.

## 6. Proposed data model

All new tenant records include organizationId, scoped indexes and actor/time metadata. Names below are proposed Drizzle records, not existing tables. Allocate migration filenames only when implementation starts.

| Record                 | Minimum fields                                                                                                                                                                                                                                                                        | Integrity contract                                                                                                                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CampaignGroup          | id, organizationId, name, objective, audience, goalType, targetAmountPaise or targetCount nullable, destinationUrl nullable, taggingMode (utm/unmodified), startDate/endDate nullable, active/archived, revision, createdBy/At, updatedAt                                             | Reuse spec 02; ordered dates; mutually appropriate target type; optimistic revision                                                                                                                   |
| CampaignItem           | id, organizationId, campaignGroupId, calendarItemId, plannedAssetRevision, createdAt                                                                                                                                                                                                  | Reuse spec 02; same-tenant group/item/asset; at most one group per calendar item                                                                                                                      |
| CampaignResultRecord   | id, organizationId, campaignGroupId, period, coverageThrough, metric, valuePaise or valueCount, sourceLabel, restricted sourceReference nullable, evidenceNote, draft/reviewed/voided, revision, reviewedBy/At, supersedesId nullable, createdBy/At, updatedAt                        | Server fixes assurance to organisation-reported; one root per grain and one successor per predecessor; reviewed factual values are immutable; draft edits use expected revision; void requires reason |
| ProgrammeUpdate        | id, organizationId, programmeLabel, period, coverageThrough, summary, bounded typed metrics JSON, public-safe sourceLabel, restricted sourceReference nullable, evidenceNote, draft/reviewed, revision, reviewedBy/At, archivedAt nullable, withdrawnAt/reason nullable, createdBy/At | Aggregate facts only; each metric has kind, label, unit, actual nullable, target nullable and source; outcomes also need method/date; editing resets review                                           |
| DonorReportVersion     | id, organizationId, reportKey, version, previousVersionId nullable, period, contentAssetId, assetRevision, sourceSelection, sourceSnapshot, sourceFingerprint, approvedSnapshot nullable, approvedBy/At, draft/approved/archived, createdBy/At                                        | One linear version chain; approved snapshot is immutable; pins source IDs/revisions, values, copy and beneficiary declarations; report keys never cross tenants                                       |
| WorkflowRequestReceipt | id, organizationId, operation, requestKeyHash, requestBodyHash, resultIds, createdAt                                                                                                                                                                                                  | Generalises the proposed CampaignRequestReceipt into one table for these workflows; unique tenant/operation/key; stored atomically with mutation                                                      |

Programme metric JSON is a validated domain schema, not an arbitrary AI payload. Initial proposed engineering bounds: 25 metrics/update, 20 programme updates and 50 campaign result records/report; 120-char labels, 2,000-char evidence notes and 2,048-char URLs. These are payload/rendering bounds, not subscription allowances. Reject oversize input before expensive work; test boundary values.

Archiving programme evidence hides it from new selection without erasing its review or invalidating an otherwise unchanged historical snapshot. Withdrawal is a separate explicit action with a reason; it blocks later exports that depend on that evidence. Every review/withdrawal/draft edit checks the expected revision and participates in the source/export concurrency gate.

Use compound tenant foreign keys/unique constraints where feasible, plus scoped repositories for every supplied identifier. Cross-tenant references fail as not found. All status changes and review/void/correction actions record security events using IDs/revisions, not full PII or content bodies.

No raw file storage or document uploads in R1/R2. Source references are restricted text/URLs; no automatic fetch, preview, iframe or external AI ingestion. Existing reports table remains the website-report store; do not overload it with donor reports.

## 7. Drafts, quota, approval and export

Add the proposed ContentAsset kind donor_update and its explicit story-consent mapping. A first report draft creates one normal content asset and consumes one piece of the existing allowance. Programme facts, campaign/results metadata, edits, corrected report versions and repeat downloads consume no extra pieces. Later AI regeneration is outside this release; no unlimited paid-model loop is introduced.

All content-creation paths, including the report builder, must share one per-organisation transactional quota/admission boundary. Concurrent manual/AI/report creation with one remaining piece cannot create two assets. A report mutation and its idempotency receipt commit in the same transaction.

Generic content create/generate endpoints must not create donor_update without report sources. Report-specific edit/approve/export routes reuse shared content validation and consent services. Generic mutation/export routes for donor_update return a report-workflow action/error or delegate to the exact same report-aware gate; they cannot bypass source approval. Library actions link to the report editor/review screen. Donor-update assets cannot be attached to public posting campaigns or handed off to Postiz in this release; create a separately reviewed social draft when needed.

Approval checks expected asset revision and a canonical fingerprint of selected source IDs, revisions and reviewed values. Source updates, source withdrawal, pending corrections or changed asset copy produce stale status. An approved snapshot is preserved historically, but a new export needs current source review and current consent; starting a new version never rewrites an old approved snapshot.

On export, re-read the current sources/asset/consents inside the guarded transaction and render the pinned snapshot. Concurrent source edits and consent revocation must serialize with the export eligibility check; mutating routes must take the same documented per-organisation export gate lock. No database lock is held across provider network calls. Existing exported files cannot be recalled; revocation blocks subsequent exports and presents follow-up guidance.

Unknown asset kinds, missing consent mappings, stale revisions or partially failed source lookups fail closed. AI, if added later, cannot approve evidence, generate numeric facts, verify a payment or authorize export.

## 8. Proposed API

All routes are authenticated and organisation-scoped. Owner/staff mutate and export; viewers receive permitted read-only summaries. Pilot R1/R2 use existing content entitlement (Growth/Pro/Max) plus an internal organisation rollout flag. Free/Starter receive locked states, never paid records or misleading zero totals. Existing distribution and FCRA gates remain independent.

| Endpoint                                | Contract                                                                                |
| --------------------------------------- | --------------------------------------------------------------------------------------- |
| GET/POST /campaign-groups               | Paginated summaries / create group with goal and optional destination                   |
| GET/PATCH /campaign-groups/:id          | Scoped detail / expected revision plus edits or archive                                 |
| POST /campaign-groups/:id/items         | Atomic attach or multi-channel planning; preserve spec 02 semantics                     |
| POST /campaign-groups/:id/links/preview | Validate and return direct channel URLs; no persistence, redirect, fetch or visit count |
| GET/POST /campaign-groups/:id/results   | Result history / create a draft monthly metric or correction                            |
| PATCH /campaign-results/:id             | Edit a draft only, using expected revision; reviewed values require a correction record |
| POST /campaign-results/:id/review       | Expected version/head, source attestation; reviewed remains organisation-reported       |
| POST /campaign-results/:id/void         | Reason and expected head; retain historical evidence                                    |
| GET/POST /programme-updates             | Bounded monthly list / create aggregate update                                          |
| GET/PATCH /programme-updates/:id        | Scoped detail / expected revision; reset review on change                               |
| POST /programme-updates/:id/review      | Explicit review of current revision and sources                                         |
| POST /programme-updates/:id/withdraw    | Expected revision and reason; retain evidence and block dependent exports               |
| GET/POST /donor-reports                 | List report groups / create initial draft from current reviewed source IDs              |
| GET/PATCH /donor-reports/:id            | Version detail / edit current draft through content services                            |
| POST /donor-reports/:id/revisions       | New draft version using the existing asset; keep earlier approved snapshot              |
| POST /donor-reports/:id/approve         | Expected asset revision and source fingerprint; atomically freeze approved snapshot     |
| POST /donor-reports/:id/export          | Recheck eligibility; return application/pdf or explicit text download                   |

Mutating creation/review/version routes require Idempotency-Key. Same key/body replays the committed result; changed-body reuse returns 409. Receipts remain with their parent records for the pilot; do not add a TTL that permits duplicate reports or financial summaries. Domain uniqueness remains authoritative even if a request times out after commit.

Lists default to 25 and cap at 100, with stable cursor ordering. Standard errors: 400 invalid input, 401 unauthenticated, 403 role/plan, 404 missing/other tenant, 409 stale revision/idempotency conflict/source review/consent blocker, 429 bounded admission. Error bodies expose permitted record references and recovery actions, never another tenant's data. Preserve form input on all recoverable failures.

Destination rules: HTTPS, no embedded credentials, no unsafe/internal destination, no PII in campaign tags; preserve unrelated provider query parameters. Preview modifications before use. For signed/restricted checkout URLs whose query contract is unknown, keep the original URL and say tagging unavailable. Do not promise support for a provider until its URL contract has been checked. External URLs open with safe link attributes; server does not follow or proxy them.

### First-release request shapes

Use strict object schemas. Server-generated IDs, organisation, assurance, review actors/times and approved snapshots are never writable request fields. The following examples are fictional contract examples, not live results.

Creating a campaign uses goalType donations/volunteers/enquiries. A donation goal accepts targetAmountPaise; the other goals accept targetCount. Either target may be omitted. destinationUrl and taggingMode are saved with the group and group edits use expectedRevision. The server fixes utm_campaign to an opaque campaign identifier and source/medium to the supported channel; no free-form names or beneficiary data are placed in tags.

```json
{
  "name": "November reading programme",
  "objective": "Invite support for the next reading circle",
  "audience": "Existing local supporters",
  "goalType": "donations",
  "targetAmountPaise": "10000000",
  "destinationUrl": "https://example.org/support",
  "taggingMode": "utm",
  "startDate": "2026-11-01",
  "endDate": "2026-11-30"
}
```

Creating a result uses exactly one of valuePaise/valueCount. Allowed metrics are donation_amount (paise), donation_count, volunteer_signups and enquiries (counts). Source labels/references and coverageThrough are required for review. A correction also supplies supersedesId and expectedPredecessorRevision; the server checks the predecessor is the same tenant/campaign/month/metric and the current head. Draft edits use expectedRevision.

```json
{
  "period": "2026-11",
  "coverageThrough": "2026-11-30",
  "metric": "donation_amount",
  "valuePaise": "2500000",
  "sourceLabel": "November reconciled donation summary",
  "evidenceNote": "Aggregate entered from the NGO's reconciled summary."
}
```

Programme update creation supplies programmeLabel, period, coverageThrough, summary, sourceLabel, optional restricted sourceReference/evidenceNote and metrics. Each metric has a unique local key, label, kind (activity/output/outcome), unit, actual and optional target, plus its source label. Outcome metrics also require measurementMethod and measuredAt. Numeric values must be finite, units explicit and duplicate metric keys rejected; programme metrics never substitute for payment ledger entries.

Report creation supplies period and sourceSelection containing programmeUpdates and campaignResults arrays of id/revision pairs; at least one programme update is required. The server validates the same reporting month and current review state, derives the content body/snapshots, and admits the content piece transactionally. Subsequent report review supplies expectedAssetRevision, expectedSourceFingerprint and confirmReview: true. Approving/exporting any selected partial-period source keeps that coverage visibly partial. Internal source references never appear in public-safe export labels.

### Recovery examples

- A changed source returns 409 source_changed with permitted source IDs and an action to refresh/review; it does not silently substitute new figures.
- An existing receipt with a different request body returns 409 idempotency_conflict; a matching replay returns the original IDs before attempting another quota admission.
- Revoked consent returns 409 consent_required and the permitted report-review action; no PDF bytes, provider handoff or new approved snapshot are emitted.
- Editing an approved report returns 409 new_report_version_required until a new draft version is opened; the previous approved snapshot remains unchanged.

## 9. UI and accessibility

Use the existing AppShell, navigation and design tokens. Campaign Studio gains campaign list/detail, goal/result cards and a short next-action checklist. Content Studio gains Programme evidence and Donor updates entry points; its current manual drafting path stays easy to find. Keep Brand & Peers within the existing research/audit journey, with route compatibility; no mandatory sidebar rename is part of R1/R2.

Each screen has one primary action. Show provenance beside every result and the source/fingerprint blocker beside an unexportable report. Loading is not zero; missing data and provider-unavailable states are distinct. A report can be completed entirely manually.

Check 320, 390, 768, 1024 and 1440 CSS px plus phone landscape. No horizontal page overflow; use stacked cards for editable data. Fields have labels, controls at least 44 CSS px targets, visible keyboard focus, dialog focus containment/return, readable contrast and status text beyond colour. Long organisation names, links, source labels, empty histories and denied roles have explicit states. Internal navigation preserves the mounted shell.

## 10. R3: document readiness and reminders

Propose a DocumentReadiness record containing organizationId, document kind/label, restricted external reference, named responsible member, user-entered due/valid-until dates, revision and internal review metadata. No upload service or automatic document classification is included. Unconfirmed dates show unknown; a passed recorded date says "Recorded date passed—review needed", not "legally non-compliant".

Start with an in-app due list computed in Asia/Kolkata. "Reviewed internally" identifies the actor/date and is separate from SEctOr operations/government verification. New routes cannot write existing fcraConfirmedAt or unlock Ads. Source links/identifiers are owner/staff-only; viewer summaries omit restricted references.

R3 needs the founder's document/access scope and retention decision before implementation. Email reminders, professional verification and uploaded sensitive files are separate dependent work. Existing platform Resend mail is not silently repurposed as an NGO donor-broadcast channel.

## 11. R4: connector-backed outcomes and automation

Donations remain in each NGO's own provider account, separate from SEctOr subscription invoices and the Starter upgrade credit. Add a provider adapter only after account-linking, webhook authenticity, test/live separation and supported metadata have been verified. No generic CRM or payment service is added now.

Normalize the smallest permitted payment/form event after signature validation. Organisation identity comes from the authenticated provider connection, not an untrusted payload field. Namespace deduplication by organisation + provider account + event ID; handle retries, out-of-order events, refunds/reversals and reconciliation explicitly. Never persist/log raw webhook PII as a convenience.

Use verified campaign metadata only when the provider supplies it. Unmatched transactions remain unassigned; do not guess attribution from timing or a link click. A manual/provider-source cutover is explicit and cannot sum both versions of the same reporting series. Provider-confirmed payment is still different from independently proved marketing causality.

Later CRM sync, thank-you drafts and optional AI reuse aggregate evidence through connectors. Donor communications, consent, sender identity and retries require their own approved contracts. Formal receipts and filing rules require domain review. Google Ads availability remains controlled by the actual gateway/provider state; plan access alone never enables it.

Design references, to re-check when implementing a live adapter: [Razorpay hosted pages](https://razorpay.com/docs/payments/payment-pages), [webhook validation](https://razorpay.com/docs/webhooks/validate-test), [Google meaningful conversions](https://support.google.com/nonprofits/answer/9841491), [CiviCRM capabilities](https://civicrm.org/will-civicrm-meet-your-needs).

## 12. Security, reliability and retention

- Scope every query and supplied foreign ID to the authenticated organisation, including worker jobs, PDF exports, source links, correction chains and idempotency receipts. Test compound references, not just top-level route IDs.
- Reuse existing owner/staff/viewer roles and server plan gates. Do not create a donor login or reviewer privilege system.
- Keep raw donor/beneficiary PII out of aggregate inputs and AI. Explain that free-text fields are not an automatic anonymisation guarantee; no external model is involved in the first release.
- Preserve existing name/photo/quote consent policy and current checks on every permitted export. Snapshot beneficiary declarations so editing a source cannot remove a needed check from an older report.
- Use existing Postgres, Redis, API and worker. PDF rendering reuses the installed PDFKit approach; no headless service is needed. Escape preview values; no scripts, remote images/fonts or fetched private evidence in exports. Validate supported fonts and wrapping before promising multilingual PDFs.
- Archive rather than hard-delete through ordinary pilot UI. Retention/erasure of actor-linked evidence, reports and future private files needs a documented policy before a production data pilot; do not infer regulatory retention periods or treat an implementation archive as a legal retention policy.
- Pilot capabilities are server-controlled and independently switchable for campaigns/results, evidence and reports. A disabled later integration does not block manual work. Bounded source/report sizes, safe errors and request timeouts protect the existing small-host topology.

## 13. Acceptance and verification

| ID   | Observable acceptance criterion                                                                                                                                                             |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC01 | A Growth owner creates a goal-led campaign and plans an existing draft on two channels without consuming another piece; legacy POST /campaigns behaves unchanged.                           |
| AC02 | Direct tagged URLs preserve permitted existing parameters; unknown signed destinations remain unmodified; no click or donation count is invented.                                           |
| AC03 | A reviewed monthly result is labelled organisation-reported with a source; missing is unknown and explicit zero remains zero. Corrections replace, rather than add to, current totals.      |
| AC04 | Two concurrent/retried writes cannot create a second root, correction branch, campaign attachment or report version. A mismatched request-key replay returns 409.                           |
| AC05 | A report built from reviewed same-month evidence produces matching preview/text/PDF figures and source labels without an AI key or provider connection.                                     |
| AC06 | A first report draft consumes exactly one content piece. A concurrent report/manual creation with one piece remaining admits one. Edits/new versions/downloads do not consume extra pieces. |
| AC07 | Changed/withdrawn evidence, pending corrections, stale copy or revoked consent blocks a new export, including direct generic-content endpoints. Historical snapshots are not rewritten.     |
| AC08 | Free/Starter cannot read or mutate paid records; viewers cannot write/review/export. Every supplied campaign/item/result/update/report/receipt ID has a cross-tenant negative test.         |
| AC09 | Donor reports cannot be sent to Postiz or treated as campaign social assets. The existing normal social-post approval/export/handoff journey still works.                                   |
| AC10 | Portrait/landscape/desktop and keyboard users complete create → evidence → review → report → export; errors preserve input and clearly explain the next action.                             |
| AC11 | No backfilled campaign, publication, donation, click or exact outcome is fabricated from old calendar/content status. Demo records and their reported results are unmistakably fictional.   |
| AC12 | Disabling the pilot restores current UI paths without data deletion or entitlement/pricing changes. Fresh and upgraded databases pass the same contract checks.                             |

Use literal shared rule tests, DB constraints/concurrency tests, API happy/failure/401/403/404 tests and one full public API-to-PDF/browser journey. Plant a defect in the allowance/source/tenant gates and show the relevant check fails before claiming the sampled property is covered. Provider sandboxes cannot establish live payment or production workflow acceptance.

Pilot measurement: observe five NGOs completing a real monthly update and campaign follow-up; record preparation/review time, corrections, report exports, voluntary repeat use and actual paid renewal interest. Establish their current baseline first. No conversion uplift, hours saved or revenue target is advertised before measurement.

## 14. Decision register and definition of done

| Decision | Proposed direction / unresolved item                                                                                                                       | Dependent scope                           |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| D01      | R1/R2 schema, manual results, frozen report versions and new donor_update kind as defined above; approve by directing implementation of this specification | R0–R2                                     |
| D02      | Pilot under existing Growth+ content access and existing allowance; no repricing or changes to current Starter                                             | R0–R2 rollout                             |
| D03      | Production evidence/report retention and erasure procedure: HUMAN DECISION REQUIRED; synthetic/local fixtures can proceed                                  | Real-data production pilot, private files |
| D04      | Document kinds, allowed readers/reviewers and paid-tier placement: HUMAN DECISION REQUIRED                                                                 | R3                                        |
| D05      | NGO-owned provider, connection model, supported campaign metadata, sender rules and any costs: UNKNOWN until selected and tested                           | R4 only                                   |
| D06      | Pro/Max new allowances/pricing promises, automated receipts and legal/filing rules: not decided by this spec                                               | Later commercial/regulated scope          |

Done for the first release: an entitled NGO can prepare, review and export a truthful sourced donor update and inspect its campaign's explicitly organisation-reported results, while all existing plan, role, quota, consent and tenant boundaries continue to hold. A separate real-data pilot and provider proof are required before broader outcome claims.
