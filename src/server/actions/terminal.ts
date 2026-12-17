"use server";

import { redirect } from "next/navigation";
import { createTerminalSession, endTerminalSession, terminalSessionAccount, verifyAccountCredentials } from "@/server/trading/access";
import { allow } from "@/server/rate-limit";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { tradingAccounts } from "@/server/db/schema";
import { clientInfo, clientIp } from "@/server/request";
import { recordLogin } from "@/server/services/logins";
import { toAsciiDigits } from "@/lib/format";
import { guard, str, type ActionState } from "./state";

export async function terminalLoginAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let accountId = "";
  const result = await guard(async () => {
    const login = toAsciiDigits(str(fd, "login")).trim();
    if (!(await allow(`terminal:${await clientIp()}:${login}`, 8, 10 * 60 * 1000))) {
      return { error: "تعداد تلاش‌ها زیاد بود. چند دقیقه بعد دوباره امتحان کنید." };
    }
    accountId = await verifyAccountCredentials(login, str(fd, "password"));
    await createTerminalSession(accountId);
    const [owner] = await db.select({ userId: tradingAccounts.userId }).from(tradingAccounts).where(eq(tradingAccounts.id, accountId)).limit(1);
    if (owner) await recordLogin(db, { userId: owner.userId, kind: "platform", accountId, ...(await clientInfo()) });
  });
  if (result.error) return result;
  redirect(`/trade/${accountId}`);
}

export async function terminalLogoutAction() {
  const accountId = await terminalSessionAccount();
  if (accountId) {
    const [owner] = await db.select({ userId: tradingAccounts.userId }).from(tradingAccounts).where(eq(tradingAccounts.id, accountId)).limit(1);
    if (owner) await recordLogin(db, { userId: owner.userId, kind: "platform_logout", accountId, ...(await clientInfo()) });
  }
  await endTerminalSession();
  redirect("/trade/login");
}
