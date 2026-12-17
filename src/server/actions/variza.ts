"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/server/db";
import { siteSettings } from "@/server/db/schema";
import { requireAdmin } from "@/server/auth/session";
import { encryptSecret } from "@/server/crypto";
import { getSiteSettings } from "@/server/services/site-settings";
import { varizaKeys } from "@/server/services/variza-settings";
import { logActivity } from "@/server/services/activity";

export async function saveVarizaAction(fd: FormData) {
  const admin = await requireAdmin();
  const text = (k: string) => String(fd.get(k) ?? "").trim().slice(0, 500);
  const current = await getSiteSettings(db);
  const old = current.variza;
  const expires = text("expiresIn");
  const card = text("card");
  const next = {
    enabled: fd.get("enabled") === "on",
    apiKeyEnc: text("apiKey") ? encryptSecret(text("apiKey")) : (old?.apiKeyEnc ?? null),
    secretEnc: text("secret") ? encryptSecret(text("secret")) : (old?.secretEnc ?? null),
    markupPct: Math.round(Math.min(100, Math.max(0, Number(text("markupPct")) || 0)) * 100) / 100,
    expiresIn: (expires === "30m" || expires === "2h" ? expires : "1h") as "30m" | "1h" | "2h",
    card: /^(\d{4}|random|variza)$/.test(card) ? card : "",
  };
  const keys = varizaKeys({ ...current, variza: next });
  const problem = !next.enabled ? "" : !keys.apiKey || !keys.secret ? "keys" : !(current.payments.tomanPerUsd > 0) ? "rate" : "";
  if (problem) redirect(`/admin/settings?variza=${problem}`);
  const row = { value: JSON.stringify(next), updatedBy: admin.id, updatedAt: new Date() };
  await db.insert(siteSettings).values({ key: "variza", ...row }).onConflictDoUpdate({ target: siteSettings.key, set: row });
  await logActivity(db, { actorId: admin.id, action: "settings.variza", entityType: "settings", entityId: "variza", summary: `کارت به کارت واریزا: ${next.enabled ? "فعال" : "غیرفعال"} (افزایش قیمت ${next.markupPct}٪)` });
  revalidatePath("/admin/settings");
  redirect("/admin/settings?variza=saved");
}
