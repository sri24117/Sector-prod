// Stop: before Claude finishes, run the tests of every workspace package changed since
// HEAD (uncommitted and untracked files). If any fail, Claude keeps working on them.
// Runs once per stop (stop_hook_active prevents a loop). Skips with a note when
// nothing changed, when dependencies are not installed, or when Postgres is not
// reachable (API and DB tests need it; start it with `docker compose up -d postgres redis`).
import { execSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { connect } from "node:net";
import { readInput, packageOf, block, repoRoot } from "./lib.mjs";

const input = readInput();
if (input.stop_hook_active) process.exit(0);
if (!existsSync(join(repoRoot, "node_modules"))) process.exit(0);

let changed = [];
try {
  changed = execSync("git status --porcelain --untracked-files=all", { cwd: repoRoot, encoding: "utf8" })
    .split("\n").filter(Boolean).map((l) => l.slice(3).replace(/^.* -> /, ""));
} catch { process.exit(0); }

const pkgs = [...new Set(changed.filter((f) => /\.(ts|tsx|mts|mjs|js|json|sql)$/.test(f)).map((f) => packageOf(f)?.name).filter(Boolean))];
if (!pkgs.length) process.exit(0);

const dbUrl = new URL(process.env.DATABASE_URL || "postgresql://localhost:5432/sector");
const dbUp = await new Promise((done) => {
  const s = connect({ host: dbUrl.hostname, port: Number(dbUrl.port || 5432), timeout: 1500 });
  s.on("connect", () => { s.end(); done(true); });
  s.on("error", () => done(false));
  s.on("timeout", () => { s.destroy(); done(false); });
});
if (!dbUp) {
  process.stderr.write(`check-tests: Postgres at ${dbUrl.host} is not reachable, so tests for ${pkgs.join(", ")} were not run. Say so in your summary.\n`);
  process.exit(0);
}

const filters = pkgs.flatMap((p) => ["--filter", p]);
const res = spawnSync("pnpm", ["exec", "turbo", "run", "test", ...filters, "--output-logs=errors-only"], {
  cwd: repoRoot, encoding: "utf8", shell: process.platform === "win32", timeout: 600_000,
  env: { ...process.env, TURBO_TELEMETRY_DISABLED: "1" },
});
if (res.status !== 0) {
  block(`Tests failed in ${pkgs.join(", ")}:\n${(res.stdout + res.stderr).trim().split("\n").slice(-60).join("\n")}`);
}
process.exit(0);
