import { useEffect, useState } from "react";
import type { BrandLook, DesignFormat, Slide } from "@sector/shared/studio";
import { api, API_URL } from "../../lib/api";

export interface BrandFile { id: string; kind: "logo" | "photo" | "guide" | "ai_picture"; name: string; mime: string; people: string[]; createdAt: string; missingConsentFor: string[] }
export interface Design { id: string; assetId: string; format: DesignFormat; slides: Slide[]; approvedBrand: BrandLook | null; title: string; caption: string; status: "draft" | "approved" | "exported"; revision: number; aiDrafted: boolean; createdAt: string; missingConsentFor: string[] }
export interface Studio {
  brand: BrandLook & { voice: string; designNotes: string }; files: BrandFile[]; designs: Design[];
  ai: { writing: boolean; pictures: boolean; picturesUsed: number; pictureLimit: number };
  posts: { used: number; allowance: number; resetsAt: string };
}
export interface Job { id: string; assetId: string; assetRevision: number; title: string; format: "png" | "mp4"; pages: number; status: string; error: string | null }

/** "Asha Devi, Ravi Kumar" to a list of names. */
export const splitNames = (value: string) => value.split(",").map((n) => n.trim()).filter(Boolean);
export const splitLines = (value: string) => value.split("\n").map((n) => n.trim()).filter(Boolean);

const asDataUri = (blob: Blob) => new Promise<string>((done, fail) => {
  const reader = new FileReader();
  reader.onload = () => done(String(reader.result)); reader.onerror = () => fail(new Error("Could not read this file."));
  reader.readAsDataURL(blob);
});

// Pictures are private to the organization, so previews embed the bytes instead of linking to them.
const loaded = new Map<string, Promise<string | null>>();
function loadPicture(id: string): Promise<string | null> {
  const known = loaded.get(id);
  if (known) return known;
  const next = fetch(`${API_URL}/studio/files/${encodeURIComponent(id)}`, { credentials: "include" })
    .then((res) => (res.ok ? res.blob().then(asDataUri) : null)).catch(() => null)
    .then((uri) => { if (!uri) loaded.delete(id); return uri; });
  loaded.set(id, next);
  return next;
}
export function usePicture(id: string | null): string | null {
  const [found, setFound] = useState<{ id: string; uri: string | null } | null>(null);
  useEffect(() => {
    if (!id) return;
    let live = true;
    void loadPicture(id).then((uri) => { if (live) setFound({ id, uri }); });
    return () => { live = false; };
  }, [id]);
  return found && found.id === id ? found.uri : null;
}

/** Shrinks a photo before upload. Redrawing it also drops hidden details such as where it was taken. */
async function shrink(file: File, maxEdge: number, type: "image/jpeg" | "image/png"): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => { throw new Error("This picture can't be opened. Use a PNG, JPEG or WebP file."); });
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((done, fail) => canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error("Could not prepare this picture."))), type, 0.86));
}
export async function uploadFile(kind: "logo" | "photo" | "guide", file: File, who: { people?: string[]; noPeople?: boolean } = {}): Promise<BrandFile> {
  const blob = kind === "guide" ? file : await shrink(file, kind === "logo" ? 800 : 2000, kind === "logo" ? "image/png" : "image/jpeg");
  if (blob.size > 5 * 1024 * 1024) throw new Error("Files can be up to 5 MB.");
  const data = (await asDataUri(blob)).split(",")[1] ?? "";
  return api<BrandFile>("/studio/files", { method: "POST", body: { kind, name: file.name.slice(0, 120), data, ...who } });
}
