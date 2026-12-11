# Claude Code hooks

Wired up in `../settings.json`. They enforce the parts of `CLAUDE.md` that a session
could otherwise forget. All are Node scripts (no jq), so they run on Linux, macOS and
Windows. They do nothing until `pnpm install` has been run.

| Hook | When | What it does |
| ---- | ---- | ------------ |
| `guard-bash.mjs` | before any Bash command | Blocks a push to `main`/`master` (explicit, `HEAD:main`, or a bare `git push` while on main), any force push, and `--no-verify`. Other pushes still ask first (`permissions.ask`). |
| `check-edit.mjs` | after Edit/Write on a `.ts`/`.tsx` file in `apps/`, `packages/` or `services/` | Lints that file and typechecks its package (about 5 s). Errors go back to Claude. |
| `check-tests.mjs` | when Claude is about to finish | Runs `turbo run test` for every package with uncommitted changes. Failures send Claude back to fix them, once per stop. Skips, with a note, when Postgres is not reachable at `DATABASE_URL` (default `localhost:5432`). It does not test packages that depend on the changed one: CI does. |

`permissions` in `settings.json` also:

- denies reading or writing `.env`, `.env.local`, `.env.production` and `checks/approved/**`;
- asks before `git push`, `docker compose down -v`, `docker volume rm`, any migration
  command, `drizzle-kit push` and `ssh`, because each can lose data or reach a server.

## Turning one off

For yourself only, override it in `.claude/settings.local.json` (not committed), for
example `{"hooks": {"Stop": []}}`. To change it for everyone, edit `settings.json` in a PR.

## Testing a hook by hand

```sh
echo '{"tool_input":{"command":"git push origin main"}}' | node .claude/hooks/guard-bash.mjs; echo $?   # 2 = blocked
```
