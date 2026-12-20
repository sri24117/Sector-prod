export interface Asset { id: string; kind: string; title: string; body: string; status: string; beneficiaryRefs: string[]; facts: string[]; revision: number; model?: string | null; designId?: string | null }
export interface Consent { id: string; subjectName: string; scope: string; evidenceNote: string | null; revokedAt: string | null }
const normalizeName = (name: string) => name.trim().toLowerCase().replace(/\s+/g, " ");

// Presentation only: export and handoff always recheck permission on the server.
export function missingContentConsent(asset: Pick<Asset, "kind" | "beneficiaryRefs"> | undefined, consents: readonly Consent[]): string[] {
  if (!asset) return [];
  const required = asset.kind === "quote" ? "quote" : "story";
  return asset.beneficiaryRefs.filter((name) => !consents.some((record) => !record.revokedAt && normalizeName(record.subjectName) === normalizeName(name) && (record.scope === "all" || record.scope === required)));
}

// The workspace API returns newest first. Derive the oldest-first review queue
// from that same snapshot, instead of requesting a nonexistent endpoint.
export function contentReviewQueue(assets: readonly Asset[], consents: readonly Consent[]) {
  return assets.filter((asset) => asset.status === "draft").reverse().map((asset) => ({
    ...asset,
    aiGenerated: !!asset.model && !["manual", "demo-seed"].includes(asset.model),
    missingConsentFor: missingContentConsent(asset, consents),
  }));
}

export function downloadText(title: string, body: string) {
  const url = URL.createObjectURL(new Blob([`${title}\n\n${body}\n`], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a"); link.href = url; link.download = `${title.replace(/[^a-zA-Z0-9-]/g, "-").slice(0, 70) || "sector-content"}.txt`;
  link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
