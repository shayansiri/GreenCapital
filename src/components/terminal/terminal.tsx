"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { DEFAULT_WATCHLIST, GROUP_MAX_LEVERAGE, INSTRUMENT_MAP } from "@/lib/trading/instruments";
import type { Timeframe } from "@/lib/trading/candles";
import { checkVolume, draggedOutField, valuePerPriceUnit, type Side } from "@/lib/trading/math";
import { toAsciiDigits } from "@/lib/format";
import type { AccountSnapshot, PositionView } from "@/server/trading/engine";
import { terminalLogoutAction } from "@/server/actions/terminal";
import { AccountBar } from "./account-bar";
import { ChartPanel } from "./chart-panel";
import type { ChartTrade } from "./chart/engine";
import { OrderBar, TicketLine, closedTicket, draftOf, newTicket, openTicket, pendingTypeOf, phoneTicket, planTicket, type Ticket } from "./order-panel";
import { OrderSheet } from "./order-sheet";
import { ClosePositionDialog, TradesPanel } from "./trades-panel";
import { Toaster, toast } from "./toast";
import { useTerminal } from "./use-terminal";
import { MobileSymbolPicker, Watchlist } from "./watchlist";
import { cn } from "@/lib/cn";
import { activeNewsFor, newsBlockText } from "@/lib/news";

const LABEL = { buy_limit: "BUY LIMIT", buy_stop: "BUY STOP", sell_limit: "SELL LIMIT", sell_stop: "SELL STOP" } as const;
const WATCH_KEY = "sabz-watchlist";
const SIZE_KEY = "sabz-order-size";
const POSITIONS_KEY = "sabz-positions-open";
const QUICK_KEY = "sabz-quick-entry";
const PANEL_KEY = "sabz-positions-height";
const PANEL_MIN = 120;
const panelMax = () => Math.max(PANEL_MIN, window.innerHeight - 320);

function stored(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}
function store(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
  }
}

function PanelResizer({ onChange }: { onChange: (height: number | null) => void }) {
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label="ارتفاع فهرست پوزیشن‌ها"
      title="برای دیدن ردیف‌های بیشتر یا کمتر بکشید؛ دوبار کلیک: اندازه اولیه"
      tabIndex={0}
      className="absolute inset-x-0 -top-1 z-10 h-2 cursor-row-resize touch-none after:mx-auto after:mt-[3px] after:block after:h-0.5 after:w-10 after:rounded-full after:bg-line-strong after:opacity-0 after:transition hover:after:opacity-100 focus-visible:outline-none focus-visible:after:bg-brand focus-visible:after:opacity-100"
      onPointerDown={(e) => {
        const panel = e.currentTarget.parentElement;
        if (!panel || e.button !== 0) return;
        e.preventDefault();
        const handle = e.currentTarget;
        handle.setPointerCapture(e.pointerId);
        const y = e.clientY;
        const start = panel.getBoundingClientRect().height;
        let last = start;
        document.documentElement.dataset.resizing = "row";
        const move = (ev: PointerEvent) => {
          last = Math.round(Math.min(panelMax(), Math.max(PANEL_MIN, start - (ev.clientY - y))));
          onChange(last);
        };
        const up = () => {
          handle.removeEventListener("pointermove", move);
          handle.removeEventListener("pointerup", up);
          handle.removeEventListener("pointercancel", up);
          delete document.documentElement.dataset.resizing;
          if (last !== start) store(PANEL_KEY, last);
        };
        handle.addEventListener("pointermove", move);
        handle.addEventListener("pointerup", up);
        handle.addEventListener("pointercancel", up);
      }}
      onDoubleClick={() => {
        onChange(null);
        store(PANEL_KEY, null);
      }}
      onKeyDown={(e) => {
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault();
        const panel = e.currentTarget.parentElement;
        if (!panel) return;
        const next = Math.round(Math.min(panelMax(), Math.max(PANEL_MIN, panel.getBoundingClientRect().height + (e.key === "ArrowUp" ? 24 : -24))));
        onChange(next);
        store(PANEL_KEY, next);
      }}
    />
  );
}

function readWatchlist(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(WATCH_KEY) ?? "null") as unknown;
    if (Array.isArray(raw)) {
      const list = raw.filter((s): s is string => typeof s === "string" && Boolean(INSTRUMENT_MAP[s]) && !INSTRUMENT_MAP[s].retired);
      if (list.length) return list;
    }
  } catch {
  }
  return DEFAULT_WATCHLIST;
}

export function Terminal({
  accountId,
  initial,
  commissions: initialCommissions,
  canTrade,
  viewer,
  simulated,
}: {
  accountId: string;
  initial: AccountSnapshot;
  commissions: Record<string, number>;
  canTrade: boolean;
  viewer: "owner" | "credentials" | "admin";
  simulated: boolean;
}) {
  const [watch, setWatch] = useState<string[]>(DEFAULT_WATCHLIST);
  useEffect(() => setWatch(readWatchlist()), []);
  const saveWatch = (next: string[]) => {
    setWatch(next);
    try {
      localStorage.setItem(WATCH_KEY, JSON.stringify(next));
    } catch {
    }
  };
  const [symbol, setSymbol] = useState(initial.positions[0]?.symbol ?? "EURUSD");
  const [timeframe, setTimeframe] = useState<Timeframe>("15m");

  const busySymbols = useMemo(() => new Set([...initial.positions, ...initial.orders].map((x) => x.symbol)), [initial]);
  const symbols = useMemo(() => [...new Set([symbol, ...watch, ...busySymbols])], [symbol, watch, busySymbols]);
  const { account, quotes, connected, commissions, onBar, api } = useTerminal(accountId, symbols, symbol, initial, initialCommissions);
  const lookup = useCallback((s: string) => quotes[s], [quotes]);
  const locked = useMemo(() => new Set([...account.positions, ...account.orders].map((x) => x.symbol)), [account]);
  const listed = useMemo(() => [...new Set([...watch, ...locked])], [watch, locked]);

  const inst = INSTRUMENT_MAP[symbol];
  const quote = quotes[symbol];
  const [ticket, setTicketState] = useState<Ticket>(newTicket);
  const setTicket = useCallback(
    (patch: Partial<Ticket>) =>
      setTicketState((t) => {
        const next = { ...t, ...patch };
        if (next.sizing !== t.sizing || next.riskPct !== t.riskPct || next.volume !== t.volume) {
          store(SIZE_KEY, { sizing: next.sizing, riskPct: next.riskPct, volume: next.volume });
        }
        return next;
      }),
    [],
  );
  const [positionsOpen, setPositionsOpen] = useState(true);
  const [panelHeight, setPanelHeight] = useState<number | null>(null);
  useEffect(() => {
    const height = stored(PANEL_KEY);
    if (typeof height === "number" && height >= PANEL_MIN) setPanelHeight(Math.min(panelMax(), height));
    const size = stored(SIZE_KEY) as Partial<Pick<Ticket, "sizing" | "riskPct" | "volume">> | null;
    if (size && (size.sizing === "risk" || size.sizing === "lots") && typeof size.riskPct === "string" && typeof size.volume === "string") {
      setTicketState((t) => ({ ...t, sizing: size.sizing!, riskPct: size.riskPct!, volume: size.volume! }));
    }
    if (stored(QUICK_KEY) === true) setQuickEntry(true);
    const savedOpen = stored(POSITIONS_KEY);
    if (savedOpen === false || (savedOpen === null && window.matchMedia("(max-width: 1023px)").matches)) setPositionsOpen(false);
  }, []);
  const [isPhone, setIsPhone] = useState(false);
  const [quickEntry, setQuickEntry] = useState(false);
  const [quickBusy, setQuickBusy] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 1023px)");
    const update = () => setIsPhone(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  const shown = !ticket.open && inst && quote ? openTicket(ticket, ticket.side, inst, quote) : ticket;
  const plan = planTicket(shown, inst, quote, lookup, account.balanceCents, account.rules.leverage);
  const draft = draftOf(ticket, plan);
  const startTicket = (side: Side) => {
    if (!isPhone && quickEntry) {
      void quickOrder(side);
      return;
    }
    if (inst && quote) setTicketState((t) => (isPhone ? phoneTicket(t, side) : openTicket(t, side, inst, quote)));
  };
  const quickOrder = async (side: Side) => {
    if (!inst || !quote || quickBusy) return;
    const lots = Number(toAsciiDigits(ticket.volume).replace("٫", "."));
    const check = checkVolume(inst, lots);
    if ("error" in check) {
      toast(check.error, "error");
      return;
    }
    setQuickBusy(true);
    try {
      await run(
        () => api.placeOrder({ kind: "market", symbol, side, volume: check.volume, sl: null, tp: null }),
        `${side === "buy" ? "خرید" : "فروش"} ${check.volume} لات ${symbol} اجرا شد. برای حد سود یا ضرر، خط ورود پوزیشن را روی چارت بکشید.`,
      );
    } catch {
    } finally {
      setQuickBusy(false);
    }
  };
  const cancelTicket = useCallback(() => setTicketState(closedTicket), []);
  useEffect(() => {
    if (!ticket.open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) cancelTicket();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ticket.open, cancelTicket]);
  const [closing, setClosing] = useState<PositionView | null>(null);
  const loadHistory = useCallback(async () => {
    const { trades, adjustments } = await api.history();
    return { trades, adjustments: adjustments ?? [] };
  }, [api]);

  const selectSymbol = (s: string) => {
    if (s === symbol) return;
    setSymbol(s);
    setTicketState(closedTicket);
  };

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    try {
      await fn();
      if (done) toast(done, "success");
    } catch (e) {
      toast((e as Error).message, "error");
      throw e;
    }
  };
  const quiet = (p: Promise<unknown>): Promise<void> => p.then(() => undefined, () => undefined);

  const chartTrades: ChartTrade[] = useMemo(
    () => [
      ...account.positions
        .filter((p) => p.symbol === symbol)
        .map((p) => ({
          id: p.id,
          kind: "position" as const,
          side: p.side,
          label: p.side.toUpperCase(),
          volume: p.volume,
          entry: p.openPrice,
          sl: p.sl,
          tp: p.tp,
          profitUsd: p.profitCents === null ? null : (p.profitCents - p.commissionCents) / 100,
          usdPerUnit: valuePerPriceUnit(inst, p.volume, lookup),
          trailing: p.trailPips !== null,
          tpLevels: p.tpLevels,
        })),
      ...account.orders
        .filter((o) => o.symbol === symbol)
        .map((o) => ({
          id: o.id,
          kind: "order" as const,
          side: o.type.startsWith("buy") ? ("buy" as const) : ("sell" as const),
          label: LABEL[o.type],
          volume: o.volume,
          entry: o.price,
          sl: o.sl,
          tp: o.tp,
          profitUsd: null,
          usdPerUnit: valuePerPriceUnit(inst, o.volume, lookup),
        })),
    ],
    [account, symbol, inst, lookup],
  );

  const submit = async () => {
    if (!ticket.open || plan.volume === null || plan.entry === null || plan.problem) return;
    const { volume, entry, sl, tp, type } = plan;
    try {
      await run(
        () =>
          ticket.mode === "market"
            ? api.placeOrder({ kind: "market", symbol, side: ticket.side, volume, sl, tp })
            : api.placeOrder({ kind: "pending", symbol, type: type!, volume, price: entry, sl, tp }),
        ticket.mode === "market" ? "سفارش اجرا شد." : "سفارش ثبت شد.",
      );
      setTicketState(closedTicket);
    } catch {
    }
  };

  const guestDemo = viewer === "credentials" && account.phase === "demo";
  const exitHref = viewer === "admin" ? `/admin/accounts/${accountId}` : viewer === "owner" ? "/dashboard" : guestDemo ? "/" : "/trade";
  const exitLabel = viewer === "admin" ? "بازگشت به پنل مدیر" : viewer === "owner" ? "بازگشت به داشبورد" : guestDemo ? "بازگشت به سایت" : "حساب‌های من";
  const leverageNote = `سقف اهرم هر بازار: فارکس 1:${GROUP_MAX_LEVERAGE.forex}، فلزات 1:${GROUP_MAX_LEVERAGE.metal}، شاخص‌ها و کالاها 1:${GROUP_MAX_LEVERAGE.index}`;
  const newsNow = account.news ? activeNewsFor(account.news, symbol, Date.now()) : null;
  const disabledReason = !canTrade
    ? "فقط مشاهده: برای معامله با حساب خود وارد شوید."
    : account.status !== "active"
      ? "این حساب فعال نیست و امکان معامله ندارد."
      : account.capReachedToday
        ? "سقف سود امروز رسیده است؛ معامله از نیمه‌شب به وقت تهران."
        : newsNow
          ? newsBlockText(newsNow, symbol)
          : !quote
            ? "منتظر قیمت زنده…"
            : null;
  const equity = account.equityCents ?? account.balanceCents;

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-paper">
      <AccountBar
        account={account}
        connected={connected}
        simulated={simulated}
        exitHref={exitHref}
        exitLabel={exitLabel}
        leverageNote={leverageNote}
        onLogout={viewer === "credentials" ? () => void terminalLogoutAction() : undefined}
        symbolPicker={
          <MobileSymbolPicker
            symbols={listed}
            locked={locked}
            selected={symbol}
            onSelect={selectSymbol}
            onAdd={(s) => saveWatch([...watch, s])}
            onRemove={(s) => saveWatch(watch.filter((w) => w !== s))}
          />
        }
      />
      {account.status !== "active" ? (
        <div className="bg-warn-soft px-4 py-2 text-center text-sm text-warn">
          {account.status === "failed" ? `این حساب ناموفق شده است. ${account.statusNote ?? ""}` : "این حساب فعال نیست؛ فقط مشاهده ممکن است."}
        </div>
      ) : null}
      {account.status === "active" && account.capReachedToday ? (
        <div className="bg-warn-soft px-4 py-2 text-center text-sm text-warn">
          امروز به سقف سود روزانه رسیدید؛ همه معاملات بسته شد و معامله از شروع روز معاملاتی بعد (نیمه‌شب به وقت تهران) دوباره ممکن است.
        </div>
      ) : null}
      {viewer === "admin" ? <div className="bg-info-soft px-4 py-1.5 text-center text-xs text-info">نمای مدیر: فقط مشاهده</div> : null}

      <div className="grid min-h-0 flex-1 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <aside className="hidden min-h-0 flex-col border-e border-line bg-surface lg:flex" aria-label="فهرست نمادها">
          <Watchlist
            symbols={listed}
            locked={locked}
            quotes={quotes}
            selected={symbol}
            onSelect={selectSymbol}
            onAdd={(s) => saveWatch([...watch, s])}
            onRemove={(s) => saveWatch(watch.filter((w) => w !== s))}
          />
        </aside>

        <section className="flex min-h-0 min-w-0 flex-col">
          <div className="flex min-h-48 flex-1 flex-col bg-surface lg:min-h-0">
            {inst ? (
              <ChartPanel
                inst={inst}
                timeframe={timeframe}
                onTimeframe={setTimeframe}
                onBar={onBar}
                trades={chartTrades}
                draft={draft}
                ask={quote?.ask ?? null}
                callbacks={{
                  onDraftChange: (patch) => {
                    setTicketState((t) => {
                      const next = { ...t };
                      if (patch.sl !== undefined) next.sl = patch.sl.toFixed(inst.digits);
                      if (patch.tp !== undefined) next.tp = patch.tp.toFixed(inst.digits);
                      if (patch.entry !== undefined && quote) {
                        const market = t.side === "buy" ? quote.ask : quote.bid;
                        if (Math.abs(patch.entry - market) > inst.pip / 2) {
                          next.mode = "pending";
                          next.price = patch.entry.toFixed(inst.digits);
                        } else next.mode = "market";
                      }
                      return next;
                    });
                  },
                  onLineMove: (id, field, price) => {
                    const pos = account.positions.find((p) => p.id === id);
                    if (pos && field === "entry") {
                      const target = quote
                        ? draggedOutField(pos.side, price, quote) === "tp"
                        : (pos.side === "buy" ? 1 : -1) * (price - pos.openPrice) > 0;
                      void quiet(
                        run(
                          () => api.modifyPosition(id, target ? pos.sl : price, target ? price : pos.tp),
                          target ? "حد سود ثبت شد." : "حد ضرر ثبت شد.",
                        ),
                      );
                      return;
                    }
                    if (pos) {
                      void quiet(run(() => api.modifyPosition(id, field === "sl" ? price : pos.sl, field === "tp" ? price : pos.tp)));
                      return;
                    }
                    const order = account.orders.find((o) => o.id === id);
                    if (order) {
                      const next = { price: order.price, sl: order.sl, tp: order.tp, [field === "entry" ? "price" : field]: price };
                      if (field === "entry" && quote && pendingTypeOf(order.type.startsWith("buy") ? "buy" : "sell", price, quote) !== order.type) {
                        toast("این قیمت نوع سفارش را عوض می‌کند؛ سفارش را لغو و دوباره ثبت کنید.", "warn");
                        return;
                      }
                      void quiet(run(() => api.modifyOrder(id, next.price, next.sl, next.tp)));
                    }
                  },
                  onLineClose: (id) => {
                    const pos = account.positions.find((p) => p.id === id);
                    if (pos) {
                      if (canTrade) setClosing(pos);
                      return;
                    }
                    if (canTrade) void quiet(run(() => api.cancelOrder(id), "سفارش لغو شد."));
                  },
                }}
              />
            ) : null}
          </div>
          {inst && ticket.open && isPhone ? (
            <OrderSheet
              inst={inst}
              quote={quote}
              ticket={ticket}
              setTicket={setTicket}
              plan={plan}
              commissionPerLot={commissions[symbol] ?? inst.commissionPerLot}
              freeMarginCents={account.freeMarginCents}
              disabledReason={disabledReason}
              onSubmit={submit}
              onCancel={cancelTicket}
            />
          ) : null}
          {inst && ticket.open && !isPhone ? (
            <TicketLine
              inst={inst}
              ticket={ticket}
              setTicket={setTicket}
              plan={plan}
              commissionPerLot={commissions[symbol] ?? inst.commissionPerLot}
              dailyLeftCents={equity - account.floors.daily}
              freeMarginCents={account.freeMarginCents}
              disabledReason={disabledReason}
              onSubmit={submit}
              onCancel={cancelTicket}
            />
          ) : null}
          {inst ? (
            <OrderBar
              inst={inst}
              quote={quote}
              ticket={ticket}
              setTicket={setTicket}
              plan={plan}
              disabledReason={disabledReason}
              onSide={startTicket}
              quickEntry={quickEntry}
              onQuickEntry={(on) => {
                setQuickEntry(on);
                store(QUICK_KEY, on);
                setTicketState((t) => (on ? { ...closedTicket(t), sizing: "lots" } : t));
              }}
              busy={quickBusy}
              openCount={account.positions.length + account.orders.length}
              positionsOpen={positionsOpen}
              onTogglePositions={() => {
                setPositionsOpen(!positionsOpen);
                store(POSITIONS_KEY, !positionsOpen);
              }}
            />
          ) : null}
          <div
            className={cn("relative h-[38dvh] min-h-0 shrink-0 border-t border-line bg-surface lg:h-56", !positionsOpen && "hidden")}
            style={panelHeight ? { height: panelHeight } : undefined}
          >
            <PanelResizer onChange={setPanelHeight} />
            <TradesPanel
              account={account}
              canTrade={canTrade}
              onSelectSymbol={selectSymbol}
              onClosePosition={(p) => setClosing(p)}
              onModifyPosition={(id, sl, tp, extra) =>
                run(
                  () => api.modifyPosition(id, sl, tp, extra),
                  [
                    extra.tpLevels?.length ? `ذخیره شد؛ حد سود ${(extra.tpLevels.length + 1).toLocaleString("fa-IR")} مرحله‌ای است` : "حد ضرر و سود ذخیره شد",
                    extra.trailPips ? "حد ضرر متحرک فعال است" : null,
                  ]
                    .filter(Boolean)
                    .join("؛ ") + ".",
                )
              }
              onCancelOrder={(id) => quiet(run(() => api.cancelOrder(id), "سفارش لغو شد."))}
              onModifyOrder={(id, price, sl, tp) => run(() => api.modifyOrder(id, price, sl, tp), "سفارش ویرایش شد.")}
              onCloseAll={() => quiet(run(() => api.closeAll(), "همه پوزیشن‌ها بسته شدند."))}
              loadHistory={loadHistory}
            />
          </div>
        </section>

      </div>

      {closing ? (
        <ClosePositionDialog
          position={account.positions.find((p) => p.id === closing.id) ?? closing}
          phase={account.phase}
          onClose={() => setClosing(null)}
          onConfirm={(volume) => run(() => api.closePosition(closing.id, volume), volume ? "بخشی از پوزیشن بسته شد." : "پوزیشن بسته شد.")}
        />
      ) : null}
      <Toaster />
    </div>
  );
}
