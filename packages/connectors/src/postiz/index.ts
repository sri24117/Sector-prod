import { request } from "undici";
import { guardedAgent, checkPublicUrl, readCapped } from "@sector/shared/net-guard";

export interface PostizChannel { id: string; name: string; identifier: string; disabled: boolean }
export interface PostizCredentials { apiKey: string }
export interface PostizReceipt { postId: string; integration: string }
export const TEXT_POSTIZ_PLATFORMS = ["linkedin", "linkedin-page", "facebook", "threads", "bluesky", "mastodon", "telegram"] as const;
export interface PostizGateway {
  channels(credentials: PostizCredentials): Promise<PostizChannel[]>;
  draft(credentials: PostizCredentials, content: string, channels: PostizChannel[]): Promise<PostizReceipt[]>;
}

// Base URL is controlled by the operator, never supplied by an org or a model.
// No redirect can carry the API key to a different host. The guarded agent also
// checks the actual connected IP. One dedicated Postiz workspace/key per org.
export function postizGateway(baseUrl = process.env.POSTIZ_API_URL ?? "https://api.postiz.com/public/v1"): PostizGateway {
  const base = new URL(baseUrl);
  if (!checkPublicUrl(base.toString()) || base.username || base.password || base.search || base.hash ||
    (base.protocol !== "https:" && !(process.env.NODE_ENV !== "production" && process.env.ALLOW_PRIVATE_TARGETS === "1" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)))) throw new Error("Postiz requires a trusted HTTPS endpoint.");
  async function call(path: string, credentials: PostizCredentials, body?: unknown): Promise<unknown> {
    const response = await request(`${base.toString().replace(/\/$/, "")}/${path}`, {
      method: body ? "POST" : "GET", dispatcher: guardedAgent(), maxRedirections: 0,
      headers: { Authorization: credentials.apiKey, "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(12_000),
    });
    const data = await readCapped(response.body, 256 * 1024);
    if (response.statusCode < 200 || response.statusCode >= 300 || data.truncated) throw new Error("Postiz request failed. Check the connection in Postiz.");
    return JSON.parse(data.text);
  }
  return {
    async channels(credentials) {
      const rows = await call("integrations", credentials);
      if (!Array.isArray(rows) || rows.some((row) => !row || typeof row.id !== "string" || typeof row.name !== "string" || typeof row.identifier !== "string")) throw new Error("Postiz returned an invalid channel list.");
      return rows.map((row) => ({ id: row.id, name: row.name, identifier: row.identifier, disabled: row.disabled === true }));
    },
    async draft(credentials, content, channels) {
      if (!channels.length || channels.some((channel) => channel.disabled || !(TEXT_POSTIZ_PLATFORMS as readonly string[]).includes(channel.identifier))) throw new Error("Choose a supported text channel.");
      const result = await call("posts", credentials, {
        type: "draft", date: new Date().toISOString(), shortLink: false, tags: [],
        posts: channels.map((channel) => ({ integration: { id: channel.id }, value: [{ content, image: [] }], settings: { __type: channel.identifier } })),
      });
      if (!Array.isArray(result) || result.length !== channels.length || result.some((row) => !row || typeof row.postId !== "string" || !channels.some((channel) => channel.id === row.integration))) throw new Error("Postiz outcome needs reconciliation. Check Postiz before trying again.");
      return result.map((row) => ({ postId: row.postId, integration: row.integration }));
    },
  };
}
