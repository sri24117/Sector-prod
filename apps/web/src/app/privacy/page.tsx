import Link from "next/link";
import { LegalDoc, readLegalDoc } from "../../lib/legal";

export const dynamic = "force-static";
export const metadata = { title: "Privacy Policy · SEctOr" };

export default function PrivacyPage() {
  return (
    <main className="page page-narrow">
      <Link className="wordmark" href="/">SEctOr</Link>
      <div style={{ marginTop: "var(--s-7)" }}><LegalDoc source={readLegalDoc("privacy-policy.md")} /></div>
    </main>
  );
}
