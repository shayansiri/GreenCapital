"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Bar } from "@/lib/trading/candles";
import type { Quote, PendingType, Side, TpLevel } from "@/lib/trading/math";
import type { AccountSnapshot } from "@/server/trading/engine";
import { toast, type ToastLevel } from "./toast";

export type ClosedTrade = {
  id: string;
  symbol: string;
  side: Side;
  volume: number;
  openPrice: number;
  openTime: string;
  closePrice: number | null;
  closeTime: string | null;
  closeReason: "manual" | "sl" | "tp" | "breach" | "admin" | "profit_cap" | "floating_risk" | "demo_refill" | "tournament_end" | null;
  profitCents: number | null;
  voidedProfitCents: number | null;
  commissionCents: number;
  sl: number | null;
  tp: number | null;
};

export type BalanceAdjustmentRow = { id: string; amountCents: number; reason: string; createdAt: string };

export type OrderInput =
  | { kind: "market"; symbol: string; side: Side; volume: number; sl: number | null; tp: number | null }
  | { kind: "pending"; symbol: string; type: PendingType; volume: number; price: number; sl: number | null; tp: number | null };

export type PositionExtras = { trailPips?: number | null; tpLevels?: TpLevel[] | null };

function requestKey(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

const RETRY_DELAYS = [400, 800, 1500, 2500, 3500, 4500, 5500];

async function call<T>(url: string, init: RequestInit): Promise<T> {
  const change = Boolean(init.method && init.method !== "GET");
  const headers = { "Content-Type": "application/json", ...(change ? { "Idempotency-Key": requestKey() } : {}), ...(init.headers ?? {}) };
  let warned = false;
  for (let attempt = 0; ; attempt++) {
    let res: Response | null = null;
    try {
      res = await fetch(url, { ...init, headers });
    } catch {
    }
    if (res && res.status !== 502 && res.status !== 503 && res.status !== 504) {
      const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
      if (!res.ok) throw new Error(data.error ?? "درخواست انجام نشد.");
      return data;
    }
    if (attempt >= RETRY_DELAYS.length) {
      const data = (res ? await res.json().catch(() => ({})) : {}) as { error?: string };
      throw new Error(data.error ?? "ارتباط با سرور معاملات برقرار نشد؛ اتصال اینترنت را بررسی کنید.");
    }
    if (!warned && change) {
      warned = true;
      toast("ارتباط با سرور معاملات قطع شد؛ در حال تلاش دوباره…", "warn");
    }
    await new Promise((r) => setTimeout(r, RETRY_DELAYS[attempt]));
  }
}

export function useTerminal(accountId: string, symbols: string[], chartSymbol: string, initial: AccountSnapshot, initialCommissions: Record<string, number>) {
  const [account, setAccountState] = useState<AccountSnapshot>(initial);
  const rev = useRef(initial.rev);
  const setAccount = useCallback((snap: AccountSnapshot) => {
    if (snap.rev < rev.current) return;
    rev.current = snap.rev;
    setAccountState(snap);
  }, []);
  const [commissions, setCommissions] = useState(initialCommissions);
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [connected, setConnected] = useState(false);
  const barListeners = useRef(new Set<(symbol: string, bar: Bar) => void>());
  const quotesRef = useRef(quotes);
  quotesRef.current = quotes;

  const key = [...new Set(symbols)].join(",");
  useEffect(() => {
    let es: EventSource | null = null;
    let again: ReturnType<typeof setTimeout> | null = null;
    let failures = 0;
    let stopped = false;
    const connect = () => {
      es = new EventSource(`/api/terminal/stream?account=${accountId}&symbols=${encodeURIComponent(key)}&chart=${encodeURIComponent(chartSymbol)}`);
      es.onopen = () => {
        failures = 0;
        setConnected(true);
      };
      es.onerror = () => {
        setConnected(false);
        if (es?.readyState === EventSource.CLOSED && !stopped) {
          es.close();
          again = setTimeout(connect, Math.min(5_000, 500 * 2 ** failures++));
        }
      };
      es.addEventListener("quotes", (e) => {
        const list = JSON.parse((e as MessageEvent).data) as Quote[];
        setQuotes((prev) => {
          const next = { ...prev };
          for (const q of list) next[q.symbol] = q;
          return next;
        });
      });
      es.addEventListener("bar", (e) => {
        const { symbol, bar } = JSON.parse((e as MessageEvent).data) as { symbol: string; bar: Bar };
        for (const l of barListeners.current) l(symbol, bar);
      });
      es.addEventListener("account", (e) => setAccount(JSON.parse((e as MessageEvent).data) as AccountSnapshot));
      es.addEventListener("costs", (e) => setCommissions((JSON.parse((e as MessageEvent).data) as { commissions: Record<string, number> }).commissions));
      es.addEventListener("notice", (e) => {
        const n = JSON.parse((e as MessageEvent).data) as { level: ToastLevel; text: string };
        toast(n.text, n.level);
      });
    };
    const timer = setTimeout(connect, 250);
    return () => {
      stopped = true;
      clearTimeout(timer);
      if (again) clearTimeout(again);
      es?.close();
    };
  }, [accountId, key, chartSymbol, setAccount]);

  const onBar = useCallback((listener: (symbol: string, bar: Bar) => void) => {
    barListeners.current.add(listener);
    return () => void barListeners.current.delete(listener);
  }, []);

  const api = useMemo(() => {
    const q = (path: string, extra = "") => `/api/terminal/${path}?account=${accountId}${extra}`;
    const change = async <T>(url: string, init: RequestInit) => {
      const data = await call<T & { account?: AccountSnapshot }>(url, init);
      if (data.account) setAccount(data.account);
      return data;
    };
    return {
      placeOrder: (input: OrderInput) => change<{ position?: unknown; order?: unknown }>(q("orders"), { method: "POST", body: JSON.stringify(input) }),
      modifyPosition: (id: string, sl: number | null, tp: number | null, extra: PositionExtras = {}) =>
        change(q("positions", `&id=${id}`), { method: "PATCH", body: JSON.stringify({ sl, tp, ...extra }) }),
      closePosition: (id: string, volume?: number) => change(q("positions", `&id=${id}${volume ? `&volume=${volume}` : ""}`), { method: "DELETE" }),
      closeAll: () => change(q("positions", "&all=1"), { method: "DELETE" }),
      modifyOrder: (id: string, price: number, sl: number | null, tp: number | null) =>
        change(q("orders", `&id=${id}`), { method: "PATCH", body: JSON.stringify({ price, sl, tp }) }),
      cancelOrder: (id: string) => change(q("orders", `&id=${id}`), { method: "DELETE" }),
      history: () => call<{ trades: ClosedTrade[]; adjustments: BalanceAdjustmentRow[] }>(q("history"), { method: "GET" }),
    };
  }, [accountId, setAccount]);

  return { account, quotes, quotesRef, connected, commissions, onBar, api };
}
