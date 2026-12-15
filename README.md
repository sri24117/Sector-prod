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

With PostgreSQL, Redis and migrations ready, run `pnpm demo`. It prepares four
fictional accounts without deleting existing drafts, then starts the API, web and
worker. If `pnpm dev` is already running, use `pnpm demo:seed` instead. Open
**http://localhost:3000/demo** and choose a plan. Always use `localhost` for both
the web app and API so browser cookies and the allowed origin match.

| Plan | Email | What to try |
|---|---|---|
| Free | `free@demo.sector.local` | Open audit history and manual fixes; verify paid tools stay locked. |
| Starter | `starter@demo.sector.local` | Save a manual draft with facts and no beneficiary, approve it, download it, and add it to the calendar. The sample story without consent must not export. |
| Growth | `growth@demo.sector.local` | Repeat the Starter flow; plan two channels in Campaign Studio and download the manual campaign pack. Postiz draft handoff needs this organization's dedicated workspace and key. |
| Pro | `pro@demo.sector.local` | Repeat Growth; inspect the clearly fictional saved Ads alert and the live-monitoring boundary. |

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
call. New manual and generated drafts share Starter's 15-piece monthly allowance;
editing and repeat downloads do not create more pieces. Growth/Pro limits remain
unset under the existing product decision.

WordPress needs an authorized site, Companion plugin and credential-encryption
key; full reports require website ownership and a running report worker. AI needs
the existing configured provider. Email invitations/reset delivery need Resend and
a sender. Postiz sends approved text as **drafts only**, with consent and duplicate
checks. Live Google Ads monitoring, new four-pillar research processing, automatic
social publishing and grant discovery remain unavailable as documented in the
approved product scope. The demo does not fabricate these integrations.

Run `pnpm test`, `pnpm typecheck`, `pnpm lint` and `pnpm build` for repository
checks. Tests use their dedicated package databases; never point them at a
production database. Browser evidence and the latest implementation report record
which real workflows were exercised, independently of mocked provider tests.

## Repository map

```
docs/          durable project knowledge (product, architecture, security, ADRs, plans, runbooks)
skills/        domain intelligence — how SEctOr reasons about SEO/GEO, Ad Grants, content, etc.
apps/web/      Next.js dashboard (NGO-facing + internal ops)
apps/api/      Fastify API
packages/      shared libraries: ai/, connectors/, skills/, content/, analytics/, shared/
services/      standalone processes: crawler/, social/, workers/
tests/         cross-cutting test conventions and fixtures
```

See `PROJECT.md` section "Proposed File Tree" for the full annotated tree.
