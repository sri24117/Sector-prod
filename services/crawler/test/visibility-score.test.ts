import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { runAudit } from "../src/audit.js";
import { createGuardedAgent } from "@sector/shared/net-guard";
import { VISIBILITY_CHECK_IDS, VISIBILITY_SCORE_MODEL, VISIBILITY_WEIGHTS, visibilityScore } from "@sector/shared/visibility-score";

// One score scale (docs/specs/backend.md B4): the free audit's score must be exactly
// the shared visibility score, which the full report also shows as its headline.
const local = { dispatcher: createGuardedAgent({ allowPrivate: true }), allowUrl: async () => true };
const page = `<html><head><script type="application/ld+json">{"@context":"https://schema.org","@type":"NGO","name":"Asha"}</script></head>
<body><h1>Asha Foundation</h1><h2>What we do</h2><p>We have helped 12,000 children learn to read since 2010.</p></body></html>`;

let server: Server; let base: string;
beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === "/") return void res.writeHead(200, { "content-type": "text/html" }).end(page);
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe("shared visibility score", () => {
  it("weights cover the 7 checks and sum to 100", () => {
    expect(VISIBILITY_CHECK_IDS).toHaveLength(7);
    expect(Object.values(VISIBILITY_WEIGHTS).reduce((a, b) => a + b, 0)).toBe(100);
  });

  it("ignores unknown or duplicated check ids", () => {
    expect(visibilityScore([{ checkId: "schema", passed: true }, { checkId: "schema", passed: true }, { checkId: "made_up", passed: true }])).toBe(20);
  });

  it("the free audit reports the shared score, its model id and the shared weights", async () => {
    const result = await runAudit(`${base}/`, local);
    expect(result.scoreModel).toBe(VISIBILITY_SCORE_MODEL);
    expect(result.score).toBe(visibilityScore(result.checks));
    for (const c of result.checks) expect(c.weight).toBe(VISIBILITY_WEIGHTS[c.checkId]);
    expect(result.checks.map((c) => c.checkId).sort()).toEqual([...VISIBILITY_CHECK_IDS].sort());
  });
});
