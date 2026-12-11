# Database workstream spec

Date: 2026-12-11 · Status: proposed in PR, awaiting human review · Owner: database thread

This is the database layer's part of the "finish the MVP" plan (tasks 2, 3, 4 and 8 of
the plan doc). Backend, frontend and tools have their own specs in `docs/specs/`. This
file is the contract between them: any table, column or grant another workstream needs
is listed here, so the backend thread builds against this schema, not a guess.

Rules that still apply: CLAUDE.md §3 (tenant isolation), §6 (no invented fields), §7
(stop conditions). Everything new is tenant-scoped through `scopedDb(orgId)` except the
two auth helpers in §4, which work on `sessions` the same way the existing auth code does.

## 1. Worker database role (plan task 2)

**Problem.** The BullMQ worker runs Chromium against untrusted websites and connects with
the owner's `DATABASE_URL`. A compromised render job could read or rewrite every tenant's
data, including password hashes, session hashes and encrypted CMS credentials.

**Design.** A separate login role, `sector_worker` by default, with grants on only the
tables the worker's code actually touches. The grants are code, not a one-off SQL file:
`packages/db/src/worker-role.ts` holds the list and applies it idempotently.

| Table | Grant | Why the worker needs it |
|---|---|---|
| `reports` | `SELECT`; `UPDATE (status, error, summary, html, pdf, finished_at)` | `runReportJob` reads the job row and writes the result |
| `organizations` | `SELECT` | report header shows the organization name (`scopedDb().organization.get()`) |
| `organization_profiles` | `SELECT` | daily Ad Grants sweep checks the ops-confirmed FCRA gate |
| `ad_grant_accounts` | `SELECT` | sweep finds the linked Google Ads account |
| `compliance_alerts` | `SELECT, INSERT`; `UPDATE (resolved_at)` | sweep records and resolves alerts |

Everything else, including `users`, `sessions`, `memberships`, `platform_connections`,
`password_reset_tokens`, `invitations`, `audits`, `findings`, content and consent tables,
is denied. The free-audit queue (`runAudit`) does not touch the database.

Known widening, accepted for now: `organization_profiles` holds PAN and FCRA numbers. The
FCRA gate does `select *` through `scopedDb`, so a column-level grant would break it.
Follow-up for the backend thread: make the gate select only `fcra_confirmed_at`, then
narrow this grant to `SELECT (organization_id, fcra_confirmed_at)`.

Role settings: `LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`, `CONNECTION LIMIT 10`,
`statement_timeout = 60s`, `idle_in_transaction_session_timeout = 60s`.

**How it is applied.**

- `pnpm --filter @sector/db migrate` (and `npm run migrate` in the api container, which the
  deploy runbook already runs) applies the role after the migrations whenever
  `WORKER_DATABASE_URL` is set. The role name and password come from that URL.
- `pnpm --filter @sector/db worker-role` applies it alone (after a restore, or to rotate
  the password: change the URL, run it, restart the worker).
- Applying revokes everything the role holds in `public` first, then grants the list
  above, so the grants on the server always equal the list in code.
- A new table is invisible to the worker until it is added to the list. That is the point.
- It refuses a role name that is not a plain identifier, or one equal to the owner role.

**Wiring.** `.env.example` gets `WORKER_DATABASE_URL`. `docker-compose.yml` passes it to
the worker container as its `DATABASE_URL` and no longer passes the owner URL. Local
`pnpm dev` keeps using `DATABASE_URL` for the worker, which is fine on a laptop.

**Rollback.** Point the worker back at `DATABASE_URL` in compose, then
`DROP OWNED BY sector_worker; DROP ROLE sector_worker;` as the owner.

**Verified by** `packages/db/test/worker-role.test.ts`: connects as the role and checks
that each allowed operation works and that reading `users`/`sessions`/`platform_connections`,
inserting into `audits`, updating `reports.organization_id` and deleting a report all fail.

## 2. One score scale (plan task 3)

Today three scores exist: the free audit (sum of 7 check weights, 0 to 100), the full
report (mean of four Lighthouse categories, 0 to 100, `summary.scoreModel = "2026-10.1"`)
and the research audit (four pillars and an overall, 0 to 100). They are on the same
numeric range but measure different things, which is how an NGO sees 65 in one and a
different number in the other.

**Which formula wins is HUMAN DECISION REQUIRED** (weights are a product call, CLAUDE.md
§7). The backend thread owns the shared scoring module. The database part is only what
makes the scores comparable and honest whatever formula is chosen:

- `audits.score_model text NOT NULL DEFAULT 'quick-2026-10'`: which formula produced the
  score. Existing rows get the default, which names today's 7-check formula. When the
  shared module ships, the backend writes its version label here, like the report does
  in `summary.scoreModel`.
- `research_audits.score_model text` (nullable; null = produced before this column).
- Range checks: `audits.score`, and each research-audit score when not null, must be
  between 0 and 100.
- No new score column on `reports`: `summary.overall` and `summary.scoreModel` already
  carry it, and duplicating it would let the two drift.

The UI can then refuse to compare two scores whose `score_model` differs, instead of
showing two unexplained numbers.

## 3. AI drafting approval queue (plan task 4)

Existing: `content_assets.status` moves `draft → approved → exported`, approval is
`POST /content/:id/approve`, and export and Postiz both refuse a draft. Missing: who
approved, when, a fast queue query, and per-organization AI usage for the token cap.

**Schema.**

- `content_assets.approved_by text` and `approved_at timestamptz`, both null until a person
  approves. Editing a draft resets them to null with the status (an edited draft needs a
  new approval).
- `CHECK (status in ('draft','approved','exported'))`, the three values the code uses.
  Rejection or a "changes requested" state is not in any spec: HUMAN DECISION REQUIRED
  before adding one.
- Not yet: a `CHECK (status = 'draft' or approved_at is not null)`. Existing API test
  fixtures insert approved and exported rows directly, so it would break the backend's
  tests. Until the backend has moved to `approve()` and updated its fixtures, the
  repository enforces it instead: `approve()` stamps both columns, and the older
  `transition(..., "approved")` stamps `approved_at`. Add the constraint (`NOT VALID`) in a
  later migration once that is done.
- New table `ai_usage`, one row per model call:
  `id, organization_id (FK, cascade), user_id, content_asset_id (FK, set null), provider,
  model, input_tokens int >= 0, output_tokens int >= 0, created_at`.
  It stores counts and model names only, never prompt or output text.

**Repository methods** in `scopedDb` (all filter by `organizationId`):

- `contentAssets.approve(assetId, revision, userId)`: `draft → approved` only at the given
  revision, stamps `approved_by` and `approved_at`. Returns null if stale or not a draft.
- `contentAssets.reviewQueue()`: this organization's drafts, oldest first.
- `aiUsage.record({ userId, contentAssetId?, provider, model, inputTokens, outputTokens })`.
- `aiUsage.tokensSince(since)`: `{ inputTokens, outputTokens, calls }` for the cap check.

The monthly cap's size is HUMAN DECISION REQUIRED (a pricing call). The backend thread
switches the approve route to `approve()` and records usage after each generation.

## 4. Session revocation

Sessions are opaque server-side rows (ADR-0005). Logout and password reset delete rows,
which works but leaves no record of why a session ended and no way to end one session
without its raw token.

- `sessions.revoked_at timestamptz` and `sessions.revoked_reason text`
  (`CHECK` in `logout`, `logout_all`, `password_reset`, `membership_removed`, `admin`).
- `packages/db/src/sessions.ts`:
  - `revokeSession(tokenHash, reason)` and `revokeUserSessions(userId, reason, { exceptTokenHash })`.
    Both set `revoked_at` **and** pull `expires_at` back to now, so the existing middleware
    (which checks only `expires_at`) rejects a revoked session immediately, before the
    backend adds its own `revoked_at is null` check.
  - `isSessionActive(row)`: one place that says what "active" means.
  - `pruneSessions(olderThanDays = 30)`: deletes rows expired or revoked longer ago than
    that, so the table does not grow forever. Ops or a scheduled job runs it.
- Backend follow-up: middleware also requires `revoked_at is null`; logout, password
  reset and member removal call the helpers instead of deleting.

## 5. Indexes

Reviewed every query in `tenant-scope.ts` and the auth code against the indexes.

| Change | Query it serves |
|---|---|
| `audits (organization_id, created_at)` replaces `audits_org_idx` | `audits.list` / `latest` order by `created_at desc` |
| `content_assets (organization_id, created_at)` replaces `content_org_idx` | list, monthly allowance count |
| `content_assets (organization_id, status, created_at)` | review queue, `countWithStatus` |
| `calendar_items (content_asset_id)` | cascade delete of a content asset |
| `compliance_alerts (account_id) where resolved_at is null` | sweep's `resolveAllOpenForAccount` |
| `remediation_logs (organization_id, finding_id, created_at)` | previous-attempt lookup in remediation |
| `ai_usage (organization_id, created_at)` | `tokensSince` |
| `sessions (user_id) where revoked_at is null` | `revokeUserSessions` |

Left as they are: every other table already has an index on its tenant column or its
lookup column, and the tables are small at pilot scale.

## 6. Backups

The nightly `pg_dump` service and runbook are sound. Changes:

- `infra/backup.sh` checks each dump with `pg_restore --list` before giving it its final
  name, so a corrupt archive is never kept as "good".
- Runbook: after restoring into a fresh server, run `worker-role` (or `migrate`) so the
  `sector_worker` role exists with its grants. A restore into a cluster without the role
  prints harmless `role does not exist` errors for the dump's GRANT lines; the script fixes
  them.
- Not changed, still open in `docs/runbooks/uptime-and-backups.md`: an off-site copy
  (choose one of the listed options) and one tested restore before the pilot. Those need
  the server and are ops tasks.

## 7. Migration

One hand-written migration, `drizzle/0010_db_hardening.sql`, in the same style as `0009`
(that migration has no drizzle-kit snapshot either, so `drizzle-kit generate` would not
diff cleanly; hand-written keeps the journal honest). It is additive except for the two
index replacements. Take a backup first (`backup.sh --once`), as the deploy runbook says.

## 8. Not in this workstream

API routes and middleware (backend), UI for the review queue and usage (frontend), the
scoring formula itself (backend, after the human decision), scheduling `pruneSessions`
(backend or ops).
