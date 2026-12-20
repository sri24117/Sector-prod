import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { pool, rawDb, schema, scopedDb } from "@sector/db";
import { anthropicProvider, openAiImages, PictureRefusedError, type CompletionInput } from "@sector/ai";
import { placePhotos } from "../src/content/studio-ai.js";
import { emptySlide, slideHtml, type Slide } from "@sector/shared/studio";

// Design studio: plan and role gates, photo consent, what reaches each AI provider, limits, approval, tenant isolation.
const enqueue = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => undefined));
vi.mock("../src/lib/report-queue.js", async (original) => ({ ...(await original<object>()), enqueueReportJob: enqueue }));
const { buildApp } = await import("../src/app.js");

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 1)]);

const asked: CompletionInput[] = [], pictured: string[] = [];
let reply: () => string, paint: () => Promise<{ image: Buffer; model: string }>;
const slide = (over: Partial<Slide> = {}): Slide => ({ ...emptySlide(), headline: "A headline", ...over });
const goodReply = () => JSON.stringify({ title: "Reading rooms", caption: "[BENEFICIARY_1] now leads the reading room.", slides: [
  { layout: "picture", headline: "Meet [BENEFICIARY_1]", body: "", figure: "", pictureIdea: "A shelf of books" },
  { layout: "number", headline: "children read every week", body: "", figure: "120", pictureIdea: "" },
] });

let app: FastifyInstance; let n = 0;
async function org(plan = "pro") {
  const res = await app.inject({ method: "POST", url: "/auth/signup", remoteAddress: `192.0.2.${++n}`, payload: { acceptTerms: true, organizationName: `Studio ${n}`, name: "Owner", email: `studio${n}@example.org`, password: "long-enough-password", websiteUrl: `https://studio${n}.example.org` } });
  const c = res.cookies.find((x) => x.name === "sector_session")!, { organizationId: orgId, userId } = res.json() as { organizationId: string; userId: string };
  await rawDb.update(schema.organizations).set({ plan }).where(eq(schema.organizations.id, orgId));
  return { cookie: `${c.name}=${c.value}`, orgId, userId, ip: `198.51.100.${n}` };
}
type Org = Awaited<ReturnType<typeof org>>;
const call = (o: Org, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: unknown) => app.inject({ method, url, remoteAddress: o.ip, headers: { cookie: o.cookie }, payload: payload as never });
const upload = async (o: Org, over: object = {}) => (await call(o, "POST", "/studio/files", { kind: "photo", name: "class.png", data: PNG.toString("base64"), noPeople: true, ...over }));
const consent = (o: Org, subjectName: string, scope = "photo") => rawDb.insert(schema.consentRecords).values({ organizationId: o.orgId, subjectName, scope }).returning().then((r) => r[0]!);
const create = (o: Org, over: object = {}) => call(o, "POST", "/studio/designs", { format: "poster", mode: "blank", message: "Our reading room opens", noPeople: true, ...over });
const workspace = async (o: Org) => (await call(o, "GET", "/studio")).json();

beforeAll(async () => {
  app = await buildApp({
    llmProvider: { async complete(input) { asked.push(input); return { text: reply(), model: "fake-model" }; } },
    imageProvider: { async create(prompt) { pictured.push(prompt); return paint(); } },
  });
  await app.ready();
});
beforeEach(() => { asked.length = 0; pictured.length = 0; enqueue.mockClear(); reply = goodReply; paint = async () => ({ image: JPEG, model: "fake-image" }); vi.unstubAllEnvs(); });
afterAll(async () => {
  await pool.query("TRUNCATE organizations, users, memberships, organization_profiles, sessions, security_event_log, funnel_events CASCADE");
  await app.close(); await pool.end();
});

describe("access", () => {
  it("needs a session, the Pro plan, and an owner or staff role to change anything", async () => {
    expect((await app.inject({ method: "GET", url: "/studio" })).statusCode).toBe(401);
    expect((await call(await org("growth"), "GET", "/studio")).statusCode).toBe(403);
    const o = await org();
    await rawDb.update(schema.memberships).set({ role: "viewer" }).where(eq(schema.memberships.userId, o.userId));
    expect((await call(o, "GET", "/studio")).statusCode).toBe(200);
    for (const res of [await upload(o), await create(o), await call(o, "POST", "/studio/pictures", { idea: "A row of trees" }), await call(o, "PUT", "/studio/brand", {})]) expect(res.statusCode).toBe(403);
    expect(pictured).toEqual([]);
  });

  it("CROSS-TENANT: files and designs of another organization can't be seen, used, changed or removed", async () => {
    const a = await org(), b = await org();
    const photo = (await upload(a)).json().id as string, logo = (await upload(a, { kind: "logo" })).json().id as string, design = (await create(a, { photoIds: [photo] })).json().id as string;
    expect(await workspace(b)).toMatchObject({ files: [], designs: [] });
    expect((await call(b, "GET", `/studio/files/${photo}`)).statusCode).toBe(404);
    expect((await call(b, "DELETE", `/studio/files/${photo}`)).statusCode).toBe(404);
    expect((await create(b, { photoIds: [photo] })).statusCode).toBe(400);
    expect((await call(b, "PUT", "/studio/brand", { voice: "Plain and warm words", primary: "#112233", accent: "#445566", logoId: logo })).statusCode).toBe(400);
    expect((await call(b, "PATCH", `/studio/designs/${design}`, { revision: 1, title: "Mine now", caption: "Changed", slides: [slide()] })).statusCode).toBe(404);
    expect((await call(b, "POST", `/studio/designs/${design}/approve`, { revision: 1 })).statusCode).toBe(404);
    const own = (await create(b)).json().id as string;
    expect((await call(b, "PATCH", `/studio/designs/${own}`, { revision: 1, title: "Borrowed photo", caption: "Changed", slides: [slide({ layout: "picture", pictureId: photo })] })).statusCode).toBe(400);
    expect((await workspace(a)).designs[0]).toMatchObject({ id: design, revision: 1, title: "Our reading room opens" });
  });
});

describe("brand files", () => {
  it("stores Starter brand memory privately without enabling the design studio", async () => {
    const team = await org("starter"), other = await org("starter");
    const logo = await upload(team, { kind: "logo" });
    expect(logo.statusCode).toBe(201);
    const brand = { voice: "Use short sentences.", designNotes: "Use a serif heading.", primary: "#112233", accent: "#445566", logoId: logo.json().id };
    expect((await call(team, "PUT", "/studio/brand", brand)).statusCode).toBe(200);
    const memory = (await call(team, "GET", "/storage/brand")).json();
    expect(memory.brand).toMatchObject(brand);
    expect(memory.files.map((f: { id: string }) => f.id)).toEqual([brand.logoId]);
    expect((await call(other, "GET", "/storage/brand")).json().files).toEqual([]);
    expect((await call(team, "GET", "/studio")).statusCode).toBe(403);
  });

  it("accepts real pictures and guides by content, and refuses disguised files", async () => {
    const o = await org(), svg = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>").toString("base64");
    expect((await upload(o, { kind: "logo", data: svg })).statusCode).toBe(400);
    expect((await upload(o, { kind: "guide", name: "guide.pdf" })).statusCode).toBe(400); // a PNG
    expect((await upload(o, { kind: "guide", name: "guide.pdf", data: Buffer.from("%PDF-1.7 test").toString("base64") })).json()).toMatchObject({ mime: "application/pdf" });
    const ok = await upload(o);
    expect(ok.statusCode).toBe(201);
    expect(ok.json()).not.toHaveProperty("data");
    const file = await call(o, "GET", `/studio/files/${ok.json().id}`);
    expect(file.headers).toMatchObject({ "content-type": "image/png", "cache-control": "private, no-store", "x-content-type-options": "nosniff" });
    expect(file.rawPayload.equals(PNG)).toBe(true);
  });

  it("saves the brand, and saving only the voice elsewhere keeps the colours and logo", async () => {
    const o = await org(), logoId = (await upload(o, { kind: "logo" })).json().id as string;
    expect((await call(o, "PUT", "/studio/brand", { voice: "Plain and warm words", primary: "#112233", accent: "#ddaa00", logoId })).statusCode).toBe(200);
    expect((await call(o, "PUT", "/brand-kit", { voice: "Short, hopeful sentences" })).statusCode).toBe(200);
    expect((await workspace(o)).brand).toMatchObject({ voice: "Short, hopeful sentences", primary: "#112233", accent: "#ddaa00", logoId });
    expect((await call(o, "DELETE", `/studio/files/${logoId}`)).statusCode).toBe(204);
    expect((await workspace(o)).brand.logoId).toBeNull();
  });

  it("reads a guide only after the personal-details check, and only suggests", async () => {
    const o = await org(), id = (await upload(o, { kind: "guide", name: "guide.pdf", data: Buffer.from("%PDF-1.7 test").toString("base64") })).json().id as string;
    expect((await call(o, "POST", `/studio/files/${id}/read`, {})).statusCode).toBe(400);
    expect(asked).toEqual([]);
    reply = () => JSON.stringify({ voice: "Warm and direct.", primary: "#AA0011", accent: "gold" });
    expect((await call(o, "POST", `/studio/files/${id}/read`, { noPersonalDetails: true })).json()).toEqual({ voice: "Warm and direct.", primary: "#aa0011", accent: null });
    expect(asked[0]!.pdf).toBeTruthy();
    expect((await workspace(o)).brand.voice).toBe("");
  });
});

describe("AI drafts", () => {
  it("masks every name, sends no photo, and places the chosen photo", async () => {
    const o = await org(); await consent(o, "Asha Devi", "all");
    const photo = await upload(o, { name: "Asha Devi class.png", people: ["Asha Devi"], noPeople: undefined });
    const res = await create(o, { mode: "ai", format: "carousel", message: "Asha Devi leads our reading room", facts: ["Asha started in June", "120 children read every week"], people: ["Asha Devi"], noPeople: undefined, photoIds: [photo.json().id] });
    expect(res.statusCode).toBe(201);
    const sent = JSON.stringify(asked);
    expect(sent).not.toMatch(/asha|devi/i);
    expect(sent).not.toContain(PNG.toString("base64").slice(0, 40));
    const [design] = (await workspace(o)).designs;
    expect(design).toMatchObject({ status: "draft", aiDrafted: true, caption: "Asha Devi now leads the reading room.", missingConsentFor: [] });
    expect(design.slides[0]).toMatchObject({ layout: "picture", headline: "Meet Asha Devi", pictureId: photo.json().id });
  });

  it("saves nothing and uses no allowance when the reply is unusable", async () => {
    const o = await org(); reply = () => "{not json";
    expect((await create(o, { mode: "ai", facts: ["120 children"] })).statusCode).toBe(502);
    expect(await workspace(o)).toMatchObject({ designs: [], posts: { used: 0 } });
    expect((await create(o, { mode: "ai", facts: [] })).statusCode).toBe(400);
  });

  it("stops at the plan's monthly posts before calling the provider", async () => {
    const o = await org();
    await rawDb.insert(schema.contentAssets).values(Array.from({ length: 40 }, () => ({ organizationId: o.orgId, kind: "social_post", title: "t", body: "b", createdBy: o.userId })));
    expect((await create(o, { mode: "ai", facts: ["120 children"] })).statusCode).toBe(429);
    expect(asked).toEqual([]);
  });

  it("puts photos on picture slides first and never on a number slide", () => {
    const placed = placePhotos([slide(), slide({ layout: "number" }), slide({ layout: "picture" })], ["p1", "p2", "p3"]);
    expect(placed.map((s) => s.pictureId)).toEqual(["p2", null, "p1"]);
  });
});

describe("AI pictures", () => {
  it("sends only a description, refuses names, and counts each picture even after removal", async () => {
    vi.stubEnv("STUDIO_AI_PICTURES_PER_MONTH", "1");
    const o = await org(); await consent(o, "Asha Devi");
    expect((await call(o, "POST", "/studio/pictures", { idea: "Asha reading under a tree" })).statusCode).toBe(400);
    expect(pictured).toEqual([]);
    const made = await call(o, "POST", "/studio/pictures", { idea: "A banyan tree at sunrise" });
    expect(made.statusCode).toBe(201);
    expect(made.json()).toMatchObject({ kind: "ai_picture", people: [] });
    expect(pictured[0]).toMatch(/banyan tree[\s\S]*Do not show people/);
    expect((await call(o, "DELETE", `/studio/files/${made.json().id}`)).statusCode).toBe(204);
    expect((await call(o, "POST", "/studio/pictures", { idea: "A river at dusk" })).statusCode).toBe(429);
    expect(pictured).toHaveLength(1);
  });

  it("gives the picture back when the provider fails or declines", async () => {
    vi.stubEnv("STUDIO_AI_PICTURES_PER_MONTH", "1");
    const o = await org();
    paint = async () => { throw new Error("timeout"); };
    expect((await call(o, "POST", "/studio/pictures", { idea: "A river at dusk" })).statusCode).toBe(502);
    paint = async () => { throw new PictureRefusedError(); };
    expect((await call(o, "POST", "/studio/pictures", { idea: "A river at dusk" })).statusCode).toBe(422);
    expect(await workspace(o)).toMatchObject({ files: [], ai: { picturesUsed: 0 } });
  });
});

describe("review and export", () => {
  it("CONSENT: a photo of someone needs their photo consent to be used, exported and downloaded", async () => {
    const o = await org(), photo = (await upload(o, { people: ["Asha Devi"], noPeople: undefined })).json().id as string;
    expect((await upload(o, { noPeople: undefined })).statusCode).toBe(400);
    expect((await create(o, { photoIds: [photo] })).statusCode).toBe(409);
    await consent(o, "Asha Devi", "story"); // the wrong permission
    expect((await create(o, { photoIds: [photo] })).statusCode).toBe(409);
    const given = await consent(o, "Asha Devi", "photo");
    const { id, assetId } = (await create(o, { photoIds: [photo] })).json() as { id: string; assetId: string };
    expect((await call(o, "POST", `/studio/designs/${id}/approve`, { revision: 1 })).statusCode).toBe(200);
    await call(o, "POST", "/calendar", { contentAssetId: assetId, date: "2027-01-05", channel: "instagram", objective: "Share the news", assignee: "Ravi" });
    expect((await call(o, "GET", "/calendar")).json()[0]).toMatchObject({ designId: id, status: "ready_to_post" });
    expect((await call(o, "POST", "/media/jobs", { assetId, format: "png" })).statusCode).toBe(202);
    await rawDb.update(schema.consentRecords).set({ revokedAt: new Date() }).where(eq(schema.consentRecords.id, given.id));
    expect((await call(o, "POST", "/media/jobs", { assetId, format: "png" })).statusCode).toBe(409);
    expect((await call(o, "GET", "/calendar")).json()[0]).toMatchObject({ status: "consent_required" });
    expect((await workspace(o)).designs[0].missingConsentFor).toEqual(["Asha Devi"]);
  });

  it("approval freezes the brand, editing undoes approval, and only the studio can approve a design", async () => {
    const o = await org(), { id, assetId } = (await create(o, { format: "carousel" })).json() as { id: string; assetId: string };
    expect((await call(o, "POST", `/content/${assetId}/approve`, {})).json()).toMatchObject({ error: "approve_in_studio" });
    expect((await call(o, "POST", `/studio/designs/${id}/approve`, { revision: 1 })).json().message).toMatch(/Slide 2 needs a headline/);
    const edit = (revision: number, slides: Slide[]) => call(o, "PATCH", `/studio/designs/${id}`, { revision, title: "Reading room", caption: "Come and read", slides });
    expect((await edit(1, [slide(), slide({ headline: "x".repeat(81) })])).json()).toMatchObject({ revision: 2 });
    expect((await call(o, "POST", `/studio/designs/${id}/approve`, { revision: 2 })).json().message).toMatch(/too much text/);
    expect((await edit(1, [slide(), slide()])).statusCode).toBe(409); // stale
    await edit(2, [slide(), slide()]);
    await call(o, "PUT", "/studio/brand", { voice: "Plain and warm words", primary: "#112233", accent: "#ddaa00", logoId: null });
    expect((await call(o, "POST", `/studio/designs/${id}/approve`, { revision: 3 })).statusCode).toBe(200);
    await call(o, "PUT", "/studio/brand", { voice: "Plain and warm words", primary: "#aa0000", accent: "#ddaa00", logoId: null });
    expect((await workspace(o)).designs[0]).toMatchObject({ status: "approved", approvedBrand: { primary: "#112233" } });
    expect((await call(o, "POST", "/media/jobs", { assetId, format: "mp4" })).statusCode).toBe(400);
    expect((await call(o, "POST", "/media/jobs", { assetId, format: "png" })).json()).toMatchObject({ pages: 2 });
    await edit(3, [slide(), slide({ headline: "New" })]);
    expect((await workspace(o)).designs[0]).toMatchObject({ status: "draft", approvedBrand: null });
    expect((await call(o, "POST", "/media/jobs", { assetId, format: "png" })).statusCode).toBe(409);
  });

  it("won't remove a picture a design uses", async () => {
    const o = await org(), photo = (await upload(o)).json().id as string;
    await create(o, { photoIds: [photo] });
    expect((await call(o, "DELETE", `/studio/files/${photo}`)).statusCode).toBe(409);
    expect((await scopedDb(o.orgId).brandFiles.get(photo))?.data).toBeTruthy();
  });
});

describe("providers and template", () => {
  it("asks Claude for the schema and OpenAI for one picture", async () => {
    const bodies: Record<string, any>[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: { body: string }) => {
      bodies.push(JSON.parse(init.body));
      return new Response(JSON.stringify(url.includes("anthropic") ? { content: [{ type: "text", text: "{}" }], model: "m" } : { data: [{ b64_json: JPEG.toString("base64") }] }));
    }));
    try {
      await anthropicProvider("k", "m").complete({ system: "s", prompt: "p", schema: { type: "object" }, pdf: "JVBERg==" });
      expect(bodies[0]).toMatchObject({ output_config: { format: { type: "json_schema", schema: { type: "object" } } }, messages: [{ content: [{ type: "document", source: { media_type: "application/pdf" } }, { type: "text", text: "p" }] }] });
      expect((await openAiImages("k", "img").create("trees")).image.equals(JPEG)).toBe(true);
      expect(bodies[1]).toMatchObject({ model: "img", prompt: "trees", n: 1, size: "1024x1536", output_format: "jpeg" });
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ content: [{ type: "text", text: "{\"a\":" }], stop_reason: "max_tokens" }))));
      await expect(anthropicProvider("k", "m").complete({ system: "s", prompt: "p", schema: {} })).rejects.toThrow(/stopped early/);
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { code: "moderation_blocked" } }), { status: 400 })));
      await expect(openAiImages("k", "img").create("x")).rejects.toThrow(PictureRefusedError);
    } finally { vi.unstubAllGlobals(); }
  });

  it("escapes text and ignores colours and pictures that aren't plain values", () => {
    const html = slideHtml({ format: "poster", index: 0, total: 1, slide: slide({ layout: "picture", headline: "<script>alert(1)</script>" }), look: { name: "A&B", primary: "red;}</style>", accent: "#ffffff", logoId: null }, picture: "https://evil.example/x.png", logo: 'data:image/png;base64,"><script>' });
    expect(html).not.toMatch(/<script|evil\.example|red;/);
    expect(html).toContain("&lt;script&gt;");
  });
});
