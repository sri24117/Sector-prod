import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { hasFeature, PLAN_NAMES, normalizePlan, planRequiredMessage } from "@sector/shared/plans";
import { scopedDb } from "@sector/db";
import { authenticate } from "../auth/middleware.js";

export async function registerAssistantRoutes(app: FastifyInstance): Promise<void> {
  app.post("/assistant", { preHandler: authenticate, config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (req, reply) => {
    const input = z.object({ message: z.string().trim().min(1).max(1200) }).safeParse(req.body);
    if (!input.success) return reply.status(400).send({ error: "invalid_input", message: "Ask a question of up to 1,200 characters." });
    const db = scopedDb(req.auth!.organizationId), org = await db.organization.get();
    const plan = normalizePlan(org?.plan), question = input.data.message.toLowerCase();
    let text: string, links: { label: string; href: string }[];
    if (/competitor|peer|brand strong|comparison/.test(question)) {
      text = "Brand & Peers compares your website with up to two public websites. You get sourced headings, descriptions, calls to action, and search-readiness signals. It does not estimate traffic, donations, or social reach.";
      if (!hasFeature(plan, "research_report")) text += " " + planRequiredMessage("research_report");
      links = [{ label: "Compare websites", href: "/competitors" }];
    } else if (/postiz|publish|distribut|campaign/.test(question)) {
      text = "Start with a saved draft in Content Studio. Review and approve it, then choose its channels in Campaign Studio. Manual downloads require active consent for anyone featured. Pro and Max can connect a separate Postiz workspace and send approved text as drafts for final review. SEctOr does not automatically publish those drafts.";
      links = [{ label: "Campaign Studio", href: "/campaigns" }, { label: "Review drafts", href: "/content" }];
    } else if (/consent|beneficiar|export|download/.test(question)) {
      text = "An approved draft can be downloaded only when each named beneficiary has active consent in this organization for the kind of content used. A photo-only release does not cover a story. Record the evidence in Content Studio; consent is checked again on every export and Postiz handoff.";
      links = [{ label: "Manage consent", href: "/content?tab=consent" }];
    } else if (/content|draft|studio|write|ai|generat/.test(question)) {
      text = hasFeature(plan, "content") ? "Open Content Studio and choose New draft. Manual writing works without an AI key. Add source facts and declare anyone featured, save the draft, review it, then approve it. AI drafting appears only when the provider is configured. Growth includes 15 new pieces per calendar month; edits do not use another piece." : planRequiredMessage("content");
      links = [{ label: "Content Studio", href: "/content?tab=create" }];
    } else if (/fcra|grant|compliance/.test(question)) {
      const profile = await db.organizationProfile.get();
      text = `Your FCRA verification is ${profile?.fcraConfirmedAt ? "confirmed by operations" : "not yet confirmed by operations"}. Ad Grants requires Max, confirmed FCRA, and Google API approval. A Max plan alone does not enable live monitoring.`;
      links = [{ label: "Organization profile", href: "/account" }, { label: "Ad Grants", href: "/ad-grants" }];
    } else if (/plan|price|allowance|upgrade|billing/.test(question)) {
      text = `You are on ${PLAN_NAMES[plan]}. Free includes audits and manual instructions. Starter Audit & Fix is ₹1,999 once for the full report and supported WordPress organization structured-data fix. Growth adds content, calendar and team tools at ₹5,999/month. Pro adds assisted Postiz distribution. Max includes Ad Grants access subject to verification and provider setup. Starter's paid base price can be credited once against the same organization's first monthly Growth payment within 30 days; operations verifies eligibility. Pro and Max are waitlisted. Clicking a plan never charges you or activates it.`;
      links = [{ label: "Plan & readiness", href: "/plan" }];
    } else if (/calendar|schedule/.test(question)) {
      text = "The Editorial Calendar stores dates, channels, objectives and responsible people. Choose a starter-plan slot, write the draft, then save the calendar entry. Calendar entries are plans for manual posting; they do not publish content. Dates use Asia/Kolkata.";
      links = [{ label: "Editorial Calendar", href: "/calendar" }];
    } else if (/audit|score|fix|search|visibility|website/.test(question)) {
      const audit = await db.audits.latest();
      text = `${audit ? `Your latest saved audit scored ${audit.score}/100. ` : "Run your first website audit to establish a baseline. "}Open Audits & Fixes, select a failing check, and follow its manual steps. The WordPress organization structured-data fix requires Starter or above, a connection and your approval. The score measures seven page-readiness checks; it is not proof of search rankings or AI citations.`;
      links = [{ label: "Audits & Fixes", href: "/audits" }];
    } else if (/team|invite|member/.test(question)) {
      text = "Owners can invite colleagues from Organization Profile. Growth includes three seats, counting pending invitations; Pro and Max have no seat cap yet. A viewer can read content but cannot approve, export, edit or send it.";
      links = [{ label: "Team invitations", href: "/account" }];
    } else {
      text = "I’m the SEctOr product guide. I can help with audits, content drafts, consent, campaigns, Postiz, the calendar, plans and website comparisons. I use the app’s documented rules and your workspace state. Ask about one of those workflows; I don’t generate content or take actions in this chat.";
      links = [{ label: "Open your overview", href: "/dashboard" }, { label: "Plan & readiness", href: "/plan" }];
    }
    return { text, links, mode: "product-guide" };
  });
}
