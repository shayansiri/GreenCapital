import { and, count, eq, gte, inArray, lt } from "drizzle-orm";
import { db } from "@/server/db";
import { newsEvents, tickets, tradingAccounts } from "@/server/db/schema";
import { requireAdmin } from "@/server/auth/session";
import { DashboardShell } from "@/components/dashboard/shell";
import { countNewAlerts } from "@/server/services/fraud";
import { getJackpotVisibility } from "@/server/services/jackpot-visibility";
import { addDays } from "@/lib/jalali";
import { isNewsEntryDay, tehranDay, tehranMoment, weekStartOf } from "@/lib/news";

async function newsMissing(now: number): Promise<boolean> {
  if (!isNewsEntryDay(now)) return false;
  const start = weekStartOf(tehranDay(now));
  const [row] = await db
    .select({ n: count() })
    .from(newsEvents)
    .where(and(gte(newsEvents.at, new Date(tehranMoment(start, "00:00"))), lt(newsEvents.at, new Date(tehranMoment(addDays(start, 7), "00:00")))));
  return (row?.n ?? 0) === 0;
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  const [[open], [awaiting], fraud, jackpot, noNews] = await Promise.all([
    db.select({ n: count() }).from(tickets).where(inArray(tickets.status, ["open", "in_review"])),
    db.select({ n: count() }).from(tradingAccounts).where(eq(tradingAccounts.status, "awaiting_credentials")),
    countNewAlerts(db),
    getJackpotVisibility(db),
    newsMissing(Date.now()),
  ]);
  return (
    <DashboardShell user={admin} variant="admin" badges={{ tickets: open?.n ?? 0, awaiting: awaiting?.n ?? 0, fraud, ...(noNews ? { news: "!" as const } : {}) }}
      soon={jackpot.comingSoon ? ["/admin/tournaments"] : undefined}
    >
      {children}
    </DashboardShell>
  );
}
