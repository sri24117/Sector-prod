import type { MetadataRoute } from "next";
import { siteUrl } from "../lib/site";

export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/account", "/admin", "/audits", "/calendar", "/campaigns", "/competitors", "/content", "/dashboard", "/demo", "/impact", "/invitations", "/media", "/plan$", "/report", "/research", "/reset-password", "/welcome"] },
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
