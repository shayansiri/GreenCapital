import type { getTicketDetail } from "@/server/services/tickets";
import { describeWithdrawal } from "@/server/services/tickets";
import { faDateTime, sizeLabel, faId } from "@/lib/format";
import {
  ACCOUNT_STATUS_LABEL,
  ACCOUNT_STATUS_TONE,
  KYC_STATUS_LABEL,
  KYC_STATUS_TONE,
  PHASE_LABEL,
  TICKET_STATUS_LABEL,
  TICKET_STATUS_TONE,
  TICKET_TYPE_LABEL,
} from "@/lib/labels";
import { Badge } from "@/components/ui/badge";

type Detail = NonNullable<Awaited<ReturnType<typeof getTicketDetail>>>;

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="text-sm text-ink-2">{label}</dt>
      <dd className="text-end text-sm font-semibold">{children}</dd>
    </div>
  );
}

export function TicketSummary({ ticket, showUser = false }: { ticket: Detail; showUser?: boolean }) {
  const w = ticket.type === "withdrawal" || ticket.type === "target_prize" ? describeWithdrawal(ticket) : null;
  const prize = ticket.type === "target_prize";
  return (
    <aside className="card divide-y divide-line px-5 py-2">
      <dl className="py-2">
        <Row label="شماره تیکت">{faId(ticket.number)}</Row>
        <Row label="نوع">{TICKET_TYPE_LABEL[ticket.type]}</Row>
        <Row label="وضعیت">
          <Badge tone={TICKET_STATUS_TONE[ticket.status]}>{TICKET_STATUS_LABEL[ticket.status]}</Badge>
        </Row>
        <Row label="ثبت">{faDateTime(ticket.createdAt)}</Row>
        {showUser ? (
          <>
            <Row label="معامله‌گر">{ticket.user.name}</Row>
            <Row label="احراز هویت">
              <Badge tone={KYC_STATUS_TONE[ticket.user.kycStatus]}>{KYC_STATUS_LABEL[ticket.user.kycStatus]}</Badge>
            </Row>
          </>
        ) : null}
      </dl>
      {ticket.account ? (
        <dl className="py-2">
          <div className="eyebrow pt-2">حساب انتخاب‌شده</div>
          <Row label="شماره حساب">
            <span className="ltr font-mono">#{ticket.account.login ?? "—"}</span>
          </Row>
          <Row label="مرحله">{PHASE_LABEL[ticket.account.phase]}</Row>
          <Row label="سایز">{sizeLabel(ticket.account.startingBalance)}</Row>
          <Row label="وضعیت حساب">
            <Badge tone={ACCOUNT_STATUS_TONE[ticket.account.status]}>{ACCOUNT_STATUS_LABEL[ticket.account.status]}</Badge>
          </Row>
          {ticket.nextAccount ? (
            <Row label={`${PHASE_LABEL[ticket.nextAccount.phase]} متصل`}>
              {ticket.nextAccount.login ? (
                <span className="ltr font-mono">#{ticket.nextAccount.login}</span>
              ) : (
                <span className="text-warn">در انتظار تخصیص</span>
              )}
            </Row>
          ) : null}
        </dl>
      ) : null}
      {w ? (
        <dl className="py-2">
          <div className="eyebrow pt-2">{prize ? "جزئیات پرداخت جایزه" : "جزئیات برداشت"}</div>
          {prize ? (
            <Row label={ticket.status === "approved" ? "جایزه پرداخت‌شده" : "جایزه"}>{w.amount}</Row>
          ) : ticket.status === "approved" ? (
            <>
              <Row label="سود تأییدشده و پرداخت‌شده">{w.amount}</Row>
              {w.requested ? <Row label="سهمی که معامله‌گر تأیید کرد">{w.requested}</Row> : null}
            </>
          ) : (
            <Row label="سود تأییدشده توسط معامله‌گر">{w.amount}</Row>
          )}
          <Row label="روش دریافت">{w.method}</Row>
          <div className="py-2">
            <dt className="text-sm text-ink-2">{w.addressLabel}</dt>
            <dd className="ltr mt-1 break-all rounded-lg bg-surface-2 px-2 py-1.5 text-start font-mono text-xs select-all">{w.address}</dd>
          </div>
        </dl>
      ) : null}
    </aside>
  );
}
