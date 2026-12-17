import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarDays, Clock3, PenLine, Tag } from "lucide-react";
import { db } from "@/server/db";
import { getCurrentUser } from "@/server/auth/session";
import { siteOrigin } from "@/server/request";
import { postBySlug, relatedPosts, type PostWithAuthor } from "@/server/services/blog";
import { SiteHeader } from "@/components/marketing/site-header";
import { SiteFooter } from "@/components/marketing/site-footer";
import { ArticleBody, ArticleToc } from "@/components/blog/article-body";
import { PostCard } from "@/components/blog/post-card";
import { buttonClass } from "@/components/ui/button";
import { articleText, countWords, parseArticle, readingMinutes } from "@/lib/blog-markdown";
import { postPath, splitTags } from "@/lib/blog";
import { snippetDescription } from "@/lib/blog-seo";
import { faDate, faNum } from "@/lib/format";
import { BRAND } from "@/config/business";

type Params = Promise<{ slug: string }>;

function slugOf(raw: string) {
  try {
    return raw.includes("%") ? decodeURIComponent(raw) : raw;
  } catch {
    return raw;
  }
}

async function load(slug: string): Promise<{ post: PostWithAuthor; preview: boolean } | null> {
  const published = await postBySlug(db, slug);
  if (published) return { post: published, preview: false };
  const user = await getCurrentUser();
  if (user?.role !== "admin") return null;
  const draft = await postBySlug(db, slug, { includeDrafts: true });
  return draft ? { post: draft, preview: true } : null;
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const found = await load(slugOf((await params).slug));
  if (!found) return { title: "مقاله پیدا نشد", robots: { index: false } };
  const { post, preview } = found;
  const title = post.seoTitle.trim() || post.title;
  const description = snippetDescription(post, articleText(parseArticle(post.body)));
  const origin = await siteOrigin();
  const url = `${origin}${postPath(post.slug)}`;
  const image = post.coverUrl ? `${origin}${post.coverUrl}` : null;
  const tags = splitTags(post.tags);
  return {
    title,
    description,
    keywords: [post.focusKeyword, ...tags].filter(Boolean),
    alternates: { canonical: url },
    robots: preview ? { index: false, follow: false } : undefined,
    openGraph: {
      type: "article",
      title,
      description,
      url,
      siteName: BRAND.name,
      locale: "fa_IR",
      publishedTime: post.publishedAt?.toISOString(),
      modifiedTime: post.updatedAt.toISOString(),
      section: post.category || undefined,
      tags,
      images: image ? [{ url: image, alt: post.coverAlt || post.title }] : undefined,
    },
    twitter: { card: image ? "summary_large_image" : "summary", title, description, images: image ? [image] : undefined },
  };
}

export default async function BlogPostPage({ params }: { params: Params }) {
  const found = await load(slugOf((await params).slug));
  if (!found) notFound();
  const { post, preview } = found;
  const [user, related, origin] = await Promise.all([getCurrentUser(), relatedPosts(db, post), siteOrigin()]);
  const blocks = parseArticle(post.body);
  const text = articleText(blocks);
  const words = countWords(text);
  const tags = splitTags(post.tags);
  const url = `${origin}${postPath(post.slug)}`;

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "BlogPosting",
      headline: post.title,
      description: snippetDescription(post, text),
      mainEntityOfPage: { "@type": "WebPage", "@id": url },
      url,
      inLanguage: "fa-IR",
      datePublished: post.publishedAt?.toISOString(),
      dateModified: post.updatedAt.toISOString(),
      wordCount: words,
      ...(post.coverUrl ? { image: [`${origin}${post.coverUrl}`] } : {}),
      ...(post.category ? { articleSection: post.category } : {}),
      ...(tags.length || post.focusKeyword ? { keywords: [post.focusKeyword, ...tags].filter(Boolean).join("، ") } : {}),
      author: post.authorName ? { "@type": "Person", name: post.authorName } : { "@type": "Organization", name: BRAND.name },
      publisher: { "@type": "Organization", name: BRAND.name, logo: { "@type": "ImageObject", url: `${origin}/brand/logo.png` } },
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: BRAND.name, item: `${origin}/` },
        { "@type": "ListItem", position: 2, name: "بلاگ", item: `${origin}/blog` },
        { "@type": "ListItem", position: 3, name: post.title, item: url },
      ],
    },
  ];

  return (
    <>
      <SiteHeader user={user} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <main className="bg-paper">
        {preview ? (
          <div className="bg-warn-soft px-4 py-2.5 text-center text-sm text-warn">
            پیش‌نمایش: این مقاله {post.status === "draft" ? "پیش‌نویس است" : "هنوز به تاریخ انتشارش نرسیده"} و فقط مدیران آن را می‌بینند.{" "}
            <Link href={`/admin/blog/${post.id}`} className="font-semibold underline">
              ویرایش
            </Link>
          </div>
        ) : null}
        <article className="mx-auto max-w-3xl px-4 pt-10 pb-16 sm:px-6 lg:pt-14">
          <nav aria-label="مسیر" className="mb-5 flex flex-wrap items-center gap-1.5 text-sm text-muted">
            <Link href="/" className="hover:text-brand">
              {BRAND.name}
            </Link>
            <span aria-hidden>/</span>
            <Link href="/blog" className="hover:text-brand">
              بلاگ
            </Link>
            {post.category ? (
              <>
                <span aria-hidden>/</span>
                <Link href={`/blog?category=${encodeURIComponent(post.category)}`} className="hover:text-brand">
                  {post.category}
                </Link>
              </>
            ) : null}
          </nav>
          <h1 className="font-display text-3xl leading-snug text-ink sm:text-[2.6rem] sm:leading-[1.35]">{post.title}</h1>
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted">
            {post.publishedAt ? (
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="size-4" aria-hidden />
                <time dateTime={post.publishedAt.toISOString()}>{faDate(post.publishedAt)}</time>
              </span>
            ) : null}
            <span className="inline-flex items-center gap-1.5">
              <Clock3 className="size-4" aria-hidden />
              {faNum(readingMinutes(words))} دقیقه مطالعه
            </span>
            {post.authorName ? (
              <span className="inline-flex items-center gap-1.5">
                <PenLine className="size-4" aria-hidden />
                {post.authorName}
              </span>
            ) : null}
          </div>
          {post.excerpt ? <p className="mt-5 text-lg leading-9 text-ink-2">{post.excerpt}</p> : null}
          {post.coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- an upload of this site, any size
            <img src={post.coverUrl} alt={post.coverAlt || post.title} fetchPriority="high" decoding="async" className="mt-8 w-full rounded-3xl border border-line object-cover" />
          ) : null}
          <div className="mt-8 grid gap-8">
            <ArticleToc blocks={blocks} />
            <ArticleBody blocks={blocks} />
          </div>
          {tags.length ? (
            <ul aria-label="برچسب‌ها" className="mt-10 flex flex-wrap gap-2">
              {tags.map((t) => (
                <li key={t} className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-3 py-1 text-xs text-ink-2">
                  <Tag className="size-3" aria-hidden />
                  {t}
                </li>
              ))}
            </ul>
          ) : null}

          <aside className="relative isolate mt-12 overflow-hidden rounded-3xl bg-stage p-7 text-on-evergreen">
            <div aria-hidden className="pointer-events-none absolute -bottom-24 -left-16 -z-10 size-72 rounded-full bg-[radial-gradient(closest-side,rgb(31_191_114/0.35),transparent)]" />
            <p className="font-display text-2xl">آماده‌ای مهارتت را محک بزنی؟</p>
            <p className="mt-2 max-w-xl text-sm leading-7 text-on-evergreen-muted">
              چالش {BRAND.name} را پاس کن، حساب واقعی بگیر و سهمت از سود را به تتر برداشت کن. اول می‌توانی پلتفرم را رایگان با حساب دمو امتحان کنی.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Link href="/#plans" className={buttonClass("mint", "md", "btn-glow")}>
                خرید چالش
                <ArrowLeft className="size-4" aria-hidden />
              </Link>
              <Link href="/rules" className={buttonClass("ghost", "md", "glass-dark text-on-evergreen hover:bg-white/10 hover:text-on-evergreen")}>
                قوانین چالش
              </Link>
            </div>
          </aside>
        </article>

        {related.length ? (
          <section aria-labelledby="related" className="border-t border-line/70 bg-[color-mix(in_oklab,var(--surface-2)_45%,var(--paper))]">
            <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
              <h2 id="related" className="font-display text-2xl">
                مقاله‌های مرتبط
              </h2>
              <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {related.map((p) => (
                  <PostCard key={p.id} post={p} />
                ))}
              </div>
            </div>
          </section>
        ) : null}
      </main>
      <SiteFooter />
    </>
  );
}
