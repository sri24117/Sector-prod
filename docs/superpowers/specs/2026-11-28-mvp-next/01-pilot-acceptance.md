# Specification 01: real-world Starter pilot acceptance

Date: 2026-11-28. Status: PROPOSED execution checklist, extending the existing
Starter pilot proof and go-live checklist. This spec adds no product feature,
database table or provider. It does not claim that acceptance has been performed.

## Goal, user and success

An NGO comms generalist completes a useful outcome with the product; the operator
can explain, reproduce and recover from each step. First verify on a site and
accounts under the team's control, then observe one supervised NGO before expanding.

Keep the already recorded pilot business bar: five buyer conversations, at least
two agreeing to a paid one-month pilot, and one written confirmation within 14 days.
This is a separate commercial result, not a software test result. Track support time.

## Current behavior and scope

Auth, ownership verification, full reports/PDF, WordPress preview/apply/recheck/
restore, content approval/consent/export, manual calendar/campaign packs and manual
invoice activation are implemented locally. Real-site/provider acceptance remains
open. Four-pillar research requests are unavailable. AI can remain disabled.

In scope: release setup, real-world acceptance, usable recovery, a redacted
evidence record and one observed customer journey. Out of scope: auto-publishing,
Google Ads, new CMS connectors, subscriptions, AI activation and changing prices.
Starter does not acquire an FCRA prerequisite from the Ad Grants workflow.

## Prerequisites and inputs

- An exact candidate commit/tree and recorded dependency/runtime versions.
- An owned staging WordPress site, Companion plugin and Application Password.
  Record authorization, site URL and intended change privately before mutation.
- A Starter fictional/test organization with a verified website; a second tenant
  for isolation checks. Keep demo/test traffic out of reported customer outcomes.
- Production-like API/web/worker, migrations through the actual release's latest
  migration, HTTPS, encrypted credentials and database/Redis persistence.
- Approved sender configuration and owned recipient inboxes for email acceptance.
- A recoverable database backup plus the credential encryption key stored outside
  the server. A documented incident/support owner and rollback method.

Never put keys, recipient addresses, reset tokens, raw beneficiary data or
customer conversations in committed evidence. Use synthetic stories/consent on
staging and a redacted summary in the repository; sensitive proof stays private.

## Acceptance journey

| Step | Action | Required evidence | Failure/recovery |
|---|---|---|---|
| 1 | Deploy the candidate and sign in | Web/API healthy; correct plan and organization; migration/check output | Roll back the candidate; restore only under the approved recovery procedure |
| 2 | Save profile and verify the owned site | Verification succeeds for the exact host; invalid profile submission changes nothing | Correct the code/DNS/meta setup; show an actionable error |
| 3 | Audit and inspect findings | Compare every reported finding with the live source; record false positives/negatives | Mark uncertain findings; do not present them as verified |
| 4 | Generate the full report | Queued job reaches done; HTML and downloaded PDF agree; coverage limits are visible | A failed/timed-out job reaches a terminal state and allows a safe new request |
| 5 | Preview and apply one supported WordPress fix | Human-reviewed before/after; correct site and schema in delivered page source; successful re-crawl | Concurrent edit refuses stale apply; failed re-crawl shows applied/unverified |
| 6 | Restore the WordPress change | Prior value is restored and verified, including relevant caches | Escalate to the named incident owner; do not issue blind repeat writes |
| 7 | Create, approve and export content | One fact-based manual draft; source facts, explicit beneficiary declaration, human approval and successful file | Missing/revoked consent blocks export; editing resets approval |
| 8 | Plan a campaign/calendar item | Correct draft, channel, date and responsible person survive navigation and reload | No accidental second piece or duplicate calendar item after retry |
| 9 | Test team access | Invite/new-user join, expired-link replacement, conflicting-account rejection and seat-cap race | Existing accounts remain usable; tokens are not leaked |
| 10 | Verify mail and manual billing | Reset email and invoice request arrive in owned inboxes; activation follows payment reconciliation | Persisted requests survive mail failure; no fake activation or charge |
| 11 | Exercise access/recovery | Other tenant and viewer cannot mutate/export; backup restore succeeds in an isolated environment | Record and fix a release blocker before further NGO onboarding |

Validate the free audit separately against at least five public NGO sites. Paid
full-site crawls and website changes use an owned or explicitly authorized site.
Actual publication remains a separate, explicit human step.

## UI and support acceptance

Observe the customer from signup to first verified fix or approved export. Ask
them to explain what to do next; record confusion before coaching. Use the shared
responsive/keyboard criteria in the index. Exercise a slow network, disconnected
provider and server error. Record warm navigation timings and document reloads;
do not extrapolate a local sample to production latency guarantees.

Report time to first useful outcome, unsupported steps, assistance required and
support minutes. No invented numeric adoption or performance target is introduced
here; use the observations to agree the next pilot bar.

## API/data changes

None required by this spec. Reuse existing routes/repositories and operations
scripts. Defects discovered during acceptance get their own scoped fix and
regression coverage. A request for a new schema, auth scheme or external service
is not automatically authorized by this acceptance checklist.

## Evidence record template

For each run record: candidate identifier; environment/date; fictional or redacted
organization ID; operator/reviewer; authorized site; step; expected result; actual
result; source/screenshot/private evidence reference; elapsed time; pass/fail/
blocked; discrepancy; recovery tested; follow-up owner. Leave unperformed rows
blank or blocked. A credentials gap is not a passed test.

## Release criteria

- [ ] All acceptance steps pass on the same candidate, or an explicitly deferred
      item is removed from the customer promise and UI.
- [ ] No unresolved cross-tenant access, consent bypass, unsafe duplicate write,
      account lockout or inability to restore the tested website change.
- [ ] Evidence includes one real WordPress round trip and one inspected report/PDF.
- [ ] Mail links use the actual configured host and work after delivery.
- [ ] Backup restoration is demonstrated without touching production data.
- [ ] One NGO completes the core loop; the operator records support effort and
      the first useful outcome before onboarding NGO two.

## References and outstanding inputs

Relevant code: `apps/api/src/routes/{auth,reports,remediation,content,calendar,invitations}.ts`,
`services/workers/src/report/`, `plugins/wordpress/sector-companion/`.
See [existing pilot decisions](../../../plans/feature-spec-starter-pilot-proof.md)
and [go-live checklist](../../../runbooks/go-live-checklist.md).

Outstanding inputs: staging host/account access, release environment, owned inboxes,
incident owner and participating NGOs. Supply them when executing acceptance;
they do not block creating these spec files.
