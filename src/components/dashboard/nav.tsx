"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Gift,
  Newspaper,
  BadgeCheck,
  CalendarClock,
  CreditCard,
  KeyRound,
  Landmark,
  LayoutDashboard,
  LifeBuoy,
  ListChecks,
  Megaphone,
  Menu,
  ReceiptText,
  ScrollText,
  ShoppingBag,
  SlidersHorizontal,
  TicketPercent,
  Trophy,
  Users,
  WalletCards,
  X,
  ShieldAlert,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { LinkPending } from "@/components/ui/link-pending";
import { HotBadge } from "@/components/ui/hot-badge";
import { SoonBadge } from "@/components/ui/soon-badge";
import { NewBadge } from "@/components/ui/new-badge";
import { TwiceMark } from "@/components/target/icons";
import { faNum } from "@/lib/format";

const NAVS = {
  trader: [
    { href: "/dashboard", label: "نمای کلی", icon: LayoutDashboard, exact: true },
    { href: "/dashboard/new-challenge", label: "خرید چالش", icon: ShoppingBag },
    { href: "/dashboard/target", label: "چالش هدف", icon: TwiceMark, isNew: true },
    { href: "/dashboard/tournaments", label: "ترید جک‌پات", icon: Trophy, hot: true },
    { href: "/dashboard/referral", label: "دعوت دوستان", icon: Gift },
    { href: "/dashboard/tickets", label: "تیکت‌ها", icon: LifeBuoy, badge: "tickets" },
    { href: "/dashboard/billing", label: "سفارش‌ها و پرداخت", icon: ReceiptText },
    { href: "/dashboard/profile", label: "پروفایل و احراز هویت", icon: BadgeCheck },
  ],
  admin: [
    { href: "/admin", label: "نمای کلی", icon: LayoutDashboard, exact: true },
    { href: "/admin/credentials", label: "تخصیص حساب", icon: KeyRound, badge: "awaiting" },
    { href: "/admin/tickets", label: "تیکت‌ها", icon: LifeBuoy, badge: "tickets" },
    { href: "/admin/fraud", label: "تشخیص تقلب", icon: ShieldAlert, badge: "fraud" },
    { href: "/admin/accounts", label: "حساب‌های معاملاتی", icon: WalletCards },
    { href: "/admin/users", label: "کاربران", icon: Users },
    { href: "/admin/orders", label: "سفارش‌ها", icon: CreditCard },
    { href: "/admin/plans", label: "چالش‌ها و قیمت‌ها", icon: ListChecks },
    { href: "/admin/rules", label: "قوانین سایت", icon: ScrollText },
    { href: "/admin/news", label: "اخبار مهم", icon: CalendarClock, badge: "news" },
    { href: "/admin/blog", label: "بلاگ و سئو", icon: Newspaper },
    { href: "/admin/tournaments", label: "تورنومنت ترید جک‌پات", icon: Trophy },
    { href: "/admin/referrals", label: "دعوت دوستان", icon: Gift },
    { href: "/admin/discounts", label: "کدهای تخفیف", icon: TicketPercent },
    { href: "/admin/announcements", label: "اعلان‌ها", icon: Megaphone },
    { href: "/admin/trading", label: "تنظیمات معاملات", icon: SlidersHorizontal },
    { href: "/admin/settings", label: "پرداخت و تحویل حساب", icon: Landmark },
  ],
} as const;

export type NavVariant = keyof typeof NAVS;
export type NavBadges = Partial<Record<"tickets" | "awaiting" | "fraud", number>> & { news?: "!" };

type NavProps = { variant: NavVariant; badges: NavBadges; soon?: readonly string[] };

function NavLinks({ variant, badges, soon = [], onNavigate }: NavProps & { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <ul className="grid gap-1">
      {NAVS[variant].map((item) => {
        const active = "exact" in item && item.exact ? pathname === item.href : pathname.startsWith(item.href);
        const count = "badge" in item ? badges[item.badge] : undefined;
        const Icon = item.icon;
        const isSoon = soon.includes(item.href);
        const isNew = "isNew" in item && item.isNew;
        if (isSoon && variant === "trader") {
          return (
            <li key={item.href}>
              <span aria-disabled="true" className="flex cursor-default items-center gap-3 rounded-xl px-2 py-1.5 text-sm text-on-evergreen-muted/60">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.04]">
                  <Icon className="size-4" aria-hidden />
                </span>
                <span className="flex flex-1 items-center gap-1.5">
                  {item.label}
                  <SoonBadge />
                </span>
              </span>
            </li>
          );
        }
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={cn(
                "group flex items-center gap-3 rounded-xl px-2 py-1.5 text-sm transition",
                active
                  ? "bg-white/[0.07] font-semibold text-on-evergreen shadow-[0_1px_0_rgb(255_255_255/0.08)_inset,0_12px_30px_-18px_rgb(79_240_160/0.7)] ring-1 ring-white/10"
                  : "text-on-evergreen-muted hover:bg-white/5 hover:text-on-evergreen",
              )}
            >
              <span
                className={cn(
                  "flex size-8 shrink-0 items-center justify-center rounded-lg transition",
                  isNew
                    ? "bg-[linear-gradient(135deg,#ffe58a,#e0a11c)] shadow-[0_0_0_1px_rgb(255_255_255/0.3)_inset,0_6px_16px_-8px_rgb(224_161_28/0.9)]"
                    : active
                      ? "gem"
                      : "bg-white/[0.06] text-on-evergreen-muted group-hover:text-on-evergreen",
                )}
              >
                <LinkPending>
                  <Icon className="size-4" aria-hidden />
                </LinkPending>
              </span>
              <span className="flex flex-1 items-center gap-1.5">
                {item.label}
                {isSoon ? <SoonBadge /> : "hot" in item && item.hot ? <HotBadge /> : isNew ? <NewBadge /> : null}
              </span>
              {count ? (
                <span className="gem min-w-5 rounded-full px-1.5 text-center text-[0.7rem] font-bold leading-5">{typeof count === "number" ? faNum(count) : count}</span>
              ) : null}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function SidebarNav(props: NavProps) {
  return (
    <nav aria-label="منوی داشبورد">
      <NavLinks {...props} />
    </nav>
  );
}

export function MobileNav({
  variant,
  badges,
  soon,
  footer,
}: NavProps & {
  footer: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const desktop = window.matchMedia("(min-width: 64rem)");
    const closeOnDesktop = () => { if (desktop.matches) setOpen(false); };
    desktop.addEventListener("change", closeOnDesktop);
    closeOnDesktop();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      desktop.removeEventListener("change", closeOnDesktop);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex size-9 items-center justify-center rounded-lg text-on-evergreen hover:bg-white/8 lg:hidden"
        aria-label="باز کردن منو"
        aria-expanded={open}
      >
        <Menu className="size-5" aria-hidden />
      </button>
      {open
        ? createPortal(
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="منو">
          <button type="button" className="absolute inset-0 bg-black/50 backdrop-blur-sm" aria-label="بستن منو" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 right-0 isolate flex w-72 max-w-[85vw] flex-col gap-6 overflow-hidden bg-stage p-4 text-on-evergreen shadow-2xl">
            <div aria-hidden className="pointer-events-none absolute -top-24 -right-20 -z-10 size-72 rounded-full bg-[radial-gradient(closest-side,rgb(31_191_114/0.3),transparent)]" />
            <div className="flex shrink-0 justify-end">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="inline-flex size-9 items-center justify-center rounded-lg hover:bg-white/8"
                aria-label="بستن منو"
              >
                <X className="size-5" aria-hidden />
              </button>
            </div>
            <nav aria-label="منوی داشبورد" className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain">
              <NavLinks variant={variant} badges={badges} soon={soon} onNavigate={() => setOpen(false)} />
            </nav>
            <div className="shrink-0">{footer}</div>
          </div>
        </div>,
            document.body,
          )
        : null}
    </>
  );
}
