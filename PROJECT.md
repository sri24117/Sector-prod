# SEctOr — current project handoff

Updated 18 December 2026. SEctOr is an India-first digital-visibility and communications platform for NGOs and social enterprises. This repository contains a working local MVP. Production deployment and real-provider acceptance are separate release steps.

Start with [README.md](README.md) for commands and [CLAUDE.md](CLAUDE.md) for engineering rules. Product scope and pricing live in [the product specification](docs/product/product.md) and [the shared plan contract](packages/shared/src/plans.ts).

## What works, and what remains gated

| Area | Current implementation and boundary |
|---|---|
| Accounts | First-party sessions, password reset, owner/staff/viewer roles and invitations. Each account belongs to one organization. |
| Website audits | Public audit funnel, organization history, findings and manual remediation instructions. Full reports require website ownership and the report worker. |
| WordPress | Human-reviewed organization structured-data fix and restore through the Companion plugin. Requires an authorized site and configured connector; arbitrary plugin/site repairs are outside this offer. |
| Content Studio | Manual and optional AI drafts, source facts, brand voice, revisions, human approval and current consent checks at export. Manual drafting needs no AI key. |
| Email campaigns | AI-drafted or manual campaigns, approved by the NGO, created as unsent drafts in its own Mailchimp or Brevo account. SEctOr never sends email. |
| Design studio (Pro) | Brand kit, team photos, and posters, carousels and silent reels drafted by AI or by hand, approved by the team and placed on the calendar. See [ADR-0008](docs/decisions/ADR-0008-design-studio-and-ai-pictures.md). |
| Social media calendar | Manual calendar planning; the NGO's team approves and posts each one. SEctOr does not post automatically. |
| Monthly packs | Seven-slot scripts-only and concierge pilot workflows: brief/copy/file reviews, version history and manually recorded handoffs. Organization rollout flags are required. Rendering and file delivery remain external/manual. See [the runbook](docs/plans/monthly-content-packs-runbook.md). |
| Peer NGO comparison | Public-website comparison with the same 0 to 100 score, on Pro. This is not private social-account analytics or a fundraising outcome measurement. |
| Visibility report | Monthly shareable report (Growth) and quarterly funder-ready report (Pro), printed to PDF from saved checks and drafts. |
| Billing | Free Visibility Check plus Starter, Growth and Pro (pricing handoff, 20 Dec 2026), paid by invoice only; prices and limits in the `plan_configs` table. No automatic charge is inferred from a public plan request. |
| Research | Released reports are readable. New four-pillar research processing remains unavailable. |

The capabilities/readiness screen distinguishes included, configured, ready, unavailable and coming-soon states. A configured key or a passing mocked test does not establish a real provider outcome. Free and audit-only Starter cannot access content, campaigns or monthly packs. Pro/Max waitlists and current quotas remain governed by the shared plan contract.

## Repository map

```text
apps/api/              Fastify API, authentication and tenant-scoped workflows
apps/web/              Next.js product and public pages
services/workers/      BullMQ audit, monthly score refresh and full-report jobs
services/crawler/      Audit implementation and standalone audit CLI
packages/ai/           Configurable model wrapper and generation
packages/connectors/  WordPress, email, Mailchimp/Brevo email tools, Razorpay and deferred provider interfaces
packages/db/          Drizzle schema, migrations and organization repositories
packages/shared/      Shared contracts, plans and pure helpers
packages/skills/      Domain-skill document loading
docs/                 Product, security, decisions, specifications and runbooks
skills/               The seven domain methodologies
verify/               Sampled regression contracts and failure evidence
```

These ten application/library workspaces are the active implementation. The unused content/analytics scaffold packages and empty social-worker workspace were removed during cleanup. Working content logic remains in the API; current pilot metrics remain in `apps/api/src/lib/starter-metrics.ts`. Separate future analytics or publishing modules should be added when an approved implementation needs them.

## Runtime and data

The architecture is a modular monolith: one API, one web app, one worker process, PostgreSQL and Redis. The crawler package is reused by the API/worker; its CLI does not imply an additional production service. Keep media/video rendering off the shared application host under the current content-pack pilot contract.

The implemented stack is TypeScript, pnpm/Turborepo, Fastify, Next.js, PostgreSQL 16, Drizzle and Redis/BullMQ. [ADR-0002's implementation addendum](docs/decisions/ADR-0002-database-and-orm.md) records the Prisma-to-Drizzle change. Authentication and manual invoicing are described in [ADR-0005](docs/decisions/ADR-0005-auth-approach.md) and [ADR-0006](docs/decisions/ADR-0006-billing-and-payments.md).

The schema and migration journal in `packages/db` are authoritative for implemented storage, including monthly-pack migrations `0011` and `0012`. Tenant data is scoped from the authenticated organization through repositories. Never treat a supplied record ID as authorization or bypass current consent/role/plan checks.

The unused scaffold-era `packages/shared/src/types.ts` was removed: its conceptual organization/consent models did not match persisted records and had no consumers. Use the relevant implemented contract or Drizzle model instead of recreating those stale shapes.

## Develop and test locally

Follow the [README quick start](README.md#quick-start-local-dev). The API, worker and database entry points load the root `.env`; shell values take precedence. Use `localhost` consistently for web/API cookies and CORS.

`pnpm demo` seeds five separate fictional plan accounts additively and starts the application. `pnpm demo:seed` seeds without starting another server. The local chooser is at `http://localhost:3000/demo`; password `demo-password-2026`. Monthly packs additionally need the opt-in documented in their runbook. The legacy single-account `seed:demo` script resets its original sample account; it is not the five-plan seed command.

Before handing off a change, run the checks appropriate to it. The repository release checks are:

```sh
pnpm test
pnpm typecheck
pnpm lint
pnpm build
```

Typechecking rejects unused local declarations and parameters. API integration tests share a dedicated database and must not run concurrently with another API test/mutation process. Stop the local Next.js dev server before building, then restart it if leaving the site available for testing. Never run tests or demo seeds against production data.

## Next work and production decisions

The original [Phase 0–1 roadmap](docs/plans/phase-0-1-roadmap.md) records the build sequence; it is not a list of wholly unimplemented features. The [broader fundraising/reporting plan](docs/plans/implementation-fundraising-and-donor-reporting.md) remains proposed later work. Do not rebuild auth/audits or add a CRM because an old roadmap describes those earlier phases.

Current acceptance work is to test each existing plan and complete two real monthly-pack pilot cycles. Agree each concierge scope, authorized private file channel, data residency and evidence retention/erasure before using real personal data. Local synthetic manifests do not prove rendering, file-byte validation, actual sending, publication or NGO adoption.

Use [the go-live checklist](docs/runbooks/go-live-checklist.md) for deployment acceptance, [security requirements](docs/security/security.md) for personal data and consent, and [integration readiness](docs/integrations/integrations.md) before promising a provider feature. Social-platform access, future automatic publishing, live monitoring, AI cost/quality acceptance and undecided Pro/Max content caps remain subject to their existing decisions.

## Source of truth

Follow the precedence in `CLAUDE.md`: explicit owner decisions, current product scope, architecture/ADRs, repository rules, domain skills, then implementation evidence. Use a feature's approved spec plus its actual code for implementation; keep historical plans and ADR rationale as history rather than treating every proposed module as a shipped dependency.

The engineering methodology remains in `docs/methodology/AI_ARCHITECTURE_PROTOCOL.md` and `AI_ENGINEERING_HANDYBOOK.md`. Domain methodology remains in `skills/*.md`. The original scaffold narrative and earlier project status are available in Git history.
