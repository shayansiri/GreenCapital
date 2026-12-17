import { and, desc, eq, gt, inArray, isNotNull, or } from "drizzle-orm";
import type { Executor } from "@/server/db";
import { tournamentEntries, tournaments, users, type Tournament, type TournamentEntry } from "@/server/db/schema";
import { DomainError } from "@/lib/errors";
import { logActivity } from "./activity";
import { formatIssuedOn, parseHolderName, todayIso } from "./certificates";


export function isWinner(e: Pick<TournamentEntry, "rank" | "prizeCents" | "perk">): boolean {
  return e.rank !== null && ((e.prizeCents ?? 0) > 0 || Boolean(e.perk));
}

export const wonJackpot = (e: Pick<TournamentEntry, "rank" | "prizeCents">) => e.rank === 1 && (e.prizeCents ?? 0) > 0;

const TEHRAN = "Asia/Tehran";

export function tournamentPeriod(t: Pick<Tournament, "endsAt">): string {
  return new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: TEHRAN }).format(t.endsAt);
}

export function ordinalEn(n: number): string {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${suffix}`;
}

export function tournamentCertificateNumber(t: Pick<Tournament, "endsAt">, e: Pick<TournamentEntry, "id" | "rank">): string {
  const [y, m] = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", timeZone: TEHRAN }).format(t.endsAt).split("-");
  return `GC-TJ-${y.slice(2)}${m}-${String(e.rank ?? 0).padStart(2, "0")}${e.id.replace(/-/g, "").slice(0, 4).toUpperCase()}`;
}

export type TournamentCertificate = {
  entryId: string;
  userId: string;
  version: number;
  holderName: string;
  issuedOn: string;
  number: string;
  rank: number;
  jackpot: boolean;
  prizeCents: number;
  period: string;
  public: boolean;
};

const usdWhole = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const usdCents = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usd = { format: (dollars: number) => (Number.isInteger(dollars) ? usdWhole : usdCents).format(dollars) };

export function tournamentCertificateText(c: Pick<TournamentCertificate, "holderName" | "issuedOn" | "number" | "rank" | "jackpot" | "prizeCents" | "period">) {
  const place = `${ordinalEn(c.rank)} Place`;
  return {
    place: c.jackpot ? `${place} · Jackpot Winner` : place,
    name: c.holderName,
    body: c.jackpot
      ? `won the Jackpot of the Green Capital Trade Jackpot tournament of ${c.period}, finishing first and meeting every one of its strict conditions.`
      : `finished in ${ordinalEn(c.rank)} place in the Green Capital Trade Jackpot tournament of ${c.period}, standing out in the field with skill, discipline and sound risk management.`,
    prizeLabel: c.jackpot ? "Jackpot" : "Prize",
    prize: c.prizeCents > 0 ? usd.format(c.prizeCents / 100) : "",
    period: c.period,
    date: formatIssuedOn(c.issuedOn),
    number: c.number,
  };
}

function toCertificate(e: TournamentEntry, t: Tournament): TournamentCertificate | null {
  if (!e.certificateName || !e.certificateIssuedOn || !e.certificateNumber || e.rank === null) return null;
  return {
    entryId: e.id,
    userId: e.userId,
    version: e.certificateVersion,
    holderName: e.certificateName,
    issuedOn: e.certificateIssuedOn,
    number: e.certificateNumber,
    rank: e.rank,
    jackpot: wonJackpot(e),
    prizeCents: e.prizeCents ?? 0,
    period: tournamentPeriod(t),
    public: e.certificatePublic,
  };
}

export async function getTournamentCertificate(ex: Executor, entryId: string): Promise<TournamentCertificate | null> {
  const [row] = await ex
    .select({ e: tournamentEntries, t: tournaments })
    .from(tournamentEntries)
    .innerJoin(tournaments, eq(tournaments.id, tournamentEntries.tournamentId))
    .where(eq(tournamentEntries.id, entryId))
    .limit(1);
  return row && row.t.status === "published" ? toCertificate(row.e, row.t) : null;
}

async function winnerRow(ex: Executor, entryId: string) {
  const [row] = await ex
    .select({ e: tournamentEntries, t: tournaments, name: users.name })
    .from(tournamentEntries)
    .innerJoin(tournaments, eq(tournaments.id, tournamentEntries.tournamentId))
    .innerJoin(users, eq(users.id, tournamentEntries.userId))
    .where(eq(tournamentEntries.id, entryId))
    .limit(1);
  if (!row) throw new DomainError("شرکت‌کننده پیدا نشد.");
  if (row.t.status !== "published") throw new DomainError("گواهی بعد از اعلام نتایج تورنومنت صادر می‌شود.");
  if (!isWinner(row.e)) throw new DomainError("گواهی برنده فقط برای رتبه‌هایی است که جایزه گرفته‌اند.");
  return row;
}

const issuedOnOf = (t: Tournament, now: Date) => todayIso(t.publishedAt ?? now);

export async function issueTournamentCertificate(
  ex: Executor,
  input: { userId: string; entryId: string; holderName: string; showPublic: boolean },
  now = new Date(),
): Promise<TournamentCertificate> {
  const row = await winnerRow(ex, input.entryId);
  if (row.e.userId !== input.userId) throw new DomainError("شرکت‌کننده پیدا نشد.");
  if (row.e.certificateNumber) throw new DomainError("گواهی شما قبلاً صادر شده است؛ برای اصلاح نام با پشتیبانی تماس بگیرید.");
  const holderName = parseHolderName(input.holderName);
  const [e] = await ex
    .update(tournamentEntries)
    .set({
      certificateName: holderName,
      certificateIssuedOn: issuedOnOf(row.t, now),
      certificateNumber: tournamentCertificateNumber(row.t, row.e),
      certificatePublic: input.showPublic,
      certificateVersion: 1,
    })
    .where(and(eq(tournamentEntries.id, row.e.id), eq(tournamentEntries.certificateVersion, 0)))
    .returning();
  if (!e) throw new DomainError("گواهی شما قبلاً صادر شده است.");
  await logActivity(ex, {
    actorId: input.userId,
    action: "tournament.certificate",
    entityType: "tournament",
    entityId: row.t.id,
    summary: `گواهی برنده ${row.name} در تورنومنت «${row.t.name}» (رتبه ${e.rank}) به نام ${holderName} صادر شد`,
  });
  return toCertificate(e, row.t)!;
}

export async function setTournamentCertificatePublic(ex: Executor, input: { userId: string; entryId: string; showPublic: boolean }) {
  const [e] = await ex.select().from(tournamentEntries).where(eq(tournamentEntries.id, input.entryId)).limit(1);
  if (!e || e.userId !== input.userId || !e.certificateNumber) throw new DomainError("گواهی پیدا نشد.");
  await ex.update(tournamentEntries).set({ certificatePublic: input.showPublic }).where(eq(tournamentEntries.id, e.id));
}

export async function adminSetTournamentCertificate(ex: Executor, input: { entryId: string; holderName: string; adminId: string }, now = new Date()) {
  const row = await winnerRow(ex, input.entryId);
  const holderName = parseHolderName(input.holderName);
  await ex
    .update(tournamentEntries)
    .set({
      certificateName: holderName,
      certificateIssuedOn: row.e.certificateIssuedOn ?? issuedOnOf(row.t, now),
      certificateNumber: row.e.certificateNumber ?? tournamentCertificateNumber(row.t, row.e),
      certificateVersion: row.e.certificateVersion + 1,
    })
    .where(eq(tournamentEntries.id, row.e.id));
  await logActivity(ex, {
    actorId: input.adminId,
    action: "tournament.certificate_corrected",
    entityType: "tournament",
    entityId: row.t.id,
    summary: `نام روی گواهی برنده ${row.name} در تورنومنت «${row.t.name}» ${row.e.certificateNumber ? "اصلاح" : "ثبت"} شد: ${holderName}`,
  });
}

export type HallOfFameWinner = {
  entryId: string;
  userId: string;
  name: string;
  rank: number;
  prizeCents: number;
  perk: string | null;
  jackpot: boolean;
  certificate: { version: number; number: string } | null;
};

export type HallOfFameTournament = {
  id: string;
  name: string;
  endsAt: Date;
  publishedAt: Date | null;
  winners: HallOfFameWinner[];
};

export async function hallOfFame(ex: Executor, opts: { limit?: number } = {}): Promise<HallOfFameTournament[]> {
  const list = await ex
    .select()
    .from(tournaments)
    .where(eq(tournaments.status, "published"))
    .orderBy(desc(tournaments.endsAt))
    .limit(opts.limit ?? 1000);
  if (!list.length) return [];
  const rows = await ex
    .select({ e: tournamentEntries, name: users.name })
    .from(tournamentEntries)
    .innerJoin(users, eq(users.id, tournamentEntries.userId))
    .where(
      and(
        inArray(
          tournamentEntries.tournamentId,
          list.map((t) => t.id),
        ),
        isNotNull(tournamentEntries.rank),
        or(gt(tournamentEntries.prizeCents, 0), isNotNull(tournamentEntries.perk)),
      ),
    )
    .orderBy(tournamentEntries.rank);
  return list.map((t) => ({
    id: t.id,
    name: t.name,
    endsAt: t.endsAt,
    publishedAt: t.publishedAt,
    winners: rows
      .filter((r) => r.e.tournamentId === t.id && isWinner(r.e))
      .map(({ e, name }) => ({
        entryId: e.id,
        userId: e.userId,
        name,
        rank: e.rank!,
        prizeCents: e.prizeCents ?? 0,
        perk: e.perk,
        jackpot: wonJackpot(e),
        certificate: e.certificateNumber && e.certificatePublic ? { version: e.certificateVersion, number: e.certificateNumber } : null,
      })),
  }));
}
