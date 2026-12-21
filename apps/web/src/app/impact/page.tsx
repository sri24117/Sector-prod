"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { API_URL, api } from "../../lib/api";
import { AppShell, Field, Message, PageHead, Section, type Me } from "../../lib/ui";
import { currentMonthIst } from "@sector/shared/impact";

interface Access {
  addons: { addon: string; label: string; active: boolean; price: { monthly: number | null; annual: number | null } }[];
  csrAreas: { code: string; label: string }[];
}
interface Programme { id: string; name: string; indicators: { id: string; name: string; unit: string; archivedAt: string | null }[] }
interface Result { id: string; indicatorId: string; value: number; sourceLabel: string; reviewed: boolean; month: string }
interface Report { id: string; kind: string; template: string; periodFrom: string; periodTo: string; status: string; error: string | null }

function Reporting({ me }: { me: Me }) {
  const [access, setAccess] = useState<Access>();
  const [programmes, setProgrammes] = useState<Programme[]>([]);
  const [results, setResults] = useState<Result[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [month, setMonth] = useState(currentMonthIst());
  const [kind, setKind] = useState("impact");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const writer = me.role !== "viewer" && !me.readOnlyDemo;
  const impact = access?.addons.some(a => a.addon === "impact_reporting" && a.active);
  const donor = access?.addons.some(a => a.addon === "donor_reporting" && a.active);
  const indicators = programmes.flatMap(p => p.indicators.filter(i => !i.archivedAt).map(i => ({ ...i, label: p.name + " / " + i.name })));
  const load = useCallback(async () => {
    const info = await api<Access>("/addons");
    setAccess(info);
    if (!info.addons.some(a => a.addon === "impact_reporting" && a.active)) return;
    const [programmes, entries, history] = await Promise.all([
      api<Programme[]>("/impact/programs"), api<Result[]>("/impact/results?from=" + month + "&to=" + month), api<Report[]>("/impact/reports"),
    ]);
    setProgrammes(programmes); setResults(entries); setReports(history);
  }, [month]);
  useEffect(() => { void load().catch(e => setMessage(e.message)); }, [load]);
  const pending = reports.some(r => r.status === "queued" || r.status === "running");
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => void api<Report[]>("/impact/reports").then(setReports).catch(e => setMessage(e.message)), 4000);
    return () => clearInterval(timer);
  }, [pending]);
  async function save(path: string, body?: object, method = "POST") {
    setBusy(true); setMessage(null);
    try { await api(path, { body, method }); await load(); setMessage("Saved."); }
    catch (e) { setMessage(e instanceof Error ? e.message : "Could not save. Try again."); }
    finally { setBusy(false); }
  }
  function form(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    return (key: string) => String(data.get(key) ?? "").trim();
  }
  return <>
    <PageHead title="Impact & donor reports">Record monthly results, review their sources, and prepare a report.</PageHead>
    <Message text={message} />
    {!access && <button className="btn btn-quiet" onClick={() => void load().catch(e => setMessage(e.message))}>Refresh access</button>}
    {access && !impact && <Section title="Reporting add-ons">{access.addons.map(a => <p key={a.addon}><strong>{a.label}</strong> · {a.price.monthly ? "₹" + a.price.monthly + " per month" : "Contact the SEctOr team for pricing"}{a.price.annual ? " · ₹" + a.price.annual + " per year" : ""}</p>)}<p>Ask your SEctOr contact to activate reporting for this organization.</p><Link href="/reports">Back to Reports</Link></Section>}
    {impact && <>
      {writer && <Section title="Programme and indicators">
        <form onSubmit={e => { const get = form(e); void save("/impact/programs", { name: get("name"), csrArea: get("area") || null }); }}>
          <Field label="Programme name"><input name="name" required maxLength={120}/></Field>
          <Field label="CSR area"><select name="area"><option value="">Select if applicable</option>{access?.csrAreas.map(a => <option key={a.code} value={a.code}>{a.label}</option>)}</select></Field>
          <button className="btn" disabled={busy}>Add programme</button>
        </form>
        {programmes.length > 0 && <form onSubmit={e => { const get = form(e); void save("/impact/programs/" + get("programme") + "/indicators", { name: get("name"), unit: get("unit"), kind: get("kind"), measurementMethod: get("method") || null }); }}>
          <Field label="Programme"><select name="programme">{programmes.map(p => <option value={p.id} key={p.id}>{p.name}</option>)}</select></Field>
          <Field label="Indicator name"><input name="name" required maxLength={120}/></Field>
          <Field label="Indicator kind"><select name="kind">{["activity","output","outcome"].map(k => <option key={k}>{k}</option>)}</select></Field>
          <Field label="Unit"><select name="unit">{["count","inr","percent"].map(k => <option key={k}>{k}</option>)}</select></Field>
          <Field label="Measurement method (required for outcomes)"><input name="method"/></Field>
          <button className="btn" disabled={busy}>Add indicator</button>
        </form>}
      </Section>}
      <Section title="Monthly results">
        <Field label="Month"><input type="month" value={month} max={currentMonthIst()} onChange={e => { if (e.target.value) setMonth(e.target.value); }}/></Field>
        {writer && indicators.length > 0 && <form onSubmit={e => { const get = form(e); void save("/impact/indicators/" + get("indicator") + "/results/" + month, { value: get("value"), sourceLabel: get("source") }, "PUT"); }}>
          <Field label="Indicator"><select name="indicator">{indicators.map(i => <option value={i.id} key={i.id}>{i.label} ({i.unit})</option>)}</select></Field>
          <Field label="Measured value"><input type="number" min="0" step="any" name="value" required/></Field>
          <Field label="Source"><input name="source" required placeholder="Attendance register"/></Field>
          <button disabled={busy} className="btn">Save monthly result</button>
        </form>}
        {!results.length && <p>No results recorded for this month.</p>}
        {results.map(r => <p key={r.id}><strong>{indicators.find(i => i.id === r.indicatorId)?.label ?? "Archived indicator"}</strong> · {r.value} · {r.sourceLabel} · {r.reviewed ? "Reviewed" : "Awaiting review"}{" "}{!r.reviewed && me.role === "owner" && writer && <button className="btn btn-quiet" disabled={busy} onClick={() => void save("/impact/results/" + r.id + "/review")}>Confirm review</button>}</p>)}
      </Section>
      <Section title="Reports">
        {writer && <form onSubmit={e => { const get = form(e); void save("/impact/reports", {kind: kind === "impact" ? "impact" : "donor", template: kind === "csr" ? "csr" : "general", from: get("from"), to: get("to"), ...(kind !== "impact" && { funderName: get("funder"), amountSanctioned: get("sanctioned") || null, amountUtilised: get("used") || null })}); }}>
          <Field label="Report type"><select value={kind} onChange={e => setKind(e.target.value)}><option value="impact">Impact report</option>{donor && <><option value="donor">Donor report</option><option value="csr">CSR report</option></>}</select></Field>
          {kind !== "impact" && <><Field label="Funder name"><input required name="funder"/></Field><Field label="Amount sanctioned (₹)"><input name="sanctioned" type="number" min="0" step=".01"/></Field><Field label="Amount used (₹)"><input name="used" type="number" min="0" step=".01"/></Field></>}
          <Field label="From month"><input type="month" name="from" defaultValue={month} max={currentMonthIst()} required/></Field>
          <Field label="Through month"><input type="month" name="to" defaultValue={month} max={currentMonthIst()} required/></Field>
          <button className="btn" disabled={busy || pending}>Prepare PDF</button>
        </form>}
        {reports.map(r => <p key={r.id}>{r.kind} · {r.periodFrom} to {r.periodTo} · {r.error ?? r.status}{" "}{r.status === "done" && <a className="btn btn-quiet" href={API_URL + "/impact/reports/" + r.id + "/pdf"}>Download PDF</a>}</p>)}
      </Section>
    </>}
  </>;
}
export default function ImpactPage() { return <AppShell>{me => <Reporting me={me}/>}</AppShell>; }

