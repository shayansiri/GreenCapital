import { randomBytes } from "node:crypto";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { Executor } from "@/server/db";
import { discountCodes, orders, plans, type DiscountCode, type DiscountKind } from "@/server/db/schema";
import { DomainError } from "@/lib/errors";
import { faDate, faNum, sizeLabel, toAsciiDigits } from "@/lib/format";
import { discountLabel } from "@/lib/discount";

export { discountFor, discountLabel } from "@/lib/discount";
import { logActivity } from "./activity";

export function normalizeCode(raw: string): string {
  return toAsciiDigits(raw).trim().toUpperCase().replace(/\s+/g, "");
}

const CODE_PATTERN = /^[A-Z0-9_-]{3,24}$/;

export function codePlanIds(code: Pick<DiscountCode, "planIds">): string[] | null {
  if (!code.planIds) return null;
  try {
    const ids: unknown = JSON.parse(code.planIds);
    const list = Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : [];
    return list.length ? list : null;
  } catch {
    return null;
  }
}

export async function plansScopeLabel(ex: Executor, ids: string[] | null): Promise<string> {
  if (!ids) return "همه چالش‌ها";
  const rows = await ex.select({ size: plans.accountSize }).from(plans).where(inArray(plans.id, ids));
  const sizes = rows.map((r) => r.size).sort((a, b) => a - b).map(sizeLabel);
  if (sizes.length === 0) return "هیچ چالشی";
  const list = sizes.length === 1 ? sizes[0] : `${sizes.slice(0, -1).join("، ")} و ${sizes.at(-1)}`;
  return `${sizes.length === 1 ? "چالش" : "چالش‌های"} ${list}`;
}

export async function findUsableCode(ex: Executor, raw: string, now = new Date(), planId?: string): Promise<DiscountCode> {
  const code = normalizeCode(raw);
  const [row] = code ? await ex.select().from(discountCodes).where(eq(discountCodes.code, code)).limit(1) : [];
  if (!row || !row.isActive) throw new DomainError("این کد تخفیف معتبر نیست.");
  if (row.expiresAt && row.expiresAt <= now) throw new DomainError("مهلت استفاده از این کد تخفیف تمام شده است.");
  if (row.maxUses !== null && row.usedCount >= row.maxUses) throw new DomainError("ظرفیت استفاده از این کد تخفیف تمام شده است.");
  const only = codePlanIds(row);
  if (planId && only && !only.includes(planId)) {
    throw new DomainError(`این کد تخفیف فقط برای ${await plansScopeLabel(ex, only)} است.`);
  }
  return row;
}

export async function reserveUse(ex: Executor, codeId: string) {
  const taken = await ex
    .update(discountCodes)
    .set({ usedCount: sql`${discountCodes.usedCount} + 1` })
    .where(
      and(
        eq(discountCodes.id, codeId),
        eq(discountCodes.isActive, true),
        or(isNull(discountCodes.maxUses), sql`${discountCodes.usedCount} < ${discountCodes.maxUses}`),
      ),
    )
    .returning({ id: discountCodes.id });
  if (taken.length === 0) throw new DomainError("ظرفیت استفاده از این کد تخفیف تمام شده است.");
}

export async function releaseUse(ex: Executor, codeId: string) {
  await ex
    .update(discountCodes)
    .set({ usedCount: sql`max(${discountCodes.usedCount} - 1, 0)` })
    .where(eq(discountCodes.id, codeId));
}

export type NewDiscountCode = {
  code: string;
  kind: DiscountKind;
  value: number;
  maxUses: number | null;
  validDays: number | null;
  note: string | null;
  planIds?: string[] | null;
};

export function randomCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from(randomBytes(8), (b) => chars[b % chars.length]).join("");
}

async function checkDefinition(ex: Executor, input: Omit<NewDiscountCode, "validDays"> & { validDays?: number | null }, exceptId?: string) {
  const code = normalizeCode(input.code);
  if (!CODE_PATTERN.test(code)) throw new DomainError("کد باید ۳ تا ۲۴ حرف لاتین، عدد، خط تیره یا زیرخط باشد.");
  if (input.kind === "percent" && !(Number.isInteger(input.value) && input.value >= 1 && input.value <= 100)) {
    throw new DomainError("درصد تخفیف باید عددی صحیح بین ۱ تا ۱۰۰ باشد.");
  }
  if (input.kind === "fixed" && !(input.value > 0 && input.value <= 100_000)) throw new DomainError("مبلغ تخفیف را به دلار وارد کنید.");
  if (input.maxUses !== null && !(Number.isInteger(input.maxUses) && input.maxUses >= 1)) throw new DomainError("سقف استفاده باید عددی صحیح و حداقل ۱ باشد.");
  if (input.validDays != null && !(input.validDays > 0 && input.validDays <= 3650)) throw new DomainError("مدت اعتبار را به روز وارد کنید.");
  const [exists] = await ex.select({ id: discountCodes.id }).from(discountCodes).where(eq(discountCodes.code, code)).limit(1);
  if (exists && exists.id !== exceptId) throw new DomainError("این کد قبلاً ساخته شده است.");
  const wanted = [...new Set(input.planIds ?? [])];
  if (wanted.length) {
    const found = await ex.select({ id: plans.id }).from(plans).where(inArray(plans.id, wanted));
    if (found.length !== wanted.length) throw new DomainError("یکی از چالش‌های انتخاب‌شده پیدا نشد.");
  }
  return {
    code,
    kind: input.kind,
    value: input.kind === "fixed" ? Math.round(input.value * 100) : input.value,
    maxUses: input.maxUses,
    note: input.note?.trim() || null,
    planIds: wanted.length ? JSON.stringify(wanted.sort()) : null,
  };
}

export async function createDiscountCode(ex: Executor, adminId: string, input: NewDiscountCode, now = new Date()) {
  const fields = await checkDefinition(ex, input);
  return ex.transaction(async (tx) => {
    const [row] = await tx
      .insert(discountCodes)
      .values({
        ...fields,
        expiresAt: input.validDays ? new Date(+now + input.validDays * 86_400_000) : null,
        createdBy: adminId,
      })
      .returning();
    await logActivity(tx, {
      actorId: adminId,
      action: "discount.created",
      entityType: "discount_code",
      entityId: row.id,
      summary: `کد تخفیف ${fields.code} (${discountLabel(row)}، ${await plansScopeLabel(tx, codePlanIds(row))}) ساخته شد`,
    });
    return row;
  });
}

export type DiscountCodeEdit = Omit<NewDiscountCode, "validDays"> & {
  validDays?: number | null;
  isActive: boolean;
};

export async function updateDiscountCode(ex: Executor, adminId: string, id: string, input: DiscountCodeEdit, now = new Date()) {
  const [before] = await ex.select().from(discountCodes).where(eq(discountCodes.id, id)).limit(1);
  if (!before) throw new DomainError("کد تخفیف پیدا نشد.");
  const fields = await checkDefinition(ex, input, id);
  if (fields.maxUses !== null && fields.maxUses < before.usedCount) {
    throw new DomainError(`این کد تا حالا ${faNum(before.usedCount)} بار استفاده شده؛ سقف استفاده نمی‌تواند کمتر از آن باشد.`);
  }
  const expiresAt = input.validDays === undefined ? before.expiresAt : input.validDays ? new Date(+now + input.validDays * 86_400_000) : null;
  return ex.transaction(async (tx) => {
    const [row] = await tx
      .update(discountCodes)
      .set({ ...fields, expiresAt, isActive: input.isActive })
      .where(eq(discountCodes.id, id))
      .returning();
    const changes: string[] = [];
    if (row.code !== before.code) changes.push(`کد ${before.code} ← ${row.code}`);
    if (discountLabel(row) !== discountLabel(before)) changes.push(`تخفیف ${discountLabel(before)} ← ${discountLabel(row)}`);
    if (row.maxUses !== before.maxUses) changes.push(`سقف ${before.maxUses === null ? "نامحدود" : faNum(before.maxUses)} ← ${row.maxUses === null ? "نامحدود" : faNum(row.maxUses)}`);
    if (+(row.expiresAt ?? 0) !== +(before.expiresAt ?? 0)) changes.push(`انقضا ${row.expiresAt ? faDate(row.expiresAt) : "ندارد"}`);
    if (row.planIds !== before.planIds) changes.push(await plansScopeLabel(tx, codePlanIds(row)));
    if (row.note !== before.note) changes.push("یادداشت");
    if (row.isActive !== before.isActive) changes.push(row.isActive ? "فعال شد" : "غیرفعال شد");
    await logActivity(tx, {
      actorId: adminId,
      action: "discount.updated",
      entityType: "discount_code",
      entityId: id,
      summary: `کد تخفیف ${row.code} ویرایش شد${changes.length ? `: ${changes.join("، ")}` : ""}`,
    });
    return row;
  });
}

export async function setDiscountActive(ex: Executor, adminId: string, id: string, active: boolean) {
  const [row] = await ex.update(discountCodes).set({ isActive: active }).where(eq(discountCodes.id, id)).returning();
  if (!row) throw new DomainError("کد تخفیف پیدا نشد.");
  await logActivity(ex, {
    actorId: adminId,
    action: active ? "discount.enabled" : "discount.disabled",
    entityType: "discount_code",
    entityId: id,
    summary: `کد تخفیف ${row.code} ${active ? "فعال" : "غیرفعال"} شد`,
  });
  return row;
}

export async function deleteDiscountCode(ex: Executor, adminId: string, id: string) {
  return ex.transaction(async (tx) => {
    const [row] = await tx.select().from(discountCodes).where(eq(discountCodes.id, id)).limit(1);
    if (!row) throw new DomainError("کد تخفیف پیدا نشد.");
    const kept = await tx.update(orders).set({ discountCodeId: null }).where(eq(orders.discountCodeId, id)).returning({ id: orders.id });
    await tx.delete(discountCodes).where(eq(discountCodes.id, id));
    await logActivity(tx, {
      actorId: adminId,
      action: "discount.deleted",
      entityType: "discount_code",
      entityId: id,
      summary: `کد تخفیف ${row.code} (${discountLabel(row)}) حذف شد${kept.length ? `؛ ${faNum(kept.length)} سفارش قبلی نام کد را نگه می‌دارند` : ""}`,
    });
    return row;
  });
}

export async function listDiscountCodes(ex: Executor) {
  const rows = await ex
    .select({
      code: discountCodes,
      paidOrders: sql<number>`count(${orders.id})`,
      savedCents: sql<number>`coalesce(sum(${orders.discountCents}), 0)`,
    })
    .from(discountCodes)
    .leftJoin(orders, and(eq(orders.discountCodeId, discountCodes.id), eq(orders.status, "paid")))
    .groupBy(discountCodes.id)
    .orderBy(desc(discountCodes.createdAt));
  const sizes = new Map((await ex.select({ id: plans.id, size: plans.accountSize }).from(plans)).map((p) => [p.id, p.size]));
  return rows.map(({ code, paidOrders, savedCents }) => {
    const only = codePlanIds(code);
    return {
      ...code,
      paidOrders: Number(paidOrders),
      savedCents: Number(savedCents),
      planSizes: only ? only.map((id) => sizes.get(id)).filter((s): s is number => s !== undefined).sort((a, b) => a - b) : null,
    };
  });
}
