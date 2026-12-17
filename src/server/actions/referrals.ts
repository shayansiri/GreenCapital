"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/server/db";
import { requireAdmin } from "@/server/auth/session";
import { addReferralPartner, issueMonthlyPrizes, periodLabel, removeReferralPartner, restoreReferral, saveReferralSettings, setPartner, voidReferral } from "@/server/services/referrals";
import { guard, str, type ActionState } from "./state";

function refresh() {
  revalidatePath("/admin/referrals");
  revalidatePath("/dashboard/referral");
}

export async function saveReferralSettingsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const result = await guard(() =>
    saveReferralSettings(db, admin.id, {
      threshold: Number(str(fd, "threshold")),
      thresholdPlanId: str(fd, "thresholdPlanId") || null,
      prizePlanIds: [str(fd, "prize1") || null, str(fd, "prize2") || null, str(fd, "prize3") || null],
    }),
  );
  if (result.error) return result;
  refresh();
  return { ok: true, message: "تنظیمات ذخیره شد." };
}

export async function issueMonthlyPrizesAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const period = str(fd, "period");
  let n = 0;
  const result = await guard(async () => {
    n = (await issueMonthlyPrizes(db, period, admin.id)).length;
  });
  if (result.error) return result;
  refresh();
  revalidatePath("/admin/orders");
  return { ok: true, message: `${n.toLocaleString("fa-IR")} جایزه ${periodLabel(period)} صادر شد.` };
}

export async function voidReferralAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const result = await guard(() => voidReferral(db, { userId: str(fd, "userId"), reason: str(fd, "reason"), adminId: admin.id }));
  if (result.error) return result;
  refresh();
  return { ok: true };
}

export async function restoreReferralAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const result = await guard(() => restoreReferral(db, { userId: str(fd, "userId"), adminId: admin.id }));
  if (result.error) return result;
  refresh();
  return { ok: true };
}

export async function addReferralPartnerAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  let name = "";
  const result = await guard(async () => {
    name = await addReferralPartner(db, { who: str(fd, "who"), note: str(fd, "note"), adminId: admin.id });
  });
  if (result.error) return result;
  refresh();
  return { ok: true, message: `${name} از مسابقه ماهانه خارج شد.` };
}

export async function excludeFromContestAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const result = await guard(() => setPartner(db, { userId: str(fd, "userId"), note: str(fd, "note").trim().slice(0, 200) || null, adminId: admin.id }));
  if (result.error) return result;
  refresh();
  return { ok: true };
}

export async function removeReferralPartnerAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const result = await guard(() => removeReferralPartner(db, { userId: str(fd, "userId"), adminId: admin.id }));
  if (result.error) return result;
  refresh();
  return { ok: true };
}
