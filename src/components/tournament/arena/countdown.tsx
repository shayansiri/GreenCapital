"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/cn";
import s from "./arena.module.css";

const two = (n: number) => n.toLocaleString("fa-IR", { minimumIntegerDigits: 2, useGrouping: false });

function parts(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  return { d: Math.floor(total / 86_400), h: Math.floor((total % 86_400) / 3600), m: Math.floor((total % 3600) / 60), s: total % 60 };
}

export function Countdown({ target, serverNow, size = "lg" }: { target: number; serverNow: number; size?: "lg" | "sm" }) {
  const router = useRouter();
  const [left, setLeft] = useState(target - serverNow);
  const refreshed = useRef(false);

  useEffect(() => {
    const skew = serverNow - Date.now();
    const offset = Math.abs(skew) > 60_000 ? skew : 0;
    const tick = () => {
      const ms = target - (Date.now() + offset);
      setLeft(ms);
      if (ms <= 0 && !refreshed.current) {
        refreshed.current = true;
        setTimeout(() => router.refresh(), 1500);
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [target, serverNow, router]);

  const p = parts(left);
  const units = [
    { v: p.d, label: "روز", wide: p.d > 99 },
    { v: p.h, label: "ساعت" },
    { v: p.m, label: "دقیقه" },
    { v: p.s, label: "ثانیه" },
  ];
  const big = size === "lg";
  return (
    <div
      role="timer"
      aria-label={`${p.d.toLocaleString("fa-IR")} روز، ${p.h.toLocaleString("fa-IR")} ساعت، ${p.m.toLocaleString("fa-IR")} دقیقه و ${p.s.toLocaleString("fa-IR")} ثانیه`}
      dir="ltr"
      className="flex items-start justify-center gap-1.5 sm:gap-3"
    >
      {units.map((u, i) => (
        <div key={u.label} className="flex items-start gap-1.5 sm:gap-3">
          {i > 0 ? (
            <span aria-hidden className={cn(s.blink, "font-display text-[#d6ab52]/80", big ? "pt-3 text-3xl sm:pt-5 sm:text-5xl" : "pt-2 text-xl")}>
              :
            </span>
          ) : null}
          <div className="flex flex-col items-center gap-2">
            <div
              className={cn(
                s.digit,
                "flex items-center justify-center rounded-2xl",
                big ? "h-[4.5rem] min-w-[4.25rem] px-2 sm:h-28 sm:min-w-28 sm:rounded-3xl" : "h-14 min-w-14 px-1.5",
                u.wide && (big ? "sm:min-w-36" : ""),
              )}
            >
              <span key={u.v} className={cn(s.tick, s.gold, "font-display leading-none tabular-nums", big ? "text-4xl sm:text-6xl" : "text-2xl")}>
                {two(u.v)}
              </span>
            </div>
            <span className={cn("font-semibold tracking-wide text-[#f4efe2]/70", big ? "text-xs sm:text-sm" : "text-[11px]")}>{u.label}</span>
          </div>
        </div>
      ))}
    </div>
  );
}
