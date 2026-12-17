import type { MetadataRoute } from "next";
import { siteOrigin } from "@/server/request";

export const dynamic = "force-dynamic";

export default async function robots(): Promise<MetadataRoute.Robots> {
  const origin = await siteOrigin();
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/dashboard", "/trade", "/api/", "/reset-password"] },
    sitemap: `${origin}/sitemap.xml`,
  };
}
