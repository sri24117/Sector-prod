import type { Feature, Plan, PlanLimits } from "@sector/shared/plans";
import type { WorkflowReadiness } from "@sector/shared/readiness";
export interface Capabilities {
  plan: Plan;
  planName: string;
  limits: PlanLimits;
  contentPacks?: { enabled: boolean; concierge: boolean };
  features: Record<Feature, { label: string; minPlan: Plan | null; included: boolean }>;
  content: { used: number; allowance: number; emailCampaigns: { used: number; allowance: number }; periodStart: string; resetsAt: string; generation: boolean };
  connections: { wordpress: boolean; emailTool: boolean };
  research: { requestsAvailable: boolean };
  site: { configured: boolean; verified: boolean; wordpressMatches: boolean };
  services: { email: boolean; credentialStorage: boolean };
  workflows: WorkflowReadiness[];
}
