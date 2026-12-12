# Backend workstream spec (API + worker)

Status: DRAFT, 2026-12-11. Owner: backend thread. Branch: `backend/pilot-hardening`.
Source plan: "Finishing the SEctOr MVP with Claude" (tasks 3, 4, 10) plus two
security gaps from the 2026-12-11 review.

Scope is `apps/api` and `services/workers` only. The frontend (`apps/web`),
database (`packages/db` schema and migrations, worker DB role) and tools/infra
(CI, compose, deploy, MCP, WordPress plugin) belong to the other workstreams.
Where a backend item needs something from them, it is listed under
"Hand-offs" and not done here.

Each item uses the four-part brief: Job, Why, Guardrails, Done.

---

## B1. Email enumeration at signup

**Job.** Stop `POST /auth/signup` from telling an anonymous caller whether an
email already has an account.

**Why.** Today a duplicate email returns `409 email_taken` with "An account with
that email already exists." Anyone can probe which NGO staff use SEctOr. Login
and password reset already avoid this (dummy-hash timing, identical reset ack).

**What can be fixed now, without a schema change.**

- A duplicate email no longer returns `email_taken`. It returns
  `409 signup_unavailable` with a message that does not confirm the account:
  "We could not create an account with these details. If you already use
  SEctOr, log in or reset your password."
- The existing account holder gets an email: "Someone tried to create a SEctOr
  account with your email. If it was you, log in or reset your password."
  Best effort, idempotent per hour, never fails the request.
- The duplicate is written to the security log as `signup_duplicate_email`.
- Timing: the password is already hashed before the insert, so both paths do
  the argon2 work. Kept that way and covered by a comment.

**Residual risk.** Success (201 + session) still differs from failure, so a
caller who submits a full valid signup can still tell. The rate limit (5 per
10 minutes per IP) keeps this slow. Closing it fully needs verify-first signup:

> HUMAN DECISION REQUIRED: switch to verify-first signup? Signup would always
> answer "Check your email to finish creating your account", the account stays
> pending until the emailed link is opened, and only then is a session issued.
> Needs `users.email_verified_at` and a verification-token table (database
> workstream), an email template, and a new web screen (frontend workstream).
> It also adds a step before a prospect from the free audit sees their
> dashboard, which is a funnel cost.

**Guardrails.** No change to the success path or to the response shape on
success. No new table.

**Done.** Tests: duplicate signup returns `signup_unavailable` with no
`email_taken` wording; the existing user is emailed (fake transport); a
second org is not created; the security event is logged.

---

## B2. Session revocation

**Job.** Let a signed-in user see their active sessions and sign out other
devices, and make sure a removed or downgraded credential cannot keep a
session alive.

**Why.** Sessions last 30 days. Today the only revocation is logout (current
device) and password reset (all devices). A lost phone or a shared office PC
stays signed in for a month.

**Endpoints** (all `authenticate`, all filtered by `sessions.user_id =
request.auth.userId`; the sessions table has no organization column because a
session belongs to a user, and the user has exactly one membership):

| Method | Path | Result |
|---|---|---|
| GET | `/auth/sessions` | `[{ id, createdAt, expiresAt, current }]`, newest first, expired rows left out |
| DELETE | `/auth/sessions/:id` | 204. Revokes one of the caller's sessions. Unknown id or another user's id: 404 (no difference). Revoking the current one also clears the cookie. |
| POST | `/auth/sessions/revoke-others` | `{ revoked: n }`. Deletes every session of the caller except the current one. |

Every revocation writes `session_revoked` / `sessions_revoked_others` to the
security log.

**Also.** `authenticate` deletes an expired session row when it sees one, so
expired tokens do not pile up.

**Not in this slice.** Device or IP labels for each session need new columns
(`user_agent`, `last_seen_at`): hand-off to the database workstream if wanted.
Member removal does not exist yet as an endpoint; when it is added it must
delete the removed user's sessions in the same transaction.

**Done.** Tests: list shows only the caller's sessions with `current` set;
deleting another user's session id returns 404 and leaves it working;
revoke-others signs out a second device but not the caller; a revoked token
gets 401.

---

## B3. AI drafting with an approval queue and the consent gate

**Job.** Make AI drafting usable for the pilot: one switch to turn it on, every
draft lands in a review queue, and nothing reaches Postiz or export without a
human approval and an active consent record.

**What already exists (verified in code and tests).**

- `@sector/ai` calls the Anthropic Messages API only when `LLM_PROVIDER`,
  `ANTHROPIC_API_KEY` and `LLM_MODEL` are all set; otherwise `501`.
- Beneficiary names are swapped for `[BENEFICIARY_n]` placeholders before the
  call and restored after (`content/consent.ts`), tested.
- Drafts are stored as `status: "draft"`. Export and the Postiz handoff refuse
  drafts (`409`) and re-check active consent at send time (`403`), tested.
- A monthly per-org allowance of generated pieces (`CONTENT_ALLOWANCE`).

**Gaps closed in this slice.**

1. **Review queue endpoint.** `GET /content/review-queue` returns the org's
   drafts awaiting approval, oldest first, each with `missingConsentFor`
   computed by the deterministic gate, so a reviewer sees consent problems
   before approving. Read role is enough to view; approval stays
   owner/staff.
2. **Approval shows consent gaps.** `POST /content/:id/approve` now returns
   `missingConsentFor` with the approved asset. It does not refuse: the Slice 5
   design (and its test) lets a person approve the wording before the consent
   form is collected, and export and Postiz enforce consent at send time, so a
   consent revoked after approval still blocks.
   HUMAN DECISION REQUIRED (optional): should approval itself be blocked until
   consent is on file? That would change the Slice 5 rule.
3. **Usage logging.** The provider returns `usage` (input and output tokens)
   from the API response. The content route logs
   `{ organizationId, model, inputTokens, outputTokens }` on every generation,
   and stores nothing new in the database.
4. **Effective token cap.** `max_tokens` stays at 1,500 per draft and input is
   bounded by the request schema (20 facts x 1,000 chars), so the monthly
   piece allowance is also a token cap. A separate per-org token budget needs a
   usage table: hand-off to the database workstream if the founder wants a
   rupee cap rather than a piece cap.
5. **Explicit Postiz test.** A test that an AI-generated draft, never approved,
   cannot be sent to Postiz, and that approving it while consent is missing is
   refused.

**Turning it on** (deploy, owned by tools/infra): set `LLM_PROVIDER=anthropic`,
`ANTHROPIC_API_KEY`, `LLM_MODEL`.

> HUMAN DECISION REQUIRED: which model. Recommendation: `claude-sonnet-5-5`
> for drafts (quality and cost balance); `claude-haiku-5-5` if cost matters
> more than tone. Data residency: only pseudonymized text leaves India, per
> CLAUDE.md §5; free-text facts can still carry a village or age, which is why
> human approval is mandatory.

**Guardrails.** The model never changes status. Every status change is a
deterministic endpoint called by a person. No beneficiary name in a prompt.
API key only from env.

---

## B4. One score scale for the quick audit and the full report

**Job.** An NGO that sees "65" in the free audit must see the same number for
the same thing in the full report.

**Today, side by side.**

| | Quick audit (`services/crawler/src/audit.ts`) | Full report (`services/workers/src/report/analysis.ts`) |
|---|---|---|
| Inputs | 7 checks on the homepage HTML, robots.txt, llms.txt | Lighthouse on the homepage |
| Weights | schema 20, AI crawlers not blocked 15, llms.txt 5, headings 15, FAQ 20, impact stat 15, freshness 10 | performance, SEO, accessibility, best practices, 25 each |
| Scale | 0 to 100, pass earns the weight | 0 to 100 |
| Rounding | integers by construction | `Math.round` of the mean |
| Model id | none | `SCORE_MODEL = "2026-10.1"` |

Both are 0 to 100, but they measure different things, so the numbers cannot
agree.

**Proposal.**

- One pure module, `packages/shared/src/visibility-score.ts`, owns the check
  list, weights and the `VISIBILITY_SCORE_MODEL` id. The quick audit calls it.
- The full report runs the same 7 checks on the homepage (the worker already
  has the crawler package) and shows that as the headline "Visibility score".
  Lighthouse stays in the report as four "Website health" area scores, not
  averaged into the headline.
- Both API responses carry `{ score, scoreModel, checks[] }` with the same
  check ids, so the web app renders one component for both. `summary.overall`
  in the full report becomes the visibility score; a new `summary.health`
  holds the Lighthouse mean for the existing area view.

**Decision (founder, 2026-12-11):** the headline score is the 7 visibility
checks with the current weights. Lighthouse stays as separate website health
areas. Old reports keep their stored `scoreModel` ("2026-10.1" = Lighthouse
mean) and are not recalculated.

**Built.**

- `packages/shared/src/visibility-score.ts`: weights, `visibilityScore()`,
  `VISIBILITY_SCORE_MODEL = "visibility-2026-12.1"`.
- The crawler's `runAudit` takes its weights and its score from that module and
  returns `scoreModel`.
- The full-report worker runs `runAudit` on the homepage in parallel with the
  crawl. `summary.overall` is now the visibility score, `summary.checks` the 7
  checks, `summary.health` the Lighthouse mean, `summary.areas` unchanged. If
  the visibility checks fail, `overall` is null and the report says so.
- The report HTML/PDF labels the big number "visibility score, the same 7
  checks as the free audit" and shows website health underneath.

**API contract for the frontend workstream.**

- `POST /audit`: unchanged plus `scoreModel`.
- Full report `summary`: `{ scoreModel, overall, checks, health, areas, coverage, pages, actions, topActions }`.
  `overall` no longer depends on the speed test: the web notice "including the
  speed test, so there is no overall score" (`apps/web/src/app/audits/FullReport.tsx`)
  should key off `overall === null` instead.

**Done when** the 6 test NGOs are re-run and both views match. Not yet done:
this needs the sites reachable (the cloud sandbox cannot reach them).

## B5. Postiz handoff hardening (if time allows)

Already strong: operator-controlled HTTPS base URL, no redirects, guarded
agent, idempotency key per org/connection/asset/revision/channels, re-check of
revision and consent after the network call, "reconciliation required" instead
of blind retries. Remaining work, lower priority:

- An ops script to list pending (`claimed` but not `complete`) handoff keys,
  so reconciliation is not a Redis console job.
- Store the Postiz receipt on the content asset (needs a column: database
  workstream).

---

## Hand-offs to other workstreams

| To | What | Why |
|---|---|---|
| Database | `users.email_verified_at` + verification tokens (only if verify-first signup is approved) | B1 |
| Database | `sessions.user_agent`, `sessions.last_seen_at` (optional) | B2 device labels |
| Database | per-org LLM usage table (optional) | B3 rupee cap |
| Frontend | Show "Signed-in devices" in account settings using B2 endpoints; show the review queue using B3; handle `signup_unavailable` (the message is already user-ready) | |
| Frontend | Render the full report's `summary.overall` as the visibility score, `summary.health` as website health; fix the "no overall score" notice | B4 |
| Tools/infra | Set the three LLM env vars on the VPS once the model is chosen | B3 |

## Test commands

```
pnpm -r --filter=!@sector/web build   # packages the API imports
pnpm --filter @sector/api test        # needs Postgres + Redis (see packages/db/src/test-db.ts)
pnpm typecheck && pnpm lint
```
