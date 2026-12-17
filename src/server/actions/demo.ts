"use server";

import { redirect } from "next/navigation";
import { db } from "@/server/db";
import { getCurrentUser } from "@/server/auth/session";
import { createTerminalSession, terminalSessionAccount } from "@/server/trading/access";
import { getAccount } from "@/server/services/accounts";
import { deleteDemoAccounts, openDemoAccount, staleGuestDemos } from "@/server/services/demo";
import { leaderCall } from "@/server/cluster/forward";
import { clientIp } from "@/server/request";
import { allow } from "@/server/rate-limit";

const g = globalThis as unknown as { __demoCleanupAt?: number };

async function cleanUpGuests() {
  const now = Date.now();
  if (now - (g.__demoCleanupAt ?? 0) < 3_600_000) return;
  g.__demoCleanupAt = now;
  const ids = await staleGuestDemos(db);
  if (!ids.length) return;
  await leaderCall("release", { accountIds: ids });
  await deleteDemoAccounts(db, ids);
}

export async function startDemoAction(): Promise<void> {
  const user = await getCurrentUser();
  let id: string;
  if (user) {
    id = (await openDemoAccount(db, user.id)).id;
  } else {
    const current = await terminalSessionAccount();
    const mine = current ? await getAccount(db, current) : null;
    if (mine?.phase === "demo") {
      id = mine.id;
    } else {
      if (!(await allow(`demo:${(await clientIp()) ?? "?"}`, 5, 3_600_000))) redirect("/?demo=busy#demo");
      await cleanUpGuests().catch((e) => console.error("[demo] cleanup failed", e));
      id = (await openDemoAccount(db, null)).id;
      await createTerminalSession(id);
    }
  }
  redirect(`/trade/${id}`);
}
