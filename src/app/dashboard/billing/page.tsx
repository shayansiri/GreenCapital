import type { Metadata } from "next";
import Link from "next/link";
import { CancelPaymentButton } from "@/components/payments/cancel-button";
import { Plus, ReceiptText } from "lucide-react";
import { db } from "@/server/db";
import { requireUser } from "@/server/auth/session";
import { listOrders } from "@/server/services/orders";
import { PageHeader } from "@/components/dashboard/page-header";
import { EmptyState } from "@/components/dashboard/empty-state";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { LinkPending } from "@/components/ui/link-pending";
import { faDateTime, money } from "@/lib/format";
import { ORDER_STATUS_LABEL, ORDER_STATUS_TONE } from "@/lib/labels";
import { traderPaymentMethodLabel } from "@/config/business";
import { AdjustableTable } from "@/components/ui/adjustable-table";

export const metadata: Metadata = { title: "سفارش‌ها و پرداخت" };

export default async function BillingPage() {
  const user = await requireUser();
  const rows = await listOrders(db, { userId: user.id });
  return (
    <>
      <PageHeader title="سفارش‌ها و پرداخت" description="هر خرید همراه با نسخه قوانینی که پذیرفته‌اید ثبت شده است." />
      {rows.length === 0 ? (
        <EmptyState
          icon={<ReceiptText className="size-5" aria-hidden />}
          title="هنوز سفارشی ندارید"
          action={
            <Link href="/dashboard/new-challenge" className={buttonClass("primary", "md")}>
              <LinkPending><Plus className="size-4" aria-hidden /></LinkPending>
              خرید چالش
            </Link>
          }
        />
      ) : (
        <AdjustableTable id="billing" className="card">
          <table className="data-table">
            <thead>
              <tr>
                <th>تاریخ</th>
                <th>چالش</th>
                <th>مبلغ</th>
                <th>روش پرداخت</th>
                <th>کد پیگیری</th>
                <th>قوانین پذیرفته‌شده</th>
                <th>وضعیت</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => (
                <tr key={o.id}>
                  <td className="whitespace-nowrap text-xs text-muted">{faDateTime(o.paidAt ?? o.createdAt)}</td>
                  <td className="whitespace-nowrap font-semibold">{o.planName}</td>
                  <td className="num whitespace-nowrap">
                    {money(o.amountCents)}
                    {o.discountCents ? (
                    <span className="block text-xs text-good">
                      کد <span className="ltr font-mono">{o.discountCode}</span> · −{money(o.discountCents)}
                    </span>
                  ) : null}
                  </td>
                  <td className="whitespace-nowrap text-ink-2">{traderPaymentMethodLabel(o.paymentMethod)}</td>
                  <td className="ltr whitespace-nowrap text-end font-mono text-xs">{o.paymentRef ?? "—"}</td>
                  <td className="whitespace-nowrap text-xs text-ink-2">نسخه {o.termsVersion} · {faDateTime(o.termsAcceptedAt)}</td>
                  <td>
                    <Badge tone={ORDER_STATUS_TONE[o.status]}>{o.status === "failed" && o.cardReason === "user_cancelled" ? "لغوشده" : ORDER_STATUS_LABEL[o.status]}</Badge>
                    {o.paymentMethod === "variza" && o.status === "pending" && o.gatewayUrl ? (
                      <div className="mt-2 grid justify-items-start gap-2">
                        <Link href={`/dashboard/payments/${o.id}`} className="text-xs font-semibold text-brand hover:underline">ادامه پرداخت</Link>
                        <CancelPaymentButton card orderId={o.id} />
                      </div>
                    ) : null}
                    {o.status === "pending" && (o.paymentMethod === "tetraminator" || o.paymentMethod === "nowpayments") ? (
                      <Link href={`/dashboard/payments/${o.id}`} className="mt-1 block text-xs font-semibold text-brand hover:underline">
                        ادامه پرداخت
                      </Link>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </AdjustableTable>
      )}
    </>
  );
}
