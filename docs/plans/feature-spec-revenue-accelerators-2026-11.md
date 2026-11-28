# Feature: Revenue accelerators — V1 → first paying customer

Status: **draft** — written 2026-11-28 against `main` at `d276bf4`.
Scope confirmed by the founder. No external review yet.
Format: MVP Feature Card (docs/methodology/AI_ENGINEERING_HANDYBOOK.md §24),
shaped by the founder's Builder Playbook.

---

## Goal

Move SEctOr from a technically-ready MVP to first paid revenue.
Four targeted additions — a sales-closing PDF report, AI content unblocking,
a research feature gate change, and team invites — are the minimum set that
closes the perception gap between what the product does and what a buyer
believes they are paying for.
No new plans. No new pricing. No speculative infrastructure.

## User

### Primary buyer (decision-maker): Director / General Secretary

FCRA-registered NGO, 10–25 staff, single website (usually WordPress).
Approves monthly spend up to ₹10,000 without board approval.
Evidence-driven: needs a document they can attach to an internal approval email.
Trust barrier: "Show me something official before I give you my card details."

### Primary operator (daily user): Comms / Programme generalist

One person, no developer background.
Reads the report findings and acts on recommendations.
Manages two to five people's content output.
Invite barrier: "If I can loop in my content associate, this pays for itself."

---

## Why

The current Starter plan works technically. The kill-test bar (2 of 5 buyers agree to
a paid pilot) is not yet met. Buyer interviews surface three blockers:

1. **No tangible deliverable on sign-up.** The report lives inside the app.
   The director cannot forward a PDF to a trustee. This is the single biggest
   friction point in the sales close.
2. **Content tab says "not switched on yet".** An 18-character error message
   destroys the perceived completeness of the product. AI gen is built; the
   provider key is the only missing piece.
3. **Research is locked to Growth.** Buyers on Free see the Research tab,
   click it, hit a plan wall, and leave. Moving it to Starter converts a
   rejection into an aha moment.
4. **Only the owner can use the app.** NGO comms teams are 2–4 people.
   An app that only one person can log into has half the daily usage, half
   the stickiness, and a much weaker renewal case.

**The decision:** "We will add the four lowest-effort levers that convert a
technically-ready product into one a director will sign a purchase order for."

---

## Assumptions (Playbook ch. 1)

| # | Assumption | Type |
|---|---|---|
| 1 | A branded PDF document that the director can forward is the last mile of the sales close | Not yet validated — this spec bets on it |
| 2 | The FCRA eligibility summary is the highest-value fact an NGO director needs right now (CSR grant season) | Strong signal from buyer interviews |
| 3 | Enabling AI content gen with a real key will not expose PII — the consent/placeholder layer is already built and tested | Validated in Slice D of `feature-spec-starter-pilot-proof.md` (pending) |
| 4 | 15 Starter allowances are enough to demonstrate value before renewal | Human choice — revisit after first 3 paid months |
| 5 | Research → Starter does not erode the Growth upgrade path | Acceptable: Growth's headline is Ad Grants + unlimited content, not Research |
| 6 | 2–3 seat invites are enough for the target NGO size | Human choice — revisit at Growth |
| 7 | A bcrypt-hashed token + 72-hour expiry is sufficient security for invite links | Technically conservative; no financial data on the invited seat's first action |

**Kill test, within 14 days of shipping Slice 1:**
Show the FCRA Eligibility PDF to 5 real buyers.
Bar: at least 3 say "I would attach this to an internal approval" and at least 1
converts to a paid Starter pilot within 7 days of receiving the PDF.

---

## Current behavior (read on `main` at `d276bf4`)

- `packages/shared/src/plans.ts`: `Feature` = `"full_report" | "wordpress_fix" | "content" | "ad_grants"`. No `research_report` or `team_invite` feature keys.
- `apps/api/src/routes/reports.ts`: `GET /reports/:id/pdf` returns a stored PDF blob per audit report. No org-level eligibility PDF route exists.
- `packages/ai/src/index.ts`: Provider reads `LLM_PROVIDER` env var. Local `.env` has `LLM_PROVIDER=anthropic` with a mock key. Content generation returns "not switched on yet" because the mock key is rejected by the Anthropic API.
- `apps/api/src/routes/research-audit.ts`: Research route is currently plan-gated at Growth. The `/research` page shows "coming soon for Starter" copy.
- `packages/db/src/schema.ts`: `memberships` table holds `organizationId`, `userId`, `role`, `joinedAt`. No invitation table exists.
- Org profile data (`organizationProfiles` table) stores: `panNumber`, `section12ANumber`, `section80GNumber`, `fcraSelfDeclared`, `fcraRegistrationNo`, `fcraConfirmedAt`, `orgType`, `websiteUrl` — all accessible via `GET /organization/profile`.
- `findings` table: `checkId`, `passed`, `detail`, `weight` — these are the per-check audit results that map to FCRA eligibility signals.

---

## Desired behavior

Four slices. Slice 1 is the sales closer and ships first (target: 2 working days).
Slices 2 and 3 are small and can land the same week. Slice 4 is a week of work
and ships independently.

---

### Slice 1: FCRA Eligibility Report PDF

**What the user gets:** A "Download Eligibility Summary" button on the Account page
that produces a branded, single-page PDF. The director forwards it to a trustee.
The comms person attaches it to a CSR grant application.

#### API: `GET /organization/fcra-report/pdf`

Authentication: `authenticate` middleware (any authenticated member of the org).
Plan gate: `hasFeature(plan, "full_report")` — Starter and above.
Rate limit: 10 per hour per org.

**Server-side logic (synchronous, no queue):**

1. Load `organizationProfiles` row for `organizationId`. If no profile, return 404 with
   `{ error: "no_profile", message: "Complete your organization profile first." }`.
2. Load the most recent completed audit `findings` for the org (latest `reports` row
   where `status = "done"`). If no completed audit, the eligibility section renders
   with "No audit completed yet" for each check.
3. Map finding `checkId` values to the seven FCRA-eligibility signals below.
   These are display-only and do not create any legal claim:

   | Signal | Finding checkId(s) | Display label |
   |---|---|---|
   | HTTPS active | `https` | Secure website (HTTPS) |
   | Google-indexed | `google_indexed` | Indexed by Google |
   | No critical broken links | `broken_links` (passed) | No broken navigation |
   | Mobile-friendly | `mobile_friendly` | Mobile-optimised |
   | Contact page exists | `contact_page` | Contact information visible |
   | Org name in footer | `footer_org_name` | Organisation identity in footer |
   | Privacy policy present | `privacy_policy` | Privacy policy page |

4. Render an HTML template server-side (inline `<style>` block, no external fetch):
   - **Header:** SEctOr wordmark (SVG inline, emerald `#087A50`) · Report date · "WEBSITE ELIGIBILITY SUMMARY"
   - **Section A — Organisation identity:** Name · Type · PAN · Section 12A · Section 80G · FCRA Reg. No. (or "Not provided") · FCRA status badge: "Ops-Verified ✓" if `fcraConfirmedAt` is set, "Self-Declared" otherwise.
   - **Section B — Website eligibility checklist:** 7 rows, each with a ✓ (green `#168653`) or ✗ (grey `#9AA39E`) based on audit findings. If no audit: all rows show `—`.
   - **Section C — Disclaimer (small, italic):**
     "FCRA registration number, PAN, 12A and 80G values are entered by the organisation and
     have not been independently verified by SEctOr unless a verification badge is shown.
     This document is for internal reference only and does not constitute legal or regulatory advice."
   - **Footer:** "Prepared by SEctOr · sector.io · `{date}`"
5. Convert HTML to PDF using Puppeteer (already a dependency in `apps/workers`).
   - Launch a local browser instance (not a network call).
   - `page.setContent(html, { waitUntil: "load" })`
   - `page.pdf({ format: "A4", printBackground: true, margin: { top: "24mm", bottom: "20mm", left: "20mm", right: "20mm" } })`
   - Return the buffer directly — do **not** store in the DB (no schema change needed).
6. Set headers:
   - `Content-Type: application/pdf`
   - `Content-Disposition: attachment; filename="sector-eligibility-{orgSlug}-{date}.pdf"`
   - `Cache-Control: private, no-store`

**Where to add the route:**
Create `apps/api/src/routes/fcra-report.ts` and register in `apps/api/src/app.ts`
after the existing `reportsRoutes` registration.

#### Frontend: download button on `/account`

File: `apps/web/src/app/account/page.tsx`

- Add a new "Eligibility Summary" card in the statutory compliance section.
- Primary button: **"Download Eligibility PDF"** (`data-testid="download-eligibility-pdf"`).
- Plan gate: visible to Starter+. Free-plan users see a locked state with
  "Available on Starter — Contact SEctOr to upgrade."
- On click: `fetch("/api/organization/fcra-report/pdf")` → `blob()` → trigger download.
- Loading state: spinner + "Preparing PDF…" text.
- Error state: toast "Could not generate report — try again in a moment."

#### Tests

- `apps/api/test/fcra-report.test.ts`
  - Unit: HTML render function produces all 7 checkId labels regardless of finding data.
  - Unit: Disclaimer text is present and unmodified.
  - Integration: `GET /organization/fcra-report/pdf` with no profile → 404.
  - Integration: `GET /organization/fcra-report/pdf` with profile, no audit → 200 PDF, all checks show `—`.
  - Integration: `GET /organization/fcra-report/pdf` with profile + completed audit → 200 PDF.
  - Integration: Free-plan org → 403 from `requireFeature("full_report")`.
  - Integration: Rate limit: 11th request within 1 hour → 429.

#### Guardrails for Slice 1

- Never state FCRA is "verified by SEctOr" unless `fcraConfirmedAt` is non-null.
- Do not store the generated PDF in the database — avoids PII at rest in a new column without a schema review.
- Do not render any finding checkId that the codebase does not define. Unmapped IDs are silently skipped.
- The Puppeteer launch must `--no-sandbox` only in a Docker/CI environment (read `PUPPETEER_NO_SANDBOX=true` env var). Never pass arbitrary launch flags from user input.

---

### Slice 2: Enable AI content generation

**What the user gets:** The Content tab produces real AI-drafted content instead
of "not switched on yet." All existing consent, placeholder, and approval gates
remain in place.

#### Steps (mostly ops, minimal code)

1. **Run the 30-case safety eval** defined in `feature-spec-starter-pilot-proof.md` Slice D before any key is set in production. Document pass/fail in `docs/plans/ai-safety-eval-results-{date}.md`. Do not proceed if fewer than 28/30 cases pass.

2. **Set production environment variables** (never commit to the repo):
   ```
   LLM_PROVIDER=anthropic
   ANTHROPIC_API_KEY=<real key from Anthropic console>
   LLM_MODEL=claude-3-5-sonnet-20241022
   ```

3. **Local `.env`:** Remove `LLM_PROVIDER` and `ANTHROPIC_API_KEY` from local `.env`
   so local dev stays mock. The AI package already falls back gracefully when the
   key is absent (returns the "not switched on" message). This is correct for local dev.

4. **Smoke test after deploy:**
   - Log in as a Starter-plan org.
   - Navigate to Content → New draft → provide beneficiary-safe facts.
   - Confirm the AI returns a draft (not the "not switched on" message).
   - Confirm the draft goes to "pending approval" — it does not auto-publish.
   - Confirm beneficiary names entered in the consent form are replaced with
     `[Beneficiary 1]` etc. in the sent prompt.

5. **No code change needed.** The route, the consent layer, the placeholder swap,
   and the allowance counter are all implemented. This is purely an ops key change
   guarded by the eval gate.

#### Guardrails for Slice 2

- Eval must pass before the production key is set. No exceptions.
- The key is never logged. `apps/api` already masks env vars in structured logs — verify this in the smoke test by checking log output for `ANTHROPIC_API_KEY`.
- Do not raise the Starter allowance from 15 until real per-token cost is known
  (see `feature-spec-starter-pilot-proof.md` Slice D5, margin floor 65%).

---

### Slice 3: Move Research Report to Starter plan

**What the user gets:** The Research tab is usable on Starter. Free-plan users see
a plan prompt instead of a broken tab that leads nowhere useful.

#### Code changes

**`packages/shared/src/plans.ts`**

```typescript
// Add to Feature union:
export type Feature = "full_report" | "wordpress_fix" | "content" | "ad_grants" | "research_report";

// Add to FEATURES map:
research_report: { label: "Website research report", minPlan: "starter" },
```

**`apps/api/src/routes/research-audit.ts`**

Replace any hardcoded plan check with:
```typescript
preHandler: [...authenticate, requireFeature("research_report")]
```

**`apps/web/src/app/research/page.tsx`** (or whichever file renders the Research page)

- Remove "coming soon for Starter" or "available on Growth" copy.
- Show the research UI for Starter+ orgs.
- Free-plan orgs see the standard `<PlanGate feature="research_report" />` locked state.

**`lib/api-spec/openapi.yaml`**

If the research route has a `x-plan-gate` extension field: update it to `starter`.
Then run `pnpm codegen` to regenerate `lib/api-client-react` and `lib/api-zod`.

#### Tests

- Existing research route tests: change expected plan from `growth` to `starter`.
- Add: Free-plan org calling the research route → 403.
- Add: Starter-plan org calling the research route → not 403.

#### Guardrails for Slice 3

- Do not remove the `requireFeature` gate entirely. Free stays locked.
- Do not add any new research capabilities in this slice — only move the gate.
- Run `pnpm typecheck` and `pnpm test` after the change. The `Feature` type change
  will cause a type error on any exhaustive switch statement — fix those before shipping.

---

### Slice 4: Team Invitations

**What the user gets:** The owner can invite one or two colleagues by email.
Invited members accept via a link and can log in with their own credentials.
This directly increases daily active usage and renewal likelihood.

#### Schema change — migration `0009_invitations.sql`

```sql
CREATE TABLE invitations (
  id            TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email         TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  token_hash    TEXT NOT NULL,
  expires_at    TIMESTAMPTZ NOT NULL,
  used_at       TIMESTAMPTZ,
  created_by    TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX invitations_org_email_active
  ON invitations (organization_id, email)
  WHERE used_at IS NULL;
```

Add Drizzle schema entry in `packages/db/src/schema.ts`.
Add query helpers in `packages/db/src/queries/invitations.ts`:
- `create(orgId, email, role, createdBy, tokenHash, expiresAt)`
- `findByTokenHash(hash)` — returns the invitation if not expired and not used.
- `markUsed(id)`
- `list(orgId)` — pending (not used, not expired) invitations.
- `revoke(id, orgId)` — delete if org matches (tenant-safe).

#### API routes — register in `apps/api/src/routes/invitations.ts`

```
POST   /invitations          owner only  — create invite, send email
GET    /invitations          member+     — list pending invites for org
DELETE /invitations/:id      owner only  — revoke an invite
POST   /invitations/accept   public      — accept an invite by token (no auth required)
```

**`POST /invitations`**

- Requires `owner` role.
- Body: `{ email: string, role: "member" | "owner" }`.
- Validate email format with Zod.
- Check pending invite for the same email does not exist (index enforces this — catch unique violation and return 409).
- Check membership: if the email is already a member, return 409 `{ error: "already_member" }`.
- Generate a 32-byte random token (`crypto.randomBytes(32).toString("hex")`).
- Hash with `bcryptjs` (cost 10): `bcrypt.hash(token, 10)`.
- Insert row with `expiresAt = now + 72 hours`.
- Send invite email via Resend (same transport as password reset) with:
  - Subject: `You've been invited to {OrgName} on SEctOr`
  - Body: link `https://app.sector.io/invitations/accept?token={rawToken}`
  - Invitation expires message.
- Return 201 `{ id, email, role, expiresAt }`.

**`GET /invitations`**

- Returns pending invitations (used for display in the Account page invite panel).
- Response: `[{ id, email, role, expiresAt }]` — never return the token hash.

**`DELETE /invitations/:id`**

- Owner only. Verifies the invitation belongs to the org via `revoke(id, orgId)`.
- Returns 204 on success, 404 if not found.

**`POST /invitations/accept?token={rawToken}`** (public route, no auth middleware)

- Read `token` from query string.
- Hash with bcrypt compare against all non-expired, non-used invitations
  (`findByTokenHash` does the compare with `bcrypt.compare`).
- If no match or expired: return 400 `{ error: "invalid_token" }`.
- If match: create a Clerk user with the invitation email (or link to existing),
  create a `memberships` row for the org with the specified role, mark invite used.
- Redirect to `https://app.sector.io/sign-in?notice=invited`.
- Rate limit: 5 per IP per hour.

**Clerk integration note:** Creating a user server-side requires the Clerk backend SDK
(`@clerk/backend`). If the email already has a Clerk account, skip creation and add
the membership directly. If not, create the account and trigger Clerk's email
verification flow.

#### Frontend — invite panel on `/account`

Add an "Invite team members" section to the Account page (below the statutory
compliance section):

- Visible to owners only (hide for `role === "member"`).
- Input: email address (`data-testid="invite-email-input"`).
- Role dropdown: Member / Owner (`data-testid="invite-role-select"`).
- Send Invite button (`data-testid="send-invite-btn"`).
- Pending invites list: shows email, role, expiry, Revoke button.
- Plan gate for Growth/Pro: Starter gets up to 3 invites. Show count `{used}/3` for Starter.

Add a new Starter feature `"team_invite"` with `minPlan: "starter"` and an invite
seat allowance constant:

```typescript
// packages/shared/src/plans.ts
export const INVITE_SEAT_LIMIT: Readonly<Record<Plan, number | null>> = {
  free: 0,
  starter: 3,
  growth: null,
  pro: null,
};
```

API enforces the seat limit: count active members + pending invites before creating.

#### Tests — `apps/api/test/invitations.test.ts`

- `POST /invitations`: owner creates invite → 201, email sent.
- `POST /invitations`: non-owner creates invite → 403.
- `POST /invitations`: duplicate email → 409.
- `POST /invitations`: Starter org at limit (3 members + pending) → 429.
- `GET /invitations`: returns pending, never the token hash.
- `DELETE /invitations/:id`: owner revokes → 204.
- `DELETE /invitations/:id`: wrong org → 404 (tenant safety check).
- `POST /invitations/accept`: valid token → membership created, invite marked used.
- `POST /invitations/accept`: expired token → 400.
- `POST /invitations/accept`: used token → 400.
- `POST /invitations/accept`: malformed token → 400.

#### Guardrails for Slice 4

- Never return the raw token or token hash in any API response.
- `findByTokenHash` must scope to `NOT expired AND NOT used`. Timing-safe compare via `bcrypt.compare`.
- Tenant isolation: `DELETE /invitations/:id` must verify `organizationId` matches — never delete by id alone.
- Schema migration `0009` requires explicit founder approval before deploy (CLAUDE.md §7).
- The accept endpoint is public (no auth) — rate limit it aggressively (5/hour/IP).
- Do not send the invite email if the DB insert fails. Use a try/finally: insert first, then email.

---

### Slice 5: Open Growth / Pro to founding members (ops-only, no code)

**What the user gets:** The first 2–3 paying customers who act before January 31
get Growth or Pro access at a discounted founding-member price, manually activated
by ops.

#### Ops runbook addition

Add to `docs/runbooks/go-live-checklist.md` under "Post-launch ops":

```
## Founding member activation

Prerequisite: payment confirmed by bank transfer or Razorpay dashboard.

1. Identify the orgId from the Clerk dashboard or the funnel report.
2. Run:
   pnpm --filter @sector/api exec ts-node src/scripts/set-plan.ts <orgId> growth
   # or: pro
3. Confirm in the app: log in as the org, navigate to Plan & Usage, verify the
   plan badge shows "Growth" (or "Pro").
4. Record the activation in the founding-members register (private Notion page,
   not committed to the repo):
   - Org name, orgId, plan, activation date, agreed price, next renewal date.
5. Set a calendar reminder 7 days before the first renewal date.

Founding member price lock: agreed price is honoured manually until the
self-serve billing system is live. No code change is needed for this.
```

**No schema change, no code change, no PR required for Slice 5.**
It is documented here so the founder has a clear ops procedure.

---

## Acceptance criteria

### Slice 1 (FCRA PDF)

- [ ] `GET /organization/fcra-report/pdf` returns a valid PDF (`Content-Type: application/pdf`).
- [ ] PDF contains the organization's name, PAN, 12A, 80G and FCRA values.
- [ ] `fcraConfirmedAt` is null → badge reads "Self-Declared". Is set → "Ops-Verified ✓".
- [ ] 7 checklist rows present. Rows with no audit data show `—` not a false tick.
- [ ] Disclaimer text is present verbatim.
- [ ] Free-plan org → 403.
- [ ] No profile → 404.
- [ ] "Download Eligibility PDF" button visible and functional for Starter+ on `/account`.
- [ ] Free-plan users see a locked state, not an error.
- [ ] All 7 test cases in `fcra-report.test.ts` pass.

### Slice 2 (AI content)

- [ ] Starter org creates a new content draft → receives AI-generated text (not "not switched on").
- [ ] Beneficiary names entered in the consent form appear as `[Beneficiary N]` in the sent prompt (verify via logging, not by inspecting Anthropic traffic).
- [ ] Draft status is `pending_approval` after generation, not `published`.
- [ ] No `ANTHROPIC_API_KEY` appears in structured log output.
- [ ] 30-case safety eval recorded as passing in `docs/plans/ai-safety-eval-results-{date}.md`.

### Slice 3 (Research → Starter)

- [ ] Starter org can load the Research page without a plan wall.
- [ ] Free-plan org hits the standard `<PlanGate>` locked state on the Research page.
- [ ] `pnpm typecheck` — 0 errors.
- [ ] `pnpm test` — no regression in research-related test suites.

### Slice 4 (Team invites)

- [ ] Owner can invite a new email → receives an email with an accept link.
- [ ] Accept link creates a membership and redirects to sign-in.
- [ ] Expired token (>72h) → 400.
- [ ] Starter org at 3 pending invites → 429 on the next invite attempt.
- [ ] Non-owner cannot POST `/invitations`.
- [ ] `DELETE /invitations/:id` from a different org → 404.
- [ ] All 10 test cases in `invitations.test.ts` pass.
- [ ] Migration `0009` applies cleanly to a fresh Postgres 16 instance and to an existing DB at migration `0008`.

### Slice 5 (Ops founding member)

- [ ] `docs/runbooks/go-live-checklist.md` contains the founding-member activation procedure.
- [ ] Ops can run `set-plan.ts` and the Plan & Usage page reflects the new plan.

---

## Guardrails (all slices)

- **Multi-tenant isolation:** Every DB query uses `scopedDb(organizationId)`. No cross-tenant data.
- **Policy engine:** The 6-gate safety policy is not touched. AI content goes through the existing consent and approval gates — do not add a bypass.
- **pnpm only.** The preinstall script rejects npm/yarn.
- **Codegen is one-way.** If the OpenAPI spec changes (Slice 3 route gate, Slice 4 new routes), run `pnpm codegen` and commit the generated output. Never hand-edit `lib/api-client-react` or `lib/api-zod`.
- **Zod 3 runtime.** Use Zod 3 helpers only in the codegen pipeline.
- **No fake data.** The FCRA PDF renders `—` or "Not provided" for missing fields. Never invent values.
- **Logging:** Use `req.log` (pino structured logger). No `console.log`.
- **Comments explain WHY.** The FCRA disclaimer text is a legal/trust reason, not a UI preference — comment it as such.
- **`data-testid` on all interactive elements** introduced in Slices 1 and 4.

---

## Relevant files

| File | Relevance |
|---|---|
| `packages/shared/src/plans.ts` | Feature union type, FEATURES map, new INVITE_SEAT_LIMIT (Slices 3, 4) |
| `packages/db/src/schema.ts` | Add `invitations` table (Slice 4) |
| `packages/db/src/queries/invitations.ts` | New query helpers (Slice 4) |
| `packages/db/drizzle/0009_invitations.sql` | Migration (Slice 4) |
| `apps/api/src/routes/fcra-report.ts` | New route (Slice 1) |
| `apps/api/src/routes/invitations.ts` | New route (Slice 4) |
| `apps/api/src/routes/research-audit.ts` | Move plan gate (Slice 3) |
| `apps/api/src/app.ts` | Register new routes (Slices 1, 4) |
| `apps/api/test/fcra-report.test.ts` | Tests (Slice 1) |
| `apps/api/test/invitations.test.ts` | Tests (Slice 4) |
| `apps/web/src/app/account/page.tsx` | Download button (Slice 1), Invite panel (Slice 4) |
| `apps/web/src/app/research/page.tsx` | Remove plan wall (Slice 3) |
| `lib/api-spec/openapi.yaml` | Add `/organization/fcra-report/pdf`, `/invitations` paths; update research gate |
| `docs/runbooks/go-live-checklist.md` | Founding-member ops procedure (Slice 5) |
| `docs/plans/ai-safety-eval-results-{date}.md` | Eval evidence before Slice 2 deploy |
| `docs/design/brief/02-pricing-and-plans.md` | Reference for pricing guardrail |

---

## Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| Puppeteer adds 300+ MB to the API container | Medium | Puppeteer is already a dependency of `apps/workers`. Move the FCRA PDF generation to the workers process instead if the API container size grows unacceptably. |
| Anthropic API key set without safety eval passing | High if skipped | Slice 2 is explicitly gated on a written eval record. The eval must exist as a committed file before the key is set in production. |
| `invitations/accept` endpoint abused for account enumeration | Medium | Returns the same 400 response for all invalid token states. Rate-limit aggressively. Do not leak whether the email exists. |
| Moving Research to Starter reduces Growth upgrade pressure | Low | Growth's primary upsell is Ad Grants + unlimited content, not Research. Research is a "try before you buy" feature, not a retention lever. |
| Founding-member price lock not tracked formally | Medium | Ops register in private Notion. Set calendar reminders. This is intentionally manual until billing is automated. |

---

## Ordering recommendation

| Week | Slice | Why |
|---|---|---|
| This week (days 1–2) | Slice 1 — FCRA PDF | Closes sales. Needed before the next buyer demo. |
| This week (days 2–3) | Slice 3 — Research → Starter | 2-hour change. Removes a visible gap. |
| This week (day 3) | Slice 2 — AI gen (after eval) | Eval is the gate. Run eval in parallel with Slice 1 build. |
| This week (day 3) | Slice 5 — Founding member runbook | No code. 30-minute addition to the checklist. |
| Next week | Slice 4 — Team invites | Schema change requires a migration. Ship after the first paid pilot. |

---

## Definition of done

The spec is complete when:

- Slices 1–3 and 5 are shipped and verified on production.
- The kill test is run: 5 real buyers shown the FCRA PDF, result recorded.
- Slice 4 is shipped before the second paid customer is activated (team usage
  becomes a retention signal for the renewal conversation).
- No P0 regressions: existing audit, report, content, and calendar flows work
  without change.
- `pnpm typecheck` and `pnpm test` (all packages) pass on the production build SHA.
