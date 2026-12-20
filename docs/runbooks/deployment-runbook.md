# Runbook: Deploy to the KVM VPS

## Preconditions
- Docker + Docker Compose installed on the VPS.
- `.env` populated on the server (never committed) — see `.env.example`. `WORKER_DATABASE_URL` is
  required: the same host and database as `DATABASE_URL`, with its own user (`sector_worker`) and a
  password of 16 or more characters. Step 3 creates that login; nothing else has to.
- DNS pointed at the VPS IP for the domain(s) served by `infra/Caddyfile`.

## Steps
1. `git pull` on the server (or push via CI to a deploy target — CI/CD
   pipeline is HUMAN DECISION REQUIRED / not yet built, see Open Decisions
   in `PROJECT.md`).
2. `docker compose build`
3. `docker compose exec backup /bin/sh /backup.sh --once` (once the stack
   has run before), then `docker compose run --rm api npm run migrate`, which
   applies the committed Drizzle migrations in `packages/db/drizzle/`. Never
   run `pnpm db:generate` against production; generate migrations locally
   and commit them. Backups, uptime monitoring and the other in-container ops
   commands: `docs/runbooks/uptime-and-backups.md`.
4. `docker compose up -d`, then `docker compose run --rm api npm run release-check`
5. `docker compose ps` — confirm all services report healthy.
6. Hit `/health/ready` on the API through the public domain. It answers 200
   only when the proxy, app and database are up **and** every committed
   migration is applied; a 503 lists the missing migrations. Do not finish a
   deploy on a 503. (`/health` stays the lightweight check for uptime monitors.)

## Rollback
- A version from before 20 December 2026 expects the worker to use `DATABASE_URL`; its own
  `docker-compose.yml` already says so.
- `docker compose down` the new build; `git checkout` the previous tag;
  `docker compose up -d --build` again. Database migrations are the risk —
  never ship a migration that isn't backward-compatible with the previous
  application version until the old version is confirmed fully drained.

## Resource watch
Given the 16 GB budget, watch `docker stats` after any deploy that changes
the crawler or worker. If `postgres` or `redis` is ever OOM-killed, see
`docs/runbooks/incident-crawler-load.md` before increasing any container's
memory limit — the fix is almost always concurrency, not more RAM.

## Variant: a host that already runs Coolify (Traefik owns 80/443)

Production (`194.238.23.243`, `sector.jyutrix.io` / `api.jyutrix.io`) shares the box
with Coolify and other apps. Coolify's Traefik (`coolify-proxy`, network
`coolify`) already owns ports 80/443, so SEctOr runs **without** its own Caddy
and Traefik routes to it. Use the override file on every command:

```bash
alias dc='docker compose -f docker-compose.yml -f infra/compose.coolify.yml'
dc build
dc run --rm api npm run migrate
dc up -d
```

`infra/compose.coolify.yml` leaves the bundled Caddy off, publishes no host ports
for Postgres/Redis (so nothing clashes with other apps' databases), and labels
`web`/`api` for Traefik with HTTPS via its `letsencrypt` resolver, plus an
HTTP->HTTPS redirect. `.env` must set `APP_DOMAIN`, `API_DOMAIN` and `APP_ALIAS_DOMAIN`, and use the
unique hostnames `sector-postgres` / `sector-redis` in `DATABASE_URL` / `REDIS_URL`:
on the shared `coolify` network, Coolify's own database answers to `postgres` and
its Redis to `redis`. Certificates
are issued on the first request once DNS points at the server. Tested against
`traefik:v3.6` with Coolify's entrypoint/provider flags.

### Domains in production

`APP_DOMAIN=sector.jyutrix.io` (the web app, with the free audit as the homepage),
`API_DOMAIN=api.jyutrix.io`, and `APP_ALIAS_DOMAIN=app.jyutrix.io`, which
permanently redirects to `https://sector.jyutrix.io/<same path>` so old app.* links
keep working. `jyutrix.io` and `www.jyutrix.io` belong to the Jyutrix agency
website, a separate Coolify application; SEctOr must not claim them (it served
`jyutrix.io` until December 2026, so old `jyutrix.io/...` SEctOr links now land on
the agency site). `APP_URL` must equal `https://<APP_DOMAIN>` (it is the CORS
origin and the base of password-reset links). Point DNS at the server **before**
changing `APP_DOMAIN`: Traefik requests certificates on start-up, and failed
Let's Encrypt validations count toward its rate limits.
