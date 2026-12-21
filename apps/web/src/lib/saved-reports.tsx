"use client";


import { useCallback, useEffect, useState } from "react";
import { api, API_URL } from "./api";
import { Message, Section, when } from "./ui";

interface SavedReport { id: string; status: string; createdAt: string; title: string; path: string }
interface WebsiteReport extends Pick<SavedReport, "id" | "status" | "createdAt"> { siteUrl: string }
interface ImpactReport extends Pick<SavedReport, "id" | "status" | "createdAt"> { kind: string; periodFrom: string; periodTo: string }

export function SavedReports({ recent = false }: { recent?: boolean }) {
  const [rows, setRows] = useState<SavedReport[]>([]);
  const [busy, setBusy] = useState(true), [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setBusy(true); setError(null);
    try {
      const [sites, access] = await Promise.all([api<WebsiteReport[]>("/reports"), api<{ addons: { addon: string; active: boolean }[] }>("/addons")]);
      const impact = access.addons.some(a => a.addon === "impact_reporting" && a.active) ? await api<ImpactReport[]>("/impact/reports") : [];
      setRows([
        ...sites.map(r => ({ ...r, title: r.siteUrl, path: "/reports/" + r.id })),
        ...impact.map(r => ({ ...r, title: r.kind + " report · " + r.periodFrom + " to " + r.periodTo, path: "/impact/reports/" + r.id })),
      ].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)));
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load reports."); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  return <Section title={recent ? "Recent reports" : "Saved report files"}>
    <Message text={error} />
    {busy ? <p role="status">Loading reports…</p> : !error && !rows.length && <p>Your generated website, impact and donor reports will appear here.</p>}
    {(recent ? rows.slice(0, 3) : rows).map(r => <div className="report-file-row" key={r.path}><div><strong>{r.title}</strong><p className="small muted">{when(r.createdAt)} · {r.status}</p></div>
      {r.status === "done" && <a className="btn-link" href={API_URL + r.path + "/pdf"}>Open PDF</a>}</div>)}
    {(error || rows.some(r => ["queued", "running"].includes(r.status))) && <div className="actions"><button className="btn-link" disabled={busy} onClick={() => void load()}>Refresh reports</button></div>}
  </Section>;
}
