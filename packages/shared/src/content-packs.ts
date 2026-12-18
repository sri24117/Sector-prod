/** Monthly packs reuse ContentAsset copy. No media or publishing contract is implied. */
export const PACK_SLOTS = [
  {
    key: "carousel_1",
    type: "carousel_script",
    label: "Carousel 1",
    kind: "social_post",
  },
  {
    key: "carousel_2",
    type: "carousel_script",
    label: "Carousel 2",
    kind: "social_post",
  },
  { key: "reel_1", type: "reel_script", label: "Reel 1", kind: "social_post" },
  { key: "reel_2", type: "reel_script", label: "Reel 2", kind: "social_post" },
  {
    key: "impact_1",
    type: "impact_story",
    label: "Impact story 1",
    kind: "social_post",
  },
  {
    key: "impact_2",
    type: "impact_story",
    label: "Impact story 2",
    kind: "social_post",
  },
  {
    key: "case_study_1",
    type: "case_study",
    label: "Case study",
    kind: "case_study",
  },
] as const;
export type PackType = (typeof PACK_SLOTS)[number]["type"];
export type DeliveryMode = "scripts_only" | "concierge_rendered";
export type FileRole =
  "image" | "caption" | "video" | "transcript" | "text" | "pdf";
export interface PackBrief {
  objective: string;
  audience: string;
  language: string;
  facts: { text: string; source: string; from: string; to: string }[];
  brand: { voice: string; tokens: unknown } | null;
  scope: {
    description: string;
    outputs: Partial<Record<PackType, { role: FileRole; count: number }[]>>;
  };
}
export interface PackFile {
  role: FileRole;
  filename: string;
  reportedMimeType: string;
  reportedSha256: string;
  reportedDurationSeconds?: number;
  reportedWidth?: number;
  reportedHeight?: number;
  restrictedReference: string;
}
/** Stable across object key order. The API hashes this exact canonical representation. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object")
    return `{${Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(",")}}`;
  return JSON.stringify(value) ?? "null";
}
export function realDate(value: string): boolean {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number(value.slice(0, 4)) >= 1900 &&
    !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
  );
}
export function briefBlockers(brief: PackBrief, mode: DeliveryMode): string[] {
  const reasons: string[] = [];
  if (
    !brief.objective.trim() ||
    !brief.audience.trim() ||
    !brief.language.trim()
  )
    reasons.push("Complete the objective, audience and primary language.");
  if (
    !brief.facts.length ||
    brief.facts.some(
      (f) =>
        !f.text.trim() ||
        !f.source.trim() ||
        !realDate(f.from) ||
        !realDate(f.to) ||
        f.from > f.to,
    )
  )
    reasons.push(
      "Add aggregate facts with a source and valid reporting dates.",
    );
  if (!brief.brand?.voice.trim())
    reasons.push("Capture a brand voice snapshot.");
  if (!brief.scope.description.trim())
    reasons.push(
      "Agree the delivery scope, limits, revision rounds and turnaround.",
    );
  if (
    mode === "concierge_rendered" &&
    PACK_SLOTS.some((s) => !brief.scope.outputs[s.type]?.length)
  )
    reasons.push("Agree the required file roles and counts for every format.");
  return reasons;
}
export function manifestBlockers(
  files: PackFile[],
  requirements: { role: FileRole; count: number }[],
): string[] {
  const reasons = requirements
    .filter((r) => files.filter((f) => f.role === r.role).length < r.count)
    .map((r) => `Needs ${r.count} ${r.role} file(s).`);
  for (const f of files) {
    if (
      f.role === "video" &&
      (!f.reportedDurationSeconds ||
        !f.reportedWidth ||
        !f.reportedHeight ||
        f.reportedMimeType !== "video/mp4")
    )
      reasons.push(
        "Video requires reported MP4 MIME, duration and dimensions.",
      );
    if (
      f.role === "image" &&
      (!f.reportedWidth ||
        !f.reportedHeight ||
        !["image/png", "image/jpeg"].includes(f.reportedMimeType))
    )
      reasons.push("Images require reported PNG/JPEG MIME and dimensions.");
    if (f.role === "pdf" && f.reportedMimeType !== "application/pdf")
      reasons.push("PDF requires reported application/pdf MIME.");
    if (
      ["text", "caption", "transcript"].includes(f.role) &&
      !f.reportedMimeType.startsWith("text/")
    )
      reasons.push(
        "Copy, captions and transcripts require a reported text MIME.",
      );
  }
  return [...new Set(reasons)];
}
