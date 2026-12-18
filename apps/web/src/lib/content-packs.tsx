"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  PACK_SLOTS,
  canonical,
  type DeliveryMode,
} from "@sector/shared/content-packs";
import { api } from "./api";
import { Field, Message, PageHead, useGuard, type Me } from "./ui";
import type { Asset } from "./content";
import type { Capabilities } from "./capabilities";

import {
  month,
  type Pack,
  type Summary,
  type Counts,
  type Save,
} from "./content-packs/contracts";
import { BriefEditor } from "./content-packs/brief-editor";
import { ItemEditor } from "./content-packs/item-editor";

export function ContentPacks({ me }: { me: Me }) {
  const [caps, setCaps] = useState<Capabilities | null>(null),
    [list, setList] = useState<Summary[]>([]),
    [next, setNext] = useState<string | null>(null);
  const [pack, setPack] = useState<Pack | null>(null),
    [assets, setAssets] = useState<Asset[]>([]),
    [selectedItem, setSelectedItem] = useState("");
  const [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null),
    [success, setSuccess] = useState<string | null>(null);
  const [creating, setCreating] = useState(false),
    [name, setName] = useState(""),
    [period, setPeriod] = useState(month),
    [mode, setMode] = useState<DeliveryMode>("scripts_only");
  useEffect(() => {
    if (selectedItem) {
      const panel = document.getElementById("pack-item-panel");
      panel?.scrollIntoView({ block: "start" });
      panel?.focus({ preventScroll: true });
    }
  }, [selectedItem]);
  const guard = useGuard(setError),
    keys = useRef(new Map<string, string>()),
    canWrite = me.role !== "viewer";
  const open = useCallback(async (id: string, itemId?: string) => {
    const p = await api<Pack>(`/content-packs/${id}`);
    setPack(p);
    setCreating(false);
    setSelectedItem(itemId ?? "");
    window.history.replaceState(
      null,
      "",
      `/campaigns/packs?id=${encodeURIComponent(id)}${itemId ? `&item=${encodeURIComponent(itemId)}` : ""}`,
    );
  }, []);
  const refreshList = useCallback(async (after?: string) => {
    const result = await api<{ entries: Summary[]; nextCursor: string | null }>(
      `/content-packs${after ? `?after=${encodeURIComponent(after)}` : ""}`,
    );
    setList((old) => (after ? [...old, ...result.entries] : result.entries));
    setNext(result.nextCursor);
  }, []);
  useEffect(() => {
    void guard(async () => {
      try {
        const c = await api<Capabilities>("/organization/capabilities");
        setCaps(c);
        if (!c.contentPacks?.enabled) return;
        await refreshList();
        if (me.role !== "viewer") setAssets(await api<Asset[]>("/content"));
        const query = new URLSearchParams(window.location.search);
        if (query.get("id"))
          await open(query.get("id")!, query.get("item") ?? undefined);
      } finally {
        setLoading(false);
      }
    });
  }, [guard, refreshList, open, me.role]);
  const request: Save = async (path, body, method = "POST") => {
    if (method === "PATCH") return api(path, { method, body });
    const signature = `${path}:${canonical(body)}`;
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(signature),
    );
    const storage = `sector-pack-request:${Array.from(new Uint8Array(digest))
      .map((n) => n.toString(16).padStart(2, "0"))
      .join("")}`;
    let key = keys.current.get(signature) ?? sessionStorage.getItem(storage);
    if (!key) {
      key = crypto.randomUUID();
      keys.current.set(signature, key);
      sessionStorage.setItem(storage, key);
    }
    return api(path, { method, body, headers: { "Idempotency-Key": key } });
  };
  // A committed POST may be followed by a failed GET. Keep its receipt until
  // the refreshed UI is visible, so retrying cannot duplicate the committed action.
  const acknowledge = async (path: string, body: unknown) => {
    const signature = `${path}:${canonical(body)}`;
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(signature),
    );
    sessionStorage.removeItem(
      `sector-pack-request:${Array.from(new Uint8Array(digest))
        .map((n) => n.toString(16).padStart(2, "0"))
        .join("")}`,
    );
    keys.current.delete(signature);
  };
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await guard(action);
    } finally {
      setBusy(false);
    }
  };
  const save: Save = async (path, body, method) => {
    const result = await request(path, body, method);
    if (pack) setPack(await api<Pack>(`/content-packs/${pack.id}`));
    await refreshList();
    setAssets(me.role === "viewer" ? [] : await api<Asset[]>("/content"));
    if (method !== "PATCH") await acknowledge(path, body);
    setSuccess(
      "Saved. Current approvals and readiness have been checked again.",
    );
    return result;
  };
  const back = () => {
    setPack(null);
    setCreating(false);
    window.history.replaceState(null, "", "/campaigns/packs");
  };
  return (
    <div className="packs-workspace">
      <div className="workspace-page-head">
        <PageHead title="Monthly packs">
          Seven purposeful pieces. One clear path from brief to handoff.
        </PageHead>
        <Link className="btn btn-quiet" href="/campaigns">
          Campaign Studio
        </Link>
      </div>
      <Message text={error} />
      <Message text={success} tone="ok" />
      {pack && (
        <button
          type="button"
          className="btn btn-quiet"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              setPack(await api<Pack>(`/content-packs/${pack.id}`));
            })
          }
        >
          Refresh current versions · keep my input
        </button>
      )}
      {loading ? (
        <p role="status" className="workspace-loading">
          Opening monthly packs…
        </p>
      ) : !caps?.contentPacks?.enabled ? (
        <div className="studio-empty">
          <span className="status-badge">Organization pilot</span>
          <h2>A focused monthly production workflow</h2>
          <p>
            Monthly packs use Growth, Pro or Max content access and a separately
            enabled pilot. Ask your coordinator about access.
          </p>
          <Link className="btn" href="/content">
            Open Content Studio
          </Link>
        </div>
      ) : pack ? (
        <>
          <button type="button" className="btn-link" onClick={back}>
            ← All monthly packs
          </button>
          <div className="pack-title">
            <div>
              <span className="eyebrow">
                {pack.period} /{" "}
                {pack.deliveryMode === "scripts_only"
                  ? "Written scripts & stories"
                  : "Concierge · externally held files"}
              </span>
              <h2>{pack.name}</h2>
            </div>
            <span className="status-badge">
              {pack.lifecycle === "archived" ? "Archived" : "Pilot"}
            </span>
          </div>
          <Counters
            counters={pack.counters}
            rendered={pack.deliveryMode === "concierge_rendered"}
          />
          <p className="small muted">
            Manual delivery is a human record. It does not confirm publication
            or receipt. Times use Asia/Kolkata.
          </p>
          <BriefEditor
            key={pack.id}
            pack={pack}
            me={me}
            busy={busy}
            concierge={!!caps.contentPacks.concierge}
            save={save}
            run={run}
          />
          <div className="pack-section-heading">
            <div>
              <h2>The seven-piece checklist</h2>
              <p className="muted">
                Open an item to prepare, review or record its handoff.
              </p>
            </div>
            <span className="small">
              2 carousels · 2 reels · 2 stories · 1 case study
            </span>
          </div>
          <div className="pack-slots">
            {pack.items.map((item, index) => (
              <button
                type="button"
                className={`pack-slot ${selectedItem === item.id ? "is-selected" : ""} ${item.followUp ? "needs-action" : ""}`}
                key={item.id}
                aria-pressed={selectedItem === item.id}
                aria-controls="pack-item-panel"
                onClick={() => {
                  setSelectedItem(item.id);
                  window.history.replaceState(
                    null,
                    "",
                    `/campaigns/packs?id=${encodeURIComponent(pack.id)}&item=${encodeURIComponent(item.id)}`,
                  );
                }}
              >
                <span className="pack-slot-number">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <strong>{PACK_SLOTS[index]!.label}</strong>
                <span className="small">
                  {item.asset?.title ?? "No draft attached"}
                  {item.asset ? ` · source v${item.asset.revision}` : ""}
                </span>
                {item.assigneeUserId && <span className="small muted">{item.assigneeUserId === me.userId ? "Assigned to you" : "Assigned to a team member"}</span>}
                <span className="status-badge">{item.label}</span>
                {item.dueDate && (
                  <span className="small muted">Due {item.dueDate}</span>
                )}
              </button>
            ))}
          </div>
          {pack.items.find((i) => i.id === selectedItem) && (
            <ItemEditor
              key={selectedItem}
              pack={pack}
              item={pack.items.find((i) => i.id === selectedItem)!}
              assets={assets}
              me={me}
              busy={busy}
              save={save}
              run={run}
            />
          )}
        </>
      ) : creating ? (
        <div className="content-sheet pack-create">
          <button type="button" className="btn-link" onClick={back}>
            ← All monthly packs
          </button>
          <h2>Start with a simple brief</h2>
          <p>
            We’ll create seven empty checklist items. Drafts count toward your
            allowance only when you create them.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                const input = {
                  name,
                  period,
                  templateKey: "seven_asset_v1",
                  deliveryMode: mode,
                  brief: {
                    objective: "",
                    audience: "",
                    language: "",
                    facts: [],
                  },
                };
                const result = (await request("/content-packs", input)) as {
                  id: string;
                };
                await refreshList();
                await open(result.id);
                await acknowledge("/content-packs", input);
              });
            }}
          >
            <Field label="Pack name">
              <input
                className="input"
                required
                minLength={3}
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="January supporter stories"
              />
            </Field>
            <div className="form-grid">
              <Field label="Reporting month">
                <input
                  className="input"
                  type="month"
                  required
                  value={period}
                  onChange={(e) => setPeriod(e.target.value)}
                />
              </Field>
              <Field label="Delivery mode">
                <select
                  className="input"
                  value={mode}
                  onChange={(e) => setMode(e.target.value as DeliveryMode)}
                >
                  <option value="scripts_only">
                    Written scripts & stories
                  </option>
                  {caps.contentPacks.concierge && (
                    <option value="concierge_rendered">
                      Concierge · finished files reviewed externally
                    </option>
                  )}
                </select>
              </Field>
            </div>
            <p className="small muted">
              The month is fixed after creation. An incomplete brief is fine;
              the owner accepts the agreed scope before copy approval.
            </p>
            <button className="btn" disabled={busy}>
              Create seven-item pack
            </button>
          </form>
        </div>
      ) : (
        <>
          <div className="pack-intro content-sheet">
            <div>
              <span className="eyebrow">Monthly content pilot</span>
              <h2>Turn programme facts into a month of useful stories.</h2>
              <p>
                Agree the brief, review each version and keep a clear handoff
                history.
              </p>
            </div>
            {canWrite && (
              <button
                type="button"
                className="btn"
                onClick={() => setCreating(true)}
              >
                Create a monthly pack
              </button>
            )}
          </div>
          {!list.length ? (
            <div className="studio-empty">
              <h2>Your first pack starts here</h2>
              <p>
                Two carousel scripts, two reel scripts, two impact stories and
                one case study. Start with the facts you have.
              </p>
            </div>
          ) : (
            <div className="pack-list">
              {list.map((p) => (
                <button
                  type="button"
                  className="content-sheet pack-list-card"
                  key={p.id}
                  onClick={() => void run(() => open(p.id))}
                >
                  <div>
                    <span className="eyebrow">
                      {p.period} · {p.lifecycle}
                    </span>
                    <h2>{p.name}</h2>
                    <p className="small">
                      {p.deliveryMode === "scripts_only"
                        ? "Written scripts & stories"
                        : "Concierge · external file review"}
                    </p>
                  </div>
                  <span>
                    {p.counters.copyApproved}/7 copy approved ·{" "}
                    {p.deliveryMode === "concierge_rendered" ? `${p.counters.filesApproved}/7 files approved · ` : ""}
                    {p.counters.manuallyDelivered}/7 handed off{" "}
                    {p.counters.followUp ? `· ${p.counters.followUp} need follow-up ` : ""}
                    <span aria-hidden="true">↗</span>
                  </span>
                </button>
              ))}
            </div>
          )}
          {next && (
            <button
              className="btn btn-quiet"
              disabled={busy}
              onClick={() => void run(() => refreshList(next))}
            >
              Load more packs
            </button>
          )}
        </>
      )}
    </div>
  );
}
function Counters({
  counters: c,
  rendered,
}: {
  counters: Counts;
  rendered: boolean;
}) {
  return (
    <div className="studio-stats pack-counters">
      <div>
        <span>Checklist items</span>
        <strong>7</strong>
      </div>
      <div>
        <span>Current copy approvals</span>
        <strong>
          {c.copyApproved}
          <small>/7</small>
        </strong>
      </div>
      <div>
        <span>
          {rendered ? "Current file approvals" : "Finished visual assets"}
        </span>
        <strong>
          {rendered ? (
            <>
              {c.filesApproved}
              <small>/7</small>
            </>
          ) : (
            "—"
          )}
        </strong>
      </div>
      <div>
        <span>
          Manual handoffs{c.followUp ? ` · ${c.followUp} need follow-up` : ""}
        </span>
        <strong>
          {c.manuallyDelivered}
          <small>/7</small>
        </strong>
      </div>
    </div>
  );
}
