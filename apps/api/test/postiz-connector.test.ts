import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { postizGateway } from "@sector/connectors";
let server: Server, base: string;
const writes: unknown[] = [];
let authorization: string | undefined;
beforeAll(async () => {
  server = createServer(async (req, res) => {
    authorization = req.headers.authorization;
    res.setHeader("content-type", "application/json");
    if (req.method === "GET") return res.end(JSON.stringify([{ id: "ch-1", name: "Demo page", identifier: "facebook", disabled: false }]));
    let body = ""; for await (const chunk of req) body += chunk; writes.push(JSON.parse(body));
    res.end(JSON.stringify([{ postId: "post-1", integration: "ch-1" }]));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/public/v1`;
});
afterAll(async () => { await new Promise<void>((resolve) => server.close(() => resolve())); });
describe("Postiz public API contract", () => {
  it("authenticates without Bearer, strips channel fields, and sends only drafts", async () => {
    const gateway = postizGateway(base), credentials = { apiKey: "test-secret-key" };
    const channels = await gateway.channels(credentials);
    const response = await gateway.draft(credentials, "Approved program update", channels);
    expect(authorization).toBe("test-secret-key");
    expect(writes[0]).toMatchObject({ type: "draft", shortLink: false, tags: [], posts: [{ integration: { id: "ch-1" }, value: [{ content: "Approved program update", image: [] }], settings: { __type: "facebook" } }] });
    expect(response).toEqual([{ postId: "post-1", integration: "ch-1" }]);
  });
  it("refuses unsupported media channels before sending", async () => {
    await expect(postizGateway(base).draft({ apiKey: "test-key" }, "text", [{ id: "ch-2", name: "Instagram", identifier: "instagram", disabled: false }])).rejects.toThrow("supported text channel");
    expect(writes).toHaveLength(1);
  });
});
