"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { WorkflowStatus } from "@sector/shared/readiness";
import { api } from "./api";
import type { Capabilities } from "./capabilities";
import { Message, Section } from "./ui";

const STATUS_LABELS: Record<WorkflowStatus, string> = { ready: "Ready to use", configured: "Configured", setup: "Needs setup", unavailable: "Coming soon", locked: "Not included" };

export function PlanReadiness() {
  const [caps, setCaps] = useState<Capabilities | null>(null);
  const [error, setError] = useState(false), [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"all" | WorkflowStatus>("all");
  const load = useCallback(async () => {
    setLoading(true); setError(false);
    try { setCaps(await api<Capabilities>("/organization/capabilities", { signal: AbortSignal.timeout(15_000) })); }
    catch { setError(true); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const rows = caps?.workflows ?? [];
  const count = (status: WorkflowStatus) => rows.filter((row) => row.status === status).length;
  return <Section title="Your workflow readiness" id="readiness">
    <div className="readiness-head"><p className="muted prose">See what you can use now, what needs a connection, and what is still coming. Configuration does not prove a successful provider run.</p><button className="btn btn-quiet" onClick={() => void load()} disabled={loading}>{loading ? "Checking…" : "Refresh status"}</button></div>
    {error && <Message text="Could not check current readiness. Check your connection, then refresh status to try again." />}
    {loading && !caps && <p role="status" className="small muted">Checking your plan and connections…</p>}
    {caps && <>
      <div className="readiness-summary" aria-label="Workflow readiness summary">
        <div><span className="readiness-number">{count("ready")}</span><span>Ready to use</span><small>No provider setup needed</small></div>
        <div><span className="readiness-number">{count("configured")}</span><span>Configured</span><small>Verify with your first run</small></div>
        <div><span className="readiness-number">{count("setup")}</span><span>Need setup</span><small>Connect or verify first</small></div>
      </div>
      <div className="readiness-filters" role="group" aria-label="Filter workflows">
        {(["all", "ready", "configured", "setup", "unavailable", "locked"] as const).map((value) => <button key={value} className="readiness-filter" aria-pressed={filter === value} onClick={() => setFilter(value)}>{value === "all" ? "All workflows" : STATUS_LABELS[value]}<span>{value === "all" ? rows.length : count(value)}</span></button>)}
      </div>
      {error && <p className="small muted">Showing the last successful check. These statuses may have changed.</p>}
      <div className="readiness-grid" aria-busy={loading}>{rows.filter((row) => filter === "all" || row.status === filter).map((row) => <Link key={row.id} href={row.status === "locked" ? "/plan#features" : row.id === "peers" && row.status === "setup" ? "/account" : row.href} className="readiness-card" data-state={row.status}>
        <strong>{row.label}<span aria-hidden="true">↗</span></strong>
        <span className="status-badge" data-readiness={row.status}>{STATUS_LABELS[row.status]}</span>
        <p className="small">{row.detail}</p><span className="readiness-action">{row.action}</span>
      </Link>)}</div>
      {filter !== "all" && count(filter) === 0 && <p className="readiness-empty" role="status">No workflows in this category. <button className="btn-link" onClick={() => setFilter("all")}>Show all workflows</button></p>}
    </>}
  </Section>;
}
