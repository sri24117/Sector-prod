# SEctOr: next MVP specification pack

## Follow-up specification, 2026-12-17

The [fundraising and donor-reporting specification](../../../plans/feature-spec-fundraising-and-donor-reporting.md) and its [implementation plan](../../../plans/implementation-fundraising-and-donor-reporting.md) extend campaign spec 02 and outcome spec 07 with goal-led campaigns, explicitly organisation-reported results, programme evidence and donor-update exports. They are proposed, not implemented. The [2026-12-17 pricing decision](../../../plans/starter-audit-offer-2026-12-17.md) supersedes historical plan names below: content starts at Growth; Postiz at Pro; Ad Grants at Max. New work must use that current shared entitlement table.

## Original specification pack

Date: 2026-11-28. Status: PROPOSED for review; no implementation is included.
Baseline: the current local working tree, including the Studio build and review
fixes. Its latest verification recorded 349 passing tests, typecheck, lint and
production build. This is not a production acceptance record.

## Goal and build order

Help an NGO complete a repeatable loop: find a website gap, verify a reviewed
improvement, prepare approved content, distribute it, and see what was completed.
Finish this loop before expanding to Ad Grants, image generation or billing.

| Order | Specification | Smallest useful delivery | Dependency |
|---|---|---|---|
| 1 | [Pilot acceptance](01-pilot-acceptance.md) | Evidence from an owned staging site and one supervised NGO | Controlled accounts/site and deployment access |
| 2 | [Campaign Studio lifecycle](02-campaign-studio-lifecycle.md) | Group existing drafts and calendar items, then record manual publication | Approval of the proposed campaign/publication schema |
| 3 | [Live Postiz distribution](03-postiz-live-distribution.md) | Prove real draft handoff, then expose durable per-destination history | Dedicated Postiz workspace; reuse publication records from 02 |
| 4 | [Website Research processing](04-research-processing.md) | Bounded collection, evidence-backed findings, review and release | Scoring/provenance decision and AI quality/privacy/cost gates |
| 5 | [Workspace assistant](05-workspace-assistant.md) | Useful read-only workspace answers, then optional model explanations | Evidence contracts; provider/privacy/budget decisions for model mode |
| 6 | [Competitor history](06-competitor-history.md) | Save explicit comparisons and explain observable changes | Approval of snapshot schema and retention |
| Shared | [Next actions and outcomes](07-next-actions-and-outcomes.md) | Extend the existing dashboard; preserve truthful outcome definitions | Existing workflow data; exact-event storage for historical metrics |

Pilot acceptance and the existing Postiz adapter's live proof can proceed without
waiting for campaign tables. Dashboard improvements should accompany the relevant
workflow rather than becoming a separate analytics product. Each spec has slices
so deployment does not depend on finishing the whole pack.

## Existing decisions preserved

- One API, web app, worker process, Postgres and Redis. No new external service,
  managed AI framework, vector database or general agent platform is proposed.
- Every tenant record/query is scoped to the authenticated organization; accounts
  remain single-organization. No auth redesign is included.
- Free: audit/manual guidance and the product guide. Starter+: content, manual
  calendar/campaigns, reports, WordPress fixes and public peer comparison.
  Growth/Pro: assisted Postiz draft handoff. Pro Ad Grants remains gated and its
  live gateway is incomplete. Existing prices and allowance rules stay intact.
- Manual and AI-created drafts share the existing allowance. Campaign grouping,
  history reads, edits and repeat downloads do not create another content piece.
- Provider draft acceptance, manual publication confirmation and independently
  verified publication are different facts. No workflow may equate them.
- Consent and approval are rechecked at export/handoff. AI cannot authorize a
  write, publish content, change a website, spend money or change access.
- The full report, four-pillar Website Research and Brand & Peers are distinct
  workflows. No implicit replacement or entitlement change is proposed.

## Shared UX acceptance

Reuse the existing design tokens, AppShell and client-side navigation. Each screen
has one clear primary action, readable evidence, a quiet secondary path and
explicit empty/loading/error/retry states. Tabs stay usable while another panel
loads. Preserve input on errors; prevent duplicate submissions, not navigation.

Check 320, 390, 768, 1024 and 1440 CSS px, long names/URLs, keyboard-only use and
reduced-motion settings. No horizontal page overflow; tables become readable
cards or have an explicit internal scroll region. Use programmatic field labels,
visible focus, focus return after dialogs, live status announcements, and proposed
44 CSS px touch targets. Status is never conveyed by color alone. Preserve the
mounted workspace and verify internal navigation causes no document reload.

## How to read proposed contracts

Current behavior is grounded in the source paths named by each spec. New tables,
endpoints, fields, states and numeric defaults below are proposals, not claims
that they exist or that the founder has approved their implementation. Keep old
client contracts working during rollout. Do not reserve a migration number until
implementation starts; 0009 is the present baseline, not a guarantee of the next ID.

An open decision blocks only the dependent slice. A missing model key must not
block manual content, deterministic help or the pilot. No external provider API
capability is assumed beyond the current adapter; re-read official documentation
and record the tested contract/version before extending an adapter.

## Decisions to review

| Decision | Proposed direction | Blocks |
|---|---|---|
| Campaign and publication storage | Small tenant-scoped relational records; reuse ContentAsset/CalendarItem | 02 |
| Durable Postiz ledger | Per-destination admission/receipt records; conservative handling of unknown outcomes | 03 history slice |
| Research AI/scoring model | Explicit AI provenance and a versioned scorer; no silent remapping into existing layers | 04 public release |
| Model, privacy and spend limits | Reuse the existing provider boundary; explicit per-org caps and approved data handling | Model-enabled 04/05 |
| Saved peer comparisons | Manual captures, Starter+ as the proposed entitlement; retention/size ceiling to approve | 06 |
| Exact outcome history | Minimal idempotent server events; retain existing North Star/activation definitions | 07 historical metrics |

## Verification and release

Each implementation includes happy-path, failure, role, cross-tenant and relevant
concurrency tests. Browser evidence must come from the implemented build. A mock
provider test does not replace the live proof in 01/03. Run types, lint, tests and
build against the exact release tree. On managed Windows, grant test-runner process
and local-network access; never disable Chromium's renderer sandbox or egress guard
to make a test pass.

Use [the go-live checklist](../../../runbooks/go-live-checklist.md),
[the current review and fixes](../../../plans/mvp-review-2026-11-28.md), and
[product scope](../../../product/product.md) alongside this pack. Older specs are
linked where relevant; conflicting historical details are called out explicitly.
