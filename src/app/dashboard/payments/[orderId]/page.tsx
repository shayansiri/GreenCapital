import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { CreditCard, ExternalLink } from "lucide-react";
import { db } from "@/server/db";
import { orders, plans, tournamentEntries, tournaments } from "@/server/db/schema";
import { requireUser } from "@/server/auth/session";
import { finishPayment, paidOrderPath } from "@/server/services/orders";
import { TETRAMINATOR_PAY_MINUTES } from "@/server/tetraminator";
import { VarizaPayment } from "@/components/payments/variza-payment";
import { PageHeader } from "@/components/dashboard/page-header";
import { FormAlert } from "@/components/ui/form-alert";
import { buttonClass } from "@/components/ui/button";
import { faDateTime, faNum, money } from "@/lib/format";
import { isDomainError } from "@/lib/errors";
import { PaymentWatcher } from "@/components/payments/watcher";
import { CancelPaymentButton } from "@/components/payments/cancel-button";

export const metadata: Metadata = { title: "پرداخت سفارش" };

export default async function PaymentPage({ params }: { params: Promise<{ orderId: string }> }) {
  const user = await requireUser();
  const { orderId } = await params;
  const [row] = await db
    .select({ order: orders, planName: plans.name, tournamentId: tournaments.id, tournamentName: tournaments.name })
    .from(orders)
    .innerJoin(plans, eq(plans.id, orders.planId))
    .leftJoin(tournamentEntries, eq(tournamentEntries.orderId, orders.id))
    .leftJoin(tournaments, eq(tournaments.id, tournamentEntries.tournamentId))
    .where(and(eq(orders.id, orderId), eq(orders.userId, user.id)))
    .limit(1);
  if (row?.order.paymentMethod === "variza") return <VarizaPayment order={row.order} />;
  if (!row || (row.order.paymentMethod !== "tetraminator" && row.order.paymentMethod !== "nowpayments")) notFound();
  const { order } = row;
  const crypto = order.paymentMethod === "nowpayments";
  if (order.status === "paid") redirect(await paidOrderPath(db, order.id));

  let state: "pending" | "expired" | "failed" | "error" = order.status === "pending" ? "pending" : "failed";
  let message = order.status === "pending" ? "" : "این پرداخت لغو شده است و لینک آن دیگر پرداخت نمی‌شود.";
  if (order.status === "pending") {
    try {
      const result = await finishPayment(db, order.id);
      if (result.paid) redirect(await paidOrderPath(db, order.id));
      else {
        state = result.state;
        message = result.state === "pending" && !crypto ? "" : result.message;
      }
    } catch (e) {
      if (!isDomainError(e)) throw e;
      message = e.message;
    }
  }

  const what = row.tournamentName ? `ورودی ${row.tournamentName}` : row.planName;
  const again = row.tournamentId ? `/dashboard/tournaments/${row.tournamentId}` : "/dashboard/new-challenge";
  const toman = order.gatewayAmountRial ? order.gatewayAmountRial / 10 : null;
  const deadline = new Date(+order.createdAt + TETRAMINATOR_PAY_MINUTES * 60_000);
  const open = state === "pending" || state === "error";

  return (
    <>
      <PageHeader title={crypto ? "پرداخت با ارز دیجیتال" : "پرداخت با درگاه ریالی"} description={`${what} · سفارش ${order.id.slice(0, 8).toUpperCase()}`} />
      <div className="mx-auto grid max-w-xl gap-5">
        <section className="card grid justify-items-center gap-5 p-6 text-center sm:p-8">
          <div>
            <div className="text-xs text-muted">مبلغ قابل پرداخت</div>
            {crypto ? (
              <div className="num mt-1 font-display text-4xl">{money(order.amountCents)}</div>
            ) : (
              <>
                <div className="num mt-1 font-display text-4xl">{toman ? `${faNum(toman)} تومان` : "—"}</div>
                <div className="mt-1 text-sm text-muted">{money(order.amountCents)}</div>
              </>
            )}
          </div>

          {open && order.gatewayUrl ? (
            <>
              <a href={order.gatewayUrl} className={buttonClass("primary", "lg", "w-full max-w-sm")}>
                <CreditCard className="size-5" aria-hidden />
                {crypto ? "رفتن به صفحه پرداخت" : "رفتن به درگاه پرداخت"}
                <ExternalLink className="size-4 opacity-70" aria-hidden />
              </a>
              {crypto ? (
                <>
                  <p className="max-w-sm text-sm leading-7 text-ink-2">
                    در صفحه پرداخت ارز دلخواه را انتخاب کنید و <strong>دقیقاً مبلغ نمایش‌داده‌شده در آن صفحه</strong> را به آدرس واریز بفرستید. کارمزد برداشت صرافی یا کیف پول خودتان را جدا حساب کنید؛ اگر مبلغ کمتر برسد، پرداخت ناقص می‌ماند و حساب خودکار صادر نمی‌شود.
                  </p>
                  {message && state === "pending" ? <p className="text-sm font-medium text-ink">{message}</p> : null}
                  <p className="text-xs text-muted">بعد از واریز، تأیید شبکه ممکن است چند دقیقه طول بکشد. به محض تأیید، حساب شما در داشبورد ساخته می‌شود.</p>
                </>
              ) : (
                <>
                  <p className="max-w-sm text-sm leading-7 text-ink-2">
                    پرداخت در درگاه پرداخت ریالی انجام می‌شود. بعد از پرداخت، تأیید خودکار انجام می‌شود و این صفحه به محض تأیید شما را به سفارش‌تان می‌برد.
                  </p>
                  <p className="text-xs text-muted">مهلت پرداخت: تا {faDateTime(deadline)} (۶۰ دقیقه)</p>
                </>
              )}
              <PaymentWatcher orderId={order.id} />
              <CancelPaymentButton orderId={order.id} />
            </>
          ) : null}

          {!open ? (
            <div className="grid w-full justify-items-center gap-4">
              <FormAlert error={message || "این پرداخت انجام نشد."} />
              <Link href={again} className={buttonClass("primary", "md")}>
                {row.tournamentId ? "بازگشت به تورنومنت" : "خرید دوباره"}
              </Link>
            </div>
          ) : state === "error" && message ? (
            <FormAlert error={message} />
          ) : null}
        </section>
        <p className="text-center text-xs leading-6 text-muted">
          اگر پرداخت کرده‌اید و سفارش فعال نشده، این صفحه را باز نگه دارید یا بعداً از «سفارش‌ها و پرداخت» به آن برگردید. اگر مشکل ماند، شماره سفارش را برای پشتیبانی بفرستید.
        </p>
      </div>
    </>
  );
}
