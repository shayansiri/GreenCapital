import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { and, eq, inArray } from "drizzle-orm";
import { CandlestickChart, CircleCheck, FlaskConical, Layers, LifeBuoy, Plus, Wallet } from "lucide-react";
import { db } from "@/server/db";
import { orders, tickets } from "@/server/db/schema";
import { requireUser } from "@/server/auth/session";
import { groupIntoChallenges, listUserAccounts } from "@/server/services/accounts";
import { ticketAccountOptions } from "@/server/services/tickets";
import { userOverview } from "@/server/services/stats";
import { DEMO_BALANCE, findDemoAccount } from "@/server/services/demo";
import { DemoButton } from "@/components/marketing/demo-button";
import { StatTile } from "@/components/dashboard/stat-tile";
import { ChallengeCard } from "@/components/dashboard/challenge-card";
import { EmptyState } from "@/components/dashboard/empty-state";
import { buttonClass } from "@/components/ui/button";
import { LinkPending } from "@/components/ui/link-pending";
import { Notice } from "@/components/ui/notice";
import { ThemeArt } from "@/components/ui/art";
import { faDate, faNum, money, usd } from "@/lib/format";
import { PLATFORM } from "@/config/business";
import banner from "@/assets/landing/dashboard-banner.webp";
import trophyLight from "@/assets/landing/trophy-light.webp";
import trophyDark from "@/assets/landing/trophy-dark.webp";

export const metadata: Metadata = { title: "داشبورد" };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ purchased?: string }> }) {
  const user = await requireUser();
  const { purchased } = await searchParams;
  const [accounts, overview, openTickets, userOrders, demo, requestOptions] = await Promise.all([
    listUserAccounts(db, user.id),
    userOverview(db, user.id),
    db
      .select({ id: tickets.id, number: tickets.number, accountId: tickets.accountId, type: tickets.type })
      .from(tickets)
      .where(and(eq(tickets.userId, user.id), inArray(tickets.status, ["open", "in_review"]))),
    db.select({ id: orders.id, paidAt: orders.paidAt, createdAt: orders.createdAt }).from(orders).where(eq(orders.userId, user.id)),
    findDemoAccount(db, user.id),
    ticketAccountOptions(db, user.id),
  ]);
  const requestBlocks = new Map<string, string>();
  for (const type of ["phase1_passed", "phase2_passed", "withdrawal"] as const) {
    for (const o of requestOptions[type]) if (o.blockedReason) requestBlocks.set(o.id, o.blockedReason);
  }
  const challenges = groupIntoChallenges(accounts);
  const bought = purchased ? accounts.find((a) => a.orderId === purchased && a.phase === "phase1") : undefined;
  const orderDates = new Map(userOrders.map((o) => [o.id, o.paidAt ?? o.createdAt]));

  const active = accounts.filter((a) => a.status === "active");
  const fundedCapital = active.filter((a) => a.phase === "funded").reduce((s, a) => s + a.startingBalance, 0);
  const inEvaluation = active.filter((a) => a.phase !== "funded").length;
  const tradeable = [...active].sort((a, b) => ["phase1", "phase2", "funded"].indexOf(b.phase) - ["phase1", "phase2", "funded"].indexOf(a.phase))[0];

  const sorted = [...challenges].sort((a, b) => {
    const dead = (c: typeof a) => (c.accounts[c.accounts.length - 1].status === "failed" ? 1 : 0);
    return dead(a) - dead(b);
  });

  return (
    <>
      <section className="relative isolate mb-8 overflow-hidden rounded-[1.75rem] bg-stage text-on-evergreen shadow-[0_30px_60px_-34px_rgb(4_18_11/0.9)]">
        <div aria-hidden className="pointer-events-none absolute -top-24 right-[10%] -z-10 size-80 rounded-full bg-[radial-gradient(closest-side,rgb(31_191_114/0.16),transparent)]" />
        <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 rounded-[1.75rem] ring-1 ring-white/10 ring-inset" />
        <Image
          src={banner}
          alt=""
          sizes="(min-width: 640px) 760px, 100vw"
          quality={90}
          loading="eager"
          fetchPriority="high"
          className="relative -z-20 h-44 w-full object-cover select-none [mask-image:linear-gradient(to_bottom,#000_70%,transparent)] sm:absolute sm:top-1/2 sm:-left-[4%] sm:h-[118%] sm:w-auto sm:max-w-none sm:-translate-y-1/2 sm:[mask-image:linear-gradient(to_right,#000_70%,transparent)]"
          draggable={false}
        />
        <div className="relative px-6 pb-7 sm:w-[54%] sm:py-10 sm:ps-10 sm:pe-0 lg:w-[52%]">
          <p className="eyebrow inline-flex items-center gap-2 text-mint">
            <span aria-hidden className="h-px w-6 bg-mint/60" />
            {faDate(new Date())}
          </p>
          <h1 className="mt-2 font-display text-3xl leading-snug sm:text-4xl">
            <span className="text-glass-gradient">{user.name}</span>
          </h1>
          <p className="mt-3 max-w-md text-sm leading-7 text-on-evergreen-muted">
            حساب‌های هر چالش، از فاز ۱ تا حساب واقعی، به ترتیب و متصل به هم در اینجا نمایش داده می‌شوند.
          </p>
          <div className="mt-6 flex flex-wrap gap-2.5">
            {tradeable ? (
              <Link href={`/trade/${tradeable.id}`} className={buttonClass("mint", "md", "btn-glow")}>
                <LinkPending><CandlestickChart className="size-4" aria-hidden /></LinkPending>
                ورود به {PLATFORM.name}
              </Link>
            ) : null}
            <Link href="/dashboard/new-challenge" className={buttonClass(tradeable ? "ghost" : "mint", "md", tradeable ? "glass-dark text-on-evergreen hover:bg-white/10 hover:text-on-evergreen" : "btn-glow")}>
              <LinkPending><Plus className="size-4" aria-hidden /></LinkPending>
              خرید چالش جدید
            </Link>
            <Link href="/dashboard/tickets/new" className={buttonClass("ghost", "md", "glass-dark text-on-evergreen hover:bg-white/10 hover:text-on-evergreen")}>
              <LinkPending><LifeBuoy className="size-4" aria-hidden /></LinkPending>
              ثبت تیکت
            </Link>
          </div>
        </div>
      </section>

      {bought ? (
        <Notice>
          {bought.status === "active" && bought.login ? (
            <>
              پرداخت انجام شد و حساب فاز ۱ شما آماده است: شماره حساب <span className="ltr font-mono font-semibold">{bought.login}</span>. رمز و سرور را در کارت
              همان چالش ببینید و وارد {PLATFORM.name} شوید.
            </>
          ) : (
            <>پرداخت انجام شد و چالش شما ثبت شد. اطلاعات ورود حساب فاز ۱ پس از تخصیص توسط پشتیبانی در کارت همان چالش نمایش داده می‌شود.</>
          )}
        </Notice>
      ) : null}

      <section aria-label="خلاصه" className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="حساب‌های در حال ارزیابی" value={faNum(inEvaluation)} icon={<Layers className="size-4" aria-hidden />} note="فاز ۱ و فاز ۲ فعال" />
        <StatTile
          label="سرمایه حساب‌های واقعی"
          value={fundedCapital ? usd(fundedCapital) : "—"}
          icon={<Wallet className="size-4" aria-hidden />}
          tone={fundedCapital ? "gold" : "default"}
          note={fundedCapital ? "حساب‌های واقعی فعال" : "هنوز حساب واقعی ندارید"}
        />
        <StatTile label="سود برداشت‌شده" value={money(overview.payoutsCents)} icon={<CircleCheck className="size-4" aria-hidden />} note="مجموع برداشت‌های تأییدشده" />
        <StatTile
          label="تیکت‌های باز"
          value={faNum(overview.openTickets)}
          icon={<LifeBuoy className="size-4" aria-hidden />}
          tone={overview.openTickets ? "attention" : "default"}
          note={overview.openTickets ? "در انتظار پاسخ پشتیبانی" : "درخواست بازی ندارید"}
        />
      </section>

      <section aria-labelledby="challenges-title" className="grid gap-4">
        <div className="flex items-baseline justify-between">
          <h2 id="challenges-title" className="inline-flex items-center gap-2 font-display text-xl">
            <span aria-hidden className="gem size-2.5 rounded-full" />
            چالش‌های من
          </h2>
          <span className="text-sm text-muted">{faNum(challenges.length)} چالش</span>
        </div>
        {sorted.length === 0 ? (
          <EmptyState
            art={<ThemeArt light={trophyLight} dark={trophyDark} sizes="112px" />}
            title="هنوز چالشی نخریده‌اید"
            body="سایز حساب را انتخاب کنید، قوانین را بخوانید و بپذیرید و پرداخت کنید. حساب فاز ۱ پس از تخصیص اینجا نمایش داده می‌شود."
            action={
              <Link href="/dashboard/new-challenge" className={buttonClass("primary", "md")}>
                <LinkPending><Plus className="size-4" aria-hidden /></LinkPending>
                خرید اولین چالش
              </Link>
            }
          />
        ) : (
          sorted.map((c) => (
            <ChallengeCard
              key={c.orderId}
              challenge={c}
              kyc={user.kycStatus}
              openTickets={openTickets}
              orderDate={orderDates.get(c.orderId)}
              requestBlocks={requestBlocks}
            />
          ))
        )}
      </section>

      <section aria-labelledby="demo-title" className="mt-10">
        <div className="card flex flex-wrap items-center gap-5 p-5 sm:p-6">
          <span className="gem flex size-12 shrink-0 items-center justify-center rounded-2xl">
            <FlaskConical className="size-5" aria-hidden />
          </span>
          <div className="min-w-60 flex-1">
            <h2 id="demo-title" className="flex flex-wrap items-baseline gap-x-2 font-display text-lg">
              حساب دمو
              {demo?.login ? <span className="ltr font-mono text-sm text-muted">#{demo.login}</span> : null}
            </h2>
            <p className="mt-1 text-sm leading-7 text-ink-2">
              پلتفرم {PLATFORM.name} را با {usd(DEMO_BALANCE)} موجودی آزمایشی امتحان کنید و اسپرد و کمیسیون هر نماد را ببینید. بدون قوانین چالش؛ وقتی موجودی به صفر برسد، دوباره شارژ می‌شود.
            </p>
          </div>
          <div className="grid gap-1 max-sm:w-full sm:justify-items-end">
            {demo ? (
              <span className="text-sm text-muted">
                موجودی: <b className="text-ink">{money(demo.balanceCents ?? DEMO_BALANCE * 100)}</b>
              </span>
            ) : null}
            <DemoButton label={demo ? "ورود به حساب دمو" : "ساخت حساب دمو"} variant="primary" size="md" />
          </div>
        </div>
      </section>
    </>
  );
}
