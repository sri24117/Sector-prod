import { hasFeature, type Feature, type Plan } from "@sector/shared/plans";

export type WorkflowStatus = "ready" | "configured" | "setup" | "unavailable" | "locked";
export interface ReadinessInput {
  plan: Plan;
  content: { generation: boolean };
  /** What the plan includes, from plan_configs. Missing: the defaults in plans.ts. */
  features?: Partial<Record<Feature, boolean>>;
  connections: { wordpress: boolean; emailTool: boolean };
  site: { configured: boolean; verified: boolean; wordpressMatches: boolean };
  services: { email: boolean; credentialStorage: boolean };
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
    const included = feature === null || (input.features?.[feature] ?? hasFeature(input.plan, feature));
    return { id, label, href, included, status: included ? status : "locked", detail: included ? detail : "A higher plan is required. Your current workspace stays available.", action: included ? action : "View plan comparison" };
  }
  const credentials = input.services.credentialStorage;
  const wordpress = input.connections.wordpress && input.site.wordpressMatches && credentials;
  return [
    row("audit", "Audits & manual fixes", "/audits", null, "ready", "Run the seven-check audit and follow its manual fix steps.", "Open audits"),
    row("content", "Content Studio", "/content", "social_posts", "ready", "Write, review and approve posts with your team. Manual drafts work without an AI key.", "Open Content Studio"),
    row("calendar", "Social media calendar", "/calendar", "social_calendar", "ready", "Plan dates, channels and who posts. Your team approves and posts each one.", "Open calendar"),
    row("email", "Email campaigns", "/content?tab=create&kind=email_campaign", "email_campaigns", input.connections.emailTool && credentials ? "configured" : "setup", !credentials ? "Operations must configure credential encryption before an email tool can be connected." : input.connections.emailTool ? "Your email tool is connected. Approved campaigns go there as drafts for your team to send." : "Draft campaigns now. Connect Mailchimp or Brevo to send approved ones there as drafts.", "Open email campaigns"),
    row("peers", "Peer NGO comparison", "/competitors", "peer_comparison", input.site.configured ? "ready" : "setup", input.site.configured ? "Compare your website with peer NGOs you choose, with source links." : "Add your organization's website before comparing it with peers.", input.site.configured ? "Compare websites" : "Add your website"),
    row("ai", "AI-drafted posts", "/content?tab=create", "social_posts", input.content.generation ? "configured" : "setup", input.content.generation ? "AI drafting is set up. Each draft still needs your team's review." : "AI drafting is not set up yet. Manual drafting works now.", "Open Content Studio"),
    row("wordpress", "Live WordPress fixes", "/audits#wordpress", "wordpress_fix", wordpress ? "configured" : "setup", !credentials ? "Operations must configure credential encryption before connecting WordPress." : wordpress ? "Connected to your saved website. Preview and approve each change before applying." : input.connections.wordpress ? "The connection does not match your saved website. Review it before applying changes." : "Connect your WordPress site and the SEctOr Companion plugin.", "Review WordPress setup"),
    row("report", "Full website report", "/audits#full-report", "full_report", input.site.verified ? "configured" : "setup", input.site.verified ? "Website ownership is verified. Reports run in the background after you request one." : "Verify ownership of your saved website before requesting its report.", input.site.verified ? "Request a report" : "Verify your website"),
    row("visibility_report", "Shareable visibility report", "/report", "monthly_report", "ready", "A monthly report on your score, fixes and posts that you can share with your board or funders.", "Open your report"),
    row("team", "Team invitations", "/account#team-invitations", "team_invite", input.services.email ? "configured" : "setup", input.services.email ? "Email is configured. Owners can invite colleagues; delivery is checked when sending." : "Email delivery is not configured. Operations must set up transactional email before invitations can arrive.", "Review team access"),
    row("research", "Four-pillar website research", "/audits#research", "full_report", input.research.requestsAvailable ? "configured" : "unavailable", input.research.requestsAvailable ? "Scan processing is configured; website ownership and human release are required." : "New scans are not available yet. Previously released reports remain readable.", "View research status"),
    row("guide", "SEctOr product guide", "/dashboard", null, "ready", "Plan-aware workflow guidance, with no AI key or external actions.", "Open your workspace"),
  ];
}
