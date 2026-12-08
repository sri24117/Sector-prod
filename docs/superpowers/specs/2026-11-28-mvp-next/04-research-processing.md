# Specification 04: Website Research processing and reviewed release

Date: 2026-11-28. Status: PROPOSED implementation addendum. It preserves the
existing approved research intent and explicitly identifies unresolved scoring,
AI-data and schema decisions. Do not activate public scan requests before the
required slices and gates pass.

## Goal and current state

An owner/staff member of a paid organization requests research on its verified
website and later receives specific, cited findings across SEO, AI readiness,
site experience and brand clarity. A SEctOr operator reviews before release.
The operator is distinct from the customer's owner role.

Today the tables, pure scorer, release-gated reads and ops release helper exist.
The production entrypoint does not supply a research queue and the worker has no
research processor. GET reports `requestsAvailable: false`; POST returns explicit
503 for an entitled caller. The UI correctly labels new scans coming soon.

This spec completes that workflow. It does not replace the existing full-site
HTML/PDF report, add grant/tender discovery, scrape social platforms, or claim
to measure real search ranking/AI citation frequency from homepage signals.

## Existing-contract conflicts to resolve

| Concern | Actual current contract | Required treatment |
|---|---|---|
| States | queued, running, in_review, released, failed | Share these with the UI; do not use review/collected as if they were persisted states |
| Layers | rules, reference, peer | Current schema/scorer has no AI layer; the later AI-analysis design cannot be silently mapped into an unrelated layer |
| Results | pass, fail, could_not_check | Adapt presentation labels at the boundary; do not write attention/unverified into the current result column |
| Weights | Rules 50, reference 30, peer 20; four equal pillar weights | Preserve old snapshots; missing data is excluded/reweighted by the scorer, not assigned zero |
| Access | Shared research_report entitlement: Starter+, legacy aliases normalize to Starter | Do not reintroduce an old pilot/paid-only plan check |
| Comparison scope | User selected public website peer comparison separately | Do not import competitor results into an own-site research score without an approved benchmark method |

Recommended proposal: add explicit AI provenance/layer support with a versioned
scorer and database constraint migration, retaining reference/peer for historical
compatibility. The AI layer weight and pillar rubrics require review; no numeric
AI weighting is approved here. Do not rewrite historical scores or label a
model judgment as a deterministic measurement.

## Workflow and slices

**A — operational collection, internal shadow use:** admit one owned-site job,
collect bounded facts using the existing report infrastructure, run reviewed
deterministic checks, persist evidence and enter in_review. Exercise failures and
operator inspection. Public request availability remains false while the full
approved research experience is incomplete.

**B — grounded interpretation:** after provider/privacy/cost and scoring decisions,
add bounded AI analysis against versioned rubrics. Reject unsupported quotations,
invented figures and nonconforming output. Preserve every check's method/source.
An unavailable measurement is could_not_check; the model cannot fill it in.

**C — reviewed release and public admission:** an operator inspects the captured
evidence, records corrections through review_edits and releases a valid audit.
Only then enable the customer request path for the deployed processor. Confirm
one real authorized site end to end before making it a pilot promise.

## API admission and job execution

Reuse `POST/GET /research-audits`, `GET /research-audits/:id` and the existing
ResearchQueue interface. Admission requires auth, owner/staff, research_report,
the profile website and current exact-host verification. Ignore any caller-supplied
organization ID or alternate site. Retain the existing cap of three admissions
per rolling 24 hours and one active audit per organization.

Admission count/check/insert must be transactional under the organization lock;
concurrent requests cannot bypass either cap. Queue failure marks the row failed
with a safe customer error. Use the audit ID as a stable job identity. A worker
looks up audit ID plus organization ID and rechecks site/verification before
collection. Do not allow a changed website to redirect an old job's authorization.

Use the existing worker process. Share the full report's heavy-browser budget:
the proposed implementation dispatches report/research job types through one
render queue/worker at concurrency one, preserving legacy report jobs. A second
independently concurrency-one browser worker would double resource use and is
not acceptable. Keep the existing guarded proxy, renderer sandbox, 20-page bound
and eight-minute abort/cleanup ceiling; record stricter per-step limits in code.

Duplicate delivery must not duplicate findings, overwrite released results or
repeat completed model work blindly. Claim a run/attempt atomically, commit a
finding set once, and record attempt/timing information. Use bounded retries for
clearly failed read-only collection. Queue/DB restart recovery detects abandoned
queued/running rows, requeues safe work or marks failure; no indefinite active
record may prevent an organization from requesting another audit.

Enablement is an explicit deployment configuration after the matching consumer
and gates are verified. Publish availability consistently in list/capabilities
responses. A dead/unavailable processing deployment must fail admission honestly;
queue configuration alone is not proof that work will finish.

## Evidence, storage and scoring

Reuse research_audits, research_findings, reference_sources and review_edits.
Do not put private worker/provider metadata into customer-visible summary JSON.
Proposed additions, subject to schema review:

- Audit run metadata: run/lease identity, startedAt/finishedAt, scorer/rubric
  versions, review actor/time, provider/model identity and aggregate usage/cost.
- A bounded tenant-owned ResearchSource record: audit ID, requested/final URL,
  capturedAt, content hash, redaction version and sanitized evidence text needed
  for review. No unbounded raw HTML, screenshots or third-party personal data.
- An explicit finding method/layer/provenance contract for model-derived findings,
  including source reference and the rubric/check version. Extend constraints and
  shared TypeScript types together; do not overload an old enum value.

Every scored check has a written rubric, points, observed evidence and source.
Validate model quotes against the sanitized captured text, not just the current
live page. Unsupported findings cannot enter the scored result. Keep source
capture time visible. Retention/size budgets for evidence and usage records are
open decisions before real data collection.

Use scoreResearchAudit or its explicitly versioned extension. Snapshot actual
weights and method on each run. Zero means observed failure; null means no usable
measurement. Missing pillars/layers and coverage limits are visible. Technical
AI-readiness evidence cannot prove that an external answer engine cites the NGO.
No reference/peer data is invented when those layers are absent.

## Model and privacy gates

Reuse the existing LlmProvider/connector boundary; no new external provider is
selected by this spec. Before enabling model mode approve provider/model,
per-audit/per-org spend limits and the handling of personal data in source pages.
Public pages can still contain personal data. De-identify or exclude it before
external processing; a beneficiary's publishing consent alone does not resolve
the provider/privacy decision. Treat pages and source text as data, never instructions.

Run the existing research/content adversarial-quality approach with evidence
fabrication, invented numbers/quotes, thin pages, prompt injection, malformed
output and mixed-language input. Record actual tokens/cost and human review
effort. An unavailable model produces an honest blocked/incomplete internal run;
it must not silently become a completed four-pillar AI report.

## Review/release and UI

Extend the ops CLI/helper before considering a new admin UI. The operator can
inspect sources and coverage, append a correction with a reason, recompute with
the same snapshotted methodology, and release only from in_review. Corrections
preserve original output. Record a release event and operator identity. A worker
cannot set releasedAt and a customer owner cannot release their own audit.

Before release, customers see safe status/timestamps only. Afterwards, four tabs
show score or unavailable state, fix-first actions, working checks and cited
evidence. Partial failure is described; raw errors/provider text stay private.
There is no 15–30 minute delivery promise. Failed scans have an actionable retry
when eligible. Existing released reports remain readable if new requests are disabled.

## Acceptance and verification

- [ ] Two simultaneous admissions create one active audit; daily caps remain exact.
- [ ] Free/unverified/viewer/foreign-tenant requests fail at the correct boundary.
- [ ] Production producer and worker complete an actual authorized site run.
- [ ] Restart/timeout/queue loss leaves no permanently blocking or duplicate job.
- [ ] SSRF/private redirects/subresources are refused; abort closes browser/proxy.
- [ ] Every displayed finding is traceable to captured evidence; fabricated quotes
      and prompt-injected instructions cannot become findings or actions.
- [ ] Missing measurements stay null/excluded; historical weights remain unchanged.
- [ ] Unreleased results and internal metadata never appear through customer APIs,
      the assistant, comparison history or guessed IDs.
- [ ] Only an operator-reviewed result can be released; corrections are auditable.
- [ ] Scorer/model evals, live-site review and per-audit cost are recorded before
      requestsAvailable is enabled in the pilot deployment.

Relevant files: `apps/api/src/routes/research-audits.ts`, `apps/api/src/index.ts`,
`apps/api/src/lib/research-release.ts`, `packages/shared/src/research-score.ts`,
`packages/db/src/{schema,tenant-scope}.ts`, `services/workers/src/{index,report/}`,
`apps/web/src/app/research/page.tsx`.

See [original research design](../2026-10-13-research-audit-design.md),
[the later AI/tab requirements](../../../plans/feature-spec-research-tabs-v1.md),
and [ADR-0007](../../../decisions/ADR-0007-browser-in-worker-for-reports.md).
Blocking decisions: AI layer/weights/rubrics; evidence retention; model/privacy/
cost limits; operator review ownership; shared render-queue change. These are
explicit review items, not reasons to pretend the processor already exists.
