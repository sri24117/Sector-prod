import type { Asset } from "./content";

// Pure helpers for the Write screen, kept free of React so they can be tested on their own.

export interface FactsReply { topic: string; facts: string[]; question: string | null }
export interface HistoryMessage { id: string; contentAssetId: string | null; role: "user" | "assistant"; kind: "message" | "change"; text: string; createdAt: string }
export type Item =
  | { type: "user"; text: string }
  | { type: "question"; text: string }
  | { type: "facts"; reply: FactsReply; message: string }
  | { type: "draft"; asset: Asset; changesLeft: number };

/** Turns "Asha Devi, Ravi" into ["Asha Devi", "Ravi"]. */
export function splitNames(value: string): string[] {
  return [...new Set(value.split(",").map((n) => n.trim()).filter((n) => n.length >= 2))].slice(0, 10);
}

/** Rebuilds the chat from saved history: each draft shows once, at its latest version, after the last change asked of it. */
export function threadFromHistory(messages: HistoryMessage[], drafts: Asset[], maxChanges: number): Item[] {
  const byId = new Map(drafts.map((d) => [d.id, d]));
  const changes = new Map<string, number>(), last = new Map<string, number>();
  messages.forEach((m, i) => {
    if (!m.contentAssetId) return;
    if (m.role === "assistant") last.set(m.contentAssetId, i);
    if (m.kind === "change" && m.role === "user") changes.set(m.contentAssetId, (changes.get(m.contentAssetId) ?? 0) + 1);
  });
  const items: Item[] = [];
  messages.forEach((m, i) => {
    if (m.role === "user") { items.push({ type: "user", text: m.text }); return; }
    if (!m.contentAssetId) { items.push({ type: "question", text: m.text }); return; }
    const asset = byId.get(m.contentAssetId);
    if (!asset || last.get(asset.id) !== i) return;
    items.push({ type: "draft", asset, changesLeft: Math.max(0, maxChanges - (changes.get(asset.id) ?? 0)) });
  });
  return items;
}
