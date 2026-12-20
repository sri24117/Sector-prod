"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { emptySlide } from "@sector/shared/studio";
import { api } from "../../lib/api";
import { Field, Message, useGuard } from "../../lib/ui";
import { pictureName, SlidePreview, Thumb } from "./preview";
import { splitNames, uploadFile, type Studio } from "./studio";

/** How every design looks and sounds: logo, colours, tone, and the team's photos. */
export type BrandMemory = Pick<Studio, "brand" | "files"> & { ai: Pick<Studio["ai"], "writing"> };

export function Brand({ studio, canWrite, reload }: { studio: BrandMemory; canWrite: boolean; reload: () => Promise<void> }) {
  const [voice, setVoice] = useState(studio.brand.voice), [primary, setPrimary] = useState(studio.brand.primary), [accent, setAccent] = useState(studio.brand.accent), [logoId, setLogoId] = useState(studio.brand.logoId);
  const [designNotes, setDesignNotes] = useState(studio.brand.designNotes ?? "");
  const [busy, setBusy] = useState<string | null>(null), [problem, setProblem] = useState<string | null>(null), [done, setDone] = useState<string | null>(null);
  const [photo, setPhoto] = useState<File | null>(null), [people, setPeople] = useState(""), [noPeople, setNoPeople] = useState(false), [safeGuide, setSafeGuide] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const guard = useGuard(setProblem);
  const guides = studio.files.filter((f) => f.kind === "guide"), logos = studio.files.filter((f) => f.kind === "logo"), pictures = studio.files.filter((f) => f.kind === "photo" || f.kind === "ai_picture");
  async function run(name: string, action: () => Promise<string>) {
    setBusy(name); setDone(null);
    await guard(async () => { const text = await action(); await reload(); setDone(text); });
    setBusy(null);
  }
  const remove = (id: string, name: string) => { if (window.confirm(`Remove ${name}?`)) void run("remove", async () => { await api(`/studio/files/${id}`, { method: "DELETE" }); if (logoId === id) setLogoId(null); return "Removed."; }); };
  const look = { name: studio.brand.name, primary, accent, logoId };

  return <>
    <Message text={problem} /><Message text={done} tone="ok" />
    <div className="ds-editor">
      <div className="ds-stage"><SlidePreview format="poster" slide={{ ...emptySlide(), headline: "This is how your designs will look", body: "Your colours, your logo and your words." }} index={0} total={1} look={look} width={300} label="Example poster in your colours" /></div>
      <form className="content-sheet ds-form" onSubmit={(e) => { e.preventDefault(); void run("save", async () => { await api("/studio/brand", { method: "PUT", body: { voice, designNotes, primary, accent, logoId } }); return "Saved. New and unapproved designs use this brand."; }); }}>
        <h2>Brand memory</h2>
        {!canWrite && guides.length > 0 && <section><h3>Brand guides</h3><ul>{guides.map(g => <li key={g.id}>{g.name}</li>)}</ul></section>}
        {canWrite && <section className="ds-guide"><h3>Have a brand guide?</h3><p className="small">Add a PDF or text file. {studio.ai.writing ? "The AI can read it and fill in the form below for you to check." : "AI reading is not set up yet, so fill in the form by hand."}</p>
          {guides.map((g) => <p key={g.id} className="ds-file"><span>{g.name}</span>
            {studio.ai.writing && <button type="button" className="btn btn-quiet btn-sm" disabled={!!busy || !safeGuide} onClick={() => void run("read", async () => {
              const found = await api<{ voice: string; primary: string | null; accent: string | null }>(`/studio/files/${g.id}/read`, { method: "POST", body: { noPersonalDetails: true } });
              if (found.voice) setVoice(found.voice); if (found.primary) setPrimary(found.primary); if (found.accent) setAccent(found.accent);
              return "Filled in from your guide. Check it, then save.";
            })}>{busy === "read" ? "Reading…" : "Read this guide"}</button>}
            <button type="button" className="btn-link" disabled={!!busy} onClick={() => remove(g.id, g.name)}>Remove</button></p>)}
          {studio.ai.writing && guides.length > 0 && <label className="checkbox-row"><input type="checkbox" checked={safeGuide} onChange={(e) => setSafeGuide(e.target.checked)} />This guide has no personal details about donors or the people we work with. It will be sent to our AI provider.</label>}
          <Field label="Add a brand guide"><input className="input" type="file" accept=".pdf,.txt,.md,application/pdf,text/plain" disabled={!!busy} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void run("guide", async () => { await uploadFile("guide", file); return "Brand guide added."; }); }} /></Field>
        </section>}
        <fieldset disabled={!canWrite} className="ds-plain">
          <Field label="Content skills and brand voice" hint="Your tone, words you use or avoid, and how you speak about the people you work with."><textarea className="input" rows={6} required minLength={10} maxLength={4000} value={voice} onChange={(e) => setVoice(e.target.value)} placeholder="Warm and direct. Short sentences. We say 'families we work with', never 'beneficiaries'." /></Field>
          <Field label="Design guidelines" hint="Save typography, layouts and image choices for your team."><textarea className="input" rows={4} maxLength={4000} value={designNotes} onChange={e => setDesignNotes(e.target.value)} /></Field>
          <div className="ds-pair"><Field label="Main colour"><input className="ds-colour" type="color" value={primary} onChange={(e) => setPrimary(e.target.value)} /></Field><Field label="Accent colour"><input className="ds-colour" type="color" value={accent} onChange={(e) => setAccent(e.target.value)} /></Field></div>
          <div className="field"><span className="field-label">Logo</span>
            {logos.length > 0 && <div className="ds-pictures" role="group" aria-label="Logo">{logos.map((l) => <div key={l.id}><button type="button" className="ds-picture ds-logo" aria-pressed={logoId === l.id} onClick={() => setLogoId(logoId === l.id ? null : l.id)}><Thumb file={l} /><span className="ds-picture-name">{l.name}</span></button>{canWrite && <button type="button" className="btn-link" onClick={() => remove(l.id, l.name)}>Remove</button>}</div>)}</div>}
            {canWrite && <input className="input" aria-label="Add a logo" type="file" accept="image/png,image/jpeg,image/webp" disabled={!!busy} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void run("logo", async () => { const saved = await uploadFile("logo", file); setLogoId(saved.id); return "Logo added. Save your brand to use it."; }); }} />}
          </div>
        </fieldset>
        {canWrite && <div className="actions"><button className="btn" disabled={!!busy}>{busy === "save" ? "Saving…" : "Save my brand"}</button></div>}
      </form>
    </div>
    <section className="ds-photos" aria-labelledby="ds-photos"><h2 className="section-heading" id="ds-photos">Photos and pictures</h2>
      {pictures.length > 0 ? <ul className="ds-library">{pictures.map((f) => <li key={f.id}><Thumb file={f} /><strong>{pictureName(f)}</strong>
        <span className="small">{f.kind === "ai_picture" ? "Made with AI" : f.missingConsentFor.length ? <>Needs photo consent for {f.missingConsentFor.join(", ")}. <Link href="/content?tab=consent">Record it</Link></> : f.people.length ? `Consent on file for ${f.people.join(", ")}` : "Nobody identifiable"}</span>
        {canWrite && <button type="button" className="btn-link" disabled={!!busy} onClick={() => remove(f.id, f.name)}>Remove</button>}</li>)}</ul> : <p className="muted">No photos yet. Add a few good ones from your programmes.</p>}
      {canWrite && <form className="content-sheet ds-add-photo" onSubmit={(e) => { e.preventDefault(); if (photo) void run("photo", async () => { const names = splitNames(people); await uploadFile("photo", photo, names.length ? { people: names } : { noPeople }); setPhoto(null); setPeople(""); setNoPeople(false); if (photoInput.current) photoInput.current.value = ""; return "Photo added."; }); }}>
        <h2>Add a photo</h2>
        <Field label="Photo"><input ref={photoInput} className="input" type="file" required accept="image/png,image/jpeg,image/webp" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} /></Field>
        <Field label="Who is in it?" hint="Full names, separated by commas. Each person needs photo consent on record before you can use the photo."><input className="input" value={people} onChange={(e) => setPeople(e.target.value)} /></Field>
        {!people.trim() && <label className="checkbox-row"><input type="checkbox" required checked={noPeople} onChange={(e) => setNoPeople(e.target.checked)} />Nobody in this photo can be identified.</label>}
        <div className="actions"><button className="btn btn-quiet" disabled={!!busy || !photo}>{busy === "photo" ? "Adding…" : "Add this photo"}</button></div>
      </form>}
    </section>
  </>;
}
