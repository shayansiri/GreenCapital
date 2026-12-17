import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/server/db";
import { listUsers } from "@/server/services/users";
import { lastLogins } from "@/server/services/logins";
import { riskScores } from "@/server/services/fraud";
import { deviceLabel } from "@/lib/device";
import { PageHeader } from "@/components/dashboard/page-header";
import { Badge } from "@/components/ui/badge";
import { faDate, faDateTime, faNum, money } from "@/lib/format";
import { KYC_STATUS_LABEL, KYC_STATUS_TONE } from "@/lib/labels";
import { AdjustableTable } from "@/components/ui/adjustable-table";

export const metadata: Metadata = { title: "کاربران" };

export default async function AdminUsersPage() {
  const rows = await listUsers(db);
  const [last, risk] = await Promise.all([lastLogins(db, rows.map((r) => r.id)), riskScores(db, rows.map((r) => r.id))]);
  return (
    <>
      <PageHeader title="کاربران" description={`${faNum(rows.filter((r) => r.role === "user").length)} معامله‌گر ثبت‌نام کرده‌اند.`} />
      <AdjustableTable id="admin-users" className="card">
        <table className="data-table">
          <thead>
            <tr>
              <th>نام</th>
              <th>ایمیل</th>
              <th>موبایل</th>
              <th>احراز هویت</th>
              <th>حساب‌ها</th>
              <th>تیکت باز</th>
              <th>مجموع خرید</th>
              <th>عضویت</th>
              <th>آخرین ورود</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.id}>
                <td className="whitespace-nowrap">
                  <Link href={`/admin/users/${u.id}`} className="font-semibold hover:text-brand">
                    {u.name}
                  </Link>
                  {u.role === "admin" ? <span className="ms-2 text-xs text-gold">مدیر</span> : null}
                  {u.bannedAt ? <span className="ms-2 rounded-full bg-bad-soft px-2 py-0.5 text-xs text-bad">مسدود</span> : null}
                  {risk.get(u.id)?.score ? (
                    <Link
                      href={`/admin/fraud?status=all&user=${u.id}`}
                      title="امتیاز ریسک تقلب"
                      className={`ms-2 rounded-full px-2 py-0.5 text-xs ${risk.get(u.id)!.score >= 60 ? "bg-bad-soft text-bad" : risk.get(u.id)!.score >= 20 ? "bg-warn-soft text-warn" : "bg-surface-2 text-muted"}`}
                    >
                      ریسک {faNum(risk.get(u.id)!.score)}
                    </Link>
                  ) : null}
                </td>
                <td className="ltr text-end text-xs">{u.email}</td>
                <td className="ltr text-end font-mono text-xs">{u.phone ?? "—"}</td>
                <td>
                  <Badge tone={KYC_STATUS_TONE[u.kycStatus]}>{KYC_STATUS_LABEL[u.kycStatus]}</Badge>
                </td>
                <td className="num">{faNum(Number(u.accounts))}</td>
                <td className="num">{Number(u.openTickets) ? <span className="font-semibold text-warn">{faNum(Number(u.openTickets))}</span> : "—"}</td>
                <td className="num whitespace-nowrap">{money(Number(u.spentCents))}</td>
                <td className="whitespace-nowrap text-xs text-muted">{faDate(u.createdAt)}</td>
                <td className="whitespace-nowrap text-xs">
                  {last.get(u.id) ? (
                    <span className="grid gap-0.5" title={deviceLabel(last.get(u.id)!.userAgent)}>
                      <span className="text-muted">{faDateTime(last.get(u.id)!.createdAt)}</span>
                      <span className="text-end font-mono" dir="ltr">
                        {last.get(u.id)!.ip ?? "—"}
                      </span>
                    </span>
                  ) : (
                    <span className="text-muted">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </AdjustableTable>
    </>
  );
}
