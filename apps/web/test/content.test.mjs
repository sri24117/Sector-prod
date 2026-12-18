import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { test } from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/lib/content.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } });
const { contentReviewQueue, missingContentConsent } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
const asset = { id: "newest", kind: "social_post", title: "Update", body: "Facts", facts: ["Register"], beneficiaryRefs: ["Asha Devi"], revision: 1, status: "draft", model: "manual" };
const consent = { id: "permission", subjectName: "  ASHA   Devi ", scope: "story", revokedAt: null, evidenceNote: "Signed permission" };

test("review queue uses the workspace snapshot, oldest first, without mutating it", () => {
  const assets = [asset, { ...asset, id: "approved", status: "approved" }, { ...asset, id: "older", model: "configured-llm-model" }, { ...asset, id: "oldest", model: "demo-seed" }];
  const before = structuredClone(assets);
  const queue = contentReviewQueue(assets, [consent]);
  assert.deepEqual(queue.map((item) => item.id), ["oldest", "older", "newest"]);
  assert.deepEqual(queue.map((item) => item.aiGenerated), [false, true, false]);
  assert.deepEqual(queue.map((item) => item.missingConsentFor), [[], [], []]);
  assert.deepEqual(assets, before);
});
test("review hints distinguish active story and quote consent and update after revocation", () => {
  assert.deepEqual(missingContentConsent(asset, [consent]), []);
  assert.deepEqual(missingContentConsent(asset, [{ ...consent, revokedAt: "2026-12-18T00:00:00Z" }]), ["Asha Devi"]);
  assert.deepEqual(missingContentConsent({ ...asset, kind: "quote" }, [consent]), ["Asha Devi"]);
  assert.deepEqual(missingContentConsent({ ...asset, kind: "quote" }, [{ ...consent, scope: "quote" }]), []);
  assert.deepEqual(missingContentConsent({ ...asset, kind: "quote" }, [{ ...consent, scope: "all" }]), []);
  assert.deepEqual(missingContentConsent({ ...asset, kind: "case_study" }, [{ ...consent, scope: "photo" }]), ["Asha Devi"]);
});
test("empty workspaces and drafts without identified beneficiaries need no consent hint", () => {
  assert.deepEqual(contentReviewQueue([], []), []);
  assert.deepEqual(missingContentConsent(undefined, []), []);
  assert.deepEqual(missingContentConsent({ ...asset, beneficiaryRefs: [] }, []), []);
  assert.deepEqual(contentReviewQueue([asset], [])[0].missingConsentFor, ["Asha Devi"]);
});
