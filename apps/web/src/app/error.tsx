"use client";
import { useEffect } from "react";

/** Shown in place of a page that failed to draw. Saved work is on the server, so it is not affected. */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <main className="page page-narrow" role="alert">
      <div className="page-head">
        <h1 className="headline">This page didn&apos;t load properly</h1>
        <p className="muted prose">Anything you had already saved is safe. Try again, and if it keeps happening, tell us what you were doing.</p>
      </div>
      <div className="actions"><button type="button" className="btn" onClick={reset}>Try again</button><a className="btn btn-quiet" href="/dashboard">Go to your workspace</a></div>
      {error.digest && <p className="small muted">Reference: {error.digest}</p>}
    </main>
  );
}
