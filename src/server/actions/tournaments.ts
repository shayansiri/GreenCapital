"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/server/db";
import { requireAdmin, requireUser } from "@/server/auth/session";
import {
  cancelTournament,
  disqualifyEntry,
  finalizeTournament,
  joinTournament,
  markPrizePaid,
  openTournament,
  publishResults,
  reinstateEntry,
  retryTournament,
  saveTournament,
  setPrizeWallet,
  type TournamentInput,
} from "@/server/services/tournaments";
import { setJackpotComingSoon } from "@/server/services/jackpot-visibility";
import { adminSetTournamentCertificate, issueTournamentCertificate, setTournamentCertificatePublic } from "@/server/services/tournament-certificates";
import { clientIp, siteOrigin } from "@/server/request";
import { fromTehranInput } from "@/lib/tehran-time";
import { NUMBER_CRITERIA } from "@/lib/tournament";
import { DomainError } from "@/lib/errors";
import { guard, str, type ActionState } from "./state";

function criteriaFrom(fd: FormData, prefix: string) {
  const off: string[] = [];
  const out: Record<string, unknown> = { requireClean: fd.get(`${prefix}.requireClean`) === "on", off };
  for (const k of NUMBER_CRITERIA) {
    out[k] = str(fd, `${prefix}.${k}`);
    if (fd.get(`${prefix}.${k}.on`) !== "on") off.push(k);
  }
  return out;
}

function dateFrom(fd: FormData, key: string, label: string, optional = false): Date | null {
  const raw = str(fd, key);
  if (!raw && optional) return null;
  const d = fromTehranInput(raw);
  if (!d) throw new DomainError(`${label} را کامل وارد کنید.`);
  return d;
}

function inputFrom(fd: FormData): TournamentInput {
  return {
    name: str(fd, "name"),
    description: str(fd, "description"),
    startsAt: dateFrom(fd, "startsAt", "زمان شروع")!,
    endsAt: dateFrom(fd, "endsAt", "زمان پایان")!,
    registrationEndsAt: dateFrom(fd, "registrationEndsAt", "مهلت ثبت‌نام", true),
    startingBalance: str(fd, "startingBalance"),
    leverage: str(fd, "leverage"),
    entryFee: str(fd, "entryFee"),
    maxEntries: str(fd, "maxEntries"),
    jackpotBase: str(fd, "jackpotBase"),
    secondaryBase: str(fd, "secondaryBase"),
    jackpotCarry: str(fd, "jackpotCarry") || "0",
    secondaryCarry: str(fd, "secondaryCarry") || "0",
    jackpotFeePct: str(fd, "jackpotFeePct"),
    secondaryFeePct: str(fd, "secondaryFeePct"),
    carriedFromId: str(fd, "carriedFromId") || null,
    rules: {
      jackpot: criteriaFrom(fd, "jackpot"),
      secondary: criteriaFrom(fd, "secondary"),
      secondarySplits: fd.getAll("split").map(String),
      perks: fd.getAll("perk").map(String),
      perksNeedQualification: fd.get("perksNeedQualification") === "on",
      unqualifiedPolicy: str(fd, "unqualifiedPolicy"),
      fraudPolicy: str(fd, "fraudPolicy"),
      earlyBonus: { count: str(fd, "earlyCount") || "0", planId: str(fd, "earlyPlanId") || null },
      lossLimits: { dailyPct: str(fd, "lossDailyPct"), totalPct: str(fd, "lossTotalPct") },
      retries: str(fd, "retries") || "0",
    },
  } as TournamentInput;
}

function refresh(id?: string) {
  revalidatePath("/admin/tournaments");
  if (id) revalidatePath(`/admin/tournaments/${id}`);
  revalidatePath("/dashboard/tournaments", "layout");
  revalidatePath("/tournaments");
}

export async function setJackpotSoonAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const comingSoon = str(fd, "comingSoon") === "1";
  const result = await guard(() => setJackpotComingSoon(db, comingSoon, admin.id));
  if (result.error) return result;
  revalidatePath("/", "layout");
  return {
    ok: true,
    message: comingSoon ? "ترید جک‌پات «به‌زودی» شد؛ کاربران فقط برچسب «به‌زودی» را می‌بینند." : "ترید جک‌پات فعال شد و برای همه قابل مشاهده است.",
  };
}

export async function saveTournamentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const id = str(fd, "id") || null;
  let saved = "";
  const result = await guard(async () => {
    saved = await saveTournament(db, id, inputFrom(fd), admin.id);
  });
  if (result.error) return result;
  refresh(saved);
  if (!id) redirect(`/admin/tournaments/${saved}?saved=1`);
  return { ok: true, message: "تغییرات ذخیره شد." };
}

export async function tournamentStepAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const id = str(fd, "id");
  const step = str(fd, "step");
  const result = await guard(async () => {
    if (step === "open") await openTournament(db, id, admin.id);
    else if (step === "cancel") await cancelTournament(db, id, admin.id);
    else if (step === "finalize") await finalizeTournament(db, id, admin.id);
    else if (step === "publish") await publishResults(db, id, admin.id);
    else throw new DomainError("دستور نامعتبر است.");
  });
  if (result.error) return result;
  refresh(id);
  return { ok: true };
}

export async function disqualifyEntryAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const result = await guard(() => disqualifyEntry(db, { entryId: str(fd, "entryId"), reason: str(fd, "reason"), adminId: admin.id }));
  if (result.error) return result;
  refresh(str(fd, "tournamentId"));
  return { ok: true };
}

export async function reinstateEntryAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const result = await guard(() => reinstateEntry(db, { entryId: str(fd, "entryId"), adminId: admin.id }));
  if (result.error) return result;
  refresh(str(fd, "tournamentId"));
  return { ok: true };
}

export async function markPrizePaidAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const result = await guard(() => markPrizePaid(db, { entryId: str(fd, "entryId"), reference: str(fd, "reference"), adminId: admin.id }));
  if (result.error) return result;
  refresh(str(fd, "tournamentId"));
  return { ok: true };
}

export async function joinTournamentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  const tournamentId = str(fd, "tournamentId");
  let next = "";
  const result = await guard(async () => {
    const started = await joinTournament(db, {
      userId: user.id,
      tournamentId,
      acceptRules: fd.get("acceptRules") === "on",
      paymentMethod: str(fd, "paymentMethod"),
      ip: await clientIp(),
      origin: await siteOrigin(),
    });
    next = started.kind === "redirect" ? started.url : `/dashboard/tournaments/${tournamentId}?joined=1`;
  });
  if (result.error) return result;
  revalidatePath("/", "layout");
  redirect(next);
}

export async function retryTournamentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  const tournamentId = str(fd, "tournamentId");
  const result = await guard(async () => {
    await db.transaction((tx) => retryTournament(tx, { userId: user.id, tournamentId }));
  });
  if (result.error) return result;
  revalidatePath("/", "layout");
  redirect(`/dashboard/tournaments/${tournamentId}?retried=1`);
}

export async function setPrizeWalletAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  const result = await guard(() => setPrizeWallet(db, { userId: user.id, entryId: str(fd, "entryId"), method: str(fd, "method"), address: str(fd, "address") }));
  if (result.error) return result;
  revalidatePath(`/dashboard/tournaments/${str(fd, "tournamentId")}`);
  return { ok: true, message: "آدرس کیف پول ثبت شد؛ جایزه به همین آدرس پرداخت می‌شود." };
}

export async function issueTournamentCertificateAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  const result = await guard(async () => {
    await issueTournamentCertificate(db, { userId: user.id, entryId: str(fd, "entryId"), holderName: str(fd, "holderName"), showPublic: fd.get("showPublic") === "on" });
  });
  if (result.error) return result;
  revalidatePath(`/dashboard/tournaments/${str(fd, "tournamentId")}`);
  revalidatePath("/tournaments", "layout");
  return { ok: true, message: "گواهی شما صادر شد." };
}

export async function setCertificatePublicAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  const result = await guard(() => setTournamentCertificatePublic(db, { userId: user.id, entryId: str(fd, "entryId"), showPublic: str(fd, "showPublic") === "1" }));
  if (result.error) return result;
  revalidatePath(`/dashboard/tournaments/${str(fd, "tournamentId")}`);
  revalidatePath("/tournaments", "layout");
  return { ok: true };
}

export async function adminTournamentCertificateAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const result = await guard(() => adminSetTournamentCertificate(db, { entryId: str(fd, "entryId"), holderName: str(fd, "holderName"), adminId: admin.id }));
  if (result.error) return result;
  refresh(str(fd, "tournamentId"));
  return { ok: true, message: "نام روی گواهی ثبت شد." };
}
