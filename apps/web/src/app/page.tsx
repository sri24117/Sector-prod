import Link from "next/link";
import type { Metadata } from "next";
import { Wordmark } from "../lib/ui";
// Slice 1 v1: see docs/plans/feature-spec-slice1-audit-funnel-v1.md.
// The public homepage. The live audit-funnel entry point (URL in, live score + findings out)
// stays the first thing on the page: AuditForm sits in the hero, and when a result lands the
// hero widens to hold it (home.css). The rest explains what each plan adds, with product screens
// drawn in home-mocks.tsx. Every claim here is checked against PRODUCT.md and the code it names.
// FCRA/PAN/12A/80G are self-declared; only FCRA gets a confirmation, by SEctOr's team
// (fcraConfirmedAt, set by packages/db confirm-fcra). Say "confirms", never "verifies", and
// never describe a feature before it works (pricing handoff, section 6).

import AuditForm from "./AuditForm";
import HomePlans, { StarterPrice } from "./HomePlans";
import { CalendarMock, ConsentMock, DiffMock, DraftsMock, HeroMock, PeersMock, ProfileMock, ReportMock, WordPressLogo } from "./home-mocks";
import "./home.css";

export const metadata: Metadata = {
  title: "SEctOr: Google and AI search visibility for Indian NGOs",
  description: "SEctOr checks your NGO's website for seven things Google and AI assistants read, scores it out of 100 and shows how to fix each one. The audit is free.",
  openGraph: {
    title: "SEctOr: Google and AI search visibility for Indian NGOs",
    description: "A free audit of your NGO's website: seven checks, a score out of 100 and the steps to fix each one.",
    type: "website",
  },
};

const NAV = [
  ["#report", "Report"],
  ["#fixes", "Fixes"],
  ["#pricing", "Prices"],
  ["#questions", "Questions"],
];

const TOOLS = [
  { title: "Consent records for NGO stories", text: "A photo, name or quote stays locked until consent is on record.", mock: <ConsentMock /> },
  { title: "AI-drafted social posts", text: "On Growth. Written in your NGO's voice. A person on your team approves each one.", mock: <DraftsMock /> },
  { title: "A social media calendar", text: "Every post gets a date and an owner. SEctOr never posts for you.", mock: <CalendarMock /> },
  { title: "Your score beside peer NGOs", text: "On Pro. Scores the public sites you choose, next to yours.", mock: <PeersMock /> },
];

const FAQS = [
  ["Do SEctOr's prices include GST?", "No. 18% GST is added, and each payment gets a GST tax invoice."],
  ["How does an NGO pay for SEctOr?", "By invoice, through NEFT, RTGS or UPI, with no card and no auto-renewal."],
  ["Do email campaigns go out from SEctOr?", "No. SEctOr creates each approved campaign as a draft in your Mailchimp or Brevo account. Your team sends it."],
  ["Why does our website score lower than expected?", "SEctOr reads raw HTML. Sites that load text with JavaScript can score low."],
  ["Does SEctOr check our FCRA registration?", "You declare FCRA, PAN, 12A and 80G. SEctOr's team can confirm FCRA only."],
  ["Does SEctOr post to our social accounts?", "No. Your team approves and posts each one."],
  ["Which websites can SEctOr fix directly?", "WordPress sites with the SEctOr plugin, for structured data only."],
];

const check = (
  <svg className="home-tick" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="10" />
    <path d="m7.5 12.2 3 3 6-6.4" />
  </svg>
);

export default function HomePage() {
  return (
    <div className="home">
      <a className="home-skip" href="#top">Skip to content</a>
      <header className="home-nav">
        <div className="home-wrap home-nav-bar">
          <Wordmark />
          <nav className="home-nav-links" aria-label="Main">
            {NAV.map(([href, label]) => <a key={href} href={href}>{label}</a>)}
          </nav>
          <div className="home-nav-actions">
            <Link href="/login">Log in</Link>
            <a className="btn btn-sm" href="#top">Run free audit</a>
          </div>
        </div>
      </header>

      <main id="top">
        <section className="home-hero" aria-labelledby="hero-h">
          <div className="home-wrap home-hero-grid">
            <div className="home-hero-text">
              <h1 id="hero-h">Google and AI search visibility for Indian NGOs</h1>
              <p className="home-lead">
                SEctOr checks your website for seven things Google and AI assistants read, scores it out of 100
                and shows how to fix each one.
              </p>
              <AuditForm />
              <p className="home-proof">
                Free, with no signup. We keep only the website address and the time of the audit, to count usage. <a href="/privacy">Privacy</a>. Paid plans start at ₹<StarterPrice /> a month, plus GST. <a href="#pricing">See prices</a>
              </p>
            </div>
            <div className="home-hero-art"><HeroMock /></div>
          </div>
        </section>

        <section className="home-section" id="report" aria-labelledby="report-h">
          <div className="home-wrap">
            <div className="home-head">
              <h2 id="report-h">A full report on up to 20 pages of your NGO&apos;s website</h2>
              <p>
                On Starter and above, once you show you own the website, SEctOr crawls its pages and tests the home page for speed
                and accessibility. Each fix says which pages it touches, how long it takes and who does it. The report
                downloads as a PDF.
              </p>
            </div>
            <ReportMock />
          </div>
        </section>

        <section className="home-section" id="fixes" aria-labelledby="fixes-h">
          <div className="home-wrap home-split">
            <div>
              <h2 id="fixes-h">Fixes structured data on your WordPress website</h2>
              <p className="home-lead">
                SEctOr writes the missing schema and shows you the change first. Once you approve it, SEctOr saves a
                restore point, applies the fix and checks the page again.
              </p>
              <ul className="home-facts">
                <li><WordPressLogo size={24} />Needs the SEctOr WordPress plugin</li>
                <li>{check}One click puts the old version back</li>
                <li>{check}Six other checks get written steps</li>
              </ul>
            </div>
            <DiffMock />
          </div>
        </section>

        <section className="home-section" id="tools" aria-labelledby="tools-h">
          <div className="home-wrap">
            <h2 id="tools-h">Tools for your NGO&apos;s posts</h2>
            <div className="home-tools">
              {TOOLS.map((t) => (
                <article key={t.title} className="home-tool">
                  <h3>{t.title}</h3>
                  <p>{t.text}</p>
                  <div className="home-tool-art" role="img" aria-label={`Sample screen: ${t.title}`}>{t.mock}</div>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="home-section" id="pricing" aria-labelledby="pricing-h">
          <div className="home-wrap">
            <h2 id="pricing-h">Plans and prices. <span className="home-muted">The audit is free. Plans are in rupees, plus GST.</span></h2>
            <HomePlans />
            <p className="home-more"><Link href="/pricing">Compare every feature, plan by plan</Link></p>
          </div>
        </section>

        <section className="home-section" id="questions" aria-labelledby="questions-h">
          <div className="home-wrap home-split home-split--top">
            <div>
              <h2 id="questions-h">Questions</h2>
              <p className="home-lead">About prices, your data and what SEctOr does not do.</p>
              <ProfileMock />
            </div>
            <div className="home-faq">
              {FAQS.map(([q, a]) => (
                <div key={q}><h3>{q}</h3><p>{a}</p></div>
              ))}
            </div>
          </div>
        </section>

        <section className="home-close" aria-labelledby="close-h">
          <div className="home-wrap home-close-bar">
            <div>
              <h2 id="close-h">Your website&apos;s free audit, in seconds</h2>
              <p>Seven checks, a score out of 100 and the steps to fix each one.</p>
            </div>
            <a className="btn" href="#top">Run free audit</a>
          </div>
        </section>
      </main>
    </div>
  );
}
