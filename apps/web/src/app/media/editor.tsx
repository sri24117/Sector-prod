"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { emptySlide, FORMATS, LAYOUTS, pictureIds, TEXT_LIMITS, type Layout, type Slide } from "@sector/shared/studio";
import { api, API_URL } from "../../lib/api";
import { CHANNELS, formatDate } from "../../lib/calendar";
import { downloadText } from "../../lib/content";
import { Field, Message, useGuard, type Me } from "../../lib/ui";
import { PicturePicker, SlidePreview } from "./preview";
import type { BrandFile, Design, Job, Studio } from "./studio";

interface Planned { id: string; contentAssetId: string; date: string; channel: string }
const SAFE_FILE = { poster: "poster", carousel: "pictures", reel: "reel" } as const;

/** Review and change one design. Each state offers a single next step: save, approve, make the file, download. */
export function Editor({ me, studio, design, jobs, note, reload, onBack }: { me: Me; studio: Studio; design: Design; jobs: Job[]; note: string | null; reload: () => Promise<void>; onBack: () => void }) {
  const canWrite = me.role !== "viewer" && !me.readOnlyDemo;
  const [slides, setSlides] = useState<Slide[]>(design.slides), [title, setTitle] = useState(design.title), [caption, setCaption] = useState(design.caption);
  const [at, setAt] = useState(0), [checked, setChecked] = useState(false), [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null), [done, setDone] = useState<string | null>(note);
  const [planned, setPlanned] = useState<Planned[]>([]), [date, setDate] = useState(""), [channel, setChannel] = useState("instagram");
  const guard = useGuard(setProblem);
  useEffect(() => { setSlides(design.slides); setTitle(design.title); setCaption(design.caption); setChecked(false); setAt((i) => Math.min(i, design.slides.length - 1)); /* a saved revision replaces the form */ }, [design.id, design.revision]);
  const loadPlan = () => api<Planned[]>("/calendar").then((items) => setPlanned(items.filter((i) => i.contentAssetId === design.assetId)));
  useEffect(() => { void loadPlan().catch(() => undefined); }, [design.assetId]);

  const rules = FORMATS[design.format], slide = slides[at] ?? slides[0]!;
  const dirty = title !== design.title || caption !== design.caption || JSON.stringify(slides) !== JSON.stringify(design.slides);
  const look = !dirty && design.approvedBrand ? design.approvedBrand : studio.brand;
  const change = (patch: Partial<Slide>) => { setDone(null); setSlides((all) => all.map((s, i) => (i === at ? { ...s, ...patch } : s))); };
  const job = jobs.find((j) => j.assetId === design.assetId && j.assetRevision === design.revision);
  const making = job?.status === "queued" || job?.status === "running";
  const usesAi = pictureIds(slides).some((id) => studio.files.find((f) => f.id === id)?.kind === "ai_picture");

  async function run(name: string, action: () => Promise<string | null>) {
    setBusy(name); setDone(null);
    await guard(async () => { const text = await action(); await reload(); setDone(text); });
    setBusy(null);
  }
  const save = () => run("save", async () => { await api(`/studio/designs/${design.id}`, { method: "PATCH", body: { revision: design.revision, title, caption, slides } }); return "Saved. Approve this version when you are happy with it."; });
  const makePicture = () => run("picture", async () => {
    const file = await api<BrandFile>("/studio/pictures", { method: "POST", body: { idea: slide.pictureIdea } });
    change({ layout: "picture", pictureId: file.id });
    return "Picture added. Check that it shows no people or odd details, then save.";
  });
  function move(step: number) {
    const to = at + step; if (to < 0 || to >= slides.length) return;
    setSlides((all) => { const next = [...all]; [next[at], next[to]] = [next[to]!, next[at]!]; return next; }); setAt(to); setDone(null);
  }
  const counter = (key: keyof typeof TEXT_LIMITS) => { const n = slide[key].trim().length; return <span className="ds-count" data-over={n > TEXT_LIMITS[key] || undefined}>{n} of {TEXT_LIMITS[key]} characters{n > TEXT_LIMITS[key] ? ". Please shorten this." : ""}</span>; };
  const noun = SAFE_FILE[design.format];

  return <>
    <button type="button" className="btn-link ds-back" onClick={() => { if (!dirty || window.confirm("Leave without saving your changes?")) onBack(); }}>← All designs</button>
    <div className="ds-editor">
      <div className="ds-stage">
        <SlidePreview format={design.format} slide={slide} index={at} total={slides.length} look={look} width={300} label={`Preview of slide ${at + 1}: ${slide.headline || "no headline yet"}`} />
        {slides.length > 1 && <div className="ds-strip" role="group" aria-label="Slides">{slides.map((s, i) => <button type="button" key={i} aria-pressed={i === at} aria-label={`Slide ${i + 1}`} onClick={() => setAt(i)}><SlidePreview format={design.format} slide={s} index={i} total={slides.length} look={look} width={60} label="" /><span>{i + 1}</span></button>)}</div>}
        {design.format === "reel" && <p className="small">Each slide shows for 3 seconds and pictures move slowly. The video has no sound, so add music when you post it.</p>}
      </div>
      <div className="content-sheet ds-form">
        <p className="small">{rules.label} · version {design.revision} · {design.status === "draft" ? "needs approval" : "approved"}{design.aiDrafted ? " · drafted with AI" : ""}</p>
        <Message text={problem} /><Message text={done} tone="ok" />
        {design.missingConsentFor.length > 0 && <p className="notice notice-attention message" role="status"><span>Consent is missing for {design.missingConsentFor.join(", ")}. <Link href="/content?tab=consent">Record consent</Link> before making the file.</span></p>}
        {canWrite ? <>
          <h2>{slides.length > 1 ? `Slide ${at + 1} of ${slides.length}` : "Your poster"}</h2>
          <Field label="Layout"><select className="input" value={slide.layout} onChange={(e) => change({ layout: e.target.value as Layout })}>{Object.entries(LAYOUTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
          {slide.layout === "number" && <><Field label="Number"><input className="input" maxLength={40} value={slide.figure} onChange={(e) => change({ figure: e.target.value })} /></Field>{counter("figure")}</>}
          <Field label="Headline"><textarea className="input ds-short" rows={2} maxLength={400} value={slide.headline} onChange={(e) => change({ headline: e.target.value })} /></Field>{counter("headline")}
          <Field label="Supporting text (optional)"><textarea className="input ds-short" rows={3} maxLength={400} value={slide.body} onChange={(e) => change({ body: e.target.value })} /></Field>{counter("body")}
          {slide.layout === "picture" && <div className="ds-picture-field"><span className="field-label">Picture</span>
            <PicturePicker legend="Picture for this slide" files={studio.files} chosen={slide.pictureId ? [slide.pictureId] : []} onToggle={(id) => change({ pictureId: slide.pictureId === id ? null : id })} />
            {studio.ai.pictures ? <details><summary>Make a background with AI</summary>
              <Field label="What should it show?" hint="A place, objects or a pattern. Don't name anyone; AI pictures should not show people."><textarea className="input ds-short" rows={2} maxLength={600} value={slide.pictureIdea} onChange={(e) => change({ pictureIdea: e.target.value })} /></Field>
              <div className="actions"><button type="button" className="btn btn-quiet" disabled={!!busy || slide.pictureIdea.trim().length < 5 || studio.ai.picturesUsed >= studio.ai.pictureLimit} onClick={() => void makePicture()}>{busy === "picture" ? "Making it. This can take two minutes…" : "Make this picture"}</button><span className="small">{studio.ai.picturesUsed} of {studio.ai.pictureLimit} used this month</span></div>
            </details> : <p className="small">AI pictures are not set up yet. Your own photos work now.</p>}</div>}
          {rules.maxSlides > 1 && <div className="ds-slide-tools">
            <button type="button" className="btn-link" disabled={at === 0} onClick={() => move(-1)}>Move earlier</button><button type="button" className="btn-link" disabled={at === slides.length - 1} onClick={() => move(1)}>Move later</button>
            <button type="button" className="btn-link" disabled={slides.length >= rules.maxSlides} onClick={() => { setSlides((all) => [...all.slice(0, at + 1), emptySlide(), ...all.slice(at + 1)]); setAt(at + 1); setDone(null); }}>Add a slide</button>
            <button type="button" className="btn-link" disabled={slides.length <= rules.minSlides} onClick={() => { setSlides((all) => all.filter((_, i) => i !== at)); setAt(Math.max(0, at - 1)); setDone(null); }}>Remove this slide</button>
          </div>}
          <h2>Post text</h2>
          <Field label="Name in your list"><input className="input" maxLength={120} value={title} onChange={(e) => { setTitle(e.target.value); setDone(null); }} /></Field>
          <Field label="Caption"><textarea className="input" rows={6} maxLength={5000} value={caption} onChange={(e) => { setCaption(e.target.value); setDone(null); }} /></Field>

          {dirty ? <div className="actions"><button type="button" className="btn" disabled={!!busy} onClick={() => void save()}>{busy === "save" ? "Saving…" : "Save changes"}</button>{design.status !== "draft" && <span className="small">Saving means this needs approval again.</span>}</div>
            : design.status === "draft" ? <><label className="checkbox-row"><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />I checked the facts, the words and {usesAi ? "every picture, including the AI-made ones" : "the pictures"}.</label>
              <div className="actions"><button type="button" className="btn" disabled={!!busy || !checked} onClick={() => void run("approve", async () => { await api(`/studio/designs/${design.id}/approve`, { method: "POST", body: { revision: design.revision } }); return `Approved. Now make the ${noun} to download.`; })}>{busy === "approve" ? "Approving…" : "Approve this design"}</button></div></>
            : <div className="actions">
              {job?.status === "done" ? Array.from({ length: job.pages }, (_, i) => <a key={i} className={i === 0 ? "btn" : "btn btn-quiet"} href={`${API_URL}/media/jobs/${job.id}/file?slide=${i + 1}`}>{job.pages > 1 ? `Download slide ${i + 1}` : `Download the ${noun}`}</a>)
                : <button type="button" className="btn" disabled={!!busy || making || design.missingConsentFor.length > 0} onClick={() => void run("make", async () => { await api("/media/jobs", { method: "POST", body: { assetId: design.assetId, format: rules.file } }); return null; })}>{making || busy === "make" ? `Making your ${noun}…` : `Make the ${noun}`}</button>}
              <button type="button" className="btn btn-quiet" disabled={!!busy || design.missingConsentFor.length > 0} onClick={() => void run("text", async () => { const out = await api<{ title: string; body: string }>(`/content/${design.assetId}/export`, { method: "POST" }); downloadText(out.title, out.body); return "Caption downloaded."; })}>Download caption</button>
            </div>}
          {!dirty && job?.status === "failed" && <Message text={job.error ?? "Could not make the file. Try again."} />}
          <h2>On your calendar</h2>
          {planned.map((p) => <p key={p.id}>{formatDate(p.date, { day: "numeric", month: "long", year: "numeric" })}, {CHANNELS[p.channel as keyof typeof CHANNELS] ?? p.channel}</p>)}
          <div className="ds-pair"><Field label={planned.length ? "Add another date" : "Posting date"}><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
            <Field label="Channel"><select className="input" value={channel} onChange={(e) => setChannel(e.target.value)}>{Object.entries(CHANNELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field></div>
          <div className="actions"><button type="button" className="btn btn-quiet" disabled={!!busy || !date} onClick={() => void run("plan", async () => { await api("/calendar", { method: "POST", body: { contentAssetId: design.assetId, date, channel, objective: design.title, assignee: me.name } }); await loadPlan(); setDate(""); return "Added to your calendar. Someone on your team still posts it."; })}>Add to calendar</button><Link className="btn-link" href="/calendar">Open the calendar</Link></div>
        </> : <><h2>{design.title}</h2><p className="draft-body">{design.caption}</p></>}
      </div>
    </div>
  </>;
}
