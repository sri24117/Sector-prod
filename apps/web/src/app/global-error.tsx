"use client";

/** The last resort, when even the page frame failed: no shared styles or components here on purpose. */
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, padding: "15vh 24px", fontFamily: "system-ui, sans-serif", color: "#0e1411", background: "#f5f6f4", textAlign: "center" }}>
        <h1 style={{ fontSize: 26 }}>SEctOr didn&apos;t load properly</h1>
        <p>Anything you had already saved is safe.</p>
        <button type="button" onClick={reset} style={{ minHeight: 44, padding: "8px 20px", font: "inherit", color: "#fff", background: "#0b6b48", border: 0, borderRadius: 10 }}>Try again</button>
      </body>
    </html>
  );
}
