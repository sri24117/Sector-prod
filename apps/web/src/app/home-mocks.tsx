// Drawn product screens for the public homepage (src/app/page.tsx). Static and aria-hidden:
// each wrapper carries one role="img" label instead. The trust in them, "Neelvidya Trust", is
// made up (no NGO of that name was found and its domains do not resolve); never put a real
// NGO's name, site or score here without its permission.
//
// Every number agrees with the product's own rules: the visibility score is the sum of the
// passed checks' weights (services/crawler/src/audit.ts, src/lib/checks.ts), the full-report
// actions and their buckets come from services/workers/src/report/analysis.ts, and the Ad
// Grants rules from packages/ad-grants/src/evaluate.ts.

import type { ReactNode } from "react";
import { BrandMark, Mark, Score } from "../lib/ui";

export function WordPressLogo({ size = 20 }: { size?: number }) {
  return (
    <svg className="hm-logo" width={size} height={size} viewBox="0 0 256 255" aria-hidden="true">
      <path fill="currentColor" d="M18.12,127.5 C18.12,170.8 43.28,208.21 79.77,225.94 L27.59,82.99 C21.52,96.59 18.12,111.64 18.12,127.5 L18.12,127.5 Z M201.35,121.98 C201.35,108.46 196.49,99.1 192.32,91.81 C186.78,82.8 181.58,75.17 181.58,66.16 C181.58,56.11 189.21,46.75 199.95,46.75 C200.44,46.75 200.9,46.81 201.37,46.84 C181.91,29.01 155.98,18.12 127.5,18.12 C89.29,18.12 55.67,37.73 36.11,67.43 C38.68,67.5 41.1,67.56 43.15,67.56 C54.59,67.56 72.3,66.17 72.3,66.17 C78.2,65.82 78.9,74.48 73.01,75.18 C73.01,75.18 67.08,75.88 60.49,76.22 L100.32,194.7 L124.26,122.91 L107.21,76.22 C101.32,75.87 95.74,75.17 95.74,75.17 C89.85,74.83 90.54,65.82 96.43,66.16 C96.43,66.16 114.5,67.55 125.25,67.55 C136.69,67.55 154.4,66.16 154.4,66.16 C160.3,65.82 160.99,74.48 155.1,75.17 C155.1,75.17 149.16,75.87 142.58,76.22 L182.11,193.8 L193.02,157.34 C197.75,142.21 201.35,131.34 201.35,121.98 L201.35,121.98 Z M129.42,137.07 L96.61,232.43 C106.4,235.31 116.77,236.89 127.5,236.89 C140.24,236.89 152.46,234.69 163.83,230.69 C163.53,230.22 163.27,229.72 163.05,229.18 L129.42,137.07 L129.42,137.07 Z M223.48,75.02 C223.95,78.51 224.22,82.25 224.22,86.27 C224.22,97.37 222.15,109.85 215.9,125.45 L182.49,222.05 C215.01,203.09 236.88,167.85 236.88,127.5 C236.88,108.49 232.03,90.6 223.48,75.02 L223.48,75.02 Z M127.5,0 C57.2,0 0,57.2 0,127.5 C0,197.81 57.2,255.01 127.5,255.01 C197.81,255.01 255.02,197.81 255.02,127.5 C255.01,57.2 197.81,0 127.5,0 L127.5,0 Z M127.5,249.16 C60.42,249.16 5.85,194.58 5.85,127.5 C5.85,60.42 60.42,5.85 127.5,5.85 C194.58,5.85 249.16,60.42 249.16,127.5 C249.16,194.58 194.58,249.16 127.5,249.16 L127.5,249.16 Z" />
    </svg>
  );
}

export function GoogleAdsLogo({ size = 20 }: { size?: number }) {
  return (
    <svg className="hm-logo" width={size} height={size * (230 / 256)} viewBox="0 0 256 230" aria-hidden="true">
      <path fill="#FBBC04" d="M5.89 166.41 90.88 20.9c10.8 6.36 65.24 36.48 74.03 42.21L79.92 208.63c-9.3 12.28-85.8-23.59-74.03-42.23Z" />
      <path fill="#4285F4" d="M250.08 166.4 165.09 20.91C153.21 1.13 127.62-6.05 106.6 5.62 85.58 17.3 79.18 42.46 91.06 63.12l85 145.51c11.88 19.77 37.47 26.95 58.49 15.27 20.1-11.68 27.42-37.73 15.53-57.48Z" />
      <ellipse fill="#34A853" cx="42.66" cy="187.92" rx="42.66" ry="41.6" />
    </svg>
  );
}

function Bar({ crumb, children }: { crumb: ReactNode; children?: ReactNode }) {
  return (
    <div className="hm-bar">
      <span className="hm-dots"><i /><i /><i /></span>
      <span className="hm-crumb">{crumb}</span>
      {children}
    </div>
  );
}

type Tone = "fix" | "ready" | undefined;
const chip = (label: string, tone?: Tone) => <span className="hm-chip" data-tone={tone}>{label}</span>;

// Failing: schema 20 + AI crawlers 15 + llms.txt 5 = 40 points, so the score is 60.
const HERO_ROWS: { name: string; note: string; passed: boolean; status: string; tone?: Tone }[] = [
  { name: "Structured data", note: "No NGO schema found", passed: false, status: "Fix ready", tone: "ready" },
  { name: "AI crawlers", note: "GPTBot, ClaudeBot blocked", passed: false, status: "To fix", tone: "fix" },
  { name: "llms.txt", note: "File not found", passed: false, status: "To fix", tone: "fix" },
  { name: "FAQ pairs", note: "6 questions answered", passed: true, status: "Passed" },
  { name: "Headings", note: "One H1, in order", passed: true, status: "Passed" },
  { name: "Figure near the top", note: "A number in the first line", passed: true, status: "Passed" },
  { name: "Freshness", note: "Updated 3 weeks ago", passed: true, status: "Passed" },
];

const SIDE = ["Overview", "Audits & Fixes", "Editorial Calendar", "Content Studio", "Google Ad Grants"];

export function HeroMock() {
  return (
    <div className="hm-collage" role="img" aria-label="A sample SEctOr audit of a made-up trust's home page: seven checks, three to fix, and a visibility score of 60 out of 100">
      <div className="hm-win" aria-hidden="true">
        <Bar crumb={<>SEctOr <i>/</i> <b>Neelvidya Trust</b></>} />
        <div className="hm-body hm-body--side">
          <div className="hm-side">
            <span className="hm-side-brand"><BrandMark size={16} />SEctOr</span>
            {SIDE.map((l) => <span key={l} className={l === "Audits & Fixes" ? "is-on" : undefined}><i />{l}</span>)}
          </div>
          <div className="hm-main">
            <div className="hm-main-head">
              <div><b>Home page audit</b><small>neelvidyatrust.org</small></div>
              <span className="hm-btn">Run again</span>
            </div>
            <div className="hm-tabs"><span className="is-on">All 7</span><span>To fix 3</span><span>Passed 4</span></div>
            <ul className="hm-rows">
              {HERO_ROWS.map((r) => (
                <li key={r.name}><Mark passed={r.passed} /><span><b>{r.name}</b><small>{r.note}</small></span>{chip(r.status, r.tone)}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>
      <div className="hm-note" aria-hidden="true">
        <div className="hm-note-top">
          <Score value={60} animate={false} size="sm" label="Visibility score" />
          <div><b>Visibility score</b><small>neelvidyatrust.org</small></div>
        </div>
        <ul className="hm-lines">
          <li><Mark passed />4 checks passed</li>
          <li><Mark passed={false} />3 to fix, worth 40 points</li>
          <li><Mark passed />Fix ready for structured data</li>
        </ul>
      </div>
    </div>
  );
}

// analysis.ts: high impact is "Do first", medium "This month", low "Later".
const ACTIONS: { title: string; where: string; bucket: string; on?: boolean }[] = [
  { title: "Tell search engines who you are", where: "Search · Home page", bucket: "Do first" },
  { title: "Fix links that go nowhere", where: "Website health · 3 links", bucket: "Do first", on: true },
  { title: "Add a share preview for WhatsApp, LinkedIn and Facebook", where: "Social and sharing · Home page", bucket: "Do first" },
  { title: "Make each page title different", where: "Search · 6 pages", bucket: "This month" },
  { title: "Describe your images", where: "Accessibility · 14 images", bucket: "This month" },
  { title: "Give each page one main heading", where: "Search · 2 pages", bucket: "This month" },
  { title: "Speed up your homepage a little", where: "Website health · Home page", bucket: "Later" },
  { title: "Add more useful words to thin pages", where: "Search · 3 pages", bucket: "Later" },
];

export function ReportMock() {
  return (
    <div className="home-frame home-frame--wide" role="img" aria-label="A sample full report for a made-up trust's website: 24 pages crawled, eight fixes sorted into do first, this month and later, with the broken-links fix open and the three links listed">
      <div className="hm-win hm-win--report" aria-hidden="true">
        <Bar crumb={<>Neelvidya Trust <i>/</i> <b>Full report</b></>}><span className="hm-spacer" /><span className="hm-btn hm-btn--quiet">Download PDF</span></Bar>
        <div className="hm-body hm-body--report">
          <div className="hm-buckets">
            <span className="is-on">All fixes<em>8</em></span>
            <span>Do first<em>3</em></span>
            <span>This month<em>3</em></span>
            <span>Later<em>2</em></span>
            <small>24 pages crawled</small>
          </div>
          <ul className="hm-actions">
            {ACTIONS.map((a) => (
              <li key={a.title} className={a.on ? "is-on" : undefined}>
                <span><b>{a.title}</b><small>{a.where}</small></span>
                {chip(a.bucket, a.bucket === "Do first" ? "fix" : undefined)}
              </li>
            ))}
          </ul>
          <div className="hm-detail">
            <p className="hm-detail-kind">Website health · Do first</p>
            <b className="hm-detail-title">Fix links that go nowhere</b>
            <p>Visitors and search engines who follow these links hit an error page and often leave.</p>
            <dl>
              <div><dt>Effort</dt><dd>About 5 minutes per link</dd></div>
              <div><dt>Who</dt><dd>Your web person</dd></div>
            </dl>
            <p className="hm-detail-kind">Where</p>
            <ul className="hm-code-list">
              <li>/donate-now <span>found on /stories</span></li>
              <li>/annual-report-2023.pdf <span>found on /about</span></li>
              <li>/volunteer-form <span>found on /</span></li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}

export function DiffMock() {
  const ln = (a: string, b: string, code: ReactNode, kind?: "add" | "target") => (
    <div className="hm-ln" data-kind={kind}><i aria-hidden="true">{a}</i><i aria-hidden="true">{b}</i><code>{code}</code></div>
  );
  return (
    <div className="home-frame" role="img" aria-label="A proposed change to a made-up trust's home page that adds NGO structured data, with a button to apply the fix to its WordPress site">
      <div className="hm-win hm-diff" aria-hidden="true">
        <div className="hm-diff-head">
          <WordPressLogo size={18} />
          <span className="hm-crumb">neelvidyatrust.org <i>/</i> Home <i>/</i> <b>head</b></span>
          <span className="hm-spacer" />
          <span className="hm-add">+7</span><span className="hm-del">−0</span>
        </div>
        <div className="hm-hunk">@@ -12,4 +12,11 @@ &lt;head&gt;</div>
        <div className="hm-lines-code">
          {ln("12", "12", <>  &lt;<span className="k">title</span>&gt;Neelvidya Trust&lt;/<span className="k">title</span>&gt;</>)}
          {ln("13", "13", <>  &lt;<span className="k">meta</span> charset=<span className="s">&quot;utf-8&quot;</span>&gt;</>)}
          {ln("14", "14", <>  <mark>&lt;!-- no structured data --&gt;</mark></>, "target")}
          {ln("", "14", <>  &lt;<span className="k">script</span> type=<span className="s">&quot;application/ld+json&quot;</span>&gt;</>, "add")}
          <div className="hm-thread">
            <div className="hm-thread-by">
              <span className="hm-avatar"><BrandMark size={14} /></span><b>SEctOr</b><small>now</small>
              <span className="hm-spacer" />
              <span className="hm-btn">Apply fix to my WordPress site</span>
            </div>
            <p>Adds the <code>NGO</code> schema Google reads for your name, website and area.</p>
          </div>
          {ln("", "15", <>    {"{"} <span className="s">&quot;@context&quot;</span>: <span className="s">&quot;https://schema.org&quot;</span>,</>, "add")}
          {ln("", "16", <>      <span className="s">&quot;@type&quot;</span>: <span className="s">&quot;NGO&quot;</span>,</>, "add")}
          {ln("", "17", <>      <span className="s">&quot;name&quot;</span>: <span className="s">&quot;Neelvidya Trust&quot;</span>,</>, "add")}
          {ln("", "18", <>      <span className="s">&quot;url&quot;</span>: <span className="s">&quot;https://neelvidyatrust.org&quot;</span>,</>, "add")}
          {ln("", "19", <>      <span className="s">&quot;areaServed&quot;</span>: <span className="s">&quot;Telangana&quot;</span> {"}"}</>, "add")}
          {ln("", "20", <>  &lt;/<span className="k">script</span>&gt;</>, "add")}
          {ln("15", "21", <>&lt;/<span className="k">head</span>&gt;</>)}
        </div>
      </div>
    </div>
  );
}

function Checklist({ title, count, items, logo }: { title: string; count: string; items: [string, boolean][]; logo?: ReactNode }) {
  const done = items.filter(([, d]) => d).length;
  return (
    <div className="hm-card hm-checks" aria-hidden="true">
      <div className="hm-checks-head">{logo}<b>{title}</b><span className="hm-spacer" /><small>{count}</small></div>
      <div className="hm-progress"><i style={{ width: `${(done / items.length) * 100}%` }} /></div>
      <ul>
        {items.map(([label, d]) => (
          <li key={label} data-done={d ? "" : undefined}>
            <span className="hm-box">{d && <svg viewBox="0 0 16 16"><path d="m4.5 8.2 2.3 2.3 4.7-5" /></svg>}</span>{label}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AdGrantsMock() {
  return (
    <div className="home-frame home-frame--center" role="img" aria-label="A sample Ad Grants check for a made-up trust's account: four of five Google rules met, single-word keywords still to remove">
      <Checklist
        logo={<GoogleAdsLogo size={18} />}
        title="Ad Grants checks: Neelvidya Trust"
        count="4 of 5"
        items={[
          ["Account click-through rate 5% or more", true],
          ["No keywords at Quality Score 1 or 2", true],
          ["Conversion tracking that counts", true],
          ["Two ad groups in each campaign", true],
          ["No single-word keywords", false],
        ]}
      />
    </div>
  );
}

export function ConsentMock() {
  return (
    <Checklist
      title="Consent: Back to school story"
      count="3 of 4"
      items={[["Classroom photo", true], ["Student's first name", true], ["Teacher's quote", true], ["Parent's quote", false]]}
    />
  );
}

export function DraftsMock() {
  return (
    <ul className="hm-card hm-notes" aria-hidden="true">
      <li><span className="hm-ico"><svg viewBox="0 0 16 16"><path d="M4 2.5h5l3 3v8H4z" /><path d="M9 2.5v3h3" /></svg></span><span><b>Draft ready for review</b><small>Instagram caption, Back to school</small></span><span className="hm-btn hm-btn--quiet">Review</span></li>
      <li><span className="hm-avatar" data-tone="2">PL</span><span><b>Approved by your programme lead</b><small>Newsletter intro, November</small></span><time>2h</time></li>
      <li><span className="hm-ico"><svg viewBox="0 0 16 16"><path d="m3.5 8.4 2.8 2.8 6.2-6.4" /></svg></span><span><b>Downloaded for posting</b><small>LinkedIn post, annual report</small></span><time>1d</time></li>
    </ul>
  );
}

export function CalendarMock() {
  const rows: [string, string, string, string][] = [
    ["PL", "Back to school story", "Instagram · Sat 13 Dec", "Planned"],
    ["CM", "Volunteer call-out", "LinkedIn · Tue 16 Dec", "Planned"],
    ["CM", "Annual report out", "Newsletter · Fri 5 Dec", "Posted"],
    ["PL", "Teacher training day", "Facebook · Mon 1 Dec", "Posted"],
  ];
  return (
    <div className="hm-win" aria-hidden="true">
      <Bar crumb={<>Calendar <i>/</i> <b>December</b></>} />
      <ul className="hm-rows hm-rows--cal">
        {rows.map(([who, title, when, st]) => (
          <li key={title}><span className="hm-avatar" data-tone={who === "PL" ? "2" : "1"}>{who}</span><span><b>{title}</b><small>{when}</small></span>{chip(st, st === "Planned" ? "ready" : undefined)}</li>
        ))}
      </ul>
    </div>
  );
}

export function PeersMock() {
  const sites: [string, number, boolean?][] = [["Your website", 60, true], ["Peer site A", 75], ["Peer site B", 55], ["Peer site C", 40]];
  return (
    <div className="hm-card hm-peers" aria-hidden="true">
      <div className="hm-checks-head"><b>Visibility score, side by side</b><span className="hm-spacer" /><small>3 peers</small></div>
      <ul>
        {sites.map(([name, v, you]) => (
          <li key={name} data-you={you ? "" : undefined}>
            <span>{name}</span>
            <span className="hm-track"><i style={{ width: `${v}%` }} /></span>
            <b>{v}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ProfileMock() {
  const fields: [string, boolean][] = [["FCRA registration", true], ["PAN", true], ["12A", true], ["80G", false]];
  return (
    <div className="hm-card hm-profile" role="img" aria-label="SEctOr's organisation profile, where an NGO declares its FCRA, PAN, 12A and 80G details itself">
      <div aria-hidden="true">
        <b className="hm-profile-title">Organisation profile</b>
        <small>Registrations, declared by your NGO</small>
        <ul>
          {fields.map(([f, d]) => <li key={f}><span>{f}</span>{chip(d ? "Declared" : "Not declared", d ? undefined : "fix")}</li>)}
        </ul>
        <div className="hm-profile-foot"><small>Your NGO declares these. SEctOr&apos;s team confirms FCRA for Ad Grants.</small><span className="hm-btn">Save</span></div>
      </div>
    </div>
  );
}
