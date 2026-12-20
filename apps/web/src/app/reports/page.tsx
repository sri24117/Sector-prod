"use client";

import Link from "next/link";
import { AppShell, meHas, PageHead } from "../../lib/ui";
import { SavedReports } from "../../lib/saved-reports";

export default function Reports() {
  return <AppShell>{me => <>
    <PageHead title="Reports">Create a report or download a saved copy.</PageHead>
    <div className="actions">
      <Link className="btn btn-quiet" href="/audits#full-report">Prepare website report</Link>
      <Link className="btn btn-quiet" href="/impact">Impact and donor reports · add-on</Link>
      {meHas(me, "monthly_report") && <Link className="btn btn-quiet" href="/report">Open monthly visibility report</Link>}
    </div>
    <SavedReports recent />
    <Link href="/storage#reports">Browse all saved report files</Link>
  </>}</AppShell>;
}
