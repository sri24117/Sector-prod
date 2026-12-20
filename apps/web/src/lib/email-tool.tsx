"use client";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "./api";
import { Field, Message, type Me } from "./ui";
import type { Asset } from "./content";

// Email campaigns go to the NGO's own Mailchimp or Brevo account as an unsent draft. SEctOr never
// sends email; the NGO's team reviews and sends it from their own tool (pricing handoff, 20 Dec 2026).

type Connection =
  | { connected: false; providers: { id: string; name: string }[] }
  | { connected: true; provider: string; providerName: string; audienceId: string | null; audiences: { id: string; name: string }[] };

export function EmailToolPanel({ me, asset, consentMissing }: { me: Me; asset?: Asset; consentMissing: boolean }) {
  const [connection, setConnection] = useState<Connection | null>(null);
  const [provider, setProvider] = useState("mailchimp"), [apiKey, setApiKey] = useState("");
  const [confirmed, setConfirmed] = useState(false), [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null), [success, setSuccess] = useState<string | null>(null);
  const owner = me.role === "owner", canWrite = me.role !== "viewer";

  const load = useCallback(async () => {
    try { setConnection(await api<Connection>("/connections/email-tool")); }
    catch (e) { setMessage(e instanceof ApiError ? e.message : "Could not load your email tool."); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setConfirmed(false); setSuccess(null); }, [asset?.id, asset?.revision]);

  async function run(fn: () => Promise<void>) {
    setBusy(true); setMessage(null); setSuccess(null);
    try { await fn(); } catch (e) { setMessage(e instanceof ApiError ? e.message : "Something went wrong. Try again."); } finally { setBusy(false); }
  }

  if (!connection) return <Message text={message} />;

  return (
    <div className="readiness-note email-tool">
      <strong>Your email tool</strong>
      <Message text={message} /><Message text={success} tone="ok" />
      {!connection.connected ? (
        owner ? (
          <details className="workspace-disclosure"><summary>Connect Mailchimp or Brevo</summary><form className="stack-3" onSubmit={(e) => { e.preventDefault(); void run(async () => { setConnection(await api<Connection>("/connections/email-tool", { method: "POST", body: { provider, apiKey } })); setApiKey(""); setSuccess("Email tool connected."); }); }}>
            <p className="small">Connect Mailchimp or Brevo. Approved campaigns go there as drafts, and your team sends them.</p>
            <Field label="Email tool">
              <select className="input" value={provider} onChange={(e) => setProvider(e.target.value)}>
                {connection.providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="API key" hint="Create a key in your email tool's account settings. SEctOr stores it encrypted and never shows it again.">
              <input className="input" type="password" autoComplete="off" required minLength={8} maxLength={500} value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
            </Field>
            <div className="actions"><button className="btn" disabled={busy}>{busy ? "Checking…" : "Connect"}</button></div>
          </form></details>
        ) : <p className="small">Ask an owner in your NGO to connect Mailchimp or Brevo.</p>
      ) : (
        <>
          <p className="small">
            Connected to {connection.providerName}.{" "}
            {owner && <button type="button" className="btn-link" disabled={busy} onClick={() => void run(async () => { await api("/connections/email-tool", { method: "DELETE" }); await load(); setSuccess("Email tool disconnected."); })}>Disconnect</button>}
          </p>
          {owner ? (
            <Field label="Send campaigns to this list">
              <select className="input" value={connection.audienceId ?? ""} disabled={busy} onChange={(e) => { const audienceId = e.target.value; void run(async () => { setConnection(await api<Connection>("/connections/email-tool", { method: "PATCH", body: { audienceId } })); setSuccess("Mailing list saved."); }); }}>
                <option value="" disabled>Choose a mailing list</option>
                {connection.audiences.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </Field>
          ) : !connection.audienceId && <p className="small">Ask an owner to choose the mailing list for campaigns.</p>}
          {!asset ? <p className="small">Choose a campaign to prepare its handoff. Manage triggers and delivery schedules in <a className="btn-link" href={connection.provider === "mailchimp" ? "https://admin.mailchimp.com/" : "https://app.brevo.com/"}>{connection.providerName}</a>.</p> : asset.status === "draft" ? (
            <p className="small">Approve this campaign first. Then you can send it to {connection.providerName} as a draft.</p>
          ) : canWrite && connection.audienceId && (
            <div className="stack-3">
              <label className="checkbox-row">
                <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
                I reviewed version {asset.revision} and want it created as a draft in {connection.providerName}.
              </label>
              <div className="actions">
                <button className="btn" disabled={busy || !confirmed || consentMissing} onClick={() => void run(async () => {
                  const out = await api<{ providerName: string; duplicate: boolean; recovered: boolean }>(`/content/${asset.id}/email-draft`, { method: "POST", body: { revision: asset.revision, confirm: true } });
                  setConfirmed(false);
                  setSuccess(out.recovered ? `Found the draft from your earlier try in ${out.providerName}. Check its text there before sending.` : out.duplicate ? `This version is already a draft in ${out.providerName}.` : `Draft created in ${out.providerName}. Your team can review and send it there.`);
                })}>{busy ? "Sending…" : `Create draft in ${connection.providerName}`}</button>
              </div>
              <p className="small muted">SEctOr never sends email. The campaign waits in {connection.providerName} until your team sends it.</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
