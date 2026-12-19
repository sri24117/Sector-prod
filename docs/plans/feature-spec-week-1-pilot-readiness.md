# Week 1 · Make the first paid audit dependable

**Status** — Proposed implementation spec, 19 December 2026. Baseline is `fix/pilot-readiness` at `c1bb079`. Check the target branch before starting. The local audit predates the last two commits. “Verify” below means code exists and still needs acceptance evidence.

**Outcome** — An NGO staff member checks a website, signs in, sees a saved result, understands the first useful fix and requests a Starter invoice. Operations can find the request even if email fails. A returning director can read the result without repeating the audit.

**Boundary** — Follow the [current Starter offer](starter-audit-offer-2026-12-17.md). The week covers readiness for a supervised pilot. It includes no production migration, automatic billing, new research processor, provider replacement, full navigation redesign or entitlement changes. The [product direction](product-direction-simple-ngo-workspace.md) is a separate proposal.

## Work order

| Day | Owner | Deliverable | Evidence to attach |
|---|---|---|---|
| 1 | Engineering and operations | W1.1 · Rehearse upgrade and verify the database | Migration IDs, tier reconciliation, restore result |
| 2 | Web and API | W1.2 · Keep audits in the right account | Owner, staff, viewer and error-state tests |
| 3 | Product and web | W1.3 · Make the Starter request work | Correct copy, request ID and operations lookup |
| 4 | Operations and API | W1.4 · Verify email and recovery | Redacted delivery and failure results |
| 5 | Web and QA | W1.5 · Close the research loop and run the release checks | Screenshots, test results and go/hold note |

Start sender verification on day 1. W1.2 and copy work can proceed while the database rehearsal runs. W1.1 precedes invoice and invitation smoke tests.

## W1.1 · Restore database readiness

The previous demo had 7 of 13 migrations through 0006. The invitations endpoint returned 500 and the plan request table was absent. Recheck on the target database. A successful health check only establishes connectivity.

- [ ] Confirm the destination is a disposable local or staging copy. Follow the [backup and restore runbook](../runbooks/uptime-and-backups.md). Record a restore test, pre-upgrade organization IDs and plans, plan request states and invoice totals where available. Keep identifying data out of the evidence file.
- [ ] Stop API, workers and operations writers for the rehearsal. Compare the applied Drizzle journal to [the repository journal](../../packages/db/drizzle/meta/_journal.json). Check missing tables as well as migration counts. If the stored tier meanings are mixed, pause for reconciliation before migration 0010.
- [ ] Run `pnpm db:migrate` from the repository root against the confirmed copy. Use the existing migrations. Run again to prove repeat execution leaves plan values and invoices unchanged.
- [ ] Reconcile legacy Starter → Growth, Growth → Pro and Pro → Max once. Verify Free and existing Max remain unchanged. Check the [migration](../../packages/db/drizzle/0010_nebulous_colleen_wing.sql) against fixtures for old recurring invoices and post-migration one-time Starter. Preserve the demo workspace and its history.
- [ ] Add a read-only deployment check to the [deployment runbook](../runbooks/deployment-runbook.md) or release script that fails on pending migrations or missing required relations. Demonstrate failure on the old snapshot and success after upgrade. Keep `/health` lightweight.
- [ ] Restart the matching application version. On a test Growth owner, expect `GET /invitations` to return 200. Verify a plan request can be persisted. The monthly pack pilot must remain gated where disabled.

**Rollback** — If stored tiers, request history or amounts differ unexpectedly, stop writes. Recover the pre-upgrade snapshot with the matching application version in the rehearsal environment. Reconcile before retrying. Do not reverse tier names with a blanket update.

## W1.2 · One signed-in audit path

**Files** — [Overview](../../apps/web/src/app/dashboard/page.tsx), [app shell](../../apps/web/src/lib/ui.tsx), [Audits & Fixes](../../apps/web/src/app/audits/page.tsx) and [organization audits](../../apps/api/src/routes/org-audits.ts).

- [ ] Verify the updated top bar and fix Overview’s separate primary button. All owner/staff audit entry points open `/audits#run`. With no website, show the website form. Saving and running creates a result through `POST /audits`. Refreshing history retains it. Anonymous visitors still use `POST /audit`.
- [ ] Viewers get “View audit history” at `/audits#history` and no run, purchase or live-change action on this flow. Direct write attempts stay forbidden. An unrelated organization cannot read the audit.
- [ ] Use one status decision for the score, recommendation and latest findings. The current empty-state improvement still needs network failure and partial-data handling.

| Input | Required display |
|---|---|
| List or details pending | Loading status. No success claim or premature first-run prompt |
| Successful empty list | One “Run your first audit” action for writers. Read-only explanation for viewers |
| Failed list or details | Explain what could not load and offer Retry. Preserve a prior result with its timestamp if available |
| Missing or duplicate checks | Incomplete result. No “all pass” message |
| Seven distinct checks, failures present | Show the actual count and one prioritized next step |
| Seven distinct checks, all passed | Show success and the last run date |

- [ ] Verify on desktop and a narrow mobile viewport. Keyboard focus should reach the intended form or history after navigation. Check loading, error and completion announcements.

## W1.3 · Explain and capture the purchase

**Files** — [Homepage](../../apps/web/src/app/page.tsx), [full report](../../apps/web/src/app/audits/FullReport.tsx), [plan dialog](../../apps/web/src/lib/plans-ui.tsx) and [request handler](../../apps/api/src/routes/plan-requests.ts).

- [ ] Verify the revised homepage against the [privacy notice](../legal/privacy-policy.md). Explain that the public audit records the website address, event and time. Remove contradictory absolute claims across sales surfaces.
- [ ] State “up to 20 pages” on purchase surfaces. Speed and accessibility checks cover the homepage. Ownership verification is required. Only the supported WordPress organization structured-data change can be applied directly. Explain the report-only outcome when the plugin cannot be installed or the check already passes.
- [ ] Verify the new Starter action beside the sample PDF. A Free writer opens the prefilled dialog, reviews ₹1,999 once plus GST, and submits a test request. Disable duplicate submission while pending. A failed save keeps the entries and offers a retry. Success explains the manual invoice and next step.
- [ ] A valid test request returns 202 and appears exactly once in the operations list with plan `starter` and cadence `one_time`. No payment or activation occurs on submission. A Pro waitlist request remains a waitlist request. A recurring Starter request is rejected.
- [ ] Clarify Growth’s allowance in the comparison table. “15 new drafts per month, manual and AI combined. Edits and repeat downloads do not use another draft.” Show when AI is unavailable.

## W1.4 · Email, recovery and operations

**Files** — [configuration sample](../../.env.example), [email adapter](../../apps/api/src/lib/email.ts), [invitations](../../apps/api/src/routes/invitations.ts) and [profile](../../apps/web/src/app/account/page.tsx).

- [ ] Use a verified sender and authorized test inboxes. Set `APP_URL`, `RESEND_API_KEY`, `EMAIL_FROM` and `PLAN_REQUEST_NOTIFY_TO` in the test environment. `EMAIL_REPLY_TO` is optional. Check that the credential encryption key persists across restarts before connecting a site. Keep secrets and link tokens out of evidence.
- [ ] Confirm an actual reset message arrives, opens the correct environment and can be used once by the test user. Unknown addresses receive the same public response. Verify an invitation joins only the intended organization and role.
- [ ] Verify both request acknowledgement and operations notification. Simulate provider failure in tests. The saved request must still be retrievable. Assign an operations owner to review the queue during the pilot.
- [ ] Distinguish invitation lookup failure from a successful response with email disabled. Replace the silent lookup fallback with a retry state. Never claim delivery from configuration alone.

## W1.5 · Keep research inside Audits & Fixes

**Files** — [research panel](../../apps/web/src/app/audits/ResearchReports.tsx), [readiness](../../packages/shared/src/readiness.ts) and [plan links](../../apps/web/src/lib/plan-readiness.tsx).

- [ ] Verify the old URL forwards to Audits and the sidebar has no separate research item. For eligible accounts, Plan & Usage lands at the research section after asynchronous loading.
- [ ] Queue off and no history — show a compact explanation at the linked destination. No scan button, separate blank page or prominent placeholder above the paid report. Queue off with history — released findings remain readable.
- [ ] Test a released report, an unreleased report and two rapid report switches. Keep the selected report and evidence in sync. Never reveal unreleased findings. Verify keyboard tab selection, focus and panel associations.
- [ ] Free and Starter remain gated. A viewer can read permitted reports but cannot request a scan. A cross-organization report ID discloses no data.

## Verification and handoff

Run from the repository root with a disposable test PostgreSQL instance and Redis. The API suite uses a separate test database and clears fixtures. Check its destination first. Never point tests at customer data.

```powershell
pnpm --filter @sector/shared --filter @sector/api --filter @sector/web typecheck
pnpm --filter @sector/shared --filter @sector/api --filter @sector/web lint
pnpm --filter @sector/shared test
pnpm --filter @sector/api test
pnpm --filter @sector/web test
```

After a test submission, run `pnpm --filter @sector/api plan-request --list requested` against the same test environment. Redact contact details. Include regression tests with each change. Run the existing CI build in a clean checkout.

**Go for a supervised pilot** when the upgrade rehearses cleanly, users can recover accounts, the organization audit survives refresh, a test request reaches operations, and blocked features explain what is available. Hold any affected workflow with missing evidence. Real-site accuracy, live WordPress restoration and buyer validation remain Week 2 work.

| Check | Result | Evidence or blocker | Owner |
|---|---|---|---|
| W1.1 · Upgrade and restore | Pending | | |
| W1.2 · Saved audit and roles | Pending | | |
| W1.3 · Purchase and waitlist | Pending | | |
| W1.4 · Inbox and recovery | Pending | | |
| W1.5 · Research and final QA | Pending | | |
