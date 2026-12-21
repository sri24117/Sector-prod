"use client";
import Link from "next/link";
import { AppShell, PlanLocked, meHas } from "../../lib/ui";
import { Write } from "../../lib/write";

export default function WritePage() {
  return <AppShell>{(me) => (meHas(me, "social_posts") || meHas(me, "email_campaigns"))
    ? <><Write me={me} /><p className="small write-library-link"><Link href="/content">Open the draft library →</Link></p></>
    : <PlanLocked feature="social_posts" title="Write" />}</AppShell>;
}
