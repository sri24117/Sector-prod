// Shared helpers for the Claude Code hooks in this folder. Node only (no jq), so the
// hooks run the same on Linux, macOS and Windows (Git Bash).
import { readFileSync, existsSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export function readInput() {
  try { return JSON.parse(readFileSync(0, "utf8") || "{}"); } catch { return {}; }
}

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** The workspace package (apps/*, packages/*, services/*) that holds a file, or null. */
export function packageOf(file) {
  const rel = relative(repoRoot, resolve(repoRoot, file)).split(sep).join("/");
  const m = rel.match(/^(apps|packages|services)\/([^/]+)\//);
  if (!m) return null;
  const dir = join(repoRoot, m[1], m[2]);
  if (!existsSync(join(dir, "package.json"))) return null;
  const name = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).name;
  return { dir, name, rel };
}

/** Exit 2 hands stderr back to Claude as feedback; 0 lets the action stand. */
export function block(message) {
  process.stderr.write(message.trim() + "\n");
  process.exit(2);
}
