# Build plan: branded report, impact and donor add-ons, Pro design and video step

Date: 2026-12-19. Status: PROPOSED, built on branch `feature/report-branding-impact-media` for review.
Requested by the founder on 19 December 2026: three additions, aligned with the existing MVP, on a branch.

Base: this branch starts from `fix/audit-high-findings` (the four high audit fixes in
`sector-audit-fixes.patch`), which itself starts from `fix/free-starter-ready` at e3ffdf3. Reason: the
audit fixes change the same files (`routes/reports.ts`, `plans.ts`, `tenant-scope.ts`) and own migration
0013, so building on them avoids a second round of conflicts. Merge the audit branch first.

Nothing here changes current prices. Every new price is a `null` placeholder marked `TODO(founder)`.

## 1. Branded paid report with fix steps for every platform

The paid full report (Starter and up) already exists and works for any verified site (WordPress
plugin, homepage meta tag or DNS). This slice extends that report; it does not add a second report.

What changes:

1. **Branding.** `services/workers/src/report/brand.ts` reads `REPORT_BRAND_NAME`,
   `REPORT_BRAND_LOGO` (path to an SVG, PNG or JPEG, at most 200 KB) and `REPORT_BRAND_CONTACT`
   (one line, e.g. a website and email) from the worker environment. Default: SEctOr name, no logo
   (the current green dot), no contact line. The logo goes in as a `data:` image, which the
   report's CSP already allows; no remote fetch.
2. **Platform detection.** The crawler now records `platformSignals` per page (the generator meta
   tag and the hosts of scripts, stylesheets and images). `platform.ts` turns the homepage's signals
   into one of WordPress, Wix, Squarespace, Shopify, Webflow, Blogger, Google Sites, or "custom".
   Detection is deterministic and only says "probably", because a theme can hide its platform.
3. **Fix steps.** Every action now has a stable `id`. `fix-steps.ts` gives copy-paste steps for each
   action on each platform (where to click on Wix, Squarespace and the rest; the exact HTML for a
   custom site). For a custom site, SEctOr writes the code: an `Organization` JSON-LD block filled
   with the NGO's name, website and social links, the viewport and share-preview tags, and so on.
   Values are escaped for the context they are pasted into.
4. **Owner.** "SEctOr can do this on WordPress" is shown only on WordPress sites. On other platforms
   the same action says "Your web person" (or "You" on site builders) and points to its steps.
5. **Layout.** A new "How to make each fix on <platform>" section sits between the action plan and
   the scope note. Each fix card links to its steps. The summary stores the detected platform.
6. **Done-for-you.** If `REPORT_DONE_FOR_YOU` is set (a contact line), the report ends with an offer
   to make the fixes for the NGO. The price and scope are HUMAN DECISION REQUIRED; off by default.

Tests: platform detection per platform and the "custom" fallback; every action id has steps for
every platform; custom snippets escape hostile names; owners on WordPress vs Wix; brand logo
validation (type, size, missing file) and rendering; existing analysis tests still describe the
same actions.

## 2. Impact and donor (CSR) reporting add-ons

Two add-ons that any paid plan can buy, sold separately from the plan:

| Add-on               | Unlocks                                                                                 |
| -------------------- | --------------------------------------------------------------------------------------- |
| `impact_reporting`   | Programmes, indicators and monthly results; the impact dashboard data; impact PDF       |
| `donor_reporting`    | Funder reports from the same data: a general donor template and an Indian CSR template |

Alignment with `feature-spec-fundraising-and-donor-reporting.md` (R2). This slice keeps that spec's
truthfulness contract: aggregate figures only, no beneficiary names or photos, months in
Asia/Kolkata, activity / output / outcome kinds, outcomes need a measurement method, "Not recorded"
is never shown as zero, every figure is "organisation-reported" with its source label, and only
reviewed results reach a report. It is deliberately smaller than R2: no approval workflow, no
ContentAsset or content allowance, no idempotency receipts, no campaign results. Those stay R2 work.
The one real difference is entitlement: R2 proposed Growth+ content access, while the founder now
wants paid add-ons on any paid plan (D02 below).

Data (migration `0015_impact_addons.sql`; numbered 0015 because the admin-panel branch uses 0014, all tables carry `organization_id` and go through
`scopedDb`):

- `organization_addons` (org, addon, active_from, expires_at nullable, note). Set by ops only, like
  plans: `pnpm --filter @sector/api set-addon <orgId> <addon> [--until YYYY-MM-DD] | --remove | --list`.
- `impact_programs` (name, description, CSR Schedule VII area nullable, archived_at).
- `impact_indicators` (program, name, kind activity|output|outcome, unit count|inr|percent, target
  nullable, measurement method nullable, archived_at). Outcome indicators need a method.
- `impact_results` (indicator, month as the first day of the month, value numeric(16,2), source label,
  note, reviewed_by/at, entered_by). One row per indicator and month; editing a value clears review.
- `impact_reports` (kind impact|donor, template general|csr, period, params jsonb, frozen data
  snapshot jsonb, status, html, pdf). Kept apart from `reports`, as R2 says.
- `organization_profiles.csr1_registration_no` (the MCA CSR-1 number NGOs need to receive CSR funds).

API (`apps/api/src/routes/impact.ts`): `GET /addons`; programmes, indicators and monthly results
(owner/staff write, viewers read); `POST /impact/results/:id/review`; `GET /impact/summary?from&to`
(totals per indicator, monthly series for charts, and a plain-language story built from the numbers
by a fixed template, no AI); `POST /impact/reports` and `GET /impact/reports[/:id[/pdf|/html]]`.
Impact data and impact reports need `impact_reporting`; donor and CSR reports need
`donor_reporting` and `impact_reporting` data. Every id in a path or body is checked against the
caller's organisation (cross-tenant ids return 404).

PDFs go through the existing BullMQ `report` queue and worker, as job name `impact-report`, rendered
by Chromium like the website report, with the same brand. Charts are inline SVG (no scripts). The
API freezes the data snapshot when the report is requested, so a later edit cannot change a report
already asked for.

The CSR template maps each programme to its Schedule VII area, shows the NGO's CSR-1 number, the
funder name, amount sanctioned and amount used in the period (entered with the request), and the
programme results. It says plainly that the company files its own CSR report with the MCA and that
SEctOr does not certify anything. The Schedule VII labels must be checked against the current
schedule on mca.gov.in before the first sale (HUMAN DECISION REQUIRED, D07).

Tests: shared rules (add-on access, value validation per unit, month parsing, story wording with
missing data, summaries); API happy path, failure path, viewer refusal, no add-on refusal, lapsed
add-on refusal and cross-tenant 404s; renderer escaping and "Not recorded".

## 3. Pro: design and video production step

Goal: SEctOr writes the post or script; a Figma template turns it into on-brand images; FFmpeg turns
clips, captions and music into a short video. Feature flag `design_video`, minimum plan Pro.

Honest constraint: Figma's REST API cannot edit a file's text. It can export a frame as SVG with
layer names kept as ids. So the design step is: export each template frame once as SVG through the
connector (`packages/connectors/src/figma`), then fill named layers locally (`#headline`, `#body`,
`#cta`, `#logo`) and rasterise with the Chromium the worker already has. Text that is longer than a
slot allows is refused, not silently overflowed. Editing inside Figma itself would need a Figma
plugin, which is out of scope.

The video step builds FFmpeg arguments in code (`services/workers/src/media/ffmpeg.ts`) and runs FFmpeg
without a shell, with `-protocol_whitelist file,pipe` so it can never fetch a URL, inside a per-job
temp folder, with a timeout. Captions come from the script as an SRT file
(`captions.ts`). Output: H.264/AAC MP4, 1080x1920 for reels or 1080x1080 square.

Built in this branch: the connector (token header, timeouts, no live calls in tests), SVG template
filling, caption timing, FFmpeg argument builder and runner, the `design_video` flag, and FFmpeg in the
worker image. Not built yet, and why:

- Routes and a `media_jobs` table: where finished videos live is undecided (D08). Bytea is fine for
  PDFs and PNGs but not for videos.
- Clips that show beneficiaries need a `ConsentRecord` check before use (CLAUDE.md section 5). The job
  route must take consent record ids per clip; designed with the route.
- Blender or motion rendering needs a GPU host and a separate queue: later.
- Figma access: each NGO's own Figma token or one SEctOr team account with shared templates (D09).

## 4. Order of work and what was verified

1. Plan (this file). 2. Branded report and fix steps. 3. Impact and donor add-ons. 4. Pro library layer.

Verification on this branch is recorded in `README-features.md` beside the bundle. The project's
packages were not installed, so the vitest suites, typecheck and lint have not run. Pure modules were
run with Node's own test runner through a small local stand-in for vitest.

## 5. Decisions for the founder

| ID  | Decision                                                                                         |
| --- | ------------------------------------------------------------------------------------------------ |
| D01 | Logo file and contact line for the report (`REPORT_BRAND_LOGO`, `REPORT_BRAND_CONTACT`)           |
| D02 | Add-ons on any paid plan, Starter included? Placeholder: yes, any plan except Free                |
| D03 | Add-on prices and billing cycle (`ADDON_PRICES`, all `null` now)                                  |
| D04 | Does donor reporting require the impact add-on, or include it? Placeholder: requires it           |
| D05 | Done-for-you fixes: price, scope and who does them                                                |
| D06 | Retention for impact data and reports (same open item as R2's D03)                                |
| D07 | Check the Schedule VII labels against the current schedule before the first CSR report is sold    |
| D08 | Where finished videos are stored (an India-hosted bucket or a local volume with a size cap)       |
| D09 | Figma model: each NGO's own token, or SEctOr's team account and shared templates                  |
