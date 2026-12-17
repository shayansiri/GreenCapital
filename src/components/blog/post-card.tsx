import Link from "next/link";
import { CalendarDays, Clock3 } from "lucide-react";
import { faDate, faNum } from "@/lib/format";
import { postPath } from "@/lib/blog";
import { snippetDescription } from "@/lib/blog-seo";
import { articleText, countWords, parseArticle, readingMinutes } from "@/lib/blog-markdown";
import { LogoMark } from "@/components/ui/logo";

export type CardPost = {
  slug: string;
  title: string;
  excerpt: string;
  metaDescription: string;
  body: string;
  category: string;
  publishedAt: Date | null;
  coverUrl: string | null;
  coverAlt: string;
};

export function PostCard({ post, priority = false }: { post: CardPost; priority?: boolean }) {
  const text = articleText(parseArticle(post.body));
  const summary = post.excerpt.trim() || snippetDescription({ metaDescription: "", excerpt: "" }, text);
  return (
    <article className="glass group flex flex-col overflow-hidden rounded-3xl transition hover:-translate-y-0.5">
      <Link href={postPath(post.slug)} className="relative block aspect-[16/9] overflow-hidden bg-stage" tabIndex={-1} aria-hidden>
        {post.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- an upload of this site, any size
          <img
            src={post.coverUrl}
            alt=""
            loading={priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : "auto"}
            decoding="async"
            className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]"
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center bg-[radial-gradient(closest-side,rgb(31_191_114/0.35),transparent)]">
            <LogoMark className="size-14 text-mint/80" />
          </span>
        )}
      </Link>
      <div className="flex flex-1 flex-col gap-3 p-5">
        {post.category ? <span className="w-fit rounded-full bg-brand/10 px-2.5 py-0.5 text-xs font-semibold text-brand">{post.category}</span> : null}
        <h2 className="font-display text-xl leading-snug">
          <Link href={postPath(post.slug)} className="hover:text-brand">
            {post.title}
          </Link>
        </h2>
        <p className="line-clamp-3 text-sm leading-7 text-ink-2">{summary}</p>
        <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 text-xs text-muted">
          {post.publishedAt ? (
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="size-3.5" aria-hidden />
              <time dateTime={post.publishedAt.toISOString()}>{faDate(post.publishedAt)}</time>
            </span>
          ) : null}
          <span className="inline-flex items-center gap-1.5">
            <Clock3 className="size-3.5" aria-hidden />
            {faNum(readingMinutes(countWords(text)))} دقیقه مطالعه
          </span>
        </div>
      </div>
    </article>
  );
}
