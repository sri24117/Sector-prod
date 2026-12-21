"use client";

import { ContentStudio } from "../../lib/content-studio";
import { AppShell, meHas, PlanLocked } from "../../lib/ui";

export default function Page() {
  return <AppShell>{me => meHas(me, "email_campaigns") ? <ContentStudio key={me.organizationId} me={me} emailOnly /> : <PlanLocked feature="email_campaigns" title="Email automations" />}</AppShell>;
}
