import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { pool, rawDb, schema } from "@sector/db";
import type { LlmProvider } from "@sector/ai";
import { buildApp } from "../src/app.js";
import { MAX_CHANGES } from "../src/routes/write.js";
import { parseFacts, styleLines } from "../src/lib/drafting.js";

// A fake LLM: for the facts step it returns JSON built from the placeholders it was given,
// for drafts and changes it echoes a placeholder, like a real model told to use them.
const prompts: string[] = []; const systems: string[] = [];
const fake: LlmProvider = {
  async complete({ prompt, system, schema: wantsJson }) {
    prompts.push(prompt); systems.push(system);
    const tok = prompt.match(/\[BENEFICIARY_\d+\]/)?.[0] ?? "the team";
    if (wantsJson) return { text: JSON.stringify({ topic: "Eye camp at the school", facts: [`${tok} came to the eye camp`, "64 people were checked"], question: prompt.includes("when?") ? "When was the camp?" : null }), model: "fake-model" };
    if (prompt.includes("Change requested")) return { text: `Shorter: ${tok} joined us.`, model: "fake-model" };
    return { text: `${tok} came to our eye camp, where 64 people were checked.`, model: "fake-model" };
  },
};

let app: FastifyInstance;
const call = (cookie: string, method: "GET" | "POST", url: string, payload?: unknown) => app.inject({ method, url, headers: { cookie }, payload: payload as never });
async function signup(name: string, email: string, plan = "growth") {
  const r = await app.inject({ method: "POST", url: "/auth/signup", payload: { acceptTerms: true, organizationName: name, name: "O", email, password: "long-enough-password" } });
  await rawDb.update(schema.organizations).set({ plan }).where(eq(schema.organizations.id, r.json().organizationId));
  const c = r.cookies.find((x) => x.name === "sector_session")!; return { cookie: `${c.name}=${c.value}`, organizationId: r.json().organizationId as string };
}
const postsUsed = (organizationId: string) => rawDb.select().from(schema.contentAssets).where(eq(schema.contentAssets.organizationId, organizationId)).then((r) => r.length);

beforeAll(async () => { app = await buildApp({ llmProvider: fake }); await app.ready(); });
afterAll(async () => { await pool.query("TRUNCATE organizations, users, memberships, organization_profiles, sessions, security_event_log CASCADE"); await app.close(); await pool.end(); });

describe("drafting helpers (pure)", () => {
  it("adds language and channel lines only when asked, and channels only for posts", () => {
    expect(styleLines("social_post", {})).toEqual([]);
    expect(styleLines("social_post", { language: "en" })).toEqual([]);
    expect(styleLines("social_post", { channel: "instagram", language: "te" }).join(" ")).toMatch(/Instagram[\s\S]*Telugu/);
    expect(styleLines("email_campaign", { channel: "instagram" })).toEqual([]);
  });
  it("validates the facts reply before use", () => {
    expect(parseFacts(JSON.stringify({ topic: "Camp", facts: [" a ", "", 3, "b"], question: "" }))).toEqual({ topic: "Camp", facts: ["a", "b"], question: null });
    expect(() => parseFacts("not json")).toThrow();
    expect(() => parseFacts(JSON.stringify({ facts: ["a"] }))).toThrow();
  });
});

describe("Write", () => {
  let A: Awaited<ReturnType<typeof signup>>; let B: Awaited<ReturnType<typeof signup>>; let draftId: string; let revision: number;

  it("reads facts without sending names and without using a draft", async () => {
    A = await signup("Hope NGO", "a@write.org"); B = await signup("Other NGO", "b@write.org");
    prompts.length = 0;
    const r = await call(A.cookie, "POST", "/write/facts", { message: "Asha Devi came to our eye camp on Saturday. 64 people were checked.", kind: "story", beneficiaries: ["Asha Devi"] });
    expect(r.statusCode).toBe(200);
    expect(r.json().facts[0]).toBe("Asha Devi came to the eye camp");   // restored for the person
    expect(prompts.join("\n")).not.toMatch(/Asha/);                     // never reached the provider
    expect(await postsUsed(A.organizationId)).toBe(0);
  });

  it("asks one question when a fact is missing, and keeps it in the history", async () => {
    const r = await call(A.cookie, "POST", "/write/facts", { message: "We held a camp, but when?", kind: "post" });
    expect(r.json().question).toBe("When was the camp?");
    const h = (await call(A.cookie, "GET", "/write/history")).json();
    expect(h.messages.some((m: { role: string; text: string }) => m.role === "assistant" && m.text === "When was the camp?")).toBe(true);
  });

  it("a story needs the people named or an explicit 'nobody'", async () => {
    const r = await call(A.cookie, "POST", "/write/draft", { kind: "story", topic: "Eye camp", facts: ["64 people were checked"] });
    expect(r.statusCode).toBe(400); expect(r.json().error).toBe("beneficiary_declaration_required");
  });

  it("writes a draft in the chosen language and channel, using one draft", async () => {
    systems.length = 0; prompts.length = 0;
    const r = await call(A.cookie, "POST", "/write/draft", { kind: "post", topic: "Eye camp", facts: ["Asha Devi came to the eye camp", "64 people were checked"], beneficiaries: ["Asha Devi"], language: "te", channel: "instagram" });
    expect(r.statusCode).toBe(201);
    const { draft, changesLeft } = r.json();
    draftId = draft.id; revision = draft.revision;
    expect(draft.body).toContain("Asha Devi"); expect(draft.kind).toBe("social_post"); expect(changesLeft).toBe(MAX_CHANGES);
    expect(systems.at(-1)).toMatch(/Telugu/); expect(systems.at(-1)).toMatch(/Instagram/);
    expect(prompts.join("\n")).not.toMatch(/Asha/);
    expect(await postsUsed(A.organizationId)).toBe(1);
  });

  it("a change saves a new version, masks names and uses no draft", async () => {
    prompts.length = 0;
    const r = await call(A.cookie, "POST", `/write/${draftId}/revise`, { instruction: "Make it shorter for Asha Devi's family", revision });
    expect(r.statusCode).toBe(200);
    expect(r.json().draft.revision).toBe(revision + 1); expect(r.json().draft.body).toBe("Shorter: Asha Devi joined us.");
    expect(r.json().changesLeft).toBe(MAX_CHANGES - 1);
    expect(prompts.join("\n")).not.toMatch(/Asha/);
    expect(await postsUsed(A.organizationId)).toBe(1);
    revision += 1;
  });

  it("refuses a change to an out-of-date version", async () => {
    const r = await call(A.cookie, "POST", `/write/${draftId}/revise`, { instruction: "Warmer", revision: revision - 1 });
    expect(r.statusCode).toBe(409);
  });

  it("another organization can't see or change the draft", async () => {
    expect((await call(B.cookie, "POST", `/write/${draftId}/revise`, { instruction: "Warmer", revision })).statusCode).toBe(404);
    const h = (await call(B.cookie, "GET", "/write/history")).json();
    expect(h.messages).toEqual([]); expect(h.drafts).toEqual([]);
  });

  it(`stops after ${MAX_CHANGES} changes on one draft`, async () => {
    for (let i = 1; i < MAX_CHANGES; i++) {
      const r = await call(A.cookie, "POST", `/write/${draftId}/revise`, { instruction: `Change ${i}`, revision });
      expect(r.statusCode).toBe(200); revision = r.json().draft.revision;
    }
    const r = await call(A.cookie, "POST", `/write/${draftId}/revise`, { instruction: "One more", revision });
    expect(r.statusCode).toBe(429); expect(r.json().error).toBe("change_limit_reached");
  });

  it("an approved draft can't be changed here", async () => {
    const d = (await call(A.cookie, "POST", "/write/draft", { kind: "post", topic: "Camp", facts: ["64 people were checked"], noBeneficiaryIdentified: true })).json().draft;
    expect((await call(A.cookie, "POST", `/content/${d.id}/approve`, { revision: d.revision })).statusCode).toBe(200);
    expect((await call(A.cookie, "POST", `/write/${d.id}/revise`, { instruction: "Warmer", revision: d.revision })).statusCode).toBe(409);
  });

  it("Starter has no Write", async () => {
    const S = await signup("Starter NGO", "s@write.org", "starter");
    expect((await call(S.cookie, "POST", "/write/facts", { message: "We held a camp", kind: "post" })).statusCode).toBe(403);
    expect((await call(S.cookie, "GET", "/write/history")).statusCode).toBe(403);
  });
});
