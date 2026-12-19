# Platform admin panel: NGO ranking for the CSR shortlist

Status: DRAFT on branch `feat/platform-admin-ngo-ranking`. Requested by the owner on 19 Dec 2026.
Needs owner review before merge (CLAUDE.md §7: this adds an auth grant and a cross-organization read path).

## Why

SEctOr can see which NGOs are getting better online. The owner wants to recommend the
best-performing NGOs to CSR teams and charge the CSR side a fee for matchmaking and due
diligence (not a commission on grants). That needs one operator view across all organizations.

## What it is

- `GET /admin/ngos`: every NGO, foundation and social enterprise (CSR companies left out, unset
  types left in), ranked. Each row: overall score, per-signal scores, latest website score and
  change, posts per month and change, impact months reported, what data is missing.
  `?includeThin=false` gives the shortlist view; `?limit=` caps rows (1-500).
- `GET /admin/ngos/:id`: one NGO's ranking breakdown, website score history (12 months), posts
  per month, monthly impact (when it exists), latest full reports and research audits (metadata
  and scores only).
- Web: `/admin/ngos` and `/admin/ngos/[id]`. Not in the navigation.

## Signals (what exists today)

| Signal | Source | Notes |
| --- | --- | --- |
| Website score | `audits.score` over the window; latest audit outside it as level only | Same score the NGO sees on its dashboard. Research-audit scores are shown on the detail page but not mixed in, because they use a different method. |
| Posting | `calendar_items` whose content asset is `exported`, by calendar day | A proxy: SEctOr does not record actual publishing yet. Zero posts lowers the score but does not count as data. |
| Impact | Nothing yet | The impact tables are on another branch. `platformAdmin.impactMonths` in `packages/db/src/platform-admin.ts` is the one place to wire them. Until then the ranking re-weights over website and posting and the API says `impactAvailable: false`. |

## Ranking (apps/api/src/lib/ngo-ranking.ts)

Pure function, tested without a database. Per signal: `level` (where the NGO is now) and
`trend` (change over the window, 0.5 = flat), blended 40/60 so improving NGOs rise. Signals are
weighted 40% website, 35% impact, 25% posting; missing signals are dropped and the rest
re-weighted. Impact compares reporting consistency and relative growth only, never raw numbers,
because units differ between NGOs. NGOs backed by fewer than two real signals are flagged
"too little data" and ranked after the rest.

HUMAN DECISION REQUIRED: every number in `DEFAULT_RANKING_CONFIG` is a starting default, not a
researched value. The API returns the config with each ranking.

## Access and tenant isolation

- New table `platform_admins` (migration `0015_platform_admins`). Platform admin is a separate
  grant, not a membership role, so it never changes what a user sees in their own organization.
- Granted only by `pnpm --filter @sector/api platform-admin -- --grant <email> --by "<name>"`.
  No route can grant it.
- `requirePlatformAdmin` runs after `authenticate` on every admin route. Non-admins get 404 (the
  surface is not advertised). Every allowed and denied request is written to
  `security_event_log` (`platform_admin_access` / `platform_admin_denied`, with the NGO opened).
- Cross-organization reads live only in `packages/db/src/platform-admin.ts`: read-only,
  aggregates and scores only, no emails, content bodies, consent, donor or beneficiary data, and
  no report html/pdf. Org-facing routes never import it.

## Out of scope (not built)

Editing NGOs from the panel, CSR-facing views or exports, sending anything to CSR teams,
weights editable from the UI, social-platform analytics as a posting source.
