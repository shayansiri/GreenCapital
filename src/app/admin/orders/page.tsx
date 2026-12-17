import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/server/db";
import { listOrders } from "@/server/services/orders";
import { PageHeader } from "@/components/dashboard/page-header";
import { Badge } from "@/components/ui/badge";
import { faDateTime, money } from "@/lib/format";
import { ORDER_STATUS_LABEL, ORDER_STATUS_TONE } from "@/lib/labels";
import { paymentMethodLabel } from "@/config/business";
import { AdjustableTable } from "@/components/ui/adjustable-table";

export const metadata: Metadata = { title: "سفارش‌ها" };

export default async function AdminOrdersPage() {
  const rows = await listOrders(db);
  return (
    <>
      <PageHeader title="سفارش‌ها" description="هر سفارش با نسخه قوانین پذیرفته‌شده و نشانی IP ثبت شده است." />
      <AdjustableTable id="admin-orders" className="card">
        <table className="data-table">
          <thead>
            <tr>
              <th>تاریخ</th>
              <th>معامله‌گر</th>
              <th>چالش</th>
              <th>مبلغ</th>
              <th>روش</th>
              <th>کد پیگیری</th>
              <th>قوانین</th>
              <th>وضعیت</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((o) => (
              <tr key={o.id}>
                <td className="whitespace-nowrap text-xs text-muted">{faDateTime(o.paidAt ?? o.createdAt)}</td>
                <td className="whitespace-nowrap">
                  <Link href={`/admin/users/${o.userId}`} className="hover:text-brand">
                    {o.userName}
                  </Link>
                </td>
                <td className="whitespace-nowrap">{o.planName}</td>
                <td className="num whitespace-nowrap">
                  {money(o.amountCents)}
                  {o.discountCents ? (
                    <span className="block text-xs text-good">
                      کد <span className="ltr font-mono">{o.discountCode}</span> · −{money(o.discountCents)}
                    </span>
                  ) : null}
                </td>
                <td className="whitespace-nowrap text-xs">{paymentMethodLabel(o.paymentMethod)}</td>
                <td className="ltr text-end font-mono text-xs">
                  {o.paymentRef ?? (o.gatewayRef ? null : "—")}
                  {o.gatewayRef && o.gatewayRef !== o.paymentRef ? <span className="block text-muted">ref {o.gatewayRef}</span> : null}
                  {o.gatewayCard ? <span className="block text-muted">{o.gatewayCard}</span> : null}
                </td>
                <td className="whitespace-nowrap text-xs text-muted">
                  نسخه {o.termsVersion}
                  {o.termsIp ? <span className="ltr ms-1 font-mono">({o.termsIp})</span> : null}
                </td>
                <td>
                  <Badge tone={ORDER_STATUS_TONE[o.status]}>{ORDER_STATUS_LABEL[o.status]}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </AdjustableTable>
    </>
  );
}
