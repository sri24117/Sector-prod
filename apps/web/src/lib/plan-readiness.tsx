"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "./api";
import type { Capabilities } from "./capabilities";
import { Message, Section } from "./ui";

export function PlanReadiness() {
  const [caps, setCaps] = useState<Capabilities | null>(null), [error, setError] = useState(false);
  useEffect(() => { api<Capabilities>("/organization/capabilities").then(setCaps).catch(() => setError(true)); }, []);
  if (error) return <Message text="Could not load feature readiness. Reload to check current access." />;
  if (!caps) return <p role="status" className="small muted">Checking workspace readiness…</p>;
  const rows = [
    { label: "Audits & manual fixes", href: "/audits", included: true, status: "Ready" },
    { label: "Content Studio & manual campaigns", href: "/content", included: caps.features.content.included, status: "Ready without AI" },
    { label: "AI-assisted drafts", href: "/content?tab=create", included: caps.features.content.included, status: caps.content.generation ? "Provider configured" : "Needs AI provider setup" },
    { label: "Editorial Calendar", href: "/calendar", included: caps.features.content.included, status: "Ready · manual posting" },
    { label: "Live WordPress fixes", href: "/audits#wordpress", included: caps.features.wordpress_fix.included, status: caps.connections.wordpress ? "Connected · review required" : "Needs WordPress connection" },
    { label: "Full report", href: "/audits", included: caps.features.full_report.included, status: "Website verification required" },
    { label: "Brand & Peers", href: "/competitors", included: caps.features.research_report.included, status: "Public website comparison ready" },
    { label: "Four-pillar website research", href: "/research", included: caps.features.research_report.included, status: caps.research.requestsAvailable ? "Website verification & human review required" : "New scans coming soon · released reports remain available" },
    { label: "Team invitations", href: "/account", included: caps.features.team_invite.included, status: "Owner action required" },
    { label: "Postiz draft handoff", href: "/campaigns#distribution", included: caps.features.distribution.included, status: caps.connections.postiz ? "Connected · stages drafts only" : "Needs dedicated Postiz workspace & key" },
    { label: "Ad Grants", href: "/ad-grants", included: caps.features.ad_grants.included, status: !caps.adGrants.fcraConfirmed ? "Needs operations-confirmed FCRA" : "FCRA confirmed · live Google Ads integration & approval still required" },
    { label: "SEctOr product guide", href: "/dashboard", included: true, status: "Ready without an AI key" },
  ];
  return <Section title="Your workflow readiness"><p className="muted prose">Plan access and connection readiness are separate. A plan change never creates a connection or publishes content.</p><div className="readiness-grid">{rows.map((row) => <Link key={row.label} href={row.href} className="readiness-card"><strong>{row.label}<span aria-hidden="true">↗</span></strong><span className={`status-badge ${row.included ? "included" : ""}`}>{row.included ? "Included" : "Higher plan required"}</span><p className="small">{row.included ? row.status : "Review plan options below."}</p></Link>)}</div></Section>;
}
