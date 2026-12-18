import type {
  PackBrief,
  PackFile,
  PackType,
  DeliveryMode,
  FileRole,
} from "@sector/shared/content-packs";
import type { Asset } from "../content";

export type Readiness = {
  allowed: boolean;
  reasons: string[];
  checkedAt: string;
};
export type Counts = {
  total: number;
  copyApproved: number;
  filesApproved: number;
  manuallyDelivered: number;
  followUp: number;
};
export type Summary = {
  id: string;
  name: string;
  period: string;
  deliveryMode: DeliveryMode;
  lifecycle: string;
  counters: Counts;
};
export interface Item {
  id: string;
  slotKey: string;
  type: PackType;
  revision: number;
  sourceAssetId: string | null;
  quotedBeneficiaryRefs: string[];
  assigneeUserId: string | null;
  dueDate: string | null;
  asset: Asset | null;
  label: string;
  copyAccepted: boolean;
  finalAccepted: boolean;
  delivered: boolean;
  followUp: boolean;
  copyReview: { id: string; decision: string; assetRevision: number } | null;
  finalReview: { id: string; decision: string } | null;
  artifact: {
    id: string;
    version: number;
    sourceCopyReviewId: string;
    files?: PackFile[];
    productionNote?: string;
  } | null;
  handoffReadiness: Readiness;
  renderReadiness: Readiness;
}
export interface Pack extends Summary {
  revision: number;
  briefRevision: number;
  brief: PackBrief;
  items: Item[];
  briefAccepted: boolean;
  brandChanged: boolean;
  members: { userId: string; role: string }[];
}
export interface History {
  entries: {
    id: string;
    event: string;
    at: string;
    stage?: string;
    decision?: string;
    version?: number;
    note?: string;
    snapshot?: unknown;
    files?: PackFile[];
    productionNote?: string;
    deliveryReference?: string;
    deliveredAt?: string;
    materialReviewId?: string;
    artifactVersionId?: string;
    supersedesId?: string;
    correctionReason?: string;
    eligibilityAtRecordTime?: Readiness;
  }[];
  nextCursor: string | null;
}
export const month = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
  })
    .format(new Date())
    .slice(0, 7);
export const when = (date: string) =>
  new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(date));
export const formatName: Record<PackType, string> = {
  carousel_script: "Carousel",
  reel_script: "Reel",
  impact_story: "Impact story",
  case_study: "Case study",
};
export const roles: FileRole[] = [
  "image",
  "caption",
  "video",
  "transcript",
  "text",
  "pdf",
];
export type Save = (
  path: string,
  body: unknown,
  method?: "POST" | "PATCH",
) => Promise<unknown>;
