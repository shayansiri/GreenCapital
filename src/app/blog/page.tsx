import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Rss } from "lucide-react";
import { db } from "@/server/db";
import { getCurrentUser } from "@/server/auth/session";
import { siteOrigin } from "@/server/request";
import { blogCategories, publishedPosts } from "@/server/services/blog";
import { SiteHeader } from "@/components/marketing/site-header";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SectionHeading } from "@/components/marketing/section-heading";
import { PostCard } from "@/components/blog/post-card";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { faNum } from "@/lib/format";
import { BRAND } from "@/config/business";

type Search = Promise<{ page?: string; category?: string }>;

const DESCRIPTION = `مقاله‌های آموزشی ${BRAND.name} درباره پراپ تریدینگ، پاس کردن چالش، مدیریت ریسک، روان‌شناسی معامله و پلتفرم گرین تریدر.`;

function listHref(page: number, category?: string) {
  const q = new URLSearchParams();
  if (category) q.set("category", category);
  if (page > 1) q.set("page", String(page));
  const s = q.toString();
  return s ? `/blog?${s}` : "/blog";
}

export async function generateMetadata({ searchParams }: { searchParams: Search }): Promise<Metadata> {
  const { page, category } = await searchParams;
  const n = Math.max(1, Number(page) || 1);
  const title = `${category ? `${category} | ` : ""}بلاگ${n > 1 ? ` (صفحه ${faNum(n)})` : ""}`;
  const origin = await siteOrigin();
  return {
    title,
    description: DESCRIPTION,
    alternates: { canonical: `${origin}${listHref(n, category)}`, types: { "application/rss+xml": [{ url: `${origin}/blog/rss.xml`, title: `بلاگ ${BRAND.name}` }] } },
    openGraph: { type: "website", title: `${title} | ${BRAND.name}`, description: DESCRIPTION, url: `${origin}${listHref(n, category)}`, siteName: BRAND.name, locale: "fa_IR" },
  };
}

export default async function BlogPage({ searchParams }: { searchParams: Search }) {
  const { page, category } = await searchParams;
  const cat = category?.trim() || undefined;
  const [user, list, categories] = await Promise.all([getCurrentUser(), publishedPosts(db, { page: Number(page) || 1, category: cat }), blogCategories(db)]);

  return (
    <>
      <SiteHeader user={user} />
      <main>
        <section className="relative isolate overflow-hidden bg-stage text-on-evergreen">
          <div aria-hidden className="pointer-events-none absolute -top-48 -right-40 -z-10 size-[36rem] rounded-full bg-[radial-gradient(closest-side,rgb(31_191_114/0.14),transparent)]" />
          <div className="mx-auto grid max-w-6xl gap-6 px-4 pt-12 pb-12 sm:px-6 lg:pt-16">
            <SectionHeading as="h1" eyebrow="بلاگ" title={cat ? `مقاله‌های ${cat}` : "یاد بگیر، چالش را پاس کن"} tone="stage" className="max-w-3xl">
              {DESCRIPTION}
            </SectionHeading>
            {categories.length ? (
              <nav aria-label="دسته‌بندی‌ها" className="flex flex-wrap gap-2">
                <Link href="/blog" className={cn("rounded-full px-3.5 py-1.5 text-sm", !cat ? "bg-mint font-semibold text-[#03140b]" : "glass-dark text-on-evergreen hover:bg-white/10")}>
                  همه مقاله‌ها
                </Link>
                {categories.map((c) => (
                  <Link
                    key={c.category}
                    href={listHref(1, c.category)}
                    className={cn("rounded-full px-3.5 py-1.5 text-sm", cat === c.category ? "bg-mint font-semibold text-[#03140b]" : "glass-dark text-on-evergreen hover:bg-white/10")}
                  >
                    {c.category} <span className="opacity-70">({faNum(c.count)})</span>
                  </Link>
                ))}
              </nav>
            ) : null}
          </div>
        </section>

        <section className="relative isolate overflow-hidden bg-paper">
          <div aria-hidden className="glow-spot -top-20 left-[15%] -z-10 size-[32rem]" />
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
            {list.posts.length ? (
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {list.posts.map((p, i) => (
                  <PostCard key={p.id} post={p} priority={i < 3} />
                ))}
              </div>
            ) : (
              <div className="glass mx-auto max-w-xl rounded-3xl px-6 py-12 text-center">
                <p className="font-display text-2xl">{cat ? "مقاله‌ای در این دسته نیست" : "به‌زودی اولین مقاله‌ها منتشر می‌شوند"}</p>
                <p className="mt-3 text-sm leading-7 text-ink-2">تا آن موقع قوانین چالش را بخوانید یا پلتفرم را با حساب دمو امتحان کنید.</p>
                <div className="mt-6 flex flex-wrap justify-center gap-3">
                  <Link href="/rules" className={buttonClass("primary", "md")}>
                    قوانین چالش
                  </Link>
                  <Link href="/#demo" className={buttonClass("secondary", "md")}>
                    حساب دمو
                  </Link>
                </div>
              </div>
            )}

            {list.pages > 1 ? (
              <nav aria-label="صفحه‌های بلاگ" className="mt-10 flex items-center justify-center gap-3">
                {list.page > 1 ? (
                  <Link href={listHref(list.page - 1, cat)} className={buttonClass("secondary", "md")} rel="prev">
                    <ArrowRight className="size-4" aria-hidden />
                    مقاله‌های جدیدتر
                  </Link>
                ) : null}
                <span className="text-sm text-muted">
                  صفحه {faNum(list.page)} از {faNum(list.pages)}
                </span>
                {list.page < list.pages ? (
                  <Link href={listHref(list.page + 1, cat)} className={buttonClass("secondary", "md")} rel="next">
                    مقاله‌های قدیمی‌تر
                    <ArrowLeft className="size-4" aria-hidden />
                  </Link>
                ) : null}
              </nav>
            ) : null}

            <p className="mt-10 text-center text-sm text-muted">
              <a href="/blog/rss.xml" className="inline-flex items-center gap-1.5 hover:text-brand">
                <Rss className="size-4" aria-hidden />
                خبرخوان (RSS) بلاگ
              </a>
            </p>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
