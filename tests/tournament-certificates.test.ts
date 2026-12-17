import { describe, expect, it, vi } from "vitest";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { orders, tournamentEntries, tournaments, users } from "@/server/db/schema";
import {
  adminSetTournamentCertificate,
  getTournamentCertificate,
  hallOfFame,
  issueTournamentCertificate,
  ordinalEn,
  setTournamentCertificatePublic,
  tournamentCertificateNumber,
  tournamentCertificateText,
} from "@/server/services/tournament-certificates";
import { renderTournamentCertificate } from "@/server/certificates/render";
import { GET as certificateImage } from "@/app/api/tournament-certificates/[entryId]/route";

vi.mock("@/server/auth/session", () => ({ getCurrentUser: async () => null }));

let seq = 0;
async function user(name = "سارا محمدی") {
  seq++;
  const [u] = await db.insert(users).values({ name, email: `tj-cert${seq}@test.ir`, passwordHash: "x" }).returning();
  return u;
}

async function published(places: { rank: number | null; prizeCents?: number; perk?: string | null }[], status: "published" | "finalized" = "published") {
  const ends = new Date(Date.UTC(2026, 10, 20, 20, 30));
  const [t] = await db
    .insert(tournaments)
    .values({
      name: "Trade Jackpot آبان",
      startsAt: new Date(+ends - 30 * 86_400_000),
      endsAt: ends,
      startingBalance: 10_000,
      leverage: "1:100",
      status,
      publishedAt: status === "published" ? new Date(Date.UTC(2026, 10, 22, 8)) : null,
      rules: "{}",
    })
    .returning();
  const entries = [];
  for (const p of places) {
    const u = await user();
    const [o] = await db.insert(orders).values({ userId: u.id, planId: "tournament-plan", amountCents: 0, listPriceCents: 0, paymentMethod: "free", termsVersion: "t", termsAcceptedAt: new Date(), rulesSnapshot: "{}" }).returning();
    const [e] = await db
      .insert(tournamentEntries)
      .values({ tournamentId: t.id, userId: u.id, orderId: o.id, status: "active", rank: p.rank, prizeCents: p.prizeCents ?? 0, perk: p.perk ?? null })
      .returning();
    entries.push(e);
  }
  return { t, entries };
}

describe("Trade Jackpot winners' certificates", async () => {
  const { ensureTournamentPlan } = await import("@/server/services/tournament-accounts");
  await ensureTournamentPlan(db);

  it("words the certificate for the Jackpot winner and the places after", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinalEn)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd"]);
    const base = { holderName: "Sara Mohammadi", issuedOn: "2026-11-22", number: "GC-TJ-2611-01ABCD", period: "November 2026" };
    const jackpot = tournamentCertificateText({ ...base, rank: 1, jackpot: true, prizeCents: 5_030_00 });
    expect(jackpot).toMatchObject({ place: "1st Place · Jackpot Winner", prizeLabel: "Jackpot", prize: "$5,030", date: "22 November 2026" });
    expect(jackpot.body).toMatch(/won the Jackpot .* November 2026/);
    const second = tournamentCertificateText({ ...base, rank: 2, jackpot: false, prizeCents: 418_50 });
    expect(second).toMatchObject({ place: "2nd Place", prizeLabel: "Prize", prize: "$418.50" });
    expect(second.body).toMatch(/finished in 2nd place/);
    expect(tournamentCertificateText({ ...base, rank: 4, jackpot: false, prizeCents: 0 }).prize).toBe("");
    expect(tournamentCertificateNumber({ endsAt: new Date(Date.UTC(2026, 10, 20)) }, { id: "ab12cd34-0000", rank: 1 })).toBe("GC-TJ-2611-01AB12");
  });

  it("lets a winner issue theirs once the results are out, in English, once", async () => {
    const { t, entries } = await published([{ rank: 1, prizeCents: 5_030_00 }, { rank: 2, prizeCents: 0, perk: "یک چالش رایگان" }, { rank: 3, prizeCents: 0 }]);
    const [champ, second, third] = entries;
    const issue = (e: typeof champ, holderName = "Sara Mohammadi", userId = e.userId) =>
      issueTournamentCertificate(db, { userId, entryId: e.id, holderName, showPublic: true }, new Date(Date.UTC(2026, 11, 1)));

    await expect(issue(third)).rejects.toThrow(/جایزه گرفته‌اند/);
    await expect(issue(champ, "Sara", second.userId)).rejects.toThrow(/پیدا نشد/);
    await expect(issue(champ, "سارا محمدی")).rejects.toThrow(/انگلیسی/);
    const cert = await issue(champ, "  Sara   Mohammadi ");
    expect(cert).toMatchObject({ holderName: "Sara Mohammadi", rank: 1, jackpot: true, prizeCents: 5_030_00, period: "November 2026", public: true, version: 1 });
    expect(cert.issuedOn).toBe("2026-11-22");
    expect(cert.number).toMatch(/^GC-TJ-2611-01[0-9A-F]{4}$/);
    await expect(issue(champ, "Someone Else")).rejects.toThrow(/قبلاً صادر شده/);
    expect(await issue(second, "Ali Rezaei")).toMatchObject({ rank: 2, jackpot: false, prizeCents: 0 });
    expect((await getTournamentCertificate(db, third.id))).toBeNull();

    await adminSetTournamentCertificate(db, { entryId: champ.id, holderName: "Sarah Mohammadi", adminId: second.userId });
    expect(await getTournamentCertificate(db, champ.id)).toMatchObject({ holderName: "Sarah Mohammadi", version: 2, number: cert.number });

    await setTournamentCertificatePublic(db, { userId: second.userId, entryId: second.id, showPublic: false });
    const hall = (await hallOfFame(db)).find((x) => x.id === t.id)!;
    expect(hall.winners.map((w) => [w.rank, w.jackpot, Boolean(w.certificate)])).toEqual([
      [1, true, true],
      [2, false, false],
    ]);
  });

  it("waits for the results, and shows a certificate to others only when its winner lets it", async () => {
    const { entries } = await published([{ rank: 1, prizeCents: 100_00 }], "finalized");
    await expect(issueTournamentCertificate(db, { userId: entries[0].userId, entryId: entries[0].id, holderName: "Ali Rezaei", showPublic: false })).rejects.toThrow(/اعلام نتایج/);

    const { entries: [e] } = await published([{ rank: 2, prizeCents: 200_00 }]);
    await issueTournamentCertificate(db, { userId: e.userId, entryId: e.id, holderName: "Ali Rezaei", showPublic: false });
    const get = (q = "") => certificateImage(new Request(`http://site/api/tournament-certificates/${e.id}${q}`), { params: Promise.resolve({ entryId: e.id }) });
    expect((await get()).status).toBe(404);
    await setTournamentCertificatePublic(db, { userId: e.userId, entryId: e.id, showPublic: true });
    const res = await get("?size=thumb");
    expect(res.status).toBe(200);
    const png = Buffer.from(await res.arrayBuffer());
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([800, 566]);
  }, 60_000);

  it("draws the certificate at screen and print size", async () => {
    const { entries } = await published([{ rank: 1, prizeCents: 5_030_00 }]);
    await issueTournamentCertificate(db, { userId: entries[0].userId, entryId: entries[0].id, holderName: "Sara Mohammadi", showPublic: true });
    const cert = (await getTournamentCertificate(db, entries[0].id))!;
    const png = await renderTournamentCertificate(cert, 1);
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1600, 1131]);
    const big = await renderTournamentCertificate(cert, 2);
    expect([big.readUInt32BE(16), big.readUInt32BE(20)]).toEqual([3200, 2262]);
    if (process.env.CERT_PREVIEW) await writeFile(path.resolve(process.env.CERT_PREVIEW), png);
    expect((await db.select().from(tournamentEntries).where(eq(tournamentEntries.id, entries[0].id)))[0].certificateVersion).toBe(1);
  }, 60_000);
});
