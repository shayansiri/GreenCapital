import { eq } from "drizzle-orm";
import type { Executor } from "@/server/db";
import { siteSettings } from "@/server/db/schema";
import { DomainError } from "@/lib/errors";
import { logActivity } from "./activity";

const KEY = "jackpot";

export type JackpotVisibility = { comingSoon: boolean };

export const JACKPOT_SOON_MESSAGE = "ترید جک‌پات به‌زودی فعال می‌شود.";

export async function getJackpotVisibility(ex: Executor): Promise<JackpotVisibility> {
  const [row] = await ex.select({ value: siteSettings.value }).from(siteSettings).where(eq(siteSettings.key, KEY));
  const saved = row ? (JSON.parse(row.value) as Partial<JackpotVisibility>) : {};
  return { comingSoon: saved.comingSoon === true };
}

export async function assertJackpotOpen(ex: Executor) {
  if ((await getJackpotVisibility(ex)).comingSoon) throw new DomainError(JACKPOT_SOON_MESSAGE);
}

export async function setJackpotComingSoon(ex: Executor, comingSoon: boolean, adminId: string) {
  const value = JSON.stringify({ comingSoon } satisfies JackpotVisibility);
  const now = new Date();
  await ex.transaction(async (tx) => {
    await tx
      .insert(siteSettings)
      .values({ key: KEY, value, updatedBy: adminId, updatedAt: now })
      .onConflictDoUpdate({ target: siteSettings.key, set: { value, updatedBy: adminId, updatedAt: now } });
    await logActivity(tx, {
      actorId: adminId,
      action: "jackpot.visibility",
      entityType: "site_settings",
      entityId: KEY,
      summary: comingSoon ? "ترید جک‌پات «به‌زودی» شد: برای کاربران بسته است" : "ترید جک‌پات فعال شد: برای همه قابل مشاهده است",
    });
  });
}
