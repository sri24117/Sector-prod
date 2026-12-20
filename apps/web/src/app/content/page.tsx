"use client";
import { AppShell, PlanLocked, meHas } from "../../lib/ui";
import { ContentStudio } from "../../lib/content-studio";
export default function ContentPage() {
  return <AppShell>{(me) => (meHas(me, "social_posts") || meHas(me, "email_campaigns")) ? <ContentStudio me={me} /> : <PlanLocked feature="social_posts" title="Content Studio" />}</AppShell>;
}
