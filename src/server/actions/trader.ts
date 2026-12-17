"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/server/db";
import { TICKET_TYPES, type TicketType } from "@/server/db/schema";
import { requireUser } from "@/server/auth/session";
import { paidOrderPath, startPurchase } from "@/server/services/orders";
import { codePlanIds, discountLabel, findUsableCode, plansScopeLabel } from "@/server/services/discounts";
import { addMessage, closeTicket, createTicket } from "@/server/services/tickets";
import { claimCertificate } from "@/server/services/certificates";
import { changePassword, updateProfile } from "@/server/services/users";
import { filesFromForm } from "@/server/storage";
import { clientIp, siteOrigin } from "@/server/request";
import { toAsciiDigits } from "@/lib/format";
import { DomainError, isDomainError } from "@/lib/errors";
import { allow } from "@/server/rate-limit";
import { guard, str, type ActionState } from "./state";

export async function purchaseAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  let next = "";
  const result = await guard(async () => {
    const started = await startPurchase(db, {
      userId: user.id,
      planId: str(fd, "planId"),
      acceptTerms: fd.get("acceptTerms") === "on",
      paymentMethod: str(fd, "paymentMethod"),
      ip: await clientIp(),
      discountCode: str(fd, "discountCode") || null,
      origin: await siteOrigin(),
      termsVersion: str(fd, "termsVersion") || null,
    });
    next = started.kind === "redirect" ? started.url : await paidOrderPath(db, started.order.id);
  });
  if (result.error) return result;
  revalidatePath("/", "layout");
  redirect(next);
}

export type DiscountCheck =
  | {
      ok: true;
      code: string;
      kind: "percent" | "fixed";
      value: number;
      label: string;
      planIds: string[] | null;
      scope: string;
    }
  | { ok: false; error: string };

export async function checkDiscountAction(raw: string, planId?: string): Promise<DiscountCheck> {
  const user = await requireUser();
  if (!(await allow(`discount:${user.id}`, 12, 10 * 60 * 1000))) {
    return { ok: false, error: "تعداد تلاش‌ها زیاد بود. چند دقیقه بعد دوباره امتحان کنید." };
  }
  try {
    const code = await findUsableCode(db, raw, new Date(), planId);
    const planIds = codePlanIds(code);
    return {
      ok: true,
      code: code.code,
      kind: code.kind,
      value: code.value,
      label: discountLabel(code),
      planIds,
      scope: await plansScopeLabel(db, planIds),
    };
  } catch (e) {
    if (isDomainError(e)) return { ok: false, error: e.message };
    throw e;
  }
}

function parseAmountCents(raw: string): number | null {
  const cleaned = toAsciiDigits(raw).replace(/[,٬\s]/g, "").replace("٫", ".");
  if (!cleaned) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) throw new DomainError("مبلغ را به عدد وارد کنید.");
  return Math.round(n * 100);
}

export async function createTicketAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  let ticketId = "";
  const result = await guard(async () => {
    const type = str(fd, "type") as TicketType;
    if (!TICKET_TYPES.includes(type)) throw new DomainError("نوع درخواست را انتخاب کنید.");
    const ticket = await createTicket(db, {
      userId: user.id,
      type,
      accountId: str(fd, "accountId") || null,
      subject: str(fd, "subject"),
      body: str(fd, "body"),
      confirmedAmountCents: type === "withdrawal" ? parseAmountCents(str(fd, "confirmedAmount")) : null,
      confirmProfit: fd.get("confirmProfit") === "on",
      payoutMethod: str(fd, "payoutMethod") || null,
      payoutAddress: str(fd, "payoutAddress") || null,
      files: filesFromForm(fd),
    });
    ticketId = ticket.id;
  });
  if (result.error) return result;
  revalidatePath("/", "layout");
  redirect(`/dashboard/tickets/${ticketId}?created=1`);
}

export async function replyTicketAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  return guard(async () => {
    await addMessage(db, {
      ticketId: str(fd, "ticketId"),
      authorId: user.id,
      body: str(fd, "body"),
      files: filesFromForm(fd),
      asAdmin: false,
    });
    revalidatePath("/", "layout");
    return { ok: true, message: "پیام شما ارسال شد." };
  });
}

export async function closeTicketAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  return guard(async () => {
    await closeTicket(db, { ticketId: str(fd, "ticketId"), actorId: user.id, asAdmin: false });
    revalidatePath("/", "layout");
    return { ok: true, message: "تیکت بسته شد." };
  });
}

export async function updateProfileAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  return guard(async () => {
    await updateProfile(db, user.id, { name: str(fd, "name"), phone: str(fd, "phone") });
    revalidatePath("/", "layout");
    return { ok: true, message: "اطلاعات شما ذخیره شد." };
  });
}

export async function changePasswordAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  return guard(async () => {
    if (str(fd, "next") !== str(fd, "confirm")) throw new DomainError("تکرار رمز عبور جدید یکسان نیست.");
    await changePassword(db, user.id, str(fd, "current"), str(fd, "next"));
    return { ok: true, message: "رمز عبور تغییر کرد." };
  });
}

export async function claimCertificateAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  const ticketId = str(fd, "ticketId");
  const result = await guard(async () => {
    await claimCertificate(db, { ticketId, userId: user.id, holderName: str(fd, "holderName") });
  });
  if (result.error) return result;
  revalidatePath(`/dashboard/tickets/${ticketId}`);
  return { ok: true, message: "گواهی شما صادر شد." };
}
