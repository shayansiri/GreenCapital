"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleX } from "lucide-react";
import { cancelPaymentAction } from "@/server/actions/payments";
import { cn } from "@/lib/cn";

export function CancelPaymentButton({ orderId, className, card = false }: { orderId: string; className?: string; card?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <span className="inline-grid gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (!window.confirm(card ? "فقط اگر پولی واریز نکرده‌اید تأیید کنید. سفارش در سایت لغو می‌شود ولی لینک واریزا ممکن است هنوز کار کند. از آن استفاده نکنید. سفارش لغو شود؟" : "پرداخت لغو شود؟ لینک پرداخت این سفارش دیگر کار نمی‌کند و برای خرید باید دوباره سفارش دهید.")) return;
          start(async () => {
            const r = await cancelPaymentAction(orderId);
            if (r.paid) router.replace(r.next);
            else if (r.state === "error") setError(r.message);
            else if (card) router.replace("/dashboard/billing");
            else router.replace(`/dashboard/payments/${orderId}`);
            router.refresh();
          });
        }}
        className={cn("inline-flex items-center gap-1 text-xs font-semibold text-bad hover:underline disabled:opacity-60", className)}
      >
        <CircleX className="size-3.5" aria-hidden />
        {pending ? "در حال لغو…" : "انصراف از پرداخت"}
      </button>
      {error ? <span className="text-xs text-bad">{error}</span> : null}
    </span>
  );
}
