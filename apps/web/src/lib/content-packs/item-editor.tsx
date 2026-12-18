"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  PACK_SLOTS,
  type PackFile,
  type FileRole,
} from "@sector/shared/content-packs";
import { api } from "../api";
import { Field, Message, type Me } from "../ui";
import { downloadText, type Asset } from "../content";
import {
  formatName,
  roles,
  when,
  type Pack,
  type Item,
  type History,
  type Readiness,
  type Save,
} from "./contracts";

export function ItemEditor({
  pack,
  item,
  assets,
  me,
  busy,
  save,
  run,
}: {
  pack: Pack;
  item: Item;
  assets: Asset[];
  me: Me;
  busy: boolean;
  save: Save;
  run: (fn: () => Promise<void>) => Promise<void>;
}) {
  const [source, setSource] = useState(item.sourceAssetId ?? ""),
    [assignee, setAssignee] = useState(item.assigneeUserId ?? ""),
    [due, setDue] = useState(item.dueDate ?? ""),
    [quotes, setQuotes] = useState(item.quotedBeneficiaryRefs.join("\n"));
  const [title, setTitle] = useState(""),
    [body, setBody] = useState(""),
    [facts, setFacts] = useState(""),
    [people, setPeople] = useState(""),
    [nobody, setNobody] = useState(false);
  const [attested, setAttested] = useState(false),
    [fileAttested, setFileAttested] = useState(false),
    [reviewNote, setReviewNote] = useState("");
  const [files, setFiles] = useState<PackFile[]>([]),
    [productionNote, setProductionNote] = useState("");
  const [history, setHistory] = useState<History>({
    entries: [],
    nextCursor: null,
  });
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [material, setMaterial] = useState(""),
    [reference, setReference] = useState(""),
    [deliveredAt, setDeliveredAt] = useState(""),
    [supersedes, setSupersedes] = useState(""),
    [correction, setCorrection] = useState("");
  const path = `/content-packs/${pack.id}/items/${item.id}`,
    write = me.role !== "viewer",
    active = write && pack.lifecycle === "active",
    rendered = pack.deliveryMode === "concierge_rendered";
  const slot = PACK_SLOTS.find((s) => s.key === item.slotKey)!;
  const loadHistory = useCallback(
    async (before?: string) => {
      const h = await api<History>(
        `${path}/history${before ? `?before=${encodeURIComponent(before)}` : ""}`,
      );
      setHistory((old) =>
        before ? { ...h, entries: [...old.entries, ...h.entries] } : h,
      );
    },
    [path],
  );
  useEffect(() => {
    void loadHistory().catch(() =>
      setHistoryError(
        "History could not be loaded. Refresh it before selecting an earlier version.",
      ),
    );
  }, [
    loadHistory,
    item.copyReview?.id,
    item.finalReview?.id,
    item.artifact?.id,
    pack.counters.manuallyDelivered,
  ]);
  useEffect(() => {
    setAttested(false);
    setFileAttested(false);
  }, [item.asset?.revision, pack.briefRevision, item.artifact?.id]);
  const lines = (value: string) =>
    value
      .split("\n")
      .map((v) => v.trim())
      .filter(Boolean);
  const review = (stage: "copy" | "final", decision: string) =>
    run(async () => {
      await save(`${path}/${stage}-reviews`, {
        expectedBriefRevision: pack.briefRevision,
        expectedItemRevision: item.revision,
        expectedAssetRevision: item.asset?.revision,
        decision,
        note: reviewNote,
        attested: stage === "copy" ? attested : fileAttested,
        ...(stage === "final" ? { artifactVersionId: item.artifact?.id } : {}),
      });
      await loadHistory().catch(() =>
        setHistoryError("Saved. History could not refresh; use Retry history."),
      );
      setAttested(false);
      setFileAttested(false);
    });
  const reviewOptions = history.entries.filter(
    (e) =>
      e.event === "review" &&
      e.decision === "approved" &&
      (e.stage === "copy" || e.stage === "final"),
  );
  const currentReview = rendered ? item.finalReview : item.copyReview;
  const selectedReview = reviewOptions.find(
    (r) => r.id === (material || currentReview?.id),
  );
  return (
    <section
      id="pack-item-panel"
      tabIndex={-1}
      className="content-sheet pack-item-panel"
      aria-label={`${slot.label} workflow`}
    >
      <div className="pack-section-heading">
        <div>
          <span className="eyebrow">
            {formatName[item.type]} · item v{item.revision}
          </span>
          <h2>{slot.label}</h2>
        </div>
        <span className="status-badge">{item.label}</span>
      </div>
      {item.followUp && (
        <div className="readiness-note" role="status">
          <strong>Follow-up needed</strong>
          <p>
            A manual handoff is recorded, but its eligibility or current
            material needs attention. Check the blockers and history before
            taking further action.
          </p>
        </div>
      )}
      {active && (
        <details open={!item.sourceAssetId}>
          <summary>1. Source draft & responsibility</summary>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await save(
                  path,
                  {
                    expectedItemRevision: item.revision,
                    sourceAssetId: source || null,
                    assigneeUserId: assignee || null,
                    dueDate: due || null,
                    quotedBeneficiaryRefs: lines(quotes),
                  },
                  "PATCH",
                );
              });
            }}
          >
            <Field label="Existing source draft">
              <select
                className="input"
                value={source}
                onChange={(e) => setSource(e.target.value)}
              >
                <option value="">No source attached</option>
                {assets
                  .filter((a) => a.kind === slot.kind)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.title} · v{a.revision}
                      {pack.items.some(
                        (i) => i.id !== item.id && i.sourceAssetId === a.id,
                      )
                        ? " · used in another slot"
                        : ""}
                    </option>
                  ))}
              </select>
            </Field>
            <div className="form-grid">
              <Field label="Responsible member">
                <select
                  className="input"
                  value={assignee}
                  onChange={(e) => setAssignee(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {pack.members
                    .filter((m) => m.role !== "viewer")
                    .map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.userId === me.userId ? `${me.name} (you)` : m.userId}{" "}
                        · {m.role}
                      </option>
                    ))}
                </select>
              </Field>
              <Field label="Due date">
                <input
                  className="input"
                  type="date"
                  value={due}
                  onChange={(e) => setDue(e.target.value)}
                />
              </Field>
            </div>
            <Field label="People directly quoted · one declared source name per line">
              <textarea
                className="input"
                value={quotes}
                onChange={(e) => setQuotes(e.target.value)}
                placeholder="These names must also be declared on the source. Quote consent is checked separately."
              />
            </Field>
            <button className="btn btn-quiet" disabled={busy}>
              Save source & responsibility
            </button>
          </form>
        </details>
      )}
      {active && !item.asset && (
        <details>
          <summary>Or create one new source draft</summary>
          <p className="small muted">
            Creates one {slot.kind.replaceAll("_", " ")} and uses one piece of
            this month’s existing content allowance.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                const created = (await save(`${path}/draft`, {
                  expectedItemRevision: item.revision,
                  title,
                  body,
                  facts: lines(facts),
                  beneficiaryRefs: lines(people),
                  noBeneficiaryIdentified: nobody,
                })) as { id: string };
                setSource(created.id);
              });
            }}
          >
            <Field label="Draft title">
              <input
                className="input"
                required
                minLength={3}
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </Field>
            <Field label="Script / story copy">
              <textarea
                className="input"
                rows={6}
                required
                minLength={3}
                maxLength={20000}
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </Field>
            <Field label="Source facts · one per line">
              <textarea
                className="input"
                required
                value={facts}
                onChange={(e) => setFacts(e.target.value)}
              />
            </Field>
            <Field label="People identified · one per line">
              <textarea
                className="input"
                value={people}
                onChange={(e) => {
                  setPeople(e.target.value);
                  setNobody(false);
                }}
              />
            </Field>
            <label className="pack-check">
              <input
                type="checkbox"
                checked={nobody}
                onChange={(e) => setNobody(e.target.checked)}
              />
              No beneficiary is identified in this draft.
            </label>
            <button
              className="btn"
              disabled={busy || (!people.trim() && !nobody)}
            >
              Create & attach this draft
            </button>
          </form>
        </details>
      )}
      {item.asset && (
        <div className="pack-source">
          <h3>2. Review the source copy</h3>
          <span className="small muted">
            {item.asset.title} · source v{item.asset.revision}
          </span>
          {write && (
            <>
              <p className="draft-body">{item.asset.body}</p>
              <p className="small">
                <strong>Source facts:</strong> {item.asset.facts?.join(" · ")}
              </p>
              <p className="small">
                <strong>People declared:</strong>{" "}
                {item.asset.beneficiaryRefs?.join(", ") || "None"}
              </p>
              <Link
                className="btn-link"
                href={`/content?asset=${encodeURIComponent(item.asset.id)}&pack=${encodeURIComponent(pack.id)}&item=${encodeURIComponent(item.id)}`}
              >
                Edit in Content Studio →
              </Link>
            </>
          )}
          {me.role === "owner" && active && (
            <div className="pack-review">
              <Field label="Review note">
                <textarea
                  className="input"
                  maxLength={2000}
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                />
              </Field>
              <label className="pack-check">
                <input
                  type="checkbox"
                  checked={attested}
                  onChange={(e) => setAttested(e.target.checked)}
                />
                I checked this version against the saved brief, source facts and
                beneficiary/quote declarations.
              </label>
              <div className="actions">
                <button
                  className="btn"
                  disabled={busy || !attested}
                  onClick={() => void review("copy", "approved")}
                >
                  Approve copy for this pack
                </button>
                <button
                  className="btn btn-quiet"
                  disabled={busy}
                  onClick={() => void review("copy", "changes_requested")}
                >
                  Request copy changes
                </button>
                {item.copyAccepted && (
                  <button
                    className="btn-link"
                    disabled={busy}
                    onClick={() => void review("copy", "withdrawn")}
                  >
                    Withdraw copy approval
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
      {rendered && (
        <>
          <ReadinessBox
            title="Local rendering readiness"
            value={item.renderReadiness}
          />
          {active && (
            <details>
              <summary>3. Register an external file version</summary>
              <p className="small">
                Render locally only after checking readiness. Use brand graphics
                and aggregate facts; beneficiary photos, identifiable footage
                and voices are unsupported. SEctOr stores this manifest, with no
                uploaded media.
              </p>
              <p className="small muted">
                Required for this format:{" "}
                {(pack.brief.scope.outputs[item.type] ?? [])
                  .map((r) => `${r.count} ${r.role}`)
                  .join(", ") || "Agree outputs in the brief first."}{" "}
                Hashes, MIME and measurements are operator-reported.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(async () => {
                    await save(`${path}/artifacts`, {
                      expectedItemRevision: item.revision,
                      sourceCopyReviewId: item.copyReview?.id,
                      files,
                      productionNote,
                    });
                    setFiles([]);
                    setProductionNote("");
                  });
                }}
              >
                <div className="pack-file-list">
                  {files.map((file, index) => (
                    <FileEditor
                      key={index}
                      file={file}
                      index={index}
                      change={(value) =>
                        setFiles(files.map((f, i) => (i === index ? value : f)))
                      }
                      remove={() =>
                        setFiles(files.filter((_, i) => i !== index))
                      }
                    />
                  ))}
                </div>
                <button
                  type="button"
                  className="btn btn-quiet"
                  disabled={busy || files.length >= 25}
                  onClick={() =>
                    setFiles([
                      ...files,
                      {
                        role: "text",
                        filename: "",
                        reportedMimeType: "text/plain",
                        reportedSha256: "",
                        restrictedReference: "",
                      },
                    ])
                  }
                >
                  Add file entry
                </button>
                <Field label="Production note">
                  <textarea
                    className="input"
                    value={productionNote}
                    maxLength={2000}
                    onChange={(e) => setProductionNote(e.target.value)}
                  />
                </Field>
                <button
                  className="btn"
                  disabled={busy || item.copyReview?.decision !== "approved"}
                >
                  Register immutable file version
                </button>
              </form>
            </details>
          )}
          {item.artifact && (
            <div className="pack-source">
              <h3>External files · version {item.artifact.version}</h3>
              <p className="small">
                Review the actual files in your agreed private channel. The
                fields below are reported by the helper.
              </p>
              {write && (
                <>
                  <ul className="pack-manifest">
                    {item.artifact.files?.map((f, i) => (
                      <li key={i}>
                        <strong>{f.filename}</strong>
                        <span>
                          {f.role} · {f.reportedMimeType}
                          {f.reportedWidth
                            ? ` · ${f.reportedWidth} × ${f.reportedHeight}`
                            : ""}
                          {f.reportedDurationSeconds
                            ? ` · ${f.reportedDurationSeconds}s`
                            : ""}
                        </span>
                        <span className="small">
                          Reported SHA-256: {f.reportedSha256}
                        </span>
                        <span>Private reference: {f.restrictedReference}</span>
                      </li>
                    ))}
                  </ul>
                  <p>{item.artifact.productionNote}</p>
                </>
              )}
              {me.role === "owner" && active && (
                <div className="pack-review">
                  <label className="pack-check">
                    <input
                      type="checkbox"
                      checked={fileAttested}
                      onChange={(e) => setFileAttested(e.target.checked)}
                    />
                    I reviewed these actual external files against the accepted
                    copy. They introduce no undeclared people, unsupported
                    figures, beneficiary photos, identifiable footage or voices.
                  </label>
                  <div className="actions">
                    <button
                      className="btn"
                      disabled={busy || !fileAttested}
                      onClick={() => void review("final", "approved")}
                    >
                      Approve file version {item.artifact.version}
                    </button>
                    <button
                      className="btn btn-quiet"
                      disabled={busy}
                      onClick={() => void review("final", "changes_requested")}
                    >
                      Request file changes
                    </button>
                    {item.finalAccepted && (
                      <button
                        className="btn-link"
                        disabled={busy}
                        onClick={() => void review("final", "withdrawn")}
                      >
                        Withdraw file approval
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
      <ReadinessBox
        title="Manual handoff readiness"
        value={item.handoffReadiness}
      />
      {write && (
        <details>
          <summary>
            {rendered ? "4" : "3"}. Record an already performed manual handoff
          </summary>
          <p className="small">
            Deliver through the NGO’s agreed private channel, then record it
            here. A past handoff can be recorded even when it needs follow-up.
            Nothing is sent by this form.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                if (!selectedReview)
                  throw new Error(
                    "Choose the approved material that was actually delivered.",
                  );
                await save(`${path}/deliveries`, {
                  deliveryKind:
                    selectedReview.stage === "final" ? "files" : "text",
                  materialReviewId: selectedReview.id,
                  ...(selectedReview.artifactVersionId
                    ? { artifactVersionId: selectedReview.artifactVersionId }
                    : {}),
                  deliveredAt: new Date(deliveredAt).toISOString(),
                  deliveryReference: reference,
                  ...(supersedes
                    ? { supersedesId: supersedes, correctionReason: correction }
                    : {}),
                });
                await loadHistory().catch(() =>
                  setHistoryError(
                    "Saved. History could not refresh; use Retry history.",
                  ),
                );
                setReference("");
                setDeliveredAt("");
              });
            }}
          >
            <Field label="Approved material actually delivered">
              <select
                className="input"
                required
                value={material || currentReview?.id || ""}
                onChange={(e) => setMaterial(e.target.value)}
              >
                <option value="">Select an approved version</option>
                {reviewOptions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.stage === "final" ? "Files" : "Copy"} · {when(r.at)} ·{" "}
                    {r.id === currentReview?.id
                      ? "latest review"
                      : "historical review"}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Actual delivery time · enter your local time">
              <input
                className="input"
                type="datetime-local"
                required
                value={deliveredAt}
                onChange={(e) => setDeliveredAt(e.target.value)}
              />
            </Field>
            <Field label="Private handoff reference / note">
              <textarea
                className="input"
                required
                minLength={3}
                maxLength={2048}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="Where and how the NGO received this version. Do not paste public beneficiary links."
              />
            </Field>
            <Field label="Correction / redelivery of a previous record">
              <select
                className="input"
                value={supersedes}
                onChange={(e) => setSupersedes(e.target.value)}
              >
                <option value="">New material handoff</option>
                {history.entries
                  .filter(
                    (e) =>
                      e.event === "delivery" &&
                      !history.entries.some((n) => n.supersedesId === e.id),
                  )
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      Record from {when(r.at)}
                    </option>
                  ))}
              </select>
            </Field>
            {supersedes && (
              <Field label="Reason for correction or redelivery">
                <textarea
                  className="input"
                  required
                  minLength={3}
                  maxLength={2000}
                  value={correction}
                  onChange={(e) => setCorrection(e.target.value)}
                />
              </Field>
            )}
            <button className="btn" disabled={busy || !selectedReview}>
              Record manual handoff
            </button>
          </form>
        </details>
      )}
      {write && item.copyAccepted && item.asset && (
        <button
          className="btn btn-quiet"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const check = await api<Readiness>(`${path}/handoff-readiness`);
              if (!check.allowed && !rendered)
                throw new Error(check.reasons.join(" "));
              const exported = await api<{ title: string; body: string }>(
                `/content/${item.asset!.id}/export`,
                { method: "POST" },
              );
              downloadText(exported.title, exported.body);
            })
          }
        >
          Download approved source text
        </button>
      )}
      <Message text={historyError} />
      {historyError && (
        <button
          className="btn btn-quiet"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await loadHistory();
              setHistoryError(null);
            })
          }
        >
          Retry history
        </button>
      )}
      <details className="pack-history">
        <summary>
          Version & handoff history · {history.entries.length}
          {history.nextCursor ? "+" : ""}
        </summary>
        <p className="small muted">
          Historical reviews stay visible after a change. A review event is not
          a current approval.
        </p>
        {!history.entries.length ? (
          <p>No reviews or manual handoffs yet.</p>
        ) : (
          <ol>
            {history.entries.map((e) => (
              <li key={e.id}>
                <strong>
                  {e.event === "review"
                    ? `${e.stage} · ${e.decision?.replaceAll("_", " ")}`
                    : e.event === "artifact"
                      ? `External file manifest v${e.version}`
                      : "Manual handoff recorded"}
                </strong>
                <time dateTime={e.at}>{when(e.at)}</time>
                {e.note && <p>{e.note}</p>}
                {e.deliveredAt && (
                  <p className="small">
                    Reported delivered: {when(e.deliveredAt)}
                  </p>
                )}
                {e.deliveryReference && (
                  <p className="pack-private-ref">{e.deliveryReference}</p>
                )}
                {e.correctionReason && <p>Correction: {e.correctionReason}</p>}
                {e.eligibilityAtRecordTime &&
                  !e.eligibilityAtRecordTime.allowed && (
                    <p className="small">
                      Readiness blockers at recording:{" "}
                      {e.eligibilityAtRecordTime.reasons.join(" ")}
                    </p>
                  )}
                {write && e.snapshot !== undefined && (
                  <details>
                    <summary>Historical accepted source & scope</summary>
                    <pre>{JSON.stringify(e.snapshot, null, 2)}</pre>
                  </details>
                )}
                {write && e.files && (
                  <details>
                    <summary>Historical file manifest</summary>
                    <pre>{JSON.stringify(e.files, null, 2)}</pre>
                  </details>
                )}
              </li>
            ))}
          </ol>
        )}
        {history.nextCursor && (
          <button
            className="btn btn-quiet"
            disabled={busy}
            onClick={() => void run(() => loadHistory(history.nextCursor!))}
          >
            Load earlier history
          </button>
        )}
      </details>
    </section>
  );
}
function ReadinessBox({ title, value }: { title: string; value: Readiness }) {
  return (
    <div className={`pack-readiness ${value.allowed ? "is-ready" : ""}`}>
      <h3>{title}</h3>
      {value.allowed ? (
        <p>Ready at this check. Recheck before taking action.</p>
      ) : (
        <ul>
          {value.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}
      <span className="small muted">Checked {when(value.checkedAt)}</span>
      <div className="actions">
        <Link className="btn-link" href="/content?tab=consent">
          Review consent records →
        </Link>
      </div>
    </div>
  );
}
function FileEditor({
  file,
  index,
  change,
  remove,
}: {
  file: PackFile;
  index: number;
  change: (file: PackFile) => void;
  remove: () => void;
}) {
  return (
    <fieldset className="pack-fact">
      <legend>Reported file {index + 1}</legend>
      <div className="form-grid">
        <Field label="File role">
          <select
            className="input"
            value={file.role}
            onChange={(e) =>
              change({ ...file, role: e.target.value as FileRole })
            }
          >
            {roles.map((role) => (
              <option key={role}>{role}</option>
            ))}
          </select>
        </Field>
        <Field label="Filename">
          <input
            className="input"
            required
            maxLength={200}
            value={file.filename}
            onChange={(e) => change({ ...file, filename: e.target.value })}
          />
        </Field>
      </div>
      <Field label="Reported MIME type">
        <input
          className="input"
          required
          maxLength={120}
          value={file.reportedMimeType}
          onChange={(e) =>
            change({ ...file, reportedMimeType: e.target.value })
          }
        />
      </Field>
      <Field label="Reported SHA-256 · 64 hex characters">
        <input
          className="input"
          required
          pattern="[a-fA-F0-9]{64}"
          maxLength={64}
          value={file.reportedSha256}
          onChange={(e) => change({ ...file, reportedSha256: e.target.value })}
        />
      </Field>
      {(file.role === "video" || file.role === "image") && (
        <div className="form-grid">
          {(
            [
              "reportedWidth",
              "reportedHeight",
              ...(file.role === "video"
                ? (["reportedDurationSeconds"] as const)
                : []),
            ] as const
          ).map((key) => (
            <Field
              key={key}
              label={
                key === "reportedWidth"
                  ? "Reported width (px)"
                  : key === "reportedHeight"
                    ? "Reported height (px)"
                    : "Reported duration (seconds)"
              }
            >
              <input
                className="input"
                type="number"
                min={1}
                step={key === "reportedDurationSeconds" ? "any" : 1}
                value={file[key] ?? ""}
                onChange={(e) =>
                  change({
                    ...file,
                    [key]: e.target.value ? Number(e.target.value) : undefined,
                  })
                }
              />
            </Field>
          ))}
        </div>
      )}
      <Field label="Restricted reference · stored as private text">
        <textarea
          className="input"
          required
          minLength={3}
          maxLength={2048}
          value={file.restrictedReference}
          onChange={(e) =>
            change({ ...file, restrictedReference: e.target.value })
          }
        />
      </Field>
      <button type="button" className="btn-link" onClick={remove}>
        Remove file entry
      </button>
    </fieldset>
  );
}
