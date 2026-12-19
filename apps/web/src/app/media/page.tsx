"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, API_URL } from "../../lib/api";
import { AppShell, PageHead, Field, Section, Message, type Me } from "../../lib/ui";

interface Asset { id: string; title: string; status: string }
interface Job { id: string; title: string; format: string; status: string; error: string | null }

function MediaStudio({ me }: { me: Me }) {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const write = me.role !== "viewer" && !me.readOnlyDemo;
  const load = useCallback(() => api<Job[]>("/media/jobs").then(setJobs), []);
  useEffect(() => {
    void Promise.all([load(), api<{assets: Asset[]}>("/content/workspace").then(r => setAssets(r.assets.filter(a => a.status === "approved" || a.status === "exported")))]).catch(e => setMessage(e.message));
  }, [load]);
  const pending = jobs.some(j => j.status === "queued" || j.status === "running");
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => void load().catch(e => setMessage(e.message)), 3000);
    return () => clearInterval(timer);
  }, [pending, load]);
  return <><PageHead title="Design & video">Turn an approved headline into a square graphic or a six-second video card.</PageHead>
    <Message text={message}/>
    {write && <Section title="Create a title card">{assets.length ? <form onSubmit={async e => {
      e.preventDefault(); const data = new FormData(e.currentTarget); setBusy(true); setMessage(null);
      try { await api("/media/jobs",{method:"POST",body:{assetId:data.get("asset"),format:data.get("format")}}); await load(); }
      catch (err) { setMessage(err instanceof Error ? err.message : "Could not queue export."); } finally { setBusy(false); }
    }}><Field label="Approved content"><select name="asset">{assets.map(a => <option key={a.id} value={a.id}>{a.title}</option>)}</select></Field>
      <Field label="Output"><select name="format"><option value="png">Graphic · PNG</option><option value="mp4">Video · MP4</option></select></Field>
      <button className="btn" disabled={busy}>Create card</button>
    </form> : <p><Link href="/content">Approve a headline in Content Studio</Link> to create a card.</p>}</Section>}
    <Section title="Exports">{jobs.length === 0 && <p>No exports yet.</p>}{jobs.map(j => <p key={j.id}><strong>{j.title}</strong> · {j.format.toUpperCase()} · {j.error ?? j.status}{" "}{write && j.status === "done" && <a className="btn btn-quiet" href={API_URL + "/media/jobs/" + j.id + "/file"}>Download</a>}</p>)}</Section>
  </>;
}
export default function MediaPage() { return <AppShell>{me => <MediaStudio me={me}/>}</AppShell>; }

