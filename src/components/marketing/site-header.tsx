import Link from "next/link";
import { Logo } from "@/components/ui/logo";
import { SiteMobileMenu } from "./site-mobile-menu";
import { buttonClass } from "@/components/ui/button";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import type { SessionUser } from "@/server/auth/session";
import { HotBadge } from "@/components/ui/hot-badge";
import { SoonBadge } from "@/components/ui/soon-badge";
import { NewBadge } from "@/components/ui/new-badge";
import { db } from "@/server/db";
import { getJackpotVisibility } from "@/server/services/jackpot-visibility";

export type SiteNavItem = { href: string; label: string; hot?: boolean; isNew?: boolean; soon?: boolean };

const NAV: SiteNavItem[] = [
  { href: "/#plans", label: "چالش‌ها" },
  { href: "/target-challenge", label: "چالش هدف", isNew: true },
  { href: "/#path", label: "مسیر سرمایه" },
  { href: "/#platform", label: "پلتفرم" },
  { href: "/#demo", label: "حساب دمو" },
  { href: "/rules", label: "قوانین" },
  { href: "/tournaments", label: "ترید جک‌پات", hot: true },
  { href: "/#payouts", label: "برداشت سود" },
  { href: "/blog", label: "بلاگ" },
  { href: "/#faq", label: "سؤالات" },
];

export async function SiteHeader({ user }: { user: SessionUser | null }) {
  const home = user ? (user.role === "admin" ? "/admin" : "/dashboard") : null;
  const { comingSoon } = await getJackpotVisibility(db);
  const nav = comingSoon ? NAV.filter((n) => n.href !== "/tournaments") : NAV;
  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-stage/75 text-on-evergreen backdrop-blur-xl backdrop-saturate-150">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6">
        <Link href="/" aria-label="گرین کپیتال، صفحه اصلی">
          <Logo tone="light" />
        </Link>
        <nav className="ms-4 hidden items-center gap-0.5 lg:flex" aria-label="بخش‌های سایت">
          {nav.map((n) =>
            n.soon ? (
              <span
                key={n.href}
                aria-disabled="true"
                title="به‌زودی"
                className="inline-flex cursor-default items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm whitespace-nowrap text-on-evergreen-muted/70"
              >
                {n.label}
                <SoonBadge />
              </span>
            ) : (
              <Link
                key={n.href}
                href={n.href}
                className={
                  n.isNew
                    ? "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm font-semibold whitespace-nowrap text-[#ffe9a6] transition hover:bg-white/8 hover:text-[#fff2b8]"
                    : "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm whitespace-nowrap text-on-evergreen-muted transition hover:bg-white/8 hover:text-on-evergreen"
                }
              >
                {n.label}
                {n.hot ? <HotBadge /> : null}
                {n.isNew ? <NewBadge /> : null}
              </Link>
            ),
          )}
        </nav>
        <div className="ms-auto flex items-center gap-2">
          <ThemeToggle />
          {home ? (
            <Link href={home} className={buttonClass("mint", "md")}>
              {user?.role === "admin" ? "پنل مدیریت" : "داشبورد من"}
            </Link>
          ) : (
            <>
              <Link href="/login" className="hidden rounded-lg px-3 py-2 text-sm font-semibold text-on-evergreen hover:bg-white/8 sm:inline-flex">
                ورود
              </Link>
              <Link href="/register" className={buttonClass("mint", "md")}>
                شروع چالش
              </Link>
            </>
          )}
          <SiteMobileMenu
            nav={nav}
            home={home ? { href: home, label: user?.role === "admin" ? "پنل مدیریت" : "داشبورد من" } : null}
          />
        </div>
      </div>
    </header>
  );
}
