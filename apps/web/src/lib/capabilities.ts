import type { Feature, Plan } from "@sector/shared/plans";
export interface Capabilities {
  plan: Plan;
  features: Record<Feature, { label: string; minPlan: Plan; included: boolean }>;
  content: { used: number; allowance: number | null; resetsAt: string; generation: boolean };
  connections: { wordpress: boolean; postiz: boolean };
  adGrants: { fcraConfirmed: boolean; liveMonitoring: boolean };
  research: { requestsAvailable: boolean };
}
