import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { test } from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/lib/write-thread.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } });
const { splitNames, threadFromHistory } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

const msg = (id, role, kind, text, contentAssetId = null) => ({ id, role, kind, text, contentAssetId, createdAt: "2026-12-20T10:00:00Z" });
const asset = { id: "d1", kind: "social_post", title: "Eye camp", body: "v3 text", status: "draft", beneficiaryRefs: [], facts: ["64 people checked"], revision: 3 };

test("names are split on commas, trimmed, deduplicated and capped", () => {
  assert.deepEqual(splitNames(" Asha Devi , Ravi,, Asha Devi, x"), ["Asha Devi", "Ravi"]);
  assert.equal(splitNames(Array.from({ length: 12 }, (_, i) => `Name${i}`).join(",")).length, 10);
});

test("history shows each draft once, at its latest version, after its last change", () => {
  const items = threadFromHistory([
    msg("1", "user", "message", "We held an eye camp"),
    msg("2", "assistant", "message", "v1 text", "d1"),
    msg("3", "user", "change", "Make it shorter", "d1"),
    msg("4", "assistant", "change", "v2 text", "d1"),
    msg("5", "user", "change", "In Telugu", "d1"),
    msg("6", "assistant", "change", "v3 text", "d1"),
  ], [asset], 10);
  assert.deepEqual(items.map((i) => i.type), ["user", "user", "user", "draft"]);
  assert.equal(items.at(-1).asset.body, "v3 text");
  assert.equal(items.at(-1).changesLeft, 8);
});

test("a question without a draft shows as Claude's message; a deleted draft is skipped", () => {
  const items = threadFromHistory([msg("1", "user", "message", "Camp"), msg("2", "assistant", "message", "How many people came?"), msg("3", "assistant", "message", "gone", "missing")], [], 10);
  assert.deepEqual(items, [{ type: "user", text: "Camp" }, { type: "question", text: "How many people came?" }]);
});
