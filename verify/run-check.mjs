// 100x copies tracked source and links only the root node_modules. pnpm keeps
// dependencies per workspace, so link those dependencies into the throwaway
// copy too, redirecting @sector packages to the copied source (not the original).
// On the normal checkout all dependency folders already exist and this is a no-op.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { parseEnv } from "node:util";

const root = process.cwd();
const original = path.dirname(fs.realpathSync(path.join(root, "node_modules")));
// Mutation copies intentionally omit .env. Forward only its local database URL,
// so fixtures can use their isolated test DB without enabling provider credentials.
const originalEnv = path.join(original, ".env");
if (!process.env.DATABASE_URL && fs.existsSync(originalEnv)) {
  const connectionString = parseEnv(fs.readFileSync(originalEnv, "utf8")).DATABASE_URL;
  if (connectionString) process.env.DATABASE_URL = connectionString;
}
const workspaces = new Map();
for (const group of ["apps", "packages", "services"]) {
  for (const name of fs.readdirSync(path.join(root, group))) {
    const folder = path.join(root, group, name);
    const manifest = path.join(folder, "package.json");
    if (fs.existsSync(manifest)) workspaces.set(JSON.parse(fs.readFileSync(manifest, "utf8")).name, folder);
  }
}
for (const folder of workspaces.values()) {
  const target = path.join(folder, "node_modules");
  if (fs.existsSync(target)) continue;
  const source = path.join(original, path.relative(root, folder), "node_modules");
  if (!fs.existsSync(source)) continue;
  fs.mkdirSync(target, { recursive: true });
  for (const name of fs.readdirSync(source)) {
    if (name.startsWith("@")) {
      fs.mkdirSync(path.join(target, name), { recursive: true });
      for (const dependency of fs.readdirSync(path.join(source, name))) {
        fs.symlinkSync(workspaces.get(`${name}/${dependency}`) ?? path.join(source, name, dependency), path.join(target, name, dependency), "junction");
      }
    } else {
      fs.symlinkSync(path.join(source, name), path.join(target, name), fs.statSync(path.join(source, name)).isDirectory() ? "junction" : "file");
    }
  }
}
const [workspace, ...args] = process.argv.slice(2);
const tests = args.filter((argument) => argument !== "--typecheck");
if (!workspace || !tests.length) throw new Error("Usage: node verify/run-check.mjs <workspace path> <test files...>");
const cwd = path.resolve(root, workspace);
if (![...workspaces.values()].includes(cwd)) throw new Error("Unknown workspace");
const require = createRequire(path.join(cwd, "package.json"));
if (args.includes("--typecheck")) {
  const compiler = path.join(path.dirname(require.resolve("typescript/package.json")), "bin/tsc");
  const checked = spawnSync(process.execPath, [compiler, "--noEmit", "-p", path.join(cwd, "tsconfig.json")], { cwd, stdio: "inherit" });
  if (checked.error) throw checked.error;
  if (checked.status !== 0) process.exit(checked.status ?? 1);
}
const vitest = path.join(path.dirname(require.resolve("vitest/package.json")), "vitest.mjs");
const result = spawnSync(process.execPath, [vitest, "run", ...tests], { cwd, stdio: "inherit" });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
