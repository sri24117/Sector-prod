import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { planRequiredMessage, type Feature } from "@sector/shared/plans";
import { entitlementsFor, loadPlanConfigs } from "../lib/plan-config.js";
import { scopedDb } from "@sector/db";
import { authenticate } from "../auth/middleware.js";

export async function registerAssistantRoutes(app: FastifyInstance): Promise<void> {
  app.post("/assistant", { preHandler: authenticate, config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (req, reply) => {
    const input = z.object({ message: z.string().trim().min(1).max(1200) }).safeParse(req.body);
    if (!input.success) return reply.status(400).send({ error: "invalid_input", message: "Ask a question of up to 1,200 characters." });
    const db = scopedDb(req.auth!.organizationId), org = await db.organization.get();
    const question = input.data.message.toLowerCase();
    let text: string, links: { label: string; href: string }[];
    const ent = await entitlementsFor(org), configs = await loadPlanConfigs(), limits = ent.config.limits;
    const included = (feature: Feature) => ent.features[feature];
    if (/competitor|peer|brand strong|comparison/.test(question)) {
      text = "Peer NGO comparison puts your website next to up to two peer NGO websites you choose. You get sourced headings, descriptions, calls to action and search-readiness signals. It does not estimate traffic, donations or social reach.";
      if (!included("peer_comparison")) text += " " + planRequiredMessage("peer_comparison", configs);
      links = [{ label: "Compare websites", href: "/competitors" }];
    } else if (/mailchimp|brevo|zoho|email campaign|newsletter|campaign/.test(question)) {
      text = included("email_campaigns")
        ? `Open Write, choose Email and tell it what happened, then review and approve the draft in the draft library. If your Mailchimp or Brevo account is connected, SEctOr creates it there as a draft. Your team sends it from your own email tool; SEctOr never sends email. Your plan includes ${limits.emailCampaigns} AI-drafted campaigns a month.`
        : planRequiredMessage("email_campaigns", configs);
      links = [{ label: "Draft a campaign", href: "/write" }];
    } else if (/consent|beneficiar|export|download/.test(question)) {
      text = "An approved draft can be downloaded or sent to your email tool only when each named beneficiary has active consent in this organization for that kind of content. A photo-only release does not cover a story. Record the evidence in the draft library under Consent; consent is checked again every time.";
      links = [{ label: "Manage consent", href: "/content?tab=consent" }];
    } else if (/content|draft|studio|write|ai|generat|post/.test(question)) {
      text = included("social_posts") ? `Open Write and tell it what happened, or write a draft yourself in the draft library. Manual writing works without an AI key. Check the facts, declare anyone featured, then review and approve the draft. Your plan includes ${limits.socialPosts} drafted posts a month; edits do not use another one. Unused drafts do not roll over.` : planRequiredMessage("social_posts", configs);
      links = [{ label: "Write", href: "/write" }];
    } else if (/plan|price|allowance|upgrade|billing|limit/.test(question)) {
      const price = (plan: "starter" | "growth" | "pro") => `₹${configs[plan].monthlyPrice.toLocaleString("en-IN")} a month`;
      text = `You are on ${configs[ent.plan].name}. Starter (${price("starter")}) adds a monthly score and fix list. Growth (${price("growth")}) adds the social media calendar, ${configs.growth.limits.socialPosts} AI-drafted posts and ${configs.growth.limits.emailCampaigns} email campaigns a month. Pro (${price("pro")}) adds peer NGO comparison and a quarterly funder-ready report. Prices are plus 18% GST, paid by invoice, with no auto-renewal. Asking for a plan never charges you.`;
      links = [{ label: "Plan & readiness", href: "/plan" }];
    } else if (/calendar|schedule/.test(question)) {
      text = "The social media calendar stores dates, channels, objectives and who posts. Your team approves and posts each one; SEctOr does not post automatically. Dates use Asia/Kolkata.";
      links = [{ label: "Social media calendar", href: "/calendar" }];
    } else if (/audit|score|fix|search|visibility|website|funder|trust/.test(question)) {
      const audit = await db.audits.latest();
      text = `${audit ? `Your latest saved audit scored ${audit.score}/100. ` : "Run your first website check to set a starting point. "}Open Audits & Fixes, choose a failing check, and follow its steps. The funder trust check shows what a funder looks for on your homepage. The score measures seven page checks; it is not proof of search rankings or AI answers.`;
      links = [{ label: "Audits & Fixes", href: "/audits" }];
    } else if (/team|invite|member/.test(question)) {
      text = `Owners can invite colleagues from Organization Profile. Your plan includes ${limits.teamMembers} team ${limits.teamMembers === 1 ? "member" : "members"}, counting pending invitations. A viewer can read content but cannot approve, export, edit or send it.`;
      links = [{ label: "Team invitations", href: "/account" }];
    } else {
      text = "I'm the SEctOr product guide. I can help with audits, the funder trust check, posts, email campaigns, consent, the calendar, plans and peer comparison. I use the app's documented rules and your workspace state. I don't write content or take actions in this chat.";
      links = [{ label: "Open your overview", href: "/dashboard" }, { label: "Plan & readiness", href: "/plan" }];
    }
    return { text, links, mode: "product-guide" };
  });
}
