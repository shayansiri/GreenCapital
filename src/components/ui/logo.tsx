import { useId } from "react";
import { cn } from "@/lib/cn";
import { MARK_BARS, MARK_RING, WORDMARK, WORDMARK_LATIN } from "./logo-paths";

export function LogoMark({ className, mono = false }: { className?: string; mono?: boolean }) {
  const id = `gc-mark-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const fill = mono ? "currentColor" : `url(#${id})`;
  return (
    <svg viewBox="0 0 64 64" className={cn("size-9 shrink-0", className)} aria-hidden>
      {mono ? null : (
        <defs>
          <linearGradient id={id} x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#6af5ae" />
            <stop offset="0.5" stopColor="#1fbf72" />
            <stop offset="1" stopColor="#0b7f48" />
          </linearGradient>
        </defs>
      )}
      <path d={MARK_RING} fill="none" stroke={fill} strokeWidth="7" strokeLinecap="round" />
      <g fill={fill}>
        {MARK_BARS.map((b) => (
          <rect key={`${b.x}-${b.y}`} {...b} />
        ))}
      </g>
    </svg>
  );
}

export function Wordmark({ className, tone = "brand" }: { className?: string; tone?: "brand" | "light" }) {
  return (
    <svg viewBox={`0 0 ${WORDMARK.width} ${WORDMARK.height}`} className={cn("h-7 w-auto", className)} aria-hidden>
      <path d={WORDMARK.green} className={tone === "light" ? "fill-mint" : "fill-brand"} />
      <path d={WORDMARK.rest} fill="currentColor" />
    </svg>
  );
}

export function Logo({ className, tone = "brand", latin = true }: { className?: string; tone?: "brand" | "light"; latin?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", tone === "light" ? "text-on-evergreen" : "text-ink", className)} role="img" aria-label="گرین کپیتال">
      <LogoMark />
      <span className="flex flex-col gap-[0.35rem]">
        <Wordmark tone={tone} />
        {latin ? (
          <span className="hidden w-0 min-w-full sm:block">
            <svg
              viewBox={`0 0 ${WORDMARK_LATIN.width} ${WORDMARK_LATIN.height}`}
              className={cn("ms-auto block h-auto w-[98%]", tone === "light" ? "text-on-evergreen-muted" : "text-muted")}
              aria-hidden
            >
              <path d={WORDMARK_LATIN.d} fill="currentColor" />
            </svg>
          </span>
        ) : null}
      </span>
    </span>
  );
}
