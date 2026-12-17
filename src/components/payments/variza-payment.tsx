import Link from "next/link";
import { CancelPaymentButton } from "./cancel-button";
import { redirect } from "next/navigation";
import { db } from "@/server/db";
import { paidOrderPath } from "@/server/services/orders";
import { buttonClass } from "@/components/ui/button";
import { faNum } from "@/lib/format";

export async function VarizaPayment({ order }: { order: { id: string; status: string; gatewayUrl: string | null; gatewayAmountRial: number | null } }) {
  if (order.status === "paid") redirect(await paidOrderPath(db, order.id));
  const open = order.status === "pending";
  return (
    <section className="card mx-auto grid max-w-xl justify-items-center gap-5 p-6 text-center">
      {open ? <meta httpEquiv="refresh" content="10" /> : null}
      <h1 className="font-display text-2xl">پرداخت کارت به کارت</h1>
      {order.gatewayAmountRial ? <div className="num text-3xl">{faNum(order.gatewayAmountRial / 10)} تومان</div> : null}
      {!open ? (
        <p>این سفارش بسته شده است. اگر واریز کرده‌اید با پشتیبانی تماس بگیرید.</p>
      ) : order.gatewayUrl ? (
        <>
          <a href={order.gatewayUrl} className={buttonClass()}>رفتن به صفحه پرداخت</a>
          <CancelPaymentButton card orderId={order.id} />
          <p className="text-sm leading-7 text-muted">مبلغ را دقیقاً همان‌طور که در صفحه پرداخت می‌بینید واریز کنید. برگشتن به سایت به‌تنهایی پرداخت را تأیید نمی‌کند؛ این صفحه خودکار به‌روز می‌شود.</p>
        </>
      ) : (
        <p>ساخت لینک پرداخت این سفارش به نتیجه روشنی نرسید. لطفاً برای این سفارش پرداختی انجام ندهید و به پشتیبانی پیام بدهید.</p>
      )}
      <Link href="/dashboard/billing" className="text-sm underline">سفارش‌ها و پرداخت</Link>
    </section>
  );
}
