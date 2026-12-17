import type { Metadata } from "next";
import Link from "next/link";
import { CircleAlert, CircleCheck, ExternalLink, Info, Plus } from "lucide-react";
import { db } from "@/server/db";
import { siteOrigin } from "@/server/request";
import { postsWithSeo } from "@/server/services/blog-admin";
import { PageHeader } from "@/components/dashboard/page-header";
import { Notice } from "@/components/ui/notice";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { faDate, faNum } from "@/lib/format";
import { postPath } from "@/lib/blog";
import { SEO_GRADE_LABEL } from "@/lib/blog-seo";

export const metadata: Metadata = { title: "بلاگ و سئو" };

const GRADE_TONE = { good: "bg-good-soft text-good", ok: "bg-warn-soft text-warn", poor: "bg-bad-soft text-bad" } as const;

function SiteCheck({ ok, info, children }: { ok?: boolean; info?: boolean; children: React.ReactNode }) {
  const Icon = info ? Info : ok ? CircleCheck : CircleAlert;
  return (
    <li className="flex items-start gap-2 text-sm leading-7">
      <Icon className={cn("mt-1.5 size-4 shrink-0", info ? "text-info" : ok ? "text-good" : "text-warn")} aria-hidden />
      <span>{children}</span>
    </li>
  );
}

export default async function AdminBlogPage({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  const { deleted } = await searchParams;
  const [posts, origin] = await Promise.all([postsWithSeo(db), siteOrigin()]);
  const published = posts.filter((p) => p.status === "published");
  const avg = published.length ? Math.round(published.reduce((s, p) => s + p.report.score, 0) / published.length) : null;
  const weak = published.filter((p) => p.report.grade === "poor").length;
  const noMeta = published.filter((p) => !p.metaDescription.trim()).length;
  const noCover = published.filter((p) => !p.coverMediaId).length;
  const noKeyword = published.filter((p) => !p.focusKeyword.trim()).length;
  const siteUrl = Boolean(process.env.SITE_URL?.trim());

  return (
    <>
      <PageHeader
        title="بلاگ و سئو"
        description="مقاله‌های بلاگ (/blog) را بنویسید و منتشر کنید. هر مقاله چک‌لیست سئوی خودش را دارد که هنگام نوشتن لحظه‌به‌لحظه به‌روز می‌شود."
        actions={
          <Link href="/admin/blog/new" className={buttonClass("primary", "md")}>
            <Plus className="size-4" aria-hidden />
            مقاله جدید
          </Link>
        }
      />
      {deleted ? <Notice>مقاله حذف شد.</Notice> : null}

      <div className="mb-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <section className="card grid content-start gap-3 p-5" aria-labelledby="site-seo">
          <h2 id="site-seo" className="font-semibold">
            چک‌لیست سئوی سایت
          </h2>
          <ul className="grid gap-1">
            <SiteCheck ok={siteUrl}>
              {siteUrl ? (
                <>نشانی سایت (SITE_URL) تنظیم شده است؛ نشانی‌های canonical، sitemap و اشتراک‌گذاری کامل ساخته می‌شوند.</>
              ) : (
                <>
                  SITE_URL در فایل <span dir="ltr">.env</span> تنظیم نشده؛ نشانی‌ها از آدرس درخواست ساخته می‌شوند. روی سایت اصلی آن را روی نشانی عمومی (مثل{" "}
                  <span dir="ltr">https://greencapital.example</span>) بگذارید.
                </>
              )}
            </SiteCheck>
            <SiteCheck ok>
              نقشه سایت با همه مقاله‌های منتشرشده:{" "}
              <a href="/sitemap.xml" target="_blank" className="text-brand hover:underline" dir="ltr">
                /sitemap.xml
              </a>
              ؛ فایل ربات‌ها:{" "}
              <a href="/robots.txt" target="_blank" className="text-brand hover:underline" dir="ltr">
                /robots.txt
              </a>
              ؛ خبرخوان:{" "}
              <a href="/blog/rss.xml" target="_blank" className="text-brand hover:underline" dir="ltr">
                /blog/rss.xml
              </a>
            </SiteCheck>
            <SiteCheck ok>
              هر مقاله عنوان و توضیحات متا، نشانی canonical، اطلاعات اشتراک‌گذاری (Open Graph) و داده ساختاریافته (BlogPosting و مسیر صفحه) دارد. پیش‌نویس‌ها در نتایج
              جست‌وجو نمی‌آیند.
            </SiteCheck>
            <SiteCheck info>
              سایت را در{" "}
              <a href="https://search.google.com/search-console" target="_blank" rel="noopener noreferrer" className="text-brand hover:underline">
                Google Search Console
              </a>{" "}
              ثبت و نشانی <span dir="ltr">{origin}/sitemap.xml</span> را در بخش Sitemaps آن وارد کنید تا مقاله‌های تازه زودتر دیده شوند.
            </SiteCheck>
            {published.length ? (
              <>
                <SiteCheck ok={!noKeyword}>{noKeyword ? `${faNum(noKeyword)} مقاله منتشرشده کلمه کلیدی اصلی ندارد.` : "همه مقاله‌های منتشرشده کلمه کلیدی اصلی دارند."}</SiteCheck>
                <SiteCheck ok={!noMeta}>{noMeta ? `${faNum(noMeta)} مقاله منتشرشده توضیحات متا ندارد.` : "همه مقاله‌های منتشرشده توضیحات متا دارند."}</SiteCheck>
                <SiteCheck ok={!noCover}>{noCover ? `${faNum(noCover)} مقاله منتشرشده تصویر شاخص ندارد.` : "همه مقاله‌های منتشرشده تصویر شاخص دارند."}</SiteCheck>
                <SiteCheck ok={!weak}>{weak ? `امتیاز سئوی ${faNum(weak)} مقاله منتشرشده ضعیف است (زیر ۵۰).` : "هیچ مقاله منتشرشده‌ای امتیاز سئوی ضعیف ندارد."}</SiteCheck>
              </>
            ) : null}
          </ul>
        </section>
        <dl className="card grid grid-cols-2 content-start gap-4 p-5 text-sm">
          <div>
            <dt className="text-xs text-muted">منتشرشده</dt>
            <dd className="font-display text-2xl">{faNum(published.length)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">پیش‌نویس</dt>
            <dd className="font-display text-2xl">{faNum(posts.length - published.length)}</dd>
          </div>
          <div className="col-span-2">
            <dt className="text-xs text-muted">میانگین امتیاز سئوی مقاله‌های منتشرشده</dt>
            <dd className="font-display text-2xl">{avg === null ? "—" : `${faNum(avg)} از ۱۰۰`}</dd>
          </div>
        </dl>
      </div>

      {posts.length ? (
        <div className="card table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>عنوان</th>
                <th>وضعیت</th>
                <th>سئو</th>
                <th>کلمه کلیدی</th>
                <th>دسته</th>
                <th>انتشار</th>
                <th>آخرین ویرایش</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {posts.map((p) => {
                const problems = p.report.checks.filter((c) => c.status === "bad").length;
                return (
                  <tr key={p.id}>
                    <td className="max-w-[22rem]">
                      <Link href={`/admin/blog/${p.id}`} className="font-semibold hover:text-brand">
                        {p.title}
                      </Link>
                      <span className="block truncate text-xs text-muted">/blog/{p.slug}</span>
                    </td>
                    <td>
                      <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap", p.status === "published" ? "bg-good-soft text-good" : "bg-surface-2 text-ink-2")}>
                        {p.status === "published" ? "منتشر شده" : "پیش‌نویس"}
                      </span>
                    </td>
                    <td className="whitespace-nowrap">
                      <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", GRADE_TONE[p.report.grade])}>
                        {SEO_GRADE_LABEL[p.report.grade]} ({faNum(p.report.score)})
                      </span>
                      {problems ? <span className="block text-xs text-bad">{faNum(problems)} مشکل</span> : null}
                    </td>
                    <td className="text-sm">{p.focusKeyword || <span className="text-bad">ندارد</span>}</td>
                    <td className="text-sm">{p.category || "—"}</td>
                    <td className="text-xs whitespace-nowrap text-muted">{p.publishedAt ? faDate(p.publishedAt) : "—"}</td>
                    <td className="text-xs whitespace-nowrap text-muted">{faDate(p.updatedAt)}</td>
                    <td className="whitespace-nowrap">
                      <Link href={`/admin/blog/${p.id}`} className="text-sm text-brand hover:underline">
                        ویرایش
                      </Link>
                      <Link href={postPath(p.slug)} target="_blank" className="ms-3 inline-flex items-center gap-1 text-sm text-ink-2 hover:text-brand">
                        <ExternalLink className="size-3.5" aria-hidden />
                        {p.status === "published" ? "مشاهده" : "پیش‌نمایش"}
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="card p-8 text-center">
          <p className="font-semibold">هنوز مقاله‌ای ننوشته‌اید.</p>
          <p className="mt-2 text-sm text-muted">اولین مقاله را بنویسید؛ چک‌لیست سئو کنار ویرایشگر کمک می‌کند در گوگل بهتر دیده شود.</p>
          <Link href="/admin/blog/new" className={buttonClass("primary", "md", "mt-5")}>
            <Plus className="size-4" aria-hidden />
            مقاله جدید
          </Link>
        </div>
      )}
    </>
  );
}
