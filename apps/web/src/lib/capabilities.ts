import type { Feature, Plan } from "@sector/shared/plans";
import type { WorkflowReadiness } from "@sector/shared/readiness";
export interface Capabilities {
  plan: Plan;
  contentPacks?: { enabled: boolean; concierge: boolean };
  features: Record<Feature, { label: string; minPlan: Plan; included: boolean }>;
  content: { used: number; allowance: number | null; resetsAt: string; generation: boolean };
  connections: { wordpress: boolean; postiz: boolean };
  adGrants: { fcraConfirmed: boolean; liveMonitoring: boolean };
  research: { requestsAvailable: boolean };
  site: { configured: boolean; verified: boolean; wordpressMatches: boolean };
  services: { email: boolean; credentialStorage: boolean };
  workflows: WorkflowReadiness[];
}
