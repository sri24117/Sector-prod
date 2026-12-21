"use client";
import { createContext, useContext, useCallback, useEffect, useRef, useState, useId, cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { DEMO_ACCOUNTS } from "@sector/shared/demo";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { api, ApiError } from "./api";
import { checkCopy, pointsFor } from "./checks";
import { hasFeature, planRequiredMessage, normalizePlan, PLAN_NAMES, type Feature } from "@sector/shared/plans";

// Visual vocabulary lives in app/globals.css (docs/design/design-system.pdf).


export interface Me { userId: string; email: string; name: string; role: "owner" | "staff" | "viewer"; organizationId: string; organizationName: string; plan: string; websiteUrl: string | null; features?: Partial<Record<Feature, boolean>>; platformAdmin?: boolean; readOnlyDemo?: boolean }

const ROLE_LABEL = { owner: "Owner", staff: "Staff", viewer: "Viewer" } as const;

// Inline SVG Icons (stroke weight 1.8px) for crisp vector rendering with 0 dependencies
function DashboardIcon({ className = "sidebar-icon" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect width="7" height="9" x="3" y="3" rx="1.5" />
      <rect width="7" height="5" x="14" y="3" rx="1.5" />
      <rect width="7" height="9" x="14" y="12" rx="1.5" />
      <rect width="7" height="5" x="3" y="16" rx="1.5" />
    </svg>
  );
}

function AuditsIcon({ className = "sidebar-icon" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

function CalendarIcon({ className = "sidebar-icon" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect width="18" height="18" x="3" y="4" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </svg>
  );
}

function ContentIcon({ className = "sidebar-icon" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="16" x2="8" y1="13" y2="13" />
      <line x1="16" x2="8" y1="17" y2="17" />
    </svg>
  );
}

function AccountIcon({ className = "sidebar-icon" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect width="16" height="20" x="4" y="2" rx="2" />
      <path d="M9 22v-4h6v4M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01M16 10h.01M16 14h.01M8 10h.01M8 14h.01" />
    </svg>
  );
}

function PlanIcon({ className = "sidebar-icon" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect width="20" height="14" x="2" y="5" rx="2" />
      <line x1="2" x2="22" y1="10" y2="10" />
    </svg>
  );
}

function MenuIcon({ className = "sidebar-icon" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <line x1="4" x2="20" y1="12" y2="12" />
      <line x1="4" x2="20" y1="6" y2="6" />
      <line x1="4" x2="20" y1="18" y2="18" />
    </svg>
  );
}

function LogOutIcon({ className = "sidebar-icon" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" x2="9" y1="12" y2="12" />
    </svg>
  );
}

function PeersIcon({ className = "sidebar-icon" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
      <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8" />
      <path d="M18.5 14.2A6.5 6.5 0 0 1 21.5 20" />
    </svg>
  );
}

function PlusIcon({ className = "btn-icon" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

/** The SEctOr mark: a circle with one sector filled, the measured share of visibility. */
export function BrandMark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="8.25" stroke="currentColor" strokeWidth="2" opacity="0.45" />
      <path d="M12 12V3.75A8.25 8.25 0 0 1 20.25 12Z" fill="currentColor" />
    </svg>
  );
}

/** The public-page wordmark: the brand mark plus the name, linking home. */
export function Wordmark() {
  return <Link className="wordmark wordmark-brand" href="/" aria-label="SEctOr home"><BrandMark size={22} /><span>SEctOr</span></Link>;
}

const NAV_PLATFORM: { href: string; label: string; icon: (p: { className?: string }) => ReactElement; feature?: Feature; also?: string[] }[] = [
  { href: "/dashboard", label: "Home", icon: DashboardIcon },
  { href: "/audits", label: "Website", icon: AuditsIcon },
  { href: "/write", label: "Write", icon: ContentIcon, feature: "social_posts", also: ["/content", "/campaigns"] },
  { href: "/calendar", label: "Calendar", icon: CalendarIcon, feature: "social_calendar" },
  { href: "/email-automations", label: "Email automations", icon: ContentIcon, feature: "email_campaigns" },
  { href: "/reports", label: "Reports", icon: AuditsIcon, also: ["/impact", "/report"] },
  { href: "/storage", label: "Storage", icon: PlanIcon },
  { href: "/media", label: "Design studio", icon: ContentIcon, feature: "design_video" },
  { href: "/competitors", label: "Compare websites", icon: PeersIcon, feature: "peer_comparison" },
];

/** The tab a path belongs to, including pages that open from a tab. */
export function navItemFor(path: string): { href: string; label: string } | undefined {
  const under = (href: string) => path === href || path.startsWith(`${href}/`);
  return [...NAV_PLATFORM, ...NAV_ORG].find((n) => under(n.href) || (n.also ?? []).some(under));
}

/** What this organization's plan includes: the API's live plan table, or the defaults while loading. */
export function meHas(me: Pick<Me, "plan" | "features">, feature: Feature): boolean {
  return me.features?.[feature] ?? hasFeature(me.plan, feature);
}

export const WorkspaceSession = createContext<{ me: Me; refresh: () => Promise<void> } | null>(null);

const NAV_ORG: { href: string; label: string; icon: (p: { className?: string }) => ReactElement; also?: string[] }[] = [
  { href: "/account", label: "Profile & team", icon: AccountIcon },
  { href: "/plan", label: "Plan", icon: PlanIcon },
];

/** Modern Application Shell: Fixed Sidebar + Top Navigation + Responsive Modular Workspace */
export function AppShell({ children, tools }: { children: (me: Me) => ReactNode; tools?: ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const parent = useContext(WorkspaceSession);
  const [me, setMe] = useState<Me | null>(null);
  const [sessionError, setSessionError] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const sidebarRef = useRef<HTMLElement>(null);

  const refresh = useCallback(async () => {
    try { setMe(await api<Me>("/auth/me")); setSessionError(false); }
    catch (error) {
      if (error instanceof ApiError && error.status === 401) { setMe(null); router.replace("/login"); }
      else setSessionError(true);
    }
  }, [router]);

  useEffect(() => {
    if (parent) return;
    void refresh();
    const onFocus = () => { void refresh(); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [parent, refresh]);

  // Close mobile sidebar on route change
  useEffect(() => {
    setSidebarOpen(false);
    setPendingHref(null);
  }, [path]);

  useEffect(() => {
    if (!sidebarOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    sidebarRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setSidebarOpen(false);
      if (event.key !== "Tab") return;
      const elements = sidebarRef.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])');
      const first = elements?.[0], last = elements?.[elements.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === sidebarRef.current)) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
    document.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = overflow; document.removeEventListener("keydown", onKey); previous?.focus(); };
  }, [sidebarOpen]);

  async function logOut() {
    try { await api("/auth/logout", { method: "POST" }); setMe(null); router.replace("/login"); }
    catch { setSessionError(true); }
  }

  // The root workspace keeps navigation and identity mounted. Existing page wrappers
  // consume the same session instead of making another request or nesting shells.
  if (parent) return <>{children(parent.me)}</>;
  if (!me) {
    return (
      <main className="page" style={{ textAlign: "center", paddingTop: "var(--s-8)" }}>
        <p className="muted" role="status">{sessionError ? "Could not reach your workspace." : "Loading your organization…"}</p>
        {sessionError && <button className="btn" onClick={() => void refresh()}>Try again</button>}
      </main>
    );
  }

  const activeNav = path.startsWith("/campaigns/packs") ? { label: "Monthly packs" } : navItemFor(path) ?? { label: "Home" };
  const initials = me.name.split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase() || "NGO";

  return (
    <WorkspaceSession.Provider value={{ me, refresh }}>
    <div className="app-layout">
      <a className="skip-link" href="#workspace-main">Skip to content</a>
      {/* Mobile Drawer Backdrop */}
      {sidebarOpen && (
        <div className="sidebar-backdrop" onClick={() => setSidebarOpen(false)} aria-hidden="true" />
      )}

      {/* Modern Left Sidebar */}
      <aside ref={sidebarRef} tabIndex={-1} id="workspace-navigation" className={`app-sidebar ${sidebarOpen ? "open" : ""}`} aria-label="Workspace navigation" role={sidebarOpen ? "dialog" : undefined} aria-modal={sidebarOpen || undefined}>
        <button type="button" className="mobile-nav-close" onClick={() => setSidebarOpen(false)} aria-label="Close navigation menu">×</button>
        {/* Brand Header */}
        <div className="sidebar-header">
          <Link href="/dashboard" className="sidebar-brand">
            <div className="sidebar-brand-icon" aria-hidden="true">
              <BrandMark />
            </div>
            <div className="sidebar-brand-text">
              <span className="sidebar-brand-name">SEctOr</span>
              <span className="sidebar-brand-sub">Team workspace</span>
            </div>
          </Link>
        </div>

        {/* Current Organization Info & Plan */}
        <div className="sidebar-org-card">
          <div className="sidebar-org-avatar" aria-hidden="true">
            {me.organizationName.slice(0, 1).toUpperCase()}
          </div>
          <div className="sidebar-org-meta">
            <span className="sidebar-org-name" title={me.organizationName}>{me.organizationName}</span>
            <Link href="/plan" className="sidebar-plan-pill" title="View plan and limits">
              {PLAN_NAMES[normalizePlan(me.plan)]}
            </Link>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="sidebar-nav-container" aria-label="Main Navigation">
          <div className="sidebar-nav-group">
            <span className="sidebar-group-title">Your tools</span>
            {NAV_PLATFORM.filter((n) => !n.feature || meHas(me, n.feature)).map((n) => {
              const Icon = n.icon;
              const isActive = navItemFor(path)?.href === n.href;
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  className={`sidebar-nav-item ${isActive ? "active" : ""} ${pendingHref === n.href ? "pending" : ""}`}
                  onClick={() => { if (n.href !== path) setPendingHref(n.href); else setSidebarOpen(false); }}
                  aria-current={isActive ? "page" : undefined}
                >
                  <Icon className="sidebar-icon" />
                  <span className="sidebar-item-label">{n.label}</span>
                </Link>
              );
            })}
            {NAV_PLATFORM.some((n) => n.feature && !meHas(me, n.feature)) && (
              <Link href="/plan#features" className="sidebar-nav-item sidebar-nav-more" onClick={() => setSidebarOpen(false)}>
                <PlanIcon className="sidebar-icon" />
                <span className="sidebar-item-label">{meHas(me, "social_posts") ? "More on higher plans" : "More with Growth"}</span>
              </Link>
            )}
          </div>

          <div className="sidebar-nav-group">
            <span className="sidebar-group-title">Organization</span>
            {me.platformAdmin && <Link className="sidebar-nav-item" href="/admin/ngos">Platform administration</Link>}
            {NAV_ORG.map((n) => {
              const Icon = n.icon;
              const isActive = path === n.href || path.startsWith(`${n.href}/`);
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  className={`sidebar-nav-item ${isActive ? "active" : ""} ${pendingHref === n.href ? "pending" : ""}`}
                  onClick={() => { if (n.href !== path) setPendingHref(n.href); else setSidebarOpen(false); }}
                  aria-current={isActive ? "page" : undefined}
                >
                  <Icon className="sidebar-icon" />
                  <span className="sidebar-item-label">{n.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>

        {/* Sidebar Footer: User Profile Card */}
        <div className="sidebar-footer">
          <div className="sidebar-user-row">
            <div className="sidebar-user-avatar" aria-hidden="true">
              {initials}
            </div>
            <div className="sidebar-user-info">
              <span className="sidebar-user-name" title={me.name}>{me.name}</span>
              <span className="sidebar-user-role">{ROLE_LABEL[me.role]}</span>
            </div>
            <button
              type="button"
              className="sidebar-logout-btn"
              onClick={logOut}
              title="Log out"
              aria-label="Log out"
            >
              <LogOutIcon />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Workspace Frame */}
      <div className="app-main-wrapper">
        {/* Top Navigation Bar */}
        <header className="app-topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={sidebarOpen}
              aria-controls="workspace-navigation"
            >
              <MenuIcon />
            </button>
            <div className="topbar-breadcrumbs">
              <span className="breadcrumb-root">SEctOr</span>
              <span className="breadcrumb-separator">/</span>
              <span className="breadcrumb-current">{activeNav.label}</span>
            </div>
          </div>

          <div className="topbar-right">
            {tools}
            <Link href="/audits#run" className="btn btn-quiet btn-sm">
              <PlusIcon />
              <span>New audit</span>
            </Link>
            <Link href="/plan" className="topbar-plan-chip" title="Active Plan">
              <span className="chip-dot" />
              <span>{PLAN_NAMES[normalizePlan(me.plan)]}<span className="topbar-plan-suffix"> Plan</span></span>
            </Link>
          </div>
        </header>

        {/* Page Content */}
        {pendingHref && <div className="route-progress" role="status" aria-label="Opening page" />}
        <main id="workspace-main" className="app-content-body" aria-busy={!!pendingHref}>
          {sessionError && <Message text="Could not refresh your session. Check your connection and try again." />}
          {process.env.NODE_ENV !== "production" && DEMO_ACCOUNTS.some((account) => account.userId === me.userId) && <aside className="workspace-demo-banner" aria-label="Demo workspace"><span><strong>Fictional {PLAN_NAMES[normalizePlan(me.plan)]} demo.</strong> Scores, stories and alerts are samples. External services need their own connections.</span><Link href="/demo">Try another plan <span aria-hidden="true">↗</span></Link></aside>}
          {me.readOnlyDemo && <aside className="workspace-demo-banner" aria-label="Sample account"><span><strong>You&apos;re looking at a sample NGO.</strong> Everything here is fictional, and changes are switched off.</span><Link href="/signup">Try it with your own website <span aria-hidden="true">↗</span></Link></aside>}
          {children(me)}
        </main>
      </div>
    </div>
    </WorkspaceSession.Provider>
  );
}

export function PageHead({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="page-head"><h1 className="headline">{title}</h1>{children && <p className="muted prose">{children}</p>}</div>;
}

export function Section({ title, children, id }: { title: string; children: ReactNode; id?: string }) {
  const generatedId = useId();
  const headingId = `${id ?? generatedId}-heading`;
  return <section className="section" id={id} aria-labelledby={headingId}><h2 className="section-heading" id={headingId}>{title}</h2>{children}</section>;
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  const generatedId = useId();
  const child = isValidElement(children) ? children as ReactElement<{ id?: string; "aria-describedby"?: string }> : null;
  const id = child?.props.id ?? generatedId;
  return <div className="field"><label className="field-label" htmlFor={id}>{label}</label>
    {hint && <span className="field-hint" id={`${id}-hint`}>{hint}</span>}
    {child ? cloneElement(child, { id, "aria-describedby": hint ? `${id}-hint` : child.props["aria-describedby"] }) : children}
  </div>;
}

/** Drawn marks, one stroke weight. Never the only signal: callers pair them with words. */
export function Mark({ passed }: { passed: boolean }) {
  return passed ? (
    <svg className="mark mark-pass" viewBox="0 0 18 18" aria-hidden="true"><path d="M3.5 9.5l3.5 3.5 7.5-8" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" /></svg>
  ) : (
    <svg className="mark mark-attention" viewBox="0 0 18 18" aria-hidden="true"><path d="M4.5 4.5l9 9M13.5 4.5l-9 9" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" /></svg>
  );
}

export function Message({ text, tone = "attention" }: { text: string | null; tone?: "attention" | "ok" }) {
  if (!text) return null;
  return (
    <p className={`notice notice-${tone} message`} role={tone === "attention" ? "alert" : "status"}>
      <Mark passed={tone === "ok"} /><span>{text}</span>
    </p>
  );
}

/** Product decision (2026-10-03): a score of 70 or more is "good", and only then is the rule pine. */
export const GOOD_SCORE = 70;

/** The product's one orchestrated moment: 0 → score over ~600ms, the rule drawing in sync. */
/** The score tone shared by every surface: good at GOOD_SCORE or more, fair from 40, low below. */
export function scoreTone(value: number): "good" | "fair" | "low" {
  return value >= GOOD_SCORE ? "good" : value >= 40 ? "fair" : "low";
}

/** The one score ring (docs/specs/frontend.md §3). `null` means "not scored", never 0. */
export function Score({ value, animate = true, label = "Score", size = "lg" }: { value: number | null; animate?: boolean; label?: string; size?: "lg" | "sm" }) {
  const target = value ?? 0;
  const [shown, setShown] = useState(animate ? 0 : target);
  const frame = useRef<number | undefined>(undefined);
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!animate || reduce || value === null) { setShown(target); return; }
    const start = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / 900);
      setShown(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => { if (frame.current) cancelAnimationFrame(frame.current); };
  }, [value, animate, target]);
  const progress = value === null || value === 0 ? 0 : shown / 100;
  const tone = value === null ? "none" : scoreTone(value);
  const r = 52, c = 2 * Math.PI * r;
  return (
    <div className="score score-ring" data-tone={tone} data-size={size} role="img"
      aria-label={value === null ? `${label}: not scored yet` : `${label} ${value} out of 100`}>
      <svg className="score-svg" viewBox="0 0 120 120" aria-hidden="true">
        <circle className="score-track" cx="60" cy="60" r={r} />
        <circle className="score-arc" cx="60" cy="60" r={r} strokeDasharray={c} strokeDashoffset={c * (1 - progress)} />
      </svg>
      <span className="score-center" aria-hidden="true">
        <span className="score-num">{value === null ? "—" : shown}</span>
        <span className="score-of">{value === null ? "Not scored yet" : "out of 100"}</span>
      </span>
    </div>
  );
}

/** Compact score for lists and history: the number with a tone dot. */
export function RowScore({ value }: { value: number | null }) {
  if (value === null) return <span className="row-score" data-tone="none">—</span>;
  return <span className="row-score" data-tone={scoreTone(value)}><span className="tone-dot" aria-hidden="true" />{value}</span>;
}

/** PRODUCT.md: the crawler reads raw HTML only, and the UI must say so wherever a score is shown. */
export function RenderCaveat() {
  return (
    <p className="small prose" style={{ marginTop: "var(--s-4)" }}>
      We read your homepage as it first arrives, before any JavaScript runs, so sites built with
      JavaScript can score a little lower than they should. The score is a guide to what to fix. It
      does not measure search rankings, AI mentions or donations.
    </p>
  );
}

export interface FindingLike { checkId: string; passed: boolean; detail: string; weight?: number }

const copy = (f: FindingLike) => checkCopy(f.checkId);

const JOURNEY = ["Check your site", "See what to fix", "Open your workspace", "Fix and re-check"];

/** Four-step progress strip (spec 2026-10-04 section 1). Collapses to "Step n of 4" on phones. */
export function JourneySteps({ current }: { current: 1 | 2 | 3 | 4 }) {
  return (
    <>
      <ol className="journey" aria-label="Your progress">
        {JOURNEY.map((label, i) => (
          <li key={label} data-state={i + 1 < current ? "done" : undefined} aria-current={i + 1 === current ? "step" : undefined}>
            <span><span className="journey-n">{i + 1}.</span> {label}</span>
          </li>
        ))}
      </ol>
      <p className="journey-compact" style={{ ["--journey-done" as string]: `${(current / 4) * 100}%` }}>
        Step {current} of 4: <strong>{JOURNEY[current - 1]}</strong>
      </p>
    </>
  );
}

const sortByImpact = <T extends FindingLike>(items: T[]) => [...items].sort((a, b) => Number(a.passed) - Number(b.passed) || pointsFor(b) - pointsFor(a));

/**
 * Insight cards (spec section 2): needs-attention first, biggest win first. Each failing card shows
 * plain words, why it matters, impact and effort chips, and its one action. Passed checks are compact.
 */
export function FindingList<T extends FindingLike>({ items, fix, autoFix }: { items: T[]; fix?: (f: T) => ReactNode; autoFix?: boolean }) {
  const sorted = sortByImpact(items);
  const failing = sorted.filter((f) => !f.passed);
  const passed = sorted.filter((f) => f.passed);
  const topWin = failing[0]?.checkId;
  return (
    <div>
      {failing.length > 0 && (
        <ul className="insights">
          {failing.map((f) => (
            <li key={f.checkId} className="card insight">
              <Mark passed={false} />
              <div className="insight-body">
                <div className="insight-head">
                  <p className="insight-title">{copy(f).title}</p>
                  <p className="finding-status">Needs attention</p>
                </div>
                <p className="prose">{copy(f).failed}</p>
                {copy(f).why && <p className="muted prose">{copy(f).why}</p>}
                <p className="chips">
                  <span className={f.checkId === topWin ? "chip chip-win" : "chip"}>+{pointsFor(f)} points</span>
                  <span className="chip">{f.checkId === "schema" && autoFix ? "We can do it for you" : copy(f).effort}</span>
                </p>
                {fix && <div className="insight-action">{fix(f)}</div>}
                <p className="finding-tech">Technical detail: {f.detail}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {passed.length > 0 && (
        <>
          <p className="small insights-passed-label">{failing.length ? "Already working" : "Everything is working"}</p>
          <ul className="insights">
            {passed.map((f) => (
              <li key={f.checkId} className="card card-quiet insight insight-compact">
                <Mark passed />
                <div className="insight-body">
                  <div className="insight-head">
                    <p className="finding-title">{copy(f).title}</p>
                    <p className="finding-status">Passed</p>
                  </div>
                  <p className="small">{copy(f).passed}</p>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/**
 * Audit summary (2026-10-27, design A): the score beside what it is made of, plus a weighted
 * strip of the seven checks. It replaces the separate value-summary card, so the number is
 * never shown without its arithmetic. No action lives here; the action belongs to the finding.
 */
export function AuditSummary({ url, audited, score, items, fresh }: {
  url: string; audited: string; score: number; items: FindingLike[]; fresh?: boolean;
}) {
  const failing = items.filter((f) => !f.passed);
  const points = failing.reduce((n, f) => n + pointsFor(f), 0);
  const passing = items.length - failing.length;
  return (
    <section className="card audit-summary reveal" aria-label="Audit result">
      <Score value={score} animate={fresh} label="Visibility score" />
      <div className="audit-summary-body">
        <p className="finding-title" style={{ overflowWrap: "anywhere" }}>{url}</p>
        <p className="small">Audited {audited} · visibility score from {items.length} weighted checks</p>
        <div className="audit-facts">
          <span className="audit-fact"><b>{passing} of {items.length}</b><span>checks passing</span></span>
          <span className="audit-fact"><b>{failing.length}</b><span>checks failing</span></span>
          <span className="audit-fact"><b>{points}</b><span>points available</span></span>
        </div>
      </div>
      <div className="audit-strip" aria-hidden="true">
        {sortByImpact(items).map((f) => (
          <span
            key={f.checkId}
            data-pass={f.passed ? "" : undefined}
            style={{ width: pointsFor(f) * 3 }}
          />
        ))}
      </div>
    </section>
  );
}

/**
 * The audit as one map (2026-10-27, design A): every check in a weighted register with one
 * selected finding in the sheet beside it. The register is a vertical tablist, so arrow keys
 * move between checks; on a phone the sheet sits below the register and selection scrolls it
 * into view.
 */
export function AuditMap<T extends FindingLike>({ items, fix, autoFix, proposed, level = 2, layout = "stacked" }: {
  items: T[];
  fix?: (f: T) => ReactNode;
  autoFix?: boolean;
  proposed?: { organizationName: string; siteUrl: string };
  level?: 2 | 3;
  /** "columns" sits side by side from 860px of container (the signed-in page) and stacks below that. */
  layout?: "stacked" | "columns";
}) {
  const ordered = sortByImpact(items);
  const first = ordered.find((f) => !f.passed) ?? ordered[0];
  const [selectedId, setSelectedId] = useState(first?.checkId);
  const sheetRef = useRef<HTMLDivElement>(null);
  const base = useId();
  const tabId = (checkId: string) => `${base}-tab-${checkId}`;
  const panelId = `${base}-panel`;
  const labelId = `${base}-label`;

  const active = ordered.find((f) => f.checkId === selectedId) ?? first;
  if (!active) return null;

  const Heading = (level === 2 ? "h2" : "h3") as "h2" | "h3";
  const c = copy(active);
  const weight = pointsFor(active);
  const weFixIt = active.checkId === "schema" && autoFix;

  function choose(checkId: string) {
    setSelectedId(checkId);
    const sheet = sheetRef.current, register = sheet?.previousElementSibling;
    if (!sheet || !register) return;
    // With the sheet below the register (stacked, or a narrow container) bring it into view.
    if (sheet.getBoundingClientRect().left >= register.getBoundingClientRect().right) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    sheet.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (!active) return;
    const i = ordered.findIndex((f) => f.checkId === active.checkId);
    let next = i;
    if (e.key === "ArrowDown" || e.key === "ArrowRight") next = (i + 1) % ordered.length;
    else if (e.key === "ArrowUp" || e.key === "ArrowLeft") next = (i - 1 + ordered.length) % ordered.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = ordered.length - 1;
    else return;
    e.preventDefault();
    const target = ordered[next];
    if (!target) return;
    setSelectedId(target.checkId);
    requestAnimationFrame(() => document.getElementById(tabId(target.checkId))?.focus());
  }

  return (
    <div className="audit-map-frame">
      <div className={layout === "columns" ? "audit-map audit-map--columns" : "audit-map"}>
        <div className="audit-map-register">
          <p className="audit-map-label" id={labelId}>All seven checks</p>
          <div
            className="check-register"
            role="tablist"
            aria-orientation="vertical"
            aria-labelledby={labelId}
            onKeyDown={onKeyDown}
          >
            {ordered.map((f) => {
              const selected = f.checkId === active.checkId;
              const w = pointsFor(f);
              return (
                <button
                  key={f.checkId}
                  id={tabId(f.checkId)}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={panelId}
                  tabIndex={selected ? 0 : -1}
                  className="check-tab"
                  onClick={() => choose(f.checkId)}
                >
                  <Mark passed={f.passed} />
                  <span className="check-tab-body">
                    <span className="check-title">{copy(f).title}</span>
                    <span className="check-meta">
                      <span>{f.passed ? `${w} of ${w}` : `0 of ${w}`} points</span>
                      <span className="check-track" style={{ width: w * 3 }} aria-hidden="true">
                        <span className="check-fill" style={{ width: f.passed ? "100%" : "0%" }} />
                      </span>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div
          ref={sheetRef}
          id={panelId}
          role="tabpanel"
          aria-labelledby={tabId(active.checkId)}
          className="check-sheet"
        >
          <div className="card-head" style={{ alignItems: "flex-start" }}>
            <Heading className="check-sheet-title">{c.title}</Heading>
            <p className="check-sheet-status">
              <Mark passed={active.passed} />
              <span>{active.passed ? "Passed" : "Needs attention"}</span>
            </p>
          </div>

          <p className="small" style={{ marginTop: "var(--s-2)" }}>
            {active.passed ? weight : 0} of {weight} points
          </p>

          <p className="prose" style={{ marginTop: "var(--s-4)" }}>{active.passed ? c.passed : c.failed}</p>

          {!active.passed && c.why && (
            <div className="check-sheet-why">
              <p className="check-field-label">Why it matters</p>
              <p className="prose" style={{ marginTop: "var(--s-1)" }}>{c.why}</p>
            </div>
          )}

          {!active.passed && (
            <div className="check-fields">
              <div>
                <p className="check-field-label">Effort</p>
                <p className="check-field-value">{weFixIt ? "We can do it for you" : c.effort}</p>
              </div>
              <div>
                <p className="check-field-label">Method</p>
                <p className="check-field-value">{active.checkId === "schema" ? (autoFix ? "WordPress fix" : "Manual or WordPress") : "Manual steps"}</p>
              </div>
            </div>
          )}

          {proposed && active.checkId === "schema" && !active.passed && (
            <ProposedChange organizationName={proposed.organizationName} siteUrl={proposed.siteUrl} />
          )}

          {fix && !active.passed && <div className="insight-action">{fix(active)}</div>}

          <p className="finding-tech" style={{ marginTop: "var(--s-4)" }}>Technical detail: {active.detail}</p>
        </div>
      </div>
    </div>
  );
}

/**
 * The one auto-fixable change, shown as the exact block we would write. It is labelled as
 * proposed because nothing has been applied: the free result has no credentials and no write.
 */
export function ProposedChange({ organizationName, siteUrl }: { organizationName: string; siteUrl: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const absolute = /^https?:\/\//.test(siteUrl) ? siteUrl : `https://${siteUrl}`;
  const payload = `<script type="application/ld+json">\n${JSON.stringify({
    "@context": "https://schema.org",
    "@type": "NGO",
    name: organizationName,
    url: absolute,
  }, null, 2)}\n</script>`;

  async function copyBlock() {
    try {
      await navigator.clipboard.writeText(payload);
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard can be blocked; the block stays selectable */ }
  }

  return (
    <div style={{ marginTop: "var(--s-4)" }}>
      <div className="card-head">
        <p className="small">Proposed change. Not applied yet.</p>
      </div>
      <div className="code-block" style={{ marginTop: "var(--s-2)" }}>{payload}</div>
      <div className="actions">
        <button type="button" className="btn btn-quiet" aria-live="polite" onClick={() => void copyBlock()}>
          {copied ? "Copied" : "Copy this block"}
        </button>
      </div>
      <p className="small" style={{ marginTop: "var(--s-2)" }}>
        Added to the &lt;head&gt; of your homepage. Built from your organization name and website.
      </p>
    </div>
  );
}

/** The four statements a person needs before handing over WordPress access. */
export function AccessRecord() {
  return (
    <div style={{ marginTop: "var(--s-5)" }}>
      <p className="finding-title">What SEctOr will do</p>
      <ol className="steps" style={{ marginTop: "var(--s-3)" }}>
        <li><span className="n">1</span><span>Read the site address, organization name and existing structured data.</span></li>
        <li><span className="n">2</span><span>Add the organization details block to the homepage head, when you apply that one fix.</span></li>
        <li><span className="n">3</span><span>Re-check the homepage after the change and record the new score.</span></li>
      </ol>
      <p className="finding-title" style={{ marginTop: "var(--s-5)" }}>What it will not do</p>
      <ul className="plain-list" style={{ marginTop: "var(--s-2)" }}>
        <li>Change page text, media, plugins or user accounts.</li>
        <li>Publish, delete or redirect anything.</li>
        <li>Keep your application password in readable form, or show it again.</li>
      </ul>
      <p className="small" style={{ marginTop: "var(--s-4)" }}>
        Access is one application password for a user with only the SEctOr Connector role: it can change the
        SEctOr organization block and nothing else on your site. Disconnect it here at any time, and delete it in
        WordPress under Users, Profile, Application Passwords.
      </p>
    </div>
  );
}

/** Wraps an API action: 401 goes to /login, anything else becomes a plain message. */
export function useGuard(setMsg: (m: string | null) => void, onError?: (e: ApiError) => boolean) {
  const router = useRouter();
  const setMsgRef = useRef(setMsg);
  setMsgRef.current = setMsg;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  return useCallback(async function guard<T>(fn: () => Promise<T>): Promise<T | undefined> {
    setMsgRef.current(null);
    try {
      return await fn();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        router.push("/login");
        return;
      }
      if (e instanceof ApiError && onErrorRef.current?.(e)) return;
      setMsgRef.current(e instanceof Error ? e.message : "That did not work. Try again.");
    }
  }, [router]);
}

export function when(iso: string) {
  return new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
}

/** Shown instead of a page whose feature is not in the organization's plan. Names the plan needed. */
export function PlanLocked({ feature, title }: { feature: Feature; title: string }) {
  return (
    <>
      <PageHead title={title} />
      <div className="prose stack-3" role="status">
        <p>{planRequiredMessage(feature)}</p>
        <p className="muted">Your audits and manual fix steps stay available on every plan.</p>
      </div>
    </>
  );
}

// ---- Funder trust check (pricing handoff, 20 Dec 2026) ----
// What a CSR team or donor looks for on the homepage. Found from the homepage only, so "not found"
// means "not visible from your homepage". Not part of the 0-100 score.
export interface TrustSignalLike { id: string; passed: boolean; detail: string }
const TRUST_LABELS: Record<string, string> = {
  registration: "Registration details",
  financials: "Annual report or accounts",
  contact: "A way to contact you",
  people: "Who runs your NGO",
};

/** The funder trust check. With `previous`, each line says what changed since the last check. */
export function FunderTrust({ signals, previous, level = 2 }: { signals: TrustSignalLike[]; previous?: TrustSignalLike[] | null; level?: 2 | 3 }) {
  const Heading = (level === 2 ? "h2" : "h3") as "h2" | "h3";
  const found = signals.filter((s) => s.passed).length;
  const before = previous ? Object.fromEntries(previous.map((s) => [s.id, s.passed])) : null;
  return (
    <section className="card funder-trust" aria-label="Funder trust check">
      <Heading className="insight-title">Funder trust check: {found} of {signals.length} found</Heading>
      <p className="small muted">What a funder looks for on your homepage. This is not part of your score.</p>
      <ul className="funder-trust-list">
        {signals.map((s) => {
          const changed = before && s.id in before && before[s.id] !== s.passed;
          return (
            <li key={s.id}>
              <Mark passed={s.passed} />
              <span>
                <strong>{TRUST_LABELS[s.id] ?? s.id}</strong>{changed && <em className="small"> {s.passed ? "New since last check" : "Missing since last check"}</em>}
                <span className="small" style={{ display: "block" }}>{s.detail}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
