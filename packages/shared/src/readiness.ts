import { hasFeature, type Feature, type Plan } from "@sector/shared/plans";

export type WorkflowStatus = "ready" | "configured" | "setup" | "unavailable" | "locked";
export interface ReadinessInput {
  plan: Plan;
  content: { generation: boolean };
  connections: { wordpress: boolean; postiz: boolean };
  site: { configured: boolean; verified: boolean; wordpressMatches: boolean };
  services: { email: boolean; credentialStorage: boolean };
  adGrants: { fcraConfirmed: boolean; liveMonitoring: boolean };
  research: { requestsAvailable: boolean };
}
export interface WorkflowReadiness {
  id: string;
  label: string;
  href: string;
  included: boolean;
  status: WorkflowStatus;
  detail: string;
  action: string;
}

// One deterministic presentation contract. Inclusion never depends on provider
// credentials; a configured integration is not a claim of successful delivery.
export function workflowReadiness(input: ReadinessInput): WorkflowReadiness[] {
  function row(id: string, label: string, href: string, feature: Feature | null, status: WorkflowStatus, detail: string, action: string): WorkflowReadiness {
    const included = feature === null || hasFeature(input.plan, feature);
    return { id, label, href, included, status: included ? status : "locked", detail: included ? detail : "A higher plan is required. Your current workspace stays available.", action: included ? action : "View plan comparison" };
  }
  const credentials = input.services.credentialStorage;
  const wordpress = input.connections.wordpress && input.site.wordpressMatches && credentials;
  return [
    row("audit", "Audits & manual fixes", "/audits", null, "ready", "Run the seven-check audit and follow its manual fix steps.", "Open audits"),
    row("content", "Content Studio & campaigns", "/content", "content", "ready", "Write, review, approve and download factual drafts without an AI key.", "Open Content Studio"),
    row("calendar", "Editorial Calendar", "/calendar", "content", "ready", "Save dates, channels and responsibilities. Posting is manual.", "Open calendar"),
    row("peers", "Brand & Peers", "/competitors", "research_report", input.site.configured ? "ready" : "setup", input.site.configured ? "Compare public website evidence, with source links." : "Add your organization's website before comparing it with peers.", input.site.configured ? "Compare websites" : "Add your website"),
    row("ai", "AI-assisted drafts", "/content?tab=create", "content", input.content.generation ? "configured" : "setup", input.content.generation ? "Provider settings are present. A successful draft still depends on the provider." : "AI is not configured. Manual drafting is ready now.", "Open Content Studio"),
    row("wordpress", "Live WordPress fixes", "/audits#wordpress", "wordpress_fix", wordpress ? "configured" : "setup", !credentials ? "Operations must configure credential encryption before connecting WordPress." : wordpress ? "Connected to your saved website. Preview and approve each change before applying." : input.connections.wordpress ? "The connection does not match your saved website. Review it before applying changes." : "Connect your WordPress site and the SEctOr Companion plugin.", "Review WordPress setup"),
    row("report", "Full website report", "/audits#full-report", "full_report", input.site.verified ? "configured" : "setup", input.site.verified ? "Website ownership is verified. Reports run in the background after you request one." : "Verify ownership of your saved website before requesting its report.", input.site.verified ? "Request a report" : "Verify your website"),
    row("team", "Team invitations", "/account#team-invitations", "team_invite", input.services.email ? "configured" : "setup", input.services.email ? "Email is configured. Owners can invite colleagues; delivery is checked when sending." : "Email delivery is not configured. Operations must set up transactional email before invitations can arrive.", "Review team access"),
    row("postiz", "Postiz draft handoff", "/campaigns#distribution", "distribution", input.connections.postiz && credentials ? "configured" : "setup", !credentials ? "Operations must configure credential encryption before connecting Postiz." : input.connections.postiz ? "Workspace connected. Approved text is sent as a draft for final review in Postiz." : "Connect this organization's dedicated Postiz workspace and key. Manual export remains available.", "Review distribution setup"),
    row("research", "Four-pillar website research", "/audits#research", "research_report", input.research.requestsAvailable ? "configured" : "unavailable", input.research.requestsAvailable ? "Scan processing is configured; website ownership and human release are required." : "New scans are coming soon. Previously released reports remain readable.", "View research status"),
    row("ad_grants", "Google Ad Grants", "/ad-grants", "ad_grants", !input.adGrants.liveMonitoring ? "unavailable" : input.adGrants.fcraConfirmed ? "configured" : "setup", !input.adGrants.liveMonitoring ? "Live Google Ads monitoring is not enabled. Stored alerts do not prove current account health." : input.adGrants.fcraConfirmed ? "Read-only monitoring is configured; review the account's latest check." : "Operations-confirmed FCRA is required before account tools open.", "View Ad Grants status"),
    row("guide", "SEctOr product guide", "/dashboard", null, "ready", "Plan-aware workflow guidance, with no AI key or external actions.", "Open your workspace"),
  ];
}
