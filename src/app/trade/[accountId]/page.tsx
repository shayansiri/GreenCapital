import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { tradingAccounts } from "@/server/db/schema";
import { terminalAccess } from "@/server/trading/access";
import { leaderCall } from "@/server/cluster/forward";
import { Terminal } from "@/components/terminal/terminal";

export const metadata: Metadata = { title: "پلتفرم معاملاتی" };

export default async function TradePage({ params }: { params: Promise<{ accountId: string }> }) {
  const { accountId } = await params;
  const access = await terminalAccess(accountId);
  if (!access) {
    const [acc] = await db.select({ login: tradingAccounts.login }).from(tradingAccounts).where(eq(tradingAccounts.id, accountId)).limit(1);
    if (!acc?.login) notFound();
    redirect(`/trade/login?login=${encodeURIComponent(acc.login)}`);
  }
  const { initial, commissions, simulated } = await leaderCall("terminalInit", { accountId });
  return <Terminal accountId={accountId} initial={initial} commissions={commissions} canTrade={access.canTrade} viewer={access.viewer} simulated={simulated} />;
}
