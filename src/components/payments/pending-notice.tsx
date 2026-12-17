"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CreditCard } from "lucide-react";
import { PaymentWatcher } from "./watcher";
import { CancelPaymentButton } from "./cancel-button";

export function PendingPaymentNotice({ orderId, what, amount, payUrl, crypto }: { orderId: string; what: string; amount: string; payUrl: string | null; crypto?: boolean }) {
  if (usePathname().startsWith("/dashboard/payments/")) return null;
  return (
    <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border border-warn/30 bg-warn-soft/60 px-4 py-3 text-sm">
      <CreditCard className="size-5 shrink-0 text-warn" aria-hidden />
      <div className="min-w-0 flex-1 leading-7">
        {crypto ? (
          <>
            پرداخت <strong>{what}</strong> ({amount}) با ارز دیجیتال هنوز تأیید نشده است. اگر واریز کرده‌اید، تأیید شبکه ممکن است چند دقیقه طول بکشد؛ خودکار بررسی می‌شود.
          </>
        ) : (
          <>
            پرداخت <strong>{what}</strong> ({amount}) در درگاه پرداخت ریالی هنوز تأیید نشده است. اگر پرداخت کرده‌اید چند لحظه صبر کنید؛ خودکار بررسی می‌شود.
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <PaymentWatcher orderId={orderId} compact />
        {payUrl ? (
          <a href={payUrl} className="text-xs font-semibold text-brand hover:underline">
            ادامه پرداخت
          </a>
        ) : null}
        <Link href={`/dashboard/payments/${orderId}`} className="text-xs text-muted hover:underline">
          جزئیات
        </Link>
        <CancelPaymentButton orderId={orderId} />
      </div>
    </div>
  );
}
