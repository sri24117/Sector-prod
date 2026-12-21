import type { MetadataRoute } from "next";
import { PUBLIC_PAGES, siteUrl } from "../lib/site";

export const dynamic = "force-dynamic";

export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_PAGES.map((path) => ({ url: siteUrl() + path }));
}
