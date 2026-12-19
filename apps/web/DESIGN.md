---
name: SEctOr
description: A calm, plain-spoken working tool for NGO staff who are not technical. Pine sidebar, bright workspace, one action at a time.
colors:
  brand: "#0b6b48"
  brand-strong: "#075236"
  brand-soft: "#e9f4ef"
  side-bg: "#0f3326"
  side-raised: "#164233"
  side-ink: "#f2f8f4"
  paper: "#f5f6f4"
  surface: "#ffffff"
  ink: "#0e1411"
  ink-secondary: "#47524c"
  ink-muted: "#66706a"
  line: "#e6e9e5"
  amber: "#9a5c0a"
  amber-soft: "#fbf2e2"
  brand-dark: "#4cc994"
  paper-dark: "#0f1412"
  surface-dark: "#161d19"
  ink-dark: "#eef2ef"
  side-bg-dark: "#0b241b"
typography:
  headline:
    fontFamily: "Public Sans, system-ui, sans-serif"
    fontSize: "28px"
    fontWeight: 700
    letterSpacing: "-0.028em"
  title:
    fontFamily: "Public Sans, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 600
  body:
    fontFamily: "Public Sans, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.55
  small:
    fontFamily: "Public Sans, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
  report-display:
    fontFamily: "Newsreader, Georgia, serif"
    fontWeight: 500
rounded:
  sm: "8px"
  md: "10px"
  card: "16px"
  pill: "9999px"
spacing:
  s-1: "4px"
  s-2: "8px"
  s-3: "12px"
  s-4: "16px"
  s-5: "24px"
  s-6: "32px"
  s-7: "48px"
  s-8: "64px"
components:
  button-primary:
    backgroundColor: "{colors.brand}"
    textColor: "#ffffff"
    rounded: "{rounded.md}"
    padding: "8px 16px"
    height: "40px"
  button-quiet:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
    height: "40px"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.card}"
    padding: "24px"
  sidebar:
    backgroundColor: "{colors.side-bg}"
    textColor: "{colors.side-ink}"
---

# Design System: SEctOr

Rewritten 2026-12-19 to describe the app as it actually ships. Earlier versions (the
"paper and ink" system of October, then v2 "Calm premium" of 11 December) are in git history.
Where code and this file disagree, fix one of them; do not leave both.

## Who it is for

The reader is the one generalist communications person at an Indian NGO: not technical, often
on a phone, often at the end of a long day. Every screen is judged by one question: **could
that person understand what this says and what to do next, without help?**

## Principles

1. **One next step per screen.** Each page leads with the single most useful action, as one
   primary button. Everything else is quieter or one click away.
2. **Plain words.** Say what happened and what to do, in everyday language. No jargon
   ("schema", "conform", "tier", "DPDP-gated") in the interface; put technical detail in a
   smaller line for the web person.
3. **Show only what the plan includes.** Navigation and Overview hide tools the organization's
   plan does not include and offer one "More with Growth" entry instead of a row of locked
   pages. The server enforces plans regardless; hiding is for clarity, not security.
4. **Breathing space.** Generous spacing, one idea per card, short lines. If a screen feels
   busy, remove something before adding styling.
5. **Guidance, not alarm.** Something to fix is amber with the words "needs attention" or
   "to fix", never red. Red (`--status-error`) is only for real failures and destructive
   confirmations.
6. **Never imply more than is true.** Unavailable or unbuilt features say so plainly.

## Colour

- **Pine sidebar** (`--side-bg` #0f3326, raised #164233): the darkest shade of the brand green.
  It replaced the near-black sidebar on 2026-12-19. Sidebar text measures 12.8:1, muted text
  7.3:1, faint text 5.6:1.
- **Brand green** (`--brand` #0b6b48, 6.6:1 on white): primary buttons, links, focus ring, the
  "passed" tick, the selected tab. One accent only.
- **Amber** (`--amber` #9a5c0a, 5.4:1 on white): "needs attention" and the cross mark.
- **Workspace**: `--paper` canvas with white `--surface` cards and `--line` hairlines.
- **Featured card** on Overview uses the sidebar pine so the two read as one family.
- Dark mode follows `prefers-color-scheme` with the `-dark` values above.

Pass and fail are never colour alone: always a drawn mark (tick or cross SVG) plus a word.
Text glyphs (✓ ✗) are not used anywhere, including the PDF report.

## Type

Public Sans for the whole app, 400 to 700. Numbers are tabular. Newsreader is used only in the
full report (headings and the score) and long-form content previews, where a document feel
helps. Sentence case everywhere; no all-caps labels and no small "eyebrow" labels above headings.

## Layout and components

- **Shell**: pine sidebar (Platform group, Organization group, user card) and a solid topbar
  with breadcrumb, "New audit" (goes to `/audits#run`, never the public homepage) and the plan
  chip. Below 880px the sidebar becomes a slide-in menu.
- **Cards**: white, 16px radius, 1px hairline, a two-step soft shadow that deepens on hover for
  cards that are themselves links. Never a card inside a card.
- **Buttons**: 40px tall (44px on touch), 10px radius. Primary is brand green; quiet is white
  with a hairline. Labels say exactly what happens ("Check my website again", "Request
  Starter · ₹1,999 + GST once").
- **Metric cards** on Overview: as many as the plan has meaningful numbers for (two on Free and
  Starter), via `metrics-grid-2/3/4`.
- **Content calendar**: a month grid beside a day sheet styled as a leaf from a tear-off calendar
  (pine, one large date). Saved posts are solid; suggestions are dashed, as if pencilled in. The
  sheet opens on the next thing to do, and planning, editing and removing happen in it. On phones
  the grid shows marks only and a list below gives the words.
- **Score**: a ring that fills with a count-up; brand at 70+, amber below.
- **Focus**: a visible brand-coloured ring on every interactive element.

## The full report (PDF and in-app)

Rendered by `services/workers/src/report/render.ts`, a self-contained document on white pages:
first page with the score, one plain sentence about it, how it is calculated, the three fixes to
start with and a four-part summary; one section per area with "What to fix" cards (priority,
time, who, where), "What is already working" and the details; a printable to-do list; what the
report covers; a page-by-page table for the web person last. The public sample PDF is generated
from the same code by `services/workers/scripts/sample-report.ts`.

## Motion

One curve (`--ease-out`), three durations (140, 220, 420ms). The score count-up is the one
authored moment. Everything is disabled under `prefers-reduced-motion`.

## Accessibility floor

WCAG AA contrast, visible keyboard focus, usable at 360px wide, targets at least 44px on touch,
nothing smaller than 12px, and status never conveyed by colour alone.

## Where the code lives, and known debt

Tokens and current component rules are in `src/app/theme.css`, loaded after `src/app/globals.css`.
`globals.css` still carries the October base system, and `theme.css` overrides much of it. That
layering is why some older pages look slightly different from newer ones. The next design
clean-up should fold the surviving rules of `globals.css` into one file page by page, checking
each page visually, rather than in one large rewrite. Unused rules were removed on 2026-12-19.
