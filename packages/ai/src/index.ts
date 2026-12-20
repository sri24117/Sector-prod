// LLM call wrapper. Every call here is for generation/summarization/classification — never for a
// decision that must be deterministic (permissions, compliance facts, consent, money). CLAUDE.md §2.
//
// PROVIDER/MODEL CHOICE IS A HUMAN DECISION (docs/architecture/architecture.md §5), so nothing is
// hard-coded: set LLM_PROVIDER=anthropic, ANTHROPIC_API_KEY and LLM_MODEL. Unset => NotConfiguredError
// (callers return 501), never a silent fake.

export interface CompletionInput {
  system: string; prompt: string; maxTokens?: number;
  /** JSON Schema. The reply is then JSON in this shape; callers still validate it before use. */
  schema?: Record<string, unknown>;
  /** A PDF for the model to read, base64. */
  pdf?: string;
}
export interface LlmProvider {
  complete(input: CompletionInput): Promise<{ text: string; model: string }>;
}

export interface GenerationRequest {
  skillId: string; // matches a file in /skills
  organizationId: string;
  system: string;
  prompt: string;
}
export interface GenerationResult { text: string; model: string; skillId: string; }

export class NotConfiguredError extends Error {
  constructor() { super("No LLM provider is configured (set LLM_PROVIDER, ANTHROPIC_API_KEY, LLM_MODEL)."); this.name = "NotConfiguredError"; }
}

/** Current Claude models think before they write, and that counts towards the limit too. */
const DEFAULT_MAX_TOKENS = 8000;

export function anthropicProvider(apiKey: string, model: string): LlmProvider {
  return {
    async complete({ system, prompt, maxTokens, schema, pdf }) {
      const content = pdf ? [{ type: "document", source: { type: "base64", media_type: "application/pdf", data: pdf } }, { type: "text", text: prompt }] : prompt;
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model, max_tokens: maxTokens ?? DEFAULT_MAX_TOKENS, system, messages: [{ role: "user", content }], ...(schema ? { output_config: { format: { type: "json_schema", schema } } } : {}) }),
        signal: AbortSignal.timeout(120_000),
      });
      if (!res.ok) throw new Error(`LLM provider returned ${res.status}`); // body deliberately not echoed
      const data = (await res.json()) as { content?: { type: string; text?: string }[]; model?: string; stop_reason?: string };
      // A reply that was cut off or declined can look like a finished draft, so it is never returned.
      if (data.stop_reason === "max_tokens" || data.stop_reason === "refusal") throw new Error(`LLM provider stopped early: ${data.stop_reason}`);
      const text = (data.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
      if (!text) throw new Error("LLM provider returned no text");
      return { text, model: data.model ?? model };
    },
  };
}

export function providerFromEnv(env: NodeJS.ProcessEnv = process.env): LlmProvider {
  if (env.LLM_PROVIDER === "anthropic" && env.ANTHROPIC_API_KEY && env.LLM_MODEL) return anthropicProvider(env.ANTHROPIC_API_KEY, env.LLM_MODEL);
  throw new NotConfiguredError();
}

export async function generate(request: GenerationRequest, provider: LlmProvider = providerFromEnv()): Promise<GenerationResult> {
  const out = await provider.complete({ system: request.system, prompt: request.prompt });
  return { text: out.text, model: out.model, skillId: request.skillId };
}

// ---- Pictures (ADR-0008) ----
// Backgrounds and illustrations for the design studio. Only a written scene description is ever sent:
// never a photo, a name or a logo. IMAGE_PROVIDER=openai, OPENAI_API_KEY and IMAGE_MODEL must all be set.

export interface ImageProvider {
  /** Returns one portrait JPEG. */
  create(prompt: string): Promise<{ image: Buffer; model: string }>;
}

export class PictureRefusedError extends Error {
  constructor() { super("The picture provider refused this description."); this.name = "PictureRefusedError"; }
}

export function openAiImages(apiKey: string, model: string): ImageProvider {
  return {
    async create(prompt) {
      const res = await fetch("https://api.openai.com/v1/images/generations", {
        method: "POST",
        headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({ model, prompt, n: 1, size: "1024x1536", quality: "medium", output_format: "jpeg", output_compression: 85 }),
        signal: AbortSignal.timeout(180_000),
      });
      if (!res.ok) {
        const code = ((await res.json().catch(() => null)) as { error?: { code?: string } } | null)?.error?.code ?? "";
        if (res.status === 400 && /moderation|content_policy/.test(code)) throw new PictureRefusedError();
        throw new Error(`Picture provider returned ${res.status}`); // body deliberately not echoed
      }
      const data = (await res.json()) as { data?: { b64_json?: string }[] };
      const encoded = data.data?.[0]?.b64_json;
      if (!encoded) throw new Error("Picture provider returned no picture");
      return { image: Buffer.from(encoded, "base64"), model };
    },
  };
}

/** Null when pictures are not set up. */
export function imagesFromEnv(env: NodeJS.ProcessEnv = process.env): ImageProvider | null {
  return env.IMAGE_PROVIDER === "openai" && env.OPENAI_API_KEY && env.IMAGE_MODEL ? openAiImages(env.OPENAI_API_KEY, env.IMAGE_MODEL) : null;
}
