import { and, count, desc, eq, gt, inArray, or } from "drizzle-orm";
import { db } from "@/server/db";
import { orders, plans, tickets, tournamentEntries, tournaments } from "@/server/db/schema";
import { requireUser } from "@/server/auth/session";
import { DashboardShell } from "@/components/dashboard/shell";
import { PendingPaymentNotice } from "@/components/payments/pending-notice";
import { TETRAMINATOR_PAY_MINUTES } from "@/server/tetraminator";
import { faNum, money } from "@/lib/format";
import { getJackpotVisibility } from "@/server/services/jackpot-visibility";

const NOWPAYMENTS_NOTICE_HOURS = 24;

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [open] = await db
    .select({ n: count() })
    .from(tickets)
    .where(and(eq(tickets.userId, user.id), inArray(tickets.status, ["open", "in_review"])));
  const [pending] = await db
    .select({ id: orders.id, rial: orders.gatewayAmountRial, cents: orders.amountCents, method: orders.paymentMethod, url: orders.gatewayUrl, planName: plans.name, tournament: tournaments.name })
    .from(orders)
    .innerJoin(plans, eq(plans.id, orders.planId))
    .leftJoin(tournamentEntries, eq(tournamentEntries.orderId, orders.id))
    .leftJoin(tournaments, eq(tournaments.id, tournamentEntries.tournamentId))
    .where(
      and(
        eq(orders.userId, user.id),
        eq(orders.status, "pending"),
        or(
          and(eq(orders.paymentMethod, "tetraminator"), gt(orders.createdAt, new Date(Date.now() - (TETRAMINATOR_PAY_MINUTES + 15) * 60_000))),
          and(eq(orders.paymentMethod, "nowpayments"), gt(orders.createdAt, new Date(Date.now() - NOWPAYMENTS_NOTICE_HOURS * 3_600_000))),
        ),
      ),
    )
    .orderBy(desc(orders.createdAt))
    .limit(1);
  const { comingSoon } = await getJackpotVisibility(db);
  return (
    <DashboardShell user={user} variant="trader" badges={{ tickets: open?.n ?? 0 }} soon={comingSoon ? ["/dashboard/tournaments"] : undefined}>
      {pending ? (
        <PendingPaymentNotice
          orderId={pending.id}
          what={pending.tournament ? `ورودی ${pending.tournament}` : pending.planName}
          amount={pending.method === "nowpayments" ? money(pending.cents) : pending.rial ? `${faNum(pending.rial / 10)} تومان` : "—"}
          payUrl={pending.url}
          crypto={pending.method === "nowpayments"}
        />
      ) : null}
      {children}
    </DashboardShell>
  );
}
