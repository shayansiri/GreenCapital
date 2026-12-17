import { and, desc, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { balanceAdjustments, positions, tradeOrders } from "@/server/db/schema";
import { accountOf, forAccount, json } from "@/server/trading/http";

export async function GET(req: Request) {
  const accountId = accountOf(req);
  return forAccount(accountId, { trade: false, req }, async () => {
    const [trades, orders, adjustments] = await Promise.all([
      db
        .select()
        .from(positions)
        .where(and(eq(positions.accountId, accountId), eq(positions.status, "closed")))
        .orderBy(desc(positions.closeTime))
        .limit(200),
      db
        .select()
        .from(tradeOrders)
        .where(and(eq(tradeOrders.accountId, accountId), eq(tradeOrders.status, "cancelled")))
        .orderBy(desc(tradeOrders.doneAt))
        .limit(50),
      db
        .select({ id: balanceAdjustments.id, amountCents: balanceAdjustments.amountCents, reason: balanceAdjustments.reason, createdAt: balanceAdjustments.createdAt })
        .from(balanceAdjustments)
        .where(eq(balanceAdjustments.accountId, accountId))
        .orderBy(desc(balanceAdjustments.createdAt))
        .limit(50),
    ]);
    return json({ trades, cancelledOrders: orders, adjustments });
  });
}
