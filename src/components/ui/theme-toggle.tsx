"use client";

import { SunMoon } from "lucide-react";
import { cn } from "@/lib/cn";
import { THEME_KEY } from "./theme-script";

export function ThemeToggle({ className }: { className?: string }) {
  function toggle() {
    const root = document.documentElement;
    const current =
      root.dataset.theme ?? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    const next = current === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {}
  }
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="تغییر حالت روشن و تیره"
      title="حالت روشن / تیره"
      className={cn(
        "inline-flex size-9 items-center justify-center rounded-lg text-current opacity-80 transition hover:bg-current/10 hover:opacity-100",
        className,
      )}
    >
      <SunMoon className="size-[1.15rem]" aria-hidden />
    </button>
  );
}
