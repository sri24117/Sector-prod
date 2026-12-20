# SEctOr

NGO digital-growth and intelligence platform. For-profit, NGO/social-enterprise
clients, India-first go-to-market.

**Start here:** [`PROJECT.md`](./PROJECT.md) is the master handoff document —
what this is, why it's structured this way, what's real vs. scaffolding, and
what the dev team should build first. Read it before touching code.

**Engineering rules Claude (or any AI coding agent) must follow in this repo:**
[`CLAUDE.md`](./CLAUDE.md).

## Quick start (local dev)

```bash
cp .env.example .env        # fill in DATABASE_URL, POSTGRES_PASSWORD, CREDENTIAL_ENCRYPTION_KEY
pnpm install
docker compose up -d postgres redis
pnpm db:migrate
pnpm dev                    # runs api + web + worker in parallel via Turborepo
```

The api, worker and db scripts load the root `.env` themselves; values already set in
the shell take precedence. The web app needs nothing from it for local dev
(`NEXT_PUBLIC_API_URL` defaults to `http://localhost:4000`).

See docs/runbooks/pilot-onboarding.md for env vars and pilot setup. Postgres and Redis are expected to be running (see `docker-compose.yml`, or
run them locally). The full stack, including the reverse proxy, runs via:

```bash
docker compose up -d --build
```

## Test every plan locally

With PostgreSQL, Redis and migrations ready, run `pnpm demo`. It prepares five
fictional accounts without deleting existing drafts, then starts the API, web and
worker. If `pnpm dev` is already running, use `pnpm demo:seed` instead. Open
**http://localhost:3000/demo** and choose a plan. Always use `localhost` for both
the web app and API so browser cookies and the allowed origin match.

| Plan | Email | What to try |
|---|---|---|
| Free | `free@demo.sector.local` | Open audit history and manual fixes; verify paid tools stay locked. |
| Starter | `starter@demo.sector.local` | Inspect the full-report and WordPress setup; content, calendar and email campaigns stay locked. ₹1,499 a month. |
| Growth | `growth@demo.sector.local` | Save a factual draft, approve, download and plan it in the calendar; draft an email campaign. 15 posts and 2 email campaigns a month. The sample missing-consent story must not export. |
| Pro | `pro@demo.sector.local` | Repeat Growth; compare your score with a peer NGO and open the quarterly visibility report. 40 posts and 6 email campaigns a month. |

All four use password `demo-password-2026`. These are separate organizations using
normal authentication, roles and tenant enforcement. **Try another plan** returns
to the chooser; saved work remains in its own workspace. The chooser is unavailable
in production, and seeding refuses production. The original `demo@sector.local`
account is untouched. Seeding requires an explicit loopback `DATABASE_URL` that
matches the active database pool; remote destinations and PostgreSQL host
overrides are refused. If a demo identity collides with an existing non-demo user
or an organization was renamed/reassigned, the seed refuses rather than adopting it.
The normal login limit also applies to demos: ten attempts per ten minutes from
one client address. A refused or stalled login shows a retryable error near its card.

Plan & Usage shows **ready**, **configured**, **needs setup**, **coming soon** and
**not included** separately. A configured key does not prove a successful provider
call. Plans and limits follow the pricing handoff of 20 Dec 2026 (docs/product/product.md
"Pricing and plans"); the live values sit in the `plan_configs` table. Posts and email
campaigns have separate monthly limits that reset on the billing date; editing and repeat
downloads do not use another draft.

WordPress needs an authorized site, Companion plugin and credential-encryption
key; full reports require website ownership and a running report worker. AI needs
the existing configured provider. Email invitations/reset delivery need Resend and
a sender. Approved email campaigns go to the NGO's own Mailchimp or Brevo account as
**unsent drafts**, with consent and duplicate checks; SEctOr never sends email. New
four-pillar research processing and automatic social publishing remain unavailable. The demo does not fabricate these integrations.

Run `pnpm test`, `pnpm typecheck`, `pnpm lint` and `pnpm build` for repository
checks. Tests use their dedicated package databases; never point them at a
production database. Browser evidence and the latest implementation report record
which real workflows were exercised, independently of mocked provider tests.

Monthly packs are an additional organization pilot, opened from Content Studio. For
the seeded Growth/Pro demos, set `ENABLE_DEMO_CONTENT_PACKS=true` in the root
`.env` and restart the API. See [the monthly-pack runbook](docs/plans/monthly-content-packs-runbook.md)
for scripts-only/concierge scope, rollout flags and manual-delivery boundaries.

## Repository map

```
docs/          durable project knowledge (product, architecture, security, ADRs, plans, runbooks)
skills/        domain intelligence — how SEctOr reasons about SEO/GEO, content, etc.
apps/web/      Next.js product and public pages
apps/api/      Fastify API
packages/      ai/, connectors/, db/, shared/, skills/
services/      crawler audit library/CLI and the BullMQ worker process
tests/         cross-cutting test conventions and fixtures
```

See [PROJECT.md](PROJECT.md#repository-map) for the current implementation map.

## Starter launch offer and manual credit

Starter Audit & Fix is ₹1,999 + GST once. Growth is ₹5,999/month, Pro ₹12,999/month and Max ₹21,999/month, plus GST; Pro/Max are waitlisted. Existing accounts retain their old access through migration 0010. Stop old writers, run `pnpm db:migrate`, then start the updated app.

Operations: `pnpm --filter @sector/api plan-request --list` lists requests. Move a request with `plan-request <id> contacted`, preview using `plan-request <id> quote <organizationId>`, then bind/reserve with `plan-request <id> invoiced <organizationId>`. After reconciling the real payment, use `plan-request <id> paid`, then `plan-request <id> activate`. Never mark a real invoice paid just to test.

A paid, activated one-time Starter purchase provides a single ₹1,999 credit for the same organization’s first monthly Growth payment within 30 days of Starter payment. The first eligible invoice is ₹4,000 + GST; subsequent months ₹5,999 + GST. Annual billing is excluded. A declined invoice releases its reservation. Payment timestamps, invoice subtotal and credit source are persisted; anonymous request fields cannot set them. Historical payment dates are not inferred. See [the approved contract](docs/plans/starter-audit-offer-2026-12-17.md).
