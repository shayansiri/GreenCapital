import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { fraudAlerts, orders, plans, positions, tickets, tradingAccounts, users } from "@/server/db/schema";
import { purchaseChallenge } from "@/server/services/orders";
import { recordLogin } from "@/server/services/logins";
import { detectFraud, listFraudAlerts, looksScripted, riskScores, runFraudScan, setFraudAlertStatus, userDevices } from "@/server/services/fraud";
import { profilesOf, saveDeviceProfile } from "@/server/services/device-profiles";
import { sanitizeProfile } from "@/lib/device-profile";
import type { Quote } from "@/lib/trading/math";
import type { Feed } from "@/server/trading/feeds/types";
import { MarketHub } from "@/server/trading/market";
import { TradingEngine } from "@/server/trading/engine";

const T0 = Date.UTC(2026, 10, 2, 9);
const DEV = { a: "aaaaaaaa-1111-2222-3333-444444444444", b: "bbbbbbbb-1111-2222-3333-444444444444", c: "cccccccc-1111-2222-3333-444444444444", d: "dddddddd-1111-2222-3333-444444444444" };
const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";

let n = 0;
async function trader(name: string, phone: string | null = null) {
  n++;
  const [u] = await db.insert(users).values({ name, email: `fraud${n}@test.ir`, passwordHash: "x", phone }).returning();
  return u;
}

async function accountOf(userId: string, planId: string, login: string) {
  const { account, order } = await purchaseChallenge(db, { userId, planId, acceptTerms: true, paymentMethod: "rial_gateway" });
  await db.update(tradingAccounts).set({ status: "active", login, balanceCents: 10_000_00 }).where(eq(tradingAccounts.id, account.id));
  return { accountId: account.id, orderId: order.id };
}

type P = { symbol?: string; side?: "buy" | "sell"; volume?: number; at: number; hold?: number; net?: number; device?: string | null; fp?: string | null; ip?: string | null; ua?: string | null; fromOrder?: string };
async function trade(accountId: string, p: P) {
  await db.insert(positions).values({
    accountId,
    symbol: p.symbol ?? "EURUSD",
    side: p.side ?? "buy",
    volume: p.volume ?? 1,
    openPrice: 1.1,
    openTime: new Date(p.at),
    status: "closed",
    closePrice: 1.101,
    closeTime: new Date(p.at + (p.hold ?? 600_000)),
    closeReason: "manual",
    profitCents: p.net ?? 1_000,
    commissionCents: 0,
    fromOrderId: p.fromOrder ?? null,
    openIp: p.ip ?? null,
    openUserAgent: p.ua === undefined ? BROWSER : p.ua,
    openDeviceId: p.device ?? null,
    openFingerprint: p.fp ?? null,
  });
}

describe("fraud detection", async () => {
  const [plan] = await db
    .insert(plans)
    .values({ name: "چالش ۱۰ هزار", accountSize: 10_000, priceCents: 8_900, phase1Target: 8, phase2Target: 5, maxDailyLoss: 5, maxTotalLoss: 10, minTradingDays: 0, leverage: "1:100", profitSplit: 80 })
    .returning();
  const [admin] = await db.insert(users).values({ name: "ادمین", email: "fraud-admin@test.ir", passwordHash: "x", role: "admin" }).returning();
  const A = await trader("علی", "09120000001");
  const B = await trader("بهرام", "09120000002");
  const C = await trader("کاوه", "09121112233");
  const D = await trader("داریوش", "+98 912 111 2233");
  const a = await accountOf(A.id, plan.id, "70000001");
  const b = await accountOf(B.id, plan.id, "70000002");
  const c = await accountOf(C.id, plan.id, "70000003");
  const d = await accountOf(D.id, plan.id, "70000004");

  await recordLogin(db, { userId: A.id, kind: "site", ip: "5.5.5.5", userAgent: BROWSER, deviceId: DEV.a, fingerprint: "f0f0f0f0f0f0f0f0a1" });
  await recordLogin(db, { userId: B.id, kind: "site", ip: "5.5.5.5", userAgent: BROWSER, deviceId: DEV.a, fingerprint: "f0f0f0f0f0f0f0f0a1" });
  await recordLogin(db, { userId: C.id, kind: "site", ip: "6.6.6.6", userAgent: BROWSER, deviceId: DEV.c, fingerprint: "ccccccccccccccccc1" });
  await recordLogin(db, { userId: D.id, kind: "site", ip: "7.7.7.7", userAgent: BROWSER, deviceId: DEV.d, fingerprint: "ccccccccccccccccc1" });

  await db.update(orders).set({ gatewayCard: "6037-99**-****-1234" }).where(eq(orders.id, a.orderId));
  await db.update(orders).set({ gatewayCard: "6037-99**-****-1234" }).where(eq(orders.id, c.orderId));
  for (const [user, acc, address, number] of [[B, b, "TQ1234567890abcdefghijklmnop", 501], [D, d, " tq1234567890ABCDEFGHIJKLMNOP ", 502]] as const) {
    await db.insert(tickets).values({ number, userId: user.id, accountId: acc.accountId, type: "withdrawal", subject: "برداشت", amountCents: 100_00, payoutMethod: "usdt_trc20", payoutAddress: address });
  }

  await trade(a.accountId, { side: "buy", volume: 1, at: T0, device: DEV.a, ip: "5.5.5.5" });
  await trade(b.accountId, { side: "sell", volume: 1.1, at: T0 + 20_000, device: DEV.a, ip: "5.5.5.5" });
  await trade(a.accountId, { side: "sell", volume: 2, at: T0 + 3_600_000, device: DEV.a, ip: "5.5.5.5" });
  await trade(b.accountId, { side: "buy", volume: 2, at: T0 + 3_600_000 + 5_000, device: DEV.a, ip: "5.5.5.5" });
  await recordLogin(db, { userId: C.id, kind: "site", ip: "9.9.9.9", userAgent: BROWSER, deviceId: "zzzzzzzz-1111-2222-3333-444444444444", fingerprint: null });
  for (let i = 0; i < 3; i++) await trade(a.accountId, { symbol: "XAUUSD", at: T0 + 7_200_000 + i * 900_000, device: "zzzzzzzz-1111-2222-3333-444444444444", ip: "9.9.9.9" });
  await trade(c.accountId, { symbol: "NAS100", at: T0, net: 900_000, device: DEV.c, ip: "6.6.6.6" });
  await trade(c.accountId, { symbol: "NAS100", at: T0 + 86_400_000, net: 50_000, device: DEV.c, ip: "6.6.6.6" });
  await trade(c.accountId, { symbol: "NAS100", at: T0 + 2 * 86_400_000, net: 50_000, device: DEV.c, ip: "6.6.6.6" });
  for (let i = 0; i < 6; i++) await trade(d.accountId, { symbol: "GBPUSD", at: T0 + i * 600_000 + 123_000, hold: 5_000, net: i === 0 ? -200 : 3_000, device: DEV.d, ip: "7.7.7.7" });
  await trade(b.accountId, { symbol: "USDJPY", at: T0 + 9_000_000, ua: "python-requests/2.31.0" });
  const F = await trader("فرهاد");
  const G = await trader("گلاره");
  await recordLogin(db, { userId: F.id, kind: "site", ip: "8.8.4.4", userAgent: BROWSER, deviceId: "ffffffff-1111-2222-3333-444444444444", fingerprint: "f1f1f1f1f1f1f1f1f1", hardwareId: "4a4a4a4a4a4a4a4a4a" });
  await recordLogin(db, { userId: G.id, kind: "site", ip: "8.8.4.4", userAgent: BROWSER, deviceId: "99999999-1111-2222-3333-444444444444", fingerprint: "f2f2f2f2f2f2f2f2f2", hardwareId: "4a4a4a4a4a4a4a4a4a" });
  await saveDeviceProfile(db, { fingerprint: "a7a7a7a7a7a7a7a7a7", hardware: "4b4b4b4b4b4b4b4b4b", profile: { gpu: "Google · SwiftShader", webdriver: true, cores: 8 }, ip: "7.7.7.7" });
  await saveDeviceProfile(db, { fingerprint: "f0f0f0f0f0f0f0f0a1", hardware: null, profile: { platform: "Win32", battery: true }, ip: "5.5.5.5" });
  await trade(d.accountId, { symbol: "EURUSD", at: T0 + 20_000_000, device: DEV.d, fp: "a7a7a7a7a7a7a7a7a7", ip: "7.7.7.7" });

  it("finds each kind of fraud with its evidence", async () => {
    const found = await detectFraud(db);
    const of = (kind: string) => found.filter((f) => f.kind === kind);

    const device = of("shared_device").find((f) => f.key === `shared_device:${DEV.a}`)!;
    expect(device).toMatchObject({ severity: "high" });
    expect(device.userIds.sort()).toEqual([A.id, B.id].sort());
    expect((device.evidence.users as { kinds: string[] }[]).map((u) => u.kinds)).toEqual([["laptop"], ["laptop"]]);
    const fp = of("shared_fingerprint").find((f) => f.key === "shared_fingerprint:ccccccccccccccccc1")!;
    expect((fp.evidence.users as { kinds: string[] }[]).every((u) => u.kinds.includes("computer"))).toBe(true);
    expect(of("shared_device").some((f) => f.userIds.includes(A.id) && f.userIds.includes(C.id))).toBe(true);

    expect(of("shared_ip").find((f) => f.key === "shared_ip:5.5.5.5")).toMatchObject({ severity: "medium" });
    expect(of("shared_fingerprint").find((f) => f.key === "shared_fingerprint:ccccccccccccccccc1")).toMatchObject({ severity: "low" });
    expect(of("shared_fingerprint").some((f) => f.key === "shared_fingerprint:f0f0f0f0f0f0f0f0a1")).toBe(false);
    const hw = of("shared_hardware").find((f) => f.key === "shared_hardware:4a4a4a4a4a4a4a4a4a")!;
    expect(hw).toMatchObject({ severity: "high", evidence: expect.objectContaining({ commonIps: ["8.8.4.4"] }) });
    expect(of("shared_phone")[0].userIds.sort()).toEqual([C.id, D.id].sort());
    expect(of("shared_card")[0]).toMatchObject({ severity: "high" });
    expect(of("shared_card")[0].userIds.sort()).toEqual([A.id, C.id].sort());
    expect(of("shared_payout")[0].userIds.sort()).toEqual([B.id, D.id].sort());

    const hedge = of("hedging")[0];
    expect(hedge).toMatchObject({ severity: "high" });
    expect(hedge.accountIds.sort()).toEqual([a.accountId, b.accountId].sort());
    expect((hedge.evidence.matches as unknown[]).length).toBe(2);

    const passing = of("account_passing").find((f) => f.accountIds[0] === a.accountId)!;
    expect(passing).toMatchObject({ severity: "high" });
    expect(passing.userIds).toContain(C.id);
    expect(passing.evidence).toMatchObject({ foreign: 3, total: 5 });

    expect(of("profit_concentration").find((f) => f.accountIds[0] === c.accountId)).toMatchObject({ severity: "high" });
    expect(of("short_trades").find((f) => f.accountIds[0] === d.accountId)).toMatchObject({ severity: "medium", evidence: expect.objectContaining({ count: 6 }) });
    expect(of("bot").find((f) => f.accountIds[0] === b.accountId)).toMatchObject({ severity: "high", evidence: expect.objectContaining({ scripted: 1 }) });
    expect(of("bot").find((f) => f.accountIds[0] === d.accountId)).toMatchObject({ severity: "high", evidence: expect.objectContaining({ automated: 1 }) });
    expect(of("account_passing").some((f) => f.accountIds[0] === d.accountId)).toBe(false);
  });

  it("keeps one alert per finding, and brings a closed one back when it gets worse", async () => {
    const first = await runFraudScan(db, new Date(T0 + 10 * 86_400_000));
    expect(first.added).toBe(first.found);
    const again = await runFraudScan(db, new Date(T0 + 11 * 86_400_000));
    expect(again).toMatchObject({ added: 0, reopened: 0 });

    const [ip] = await db.select().from(fraudAlerts).where(eq(fraudAlerts.key, "shared_ip:5.5.5.5"));
    await setFraudAlertStatus(db, { alertId: ip.id, status: "dismissed", note: "یک خانواده", adminId: admin.id });
    expect(await listFraudAlerts(db, { status: "open", userId: A.id })).not.toContainEqual(expect.objectContaining({ id: ip.id }));
    const E = await trader("الهام");
    await recordLogin(db, { userId: E.id, kind: "site", ip: "5.5.5.5", userAgent: BROWSER });
    const third = await runFraudScan(db, new Date(T0 + 12 * 86_400_000));
    expect(third.reopened).toBeGreaterThanOrEqual(1);
    const [back] = await db.select().from(fraudAlerts).where(eq(fraudAlerts.id, ip.id));
    expect(back).toMatchObject({ status: "new", note: "یک خانواده" });

    const alerts = await listFraudAlerts(db, { userId: A.id });
    expect(alerts.length).toBeGreaterThan(3);
    expect(alerts[0].users.length).toBeGreaterThan(0);
    const risk = await riskScores(db, [A.id, E.id]);
    expect(risk.get(A.id)!.score).toBe(100);
    expect(risk.get(A.id)!.high).toBeGreaterThan(0);

    const devices = await userDevices(db, A.id);
    expect(devices.find((x) => x.deviceId === DEV.a)).toMatchObject({ logins: 1, sameDeviceUsers: 1 });
  });

  it("keeps what each fingerprint's device looks like, only known fields", async () => {
    expect(sanitizeProfile({ gpu: " NVIDIA ", cores: 8, webdriver: false, fonts: ["Tahoma", 3, "B Nazanin"], evil: "<script>", screen: "x".repeat(500) })).toEqual({
      gpu: "NVIDIA",
      cores: 8,
      webdriver: false,
      fonts: ["Tahoma", "B Nazanin"],
      screen: "x".repeat(200),
    });
    expect(sanitizeProfile("nope")).toBeNull();
    expect(await saveDeviceProfile(db, { fingerprint: "not-hex", hardware: null, profile: { gpu: "x" }, ip: null })).toBe(false);
    expect(await saveDeviceProfile(db, { fingerprint: "b0b0b0b0b0b0b0b0b0", hardware: "c0c0c0c0c0c0c0c0c0", profile: { gpu: "Apple GPU", cores: 6, webdriver: true }, ip: "1.1.1.1" })).toBe(true);
    await saveDeviceProfile(db, { fingerprint: "b0b0b0b0b0b0b0b0b0", hardware: "c0c0c0c0c0c0c0c0c0", profile: { gpu: "Apple GPU", cores: 6, webdriver: false }, ip: "1.1.1.2" });
    const got = (await profilesOf(db, ["b0b0b0b0b0b0b0b0b0"])).get("b0b0b0b0b0b0b0b0b0")!;
    expect(got).toMatchObject({ hardwareId: "c0c0c0c0c0c0c0c0c0", webdriver: true, profile: { gpu: "Apple GPU", cores: 6 } });
    await saveDeviceProfile(db, { fingerprint: "b1b1b1b1b1b1b1b1b1", hardware: null, profile: { platform: "Win32", battery: true }, ip: null });
    await saveDeviceProfile(db, { fingerprint: "b1b1b1b1b1b1b1b1b1", hardware: null, profile: { platform: "Win32" }, ip: null });
    expect((await profilesOf(db, ["b1b1b1b1b1b1b1b1b1"])).get("b1b1b1b1b1b1b1b1b1")!.profile.battery).toBe(true);
  });

  it("tells a browser from a script", () => {
    expect(looksScripted(BROWSER)).toBe(false);
    expect(looksScripted("curl/8.5.0")).toBe(true);
    expect(looksScripted("python-requests/2.31")).toBe(true);
    expect(looksScripted(null)).toBe(false);
  });
});

describe("device of each trade", () => {
  const quietFeed = (): Feed => ({
    id: "dukascopy",
    live: true,
    supports: () => true,
    setSymbols: () => {},
    onQuote: () => {},
    history: async () => [],
    status: () => ({ id: "dukascopy", connected: true, lastTickAt: null, error: null }),
    stop: () => {},
  });
  let clock = Date.UTC(2026, 9, 7, 10);
  let hub: MarketHub;
  let engine: TradingEngine;
  beforeEach(() => {
    clock = Date.UTC(2026, 9, 7, 10);
    hub = new MarketHub({ feed: "live", feeds: [quietFeed()] });
    engine = new TradingEngine(hub, db, () => clock);
    hub.onQuoteListener((q) => (engine as unknown as { onQuote: (q: Quote) => void }).onQuote(q));
  });

  it("keeps where a position was opened and closed from", async () => {
    const [u] = await db.insert(users).values({ name: "معامله‌گر", email: "fraud-engine@test.ir", passwordHash: "x" }).returning();
    const [p] = await db
      .insert(plans)
      .values({ name: "چالش", accountSize: 10_000, priceCents: 8_900, phase1Target: 8, phase2Target: 5, maxDailyLoss: 5, maxTotalLoss: 10, minTradingDays: 0, leverage: "1:100", profitSplit: 80 })
      .returning();
    const { account } = await purchaseChallenge(db, { userId: u.id, planId: p.id, acceptTerms: true, paymentMethod: "rial_gateway" });
    await db.update(tradingAccounts).set({ status: "active", login: "71000001" }).where(eq(tradingAccounts.id, account.id));
    hub.push({ symbol: "EURUSD", bid: 1.1, ask: 1.1001, time: clock });
    const opener = { ip: "1.2.3.4", userAgent: BROWSER, deviceId: DEV.a, fingerprint: "abababababababab01" };
    const pos = await engine.placeMarket(account.id, { symbol: "EURUSD", side: "buy", volume: 1, sl: null, tp: null }, opener);
    const closer = { ip: "4.3.2.1", userAgent: BROWSER, deviceId: DEV.b, fingerprint: "cdcdcdcdcdcdcdcd01" };
    const part = await engine.closePosition(account.id, pos.id, 0.5, closer);
    await engine.closePosition(account.id, pos.id, undefined, closer);
    await engine.flush();
    const rows = await db.select().from(positions).where(eq(positions.accountId, account.id));
    expect(rows).toHaveLength(2);
    for (const r of rows) {
      expect(r).toMatchObject({ openIp: "1.2.3.4", openDeviceId: DEV.a, openFingerprint: "abababababababab01", closeIp: "4.3.2.1", closeDeviceId: DEV.b, closeFingerprint: "cdcdcdcdcdcdcdcd01" });
    }
    expect(rows.some((r) => r.id === part.id)).toBe(true);
  });
});
