# Specification 07: next actions and truthful outcome history

Date: 2026-11-28. Status: PROPOSED extension of the existing dashboard. Slice A
uses current data; exact historical metrics in Slice B need approved event storage.
No new analytics vendor, product KPI or pricing rule is introduced.

## Goal and current behavior

The overview answers three questions: "What should I do next?", "What did we
complete?" and "What improved?" Each answer links to actual evidence and admits
when an outcome has not been measured.

The dashboard already has a prioritized audit-oriented nextStepFor function,
audit history and a persistent workspace shell. PlanReadiness already separates
entitlements from setup. Internal starter-metrics derives pilot counts from
existing product tables; it is an ops report, not a tenant-facing API.

An important limitation: content_assets has createdAt but no immutable export
time. Current exported status can revert to draft after editing. Existing pilot
queries use creation/current-status approximations for some time-windowed content
metrics. They must not be presented as an exact publication/export event history.

## Scope and slices

**A — actionable overview:** extend the existing decision function to cover the
current user's website setup, audits/fixes, content readiness, campaign/manual
posting and true integration availability. Show current-state counts with accurate
labels and source links. This can ship without creating event history.

**B — exact history:** record a minimal immutable outcome event at successful
server transitions, and use those timestamps for future time-windowed metrics.
Add manual publication evidence from spec 02 when available. Do not fabricate
events for old data or silently rewrite historical pilot reports.

Excluded: attribution modeling, donations/revenue estimates, website traffic,
cross-organization customer views, engagement charts without platform data, and
changing the approved North Star because a new feature became available.

## Next-action decision contract

Use deterministic rules, shared by the API/assistant/UI where needed. Input is a
bounded, authorized snapshot; output is title, reason, primary label/link,
required role/entitlement and source IDs. Never let an LLM set readiness or priority.

| Condition | Useful action | Constraints |
|---|---|---|
| No website saved | Complete organization profile | Role-appropriate control/link; do not send a viewer to an impossible write |
| Website exists, no audit | Run first audit | Basic audit does not acquire the full report's ownership prerequisite |
| A website write is applied but unverified | Inspect/re-check that change | Do not call it a completed verified improvement |
| A supported audit fix is available | Review manual steps, connect WordPress or review apply | Follow plan/connection/review state; no automatic mutation |
| A selected/due content item is blocked | Resolve review, stale revision or consent | Explain the actual reason; don't imply approval bypasses consent |
| Current approved item is ready | Export/manual posting or entitled Postiz handoff | A calendar date is a plan, not delivery |
| Draft is staged in Postiz | Review it in the provider, then record human publication | Use a verified provider link contract or show the receipt ID; do not invent a deep link |
| Core work is complete | Show recent evidence and an honest optional next check | No fake task to keep the user busy |

Keep one primary action. Contextual blockers are visible beside the item they
affect; one missing integration should not make unrelated manual work inaccessible.
Use stable ordering for ties (planned date then ID). Show why an action was chosen.
Preserve the user's last selected workflow in the existing session/navigation
where useful; no new onboarding questionnaire or task engine is needed.

## Proposed read API

`GET /workspace/overview` returns generatedAt, nextAction, capability/readiness
facts, current counts, recent permitted evidence and history coverage. Implement
it with scoped repositories, not the cross-tenant ops SQL report. Existing
dashboard endpoints can remain during a gradual switch; do not trigger duplicate
identity fetches or document navigation.

Free receives its audit/manual guidance and allowed plan information. Paid-only
sections return a locked/unavailable state rather than leaked data or a misleading
zero. A viewer receives read-only destinations. Bound history/page sizes and
query by organization/indexed dates; no per-card external provider fetches.

## Proposed exact-event model

OutcomeEvent minimum fields: id, organizationId, kind, resourceKind/resourceId,
resourceRevision or transitionIdentity, occurredAt (server), actorId nullable,
and a deterministic deduplication key. Allowed initial kinds: content_exported,
wordpress_fix_verified. PublicationRecord remains the separate manual publication
source; HandoffAttempt remains the separate staging source. Do not duplicate all
three meanings into one generic "success" event.

Insert the outcome event in the same database transaction as the successful
state transition where possible. Repeated download of one exported revision does
not emit another event; a rejected/stale/consent-blocked export emits none. A
verified-fix event requires successful re-crawl verification, not just a provider
write. Use a unique tenant/kind/resource/transition key for concurrent replays.
Store identifiers/timestamps, not content bodies, beneficiary names or request text.

## Metrics and sources

| Label | Value source and definition |
|---|---|
| Current drafts/approved/exported | Current tenant ContentAsset states; describe as current state, not events during a date window |
| Verified website improvement | Successful measured verification, linked remediation and before/after evidence; a later restore is visible |
| Staged destinations | Completed per-destination handoff receipts; not publication or an approved North Star outcome |
| Manually confirmed publications | PublicationRecord; explicitly labeled human-reported rather than independently verified |
| Seven-day North Star | Existing approved definition: distinct organizations with an export or verified fix in the last seven days; exact event time prospectively after Slice B |
| Starter activation | Existing approved definition: export or verified fix within 14 days of recorded paid Starter activation |

Store UTC instants and render Asia/Kolkata for local dates. Do not substitute
asset creation time, organization creation time or a click timestamp for an
export/fix/payment-activation event. For activation use the actual persisted
manual activation record; an ops-set plan with no reliable activation timestamp
has unknown activation coverage, not a guessed start date.

Do not backfill precise event times from old mutable status. Mark history coverage
as beginning at event instrumentation. Keep legacy estimates separately labeled
until the operator chooses a documented reporting cutover. Preserve demo exclusion
in the ops funnel report and test it; introducing a formal demo flag is a separate
schema decision rather than a silent change to the existing name-based rule.

Restore, later draft edits and consent revocation do not erase historical events.
They do change current readiness and whether a fix remains active. Display both
facts instead of implying a historical completed action is still applied today.

## UX, resilience and observability

One next-action card, a compact current-work summary, and a short evidence-backed
completion list. Every claimed improvement links to the underlying check/change;
no "brand strength +20%" or traffic uplift without a real measurement source.
Partial API failure leaves available sections usable with timestamp/refresh state.
Loading indicators must not render temporary zero counts as actual results.

Retain mounted navigation and local fonts. Check warm navigation/request counts
on the optimized build, keyboard use and shared phone/tablet criteria. Instrument
safe endpoint timings/failures; no new tracking service or client-supplied outcome
events. A browser cannot award itself a verified fix or exported outcome.

## Acceptance and rollout

- [ ] Fixture scenarios produce one stable, role/plan-correct next action and its
      actual reason; unsupported integrations never appear ready.
- [ ] Missing website/audit, stale review, missing consent, applied-unverified,
      provider-staged and manually published items have distinct correct states.
- [ ] UI/assistant/API agree on the same next-action evidence; foreign-tenant IDs
      and ops aggregates cannot appear in a customer's overview.
- [ ] Current counts remain accurate after edit/revocation/restore and are not
      mislabeled as timed history or publishing analytics.
- [ ] Concurrent/replayed transitions create one outcome event; rejected actions
      create none. Exact seven-day/14-day boundary fixtures use the event instant.
- [ ] Pre-instrumentation history is marked incomplete; no manufactured timestamps
      or inferred payment activation are introduced.
- [ ] One pilot user can identify the next step and inspect what was completed
      without operator explanation; record observations rather than claiming a
      conversion lift from local tests.

Deliver A with relevant campaign/distribution work. Deliver B after event schema,
retention and reporting cutover approval; deploy event writes before exact-event
charts. If event-backed history is rolled back, show current state and coverage
limitations; do not fall back to creation time under the same historical label.

Relevant files: `apps/web/src/app/dashboard/page.tsx`,
`apps/web/src/lib/{plan-readiness,workspace}.tsx`, `apps/api/src/routes/capabilities.ts`,
`apps/api/src/lib/starter-metrics.ts`, `apps/api/src/scripts/funnel-report.ts`,
content/remediation repositories and [existing guided journey](../2026-10-04-guided-journey-design.md).

Review decisions: OutcomeEvent schema/retention; legacy-to-exact reporting cutover;
definition of a reliable activation anchor for manually assigned plans. The North
Star and 14-day activation definitions themselves remain unchanged.
