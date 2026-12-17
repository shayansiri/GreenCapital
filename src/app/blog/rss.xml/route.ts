import { db } from "@/server/db";
import { siteOrigin } from "@/server/request";
import { sitemapPosts } from "@/server/services/blog";
import { postPath } from "@/lib/blog";
import { BRAND } from "@/config/business";

export const dynamic = "force-dynamic";

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export async function GET() {
  const [origin, posts] = await Promise.all([siteOrigin(), sitemapPosts(db)]);
  const items = posts
    .slice(0, 30)
    .map((p) => {
      const url = `${origin}${postPath(p.slug)}`;
      return [
        "<item>",
        `<title>${xml(p.title)}</title>`,
        `<link>${xml(url)}</link>`,
        `<guid isPermaLink="true">${xml(url)}</guid>`,
        p.publishedAt ? `<pubDate>${p.publishedAt.toUTCString()}</pubDate>` : "",
        p.category ? `<category>${xml(p.category)}</category>` : "",
        `<description>${xml(p.metaDescription || p.excerpt)}</description>`,
        "</item>",
      ].join("");
    })
    .join("\n");
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>${xml(`بلاگ ${BRAND.name}`)}</title>
<link>${xml(`${origin}/blog`)}</link>
<atom:link href="${xml(`${origin}/blog/rss.xml`)}" rel="self" type="application/rss+xml" />
<description>${xml(`مقاله‌های آموزشی ${BRAND.name} درباره پراپ تریدینگ و مدیریت ریسک`)}</description>
<language>fa-IR</language>
${posts[0]?.updatedAt ? `<lastBuildDate>${posts[0].updatedAt.toUTCString()}</lastBuildDate>` : ""}
${items}
</channel>
</rss>`;
  return new Response(body, { headers: { "Content-Type": "application/rss+xml; charset=utf-8", "Cache-Control": "public, max-age=600" } });
}
