"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, LoaderCircle, Minus, Plus, Send, X, Zap } from "lucide-react";
import type { Instrument } from "@/lib/trading/instruments";
import {
  checkPendingPrice,
  checkStops,
  checkVolume,
  closePriceOf,
  commissionUsd,
  marginUsd,
  roundLots,
  valuePerPriceUnit,
  type PendingType,
  type Quote,
  type QuoteLookup,
  type Side,
} from "@/lib/trading/math";
import { faNum, toAsciiDigits } from "@/lib/format";
import { cn } from "@/lib/cn";
import type { DraftOrder } from "./chart/engine";
import { lots as fmtLots, px, usd } from "./format";

export type Ticket = {
  open: boolean;
  side: Side;
  mode: "market" | "pending";
  price: string;
  sl: string;
  tp: string;
  sizing: "risk" | "lots";
  riskPct: string;
  volume: string;
  kind?: "limit" | "stop";
};

export const newTicket = (): Ticket => ({
  open: false,
  side: "buy",
  mode: "market",
  price: "",
  sl: "",
  tp: "",
  sizing: "risk",
  riskPct: "1",
  volume: "0.10",
});

export const closedTicket = (t: Ticket): Ticket => ({ ...t, open: false, mode: "market", price: "", sl: "", tp: "", kind: undefined });

export const phoneTicket = (t: Ticket, side: Side): Ticket => ({ ...t, open: true, side, mode: "market", kind: undefined, price: "", sl: "", tp: "", sizing: "lots" });

export function pendingStart(inst: Instrument, side: Side, kind: "limit" | "stop", q: Quote) {
  const ref = side === "buy" ? q.ask : q.bid;
  const d = startDistance(inst, ref);
  const up = (side === "buy") === (kind === "stop");
  return (up ? ref + d : ref - d).toFixed(inst.digits);
}

export function stopStart(inst: Instrument, side: Side, entry: number, which: "sl" | "tp") {
  const d = startDistance(inst, entry) * (which === "tp" ? 2 : 1);
  const up = (side === "buy") === (which === "tp");
  return (up ? entry + d : entry - d).toFixed(inst.digits);
}

const num = (s: string) => {
  const n = Number(toAsciiDigits(s).replace(/[,٬\s]/g, "").replace("٫", "."));
  return s.trim() && Number.isFinite(n) ? n : null;
};

const startDistance = (inst: Instrument, price: number) => Math.max(inst.pip * 20, price * 0.002);

export function openTicket(t: Ticket, side: Side, inst: Instrument, q: Quote): Ticket {
  const fix = (n: number) => n.toFixed(inst.digits);
  if (t.open) {
    if (t.side === side) return t;
    const entry = t.mode === "pending" ? num(t.price) : t.side === "buy" ? q.ask : q.bid;
    const sl = num(t.sl);
    const tp = num(t.tp);
    return {
      ...t,
      side,
      sl: entry !== null && sl !== null ? fix(2 * entry - sl) : "",
      tp: entry !== null && tp !== null ? fix(2 * entry - tp) : "",
    };
  }
  const ref = side === "buy" ? q.ask : q.bid;
  const d = (side === "buy" ? 1 : -1) * startDistance(inst, ref);
  return { ...t, open: true, side, mode: "market", price: "", sl: fix(ref - d), tp: fix(ref + 2 * d) };
}

export function pendingTypeOf(side: Side, price: number, q: Quote): PendingType {
  if (side === "buy") return price < q.ask ? "buy_limit" : "buy_stop";
  return price > q.bid ? "sell_limit" : "sell_stop";
}

const TYPE_TITLE: Record<PendingType, string> = { buy_limit: "Buy Limit", buy_stop: "Buy Stop", sell_limit: "Sell Limit", sell_stop: "Sell Stop" };
const TYPE_FA: Record<PendingType, string> = { buy_limit: "خرید لیمیت", buy_stop: "خرید استاپ", sell_limit: "فروش لیمیت", sell_stop: "فروش استاپ" };

export type TicketPlan = {
  entry: number | null;
  sl: number | null;
  tp: number | null;
  volume: number | null;
  type: PendingType | null;
  riskUsd: number | null;
  rewardUsd: number | null;
  marginUsd: number | null;
  riskPct: number | null;
  problem: string | null;
};

export function planTicket(t: Ticket, inst: Instrument, q: Quote | undefined, lookup: QuoteLookup, balanceCents: number, leverage: number): TicketPlan {
  const market = q ? (t.side === "buy" ? q.ask : q.bid) : null;
  const entry = t.mode === "market" ? market : num(t.price);
  const sl = num(t.sl);
  const tp = num(t.tp);
  const balance = balanceCents / 100;
  const perLot = valuePerPriceUnit(inst, 1, lookup);

  let volume: number | null = null;
  let volumeError: string | null = null;
  if (t.sizing === "risk") {
    const pct = num(t.riskPct);
    if (pct === null || pct <= 0 || pct > 10) volumeError = "درصد ریسک باید بیشتر از ۰ و حداکثر ۱۰ باشد.";
    else if (entry === null || sl === null || entry === sl) volumeError = "برای حجم بر اساس ریسک، حد ضرر لازم است؛ یا حجم را به لات وارد کنید.";
    else if (perLot) {
      const raw = (balance * (pct / 100)) / (Math.abs(entry - sl) * perLot);
      const check = checkVolume(inst, roundLots(Math.max(inst.minLot, Math.floor(raw / inst.lotStep + 1e-9) * inst.lotStep), inst.lotStep));
      if ("error" in check) volumeError = check.error;
      else volume = check.volume;
    }
  } else {
    const v = num(t.volume);
    const check = v === null ? { error: "حجم معامله را وارد کنید." } : checkVolume(inst, v);
    if ("error" in check) volumeError = check.error;
    else volume = check.volume;
  }

  const vpu = volume !== null && perLot ? perLot * volume : null;
  const dir = t.side === "buy" ? 1 : -1;
  const type = t.mode === "pending" && entry !== null && q ? (t.kind ? (`${t.side}_${t.kind}` as PendingType) : pendingTypeOf(t.side, entry, q)) : null;
  const riskUsd = vpu !== null && entry !== null && sl !== null ? (entry - sl) * dir * vpu : null;

  let problem: string | null =
    t.mode === "pending" && entry === null
      ? "قیمت ورود را وارد کنید."
      : t.sl.trim() && sl === null
        ? "حد ضرر نامعتبر است."
        : t.tp.trim() && tp === null
          ? "حد سود نامعتبر است."
          : volumeError;
  if (!problem && q && entry !== null) {
    if (type) problem = checkPendingPrice(type, entry, q);
    problem ??= checkStops(t.side, t.mode === "market" ? closePriceOf(t.side, q) : entry, sl, tp);
  }

  return {
    entry,
    sl,
    tp,
    volume,
    type,
    riskUsd,
    rewardUsd: vpu !== null && entry !== null && tp !== null ? (tp - entry) * dir * vpu : null,
    marginUsd: volume !== null && entry !== null ? marginUsd(inst, volume, entry, leverage, lookup) : null,
    riskPct: riskUsd !== null && balance > 0 ? (riskUsd / balance) * 100 : null,
    problem,
  };
}

export function draftOf(t: Ticket, plan: TicketPlan): DraftOrder | null {
  if (!t.open || plan.entry === null || plan.sl === null || plan.tp === null) return null;
  const risk = plan.riskUsd ?? 0;
  const reward = plan.rewardUsd ?? 0;
  return {
    side: t.side,
    entry: plan.entry,
    sl: plan.sl,
    tp: plan.tp,
    title: plan.type ? TYPE_TITLE[plan.type] : t.side === "buy" ? "Buy Market" : "Sell Market",
    lots: plan.volume ?? 0,
    riskUsd: Math.max(0, risk),
    rewardUsd: Math.max(0, reward),
    rr: risk > 0 ? reward / risk : 0,
  };
}

function Field({
  id,
  label,
  value,
  onChange,
  tone,
  title,
  placeholder,
  className,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  tone?: string;
  title?: string;
  placeholder?: string;
  className?: string;
}) {
  const [typing, setTyping] = useState<string | null>(null);
  return (
    <label htmlFor={id} title={title} className="flex items-center gap-1.5 rounded-xl border border-line bg-surface-2/60 px-2 py-1 focus-within:border-brand">
      <span className={cn("text-[11px] font-bold", tone ?? "text-ink-2")}>{label}</span>
      <input
        id={id}
        className={cn("w-[5.5rem] bg-transparent font-mono text-[13px] font-semibold tabular-nums outline-none placeholder:text-muted", className)}
        dir="ltr"
        inputMode="decimal"
        autoComplete="off"
        value={typing ?? value}
        placeholder={placeholder}
        onFocus={() => setTyping(value)}
        onBlur={() => setTyping(null)}
        onChange={(e) => {
          setTyping(e.target.value);
          onChange(e.target.value);
        }}
      />
    </label>
  );
}

export function TicketLine({
  inst,
  ticket,
  setTicket,
  plan,
  commissionPerLot,
  dailyLeftCents,
  freeMarginCents,
  disabledReason,
  onSubmit,
  onCancel,
}: {
  inst: Instrument;
  ticket: Ticket;
  setTicket: (patch: Partial<Ticket>) => void;
  plan: TicketPlan;
  commissionPerLot: number;
  dailyLeftCents: number;
  freeMarginCents: number | null;
  disabledReason: string | null;
  onSubmit: () => Promise<void>;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const buy = ticket.side === "buy";
  const title = plan.type ? TYPE_FA[plan.type] : buy ? "خرید مارکت" : "فروش مارکت";
  const rr = plan.riskUsd !== null && plan.riskUsd > 0 && plan.rewardUsd !== null ? plan.rewardUsd / plan.riskUsd : null;
  const dailyShare = plan.riskUsd !== null && plan.riskUsd > 0 && dailyLeftCents > 0 ? ((plan.riskUsd * 100) / dailyLeftCents) * 100 : null;
  const noMargin = plan.marginUsd !== null && freeMarginCents !== null && plan.marginUsd * 100 > freeMarginCents;
  const commission = plan.volume !== null && commissionPerLot > 0 ? commissionUsd(commissionPerLot, plan.volume) : null;
  const warning =
    plan.problem ??
    disabledReason ??
    (noMargin ? "مارجین آزاد حساب برای این حجم کافی نیست." : null) ??
    (dailyShare !== null && dailyShare >= 100 ? "اگر حد ضرر این معامله فعال شود، از حد ضرر روزانه عبور می‌کنید و چالش ناموفق می‌شود." : null) ??
    (ticket.sl.trim() ? null : "این معامله حد ضرر ندارد؛ ضرر آن فقط با حد ضرر روزانه و کلی چالش محدود می‌شود.");
  const blocking = Boolean(plan.problem || disabledReason);

  return (
    <form
      aria-label="سفارش جدید"
      className="flex flex-wrap items-center gap-2 border-t border-line bg-surface px-3 py-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await onSubmit();
        } finally {
          setBusy(false);
        }
      }}
    >
      <span
        className={cn("rounded-lg px-2 py-1 text-xs font-bold", buy ? "bg-good-soft text-good" : "bg-bad-soft text-bad")}
        title="نوع سفارش از جای قیمت ورود نسبت به قیمت فعلی تشخیص داده می‌شود"
      >
        {title}
      </span>
      <Field
        id="ticket-entry"
        label="ورود"
        value={ticket.mode === "pending" ? ticket.price : px(inst, plan.entry)}
        onChange={(price) => setTicket({ mode: "pending", price })}
        title="قیمت دیگری بنویسید تا سفارش لیمیت یا استاپ شود"
      />
      {ticket.mode === "pending" ? (
        <button
          type="button"
          onClick={() => setTicket({ mode: "market", price: "" })}
          className="rounded-lg border border-line px-2 py-1 text-xs text-ink-2 hover:border-brand hover:text-ink"
          title="ورود با قیمت فعلی بازار"
        >
          قیمت بازار
        </button>
      ) : null}
      <Field id="ticket-sl" label="SL" tone="text-bad" value={ticket.sl} onChange={(sl) => setTicket({ sl })} placeholder="بدون" />
      <Field id="ticket-tp" label="TP" tone="text-good" value={ticket.tp} onChange={(tp) => setTicket({ tp })} placeholder="بدون" />
      <Field
        id="ticket-lots"
        label="لات"
        className="w-14"
        value={ticket.sizing === "lots" ? ticket.volume : plan.volume !== null ? fmtLots(plan.volume) : ""}
        onChange={(volume) => setTicket({ sizing: "lots", volume })}
        title="با نوشتن حجم، اندازه معامله به‌جای درصد ریسک با لات تعیین می‌شود"
      />
      <span className="text-xs text-muted">
        R:R{" "}
        <b className="font-mono text-ink" dir="ltr">
          {rr !== null ? rr.toFixed(2) : "—"}
        </b>
        {" · "}ریسک{" "}
        <b className="font-mono text-bad" dir="ltr">
          {usd(plan.riskUsd)}
        </b>
        {" · "}مارجین{" "}
        <b className={cn("font-mono", noMargin ? "text-bad" : "text-ink")} dir="ltr">
          {usd(plan.marginUsd)}
        </b>
        {commission !== null ? (
          <>
            {" · "}
            <span title={`${faNum(commissionPerLot, 2)} دلار برای هر لات، هنگام بستن پوزیشن`}>
              کمیسیون{" "}
              <b className="font-mono text-ink" dir="ltr">
                {usd(commission)}
              </b>
            </span>
          </>
        ) : null}
        {dailyShare !== null ? (
          <>
            {" · "}
            <span className={cn(dailyShare >= 100 ? "font-bold text-bad" : dailyShare >= 50 ? "font-semibold text-warn" : undefined)}>
              {faNum(Number(Math.min(dailyShare, 999).toFixed(dailyShare < 10 ? 1 : 0)), 1)}٪ از ضرر مجاز امروز
            </span>
          </>
        ) : null}
      </span>
      <div className="ms-auto flex items-center gap-1.5">
        <button
          type="submit"
          disabled={blocking || busy || plan.volume === null}
          className={cn(
            "inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-sm font-semibold text-paper transition hover:brightness-110 disabled:opacity-50",
            buy ? "bg-good" : "bg-bad",
          )}
        >
          {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Send className="size-4 -scale-x-100" aria-hidden />}
          ثبت معامله
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex size-9 items-center justify-center rounded-lg text-ink-2 hover:bg-surface-2 hover:text-ink"
          aria-label="لغو سفارش"
          title="لغو (Esc)"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
      {warning ? (
        <p role={blocking ? "alert" : undefined} className={cn("w-full text-end text-[11px]", blocking || noMargin ? "text-bad" : "text-warn")}>
          {warning}
        </p>
      ) : null}
    </form>
  );
}

const RISK_STEP = 0.25;

export function OrderBar({
  inst,
  quote,
  ticket,
  setTicket,
  plan,
  disabledReason,
  onSide,
  openCount,
  positionsOpen,
  onTogglePositions,
  quickEntry,
  onQuickEntry,
  busy,
}: {
  inst: Instrument;
  quote: Quote | undefined;
  ticket: Ticket;
  setTicket: (patch: Partial<Ticket>) => void;
  plan: TicketPlan;
  disabledReason: string | null;
  onSide: (side: Side) => void;
  openCount: number;
  positionsOpen: boolean;
  onTogglePositions: () => void;
  quickEntry: boolean;
  onQuickEntry: (on: boolean) => void;
  busy?: boolean;
}) {
  const riskText = ticket.sizing === "risk" ? ticket.riskPct : plan.riskPct !== null ? String(Math.round(plan.riskPct * 100) / 100) : "";
  const stepRisk = (delta: number) => {
    const base = num(riskText) ?? 1;
    const next = Math.min(10, Math.max(RISK_STEP, Math.round((base + delta) / RISK_STEP) * RISK_STEP));
    setTicket({ sizing: "risk", riskPct: String(next) });
  };
  const stepLots = (dir: 1 | -1) => {
    const now = num(ticket.volume) ?? inst.minLot;
    const next = roundLots(Math.min(inst.maxLot, Math.max(inst.minLot, now + dir * inst.lotStep)), inst.lotStep);
    setTicket({ sizing: "lots", volume: fmtLots(next) });
  };
  const sideButton = (side: Side) => {
    const buy = side === "buy";
    const price = quote ? (buy ? quote.ask : quote.bid) : null;
    return (
      <button
        type="button"
        onClick={() => onSide(side)}
        disabled={Boolean(disabledReason) || !quote || busy}
        aria-pressed={ticket.open && ticket.side === side}
        title={
          disabledReason ??
          (quickEntry
            ? `${buy ? "خرید" : "فروش"} فوری ${ticket.volume} لات با قیمت ${buy ? "Ask" : "Bid"}، بدون حد ضرر و سود`
            : buy
              ? "خرید با قیمت Ask"
              : "فروش با قیمت Bid")
        }
        className={cn(
          "inline-flex h-9 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-paper transition hover:brightness-110 disabled:opacity-50",
          "max-lg:h-12 max-lg:flex-col max-lg:justify-center max-lg:gap-0 max-lg:px-2",
          buy ? "order-1 bg-good" : "order-3 bg-bad lg:order-2",
          ticket.open && ticket.side === side && (buy ? "ring-2 ring-good/40 ring-offset-1 ring-offset-surface" : "ring-2 ring-bad/40 ring-offset-1 ring-offset-surface"),
        )}
      >
        {buy ? "خرید" : "فروش"}
        <span className="font-mono text-[13px] tabular-nums" dir="ltr">
          {px(inst, price)}
        </span>
      </button>
    );
  };

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line bg-surface-2/50 px-3 py-2">
      <button
        type="button"
        onClick={onTogglePositions}
        aria-expanded={positionsOpen}
        className={cn("inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs text-ink-2 hover:bg-surface-2 hover:text-ink", positionsOpen && "text-ink")}
      >
        {positionsOpen ? <ChevronDown className="size-4" aria-hidden /> : <ChevronUp className="size-4" aria-hidden />}
        پوزیشن‌ها و سفارش‌ها ({faNum(openCount)})
      </button>
      {disabledReason ? <span className="text-xs text-muted">{disabledReason}</span> : null}

      <div className="order-last grid w-full grid-cols-[1fr_auto_1fr] items-center gap-2 lg:order-none lg:ms-auto lg:flex lg:w-auto lg:flex-wrap">
        {sideButton("buy")}
        <div
          className={cn("order-2 flex items-center gap-0.5 rounded-xl border border-line bg-surface px-1 py-0.5", quickEntry ? "lg:order-3 lg:py-0" : "lg:hidden")}
          dir="ltr"
          title={quickEntry ? "حجم هر معامله به لات" : undefined}
        >
          <button type="button" onClick={() => stepLots(-1)} className="inline-flex size-9 items-center justify-center rounded-lg active:bg-surface-2" aria-label="کم کردن حجم">
            <Minus className="size-4" aria-hidden />
          </button>
          <label htmlFor="bar-lots" className="sr-only">
            حجم به لات
          </label>
          <input
            id="bar-lots"
            className="w-14 bg-transparent text-center font-mono text-[15px] font-bold tabular-nums outline-none"
            inputMode="decimal"
            autoComplete="off"
            value={ticket.volume}
            onChange={(e) => setTicket({ sizing: "lots", volume: e.target.value })}
          />
          <button type="button" onClick={() => stepLots(1)} className="inline-flex size-9 items-center justify-center rounded-lg active:bg-surface-2" aria-label="زیاد کردن حجم">
            <Plus className="size-4" aria-hidden />
          </button>
        </div>
        <div
          className={cn("order-2 flex items-center gap-1 rounded-xl border border-line bg-surface px-1 py-0.5 max-lg:hidden lg:order-3", quickEntry && "lg:hidden")}
          title="درصد بالانس که با فعال شدن حد ضرر از دست می‌رود"
        >
          <button type="button" onClick={() => stepRisk(-RISK_STEP)} className="inline-flex size-7 items-center justify-center rounded-lg hover:bg-surface-2" aria-label="کم کردن ریسک">
            <Minus className="size-3.5" aria-hidden />
          </button>
          <label htmlFor="risk-pct" className="text-[11px] text-muted">
            ریسک
          </label>
          <input
            id="risk-pct"
            className="w-11 bg-transparent text-center font-mono text-[13px] font-bold tabular-nums outline-none max-lg:w-9"
            dir="ltr"
            inputMode="decimal"
            autoComplete="off"
            value={riskText}
            onChange={(e) => setTicket({ sizing: "risk", riskPct: e.target.value })}
          />
          <span className="text-xs text-muted">٪</span>
          <button type="button" onClick={() => stepRisk(RISK_STEP)} className="inline-flex size-7 items-center justify-center rounded-lg hover:bg-surface-2" aria-label="زیاد کردن ریسک">
            <Plus className="size-3.5" aria-hidden />
          </button>
        </div>
        {sideButton("sell")}
      </div>
      <div className="ms-auto flex items-center gap-3 lg:ms-0">
        <label
          className={cn(
            "inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-xs max-lg:hidden",
            quickEntry ? "bg-warn-soft font-semibold text-ink" : "text-ink-2 hover:bg-surface-2",
          )}
          title="روشن: خرید و فروش با یک کلیک و فقط با حجم (لات)، بدون ابزار ریسک به ریوارد و درصد ریسک؛ حد سود و ضرر را بعد با کشیدن خط ورود پوزیشن روی چارت بگذارید"
        >
          <input type="checkbox" checked={quickEntry} onChange={(e) => onQuickEntry(e.target.checked)} className="size-3.5 accent-[var(--brand)]" />
          <Zap className={cn("size-3.5", quickEntry ? "text-warn" : "text-muted")} aria-hidden />
          ورود سریع با لات
        </label>
        {!ticket.open && !quickEntry ? (
          <span className="text-xs text-muted max-lg:hidden" title="بر اساس درصد ریسک و حد ضرر پیشنهادی (۲۰ پیپ یا ۰٫۲٪ قیمت)">
            حجم ≈{" "}
            <b className="font-mono text-ink" dir="ltr">
              {plan.volume !== null ? fmtLots(plan.volume) : "—"}
            </b>{" "}
            لات
          </span>
        ) : null}
        {quote ? (
          <span className="font-mono text-[11px] text-muted" dir="ltr" title="اسپرد">
            spread {((quote.ask - quote.bid) / inst.pip).toFixed(1)}
          </span>
        ) : null}
      </div>
    </div>
  );
}
