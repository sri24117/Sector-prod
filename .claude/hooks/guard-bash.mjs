// PreToolUse(Bash): refuses the git commands CLAUDE.md §9 forbids, before they run.
//   - any push to main/master (explicit, HEAD:main, or a bare push while on main)
//   - any force push (--force, -f, --force-with-lease, +refspec)
//   - --no-verify on any git command
// settings.json still asks before every other `git push`.
import { execSync } from "node:child_process";
import { readInput, block, repoRoot } from "./lib.mjs";

const cmd = String(readInput().tool_input?.command ?? "");
// Split on shell separators so `cd x && git push` is checked piece by piece.
const parts = cmd.split(/&&|\|\||;|\n|\|/).map((s) => s.trim());

for (const p of parts) {
  if (!/^(\S+=\S*\s+)*git\b/.test(p)) continue;
  if (/\s--no-verify\b/.test(p)) block("Blocked: --no-verify skips the repo's hooks (CLAUDE.md §9). Fix the failing check instead.");
  const push = p.match(/\bgit\b(?:\s+-C\s+\S+)?\s+push\b(.*)$/);
  if (!push) continue;
  const args = push[1].trim().split(/\s+/).filter(Boolean);
  if (args.some((a) => a === "--force" || a === "-f" || a.startsWith("--force-with-lease") || /^-[a-zA-Z]*f/.test(a) || a.startsWith("+"))) {
    block("Blocked: force push (CLAUDE.md §9). Push a new commit instead.");
  }
  const refs = args.filter((a) => !a.startsWith("-"));
  if (refs.slice(1).some((r) => /(^|:)(refs\/heads\/)?(main|master)$/.test(r))) {
    block("Blocked: pushing to main (CLAUDE.md §9). Push a feature branch and open a PR.");
  }
  if (refs.length <= 1) {
    let branch = "";
    try { branch = execSync("git rev-parse --abbrev-ref HEAD", { cwd: repoRoot, encoding: "utf8" }).trim(); } catch { /* not a repo */ }
    if (branch === "main" || branch === "master") {
      block("Blocked: you are on main and this push would update it (CLAUDE.md §9). Create a branch first.");
    }
  }
}
process.exit(0);
