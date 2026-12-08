# Specification 06: saved Brand & Peers comparisons

Date: 2026-11-28. Status: PROPOSED. Persistence, retention and new endpoints
need review before implementation. Existing ephemeral comparison remains available.

## Goal, user and current behavior

An NGO comms person saves dated comparisons with up to two relevant public
websites and can explain what changed on their own site. The value is a small,
evidence-backed improvement list, not a competitive-intelligence score.

Today `POST /brand/compare` fetches the saved own website plus one/two peers,
returns bounded homepage HTML signals and evidence, and stores nothing. It uses
guarded network access, audit concurrency slots, 12-second per-site aborts and
five requests per ten minutes. It does not execute page JavaScript or estimate
traffic, rankings, donations, reach or market share.

## Scope and workflow

1. Retain "Compare now" as an ephemeral action. Add a distinct "Run and save
   comparison" action explaining that dated evidence will be kept.
2. The server captures and persists its own results; never accept a browser's
   submitted signal JSON as verified website evidence.
3. History lists capture time, own site, peers, coverage and completion status.
4. Open a run to inspect exactly what was observed then, including failed sites.
5. Compare two compatible runs and show changed/missing/unchanged signals with
   source links and both observation dates.
6. Present a few concrete own-site actions tied to those differences, and link
   to Audits & Fixes or Content Studio. No automatic edits are performed.

No scheduled crawls, automatic peer discovery, social scraping, keyword ranking,
web-wide research, LLM brand scoring or paid market-data provider is included.

## Proposed storage

| Record | Minimum fields | Rules |
|---|---|---|
| BrandComparisonRun | id, organizationId, requestedOwnUrl, requestedPeers, collectorVersion, state collecting/complete/partial/failed, requestKeyHash, createdBy, createdAt, finishedAt | Immutable completed capture; request key scoped to org; record explicit save intent |
| BrandComparisonSite | id, organizationId, runId, position own/peer1/peer2, requestedUrl, finalUrl nullable, capturedAt, fetchStatus/errorCode, signals, evidence, contentHash nullable | One position per run; bounded typed signals/evidence; same-tenant parent |

Persist only the fields the current inspector needs to explain its signals:
title/meta text, heading structure, bounded opening-copy excerpt, observed
involvement actions, impact statements and organization structured-data evidence.
Use a versioned JSON contract for these bounded signals. Do not store entire HTML,
cookies, response headers containing identifiers, screenshots or scraped personal
profiles. Public pages can contain personal data: minimize captured excerpts and
do not turn history into a contact database or send it to an AI provider.

Proposed retention default for review: 90 days, at most 20 completed/partial runs
per organization. Record the actual policy in the UI and run pruning only after
that policy is approved. Limit in-progress/failed rows separately so failures
cannot grow storage indefinitely. Deletion follows the approved tenant deletion/
retention process; no new destructive UI control is required in v1.

## Proposed API and compatibility

| Endpoint | Contract |
|---|---|
| POST /brand/compare | Existing ephemeral response and behavior remain unchanged |
| POST /brand/comparisons | Explicit capture-and-save; server obtains own site from profile, validates up to two peers and accepts an org-scoped request key |
| GET /brand/comparisons | Cursor-paginated own-tenant run summaries; bounded page size |
| GET /brand/comparisons/:id | Saved evidence and coverage only; no new fetch |
| GET /brand/comparisons/:id/diff?previousId=... | Compare two scoped compatible runs; no network or model call |

Same-key/same-input retry returns the existing run; same-key/different-input
returns 409. An in-progress replay returns its ID/state rather than starting a
second capture. Capture time is server-generated. Completed evidence cannot be
edited in place. A failed capture is marked failed after its bounded deadline;
recovery never leaves a permanent collecting state.

Owner/staff can capture; viewer can read when entitled, consistent with the
proposed history feature gate. Proposed entitlement is Starter+ via the current
research_report gate; approve that extension before implementation. Free remains
locked. Reads/attachments/diffs check all IDs against the authenticated tenant.

## Comparison semantics

Use the shared URL normalization and store both requested and final addresses.
Only compare the same site's compatible snapshots and collector/check version.
When the own website, peer set, final canonical site or measurement method changes,
start a new baseline or compare only explicitly matched sites. Do not draw a
trend line between unrelated peers or methodology versions.

| Observation | Honest display |
|---|---|
| Successful captures have different title/meta/heading text | Show old and new excerpt with capture dates |
| A previously absent signal is now observed | "Now present" with evidence, not a claimed traffic improvement |
| One request failed or was blocked | "Could not compare"; absence of fetch data is not absence of a feature |
| A heading count increased | Describe the change; more headings is not inherently better |
| Sites redirect to the same final site | Explain overlap and exclude that peer comparison |
| Same content hash and unchanged signal version | Show no observed change; do not invent a recommendation |

Recommendations reference an own-site gap and observed peer/source evidence.
No numeric brand-strength score or claimed causal impact is derived from these
few homepage signals. Content may change after capture; preserve the dated result
rather than silently replacing it with today's page.

## UX, limits and failure handling

Keep the existing comparison screen and add a small history selector. Detail
shows "Captured on...", source links, coverage and a clearly labeled comparison
date. On a phone use stacked own/peer cards; long URLs wrap. A failed peer stays
visible with a retry action, not an empty column that looks like a zero score.

Retain current SSRF/redirect/connected-IP checks, byte limits, per-site timeouts,
rate limits and shared audit admission budget. A save does not grant a separate
unbounded crawl allowance. No database lock is held during fetching. DB failure
returns a save error; never say a comparison was saved until storage commits.
Log run/tenant IDs, capture duration, coverage and safe error codes without full
page dumps. No provider credentials are involved.

## Acceptance, rollout and decisions

- [ ] Ephemeral Compare now still writes nothing; Run and save stores server-
      captured evidence and clearly discloses persistence.
- [ ] Replayed/concurrent save requests do not create duplicate runs or extra crawls.
- [ ] Stored content survives reload with original capture times and excerpts.
- [ ] Partial failures, changed peer sets/versions and redirects produce limited
      comparisons rather than invented improvements or zero scores.
- [ ] Foreign run/previous IDs return 404; Free/viewer writes are refused.
- [ ] Private/redirect targets are blocked, size/rate bounds hold, and stored text
      cannot inject markup/scripts into the history view.
- [ ] Approved retention prunes only the intended tenant-owned historical records;
      no raw page/credential store is introduced.
- [ ] A real saved comparison followed by a controlled own-site text change yields
      a dated, accurate diff and a grounded action.

Ship additive tables/API first, then opt-in capture UI, then diffs. No backfill
is possible from previous ephemeral comparisons; the history starts at first save.
UI rollback preserves data and the existing ephemeral tool. Relevant files:
`apps/api/src/routes/competitors.ts`, `services/crawler/src/brand.ts`,
`apps/web/src/app/competitors/page.tsx`, `packages/db/src/{schema,tenant-scope}.ts`.

Review: schema, retention/size policy, Starter+ entitlement, and whether a later
scheduled refresh is worth its crawl/support cost. Scheduling is not approved here.
