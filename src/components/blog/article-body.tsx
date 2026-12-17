import Link from "next/link";
import { cn } from "@/lib/cn";
import type { Block, Inline } from "@/lib/blog-markdown";

function Spans({ spans }: { spans: Inline[] }) {
  return (
    <>
      {spans.map((s, i) => {
        const content = s.bold ? <strong className="font-bold text-ink">{s.text}</strong> : s.text;
        if (s.kind === "text") return <span key={i}>{content}</span>;
        const cls = "font-semibold text-brand underline decoration-brand/30 underline-offset-4 hover:decoration-brand";
        return s.href.startsWith("/") || s.href.startsWith("#") ? (
          <Link key={i} href={s.href} className={cls}>
            {content}
          </Link>
        ) : (
          <a key={i} href={s.href} className={cls} target="_blank" rel="noopener noreferrer">
            {content}
          </a>
        );
      })}
    </>
  );
}

export function ArticleBody({ blocks, className }: { blocks: Block[]; className?: string }) {
  return (
    <div className={cn("grid gap-5 text-[1.05rem] leading-9 text-ink-2", className)}>
      {blocks.map((b, i) => {
        switch (b.kind) {
          case "h1":
          case "h2":
            return (
              <h2 key={i} id={b.id} className="mt-6 scroll-mt-24 font-display text-2xl leading-snug text-ink sm:text-[1.7rem]">
                <Spans spans={b.inline} />
              </h2>
            );
          case "h3":
            return (
              <h3 key={i} id={b.id} className="mt-3 scroll-mt-24 font-display text-xl leading-snug text-ink">
                <Spans spans={b.inline} />
              </h3>
            );
          case "p":
            return (
              <p key={i}>
                <Spans spans={b.inline} />
              </p>
            );
          case "quote":
            return (
              <blockquote key={i} className="rounded-2xl border-s-4 border-brand/60 bg-brand/5 px-5 py-4 text-ink">
                {b.lines.map((l, j) => (
                  <p key={j}>
                    <Spans spans={l} />
                  </p>
                ))}
              </blockquote>
            );
          case "ul":
          case "ol": {
            const List = b.kind === "ul" ? "ul" : "ol";
            return (
              <List key={i} className={cn("grid gap-2 ps-6", b.kind === "ul" ? "list-disc marker:text-brand" : "list-decimal marker:font-semibold marker:text-brand")}>
                {b.items.map((it, j) => (
                  <li key={j} className="ps-1">
                    <Spans spans={it} />
                  </li>
                ))}
              </List>
            );
          }
          case "img":
            return (
              <figure key={i} className="grid gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element -- uploads of this site or https pictures, any size */}
                <img src={b.src} alt={b.alt} loading="lazy" decoding="async" className="w-full rounded-2xl border border-line object-cover" />
                {b.caption ? <figcaption className="text-center text-sm text-muted">{b.caption}</figcaption> : null}
              </figure>
            );
          case "hr":
            return <hr key={i} className="my-2 border-line" />;
        }
      })}
    </div>
  );
}

export function ArticleToc({ blocks }: { blocks: Block[] }) {
  const heads = blocks.filter((b): b is Extract<Block, { kind: "h1" | "h2" | "h3" }> => b.kind === "h1" || b.kind === "h2" || b.kind === "h3");
  if (heads.length < 3) return null;
  return (
    <nav aria-label="فهرست مطالب" className="glass rounded-2xl p-5">
      <p className="font-semibold text-ink">فهرست مطالب</p>
      <ol className="mt-3 grid gap-2 text-sm">
        {heads.map((h) => (
          <li key={h.id} className={h.kind === "h3" ? "ps-4" : ""}>
            <a href={`#${h.id}`} className="text-ink-2 hover:text-brand">
              {h.text}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
