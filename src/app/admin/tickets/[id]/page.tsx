import type { Metadata } from "next";
import Link from "next/link";
import { LinkPending } from "@/components/ui/link-pending";
import { notFound } from "next/navigation";
import { ArrowRight, Gavel } from "lucide-react";
import { db } from "@/server/db";
import { requireAdmin } from "@/server/auth/session";
import { getTicketDetail, OPEN_STATUSES } from "@/server/services/tickets";
import { adminCloseTicketAction, adminReplyAction } from "@/server/actions/admin";
import { PageHeader } from "@/components/dashboard/page-header";
import { Thread } from "@/components/tickets/thread";
import { ReplyForm } from "@/components/tickets/reply-form";
import { TicketSummary } from "@/components/tickets/ticket-summary";
import { ActionButton } from "@/components/tickets/action-button";
import { ApproveTicketForm, CertificateForm, RejectTicketForm } from "@/components/admin/forms";
import { CertificateCard } from "@/components/tickets/certificate-card";
import { FRAUD_KIND_LABEL, FRAUD_SEVERITY_LABEL, listFraudAlerts, riskScores } from "@/server/services/fraud";
import { SEVERITY_TONE } from "@/components/admin/fraud-alert-card";
import { Badge } from "@/components/ui/badge";
import { amountForField, approvalDate, CERTIFICATE_FOR, CERTIFICATE_LABEL, suggestedHolderName } from "@/server/services/certificates";
import { withdrawalShare } from "@/lib/payouts";
import { Notice } from "@/components/ui/notice";
import { faId, faNum, money } from "@/lib/format";
import { tradingStats } from "@/server/services/trading-stats";
import { nextAccountLogin } from "@/server/services/accounts";
import { getSiteSettings } from "@/server/services/site-settings";
import { TradingSummary } from "@/components/admin/trading-summary";
import { PHASE_LABEL } from "@/lib/labels";
import { REQUIRE_KYC_FOR_FUNDED } from "@/config/business";

export const metadata: Metadata = { title: "بررسی تیکت" };

export default async function AdminTicketPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ done?: string }>;
}) {
  const admin = await requireAdmin();
  const { id } = await params;
  const { done } = await searchParams;
  const ticket = await getTicketDetail(db, id);
  if (!ticket) notFound();
  const isOpen = OPEN_STATUSES.includes(ticket.status);
  const account = ticket.account;
  const stats = account?.login ? await tradingStats(db, account.id) : null;
  const [fraudAlerts, risk] = await Promise.all([listFraudAlerts(db, { userId: ticket.userId, status: "open" }), riskScores(db, [ticket.userId])]);
  const riskScore = risk.get(ticket.userId)?.score ?? 0;

  const certificateKind = CERTIFICATE_FOR[ticket.type];
  const certificateDefaults = certificateKind
    ? {
        label: CERTIFICATE_LABEL[certificateKind],
        defaultName: ticket.certificate?.holderName ?? (await suggestedHolderName(db, ticket.userId, ticket.user.name)),
        defaultDate: ticket.certificate?.issuedOn ?? approvalDate(ticket),
      }
    : undefined;
  const live = ticket.type === "withdrawal" && account ? withdrawalShare(account) : null;
  const asked = ticket.requestedAmountCents ?? ticket.amountCents ?? 0;

  let decision: React.ReactNode = null;
  if (isOpen && ticket.type !== "general") {
    if (ticket.type === "phase1_passed" || ticket.type === "phase2_passed") {
      const nextPhase = ticket.type === "phase1_passed" ? "phase2" : "funded";
      const accountFailed = account?.status === "failed";
      const issueBlockedReason =
        nextPhase === "funded" && REQUIRE_KYC_FOR_FUNDED && ticket.user.kycStatus !== "verified"
          ? "احراز هویت این معامله‌گر هنوز تأیید نشده است؛ حساب واقعی بعد از تأیید احراز هویت صادر می‌شود. تأیید این تیکت فاز ۲ را پاس‌شده ثبت می‌کند."
          : ticket.nextAccount?.login
            ? `${PHASE_LABEL[nextPhase]} قبلاً با شماره ${ticket.nextAccount.login} صادر شده است.`
            : undefined;
      decision = accountFailed ? (
        <p className="text-sm leading-7 text-bad">این حساب ناموفق شده است و پاس شدن آن قابل تأیید نیست. درخواست را رد کنید.</p>
      ) : (
        <ApproveTicketForm
          ticketId={ticket.id}
          issueLabel={PHASE_LABEL[nextPhase]}
          issueBlockedReason={issueBlockedReason}
          nextLogin={await nextAccountLogin(db)}
          submitLabel={`تأیید پاس شدن ${PHASE_LABEL[account?.phase ?? "phase1"]}`}
          notePlaceholder="مثلاً: تبریک! قوانین فاز بعد مثل قبل است."
        />
      );
    } else if (ticket.type === "withdrawal") {
      decision = (
        <ApproveTicketForm
          ticketId={ticket.id}
          submitLabel="تأیید و ثبت پرداخت"
          approvedAmount={{
            defaultValue: amountForField(asked).replace(/^0$/, ""),
            hint: [
              `معامله‌گر سهم ${money(asked)} را تأیید کرده است.`,
              live ? `اکنون سود حساب ${money(live.profitCents)} و سهم معامله‌گر (${faNum(account!.profitSplit)}٪) ${money(live.shareCents)} است.` : "",
              "می‌توانید مبلغ را کم یا زیاد کنید یا همین را تأیید کنید؛ همین مبلغ پرداخت و روی گواهی برداشت سود نوشته می‌شود.",
            ]
              .filter(Boolean)
              .join(" "),
          }}
          notePlaceholder="شناسه تراکنش یا کد پیگیری واریز"
          hint={
            (await getSiteSettings(db)).delivery.afterPayout === "new_account"
              ? `بعد از تأیید، این حساب تسویه و بسته می‌شود و حساب واقعی بعدی با شماره ${await nextAccountLogin(db)} (به ترتیب) و همان سایز برای معامله‌گر صادر می‌شود.`
              : "بعد از تأیید، بالانس همین حساب به سرمایه اولیه برمی‌گردد و معامله‌گر با همان شماره ادامه می‌دهد."
          }
        />
      );
    } else if (ticket.type === "target_prize") {
      decision =
        ticket.user.kycStatus !== "verified" ? (
          <p className="text-sm leading-7 text-warn">احراز هویت این معامله‌گر هنوز تأیید نشده است؛ جایزه پس از تأیید احراز هویت پرداخت می‌شود.</p>
        ) : (
          <ApproveTicketForm
            ticketId={ticket.id}
            submitLabel={`تأیید و ثبت پرداخت جایزه ${money(ticket.amountCents ?? 0)}`}
            notePlaceholder="شناسه تراکنش یا کد پیگیری واریز"
            hint={`جایزه چالش هدف مبلغ ثابت ${money(ticket.amountCents ?? 0)} است (هدف مرحله پرداخت). معاملات هر دو مرحله را بررسی کنید؛ بعد از تأیید، حساب مرحله پرداخت بسته می‌شود.`}
          />
        );
    } else if (ticket.type === "kyc") {
      decision = <ApproveTicketForm ticketId={ticket.id} submitLabel="تأیید احراز هویت" />;
    }
  }

  return (
    <>
      <Link href="/admin/tickets" className="mb-3 inline-flex items-center gap-1 text-sm text-ink-2 hover:text-brand">
        <LinkPending><ArrowRight className="size-4" aria-hidden /></LinkPending>
        همه تیکت‌ها
      </Link>
      <PageHeader eyebrow={`تیکت ${faId(ticket.number)} · ${ticket.user.name}`} title={ticket.subject} />
      {done === "approved" ? <Notice>درخواست تأیید شد و نتیجه برای معامله‌گر ثبت شد.</Notice> : null}
      {done === "rejected" ? <Notice>درخواست رد شد و دلیل آن برای معامله‌گر ثبت شد.</Notice> : null}
      <div className="grid items-start gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="grid min-w-0 gap-5">
          {fraudAlerts.length ? (
            <section className="rounded-2xl border border-bad/30 bg-bad-soft p-4 text-sm" aria-labelledby="fraud-warning">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="fraud-warning" className="font-semibold text-bad">
                  {fraudAlerts.length.toLocaleString("fa-IR")} هشدار تقلب برای این معامله‌گر · امتیاز ریسک {riskScore.toLocaleString("fa-IR")} از ۱۰۰
                </h2>
                <Link href={`/admin/fraud?status=all&user=${ticket.userId}`} className="text-sm font-semibold text-bad underline-offset-4 hover:underline">
                  بررسی هشدارها ←
                </Link>
              </div>
              <ul className="mt-2 grid gap-1.5">
                {fraudAlerts.slice(0, 4).map((a) => (
                  <li key={a.id} className="flex flex-wrap items-start gap-2 leading-6 text-ink">
                    <Badge tone={SEVERITY_TONE[a.severity]}>{FRAUD_SEVERITY_LABEL[a.severity]}</Badge>
                    <span className="text-xs font-semibold text-muted">{FRAUD_KIND_LABEL[a.kind]}</span>
                    <span className="min-w-0 flex-1">{a.title}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {decision ? (
            <section className="card grid gap-5 border-brand/40 p-5" aria-labelledby="decision-title">
              <h2 id="decision-title" className="flex items-center gap-2 font-semibold">
                <Gavel className="size-4 text-brand" aria-hidden />
                تصمیم درباره این درخواست
              </h2>
              <div className="grid gap-6 lg:grid-cols-2">
                <div className="grid content-start gap-2">
                  <h3 className="text-sm font-semibold text-good">تأیید</h3>
                  {decision}
                </div>
                <div className="grid content-start gap-2 border-line lg:border-s lg:ps-6">
                  <h3 className="text-sm font-semibold text-bad">رد</h3>
                  <RejectTicketForm
                    ticketId={ticket.id}
                    allowFail={(ticket.type === "phase1_passed" || ticket.type === "phase2_passed") && account?.status === "active"}
                  />
                </div>
              </div>
            </section>
          ) : null}
          {ticket.status === "approved" && certificateDefaults ? (
            ticket.certificate ? (
              <CertificateCard certificate={ticket.certificate}>
                <details className="group rounded-xl border border-line p-3">
                  <summary className="cursor-pointer text-sm font-semibold text-ink-2 group-open:mb-3">ویرایش گواهی</summary>
                  <CertificateForm ticketId={ticket.id} issued {...certificateDefaults} />
                </details>
              </CertificateCard>
            ) : (
              <section className="card grid gap-3 p-5" aria-labelledby="certificate-title">
                <h2 id="certificate-title" className="font-semibold">{certificateDefaults.label}</h2>
                <p className="text-sm leading-7 text-ink-2">
                  معامله‌گر هنوز گواهی را صادر نکرده است؛ او با نوشتن نامش به انگلیسی در تیکت خودش آن را صادر می‌کند
                  {ticket.type === "withdrawal" ? ` (با سود تأییدشده ${money(ticket.amountCents ?? 0)})` : ""}.
                </p>
                <details className="group rounded-xl border border-line p-3">
                  <summary className="cursor-pointer text-sm font-semibold text-ink-2 group-open:mb-3">صدور گواهی به جای معامله‌گر</summary>
                  <CertificateForm ticketId={ticket.id} issued={false} {...certificateDefaults} />
                </details>
              </section>
            )
          ) : null}
          {stats && account ? <TradingSummary stats={stats} accountId={account.id} /> : null}
          <Thread messages={ticket.messages} files={ticket.files} viewerId={admin.id} />
          {isOpen ? <ReplyForm ticketId={ticket.id} action={adminReplyAction} placeholder="پاسخ به معامله‌گر…" /> : null}
        </div>
        <div className="grid gap-3 lg:sticky lg:top-6">
          <TicketSummary ticket={ticket} showUser />
          <Link href={`/admin/users/${ticket.userId}`} className="text-sm text-brand hover:underline">
            پرونده معامله‌گر ←
          </Link>
          {account ? (
            <Link href={`/admin/accounts/${account.id}`} className="text-sm text-brand hover:underline">
              زنجیره حساب‌های این چالش ←
            </Link>
          ) : null}
          {isOpen ? (
            <ActionButton action={adminCloseTicketAction} fields={{ ticketId: ticket.id }} variant="ghost" pendingText="در حال بستن…">
              بستن تیکت بدون تصمیم
            </ActionButton>
          ) : null}
        </div>
      </div>
    </>
  );
}
