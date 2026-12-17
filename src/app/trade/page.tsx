import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { and, eq, isNotNull, or } from "drizzle-orm";
import { ArrowLeft, CandlestickChart, Plus } from "lucide-react";
import { db } from "@/server/db";
import { plans, tradingAccounts } from "@/server/db/schema";
import { getCurrentUser } from "@/server/auth/session";
import { terminalSessionAccount } from "@/server/trading/access";
import { Badge } from "@/components/ui/badge";
import { Logo } from "@/components/ui/logo";
import { buttonClass } from "@/components/ui/button";
import { LinkPending } from "@/components/ui/link-pending";
import { money, sizeLabel } from "@/lib/format";
import { ACCOUNT_STATUS_LABEL, ACCOUNT_STATUS_TONE, PHASE_LABEL } from "@/lib/labels";

export const metadata: Metadata = { title: "پلتفرم معاملاتی" };

export default async function TradeIndex() {
  const [user, sessionAccount] = await Promise.all([getCurrentUser(), terminalSessionAccount()]);
  if (!user && !sessionAccount) redirect("/trade/login");
  const conditions = [];
  if (user) conditions.push(eq(tradingAccounts.userId, user.id));
  if (sessionAccount) conditions.push(eq(tradingAccounts.id, sessionAccount));
  const accounts = await db
    .select({ a: tradingAccounts, planName: plans.name })
    .from(tradingAccounts)
    .innerJoin(plans, eq(plans.id, tradingAccounts.planId))
    .where(and(isNotNull(tradingAccounts.login), or(...conditions)));
  const active = accounts.filter((r) => r.a.status === "active");
  if (active.length === 1 && accounts.length === 1) redirect(`/trade/${active[0].a.id}`);

  return (
    <div className="min-h-dvh bg-paper">
      <header className="bg-evergreen px-4 py-3 text-on-evergreen sm:px-6">
        <div className="mx-auto flex max-w-4xl items-center justify-between">
          <Link href={user ? "/dashboard" : "/"}>
            <Logo tone="light" />
          </Link>
          {user ? (
            <Link href="/dashboard" className="text-sm text-on-evergreen-muted hover:text-on-evergreen">
              داشبورد ←
            </Link>
          ) : null}
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <h1 className="font-display text-3xl">پلتفرم معاملاتی</h1>
        <p className="mt-2 text-ink-2">حسابی را که می‌خواهید با آن معامله کنید انتخاب کنید.</p>
        {accounts.length === 0 ? (
          <div className="mt-8 rounded-2xl border border-dashed border-line-strong p-8 text-center text-ink-2">
            هنوز حسابی با اطلاعات ورود ندارید. پس از خرید چالش و تخصیص حساب، از اینجا وارد پلتفرم می‌شوید.
            <div className="mt-4">
              <Link href="/dashboard/new-challenge" className={buttonClass("primary", "md")}>
                <LinkPending><Plus className="size-4" aria-hidden /></LinkPending>
                خرید چالش
              </Link>
            </div>
          </div>
        ) : (
          <ul className="mt-8 grid gap-3">
            {accounts.map(({ a, planName }) => (
              <li key={a.id}>
                <Link href={`/trade/${a.id}`} className="card flex flex-wrap items-center gap-4 p-4 transition hover:border-brand">
                  <span className="flex size-11 items-center justify-center rounded-xl bg-brand-soft text-brand">
                    <LinkPending className="size-5">
                      <CandlestickChart className="size-5" aria-hidden />
                    </LinkPending>
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">
                      <span className="ltr font-mono">#{a.login}</span> · {PHASE_LABEL[a.phase]}
                    </div>
                    <div className="text-sm text-muted">
                      {planName} · بالانس {money(a.balanceCents ?? a.startingBalance * 100)} · {sizeLabel(a.startingBalance)}
                    </div>
                  </div>
                  <Badge tone={ACCOUNT_STATUS_TONE[a.status]}>{ACCOUNT_STATUS_LABEL[a.status]}</Badge>
                  <ArrowLeft className="size-4 text-muted" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
