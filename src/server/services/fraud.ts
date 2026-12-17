import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import type { Executor } from "@/server/db";
import {
  deviceProfiles,
  fraudAlertUsers,
  fraudAlerts,
  loginEvents,
  orders,
  positions,
  siteSettings,
  tickets,
  tradingAccounts,
  users,
  type FraudKind,
  type FraudSeverity,
  type FraudStatus,
} from "@/server/db/schema";
import { FRAUD } from "@/config/fraud";
import { browserLabel, deviceKind, shortDevice, type DeviceKind } from "@/lib/device";
import type { DeviceProfile } from "@/lib/device-profile";
import { DEMO_USER_ID } from "./demo";
import { logActivity } from "./activity";
import { profilesOf } from "./device-profiles";


export type Finding = {
  kind: FraudKind;
  severity: FraudSeverity;
  key: string;
  title: string;
  userIds: string[];
  accountIds: string[];
  evidence: Record<string, unknown>;
};

const RANK: Record<FraudSeverity, number> = { low: 0, medium: 1, high: 2 };

export const FRAUD_KIND_LABEL: Record<FraudKind, string> = {
  shared_device: "دستگاه مشترک",
  shared_fingerprint: "اثر انگشت دستگاه مشترک",
  shared_hardware: "سخت‌افزار مشترک",
  shared_ip: "IP مشترک",
  shared_phone: "شماره موبایل مشترک",
  shared_card: "کارت بانکی مشترک",
  shared_payout: "مقصد برداشت مشترک",
  hedging: "هج متقابل بین حساب‌ها",
  account_passing: "معامله توسط شخص دیگر",
  profit_concentration: "تمرکز سود در چند معامله",
  short_trades: "معاملات خیلی کوتاه",
  bot: "ربات یا اسکریپت",
};

export const FRAUD_SEVERITY_LABEL: Record<FraudSeverity, string> = { low: "کم", medium: "متوسط", high: "زیاد" };
export const FRAUD_STATUS_LABEL: Record<FraudStatus, string> = { new: "جدید", confirmed: "تقلب تأیید شد", dismissed: "هشدار اشتباه" };

const faNum = (n: number) => n.toLocaleString("fa-IR");
const pct = (x: number) => `${faNum(Math.round(x * 100))}٪`;


type Seen = { userId: string; at: number };
type Pos = {
  id: string;
  accountId: string;
  userId: string;
  symbol: string;
  side: "buy" | "sell";
  volume: number;
  openTime: number;
  closeTime: number | null;
  status: "open" | "closed";
  net: number | null;
  fromOrder: boolean;
  ip: string | null;
  userAgent: string | null;
  deviceId: string | null;
  fingerprint: string | null;
  hardwareId: string | null;
};
type Acc = { id: string; userId: string; login: string | null; phase: string; status: string; startingBalance: number };

async function loadData(ex: Executor) {
  const accounts: Acc[] = await ex
    .select({
      id: tradingAccounts.id,
      userId: tradingAccounts.userId,
      login: tradingAccounts.login,
      phase: tradingAccounts.phase,
      status: tradingAccounts.status,
      startingBalance: tradingAccounts.startingBalance,
    })
    .from(tradingAccounts)
    .where(ne(tradingAccounts.phase, "demo"));
  const accById = new Map(accounts.map((a) => [a.id, a]));
  const posRows = await ex
    .select({
      id: positions.id,
      accountId: positions.accountId,
      symbol: positions.symbol,
      side: positions.side,
      volume: positions.volume,
      openTime: positions.openTime,
      closeTime: positions.closeTime,
      status: positions.status,
      profitCents: positions.profitCents,
      commissionCents: positions.commissionCents,
      fromOrderId: positions.fromOrderId,
      ip: positions.openIp,
      userAgent: positions.openUserAgent,
      deviceId: positions.openDeviceId,
      fingerprint: positions.openFingerprint,
      hardwareId: positions.openHardwareId,
    })
    .from(positions);
  const pos: Pos[] = [];
  for (const p of posRows) {
    const a = accById.get(p.accountId);
    if (!a) continue;
    pos.push({
      id: p.id,
      accountId: p.accountId,
      userId: a.userId,
      symbol: p.symbol,
      side: p.side,
      volume: p.volume,
      openTime: +p.openTime,
      closeTime: p.closeTime ? +p.closeTime : null,
      status: p.status,
      net: p.profitCents === null ? null : p.profitCents - p.commissionCents,
      fromOrder: Boolean(p.fromOrderId),
      ip: p.ip,
      userAgent: p.userAgent,
      deviceId: p.deviceId,
      fingerprint: p.fingerprint,
      hardwareId: p.hardwareId,
    });
  }
  const logins = (
    await ex
      .select({
        userId: loginEvents.userId,
        kind: loginEvents.kind,
        accountId: loginEvents.accountId,
        ip: loginEvents.ip,
        userAgent: loginEvents.userAgent,
        deviceId: loginEvents.deviceId,
        fingerprint: loginEvents.fingerprint,
        hardwareId: loginEvents.hardwareId,
        at: loginEvents.createdAt,
      })
      .from(loginEvents)
  ).filter((l) => l.userId !== DEMO_USER_ID);
  const people = await ex
    .select({ id: users.id, name: users.name, email: users.email, phone: users.phone })
    .from(users)
    .where(ne(users.id, DEMO_USER_ID));
  const paid = await ex
    .select({ userId: orders.userId, card: orders.gatewayCard, at: orders.createdAt })
    .from(orders)
    .where(and(eq(orders.status, "paid"), sql`${orders.gatewayCard} is not null`));
  const payouts = await ex
    .select({ userId: tickets.userId, number: tickets.number, address: tickets.payoutAddress, method: tickets.payoutMethod, at: tickets.createdAt })
    .from(tickets)
    .where(and(eq(tickets.type, "withdrawal"), sql`${tickets.payoutAddress} is not null`));
  const profiles = new Map<string, DeviceProfile>();
  const automated = new Set<string>();
  for (const r of await ex.select({ fingerprint: deviceProfiles.fingerprint, profile: deviceProfiles.profile, webdriver: deviceProfiles.webdriver }).from(deviceProfiles)) {
    if (r.webdriver) automated.add(r.fingerprint);
    try {
      profiles.set(r.fingerprint, JSON.parse(r.profile) as DeviceProfile);
    } catch {
    }
  }
  const kindOf = (x: { userAgent: string | null; fingerprint: string | null }) => deviceKind(x.userAgent, x.fingerprint ? profiles.get(x.fingerprint) : null);
  return { accounts, accById, pos, logins, people, paid, payouts, automated, kindOf };
}

type Data = Awaited<ReturnType<typeof loadData>>;

const isLoopback = (ip: string) => ip === "::1" || ip.startsWith("127.") || ip === "::ffff:127.0.0.1";

type UserSeen = { count: number; last: number; kinds: Set<DeviceKind> };

function collect(entries: { value: string | null | undefined; userId: string; at: number; kind?: DeviceKind }[]) {
  const out = new Map<string, Map<string, UserSeen>>();
  for (const e of entries) {
    if (!e.value) continue;
    const byUser = out.get(e.value) ?? new Map<string, UserSeen>();
    const u = byUser.get(e.userId) ?? { count: 0, last: 0, kinds: new Set<DeviceKind>() };
    u.count++;
    u.last = Math.max(u.last, e.at);
    if (e.kind && e.kind !== "unknown") u.kinds.add(e.kind);
    byUser.set(e.userId, u);
    out.set(e.value, byUser);
  }
  return out;
}

const kindsOf = (s: Set<DeviceKind>) => [...s].filter((k) => !(k === "computer" && s.has("laptop")));

const usersOf = (m: Map<string, UserSeen>) =>
  [...m.entries()].map(([userId, v]) => ({ userId, count: v.count, lastSeen: v.last, kinds: kindsOf(v.kinds) })).sort((a, b) => b.count - a.count);


function sharedIdentity(d: Data): { findings: Finding[]; links: Map<string, Map<string, string[]>> } {
  const findings: Finding[] = [];
  const links = new Map<string, Map<string, string[]>>();
  const link = (ids: string[], reason: string) => {
    for (const a of ids)
      for (const b of ids) {
        if (a === b) continue;
        const m = links.get(a) ?? new Map<string, string[]>();
        const r = m.get(b) ?? [];
        if (!r.includes(reason)) r.push(reason);
        m.set(b, r);
        links.set(a, m);
      }
  };
  const seen = (pick: (x: { ip: string | null; deviceId: string | null; fingerprint: string | null; hardwareId: string | null }) => string | null) => [
    ...d.logins.map((l) => ({ value: pick(l), userId: l.userId, at: +l.at, kind: d.kindOf(l) })),
    ...d.pos.map((p) => ({ value: pick(p), userId: p.userId, at: p.openTime, kind: d.kindOf(p) })),
  ];

  const byIp = collect(seen((x) => (x.ip && !isLoopback(x.ip) ? x.ip : null)));
  const ipsOf = new Map<string, Set<string>>();
  for (const [ip, m] of byIp) for (const u of m.keys()) (ipsOf.get(u) ?? ipsOf.set(u, new Set()).get(u)!).add(ip);

  for (const [device, m] of collect(seen((x) => x.deviceId))) {
    if (m.size < 2) continue;
    const list = usersOf(m);
    link(list.map((u) => u.userId), "دستگاه مشترک");
    findings.push({
      kind: "shared_device",
      severity: "high",
      key: `shared_device:${device}`,
      title: `${faNum(m.size)} کاربر از یک مرورگر و دستگاه (ID ${shortDevice(device)}) وارد شده یا معامله کرده‌اند`,
      userIds: list.map((u) => u.userId),
      accountIds: [],
      evidence: { device, users: list },
    });
  }

  const flagged = new Set<string>();
  const setKey = (ids: string[]) => [...ids].sort().join(",");
  for (const f of findings) flagged.add(setKey(f.userIds));

  const sameMachine = (kind: "shared_fingerprint" | "shared_hardware", values: ReturnType<typeof collect>) => {
    for (const [value, m] of values) {
      if (m.size < 2) continue;
      const list = usersOf(m);
      const ids = list.map((u) => u.userId);
      const commonIps = [...(ipsOf.get(ids[0]) ?? [])].filter((ip) => ids.slice(1).some((u) => ipsOf.get(u)?.has(ip)));
      const strong = commonIps.length > 0;
      if (strong) link(ids, kind === "shared_fingerprint" ? "اثر انگشت دستگاه و IP مشترک" : "سخت‌افزار و IP مشترک");
      if (flagged.has(setKey(ids))) continue;
      flagged.add(setKey(ids));
      const label = kind === "shared_fingerprint" ? `اثر انگشت FP ${shortDevice(value)}` : `سخت‌افزار HW ${shortDevice(value)}`;
      findings.push({
        kind,
        severity: strong ? "high" : "low",
        key: `${kind}:${value}`,
        title: strong
          ? `${faNum(m.size)} کاربر با یک دستگاه (${label}) و IP مشترک`
          : `${faNum(m.size)} کاربر با ${kind === "shared_fingerprint" ? "اثر انگشت دستگاه" : "سخت‌افزار"} یکسان (${label})؛ ممکن است فقط مدل دستگاهشان یکی باشد`,
        userIds: ids,
        accountIds: [],
        evidence: kind === "shared_fingerprint" ? { fingerprint: value, users: list, commonIps } : { hardware: value, users: list, commonIps },
      });
    }
  };
  sameMachine("shared_fingerprint", collect(seen((x) => x.fingerprint)));
  sameMachine("shared_hardware", collect(seen((x) => x.hardwareId)));

  for (const [ip, m] of byIp) {
    if (m.size < 2) continue;
    const list = usersOf(m);
    const few = m.size <= FRAUD.ipMaxUsersForMedium;
    if (few) link(list.map((u) => u.userId), "IP مشترک");
    findings.push({
      kind: "shared_ip",
      severity: few ? "medium" : "low",
      key: `shared_ip:${ip}`,
      title: few
        ? `${faNum(m.size)} کاربر از یک IP (${ip}) وارد شده یا معامله کرده‌اند`
        : `${faNum(m.size)} کاربر از یک IP (${ip})؛ احتمالاً IP مشترک اینترنت یا یک محل کار`,
      userIds: list.map((u) => u.userId),
      accountIds: [],
      evidence: { ip, users: list },
    });
  }

  const phones = collect(
    d.people.map((u) => {
      const digits = (u.phone ?? "").replace(/\D/g, "").replace(/^0098|^98/, "0");
      return { value: digits.length >= 10 ? digits.slice(-10) : null, userId: u.id, at: 0 };
    }),
  );
  for (const [phone, m] of phones) {
    if (m.size < 2) continue;
    const ids = [...m.keys()];
    link(ids, "شماره موبایل مشترک");
    findings.push({
      kind: "shared_phone",
      severity: "high",
      key: `shared_phone:${phone}`,
      title: `${faNum(m.size)} کاربر با یک شماره موبایل (۰${phone})`,
      userIds: ids,
      accountIds: [],
      evidence: { phone: `0${phone}` },
    });
  }
  return { findings, links };
}

function sharedCard(d: Data, link: (ids: string[], reason: string) => void): Finding[] {
  const out: Finding[] = [];
  for (const [card, m] of collect(d.paid.map((o) => ({ value: o.card?.replace(/\s/g, "") ?? null, userId: o.userId, at: +o.at })))) {
    if (m.size < 2) continue;
    const list = usersOf(m);
    link(list.map((u) => u.userId), "کارت بانکی مشترک");
    out.push({
      kind: "shared_card",
      severity: "high",
      key: `shared_card:${card}`,
      title: `${faNum(m.size)} کاربر با یک کارت بانکی (${card}) خرید کرده‌اند`,
      userIds: list.map((u) => u.userId),
      accountIds: [],
      evidence: { card, users: list },
    });
  }
  return out;
}

function sharedPayout(d: Data, link: (ids: string[], reason: string) => void): Finding[] {
  const out: Finding[] = [];
  const norm = (a: string) => a.replace(/[\s-]/g, "").toUpperCase();
  const tickets = new Map<string, { userId: string; number: number }[]>();
  for (const t of d.payouts) {
    if (!t.address) continue;
    const k = norm(t.address);
    (tickets.get(k) ?? tickets.set(k, []).get(k)!).push({ userId: t.userId, number: t.number });
  }
  for (const [address, m] of collect(d.payouts.map((t) => ({ value: t.address ? norm(t.address) : null, userId: t.userId, at: +t.at })))) {
    if (m.size < 2) continue;
    const list = usersOf(m);
    link(list.map((u) => u.userId), "مقصد برداشت مشترک");
    out.push({
      kind: "shared_payout",
      severity: "high",
      key: `shared_payout:${address}`,
      title: `برداشت ${faNum(m.size)} کاربر به یک کیف پول`,
      userIds: list.map((u) => u.userId),
      accountIds: [],
      evidence: { address, users: list, tickets: tickets.get(address) ?? [] },
    });
  }
  return out;
}

function hedging(d: Data, linked: (a: string, b: string) => boolean): Finding[] {
  const win = FRAUD.hedgeWindowSeconds * 1000;
  const pairs = new Map<string, { a: Pos; b: Pos }[]>();
  const bySymbol = new Map<string, Pos[]>();
  for (const p of d.pos) (bySymbol.get(p.symbol) ?? bySymbol.set(p.symbol, []).get(p.symbol)!).push(p);
  for (const list of bySymbol.values()) {
    list.sort((x, y) => x.openTime - y.openTime);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length && list[j].openTime - list[i].openTime <= win; j++) {
        const a = list[i], b = list[j];
        if (a.accountId === b.accountId || a.side === b.side) continue;
        const ratio = Math.max(a.volume, b.volume) / Math.min(a.volume, b.volume);
        if (ratio > FRAUD.hedgeVolumeRatio) continue;
        if (a.userId !== b.userId && !linked(a.userId, b.userId)) continue;
        const [x, y] = a.accountId < b.accountId ? [a, b] : [b, a];
        const key = `${x.accountId}:${y.accountId}`;
        (pairs.get(key) ?? pairs.set(key, []).get(key)!).push({ a: x, b: y });
      }
    }
  }
  const out: Finding[] = [];
  for (const [key, matches] of pairs) {
    if (matches.length < FRAUD.hedgeMinMatches) continue;
    const { a, b } = matches[0];
    const accA = d.accById.get(a.accountId)!, accB = d.accById.get(b.accountId)!;
    const sameUser = accA.userId === accB.userId;
    out.push({
      kind: "hedging",
      severity: matches.length >= 3 || !sameUser ? "high" : "medium",
      key: `hedging:${key}`,
      title: `${faNum(matches.length)} جفت معامله خلاف جهت هم و هم‌زمان بین حساب‌های ${accA.login ?? "—"} و ${accB.login ?? "—"}${sameUser ? " (یک کاربر)" : ""}`,
      userIds: [...new Set([accA.userId, accB.userId])],
      accountIds: [accA.id, accB.id],
      evidence: {
        accounts: [accA, accB].map((x) => ({ id: x.id, login: x.login, phase: x.phase, status: x.status })),
        matches: matches.slice(0, 30).map(({ a, b }) => ({
          symbol: a.symbol,
          gapSeconds: Math.round(Math.abs(b.openTime - a.openTime) / 1000),
          a: { login: accA.login, side: a.side, volume: a.volume, openTime: a.openTime, net: a.net },
          b: { login: accB.login, side: b.side, volume: b.volume, openTime: b.openTime, net: b.net },
        })),
      },
    });
  }
  return out;
}

function accountPassing(d: Data): Finding[] {
  const home = new Map<string, { devices: Set<string>; fps: Set<string>; ips: Set<string> }>();
  const otherUsers = new Map<string, Set<string>>();
  for (const l of d.logins) {
    if (l.kind === "platform" || l.kind === "platform_logout") continue;
    const h = home.get(l.userId) ?? { devices: new Set(), fps: new Set(), ips: new Set() };
    if (l.deviceId) h.devices.add(l.deviceId);
    if (l.fingerprint) h.fps.add(l.fingerprint);
    if (l.ip) h.ips.add(l.ip);
    home.set(l.userId, h);
    for (const v of [l.deviceId, l.fingerprint, l.ip]) if (v) (otherUsers.get(v) ?? otherUsers.set(v, new Set()).get(v)!).add(l.userId);
  }
  const byAccount = new Map<string, Pos[]>();
  for (const p of d.pos) (byAccount.get(p.accountId) ?? byAccount.set(p.accountId, []).get(p.accountId)!).push(p);
  const out: Finding[] = [];
  for (const [accountId, list] of byAccount) {
    const acc = d.accById.get(accountId)!;
    const h = home.get(acc.userId);
    if (!h || (!h.devices.size && !h.fps.size && !h.ips.size)) continue;
    const tagged = list.filter((p) => p.deviceId || p.fingerprint || p.ip);
    const foreign = tagged.filter(
      (p) => !(p.deviceId && h.devices.has(p.deviceId)) && !(p.fingerprint && h.fps.has(p.fingerprint)) && !(p.ip && h.ips.has(p.ip)),
    );
    if (foreign.length < FRAUD.passingMinTrades || foreign.length / tagged.length < FRAUD.passingMinShare) continue;
    const devices = new Map<string, { device: string | null; fingerprint: string | null; ip: string | null; browser: string; kind: DeviceKind; trades: number; users: Set<string> }>();
    const others = new Set<string>();
    for (const p of foreign) {
      const k = `${p.deviceId}|${p.fingerprint}|${p.ip}`;
      const e = devices.get(k) ?? { device: p.deviceId, fingerprint: p.fingerprint, ip: p.ip, browser: browserLabel(p.userAgent), kind: d.kindOf(p), trades: 0, users: new Set<string>() };
      e.trades++;
      for (const v of [p.deviceId, p.fingerprint, p.ip])
        if (v)
          for (const u of otherUsers.get(v) ?? [])
            if (u !== acc.userId) {
              e.users.add(u);
              others.add(u);
            }
      devices.set(k, e);
    }
    const platformLogins = d.logins.filter(
      (l) => l.accountId === accountId && l.kind === "platform" && !(l.deviceId && h.devices.has(l.deviceId)) && !(l.ip && h.ips.has(l.ip)),
    ).length;
    out.push({
      kind: "account_passing",
      severity: others.size ? "high" : "medium",
      key: `account_passing:${accountId}`,
      title: `${faNum(foreign.length)} از ${faNum(tagged.length)} معامله حساب ${acc.login ?? "—"} از دستگاهی باز شده که صاحب حساب هرگز با آن وارد سایت نشده${others.size ? "؛ آن دستگاه متعلق به کاربر دیگری است" : ""}`,
      userIds: [acc.userId, ...others],
      accountIds: [accountId],
      evidence: {
        account: { id: acc.id, login: acc.login, phase: acc.phase, status: acc.status },
        foreign: foreign.length,
        total: tagged.length,
        platformLogins,
        devices: [...devices.values()].map((e) => ({ ...e, users: [...e.users] })),
      },
    });
  }
  return out;
}

function profitConcentration(d: Data): Finding[] {
  const out: Finding[] = [];
  const byAccount = new Map<string, Pos[]>();
  for (const p of d.pos) if (p.status === "closed" && p.net !== null) (byAccount.get(p.accountId) ?? byAccount.set(p.accountId, []).get(p.accountId)!).push(p);
  for (const [accountId, list] of byAccount) {
    const acc = d.accById.get(accountId)!;
    const total = list.reduce((s, p) => s + (p.net ?? 0), 0);
    if (total < acc.startingBalance * 100 * FRAUD.concentrationMinProfit) continue;
    const top = list.reduce((m, p) => ((p.net ?? 0) > (m.net ?? 0) ? p : m), list[0]);
    const share = (top.net ?? 0) / total;
    if (share < FRAUD.concentrationMedium) continue;
    out.push({
      kind: "profit_concentration",
      severity: share >= FRAUD.concentrationHigh ? "high" : "medium",
      key: `profit_concentration:${accountId}`,
      title: `${pct(share)} سود خالص حساب ${acc.login ?? "—"} از یک معامله آمده است (${faNum(list.length)} معامله)`,
      userIds: [acc.userId],
      accountIds: [accountId],
      evidence: {
        account: { id: acc.id, login: acc.login, phase: acc.phase, status: acc.status, startingBalance: acc.startingBalance },
        totalNetCents: total,
        share,
        trades: list.length,
        top: { symbol: top.symbol, side: top.side, volume: top.volume, openTime: top.openTime, closeTime: top.closeTime, net: top.net },
      },
    });
  }
  return out;
}

function shortTrades(d: Data): Finding[] {
  const out: Finding[] = [];
  const byAccount = new Map<string, Pos[]>();
  for (const p of d.pos) if (p.status === "closed" && p.closeTime && p.net !== null) (byAccount.get(p.accountId) ?? byAccount.set(p.accountId, []).get(p.accountId)!).push(p);
  for (const [accountId, list] of byAccount) {
    const short = list.filter((p) => p.closeTime! - p.openTime <= FRAUD.shortTradeSeconds * 1000);
    if (short.length < FRAUD.shortMinCount) continue;
    const wins = short.filter((p) => (p.net ?? 0) > 0).length;
    const winRate = wins / short.length;
    const shortNet = short.reduce((s, p) => s + (p.net ?? 0), 0);
    const totalNet = list.reduce((s, p) => s + (p.net ?? 0), 0);
    if (winRate < FRAUD.shortMinWinRate || shortNet <= 0 || shortNet < FRAUD.shortMinProfitShare * Math.max(totalNet, shortNet)) continue;
    const acc = d.accById.get(accountId)!;
    out.push({
      kind: "short_trades",
      severity: short.length >= 10 && winRate >= 0.8 ? "high" : "medium",
      key: `short_trades:${accountId}`,
      title: `${faNum(short.length)} معامله کمتر از ${faNum(FRAUD.shortTradeSeconds)} ثانیه با ${pct(winRate)} برد در حساب ${acc.login ?? "—"}`,
      userIds: [acc.userId],
      accountIds: [accountId],
      evidence: {
        account: { id: acc.id, login: acc.login, phase: acc.phase, status: acc.status },
        count: short.length,
        winRate,
        shortNetCents: shortNet,
        totalNetCents: totalNet,
        examples: short.slice(-10).map((p) => ({ symbol: p.symbol, side: p.side, volume: p.volume, seconds: Math.round((p.closeTime! - p.openTime) / 1000), net: p.net })),
      },
    });
  }
  return out;
}

const SCRIPT_UA = /(curl|wget|python|httpie|axios|node-fetch|undici|okhttp|go-http-client|java\/|postman|insomnia|libwww|scrapy|aiohttp|requests)/i;
export const looksScripted = (ua: string | null) => Boolean(ua) && (SCRIPT_UA.test(ua!) || !/^Mozilla\//.test(ua!));

function bots(d: Data): Finding[] {
  const out: Finding[] = [];
  const byAccount = new Map<string, Pos[]>();
  for (const p of d.pos) (byAccount.get(p.accountId) ?? byAccount.set(p.accountId, []).get(p.accountId)!).push(p);
  for (const [accountId, list] of byAccount) {
    const scripted = list.filter((p) => looksScripted(p.userAgent));
    const automated = list.filter((p) => p.fingerprint && d.automated.has(p.fingerprint) && !looksScripted(p.userAgent));
    const manual = list.filter((p) => !p.fromOrder).sort((a, b) => a.openTime - b.openTime);
    const gaps: number[] = [];
    for (let i = 1; i < manual.length; i++) {
      const g = (manual[i].openTime - manual[i - 1].openTime) / 1000;
      if (g > 0 && g < 3600) gaps.push(g);
    }
    let regular: { trades: number; meanSeconds: number; variation: number } | null = null;
    if (gaps.length + 1 >= FRAUD.botMinTrades) {
      const mean = gaps.reduce((s, g) => s + g, 0) / gaps.length;
      const sd = Math.sqrt(gaps.reduce((s, g) => s + (g - mean) ** 2, 0) / gaps.length);
      if (mean > 0 && sd / mean < FRAUD.botMaxVariation) regular = { trades: gaps.length + 1, meanSeconds: Math.round(mean), variation: sd / mean };
    }
    if (!scripted.length && !automated.length && !regular) continue;
    const acc = d.accById.get(accountId)!;
    out.push({
      kind: "bot",
      severity: scripted.length || automated.length ? "high" : "medium",
      key: `bot:${accountId}`,
      title: scripted.length
        ? `${faNum(scripted.length)} معامله حساب ${acc.login ?? "—"} با برنامه‌ای غیر از مرورگر باز شده است`
        : automated.length
          ? `${faNum(automated.length)} معامله حساب ${acc.login ?? "—"} از مرورگری باز شده که با ابزار اتوماسیون (Selenium، Puppeteer، Playwright) کنترل می‌شد`
          : `${faNum(regular!.trades)} معامله حساب ${acc.login ?? "—"} با فاصله‌های تقریباً یکسان (هر ${faNum(regular!.meanSeconds)} ثانیه) باز شده است`,
      userIds: [acc.userId],
      accountIds: [accountId],
      evidence: {
        account: { id: acc.id, login: acc.login, phase: acc.phase, status: acc.status },
        scripted: scripted.length,
        automated: automated.length,
        userAgents: [...new Set(scripted.map((p) => p.userAgent))].slice(0, 5),
        regular,
      },
    });
  }
  return out;
}

export async function detectFraud(ex: Executor): Promise<Finding[]> {
  const d = await loadData(ex);
  const identity = sharedIdentity(d);
  const link = (ids: string[], reason: string) => {
    for (const a of ids)
      for (const b of ids) {
        if (a === b) continue;
        const m = identity.links.get(a) ?? new Map<string, string[]>();
        const r = m.get(b) ?? [];
        if (!r.includes(reason)) r.push(reason);
        m.set(b, r);
        identity.links.set(a, m);
      }
  };
  const findings = [...identity.findings, ...sharedCard(d, link), ...sharedPayout(d, link)];
  const linked = (a: string, b: string) => identity.links.get(a)?.has(b) ?? false;
  findings.push(...hedging(d, linked), ...accountPassing(d), ...profitConcentration(d), ...shortTrades(d), ...bots(d));
  return findings;
}


export type ScanResult = { found: number; added: number; reopened: number; at: Date };

export async function runFraudScan(ex: Executor, now = new Date()): Promise<ScanResult> {
  const findings = await detectFraud(ex);
  let added = 0;
  let reopened = 0;
  await ex.transaction(async (tx) => {
    const keys = findings.map((f) => f.key);
    const existing = keys.length ? await tx.select().from(fraudAlerts).where(inArray(fraudAlerts.key, keys)) : [];
    const byKey = new Map(existing.map((a) => [a.key, a]));
    const links = existing.length
      ? await tx.select().from(fraudAlertUsers).where(inArray(fraudAlertUsers.alertId, existing.map((a) => a.id)))
      : [];
    const usersOfAlert = new Map<string, Set<string>>();
    for (const l of links) (usersOfAlert.get(l.alertId) ?? usersOfAlert.set(l.alertId, new Set()).get(l.alertId)!).add(l.userId);

    for (const f of findings) {
      const old = byKey.get(f.key);
      const evidence = JSON.stringify(f.evidence);
      const accountIds = JSON.stringify(f.accountIds);
      if (!old) {
        const [row] = await tx
          .insert(fraudAlerts)
          .values({ kind: f.kind, severity: f.severity, key: f.key, title: f.title, evidence, accountIds, firstSeenAt: now, lastSeenAt: now })
          .returning({ id: fraudAlerts.id });
        if (f.userIds.length) await tx.insert(fraudAlertUsers).values(f.userIds.map((userId) => ({ alertId: row.id, userId })));
        added++;
        continue;
      }
      const had = usersOfAlert.get(old.id) ?? new Set<string>();
      const newcomers = f.userIds.filter((u) => !had.has(u));
      const worse = newcomers.length > 0 || RANK[f.severity] > RANK[old.severity];
      const reopen = old.status !== "new" && worse;
      if (reopen) reopened++;
      await tx
        .update(fraudAlerts)
        .set({ severity: f.severity, title: f.title, evidence, accountIds, lastSeenAt: now, ...(reopen ? { status: "new" as const } : {}) })
        .where(eq(fraudAlerts.id, old.id));
      if (newcomers.length) await tx.insert(fraudAlertUsers).values(newcomers.map((userId) => ({ alertId: old.id, userId }))).onConflictDoNothing();
    }
    const value = JSON.stringify({ at: +now, found: findings.length });
    await tx.insert(siteSettings).values({ key: "fraud_scan", value }).onConflictDoUpdate({ target: siteSettings.key, set: { value, updatedAt: now } });
  });
  return { found: findings.length, added, reopened, at: now };
}

export async function lastFraudScan(ex: Executor): Promise<Date | null> {
  const [row] = await ex.select({ value: siteSettings.value }).from(siteSettings).where(eq(siteSettings.key, "fraud_scan")).limit(1);
  if (!row) return null;
  try {
    return new Date((JSON.parse(row.value) as { at: number }).at);
  } catch {
    return null;
  }
}


export type AlertView = Awaited<ReturnType<typeof listFraudAlerts>>[number];

export async function listFraudAlerts(
  ex: Executor,
  filter: { status?: FraudStatus | "open"; kind?: FraudKind; severity?: FraudSeverity; userId?: string } = {},
) {
  const conditions = [];
  if (filter.status === "open") conditions.push(ne(fraudAlerts.status, "dismissed"));
  else if (filter.status) conditions.push(eq(fraudAlerts.status, filter.status));
  if (filter.kind) conditions.push(eq(fraudAlerts.kind, filter.kind));
  if (filter.severity) conditions.push(eq(fraudAlerts.severity, filter.severity));
  if (filter.userId) {
    conditions.push(
      inArray(fraudAlerts.id, ex.select({ id: fraudAlertUsers.alertId }).from(fraudAlertUsers).where(eq(fraudAlertUsers.userId, filter.userId))),
    );
  }
  const rows = await ex
    .select()
    .from(fraudAlerts)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(sql`case ${fraudAlerts.status} when 'new' then 0 when 'confirmed' then 1 else 2 end`, sql`case ${fraudAlerts.severity} when 'high' then 0 when 'medium' then 1 else 2 end`, desc(fraudAlerts.lastSeenAt))
    .limit(300);
  if (!rows.length) return [];
  const people = await ex
    .select({ alertId: fraudAlertUsers.alertId, id: users.id, name: users.name, email: users.email })
    .from(fraudAlertUsers)
    .innerJoin(users, eq(users.id, fraudAlertUsers.userId))
    .where(inArray(fraudAlertUsers.alertId, rows.map((r) => r.id)));
  const accountIds = [...new Set(rows.flatMap((r) => JSON.parse(r.accountIds) as string[]))];
  const accounts = accountIds.length
    ? await ex
        .select({ id: tradingAccounts.id, login: tradingAccounts.login, phase: tradingAccounts.phase, status: tradingAccounts.status })
        .from(tradingAccounts)
        .where(inArray(tradingAccounts.id, accountIds))
    : [];
  const accById = new Map(accounts.map((a) => [a.id, a]));
  return rows.map((r) => ({
    ...r,
    evidence: JSON.parse(r.evidence) as Record<string, unknown>,
    users: people.filter((p) => p.alertId === r.id).map(({ alertId: _a, ...u }) => u),
    accounts: (JSON.parse(r.accountIds) as string[]).map((id) => accById.get(id)).filter(Boolean) as typeof accounts,
  }));
}

export async function countNewAlerts(ex: Executor) {
  const [row] = await ex.select({ n: sql<number>`count(*)` }).from(fraudAlerts).where(eq(fraudAlerts.status, "new"));
  return Number(row?.n ?? 0);
}

export async function riskScores(ex: Executor, userIds: string[]) {
  const out = new Map<string, { score: number; alerts: number; high: number }>();
  if (!userIds.length) return out;
  const rows = await ex
    .select({ userId: fraudAlertUsers.userId, severity: fraudAlerts.severity })
    .from(fraudAlertUsers)
    .innerJoin(fraudAlerts, eq(fraudAlerts.id, fraudAlertUsers.alertId))
    .where(and(inArray(fraudAlertUsers.userId, userIds), ne(fraudAlerts.status, "dismissed")));
  for (const r of rows) {
    const s = out.get(r.userId) ?? { score: 0, alerts: 0, high: 0 };
    s.score = Math.min(100, s.score + FRAUD.riskPoints[r.severity]);
    s.alerts++;
    if (r.severity === "high") s.high++;
    out.set(r.userId, s);
  }
  return out;
}

export async function setFraudAlertStatus(ex: Executor, input: { alertId: string; status: FraudStatus; note?: string; adminId: string }) {
  const [alert] = await ex.select().from(fraudAlerts).where(eq(fraudAlerts.id, input.alertId)).limit(1);
  if (!alert) throw new Error("alert not found");
  const note = input.note?.trim().slice(0, 1000) || null;
  await ex
    .update(fraudAlerts)
    .set({ status: input.status, note: note ?? alert.note, reviewedBy: input.adminId, reviewedAt: new Date() })
    .where(eq(fraudAlerts.id, alert.id));
  await logActivity(ex, {
    actorId: input.adminId,
    action: `fraud.${input.status}`,
    entityType: "fraud_alert",
    entityId: alert.id,
    summary: `هشدار تقلب «${FRAUD_KIND_LABEL[alert.kind]}»: ${FRAUD_STATUS_LABEL[input.status]}`,
  });
}

export async function userDevices(ex: Executor, userId: string) {
  const mine = await ex
    .select({
      deviceId: loginEvents.deviceId,
      fingerprint: loginEvents.fingerprint,
      hardwareId: loginEvents.hardwareId,
      ip: loginEvents.ip,
      userAgent: loginEvents.userAgent,
      at: loginEvents.createdAt,
    })
    .from(loginEvents)
    .where(eq(loginEvents.userId, userId));
  const trades = await ex
    .select({
      deviceId: positions.openDeviceId,
      fingerprint: positions.openFingerprint,
      hardwareId: positions.openHardwareId,
      ip: positions.openIp,
      userAgent: positions.openUserAgent,
      at: positions.openTime,
    })
    .from(positions)
    .innerJoin(tradingAccounts, eq(tradingAccounts.id, positions.accountId))
    .where(eq(tradingAccounts.userId, userId));
  type Entry = {
    deviceId: string | null;
    fingerprint: string | null;
    hardwareId: string | null;
    ips: Set<string>;
    userAgent: string | null;
    browser: string;
    logins: number;
    trades: number;
    lastSeen: number;
  };
  const devices = new Map<string, Entry>();
  for (const [list, kind] of [[mine, "logins"], [trades, "trades"]] as const) {
    for (const r of list) {
      if (!r.deviceId && !r.fingerprint) continue;
      const k = `${r.deviceId}|${r.fingerprint}`;
      const e = devices.get(k) ?? {
        deviceId: r.deviceId,
        fingerprint: r.fingerprint,
        hardwareId: null,
        ips: new Set<string>(),
        userAgent: r.userAgent,
        browser: browserLabel(r.userAgent),
        logins: 0,
        trades: 0,
        lastSeen: 0,
      };
      if (r.ip) e.ips.add(r.ip);
      e.hardwareId ??= r.hardwareId;
      e[kind]++;
      e.lastSeen = Math.max(e.lastSeen, +r.at);
      devices.set(k, e);
    }
  }
  const values = [...devices.values()];
  const ids = [...new Set(values.map((d) => d.deviceId).filter(Boolean) as string[])];
  const fps = [...new Set(values.map((d) => d.fingerprint).filter(Boolean) as string[])];
  const hws = [...new Set(values.map((d) => d.hardwareId).filter(Boolean) as string[])];
  const others = new Map<string, Set<string>>();
  if (ids.length || fps.length || hws.length) {
    const any = (col: typeof loginEvents.deviceId | typeof loginEvents.fingerprint | typeof loginEvents.hardwareId, list: string[]) =>
      list.length ? inArray(col, list) : sql`0`;
    const rows = await ex
      .selectDistinct({ userId: loginEvents.userId, deviceId: loginEvents.deviceId, fingerprint: loginEvents.fingerprint, hardwareId: loginEvents.hardwareId })
      .from(loginEvents)
      .where(
        and(
          ne(loginEvents.userId, userId),
          sql`(${any(loginEvents.deviceId, ids)} or ${any(loginEvents.fingerprint, fps)} or ${any(loginEvents.hardwareId, hws)})`,
        ),
      );
    for (const r of rows)
      for (const [kind, v] of [["d", r.deviceId], ["f", r.fingerprint], ["h", r.hardwareId]] as const)
        if (v) (others.get(kind + v) ?? others.set(kind + v, new Set()).get(kind + v)!).add(r.userId);
  }
  const profiles = await profilesOf(ex, fps);
  return values
    .map((d) => {
      const p = d.fingerprint ? profiles.get(d.fingerprint) : undefined;
      const { userAgent, ...rest } = d;
      return {
        ...rest,
        hardwareId: d.hardwareId ?? p?.hardwareId ?? null,
        ips: [...d.ips],
        kind: deviceKind(userAgent, p?.profile),
        profile: p?.profile ?? null,
        automated: p?.webdriver ?? false,
        sameDeviceUsers: d.deviceId ? (others.get("d" + d.deviceId)?.size ?? 0) : 0,
        sameFingerprintUsers: d.fingerprint ? (others.get("f" + d.fingerprint)?.size ?? 0) : 0,
        sameHardwareUsers: d.hardwareId ? (others.get("h" + d.hardwareId)?.size ?? 0) : 0,
      };
    })
    .sort((a, b) => b.lastSeen - a.lastSeen);
}
