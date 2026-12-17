import { desc, eq } from "drizzle-orm";
import type { Executor } from "@/server/db";
import { certificates, tickets, tradingAccounts, type Certificate, type Ticket, type TicketType } from "@/server/db/schema";
import type { CertificateKind } from "@/lib/certificate-design";
import { DomainError } from "@/lib/errors";
import { faId, toAsciiDigits } from "@/lib/format";
import { logActivity } from "./activity";


export const CERTIFICATE_FOR: Partial<Record<TicketType, CertificateKind>> = {
  phase2_passed: "challenge",
  withdrawal: "payout",
};

export const CERTIFICATE_LABEL: Record<CertificateKind, string> = {
  challenge: "گواهی پاس شدن چالش",
  payout: "گواهی برداشت سود",
};

export type CertificateInput = { holderName: string; issuedOn: string };

export function parseHolderName(raw: string): string {
  const name = raw.replace(/\s+/g, " ").trim();
  if (!name) throw new DomainError("نام انگلیسی معامله‌گر را برای گواهی وارد کنید.");
  if (!/^[A-Za-z][A-Za-z .'-]*[A-Za-z.]$/.test(name)) {
    throw new DomainError("نام روی گواهی را فقط با حروف انگلیسی بنویسید (مثلاً Ali Rezaei).");
  }
  if (name.length > 40) throw new DomainError("نام روی گواهی حداکثر ۴۰ حرف می‌تواند باشد.");
  return name;
}

export function parseIssuedOn(raw: string): string {
  const s = raw.trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  const d = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
  if (!m || !d || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) {
    throw new DomainError("تاریخ گواهی را به میلادی انتخاب کنید.");
  }
  if (+m[1] < 2020 || +m[1] > 2100) throw new DomainError("تاریخ گواهی درست نیست.");
  return s;
}

export function parseAmount(raw: string): number {
  const s = toAsciiDigits(raw).replace(/[٫]/g, ".").replace(/[,\s$]/g, "");
  if (!s) throw new DomainError("مبلغ سود را به دلار وارد کنید.");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new DomainError("مبلغ سود را فقط با عدد بنویسید (مثلاً 1250 یا 1250.50).");
  const cents = Math.round(Number(s) * 100);
  if (cents <= 0) throw new DomainError("مبلغ سود باید بیشتر از صفر باشد.");
  if (cents > 100_000_000_00) throw new DomainError("مبلغ سود درست نیست.");
  return cents;
}

export function parseCertificateInput(input: CertificateInput) {
  return { holderName: parseHolderName(input.holderName), issuedOn: parseIssuedOn(input.issuedOn) };
}

export function todayIso(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function formatIssuedOn(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
}

const usdWhole = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const grouped = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const groupedWhole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

export function formatProfit(cents: number) {
  return `${cents % 100 === 0 ? groupedWhole.format(cents / 100) : grouped.format(cents / 100)} $`;
}

export function amountForField(cents: number) {
  return String(cents / 100);
}

export function certificateText(c: Pick<Certificate, "kind" | "holderName" | "issuedOn" | "amountCents" | "accountSize" | "number">) {
  return {
    name: c.holderName,
    date: formatIssuedOn(c.issuedOn),
    amount: c.amountCents != null ? formatProfit(c.amountCents) : "",
    accountSize: c.accountSize != null ? usdWhole.format(c.accountSize) : "",
    number: c.number,
  };
}

export function certificateNumber(kind: CertificateKind, ticketNumber: number, issuedOn: string) {
  return `GC-${kind === "challenge" ? "CP" : "PW"}-${issuedOn.slice(2, 4)}${issuedOn.slice(5, 7)}-${String(ticketNumber).padStart(4, "0")}`;
}

export async function getCertificateForTicket(ex: Executor, ticketId: string) {
  const [row] = await ex.select().from(certificates).where(eq(certificates.ticketId, ticketId)).limit(1);
  return row ?? null;
}

export async function getCertificate(ex: Executor, id: string) {
  const [row] = await ex.select().from(certificates).where(eq(certificates.id, id)).limit(1);
  return row ?? null;
}

export async function suggestedHolderName(ex: Executor, userId: string, accountName: string) {
  const [last] = await ex
    .select({ name: certificates.holderName })
    .from(certificates)
    .where(eq(certificates.userId, userId))
    .orderBy(desc(certificates.createdAt))
    .limit(1);
  if (last) return last.name;
  try {
    return parseHolderName(accountName);
  } catch {
    return "";
  }
}

async function issueCertificate(ex: Executor, input: { ticket: Ticket; actorId: string } & CertificateInput): Promise<Certificate> {
  const { ticket: t } = input;
  const kind = CERTIFICATE_FOR[t.type];
  if (!kind) throw new DomainError("این نوع تیکت گواهی ندارد.");
  const { holderName, issuedOn } = parseCertificateInput(input);
  const existing = await getCertificateForTicket(ex, t.id);
  if (existing) {
    const [row] = await ex
      .update(certificates)
      .set({ holderName, issuedOn, version: existing.version + 1, updatedAt: new Date() })
      .where(eq(certificates.id, existing.id))
      .returning();
    await logActivity(ex, {
      actorId: input.actorId,
      action: "certificate.updated",
      entityType: "ticket",
      entityId: t.id,
      summary: `${CERTIFICATE_LABEL[kind]} تیکت ${faId(t.number)} ویرایش شد`,
    });
    return row;
  }
  let accountSize: number | null = null;
  if (kind === "challenge" && t.accountId) {
    const [account] = await ex
      .select({ startingBalance: tradingAccounts.startingBalance })
      .from(tradingAccounts)
      .where(eq(tradingAccounts.id, t.accountId));
    accountSize = account?.startingBalance ?? null;
  }
  const [row] = await ex
    .insert(certificates)
    .values({
      ticketId: t.id,
      userId: t.userId,
      accountId: t.accountId,
      kind,
      holderName,
      issuedOn,
      amountCents: kind === "payout" ? t.amountCents : null,
      accountSize,
      number: certificateNumber(kind, t.number, issuedOn),
      createdBy: input.actorId,
    })
    .returning();
  await logActivity(ex, {
    actorId: input.actorId,
    action: "certificate.issued",
    entityType: "ticket",
    entityId: t.id,
    summary: `${CERTIFICATE_LABEL[kind]} برای تیکت ${faId(t.number)} صادر شد`,
  });
  return row;
}

export const approvalDate = (t: Pick<Ticket, "resolvedAt">, now = new Date()) => todayIso(t.resolvedAt ?? now);

export async function claimCertificate(ex: Executor, input: { ticketId: string; userId: string; holderName: string }, now = new Date()) {
  return ex.transaction(async (tx) => {
    const [t] = await tx.select().from(tickets).where(eq(tickets.id, input.ticketId)).limit(1);
    if (!t || t.userId !== input.userId) throw new DomainError("تیکت پیدا نشد.");
    if (!CERTIFICATE_FOR[t.type]) throw new DomainError("این نوع درخواست گواهی ندارد.");
    if (t.status !== "approved") throw new DomainError("گواهی بعد از تأیید درخواست صادر می‌شود.");
    if (await getCertificateForTicket(tx, t.id)) throw new DomainError("گواهی این درخواست قبلاً صادر شده است؛ برای اصلاح نام در همین تیکت پیام بگذارید.");
    return issueCertificate(tx, { ticket: t, actorId: input.userId, holderName: input.holderName, issuedOn: approvalDate(t, now) });
  });
}

export async function saveCertificate(ex: Executor, input: { ticketId: string; adminId: string } & CertificateInput) {
  return ex.transaction(async (tx) => {
    const [t] = await tx.select().from(tickets).where(eq(tickets.id, input.ticketId)).limit(1);
    if (!t) throw new DomainError("تیکت پیدا نشد.");
    if (t.status !== "approved") throw new DomainError("گواهی فقط برای درخواست تأییدشده صادر می‌شود.");
    return issueCertificate(tx, { ticket: t, actorId: input.adminId, holderName: input.holderName, issuedOn: input.issuedOn });
  });
}
