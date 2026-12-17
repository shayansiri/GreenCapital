"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { Logo } from "@/components/ui/logo";
import { buttonClass } from "@/components/ui/button";
import { HotBadge } from "@/components/ui/hot-badge";
import { SoonBadge } from "@/components/ui/soon-badge";
import { NewBadge } from "@/components/ui/new-badge";
import type { SiteNavItem } from "./site-header";

export function SiteMobileMenu({
  nav,
  home,
}: {
  nav: SiteNavItem[];
  home: { href: string; label: string } | null;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    if (open) window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex size-9 items-center justify-center rounded-lg hover:bg-white/8 lg:hidden"
        aria-label="منو"
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <Menu className="size-5" aria-hidden />
      </button>
      {open
        ? createPortal(
            <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="منوی سایت">
              <button type="button" className="absolute inset-0 bg-black/55 backdrop-blur-sm" aria-label="بستن منو" onClick={() => setOpen(false)} />
              <div className="absolute inset-y-0 right-0 isolate flex w-72 max-w-[85vw] flex-col gap-5 overflow-y-auto bg-stage p-4 text-on-evergreen shadow-2xl">
                <div aria-hidden className="pointer-events-none absolute -top-24 -right-20 -z-10 size-72 rounded-full bg-[radial-gradient(closest-side,rgb(31_191_114/0.3),transparent)]" />
                <div className="flex items-center justify-between">
                  <Logo tone="light" />
                  <button type="button" onClick={() => setOpen(false)} className="inline-flex size-9 items-center justify-center rounded-lg hover:bg-white/8" aria-label="بستن منو">
                    <X className="size-5" aria-hidden />
                  </button>
                </div>
                <nav className="grid gap-1" aria-label="بخش‌های سایت">
                  {nav.map((n) =>
                    n.soon ? (
                      <span key={n.href} aria-disabled="true" className="flex cursor-default items-center gap-2 rounded-xl px-3 py-3 text-[15px] text-on-evergreen-muted/70">
                        {n.label}
                        <SoonBadge />
                      </span>
                    ) : (
                      <Link
                        key={n.href}
                        href={n.href}
                        onClick={() => setOpen(false)}
                        className={
                          n.isNew
                            ? "flex items-center gap-2 rounded-xl px-3 py-3 text-[15px] font-semibold text-[#ffe9a6] transition hover:bg-white/8 hover:text-[#fff2b8]"
                            : "flex items-center gap-2 rounded-xl px-3 py-3 text-[15px] text-on-evergreen-muted transition hover:bg-white/8 hover:text-on-evergreen"
                        }
                      >
                        {n.label}
                        {n.hot ? <HotBadge /> : null}
                        {n.isNew ? <NewBadge /> : null}
                      </Link>
                    ),
                  )}
                </nav>
                <div className="mt-auto grid gap-2 border-t border-white/10 pt-4">
                  {home ? (
                    <Link href={home.href} onClick={() => setOpen(false)} className={buttonClass("mint", "md", "w-full")}>
                      {home.label}
                    </Link>
                  ) : (
                    <>
                      <Link href="/register" onClick={() => setOpen(false)} className={buttonClass("mint", "md", "w-full")}>
                        شروع چالش
                      </Link>
                      <Link href="/login" onClick={() => setOpen(false)} className="rounded-xl px-3 py-2.5 text-center text-sm font-semibold hover:bg-white/8">
                        ورود به حساب
                      </Link>
                    </>
                  )}
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
