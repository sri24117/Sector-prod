"use client";
import { useCallback, useEffect, useState } from "react";
import { FORMATS } from "@sector/shared/studio";
import { api } from "../../lib/api";
import { CHANNELS } from "../../lib/calendar";
import { AppShell, meHas, Message, PageHead, PlanLocked, useGuard, type Me } from "../../lib/ui";
import { Brand } from "./brand";
import { Editor } from "./editor";
import { NewDesign, type Start } from "./new-design";
import { SlidePreview } from "./preview";
import type { Job, Studio } from "./studio";
import "./studio.css";

type View = { name: "designs" } | { name: "brand" } | { name: "new"; start: Start } | { name: "design"; id: string; note: string | null };
const EMPTY: Start = { date: "", channel: "instagram", topic: "", hint: "" };
const STATUS = { draft: "Needs approval", approved: "Approved", exported: "Approved" } as const;

/** Calendar links open a new design for a day (?date=) or an existing one (?design=). */
function arrival(): View {
  const q = new URLSearchParams(window.location.search), id = q.get("design"), date = q.get("date") ?? "", channel = q.get("channel") ?? "";
  if (id) return { name: "design", id, note: null };
  if (q.get("tab") === "brand") return { name: "brand" };
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return { name: "new", start: { date, channel: Object.hasOwn(CHANNELS, channel) ? channel : "instagram", topic: (q.get("topic") ?? "").slice(0, 300), hint: (q.get("hint") ?? "").slice(0, 600) } };
  return { name: "designs" };
}

function DesignStudio({ me }: { me: Me }) {
  const [studio, setStudio] = useState<Studio | null>(null), [jobs, setJobs] = useState<Job[]>([]), [view, setView] = useState<View>({ name: "designs" }), [problem, setProblem] = useState<string | null>(null);
  const canWrite = me.role !== "viewer" && !me.readOnlyDemo, guard = useGuard(setProblem);
  const loadJobs = useCallback(() => api<Job[]>("/media/jobs").then(setJobs), []);
  const reload = useCallback(async () => { const [next] = await Promise.all([api<Studio>("/studio"), loadJobs()]); setStudio(next); }, [loadJobs]);
  useEffect(() => { setView(arrival()); void guard(reload); }, [guard, reload]);
  const pending = jobs.some((j) => j.status === "queued" || j.status === "running");
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => void loadJobs().catch(() => undefined), 3000);
    return () => clearInterval(timer);
  }, [pending, loadJobs]);
  function go(next: View) { setView(next); window.history.replaceState(null, "", next.name === "design" ? `/media?design=${next.id}` : next.name === "brand" ? "/media?tab=brand" : "/media"); window.scrollTo({ top: 0 }); }

  const open = view.name === "design" ? studio?.designs.find((d) => d.id === view.id) : undefined;
  return <>
    <div className="workspace-page-head"><PageHead title="Design studio">Make posters, carousels and reels in your own colours and words. Your team approves each one.</PageHead>
      {canWrite && studio && (studio.designs.length > 0 || view.name !== "designs") && view.name !== "new" && <button type="button" className="btn" onClick={() => go({ name: "new", start: EMPTY })}>Make a design</button>}</div>
    <div className="segmented-control ds-tabs" role="group" aria-label="Design studio"><button type="button" aria-pressed={view.name !== "brand"} onClick={() => go({ name: "designs" })}>Designs</button><button type="button" aria-pressed={view.name === "brand"} onClick={() => go({ name: "brand" })}>Your brand</button></div>
    <Message text={problem} />
    {!studio ? !problem && <div className="skeleton-rows" role="status" aria-label="Loading your designs"><span /><span /><span /></div>
      : view.name === "brand" ? <Brand studio={studio} canWrite={canWrite} reload={reload} />
      : view.name === "new" && canWrite ? <NewDesign me={me} studio={studio} start={view.start} onCancel={() => go({ name: "designs" })} onCreated={async (id, note) => { await reload(); go({ name: "design", id, note }); }} />
      : open ? <Editor key={open.id} me={me} studio={studio} design={open} jobs={jobs} note={view.name === "design" ? view.note : null} reload={reload} onBack={() => go({ name: "designs" })} />
      : <>
        {view.name === "design" && <Message text="This design could not be found." />}
        {!studio.brand.voice && canWrite && <div className="readiness-note"><strong>Start with your brand</strong><p className="small">Add your logo, colours and tone once, and every design will use them.</p><button type="button" className="btn btn-quiet" onClick={() => go({ name: "brand" })}>Set up your brand</button></div>}
        {studio.designs.length === 0 ? <div className="studio-empty"><h2>Your first design</h2><p>Say what you want to share and add a few facts. You&apos;ll get a draft to change and approve.</p>{canWrite && <button type="button" className="btn" onClick={() => go({ name: "new", start: EMPTY })}>Make a design</button>}</div>
          : <ul className="ds-grid">{studio.designs.map((d) => <li key={d.id}><button type="button" onClick={() => go({ name: "design", id: d.id, note: null })}>
            <SlidePreview format={d.format} slide={d.slides[0]!} index={0} total={d.slides.length} look={d.approvedBrand ?? studio.brand} width={d.format === "reel" ? 124 : 176} label="" />
            <strong>{d.title}</strong><span className="small">{FORMATS[d.format].label} · {d.missingConsentFor.length ? "Needs consent" : STATUS[d.status]}</span></button></li>)}</ul>}
      </>}
  </>;
}
export default function MediaPage() { return <AppShell>{(me) => meHas(me, "design_video") ? <DesignStudio me={me} /> : <PlanLocked feature="design_video" title="Design studio" />}</AppShell>; }
