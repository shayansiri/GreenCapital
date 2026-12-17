import type { Executor } from "@/server/db";
import { analyzeSeo, type SeoReport } from "@/lib/blog-seo";
import { listPostsForAdmin, type BlogPost } from "./blog";

export type AdminPostRow = BlogPost & { report: SeoReport };

export function configuredHost(): string | null {
  try {
    return process.env.SITE_URL?.trim() ? new URL(process.env.SITE_URL.trim()).host : null;
  } catch {
    return null;
  }
}

export async function postsWithSeo(ex: Executor): Promise<AdminPostRow[]> {
  const posts = await listPostsForAdmin(ex);
  const siteHost = configuredHost();
  return posts.map((p) => ({
    ...p,
    report: analyzeSeo({
      ...p,
      hasCover: Boolean(p.coverMediaId),
      others: posts.filter((o) => o.id !== p.id).map((o) => ({ title: o.title, focusKeyword: o.focusKeyword })),
      siteHost,
    }),
  }));
}
