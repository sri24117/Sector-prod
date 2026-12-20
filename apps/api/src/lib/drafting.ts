import { scopedDb } from "@sector/db";
import { generate, type LlmProvider } from "@sector/ai";
import { pseudonymize, restore } from "../content/consent.js";
import { limitReachedMessage, planRequiredMessage } from "@sector/shared/plans";
import { entitlementsFor, loadPlanConfigs } from "./plan-config.js";

// The drafting rules shared by Posts & emails (/content/generate) and Write (/write/*):
// only the facts given, beneficiary names swapped for placeholders before any provider call,
// and every new draft counted against the month's allowance under the organization lock.

/** The monthly limit that a new draft of this kind counts against, from plan_configs. */
export async function allowanceFor(org: { plan: string; billingAnchorAt: Date | null } | null, kind: string) {
  const ent = await entitlementsFor(org);
  const email = kind === "email_campaign";
  const feature = email ? "email_campaigns" as const : "social_posts" as const;
  return {
    counter: email ? "email_campaigns" as const : "posts" as const,
    allowance: email ? ent.config.limits.emailCampaigns : ent.config.limits.socialPosts,
    since: ent.periodStart,
    denied: ent.features[feature] ? null : { error: "plan_required", message: planRequiredMessage(feature, await loadPlanConfigs()) },
    // Handoff section 3: never fail silently.
    reached: { error: "content_allowance_reached", message: limitReachedMessage(ent.periodEnd), resetsAt: ent.periodEnd.toISOString() },
  };
}

export const KINDS = ["case_study", "social_post", "quote", "email_campaign"] as const;
export type DraftKind = (typeof KINDS)[number];
export const LANGUAGES = { en: "English", te: "Telugu", hi: "Hindi" } as const;
export type Language = keyof typeof LANGUAGES;
export const CHANNELS = {
  instagram: "an Instagram caption: up to about 150 words, a strong first line, up to 5 relevant hashtags at the end",
  facebook: "a Facebook post: up to about 120 words, warm and plain, one clear ask",
  linkedin: "a LinkedIn post: up to about 200 words, professional, outcomes first, no more than 3 hashtags",
  whatsapp: "a WhatsApp message for supporters: up to about 80 words, friendly, no hashtags",
} as const;
export type Channel = keyof typeof CHANNELS;

export interface DraftStyle { language?: Language; channel?: Channel }

/** Story-type drafts need an explicit statement that nobody is identified, never a default. */
export function needsBeneficiaryDeclaration(kind: DraftKind, beneficiaries: string[], noBeneficiaryIdentified?: boolean): boolean {
  return beneficiaries.length === 0 && noBeneficiaryIdentified !== true && (kind === "case_study" || kind === "quote" || kind === "email_campaign");
}

/** Lines for the language and the channel. Empty when neither is set, so older callers get the same prompt. */
export function styleLines(kind: DraftKind, style: DraftStyle): string[] {
  const lines: string[] = [];
  if (style.channel && kind === "social_post") lines.push(`Write it as ${CHANNELS[style.channel]}.`);
  if (style.language && style.language !== "en") {
    lines.push(`Write in natural, everyday ${LANGUAGES[style.language]} as people in India speak and write it, not a word-for-word translation from English. Keep the placeholders such as [BENEFICIARY_1] exactly as they are.`);
  }
  return lines;
}

const FACTS_ONLY = "Use ONLY the facts provided. Do not invent statistics, quotes, names, places or outcomes. Refer to people only by the placeholders given (e.g. [BENEFICIARY_1]). If the facts are insufficient, say what is missing.";

export interface DraftInput {
  kind: DraftKind; topic: string; facts: string[]; beneficiaries: string[];
  organizationId: string; userId: string; style?: DraftStyle;
}
export type DraftOutcome =
  | { ok: true; asset: Awaited<ReturnType<ReturnType<typeof scopedDb>["contentAssets"]["create"]>> }
  | { ok: false; status: 403 | 429; body: Record<string, unknown> };

/** Writes one new draft and saves it within the month's allowance. Provider errors are thrown to the caller. */
export async function writeDraft(input: DraftInput, provider: LlmProvider): Promise<DraftOutcome> {
  const { kind, topic, facts, beneficiaries, style = {} } = input;
  const db = scopedDb(input.organizationId);
  const [org, kit] = await Promise.all([db.organization.get(), db.brandKit.get()]);
  // Avoid a provider call when already at the limit. createWithinAllowance rechecks
  // under the organization lock after generation, so concurrent requests cannot exceed it.
  const limit = await allowanceFor(org, kind);
  if (limit.denied) return { ok: false, status: 403, body: limit.denied };
  if ((await db.contentAssets.countSince(limit.since, limit.counter)) >= limit.allowance) return { ok: false, status: 429, body: limit.reached };
  const protect = (value: string) => pseudonymize(value, beneficiaries);
  const safe = { name: protect(org!.name).text, voice: protect(kit?.voice ?? "clear, warm, factual").text, topic: protect(topic).text, facts: facts.map((f) => protect(f).text) };
  const src = { text: [`Topic: ${safe.topic}`, "Facts:", ...safe.facts.map((f) => `- ${f}`)].join("\n"), map: protect("").map };
  const system = [
    `You write ${kind.replace("_", " ")} drafts for the NGO "${safe.name}".`,
    `Brand voice: ${safe.voice}.`,
    FACTS_ONLY,
    ...(kind === "email_campaign" ? ["This is an email to the NGO's supporters. The topic is its subject line: write the email body only, with a short opening line that works as preview text and one clear ask at the end."] : []),
    ...styleLines(kind, style),
    "Output the draft text only, no preamble.",
  ].join("\n");
  const out = await generate({ skillId: "content-creator-comms", organizationId: input.organizationId, system, prompt: src.text }, provider);
  const asset = await db.contentAssets.createWithinAllowance({ kind, title: topic.slice(0, 120), body: restore(out.text, src.map), beneficiaryRefs: beneficiaries, facts, status: "draft", createdBy: input.userId, model: out.model }, limit.allowance, limit.since);
  return asset ? { ok: true, asset } : { ok: false, status: 429, body: limit.reached };
}

/** Rewrites an existing draft to follow one change. Uses no draft from the allowance; the caller saves it as a new revision. */
export async function reviseText(
  input: { kind: DraftKind; body: string; facts: string[]; beneficiaries: string[]; instruction: string; organizationId: string; style?: DraftStyle },
  provider: LlmProvider,
): Promise<{ text: string; model: string }> {
  const db = scopedDb(input.organizationId);
  const [org, kit] = await Promise.all([db.organization.get(), db.brandKit.get()]);
  const protect = (value: string) => pseudonymize(value, input.beneficiaries).text;
  const map = pseudonymize("", input.beneficiaries).map;
  const system = [
    `You revise ${input.kind.replace("_", " ")} drafts for the NGO "${protect(org!.name)}".`,
    `Brand voice: ${protect(kit?.voice ?? "clear, warm, factual")}.`,
    FACTS_ONLY,
    "Apply the requested change to the current draft and keep everything else that still fits. A change can never add a fact that is not in the list.",
    ...styleLines(input.kind, input.style ?? {}),
    "Output the revised draft text only, no preamble.",
  ].join("\n");
  const prompt = ["Facts:", ...input.facts.map((f) => `- ${protect(f)}`), "", "Current draft:", protect(input.body), "", `Change requested: ${protect(input.instruction)}`].join("\n");
  const out = await generate({ skillId: "content-creator-comms", organizationId: input.organizationId, system, prompt }, provider);
  return { text: restore(out.text, map), model: out.model };
}

export interface FactsReply { topic: string; facts: string[]; question: string | null }
export const FACTS_SCHEMA = {
  type: "object", additionalProperties: false, required: ["topic", "facts", "question"],
  properties: {
    topic: { type: "string", description: "A short title for the draft, up to 12 words." },
    facts: { type: "array", items: { type: "string" }, description: "Each separate fact stated in the message, in the message's own words. Nothing added." },
    question: { type: ["string", "null"], description: "One short question when a fact the draft needs is missing (what, when, where, how many). Null when the facts are enough." },
  },
} as const;

/** Turns what the person typed into a topic and a list of facts. Uses no draft from the allowance. */
export async function extractFacts(
  input: { message: string; kind: DraftKind; beneficiaries: string[]; organizationId: string },
  provider: LlmProvider,
): Promise<FactsReply & { model: string }> {
  const { text: safeMessage, map } = pseudonymize(input.message, input.beneficiaries);
  const system = [
    `Someone at an NGO is telling you what happened so a ${input.kind.replace("_", " ")} can be drafted from it.`,
    "List the facts they stated, each as one short line, in their own words. Never add, guess or round anything.",
    "Refer to people only by the placeholders given (e.g. [BENEFICIARY_1]).",
    "Ask a question only when the draft could not be written without the answer.",
  ].join("\n");
  const out = await provider.complete({ system, prompt: safeMessage, maxTokens: 4000, schema: FACTS_SCHEMA as unknown as Record<string, unknown> });
  const parsed = parseFacts(out.text);
  return { topic: restore(parsed.topic, map), facts: parsed.facts.map((f) => restore(f, map)), question: parsed.question ? restore(parsed.question, map) : null, model: out.model };
}

/** Validates the provider's JSON before use; the schema is a request, not a guarantee. */
export function parseFacts(text: string): FactsReply {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error("facts reply was not JSON"); }
  const r = raw as Partial<FactsReply>;
  const facts = Array.isArray(r.facts) ? r.facts.filter((f): f is string => typeof f === "string").map((f) => f.trim()).filter(Boolean).slice(0, 20).map((f) => f.slice(0, 1000)) : [];
  const topic = typeof r.topic === "string" && r.topic.trim() ? r.topic.trim().slice(0, 300) : "";
  const question = typeof r.question === "string" && r.question.trim() ? r.question.trim().slice(0, 300) : null;
  if (!topic || topic.length < 3) throw new Error("facts reply had no topic");
  return { topic, facts, question };
}
