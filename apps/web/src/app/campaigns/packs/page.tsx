"use client";
import { AppShell, PlanLocked, meHas } from "../../../lib/ui";
import { ContentPacks } from "../../../lib/content-packs";
export default function MonthlyPacksPage() {
  return <AppShell>{(me) => meHas(me, "social_posts") ? <ContentPacks me={me} /> : <PlanLocked feature="social_posts" title="Monthly packs" />}</AppShell>;
}
