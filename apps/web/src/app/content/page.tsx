"use client";
import { hasFeature } from "@sector/shared/plans";
import { AppShell, PlanLocked } from "../../lib/ui";
import { ContentStudio } from "../../lib/content-studio";
export default function ContentPage() {
  return <AppShell>{(me) => hasFeature(me.plan, "content") ? <ContentStudio me={me} /> : <PlanLocked feature="content" title="Content Studio" />}</AppShell>;
}
