import { desc, eq } from "drizzle-orm";
import type { Executor } from "@/server/db";
import { positions, type Position } from "@/server/db/schema";
import { dayKeyOf } from "@/lib/trading/math";
import { tradingConfig } from "@/server/trading/config";

export type TradingStats = {
  open: Position[];
  recent: Position[];
  trades: number;
  wins: number;
  netCents: number;
  voidedCents: number;
  voidedTrades: number;
  tradingDays: number;
  bestCents: number | null;
  worstCents: number | null;
  lastTradeAt: Date | null;
};

export async function tradingStats(ex: Executor, accountId: string): Promise<TradingStats> {
  const rows = await ex.select().from(positions).where(eq(positions.accountId, accountId)).orderBy(desc(positions.openTime));
  const closed = rows.filter((r) => r.status === "closed").sort((a, b) => +(b.closeTime ?? 0) - +(a.closeTime ?? 0));
  const nets = closed.map((r) => (r.profitCents ?? 0) - r.commissionCents);
  return {
    open: rows.filter((r) => r.status === "open"),
    recent: closed.slice(0, 15),
    trades: closed.length,
    wins: nets.filter((n) => n > 0).length,
    netCents: nets.reduce((a, b) => a + b, 0),
    voidedCents: closed.reduce((a, r) => a + (r.voidedProfitCents ?? 0), 0),
    voidedTrades: closed.filter((r) => (r.voidedProfitCents ?? 0) > 0).length,
    tradingDays: new Set(rows.map((r) => dayKeyOf(+r.openTime, tradingConfig.tradingDayTimeZone))).size,
    bestCents: nets.length ? Math.max(...nets) : null,
    worstCents: nets.length ? Math.min(...nets) : null,
    lastTradeAt: rows[0]?.openTime ?? null,
  };
}
