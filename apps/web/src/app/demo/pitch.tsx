"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "../../lib/api";
import { Message } from "../../lib/ui";

// The shared, read-only sales demo (POST /auth/demo). Works on the live site once the API has
// PITCH_DEMO_ENABLED=true and the sample has been seeded (pnpm --filter @sector/api seed:pitch-demo).
export function PitchDemo() {
  const router = useRouter();
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  async function open() {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      await api("/auth/demo", { method: "POST", signal: AbortSignal.timeout(15_000) });
      router.push("/dashboard"); router.refresh();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Could not open the sample account. Check your connection and try again.");
      setBusy(false);
    }
  }
  return <section className="demo-plan demo-plan-featured" aria-labelledby="pitch-demo-title">
    <div className="demo-plan-top"><h2 id="pitch-demo-title">See SEctOr with a sample NGO</h2><span className="small muted">No sign-up</span></div>
    <p>A fictional education charity with three months of audits, a website fix that raised its score from 35 to 85, consented stories and a content calendar. Look around freely: nothing can be changed, and no real website is touched.</p>
    {error && <Message text={error} />}
    <div className="actions"><button className="btn" onClick={() => void open()} disabled={busy}>{busy ? "Opening…" : "Open the sample NGO"}<span aria-hidden="true">↗</span></button><Link className="btn btn-quiet" href="/signup">Audit my own website</Link></div>
  </section>;
}
