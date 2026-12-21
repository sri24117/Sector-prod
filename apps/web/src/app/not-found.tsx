import Link from "next/link";
import { Wordmark } from "../lib/ui";

export const metadata = { title: "Page not found · SEctOr" };

export default function NotFound() {
  return (
    <main className="page page-narrow">
      <Wordmark />
      <div className="page-head" style={{ marginTop: "var(--s-7)" }}>
        <h1 className="headline">We can&apos;t find that page</h1>
        <p className="muted prose">The link may be old, or the address may have a typing mistake.</p>
      </div>
      <div className="actions"><Link className="btn" href="/dashboard">Go to your workspace</Link><Link className="btn btn-quiet" href="/">Check a website</Link></div>
    </main>
  );
}
