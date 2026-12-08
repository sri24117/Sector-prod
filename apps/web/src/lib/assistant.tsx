"use client";

import { useContext, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api } from "./api";
import { WorkspaceSession } from "./ui";

type Turn = { role: "user" | "assistant"; text: string; links?: { label: string; href: string }[] };
const START: Turn = { role: "assistant", text: "What would you like to do? I can help with audits, content, campaigns, plans and comparing websites." };
export function Assistant() {
  const session = useContext(WorkspaceSession);
  const [open, setOpen] = useState(false), [message, setMessage] = useState("");
  const [turns, setTurns] = useState<Turn[]>([START]), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null), end = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); trigger.current?.focus(); } };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [open]);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [turns, busy]);
  async function send(text: string) {
    if (busy || !text.trim()) return;
    setBusy(true); setError(null); setMessage(""); setTurns((t) => [...t, { role: "user" as const, text }].slice(-24));
    try { const result = await api<{ text: string; links: Turn["links"] }>("/assistant", { method: "POST", body: { message: text } }); setTurns((t) => [...t, { role: "assistant", ...result }]); }
    catch { setError("The guide could not connect. Please try your question again."); setMessage(text); }
    finally { setBusy(false); input.current?.focus(); }
  }
  return <div className="assistant-anchor">
    {open && <section className="assistant-panel" role="dialog" aria-label="SEctOr product guide" onKeyDown={(e) => { if (e.key === "Escape") { setOpen(false); trigger.current?.focus(); } }}>
      <header className="assistant-head"><div><strong>SEctOr guide</strong><p className="small">App help · {session?.me.organizationName}</p></div><button className="icon-button" aria-label="Close product guide" onClick={() => { setOpen(false); trigger.current?.focus(); }}>×</button></header>
      <div className="assistant-transcript" role="log" aria-live="polite" aria-relevant="additions">
        {turns.map((turn, i) => <div className={`chat-message chat-${turn.role}`} key={i}><span className="small">{turn.role === "user" ? "You" : "SEctOr guide"}</span><p>{turn.text}</p>{turn.links && <div className="actions">{turn.links.map((link) => <Link key={link.href} href={link.href} onClick={() => setOpen(false)}>{link.label} ↗</Link>)}</div>}</div>)}
        {busy && <p className="small" role="status">Checking the workflow…</p>}<div ref={end} />
      </div>
      {turns.length === 1 && <div className="assistant-suggestions">{["How do I create a draft?", "What does my plan include?", "Compare competitors"].map((text) => <button key={text} className="btn btn-quiet" disabled={busy} onClick={() => void send(text)}>{text}</button>)}</div>}
      {error && <p className="notice notice-attention" role="alert">{error}</p>}
      <form className="assistant-compose" onSubmit={(e) => { e.preventDefault(); void send(message); }}><input ref={input} className="input" aria-label="Ask the SEctOr guide" placeholder="Ask about your next step…" value={message} maxLength={1200} onChange={(e) => setMessage(e.target.value)} /><button className="btn" disabled={busy || !message.trim()}>Send</button></form>
      <p className="assistant-footnote">Product guidance, not external AI. Messages stay in this session.</p>
    </section>}
    <button ref={trigger} className="assistant-trigger" aria-label={open ? "Hide SEctOr guide" : "Open SEctOr guide"} aria-expanded={open} onClick={() => setOpen((v) => !v)}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M9.8 9a2.3 2.3 0 0 1 4.5.6c0 1.7-2.3 1.7-2.3 3.4M12 16h.01" /></svg><span className="assistant-label">Ask SEctOr</span></button>
  </div>;
}
