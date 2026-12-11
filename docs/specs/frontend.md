# Frontend spec: `apps/web`

Status: draft, 2026-12-11 (score section updated for backend PR #33). Owner: the frontend workstream. Scope: `apps/web` only. The backend, database and tools workstreams own everything else.

## 1. Goal

Make SEctOr feel like a simple, premium enterprise product (CRED is the product owner's reference) without changing what any screen does. The brief is the owner's builder playbook, chapter 2:

- Each screen has one primary action, and the data is the hero.
- "As little design as possible": remove before adding.
- Every state is designed: empty, loading, error, success and reduced motion.
- A non-technical NGO staff member should understand any screen in 5 seconds.

## 2. Design system (v2, "calm premium")

Source of truth: `apps/web/src/app/theme.css`, loaded after `globals.css` in `layout.tsx`. `apps/web/DESIGN.md` § "Design system v2" summarises it.

| Area | Rule |
|---|---|
| Colour | One brand green `--brand` (#0b6b48, 6.6:1 on white) for primary actions, links, "passed" and focus. `--amber` (#9a5c0a, 5.4:1) means "needs attention". Red (`--status-error`) is only for destructive or error states. Ink neutrals carry everything else. No gradients, no glows. |
| Shell | A deep ink sidebar (`--side-*` tokens, 248px) with sentence-case group labels and 1.6px line icons. The active item is a white-on-ink pill with a 3px `--brand-bright` edge. The topbar is translucent with a blurred background, 60px tall. Below 880px the sidebar becomes a focus-trapped drawer. |
| Type | Public Sans only, weights 400 to 700, with tabular numbers. Headline 30/1.15 at -0.028em. Large numbers at 700 and -0.03em. Newsreader stays only for long-form content previews. Sentence case everywhere, and no all-caps labels. |
| Space | The 4/8/12/16/24/32/48/64 scale. Content max-width 1180px, padding 36/40px (20/16px on mobile). |
| Cards | White, 16px radius, 1px hairline, `--shadow-card`. Interactive cards lift 2px with `--shadow-hover`. One card per decision, never a card inside a card. |
| Controls | Buttons and inputs: 10px radius, 40 to 42px tall (a 34px `.btn-sm` for the topbar). Primary is a brand fill, quiet is a white hairline, link is text only. Focus is a 2px brand outline; inputs get a 4px brand ring. |
| Icons | Inline SVGs on a 24px grid, round caps, 1.6 to 1.8px stroke. No emoji or glyph icons (⚡ ⓘ ✓ ↗). Pass/fail always pairs a drawn mark with a word. |
| Motion | One curve, `--ease-out` cubic-bezier(.22,1,.36,1), and three durations: 140ms (press, hover), 220ms (disclosure, lift) and 420ms (entrance). Page content rises 8px with a 40 to 50ms stagger, and the score ring fills over 900ms. Nothing loops. `prefers-reduced-motion` turns everything off, and the content reads the same without it. |
| Accessibility | WCAG 2.2 AA: text contrast of 4.5:1 or more, including the sidebar's muted labels. Keyboard paths through the shell, drawer and audit register (a roving tablist). A skip link. Status is never shown by colour alone. |

Pending input from the owner: the logo (the `BrandMark` in `src/lib/ui.tsx` is a placeholder), whether to change the brand colour, and whether to switch to Inter or Geist. The design skills the owner asked for (frontend-design, Impeccable, Taste Skill, UI/UX Pro Max) are waiting on install approval. Once installed, run Impeccable's `audit` and `polish` against this spec.

## 3. Unified score display

One component, `Score` in `src/lib/ui.tsx`, renders the one headline score everywhere. Decided 2026-12-11 by the founder (backend PR sri24117/Sector-prod#33, `docs/specs/backend.md` B4): **the headline is the visibility score**. It is made of the 7 weighted checks (schema 20, robots/AI 15, llms.txt 5, headings 15, FAQ 20, front-loaded stat 15, freshness 10), computed by `packages/shared/src/visibility-score.ts`. The free audit and the full report now return the same number for the same homepage.

**API contract (from #33):**

| Source | Fields the frontend reads |
|---|---|
| `POST /audit` (free audit, `/audits`) | `score` (0–100), `scoreModel` (e.g. `"visibility-2026-12.1"`), `checks[]` |
| Full report `summary` | `scoreModel`, `overall` (visibility score or `null`), `checks` (the same 7 ids), `health` (Lighthouse mean, shown as **website health**), `areas`, `coverage`, `pages`, `actions`, `topActions` |
| Research `overallScore` | Unchanged for now (0–100 or `null`, four pillars). It renders through the same `<Score>`, but it is a different measure, so it keeps its own label. |

Older reports keep their stored `scoreModel` (`"2026-10.1"` is the Lighthouse mean) and are not recalculated. When `scoreModel` does not start with `visibility-`, label the number "Website health (older report)", not the visibility score.

**Display rules:**

1. **Ring**: a 148px SVG ring (128px on mobile) with a 9px stroke and round caps. In the centre is the number (44px, 700) and "out of 100". The label above is "Visibility score". `role="img"` with `aria-label="Visibility score N out of 100"`.
2. **Tone**: `good` at 70 or more (brand), `fair` from 40 to 69 (amber), `low` below 40 (rust #c2571f). `GOOD_SCORE = 70` stays the single threshold constant. The ring is never red.
3. **Arithmetic**: the score is never shown alone. Next to it sits "N of 7 checks passing · N points available", and a weighted strip shows each check's weight. The check ids and weights come from the response, not hard-coded copies.
4. **Website health**: `summary.health` appears as a secondary metric under the ring (a plain number with a "Website health" label and a short line on what it measures, such as speed and accessibility from Lighthouse). It is never a second ring, and never added to the headline. When it is `null` (no speed test), show "Speed test didn't run" and keep the visibility score.
5. **Null**: when `summary.overall === null`, show "—" in the ring and "Not scored yet" with the reason ("We couldn't run the 7 checks on your homepage"), and never 0. This replaces the current `FullReport.tsx` notice that keys "no overall score" off a missing speed test.
6. **Animation**: count up from 0 only on a fresh result (`animate`). History, overview and print show the final value instantly.
7. **Compact form**: in lists and history, the score is a `row-score` number (700, tabular) with a tone dot.

**Frontend work this creates:** update `FullReport.tsx` (headline from `overall`, health as secondary, the null notice); add the "Visibility score" label to `AuditSummary`; pass `scoreModel` through `src/lib/api.ts` types. This lands after #33 merges.

## 4. Pages

Status: ✓ = v2 applied, ◐ = inherits tokens but needs a layout pass, ○ = not started.

| Route | Primary action | Status | Notes |
|---|---|---|---|
| `/dashboard` (Overview) | Run new audit | ✓ | Four metric tiles (an ink score tile and three white tiles with SVG icons), the next-step card, the latest audit, score history and the organization card. The heading matches the nav ("Overview"). |
| `/audits` | Run audit | ✓ | Score ring summary, weighted strip, check register and finding sheet. Print/PDF stays secondary. |
| `/` (free audit), `/login`, `/signup`, `/forgot-password`, `/reset-password` | Run audit / Log in | ✓ | Narrow 560px column. These need the brand mark, card framing and v2 inputs. **New (#33):** signup handles `409 signup_unavailable` with a neutral message that doesn't say whether the email exists, such as "We couldn't create an account with these details. If you already have one, log in or reset your password.", with links to both. |
| `/research` | Start scan | ✓ | Swap in the unified `Score`; pillar tabs become a segmented control. |
| `/content` (Content Studio), `/campaigns`, `/calendar` | Create draft / Add item | ✓ | Remove the serif headings from UI chrome, and audit the empty states. **New (#33):** a "Waiting for review" queue in Content Studio (`GET /content/review-queue`). Each draft shows an "AI draft" chip when `aiGenerated`, and an amber consent notice listing `missingConsentFor` ("No consent recorded for: …"). Approve stays possible, but the approve response's `missingConsentFor` is shown again as a warning, because design, export and publishing still enforce consent. |
| `/competitors` (Brand & Peers) | Compare | ◐ | |
| `/ad-grants` | Check eligibility | ◐ | |
| `/account`, `/plan`, `/pricing` | Save / Upgrade | ✓ | Pricing cards follow the v2 card rules, and the meter uses brand or amber. **New (#33):** a "Sessions and devices" card on `/account` (`GET /auth/sessions`, `DELETE /auth/sessions/:id`, `POST /auth/sessions/revoke-others`): one row per device with its last-active time, "This device" marked, and a quiet "Sign out" per row plus one "Sign out other devices" action. Revoking asks for confirmation first. |
| `/privacy`, `/terms`, `/invitations/accept` | – | ◐ | Prose at a 72ch measure. |

Every page must have a designed loading state (skeletons, not a "Loading…" line, where the layout is known), an empty state with one action, and an error state using `Message`.

## 5. Out of scope

API, database, worker and tooling changes, which belong to the other workstreams. New features, copy rewrites beyond labels, and a full dark theme for the content area (the sidebar is always dark; the content follows `prefers-color-scheme` through the tokens).

## 6. Done when

- Every route in §4 is ✓, checked with screenshots at 1440px and 375px.
- `tsc --noEmit`, `eslint src` and `npm test` pass.
- An Impeccable audit shows no open P0 or P1 issues (once the skill is installed).
- The Docker `web` image is rebuilt so `localhost:3000` serves the new design.
