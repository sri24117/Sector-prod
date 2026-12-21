"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "../../lib/api";
import { downloadText } from "../../lib/content";
import { AppShell, Message, PageHead, type Me } from "../../lib/ui";
import { SavedReports } from "../../lib/saved-reports";
import { Brand, type BrandMemory } from "../media/brand";
import { Thumb } from "../media/preview";
import "../media/studio.css";

function Storage({ me }: { me: Me }) {
  const [tab, setTab] = useState("Brand memory");
  const [editing, setEditing] = useState(false);
  const canEdit = me.role !== "viewer" && !me.readOnlyDemo;
  const [memory, setMemory] = useState<BrandMemory | null>(null), [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => { setMemory(await api<BrandMemory>("/storage/brand")); setError(null); }, []);
  const refresh = useCallback(() => load().catch(e => setError(e.message)), [load]);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    const sync = () => setTab(window.location.hash === "#reports" ? "Reports" : "Brand memory");
    sync(); window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  const logo = memory?.files.find(f => f.id === memory.brand.logoId);
  const pictures = memory?.files.filter(f => f.kind === "photo" || f.kind === "ai_picture") ?? [];
  function download() {
    if (!memory) return;
    const { brand, files } = memory;
    const logo = files.find(f => f.id === brand.logoId)?.name;
    downloadText("Brand memory", [brand.name, "Content skills and voice", brand.voice, "Design guidelines", brand.designNotes,
      "Colours", brand.primary + " / " + brand.accent, "Logo", logo ?? "None selected", "Brand files", ...files.map(f => f.kind + " — " + f.name)].join("\n\n"));
  }
  return <>
    <PageHead title="Storage">Your organization’s brand memory, files and saved reports.</PageHead>
    <div className="segmented-control" role="group" aria-label="Storage sections">{["Brand memory", "Reports"].map(t =>
      <button key={t} type="button" aria-pressed={t === tab} onClick={() => { window.location.hash = t === "Reports" ? "reports" : "brand"; }}>{t}</button>)}</div>
    {tab === "Reports" ? <SavedReports /> : <>
      <Message text={error} />
      {error && <button className="btn" onClick={() => void refresh()}>Retry</button>}
      {memory ? <section className="brand-sheet">
        <header>{logo && <Thumb file={logo} />}<h2>{memory.brand.name}</h2></header>
        <div className="brand-colours">{[["Main", memory.brand.primary], ["Accent", memory.brand.accent]].map(([label, colour]) =>
          <span key={label}><i style={{ backgroundColor: colour }} />{label} · {colour}</span>)}</div>
        <h3>Content skills and voice</h3><p>{memory.brand.voice || "Add the words and tone your team uses."}</p>
        {memory.brand.designNotes && <><h3>Design guidelines</h3><p>{memory.brand.designNotes}</p></>}
        <h3>Brand files · {memory.files.length}</h3>
        {pictures.length > 0 && <div className="brand-thumbnails">{pictures.slice(0, 4).map(f => <Thumb key={f.id} file={f} />)}</div>}
        <div className="actions"><button type="button" className="btn" aria-expanded={editing} onClick={() => setEditing(!editing)}>{editing ? "Close brand details" : canEdit ? "Edit brand memory" : "View brand files"}</button>
          <button className="btn-link" onClick={download}>Download memory file</button></div>
        {editing && <Brand studio={memory} canWrite={canEdit} reload={load} />}
      </section> : !error && <p role="status">Loading brand memory…</p>}
    </>}
  </>;
}
export default function Page() { return <AppShell>{me => <Storage key={me.organizationId} me={me} />}</AppShell>; }
