import { randomBytes } from "node:crypto";
import { eq, or } from "drizzle-orm";
import { rawDb, schema } from "@sector/db";
import { PITCH_DEMO } from "@sector/shared/demo";
import { hashPassword } from "../auth/password.js";

// The shared sales demo: one fictional NGO with three months of audits that improve, a fix that was
// applied, stories with consent records and a content calendar, so a pitch can show every screen
// without touching a real website. Safe to run in production: it touches only PITCH_DEMO's fixed
// IDs, refuses if those IDs or the email belong to anything else, gives the login no usable
// password, and flags the organization read-only (auth/middleware.ts refuses every change).
// Re-running rebuilds the demo with dates relative to today.

const days = (n: number) => new Date(Date.now() - n * 86_400_000);
const istDate = (offsetDays: number) => new Date(Date.now() + 330 * 60_000 + offsetDays * 86_400_000).toISOString().slice(0, 10);

const CHECKS = ["schema", "faq_pairs", "heading_hierarchy", "front_loaded_stat", "llms_txt", "robots_txt_ai_block", "freshness"] as const;
const WEIGHTS: Record<(typeof CHECKS)[number], number> = { schema: 20, faq_pairs: 20, heading_hierarchy: 15, front_loaded_stat: 15, llms_txt: 5, robots_txt_ai_block: 15, freshness: 10 };
const DETAIL: Record<(typeof CHECKS)[number], [string, string]> = {
  schema: ["NGO structured data found (Organization, NonprofitType)", "No relevant JSON-LD schema found"],
  faq_pairs: ["Found 5 FAQ-style Q&A pairs", "Found 0 FAQ-style Q&A pairs (target: 3-6)"],
  heading_hierarchy: ["Found 1 <h1>, 6 <h2>", "Found 0 <h1>, 2 <h2>"],
  front_loaded_stat: ["Concrete figure near the top: \"1,240 children\"", "No concrete stat/figure found in the first 30% of content"],
  llms_txt: ["llms.txt found", "llms.txt not found"],
  robots_txt_ai_block: ["No AI crawlers blocked in robots.txt", "robots.txt blocks GPTBot"],
  freshness: ["Last-Modified header present", "No freshness signal found"],
};
// Three audits a month apart: 35 -> 65 -> 85, the story a pitch tells.
const HISTORY: { ago: number; passing: (typeof CHECKS)[number][] }[] = [
  { ago: 62, passing: ["robots_txt_ai_block", "heading_hierarchy", "llms_txt"] },
  { ago: 31, passing: ["robots_txt_ai_block", "heading_hierarchy", "llms_txt", "schema", "freshness"] },
  { ago: 2, passing: ["robots_txt_ai_block", "heading_hierarchy", "llms_txt", "schema", "freshness", "faq_pairs"] },
];

export async function seedPitchDemo(): Promise<{ organizationName: string }> {
  const d = PITCH_DEMO;
  const orgId = d.organizationId;
  return rawDb.transaction(async (tx) => {
    const users = await tx.select().from(schema.users).where(or(eq(schema.users.id, d.userId), eq(schema.users.email, d.email)));
    const [org] = await tx.select().from(schema.organizations).where(eq(schema.organizations.id, orgId));
    if (users.some((u) => u.id !== d.userId || u.email !== d.email)) throw new Error("Refusing: the demo email or user ID already belongs to someone else. Nothing was changed.");
    if (org && (!org.readOnlyDemo || org.name !== d.organizationName)) throw new Error("Refusing: an organization with the demo ID exists and is not the read-only demo. Nothing was changed.");
    const memberships = await tx.select().from(schema.memberships).where(eq(schema.memberships.userId, d.userId));
    if (memberships.some((m) => m.organizationId !== orgId)) throw new Error("Refusing: the demo user belongs to another organization. Nothing was changed.");

    // Rebuild from scratch: deleting the organization cascades to every org-owned row.
    if (org) await tx.delete(schema.organizations).where(eq(schema.organizations.id, orgId));
    if (!users.length) {
      // No one knows this password, and it is never printed: the only way in is POST /auth/demo.
      await tx.insert(schema.users).values({ id: d.userId, email: d.email, name: d.userName, passwordHash: await hashPassword(randomBytes(32).toString("base64url")) });
    }
    await tx.insert(schema.organizations).values({ id: orgId, name: d.organizationName, plan: d.plan, readOnlyDemo: true });
    await tx.insert(schema.memberships).values({ id: `${orgId}-membership`, userId: d.userId, organizationId: orgId, role: "owner" });
    await tx.insert(schema.organizationProfiles).values({ id: `${orgId}-profile`, organizationId: orgId, websiteUrl: d.websiteUrl, orgType: "ngo", fcraSelfDeclared: false });

    for (const [index, audit] of HISTORY.entries()) {
      const auditId = `${orgId}-audit-${index + 1}`;
      const score = audit.passing.reduce((sum, check) => sum + WEIGHTS[check], 0);
      await tx.insert(schema.audits).values({ id: auditId, organizationId: orgId, url: d.websiteUrl, score, runAt: days(audit.ago), createdAt: days(audit.ago) });
      await tx.insert(schema.findings).values(CHECKS.map((check) => {
        const passed = audit.passing.includes(check);
        return { id: `${auditId}-${check}`, organizationId: orgId, auditId, checkId: check, weight: WEIGHTS[check], passed, detail: DETAIL[check][passed ? 0 : 1], createdAt: days(audit.ago) };
      }));
    }
    await tx.insert(schema.remediationLogs).values({
      id: `${orgId}-fix-schema`, organizationId: orgId, findingId: `${orgId}-audit-1-schema`, platform: "wordpress", action: "apply_jsonld_schema",
      payload: { siteUrl: d.websiteUrl }, beforeScore: 35, afterScore: 60, status: "verified",
      detail: "Sample: organization structured data added to the homepage through the WordPress plugin.", createdAt: days(30),
    });

    await tx.insert(schema.brandKits).values({ id: `${orgId}-brand`, organizationId: orgId, voice: "Warm, plain and specific. Name what children and teachers did; never describe people as statistics or objects of pity." });
    await tx.insert(schema.consentRecords).values([
      { id: `${orgId}-consent-1`, organizationId: orgId, subjectName: "Sample Learner A", scope: "story", evidenceNote: "Sample: signed release form held by the field coordinator.", grantedAt: days(40) },
      { id: `${orgId}-consent-2`, organizationId: orgId, subjectName: "Sample Teacher B", scope: "all", evidenceNote: "Sample: verbal consent recorded on a call.", grantedAt: days(50), revokedAt: days(10) },
    ]);
    const assets = [
      { id: `${orgId}-story`, kind: "case_study", title: "Evening reading circles", status: "approved", beneficiaryRefs: ["Sample Learner A"],
        body: "When the evening reading circle started, Sample Learner A was one of six children who came. Twelve weeks later, 41 children were coming three evenings a week.\n\nThe circle meets in a borrowed classroom after farm work ends. Volunteers read aloud first, then older children read to younger ones.",
        facts: ["Sample programme register: 41 children attending by week 12."] },
      { id: `${orgId}-post-1`, kind: "social_post", title: "Teacher training week", status: "approved", beneficiaryRefs: [],
        body: "This week 18 government-school teachers joined our phonics workshop. The sound cards were the first thing their students asked to keep.", facts: ["Sample: 18 teachers attended."] },
      { id: `${orgId}-post-2`, kind: "social_post", title: "Library corner opens", status: "draft", beneficiaryRefs: [],
        body: "Our 30th library corner opened on Monday: 220 books in Telugu and English, chosen by the teachers.", facts: ["Sample: 220 books, 30th corner."] },
    ];
    await tx.insert(schema.contentAssets).values(assets.map((a) => ({ ...a, organizationId: orgId, createdBy: d.userId, model: "demo-seed" })));
    await tx.insert(schema.calendarItems).values([
      { id: `${orgId}-cal-1`, organizationId: orgId, contentAssetId: `${orgId}-post-1`, date: istDate(2), channel: "linkedin", objective: "Show the teacher programme to CSR partners", assignee: d.userName },
      { id: `${orgId}-cal-2`, organizationId: orgId, contentAssetId: `${orgId}-story`, date: istDate(9), channel: "facebook", objective: "Share a learner's story with supporters", assignee: d.userName },
    ]);
    return { organizationName: d.organizationName };
  });
}
