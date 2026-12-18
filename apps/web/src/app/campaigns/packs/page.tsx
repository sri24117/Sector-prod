"use client";
import { hasFeature } from "@sector/shared/plans";
import { AppShell, PlanLocked } from "../../../lib/ui";
import { ContentPacks } from "../../../lib/content-packs";
export default function MonthlyPacksPage() {
  return <AppShell>{(me) => hasFeature(me.plan, "content") ? <ContentPacks me={me} /> : <PlanLocked feature="content" title="Monthly packs" />}</AppShell>;
}
