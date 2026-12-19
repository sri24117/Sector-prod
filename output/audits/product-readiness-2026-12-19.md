# SEctOr product readiness review

19 December 2026 · Local working tree based on `f59c5c9` · Includes the local login and research navigation changes

## Decision

**Hold paid onboarding on this instance.** Use the current build for an internal walkthrough. After the fixes below, pilot Starter with a small group of NGOs that can verify their website and reach their WordPress administrator. Keep Pro and Max on the waitlist. Recheck a deployed environment independently before making a launch decision.

The best reason to buy is a result a communications lead can show a director. Start with a scored website, choose one improvement, approve it, verify it on the public page, and take away a shareable report. A site that already passes the organization schema check or cannot install the plugin needs a clear report-only option before purchase. The live fix covers that one type of structured data.

## What was verified

- Signed into the local Demo Foundation workspace as a Max owner. Checked 19 authenticated GET endpoints. Four responses reflected missing setup or eligibility, one returned a server error, and 14 returned HTTP 200. Data was empty for audits, reports, content and calendar. No customer content, payments, invitations or external posts were created.
- The capabilities API returned **4 ready, 6 needing setup, 2 unavailable**. This describes a new Max workspace on this instance. It does not measure customer adoption or successful external runs.
- All 15 web requests returned HTTP 200 on localhost, including the sample PDF and the Next.js redirect instruction from `/research` to `/audits`. These checks verify route delivery only.
- **332 tests passed** across API (240 in 36 files, isolated migrated PostgreSQL database), shared (86) and web (6). API, web and shared TypeScript checks passed. The active demo database was inspected separately.
- Browser capture was blocked. No visual, mobile, screen-reader or end-to-end browser sign-off. No production access, live NGO crawl, real WordPress write, provider delivery, worker browser run or buyer research. This is a product and implementation review, not a security or legal assessment.

## User journey

| Step | Health | What a user can do and where the experience breaks |
|---|---|---|
| 1. Discover and run a free audit | Needs correction | Seven checks and a sample PDF give a low-cost first look. The public claims about retention and report scope conflict with implementation. |
| 2. Sign up and return | Partial | Signup carries the audited URL and can launch the first saved audit. Login worked. Email is off locally, so password recovery and team onboarding need a delivery check. |
| 3. Understand the overview | Misleading when empty | No saved audits on the demo account. The dashboard can still report all checks passing. The main new-audit links take signed-in users to the public flow. |
| 4. Request and activate a plan | Blocked locally | The manual invoice and waitlist flows share a table absent on this database. The migrated test suite passes. |
| 5. Verify ownership and get the report | Setup needed | Site ownership gates paid reports. The app supports WordPress, a homepage tag or DNS. No website is configured here. Test real report coverage, review and PDF delivery. |
| 6. Fix and recheck | Promising, unproven on a real site | The supported plugin change has preview, approval, recheck and restore. Other checks offer manual guidance. Test plugin compatibility and rollback on staging. |
| 7. Draft and approve content | Manual path ready | Manual creation, facts, approval and export have API support. Consent checks at export are a strength. AI generation is off locally. Manual and AI drafts consume the same Growth allowance. |
| 8. Plan and distribute | Partial | Calendar and manual campaign planning work without a publishing provider. Postiz stages drafts after setup. The separate monthly pack pilot is disabled for this account. |
| 9. Compare sites and review research | Partial | A saved website is needed for peer comparison. Research history is embedded in Audits & Fixes. New research processing is unavailable and Plan & Usage still offers a dead-end link. |
| 10. Manage team and Ad Grants | Blocked or gated | Invitations failed locally. The demo lacks FCRA confirmation, and live Google Ads monitoring is off independently. An empty alert list cannot establish account health. |

## Release priorities

### 1. Before accepting leads on this instance

**Repair database readiness.** The live local database is at migration 0006, with 7 of 13 entries. It lacks `plan_requests`, `invitations` and the monthly pack tables. `GET /invitations` returned 500. The request path for every paid tier inserts into the missing plan table before acknowledging receipt. This is inferred from schema and code. No fake lead was submitted. The health endpoint still reported OK because it checks database connectivity with `SELECT 1`.

- **Owner** — engineering and operations. Back up the database, record existing tier assignments, stop old writers, apply the repository migration sequence and reconcile memberships and plan labels. Migration 0010 renames legacy tiers. Do not run it blindly over accounts already assigned new tier names.
- **Pass when** a pending migration fails a deployment readiness check, the demo owner can list invitations, and a test invoice request and a waitlist request can be retrieved by operations. Validate with a disposable tenant. Keep the lightweight liveness check.
- **Evidence** — [migration journal](../../packages/db/drizzle/meta/_journal.json), [tier remapping](../../packages/db/drizzle/0010_nebulous_colleen_wing.sql), [plan requests](../../apps/api/src/routes/plan-requests.ts#L35), [health](../../apps/api/src/routes/health.ts#L13), [team query](../../apps/api/src/routes/invitations.ts#L121).

**Correct two acquisition promises.** The homepage says “nothing is saved.” Successful public audits record the URL, event and time, as the privacy page explains. It also advertises “every page” while the worker caps collection at 20 and may stop earlier. The paid report preview already states the cap.

- **Suggested copy** — “Free, no signup. We record the website address and time to measure audit usage.” Link the privacy notice. “Get a prioritized report covering up to 20 pages, plus homepage speed and accessibility checks.”
- **Pass when** the homepage, pricing, sample and delivered report agree on coverage, a large test site shows the actual checked count, and the retention statement matches the event payload. Review whether URL query strings are necessary for measurement.
- **Evidence** — [homepage](../../apps/web/src/app/page.tsx#L95), [event write](../../apps/api/src/lib/funnel.ts#L14), [privacy notice](../../docs/legal/privacy-policy.md#L23), [collector](../../services/workers/src/report/collect.ts#L13), [preview](../../apps/web/src/app/audits/FullReport.tsx#L78).

### 2. Before a guided NGO pilot

**Keep signed-in audits in the workspace.** The top bar and Overview route “New audit” to the homepage. Its form uses public `POST /audit` and prompts for signup. Only `POST /audits` saves findings in the organization. The dashboard also treats a failed audit request as empty history and zero known failures as a pass.

- **Owner** — web. Point signed-in writers to `/audits#run`, and give viewers a read-only history link. Show distinct loading, no result, error with retry, partial and completed states.
- **Pass when** both buttons lead to saved history without signup, a first-time user sees “Run your first audit,” an API failure preserves prior results or offers retry, and only a complete set of passing checks gets the success message.
- **Evidence** — [top bar](../../apps/web/src/lib/ui.tsx#L366), [overview](../../apps/web/src/app/dashboard/page.tsx#L40), [public form](../../apps/web/src/app/AuditForm.tsx#L35), [organization history](../../apps/api/src/routes/org-audits.ts#L39).

**Make the first purchase easier to complete.** The locked full-report card offers a sample PDF but no direct order action. The strongest conversion moment is when a user understands the top problem on their own site. Show “Request Starter · ₹1,999 + GST once” beside the sample. Explain ownership verification and whether the one supported change applies. Keep a manual option for non-WordPress organizations. Assign a person to check the invoice queue even if email fails.

- **Pass when** an owner can request Starter from the results, operations can find that request, and the owner knows the next step and can recover their account. Verify reset, invite and invoice notification delivery to test inboxes. Keep a stable credential key before storing any real site credentials.
- **Evidence** — [locked card](../../apps/web/src/app/audits/FullReport.tsx#L72), [request handling](../../apps/api/src/routes/plan-requests.ts#L35), [manual and approved fixes](../../apps/api/src/routes/remediation.ts#L89).

**Finish the research merge and handle failures honestly.** The earlier merge removed a standalone page, but the readiness card still sends users to “View research status” at `/research`. The redirect lands on Audits, where the section disappears with no history and no queue. A second problem is that the account screen suppresses invitation errors and can present an email configuration message instead.

- **Pass when** an unavailable scan with no report has a clear status and no empty destination, a released report opens directly at the research section, and a failed invitation lookup has its own retry action. Verify keyboard navigation and focus across the four report tabs. The tab buttons have ARIA roles but no arrow-key handler.
- **Evidence** — [readiness](../../packages/shared/src/readiness.ts#L42), [readiness links](../../apps/web/src/lib/plan-readiness.tsx#L38), [research visibility](../../apps/web/src/app/audits/ResearchReports.tsx#L156), [tabs](../../apps/web/src/app/audits/ResearchReports.tsx#L321), [invitation load](../../apps/web/src/app/account/page.tsx#L105).

### 3. Before expanding subscriptions

**Sell distinct outcomes.** Keep the five internal tiers. Focus acquisition on the free check and Starter. Offer Growth when the customer needs a repeatable content workflow.

| Tier | Current offer before GST | Recommendation |
|---|---|---|
| Free | Seven checks and manual guidance | Demonstrate one specific finding and how to verify improvement. |
| Starter | ₹1,999 once | Lead with the report, named site, coverage and supported WordPress change. Track credit eligibility for the first monthly Growth invoice within 30 days. |
| Growth | ₹5,999/month | Show the path from facts to approved export and calendar. State “15 new drafts per month, manual and AI combined.” Confirm provider availability separately. |
| Pro | ₹12,999/month, waitlist | Demonstrate a real Postiz draft receipt before promoting distribution. Distinguish staging from publishing. |
| Max | ₹21,999/month, waitlist | Keep live monitoring off the sales promise until the team can show a recent successful provider check and a clear stale-data state. |

The pricing matrix describes an AI allowance, while manual drafts use the same counter. The pilot document also describes the older ₹5,999 Starter subscription. Use the [current plan definitions](../../packages/shared/src/plans.ts#L24) for sales and update the [pilot brief](../../docs/plans/feature-spec-starter-pilot-proof.md#L10). Compare [pricing copy](../../apps/web/src/lib/plans-ui.tsx#L136) with [draft accounting](../../apps/api/src/routes/content.ts#L107).

**Improve measurement before interpreting a pilot.** The funnel adds fix and connect clicks and divides by audit runs. A single audit can produce multiple clicks. Label that ratio clicks per run and measure unique conversions separately. Demo exclusion depends on the literal text “(demo)” in a name, which misses “Demo Foundation.” Use an explicit test-organization marker. The existing paid activation metric targets Growth. Add an independent Starter outcome.

| Question | Measure |
|---|---|
| Does the free audit create intent? | Unique completed public audits with at least one next-step click divided by completed public audits. Use a short-lived audit identifier. |
| Does Starter deliver value? | Share of paid Starter organizations that open a completed report within 7 days. Track verified fixes separately among eligible sites. |
| Does Growth earn renewal? | Share of activated Growth organizations exporting an approved piece in 14 days, then repeating in month two. Record manual and assisted drafts separately. |
| Can the team deliver it? | Time to respond to an invoice request, report completion rate, ownership verification drop-off, support minutes per organization and restore outcomes. |

Evidence — [funnel aggregation](../../apps/api/src/scripts/funnel-report.ts#L20), [pilot exclusions and activation](../../apps/api/src/lib/starter-metrics.ts#L49).

## Pilot acceptance plan

1. **Engineering** — fix migration readiness, reconcile the demo tiers and rerun a paid request, invite lookup and reset flow in an isolated release environment.
2. **Product and web** — align the two public promises, repair signed-in routing and dashboard states, and remove the research dead end. Check with a keyboard, at mobile width and at 200% zoom. Verify form errors, modal focus return and report tabs.
3. **Operations** — run one authorized WordPress staging site through verify, report, preview, approve, public recheck and restore. Include a site with schema already present and a non-WordPress site. Show a reviewer which pages were skipped and why.
4. **Founder** — demonstrate the corrected offer to five NGO decision makers. Use the earlier pilot's two-of-five interest threshold as a proposed test for the **new** one-time price, with at least one actual paid order before expanding. Record objections separately for ownership friction, price and report usefulness.
5. **Decision** — expand only after the team can reproduce delivery and show a paid outcome. If buyers get stuck at verification, offer assisted setup before adding another module.

