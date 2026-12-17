import Link from "next/link";
import type { Phase, TicketStatus, TicketType } from "@/server/db/schema";
import { faDateTime, money, faId } from "@/lib/format";
import { PHASE_LABEL, TICKET_STATUS_LABEL, TICKET_STATUS_TONE, TICKET_TYPE_SHORT } from "@/lib/labels";
import { Badge } from "@/components/ui/badge";
import { AdjustableTable } from "@/components/ui/adjustable-table";

type Row = {
  id: string;
  number: number;
  subject: string;
  type: TicketType;
  status: TicketStatus;
  updatedAt: Date;
  amountCents: number | null;
  accountLogin: string | null;
  accountPhase: Phase | null;
  userName?: string;
};

export function TicketTable({ rows, hrefBase, showUser = false }: { rows: Row[]; hrefBase: string; showUser?: boolean }) {
  return (
    <AdjustableTable id={showUser ? "admin-tickets" : "tickets"} className="card">
      <table className="data-table">
        <thead>
          <tr>
            <th>شماره</th>
            <th>موضوع</th>
            {showUser ? <th>معامله‌گر</th> : null}
            <th>نوع</th>
            <th>حساب</th>
            <th>وضعیت</th>
            <th>آخرین تغییر</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id}>
              <td className="num text-muted">{faId(t.number)}</td>
              <td className="max-w-[22rem]">
                <Link href={`${hrefBase}/${t.id}`} className="font-semibold hover:text-brand">
                  {t.subject}
                </Link>
                {(t.type === "withdrawal" || t.type === "target_prize") && t.amountCents != null ? (
                  <div className="text-xs text-muted">
                    {t.type === "withdrawal" ? "سود" : "جایزه"}: {money(t.amountCents)}
                  </div>
                ) : null}
              </td>
              {showUser ? <td className="whitespace-nowrap">{t.userName}</td> : null}
              <td className="whitespace-nowrap text-ink-2">{TICKET_TYPE_SHORT[t.type]}</td>
              <td className="whitespace-nowrap">
                {t.accountLogin ? (
                  <span>
                    <span className="ltr font-mono text-[0.8rem]">#{t.accountLogin}</span>
                    <span className="ms-1 text-xs text-muted">{t.accountPhase ? PHASE_LABEL[t.accountPhase] : ""}</span>
                  </span>
                ) : (
                  <span className="text-muted">—</span>
                )}
              </td>
              <td>
                <Badge tone={TICKET_STATUS_TONE[t.status]}>{TICKET_STATUS_LABEL[t.status]}</Badge>
              </td>
              <td className="whitespace-nowrap text-xs text-muted">{faDateTime(t.updatedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </AdjustableTable>
  );
}
