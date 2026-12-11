# Spec: Tools, infra and repo hygiene

Status: implemented in branch `tools/infra-claude-setup`, except where marked open
Owner: tools/infra workstream. Backend, frontend and database have their own specs
in this folder and are out of scope here: this workstream does not edit
`apps/`, `packages/` or `services/` source.

Source plan: "Finishing the SEctOr MVP with Claude" (tasks 1, 5, 8 and the
Claude setup section).

## 1. Claude Code setup (CLAUDE.md, settings, hooks)

**Job.** Make every Claude Code session in this repo start with the right
commands and have the rules that matter enforced, not just written.

**Why.** CLAUDE.md already holds the engineering rules, but nothing tells a
session how to run the checks, and the only enforcement is `deny` on `.env`
and `ask` on `git push`.

**Guardrails.** Keep CLAUDE.md short (its own §0 test). Hooks must be fast
enough to run after every edit, must work on Windows (Git Bash) and Linux,
and must never block work because Postgres is not running locally.

**Done.**
- CLAUDE.md gains a "Commands" section (install, dev, checks, one package,
  local stack) and points to `docs/specs/`.
- `.claude/settings.json`:
  - deny read/write on `.env`, `.env.local`, `.env.production` (not
    `.env.example`) and `checks/approved/**`;
  - ask before `git push`, `docker compose down -v`, `drizzle-kit push`,
    `docker volume rm`, `ssh`, and `pnpm db:migrate` / `npm run migrate`
    (could target a non-local DB);
  - PreToolUse hook `guard-bash.mjs` blocks `git push` to `main`, any force
    push, and `--no-verify`;
  - PostToolUse hook `check-edit.mjs` lints the edited TS file and typechecks
    its package, feeding errors back to Claude;
  - Stop hook `check-tests.mjs` runs tests only for packages changed since
    `HEAD`, and skips (with a note) when Postgres is unreachable.
- `.claude/hooks/README.md` explains each hook and how to switch it off.

## 2. Local-dev compose override

**Job.** One command brings the whole stack up on `localhost`.

**Done.** `infra/compose.local.yml`, used as
`docker compose -f docker-compose.yml -f infra/compose.local.yml up --build`:
- no Caddy, no backup container;
- web on `127.0.0.1:3000`, API on `127.0.0.1:4000`, both loopback-only;
- API and worker get in-network `DATABASE_URL` / `REDIS_URL` built from
  `POSTGRES_*`, so the same `.env` works for host-run `pnpm dev`;
- `APP_URL=http://localhost:3000` so cookies are not `Secure` and HSTS is off.
- README points to it.
- Verified: `docker compose config` validates and resolves the in-network URLs.
  Not verified: a full image build (the build sandbox could not reach Alpine's
  package mirror). Run it once on a dev machine.

## 3. Deploy runbook

**Job.** A runbook a person can follow end to end for first deploy, routine
deploy, rollback and restore, plus a dry-run checker that changes nothing.

**Done.**
- `docs/runbooks/deployment-runbook.md` rewritten around: preconditions,
  first deploy, routine deploy, verify, rollback, tested restore, and the
  Coolify variant (kept).
- `infra/preflight.sh`: read-only checks (required `.env` keys set, no
  placeholder domains in Caddyfile, `APP_URL` is https, compose config
  validates, DNS resolves to this host, disk/RAM headroom, latest backup age,
  unhealthy containers). Exit code is non-zero when a check fails. Makes no
  outside network calls.
- Runbook also covers log rotation (`daemon.json`) and a restore drill.

**Not in scope.** Running anything on the production server. CI/CD deploy
pipeline stays HUMAN DECISION REQUIRED (`PROJECT.md`).

## 4. WordPress plugin and test kit

**Job.** Make the companion plugin safe to install on a pilot NGO's site and
prove it on a real WordPress.

**Findings.** The kit had never been run. Run here on WordPress 7.2 / PHP 8.3:
`setup` could not see the plugin (it was only mounted into the `wordpress`
container), so all checks failed. After that fix, 12/12 pass.

**Hardening (plugin 0.3.0).**
- Compare-and-swap uses a canonical, strict comparison: keys sorted
  recursively, then `===`. The old `!=` juggled types, and the API stores the
  snapshot in Postgres `jsonb`, which reorders keys.
- A stored value that is not valid JSON is never overwritten blind (409).
- Payload cap: encoded JSON-LD over 64 KB is refused with 413.
- Output is re-encoded with `JSON_HEX_TAG | JSON_HEX_AMP`, so `</script>`,
  `<!--` and `&` can never break out of the script block.
- `uninstall.php` removes the option. Plugin headers declare
  `Requires at least`, `Requires PHP`, licence.

**Test kit.**
- Fix the `setup` mount; wait on health checks, not a sleep loop.
- New checks: non-admin user gets 403, oversized payload 413, reordered keys
  accepted, type-juggled snapshot refused, `<!--` and `&` escaped, uninstall
  removes the option, `php -l` passes.
- `run.sh` runs the whole kit and always tears down.
- WordPress version is a variable (`WP_VERSION`); CI runs the kit on the
  oldest supported and the current release
  (`.github/workflows/wordpress-plugin.yml`, only when `plugins/wordpress/**`
  changes).

**Still open.** Install on a staging copy of a real site (balavikasa.org)
before any pilot NGO, as the plan says.

## 5. SEctOr MCP server (plan + stub)

**Job.** Let Claude (Desktop, Code, claude.ai) work with an NGO's SEctOr
data through MCP: read audits and reports, draft content into the approval
queue, never publish.

**Done for this workstream.** `docs/specs/mcp-server.md` (design, guardrails,
tool catalogue, auth prerequisite, open decisions) and a dependency-free stdio
stub at `tools/mcp-server/server.mjs`, outside the pnpm workspace so it adds
nothing to the lockfile. It lists the 12 planned tools with input schemas that
mirror the API's zod schemas and answers every call with "not implemented".
Claude Code connects to it. It is not wired into the API.

## 6. Business docs out of the repo

**Job.** Stop shipping business strategy with the code.

**Done.**
- `docs/reference/` (USP and phase docs, prototypes, competitor analysis)
  removed from the tree. Copies are kept in the project's private files
  (`sector-business-docs/`) and should go to a private Drive folder.
- The one link to it (`docs/plans/feature-spec-starter-pilot-proof.md`) is
  updated.

- Secret scan of all 99 commits on `main` (2026-12-11, pattern grep for
  Anthropic, AWS, GitHub, Google, Resend, Slack keys, private keys and
  `*_SECRET=`/`*_PASSWORD=` values, plus added `.env`/key files): nothing found,
  so no rotation is needed on that evidence. A dedicated scanner (gitleaks) is
  still worth running once the repo is private.

**HUMAN DECISION REQUIRED.**
- Make the GitHub repository private (Settings → General → Danger zone).
  Removing files does not remove them from git history; while the repo is
  public they stay readable in old commits.
- Whether to also move pricing and revenue plans in `docs/plans/`
  (`feature-spec-revenue-accelerators-2026-11.md`, `future-ideas-2026-10.md`,
  `mvp-review-2026-11-28.md`). Listed, not moved.
- Whether to rewrite history to purge the files. Not recommended once the
  repo is private: it breaks every clone and open PR.
