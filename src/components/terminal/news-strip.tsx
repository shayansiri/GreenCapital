"use client";

import { Newspaper } from "lucide-react";
import { NEWS_CURRENCY_LABEL, isNewsCurrency, newsClock, newsWindow, tehranDay, type NewsItem } from "@/lib/news";
import { faNum } from "@/lib/format";
import { cn } from "@/lib/cn";

const currencyName = (c: string) => (isNewsCurrency(c) ? NEWS_CURRENCY_LABEL[c] : c);

function whenText(at: number, now: number): string {
  const mins = Math.round((at - now) / 60_000);
  if (mins > 0 && mins <= 60) return `${faNum(mins)} دقیقه دیگر (${newsClock(at)})`;
  const day = tehranDay(at) === tehranDay(now) ? "امروز" : tehranDay(at) === tehranDay(now + 86_400_000) ? "فردا" : "";
  return `${day} ساعت ${newsClock(at)}`.trim();
}

export function NewsStrip({ news, now }: { news: NewsItem[]; now: number }) {
  const upcoming = news.filter((e) => newsWindow(e.at).to > now);
  if (!upcoming.length) return null;
  const running = upcoming.filter((e) => newsWindow(e.at).from <= now);
  const first = running[0] ?? upcoming[0];
  const w = newsWindow(first.at);
  return (
    <details className={cn("group border-t border-white/8 text-xs", running.length ? "bg-[#e5ad45]/15" : "bg-white/[0.03]")}>
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-1.5 sm:px-4 [&::-webkit-details-marker]:hidden">
        <Newspaper className={cn("size-3.5 shrink-0", running.length ? "text-[#f3c25e]" : "text-on-evergreen-muted")} aria-hidden />
        <span className="min-w-0 flex-1 truncate">
          {running.length ? (
            <>
              <strong className="text-[#f3c25e]">خبر مهم {currencyName(first.currency)}</strong> «<span dir="auto">{first.title}</span>»: تا ساعت {newsClock(w.to)} معامله روی
              نمادهای {first.currency} ممکن نیست.
            </>
          ) : (
            <>
              <span className="text-on-evergreen-muted">خبر مهم بعدی:</span> <strong>{first.currency}</strong> «<span dir="auto">{first.title}</span>» {whenText(first.at, now)}؛ از{" "}
              {newsClock(w.from)} تا {newsClock(w.to)} معاملات باز نمادهای {first.currency} بسته می‌شوند.
            </>
          )}
        </span>
        {upcoming.length > 1 ? (
          <span className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-[11px]">
            {faNum(upcoming.length)} خبر <span className="inline-block transition group-open:rotate-180">▾</span>
          </span>
        ) : null}
      </summary>
      {upcoming.length > 1 ? (
        <ul className="grid gap-1 border-t border-white/8 px-3 py-2 sm:px-4">
          {upcoming.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-x-2">
              <span className="font-mono tabular-nums">{whenText(e.at, now)}</span>
              <span className="rounded bg-white/10 px-1.5 font-mono text-[11px] font-bold">{e.currency}</span>
              <span dir="auto">{e.title}</span>
              <span className="text-on-evergreen-muted">
                (بدون معامله {newsClock(newsWindow(e.at).from)} تا {newsClock(newsWindow(e.at).to)})
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </details>
  );
}
