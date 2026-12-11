// PostToolUse(Edit|Write|MultiEdit): after a TypeScript file changes, lint that file and
// typecheck its package (about 5 s). Errors go back to Claude to fix straight away.
// Skips files outside apps/, packages/ and services/, and does nothing until
// `pnpm install` has been run.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { readInput, packageOf, block, repoRoot } from "./lib.mjs";

const input = readInput();
const file = input.tool_input?.file_path ?? input.tool_response?.filePath;
if (!file || !/\.(ts|tsx|mts|cts)$/.test(file) || /\.d\.ts$/.test(file)) process.exit(0);
const pkg = packageOf(file);
if (!pkg || !existsSync(join(repoRoot, "node_modules"))) process.exit(0);

const shell = process.platform === "win32";
const run = (args) => spawnSync("pnpm", args, { cwd: pkg.dir, encoding: "utf8", shell, timeout: 120_000 });
const problems = [];

const lint = run(["exec", "eslint", "--no-warn-ignored", file]);
if (lint.status !== 0) problems.push(`eslint ${pkg.rel}:\n${(lint.stdout + lint.stderr).trim()}`);

const tsc = run(["exec", "tsc", "--noEmit", "-p", "."]);
if (tsc.status !== 0) problems.push(`tsc (${pkg.name}):\n${(tsc.stdout + tsc.stderr).trim().split("\n").slice(0, 40).join("\n")}`);

if (problems.length) block(problems.join("\n\n"));
process.exit(0);
