# Frontend spec: `apps/web`

Status: draft, 2026-12-11. Owner: the frontend workstream. Scope: `apps/web` only. The backend, database and tools workstreams own everything else.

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

One component, `Score` in `src/lib/ui.tsx`, renders every 0–100 score in the product. Today two scores exist:

- **Audit score** (`/audits`, overview, AuditForm, print summary): a 0–100 value from the seven weighted checks.
- **Research `overallScore`** (`/research`): a 0–100 value or `null`, derived from four pillars. It currently uses a separate `.research-overall-num` and the 40px `.score-num`.

Rules for the display, whatever the backend unifies:

1. **Ring**: a 148px SVG ring (128px on mobile) with a 9px stroke and round caps. In the centre is the number (44px, 700) and "out of 100" below it. `role="img"` with `aria-label="Score N out of 100"`.
2. **Tone**: `good` at 70 or more (brand), `fair` from 40 to 69 (amber), `low` below 40 (rust #c2571f). `GOOD_SCORE = 70` stays the single threshold constant. The ring is never red, because a low score is guidance, not an alarm.
3. **Arithmetic**: the score is never shown alone. Next to it sit "N checks passing · N failing · N points available" (or the pillar equivalents) and the render caveat (`RenderCaveat`).
4. **Animation**: count up from 0 only when a result is fresh (`animate`). History, overview and print show the final value instantly.
5. **Compact form**: in lists and history, the score appears as a `row-score` number (700, tabular) with a tone dot, not as a ring.
6. **Null or unavailable**: show "—" in the ring with "Not scored yet" in place of "out of 100", and never 0.

**Contract with the backend: HUMAN DECISION REQUIRED / UNKNOWN until the backend spec lands.** The frontend needs: `score: number | null` (0–100, an integer); `scoredAt` (ISO date); a breakdown list `{ id, label, weight, earned, passed }`; and an optional `previousScore` for the change line on the overview. Until then the frontend reads `audit.score` and `research.overallScore`, and the adapter lives in one place (`src/lib/api.ts`). Once the backend publishes the unified shape, replace the research page's own number with `<Score>`.

## 4. Pages

Status: ✓ = v2 applied, ◐ = inherits tokens but needs a layout pass, ○ = not started.

| Route | Primary action | Status | Notes |
|---|---|---|---|
| `/dashboard` (Overview) | Run new audit | ✓ | Four metric tiles (an ink score tile and three white tiles with SVG icons), the next-step card, the latest audit, score history and the organization card. The heading matches the nav ("Overview"). |
| `/audits` | Run audit | ✓ | Score ring summary, weighted strip, check register and finding sheet. Print/PDF stays secondary. |
| `/` (free audit), `/login`, `/signup`, `/forgot-password`, `/reset-password` | Run audit / Log in | ◐ | Narrow 560px column. These need the brand mark, card framing and v2 inputs. |
| `/research` | Start scan | ◐ | Swap in the unified `Score`; pillar tabs become a segmented control. |
| `/content` (Content Studio), `/campaigns`, `/calendar` | Create draft / Add item | ◐ | Remove the serif headings from UI chrome, and audit the empty states. |
| `/competitors` (Brand & Peers) | Compare | ◐ | |
| `/ad-grants` | Check eligibility | ◐ | |
| `/account`, `/plan`, `/pricing` | Save / Upgrade | ◐ | Pricing cards follow the v2 card rules, and the meter uses brand or amber. |
| `/privacy`, `/terms`, `/invitations/accept` | – | ◐ | Prose at a 72ch measure. |

Every page must have a designed loading state (skeletons, not a "Loading…" line, where the layout is known), an empty state with one action, and an error state using `Message`.

## 5. Out of scope

API, database, worker and tooling changes, which belong to the other workstreams. New features, copy rewrites beyond labels, and a full dark theme for the content area (the sidebar is always dark; the content follows `prefers-color-scheme` through the tokens).

## 6. Done when

- Every route in §4 is ✓, checked with screenshots at 1440px and 375px.
- `tsc --noEmit`, `eslint src` and `npm test` pass.
- An Impeccable audit shows no open P0 or P1 issues (once the skill is installed).
- The Docker `web` image is rebuilt so `localhost:3000` serves the new design.
