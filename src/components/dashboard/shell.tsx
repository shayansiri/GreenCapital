import Link from "next/link";
import { Logo } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { logoutAction } from "@/server/actions/auth";
import type { SessionUser } from "@/server/auth/session";
import { MobileNav, SidebarNav, type NavBadges, type NavVariant } from "./nav";
import { LogoutButton } from "./logout-button";
import { AnnouncementPopup } from "@/components/announcements/announcement-popup";

function Avatar() {
  return (
    <span className="gem flex size-10 shrink-0 overflow-hidden rounded-full ring-2 ring-white/15">
      <svg viewBox="0 0 40 40" aria-hidden className="size-full text-[#064227]">
        <circle cx="20" cy="15.5" r="7.5" fill="currentColor" />
        <path d="M5 41c0-8.8 6.7-15 15-15s15 6.2 15 15z" fill="currentColor" />
      </svg>
    </span>
  );
}

function UserBlock({ user, variant }: { user: SessionUser; variant: NavVariant }) {
  return (
    <div className="glass-dark flex min-w-0 items-center gap-3 rounded-2xl p-3">
      <Avatar />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold text-on-evergreen" title={user.name}>
          {user.name}
        </div>
        <div className="truncate text-right text-xs text-on-evergreen-muted" dir={variant === "admin" ? undefined : "ltr"} title={variant === "admin" ? undefined : user.email}>
          {variant === "admin" ? "مدیر سیستم" : user.email}
        </div>
      </div>
      <form action={logoutAction}>
        <LogoutButton />
      </form>
    </div>
  );
}

export function DashboardShell({
  user,
  variant,
  badges,
  soon,
  children,
}: {
  user: SessionUser;
  variant: NavVariant;
  badges: NavBadges;
  soon?: readonly string[];
  children: React.ReactNode;
}) {
  const home = variant === "admin" ? "/admin" : "/dashboard";
  return (
    <div className="min-h-dvh bg-paper lg:grid lg:grid-cols-[17rem_1fr]">
      <aside className="sticky top-0 isolate hidden h-dvh overflow-hidden bg-stage text-on-evergreen lg:block">
        <div aria-hidden className="pointer-events-none absolute -top-28 -right-24 -z-10 size-80 rounded-full bg-[radial-gradient(closest-side,rgb(31_191_114/0.3),transparent)]" />
        <div aria-hidden className="pointer-events-none absolute -bottom-36 -left-24 -z-10 size-96 rounded-full bg-[radial-gradient(closest-side,rgb(31_191_114/0.18),transparent)]" />
        <div aria-hidden className="pointer-events-none absolute inset-y-0 left-0 -z-10 w-px bg-gradient-to-b from-transparent via-mint/30 to-transparent" />
        <div className="flex h-full flex-col gap-6 overflow-x-hidden overflow-y-auto p-4">
          <div className="flex items-center justify-between px-1 pt-1">
            <Link href={home} aria-label="گرین کپیتال">
              <Logo tone="light" />
            </Link>
            <ThemeToggle className="text-on-evergreen" />
          </div>
          {variant === "admin" ? <span className="gem-gold w-fit rounded-full px-2.5 py-0.5 text-xs font-semibold">پنل مدیریت</span> : null}
          <SidebarNav variant={variant} badges={badges} soon={soon} />
          <div className="mt-auto grid gap-3">
            <Link href="/" className="px-3 text-xs text-on-evergreen-muted hover:text-on-evergreen">
              مشاهده سایت ←
            </Link>
            <UserBlock user={user} variant={variant} />
          </div>
        </div>
      </aside>

      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-white/10 bg-stage/85 px-4 text-on-evergreen backdrop-blur-xl backdrop-saturate-150 lg:hidden">
        <Link href={home} aria-label="گرین کپیتال">
          <Logo tone="light" />
        </Link>
        <div className="flex items-center gap-1">
          <ThemeToggle />
          <MobileNav variant={variant} badges={badges} soon={soon} footer={<UserBlock user={user} variant={variant} />} />
        </div>
      </header>

      <main className="dash relative isolate min-w-0 overflow-x-clip bg-paper px-4 py-6 sm:px-8 sm:py-8">
        <div aria-hidden className="glow-spot -top-48 right-[8%] -z-10 size-[42rem]" />
        <div aria-hidden className="glow-spot top-[32rem] -left-56 -z-10 size-[36rem]" />
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
      {variant === "trader" ? <AnnouncementPopup where="app" /> : null}
    </div>
  );
}
