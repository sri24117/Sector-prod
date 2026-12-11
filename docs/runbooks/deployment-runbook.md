# Runbook: Deploy to the VPS

Single host, Docker Compose, one of two front doors:

- **Plain host:** SEctOr's own Caddy owns ports 80/443 (`docker-compose.yml`).
- **Coolify host:** Coolify's Traefik owns 80/443 and SEctOr runs behind it
  (`docker-compose.yml` + `infra/compose.coolify.yml`). **Production uses this**:
  `194.238.23.243`, `jyutrix.io` / `api.jyutrix.io`. See the variant section below.

Everything here runs on the server, from the repo checkout (for example
`/opt/sector`). Nothing in CI deploys: a CI/CD pipeline is still
HUMAN DECISION REQUIRED (`PROJECT.md`, Open Decisions).

Set the compose command once per shell:

```bash
alias dc='docker compose -f docker-compose.yml -f infra/compose.coolify.yml'   # Coolify host
# alias dc='docker compose'                                                     # plain host
```

## 0. Before any deploy

1. CI is green on the commit you will deploy (`checks`, and `WordPress plugin` if
   the plugin changed). Deploy a tag or a commit SHA, never "whatever main is now".
2. Read the diff for migrations: `git diff <live>..<new> -- packages/db/drizzle/`.
   A migration must work with the **previous** app version too (old containers keep
   running until `up -d` replaces them, and rollback runs old code on the new schema).
3. Run the read-only preflight. It changes nothing:
   ```bash
   infra/preflight.sh --coolify      # or without --coolify on a plain host
   ```
   Fix every `FAIL` before going on. It checks required `.env` keys, https
   `APP_URL`, the SSRF override is off, the encryption key length, `.env`
   permissions, compose validity, DNS, disk and memory, backup age and container
   health.

## 1. First deploy (new server)

1. Install Docker Engine with the Compose plugin. Clone the repo to `/opt/sector`.
2. `cp .env.example .env && chmod 600 .env`, then fill it in:
   - `POSTGRES_PASSWORD`, `SESSION_SECRET`, `JWT_SECRET`: `openssl rand -hex 32` each.
   - `CREDENTIAL_ENCRYPTION_KEY`: `openssl rand -base64 32`. **Store a copy outside
     the server** (password manager). Without it, backups restore but every stored
     WordPress connection is unreadable.
   - `DATABASE_URL` / `REDIS_URL`: in-network hosts (`postgres` / `redis` on a plain
     host, `sector-postgres` / `sector-redis` on a Coolify host), never `localhost`.
   - `APP_URL=https://<app domain>`, `NEXT_PUBLIC_API_URL=https://<api domain>`.
   - `ALLOW_PRIVATE_TARGETS` empty.
3. Domains: plain host, replace the placeholders in `infra/Caddyfile`; Coolify host,
   set `APP_DOMAIN` and `API_DOMAIN`. Point DNS at the server **before** starting:
   failed Let's Encrypt validations count toward rate limits.
4. `infra/preflight.sh [--coolify]` until it passes (no backup yet is a WARN).
5. Build, migrate, start:
   ```bash
   dc build
   dc up -d postgres redis
   dc run --rm api npm run migrate
   dc up -d
   ```
6. Verify (section 3), then set up monitoring and the off-server backup copy
   (`docs/runbooks/uptime-and-backups.md`). Both are go-live blockers.

## 2. Routine deploy

```bash
cd /opt/sector
git fetch --tags origin
git rev-parse HEAD > .last-deployed            # remember what was live, for rollback
git checkout <tag-or-sha>
infra/preflight.sh --coolify
dc exec backup /bin/sh /backup.sh --once       # always, and mandatory when there is a migration
dc build
dc run --rm api npm run migrate                # no-op when there are no new migrations
dc up -d
```

`up -d` recreates only containers whose image or config changed. Expect a few
seconds of 502 on the API while it restarts.

Never run `pnpm db:generate` or `drizzle-kit push` against production: generate
migrations locally, commit them, and let `npm run migrate` apply them.

## 3. Verify

```bash
dc ps                                           # every service running; api and web "healthy"
curl -fsS https://api.<domain>/health           # {"status":"ok","database":"ok"}
curl -fsSo /dev/null -w '%{http_code}\n' https://<app domain>/login   # 200
dc logs --tail 50 api worker                    # no crash loops or migration errors
```

Then in a browser: run a free audit on a known site, sign in with a test account,
open the dashboard. Watch `docker stats` for a few minutes if the deploy touched
the crawler or worker; if `postgres` or `redis` is ever OOM-killed, read
`docs/runbooks/incident-crawler-load.md` before raising a memory limit.

## 4. Rollback

The app rolls back by checking out the previous commit. The database does not
roll back unless you restore it.

```bash
git checkout "$(cat .last-deployed)"
dc build
dc up -d
```

- If the deploy had **no migration**, that is all.
- If it had a **backward-compatible migration** (the rule in section 0), leave the
  schema as it is: old code runs on it.
- If a migration broke data, restore the backup taken just before the deploy
  (section 5). Everything written since that backup is lost, so decide with the
  owner first.

## 5. Restore a backup

Stop writers, restore, start:

```bash
ls -lt backups/ | head                          # pick the file
dc stop api worker
dc exec backup pg_restore --clean --if-exists --no-owner -d sector /backups/sector-<stamp>.dump
dc start api worker
curl -fsS https://api.<domain>/health
```

**Test a restore once before go-live, and after any Postgres upgrade**, on a
scratch database so production is untouched:

```bash
dc exec postgres psql -U sector -d postgres -c 'CREATE DATABASE restore_test'
dc exec backup pg_restore --no-owner -d restore_test /backups/<file>.dump
dc exec postgres psql -U sector -d restore_test -c 'SELECT count(*) FROM organizations'
dc exec postgres psql -U sector -d postgres -c 'DROP DATABASE restore_test'
```

Record the date and the row count in `go-live-checklist.md`. More on backups,
off-server copies and uptime alerts: `docs/runbooks/uptime-and-backups.md`.

## 6. Logs and retention

Docker keeps container logs with the `json-file` driver. Cap them on the host so a
noisy crawler cannot fill the disk. In `/etc/docker/daemon.json`:

```json
{ "log-driver": "json-file", "log-opts": { "max-size": "20m", "max-file": "5" } }
```

then `sudo systemctl restart docker` (this restarts every container on the host, so
do it in a quiet window). `infra/preflight.sh` warns when free disk is under 10 GB.

## Variant: a host that already runs Coolify (Traefik owns 80/443)

Production (`194.238.23.243`) shares the box with Coolify and other apps.
Coolify's Traefik (`coolify-proxy`, network `coolify`) already owns ports 80/443,
so SEctOr runs **without** its own Caddy and Traefik routes to it. Use the
override file on every command (the `dc` alias above).

`infra/compose.coolify.yml` leaves the bundled Caddy off, publishes no host ports
for Postgres/Redis (so nothing clashes with other apps' databases), and labels
`web`/`api` for Traefik with HTTPS via its `letsencrypt` resolver, plus an
HTTP->HTTPS redirect. `.env` must set `APP_DOMAIN` and `API_DOMAIN`, and use the
unique hostnames `sector-postgres` / `sector-redis` in `DATABASE_URL` / `REDIS_URL`:
on the shared `coolify` network, Coolify's own database answers to `postgres` and
its Redis to `redis`. Certificates are issued on the first request once DNS points
at the server. Tested against `traefik:v3.6` with Coolify's entrypoint/provider flags.

### Domains in production

`APP_DOMAIN=jyutrix.io` (the web app, with the free audit as the homepage), and
`API_DOMAIN=api.jyutrix.io`. `www.jyutrix.io` and the original
`app.jyutrix.io` permanently redirect to `https://jyutrix.io/<same path>`, so old
links keep working. `APP_URL` must equal `https://<APP_DOMAIN>` (it is the CORS
origin and the base of password-reset links). Point DNS at the server **before**
changing `APP_DOMAIN`: Traefik requests certificates on start-up, and failed
Let's Encrypt validations count toward its rate limits.

## Local development

Not a deploy, but the same compose file: `infra/compose.local.yml` runs the whole
stack on `localhost` (no Caddy, no backups, loopback ports only). Usage is in the
file's header.
