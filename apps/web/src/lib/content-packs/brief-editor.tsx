"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import {
  canonical,
  type PackBrief,
  type DeliveryMode,
  type PackType,
} from "@sector/shared/content-packs";
import { Field, type Me } from "../ui";
import { formatName, roles, type Pack, type Save } from "./contracts";

export function BriefEditor({
  pack,
  me,
  busy,
  concierge,
  save,
  run,
}: {
  pack: Pack;
  me: Me;
  busy: boolean;
  concierge: boolean;
  save: Save;
  run: (fn: () => Promise<void>) => Promise<void>;
}) {
  const [brief, setBrief] = useState(pack.brief),
    [name, setName] = useState(pack.name),
    [mode, setMode] = useState(pack.deliveryMode),
    [brand, setBrand] = useState(false),
    [attested, setAttested] = useState(false),
    [note, setNote] = useState("");
  useEffect(() => {
    setAttested(false);
  }, [pack.briefRevision]);
  const write = me.role !== "viewer" && pack.lifecycle === "active";
  const set = <K extends keyof PackBrief>(key: K, value: PackBrief[K]) => {
    setBrief((b) => ({ ...b, [key]: value }));
    setAttested(false);
  };
  const dirty =
    canonical({ ...brief, brand: pack.brief.brand }) !==
      canonical(pack.brief) ||
    name !== pack.name ||
    mode !== pack.deliveryMode ||
    brand;
  const ownerReview = (decision: string) =>
    run(async () => {
      await save(`/content-packs/${pack.id}/brief-reviews`, {
        expectedRevision: pack.revision,
        expectedBriefRevision: pack.briefRevision,
        decision,
        note,
        attested,
      });
      setAttested(false);
    });
  return (
    <details className="content-sheet pack-brief" open={!pack.briefAccepted}>
      <summary>
        <span>
          <strong>The monthly brief</strong>
          <span className="small muted">
            Version {pack.briefRevision} ·{" "}
            {pack.briefAccepted
              ? "Accepted by owner"
              : "Needs owner acceptance"}
          </span>
        </span>
        <span aria-hidden="true">＋</span>
      </summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await save(
              `/content-packs/${pack.id}`,
              {
                expectedRevision: pack.revision,
                name,
                brief: {
                  objective: brief.objective,
                  audience: brief.audience,
                  language: brief.language,
                  facts: brief.facts,
                  scope: brief.scope,
                },
                deliveryMode: mode,
                applyBrandSnapshot: brand,
              },
              "PATCH",
            );
            setBrand(false);
            setAttested(false);
          });
        }}
      >
        <fieldset disabled={!write || busy} className="pack-fields">
          <Field label="Pack name">
            <input
              className="input"
              required
              minLength={3}
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <div className="form-grid">
            <Field label="Objective">
              <textarea
                className="input"
                maxLength={2000}
                value={brief.objective}
                onChange={(e) => set("objective", e.target.value)}
                placeholder="What should these stories help supporters do?"
              />
            </Field>
            <Field label="Audience">
              <textarea
                className="input"
                maxLength={2000}
                value={brief.audience}
                onChange={(e) => set("audience", e.target.value)}
                placeholder="Who needs to hear this?"
              />
            </Field>
          </div>
          <div className="form-grid">
            <Field label="Primary language">
              <input
                className="input"
                maxLength={120}
                value={brief.language}
                onChange={(e) => set("language", e.target.value)}
              />
            </Field>
            <Field label="Delivery mode">
              <select
                className="input"
                value={mode}
                onChange={(e) => setMode(e.target.value as DeliveryMode)}
              >
                <option value="scripts_only">Written scripts & stories</option>
                {(concierge || mode === "concierge_rendered") && (
                  <option value="concierge_rendered">
                    Concierge · externally held files
                  </option>
                )}
              </select>
            </Field>
          </div>
          <h3>Evidence, before storytelling</h3>
          <p className="small muted">
            Aggregate programme facts only. Declare people and quotes on the
            source draft; attendance figures alone do not demonstrate causal
            impact.
          </p>
          {brief.facts.map((fact, index) => (
            <div className="pack-fact" key={index}>
              <Field label={`Fact ${index + 1}`}>
                <textarea
                  className="input"
                  required
                  maxLength={2000}
                  value={fact.text}
                  onChange={(e) =>
                    set(
                      "facts",
                      brief.facts.map((f, i) =>
                        i === index ? { ...f, text: e.target.value } : f,
                      ),
                    )
                  }
                />
              </Field>
              <Field label="Source / register">
                <input
                  className="input"
                  required
                  maxLength={2000}
                  value={fact.source}
                  onChange={(e) =>
                    set(
                      "facts",
                      brief.facts.map((f, i) =>
                        i === index ? { ...f, source: e.target.value } : f,
                      ),
                    )
                  }
                />
              </Field>
              <div className="form-grid">
                {(["from", "to"] as const).map((key) => (
                  <Field
                    key={key}
                    label={
                      key === "from" ? "Reporting from" : "Reporting through"
                    }
                  >
                    <input
                      className="input"
                      required
                      type="date"
                      value={fact[key]}
                      onChange={(e) =>
                        set(
                          "facts",
                          brief.facts.map((f, i) =>
                            i === index ? { ...f, [key]: e.target.value } : f,
                          ),
                        )
                      }
                    />
                  </Field>
                ))}
              </div>
              {write && (
                <button
                  type="button"
                  className="btn-link"
                  onClick={() =>
                    set(
                      "facts",
                      brief.facts.filter((_, i) => i !== index),
                    )
                  }
                >
                  Remove fact {index + 1}
                </button>
              )}
            </div>
          ))}
          {write && (
            <button
              type="button"
              className="btn btn-quiet"
              disabled={brief.facts.length >= 20}
              onClick={() =>
                set("facts", [
                  ...brief.facts,
                  {
                    text: "",
                    source: "",
                    from: `${pack.period}-01`,
                    to: `${pack.period}-01`,
                  },
                ])
              }
            >
              Add a sourced fact
            </button>
          )}
          <div className="readiness-note">
            <strong>Brand snapshot</strong>
            <p>
              {pack.brief.brand?.voice ??
                "No brand voice captured. Add one in Content Studio, then apply it here."}
            </p>
            <Link href="/content?tab=brand">Open brand voice →</Link>
            {write && (
              <label className="pack-check">
                <input
                  type="checkbox"
                  checked={brand}
                  onChange={(e) => setBrand(e.target.checked)}
                />
                Apply the latest saved brand voice when saving
              </label>
            )}
            {pack.brandChanged && (
              <p className="small">
                The saved brand has changed. This pack keeps its captured voice
                until you explicitly apply the update.
              </p>
            )}
          </div>
          <Field label="Agreed scope: formats, length, revision rounds and turnaround">
            <textarea
              className="input"
              maxLength={2000}
              rows={3}
              value={brief.scope.description}
              onChange={(e) =>
                set("scope", { ...brief.scope, description: e.target.value })
              }
              placeholder="Describe the scope agreed with this NGO. This is not a subscription promise."
            />
          </Field>
          {mode === "concierge_rendered" && (
            <div>
              <h3>Required outputs per item</h3>
              <p className="small muted">
                Set the agreed number of files for each role. Zero excludes a
                role. Up to 25 files per item.
              </p>
              <div className="pack-output-grid">
                {(Object.keys(formatName) as PackType[]).map((type) => (
                  <fieldset key={type} className="pack-fact">
                    <legend>{formatName[type]}</legend>
                    {roles.map((role) => (
                      <Field key={role} label={role}>
                        <input
                          className="input"
                          type="number"
                          min={0}
                          max={25}
                          value={
                            brief.scope.outputs[type]?.find(
                              (r) => r.role === role,
                            )?.count ?? 0
                          }
                          onChange={(e) => {
                            const count = Number(e.target.value);
                            set("scope", {
                              ...brief.scope,
                              outputs: {
                                ...brief.scope.outputs,
                                [type]: [
                                  ...(brief.scope.outputs[type] ?? []).filter(
                                    (r) => r.role !== role,
                                  ),
                                  ...(count > 0 ? [{ role, count }] : []),
                                ],
                              },
                            });
                          }}
                        />
                      </Field>
                    ))}
                  </fieldset>
                ))}
              </div>
            </div>
          )}
          {write && (
            <button className="btn" disabled={busy || !dirty}>
              Save brief changes
            </button>
          )}
        </fieldset>
      </form>
      {me.role === "owner" && write && (
        <div className="pack-review">
          <h3>Owner acceptance</h3>
          <p className="small">
            Accept the saved brief and scope before reviewing the seven source
            drafts.
          </p>
          <Field label="Review note">
            <textarea
              className="input"
              maxLength={2000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              disabled={busy}
            />
          </Field>
          <label className="pack-check">
            <input
              type="checkbox"
              checked={attested}
              disabled={busy || dirty}
              onChange={(e) => setAttested(e.target.checked)}
            />
            I accept the current saved facts, brand snapshot and delivery scope.
          </label>
          <div className="actions">
            <button
              type="button"
              className="btn"
              disabled={busy || dirty || !attested}
              onClick={() => void ownerReview("approved")}
            >
              Accept brief v{pack.briefRevision}
            </button>
            <button
              type="button"
              className="btn btn-quiet"
              disabled={busy || dirty}
              onClick={() => void ownerReview("changes_requested")}
            >
              Request changes
            </button>
            {pack.briefAccepted && (
              <button
                type="button"
                className="btn-link"
                disabled={busy || dirty}
                onClick={() => void ownerReview("withdrawn")}
              >
                Withdraw acceptance
              </button>
            )}
          </div>
          {dirty && (
            <p className="small">Save your brief changes before reviewing.</p>
          )}
        </div>
      )}
      {write && (
        <div className="pack-archive">
          <p className="small muted">
            Archive retains history and past delivery corrections. Production
            and new approvals stop.
          </p>
          <button
            type="button"
            className="btn-link"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await save(
                  `/content-packs/${pack.id}`,
                  { expectedRevision: pack.revision, lifecycle: "archived" },
                  "PATCH",
                );
              })
            }
          >
            Archive this pack
          </button>
        </div>
      )}
    </details>
  );
}
