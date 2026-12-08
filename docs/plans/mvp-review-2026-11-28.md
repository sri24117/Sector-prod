# SEctOr MVP review — 28 November 2026

**Fix update:** the five reproduced defects below have been addressed. The
Chromium timeout was traced to managed Windows execution restrictions and the
unchanged security checks pass with the required process/network access. See the
fix verification at the end; the original findings and review run are retained
as historical evidence.

SEctOr has a substantial local MVP: an NGO can audit a website, manage content
and consent, approve and export drafts, and plan distribution. My assessment is
**pilot hardening, before a supervised Starter pilot**. The current build has
reproducible account and workflow failures, so it is not ready for an unrestricted
self-service launch.

This review assessed the current working tree, including the uncommitted workspace
and Studio changes, rather than only commit `04a4f17`.

**Five reproducible defects**

All five were reproduced through the real Fastify route assembly against the
separate local database `sector_test_review_20261128`. Email transport was disabled;
only fictional accounts were used. No real provider write was made.

| Priority | Finding and user impact | Observed result | Source |
|---|---|---|---|
| P1 | Accepting an invitation with an account that already belongs to another organization locks the person out of both workspaces. Acceptance adds a second membership, while authentication supports exactly one. | Invitation returned 200; both the newly issued session and the previous session then returned 401. | `apps/api/src/routes/invitations.ts:202`, `apps/api/src/auth/middleware.ts:79` |
| P1 | Website Research offers a scan that the shipped server cannot start. The production entrypoint supplies no research queue, POST is conditionally absent, and no research consumer exists in the worker entrypoint. The page still promises a 15–30 minute result. | POST `/research-audits` returned 404 using default production wiring. This is distinct from the implemented full-site report queue and from Brand & Peers. | `apps/api/src/routes/research-audits.ts:44`, `apps/api/src/index.ts:4`, `services/workers/src/index.ts:12`, `apps/web/src/app/research/page.tsx:238` |
| P2 | An expired unused invitation disappears from the list but prevents a replacement invitation. The unique index treats every unused invitation as active, while the list excludes expired ones. | The expired invitation was absent from GET; reinviting the same email returned 409 `invite_already_pending`. | `packages/db/src/schema.ts:117`, `packages/db/src/tenant-scope.ts:112`, `apps/api/src/routes/invitations.ts:102` |
| P2 | Concurrent invitations bypass the Starter seat cap. Admission counts and insert are separate operations without a lock. | With one seat remaining, two concurrent requests both returned 201, leaving four members plus pending invitations against a limit of three. | `apps/api/src/routes/invitations.ts:47` |
| P2 | A rejected profile update can still change saved data. The name is written before website validation. | PATCH with a new name and invalid website returned 400, but a subsequent GET contained the new name. | `apps/api/src/routes/reports.ts:89`, `apps/api/src/routes/reports.ts:104` |

For the first defect, the smallest solution consistent with the current
single-organization auth design is to reject unsupported cross-organization
acceptance without consuming the invitation or changing membership. Full
organization switching is a separate product and auth decision. Invitation
expiry and seat admission need transactionally consistent handling. Profile
validation should finish before any writes, with related writes committed together.
Research should either remain explicitly unavailable in the UI or gain a complete
queue, worker, failure handling, and release workflow.

Local reproduction harness and results are in `output/playwright/mvp-review/review-api.mts` and
`output/playwright/mvp-review/api-results.json`. These are ignored local review artifacts, not
permanent regression tests. Do not promote the reproduction script's fixture
credentials or setup into production configuration.

**What exists, and the limits of that claim**

| Workflow stage | Assessment | What is built | What still needs proof or implementation |
|---|---|---|---|
| 1. Acquisition and onboarding | Built locally | Public audit funnel, signup/login/reset, organization profile, roles, server sessions, manual invoice requests and plan activation operations. | Production email delivery, exact-release deployment, and the profile/invitation defects above. |
| 2. Audit and action guidance | Built locally | Crawl findings, scores, prioritized manual actions, organization history and funnel/outcome events. | Validate findings against several real NGO sites; a score is a set of checks, not proof of ranking improvement. |
| 3. Full report and WordPress execution | Implemented; live acceptance pending | Ownership verification, queued HTML/PDF reporting, scoped results; WordPress connection, preview, apply, re-check, history and restore. | A controlled staging WordPress connect → apply → verify → restore run, and an owned-site report/PDF inspection. Supported remediation is narrower than a general website editor. |
| 4. Content Studio | Built locally | Brand voice, source facts, manual drafts, consent records, revision-aware editing, human approval and gated text export. AI provider path is present. | Real AI quality/privacy/cost validation before enabling it for customers. Manual drafting already works without an AI key. |
| 5. Calendar and Campaign Studio | Useful manual workflow | Dates, channels, linked drafts, readiness, multi-channel calendar insertion and approved campaign-pack downloads. | Postiz live acceptance. Campaign Studio currently composes existing content/calendar records; it does not have a campaign lifecycle, delivery analytics or attributed outcomes. |
| 6. Assisted distribution | Implemented adapter; live proof pending | Per-organization encrypted Postiz credentials, supported text destinations, approved-draft handoff and uncertain-outcome handling. | Dedicated real workspace and platform accounts. Handoff creates Postiz drafts; final review and publishing happen there. It is not automatic cross-platform delivery from SEctOr. |
| 7. Website Research and peers | Mixed | Public homepage comparisons with up to two peers, evidence links and observed search/content/messaging signals; research result/release models. | Research scan admission/processing is unwired. Peer comparison is ephemeral and does not measure traffic, rankings, market share or historical competition. |
| 8. Product help | Built, limited scope | Plan-aware chat-style workflow guide and links, with no external model dependency. | It is a deterministic product guide, not a general conversational AI or an agent that executes work. |
| 9. Ad Grants and future modules | Gated/incomplete | Pro/FCRA gates, compliance domain logic and unavailable-state handling. | Google Ads connector methods are unimplemented and workers use `unavailableGateway`. API keys alone will not enable monitoring. Image generation, grants/tenders discovery and automatic social publishing remain deferred. |

**Product and design assessment**

The strongest product proposition remains: help one NGO find an actionable website
gap, make a reviewed improvement, verify it, and turn its own facts into content
it can safely publish. Approval, consent, explicit plan gates and manual fallbacks
support that proposition. The modular monolith and shared entitlement table suit
the current scope.

The product now has more breadth than demonstrated customer outcomes. Keep audits,
content and manual campaigns as the working pilot path. Treat Research, advanced
publishing and Ad Grants according to their actual readiness. Having a page or a
paid entitlement does not establish that its workflow completes.

The previous implementation record reports 30 responsive overflow checks across
320–1440 px and four optimized warm route switches of 133–173 ms without document
reloads. Those are useful local checks, not field performance or a complete
accessibility audit. In this review the in-app browser host was unavailable;
native Chrome accessibility text was readable, but capture/input geometry did not
provide a trustworthy matching target screenshot. Consequently this is a source
and behavior review, **not a fresh screenshot-based visual-quality sign-off**.

The next design pass should follow an observed first-time NGO session: time to
first useful result, clarity of the next action, recovery from a failed provider,
and completion on a phone. Visual polish should reinforce that sequence.

**Release and handoff gaps**

The fresh forced test run failed on
`services/workers/test/browser-egress.test.ts:24`: the WebRTC/STUN egress check
timed out at 30 seconds. Running that file by itself reproduced the same timeout;
the renderer-sandbox argument check passed. The underlying cause remains
unresolved. This is a failed verification gate, not evidence that a network bypass
occurred. Investigate the Chromium launch/page lifecycle in the target deployment
environment before signing off full reports. Do not disable the guard or relax
the assertion to obtain a green run.

`PROJECT.md:53` still describes the app as a skeleton without auth or database
features. `docs/runbooks/go-live-checklist.md:54` names migrations only through
0008 even though the invitation migration is 0009. Product documentation also
retains old claims about the absence of a pricing page alongside the new plan
scope. These need reconciliation before a teammate or operator relies on them.
The latest workspace changes are uncommitted; local success is not an exact-release
CI/deployment record.

**Pareto sequence**

1. Fix the five reproduced failures and add focused regression coverage, including
   concurrent admission and an already registered invite recipient.
2. Align visible availability, plan copy and the go-live instructions with the
   deployed implementation. Keep unavailable workflows explicit.
3. Prove one complete owned-site loop: audit → WordPress preview/apply → verified
   page change → restore, plus one inspected full report.
4. Prove one content loop: source facts → draft → review → consent check → export
   → calendar. Verify that revocation blocks another export. Then validate one
   real Postiz draft in a controlled workspace if that is part of the pilot.
5. Run a supervised Starter pilot with a few NGOs. Measure time to first verified
   fix or approved export, seven-day return/action rate, and support effort. Use
   those observations to decide the next feature investment.

The near-term decision is to establish this complete, repeatable customer loop
before adding another major module.

**Verification record**

- Fresh default-wiring API reproductions confirmed all five defects above.
- Web `/login` and API `/health` responded successfully during this review; API
  health included a successful database check.
- `pnpm exec turbo run test --force` failed on the 30-second Chromium egress test
  timeout. Turbo stopped before the API suite completed. The completed shared,
  crawler, DB, Ad Grants and web suites passed; other packages include placeholder
  test commands. API remediation and workspace-Studio files passed before the run
  was interrupted.
- `pnpm --filter @sector/workers exec vitest run test/browser-egress.test.ts`
  reproduced the timeout in isolation (one failed test, one passed test).
- The prior 342-pass implementation record is historical; a full green run was
  not reconfirmed in this review.
- Earlier implementation verification recorded successful typecheck, lint and
  production build. Those checks were not rerun for this documentation-only review.
- No live AI generation, Postiz publication, production email, live Google Ads,
  or real NGO WordPress mutation was performed for this review.

**Fix verification — 28 November 2026**

- Invitation acceptance now rejects a conflicting organization with 409 and
  rolls back the token claim. Existing sessions and membership remain intact.
  A user-row lock and email uniqueness also keep concurrent acceptances from
  creating unsupported multi-organization accounts.
- Seat admission and acceptance lock the organization in the same order.
  Concurrent invitations cannot both take the final seat. An expired unused
  invitation is renewed with a fresh token and expiry; its old link fails.
- Profile names are trimmed and validated with the rest of the form before any
  write. Name and profile changes commit together in the tenant repository.
- Research list/capabilities responses expose actual request availability. The
  default server returns explicit 503 `research_unavailable` for a paid request,
  without creating a record. The UI hides scan requests, removes the completion
  time promise, links to Audits & Fixes and Brand & Peers, and retains released
  report access. Four-pillar scan processing itself is still not implemented.
- The project handoff, product scope, plan readiness and go-live migration chain
  now reflect the current implementation through `0009_invitations.sql`. These
  fixes add no migration.
- Forced full suite: **349 tests passed**, including all **202 API tests**, the
  invitation race regressions, DB integration and Chromium egress checks.
- `pnpm typecheck`, `pnpm lint`, `pnpm build`, and `git diff --check`: passed.
- Managed execution caused Chromium `newPage()` and local HTTP fixture checks
  to stall. The same tests passed outside that execution sandbox; Chromium's own
  renderer sandbox, guarded proxy and egress assertions were not disabled.
- The optimized web server was restarted on localhost:3000. `/login` and
  `/research` returned 200; the running API returned healthy status and matching
  `requestsAvailable: false` in both research and capabilities responses for the
  fictional Starter account. Browser interaction/visual checks were not repeated;
  this verification covers API/data behavior, compiled UI and HTTP availability.

The external-account and staging-site acceptance work listed earlier remains
separate from these repaired local defects.
