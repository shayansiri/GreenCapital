"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, LoaderCircle, RefreshCw, TriangleAlert } from "lucide-react";
import { checkPaymentAction, type PaymentStatus } from "@/server/actions/payments";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";

export function PaymentWatcher({ orderId, compact }: { orderId: string; compact?: boolean }) {
  const router = useRouter();
  const [status, setStatus] = useState<PaymentStatus | null>(null);
  const [checking, startCheck] = useTransition();
  const done = useRef(false);

  const check = useCallback(() => {
    if (done.current) return;
    startCheck(async () => {
      const s = await checkPaymentAction(orderId);
      setStatus(s);
      if (s.paid) {
        done.current = true;
        router.replace(s.next);
      } else if (s.state === "expired" || s.state === "failed") {
        done.current = true;
        if (s.state === "failed") router.refresh();
      }
    });
  }, [orderId, router]);

  useEffect(() => {
    const tick = setInterval(() => {
      if (document.visibilityState === "visible") check();
    }, 6000);
    const back = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => {
      clearInterval(tick);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("focus", back);
    };
  }, [check]);

  const paid = status?.paid === true;
  const over = status && !status.paid && (status.state === "expired" || status.state === "failed");
  const problem = status && !status.paid && status.state === "error";
  return (
    <div className={cn(compact ? "flex flex-wrap items-center gap-2" : "grid justify-items-center gap-3 text-center")}>
      <div
        role="status"
        aria-live="polite"
        className={cn(
          "flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium",
          paid ? "bg-good-soft text-good" : over || problem ? "bg-bad-soft text-bad" : "bg-surface-2 text-ink-2",
        )}
      >
        {paid ? (
          <CircleCheck className="size-4" aria-hidden />
        ) : over || problem ? (
          <TriangleAlert className="size-4" aria-hidden />
        ) : (
          <LoaderCircle className="size-4 animate-spin" aria-hidden />
        )}
        {paid ? "پرداخت تأیید شد؛ در حال انتقال…" : status && !status.paid ? status.message : "در انتظار پرداخت…"}
      </div>
      {!paid && !over ? (
        <Button type="button" variant="secondary" size="sm" onClick={check} disabled={checking}>
          <RefreshCw className={cn("size-4", checking && "animate-spin")} aria-hidden />
          پرداخت کردم، بررسی کن
        </Button>
      ) : null}
    </div>
  );
}
