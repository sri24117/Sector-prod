"use client";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "../../lib/api";
import { Message, Section, when } from "../../lib/ui";

// Sessions and devices (backend PR #33, B2): GET /auth/sessions lists this user's
// unexpired sessions; DELETE /auth/sessions/:id and POST /auth/sessions/revoke-others end them.
// The API records no device names, so each row says when it signed in and marks this device.

interface SessionRow { id: string; createdAt: string; expiresAt: string; current: boolean }

export function SessionsCard() {
  const [rows, setRows] = useState<SessionRow[] | null>(null);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setRows(await api<SessionRow[]>("/auth/sessions")); }
    catch (e) {
      // An API without session management yet answers 404: leave the card out rather than show an error.
      if (e instanceof ApiError && e.status === 404) setHidden(true);
      else setMsg(e instanceof Error ? e.message : "Could not load your sessions.");
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function act(key: string, fn: () => Promise<string>) {
    setBusy(key); setMsg(null); setOk(null);
    try { setOk(await fn()); await load(); }
    catch (e) { setMsg(e instanceof Error ? e.message : "Something went wrong. Try again."); }
    finally { setBusy(null); }
  }

  function signOut(row: SessionRow) {
    if (row.current) {
      if (!window.confirm("Sign out of this device? You will need to log in again.")) return;
      void act(row.id, async () => { await api(`/auth/sessions/${row.id}`, { method: "DELETE" }); window.location.href = "/login"; return ""; });
      return;
    }
    if (!window.confirm("Sign out this device? Anyone using it will need to log in again.")) return;
    void act(row.id, async () => { await api(`/auth/sessions/${row.id}`, { method: "DELETE" }); return "That device is signed out."; });
  }

  function signOutOthers() {
    if (!window.confirm("Sign out every other device? This device stays signed in.")) return;
    void act("others", async () => {
      const r = await api<{ revoked: number }>("/auth/sessions/revoke-others", { method: "POST" });
      return r.revoked === 1 ? "1 other device is signed out." : `${r.revoked} other devices are signed out.`;
    });
  }

  if (hidden) return null;
  const others = rows?.filter((r) => !r.current).length ?? 0;

  return (
    <Section title="Sessions and devices" id="sessions">
      <div className="sessions-card">
        <p className="muted prose">Everywhere you are signed in to SEctOr. If you don&apos;t recognise one, sign it out and change your password.</p>
        <Message text={msg} />
        <Message text={ok} tone="ok" />
        {rows === null && !msg && <div className="skeleton-rows" role="status" aria-label="Loading sessions"><span /><span /></div>}
        {rows && (
          <ul className="session-list">
            {rows.map((r) => (
              <li key={r.id} className="session-row">
                <span className="session-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="4.5" width="18" height="12" rx="2" /><path d="M8.5 20h7M12 16.5V20" />
                  </svg>
                </span>
                <span className="session-main">
                  <strong>{r.current ? "This device" : "Another device"}</strong>
                  <span className="small">Signed in {when(r.createdAt)} · expires {when(r.expiresAt)}</span>
                </span>
                <button type="button" className="btn btn-quiet btn-sm" disabled={busy !== null} onClick={() => signOut(r)}>
                  {busy === r.id ? "Signing out…" : "Sign out"}
                </button>
              </li>
            ))}
          </ul>
        )}
        {others > 0 && (
          <div className="actions">
            <button type="button" className="btn btn-quiet" disabled={busy !== null} onClick={signOutOthers}>
              {busy === "others" ? "Signing out…" : "Sign out other devices"}
            </button>
          </div>
        )}
      </div>
    </Section>
  );
}
