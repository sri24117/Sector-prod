// Figma connector for the Pro design step (docs/plans/build-plan-branded-report-addons-media-2026-12-19.md, section 3).
//
// Figma's REST API cannot change a file's text, so SEctOr never edits a Figma file. It exports a template
// frame once as SVG, with layer names kept as element ids, and fills the named layers itself
// (services/workers/src/media/svg-template.ts). Read-only: one images call and one download per frame.
// Who owns the Figma token (each NGO, or SEctOr's team account) is HUMAN DECISION REQUIRED (D09), so this
// is a gateway the caller builds with a token; it stores no credentials. Not live: see docs/integrations.

export interface FigmaFrameRef { fileKey: string; nodeId: string }
export interface FigmaGateway { exportFrameSvg(ref: FigmaFrameRef): Promise<string> }

export class FigmaError extends Error {
  readonly code: "invalid_ref" | "unauthorized" | "not_found" | "rate_limited" | "unavailable" | "bad_response" | "too_large";
  constructor(code: FigmaError["code"], message: string) { super(message); this.name = "FigmaError"; this.code = code; }
}

type FetchLike = (url: string, init: { headers?: Record<string, string>; signal?: AbortSignal; redirect?: "error" | "follow" }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown>; text(): Promise<string>; headers: { get(name: string): string | null } }>;

const API = "https://api.figma.com";
const MAX_SVG_BYTES = 2 * 1024 * 1024;
// Export downloads come from Figma's own storage. Anything else in the response is refused (no SSRF through a tampered reply).
const EXPORT_HOST = /^(?:[a-z0-9-]+\.)*figma\.com$|^figma-alpha-api\.s3\.[a-z0-9-]+\.amazonaws\.com$/;

/** "12:34" or "12-34" (as in a figma.com URL) -> "12:34"; null when it is not a node id. */
export function normalizeNodeId(raw: string): string | null {
  const m = /^(\d{1,12})[:-](\d{1,12})$/.exec(raw.trim());
  return m ? `${m[1]}:${m[2]}` : null;
}
export const isFileKey = (k: string) => /^[A-Za-z0-9]{10,64}$/.test(k);

export function figmaGateway(opts: { token: string; fetch?: FetchLike; timeoutMs?: number }): FigmaGateway {
  const doFetch: FetchLike = opts.fetch ?? (globalThis.fetch as unknown as FetchLike);
  const timeoutMs = opts.timeoutMs ?? 15_000;
  if (!opts.token) throw new FigmaError("unauthorized", "No Figma access token is set.");

  async function get(url: string, withToken: boolean) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await doFetch(url, { headers: withToken ? { "X-Figma-Token": opts.token } : {}, signal: ctrl.signal, redirect: "error" });
      if (res.status === 401 || res.status === 403) throw new FigmaError("unauthorized", "Figma refused the access token. Check it can read this file.");
      if (res.status === 404) throw new FigmaError("not_found", "Figma could not find that file or frame.");
      if (res.status === 429) throw new FigmaError("rate_limited", "Figma is limiting requests. Try again in a few minutes.");
      if (!res.ok) throw new FigmaError("unavailable", `Figma answered with error ${res.status}.`);
      return res;
    } catch (err) {
      if (err instanceof FigmaError) throw err;
      throw new FigmaError("unavailable", ctrl.signal.aborted ? "Figma did not answer in time." : "Could not reach Figma.");
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async exportFrameSvg(ref) {
      const nodeId = normalizeNodeId(ref.nodeId);
      if (!isFileKey(ref.fileKey) || !nodeId) throw new FigmaError("invalid_ref", "That is not a Figma file key and frame id.");
      const qs = new URLSearchParams({ ids: nodeId, format: "svg", svg_include_id: "true", svg_outline_text: "false", svg_simplify_stroke: "true" });
      const body = (await (await get(`${API}/v1/images/${ref.fileKey}?${qs}`, true)).json()) as { err?: unknown; images?: Record<string, string | null> };
      const url = body?.images?.[nodeId];
      if (body?.err || typeof url !== "string") throw new FigmaError("bad_response", "Figma did not return an export for that frame.");
      let host = ""; let protocol = "";
      try { const u = new URL(url); host = u.hostname.toLowerCase(); protocol = u.protocol; } catch { /* refused below */ }
      if (protocol !== "https:" || !EXPORT_HOST.test(host)) throw new FigmaError("bad_response", "Figma returned an export address SEctOr does not trust.");
      const file = await get(url, false); // never send the token to the storage host
      const length = Number(file.headers.get("content-length") ?? 0);
      if (length > MAX_SVG_BYTES) throw new FigmaError("too_large", "The exported frame is too large.");
      const svg = await file.text();
      if (Buffer.byteLength(svg) > MAX_SVG_BYTES) throw new FigmaError("too_large", "The exported frame is too large.");
      if (!/^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(svg)) throw new FigmaError("bad_response", "The export is not an SVG.");
      return svg;
    },
  };
}

/** Until a token model is decided (D09), callers get this: it says so instead of failing obscurely. */
export const unavailableFigma: FigmaGateway = {
  async exportFrameSvg() { throw new FigmaError("unavailable", "The Figma design step is not set up yet."); },
};
