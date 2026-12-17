import type { MetadataRoute } from "next";
import { db } from "@/server/db";
import { siteOrigin } from "@/server/request";
import { sitemapPosts } from "@/server/services/blog";
import { postPath } from "@/lib/blog";
import { getJackpotVisibility } from "@/server/services/jackpot-visibility";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [origin, posts, jackpot] = await Promise.all([siteOrigin(), sitemapPosts(db), getJackpotVisibility(db)]);
  const page = (path: string, changeFrequency: "daily" | "weekly" | "monthly", priority: number, lastModified?: Date) => ({
    url: `${origin}${path}`,
    ...(lastModified ? { lastModified } : {}),
    changeFrequency,
    priority,
  });
  return [
    page("/", "weekly", 1),
    page("/target-challenge", "weekly", 0.9),
    page("/rules", "monthly", 0.8),
    page("/rules/target", "monthly", 0.7),
    ...(jackpot.comingSoon ? [] : [page("/tournaments", "daily", 0.7), page("/tournaments/winners", "weekly", 0.5)]),
    page("/terms", "monthly", 0.4),
    page("/blog", "daily", 0.8, posts[0]?.updatedAt),
    ...posts.map((p) => page(postPath(p.slug), "monthly", 0.7, p.updatedAt)),
  ];
}
