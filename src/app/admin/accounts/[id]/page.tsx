import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { db } from "@/server/db";
import { getAccount, getChain, nextAccountLogin, revealPassword } from "@/server/services/accounts";
import { getUser } from "@/server/services/users";
import { tradingStats } from "@/server/services/trading-stats";
import { TradingSummary } from "@/components/admin/trading-summary";
import { markPassedAction } from "@/server/actions/admin";
import { PageHeader } from "@/components/dashboard/page-header";
import { ChainStepper } from "@/components/dashboard/challenge-card";
import { ActionButton } from "@/components/tickets/action-button";
import { AssignCredentialsForm, DeleteAccountForm, MarkFailedForm } from "@/components/admin/forms";
import { accountsToDelete } from "@/server/services/moderation";
import { Badge } from "@/components/ui/badge";
import { LinkPending } from "@/components/ui/link-pending";
import { Notice } from "@/components/ui/notice";
import { CopyField } from "@/components/ui/copy-field";
import { cn } from "@/lib/cn";
import { faDate, faDateTime, money, sizeLabel } from "@/lib/format";
import { ACCOUNT_STATUS_LABEL, ACCOUNT_STATUS_TONE, KYC_STATUS_LABEL, KYC_STATUS_TONE, PHASE_LABEL } from "@/lib/labels";
import { REQUIRE_KYC_FOR_FUNDED } from "@/config/business";

export const metadata: Metadata = { title: "حساب معاملاتی" };

export default async function AdminAccountPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ done?: string; assigned?: string }>;
}) {
  const { id } = await params;
  const { done, assigned } = await searchParams;
  const account = await getAccount(db, id);
  if (!account) notFound();
  const [chain, owner, stats, removes, nextLogin] = await Promise.all([
    getChain(db, account.orderId),
    getUser(db, account.userId),
    tradingStats(db, account.id),
    accountsToDelete(db, account.id),
    nextAccountLogin(db),
  ]);
  if (!owner) notFound();

  return (
    <>
      <Link href="/admin/accounts" className="mb-3 inline-flex items-center gap-1 text-sm text-ink-2 hover:text-brand">
        <LinkPending><ArrowRight className="size-4" aria-hidden /></LinkPending>
        همه حساب‌ها
      </Link>
      <PageHeader
        eyebrow={
          <>
            <Link href={`/admin/users/${owner.id}`} className="hover:text-brand">
              {owner.name}
            </Link>{" "}
            · چالش {sizeLabel(account.startingBalance)}
          </>
        }
        title={
          <>
            {PHASE_LABEL[account.phase]} <span className="ltr font-mono text-xl">{account.login ? `#${account.login}` : ""}</span>
          </>
        }
        actions={<Badge tone={ACCOUNT_STATUS_TONE[account.status]}>{ACCOUNT_STATUS_LABEL[account.status]}</Badge>}
      />

      {assigned ? <Notice>اطلاعات ورود ثبت شد و در داشبورد معامله‌گر نمایش داده می‌شود.</Notice> : null}
      {done === "failed" ? <Notice>حساب ناموفق اعلام شد. این چالش دیگر در فهرست اعلام پاس شدن معامله‌گر نمی‌آید.</Notice> : null}
      {done === "passed" ? <Notice>حساب پاس‌شده ثبت شد و حساب مرحله بعد، متصل به آن، ساخته شد.</Notice> : null}
      <section className="card mb-6 p-5" aria-labelledby="chain-title">
        <h2 id="chain-title" className="mb-4 font-semibold">
          زنجیره این چالش
        </h2>
        <ChainStepper accounts={chain} />
        <ul className="mt-5 divide-y divide-line border-t border-line">
          {chain.map((a) => (
            <li key={a.id} className={cn("flex flex-wrap items-center justify-between gap-3 py-3", a.id === account.id && "font-semibold")}>
              <Link href={`/admin/accounts/${a.id}`} className="hover:text-brand">
                {PHASE_LABEL[a.phase]} {a.login ? <span className="ltr font-mono">#{a.login}</span> : <span className="text-muted">(بدون شماره)</span>}
              </Link>
              <span className="flex items-center gap-3 text-xs text-muted">
                {a.passedAt ? `پاس: ${faDate(a.passedAt)}` : a.failedAt ? `ناموفق: ${faDate(a.failedAt)}` : `ایجاد: ${faDate(a.createdAt)}`}
                <Badge tone={ACCOUNT_STATUS_TONE[a.status]}>{ACCOUNT_STATUS_LABEL[a.status]}</Badge>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_20rem]">
        <section className="card grid gap-5 p-5">
          {account.status === "awaiting_credentials" ? (
            <>
              <h2 className="font-semibold">تخصیص اطلاعات ورود</h2>
              <AssignCredentialsForm
                accountId={account.id}
                returnTo={`/admin/accounts/${account.id}`}
                nextLogin={nextLogin}
                blockedReason={
                  account.phase === "funded" && REQUIRE_KYC_FOR_FUNDED && owner.kycStatus !== "verified"
                    ? "احراز هویت این معامله‌گر تأیید نشده است."
                    : undefined
                }
              />
            </>
          ) : (
            <>
              <h2 className="font-semibold">اطلاعات ورود</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <CopyField label="نام کاربری" value={account.login ?? "—"} />
                <CopyField label="رمز عبور" value={revealPassword(account) ?? "—"} secret />
                <CopyField label="سرور" value={account.server ?? "—"} />
                <CopyField label="پلتفرم" value={account.platform} />
              </div>
              <dl className="grid grid-cols-2 gap-3 border-t border-line pt-4 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-xs text-muted">بالانس اولیه</dt>
                  <dd className="font-semibold">{sizeLabel(account.startingBalance)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">بالانس / اکوییتی</dt>
                  <dd className="font-semibold">
                    {account.balanceCents != null ? money(account.balanceCents) : "—"}
                    {account.equityCents != null && account.equityCents !== account.balanceCents ? ` / ${money(account.equityCents)}` : ""}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">تخصیص</dt>
                  <dd>{faDateTime(account.credentialsAssignedAt)}</dd>
                </div>
              </dl>
              {account.statusNote ? <p className="rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">{account.statusNote}</p> : null}
            </>
          )}
        </section>

        <aside className="grid gap-4">
          <div className="card grid gap-2 p-5 text-sm">
            <div className="flex justify-between">
              <span className="text-ink-2">احراز هویت</span>
              <Badge tone={KYC_STATUS_TONE[owner.kycStatus]}>{KYC_STATUS_LABEL[owner.kycStatus]}</Badge>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-2">ایمیل</span>
              <span className="ltr">{owner.email}</span>
            </div>
          </div>
          {account.phase === "tournament" ? (
            <div className="card p-5 text-sm leading-7 text-ink-2">
              این حساب تورنومنت است. برای کنار گذاشتن معامله‌گر، او را در صفحه{" "}
              <Link href="/admin/tournaments" className="text-brand underline">
                همان تورنومنت
              </Link>{" "}
              رد صلاحیت کنید؛ حسابی که با حد ضرر از دست برود، اگر تورنومنت تلاش مجدد داشته باشد قابل تکرار است.
            </div>
          ) : account.status === "active" ? (
            <>
              {account.phase !== "funded" ? (
                <div className="card grid gap-2 p-5">
                  <p className="text-sm leading-7 text-ink-2">
                    {account.phase === "target1" || account.phase === "target2"
                      ? `چالش هدف با رسیدن اکوییتی به هدف خودکار پاس می‌شود. این دکمه بدون آن، این مرحله را پاس‌شده ثبت می‌کند${account.phase === "target1" ? " و حساب مرحله پرداخت را همان لحظه صادر می‌کند" : " و معامله‌گر می‌تواند جایزه را درخواست کند"}.`
                      : `پاس شدن را معمولاً از تیکت معامله‌گر تأیید کنید. این دکمه بدون تیکت، حساب را پاس‌شده ثبت می‌کند و ${PHASE_LABEL[account.phase === "phase1" ? "phase2" : "funded"]} متصل به آن را می‌سازد.`}
                  </p>
                  <ActionButton action={markPassedAction} fields={{ accountId: account.id }} variant="primary" pendingText="در حال ثبت…">
                    ثبت پاس شدن {PHASE_LABEL[account.phase]}
                  </ActionButton>
                </div>
              ) : null}
              <div className="card p-5">
                <MarkFailedForm accountId={account.id} />
              </div>
            </>
          ) : null}
          <div className="card border-bad/30 p-5">
            <DeleteAccountForm
              accountId={account.id}
              confirmText={account.login ?? "حذف"}
              removes={removes.map((a) => `${PHASE_LABEL[a.phase]}${a.login ? ` #${a.login}` : " (بدون شماره)"}`)}
            />
          </div>
        </aside>
      </div>
      {account.login ? (
        <div className="mt-6">
          <TradingSummary stats={stats} accountId={account.id} minTradingDays={chain.find((c) => c.id === account.id)?.minTradingDays} />
        </div>
      ) : null}
    </>
  );
}
