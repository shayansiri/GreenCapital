"use client";

import { useEffect, useRef, useState } from "react";
import { LoaderCircle, Minus, Plus, X } from "lucide-react";
import type { Instrument } from "@/lib/trading/instruments";
import { checkVolume, commissionUsd, roundLots, type Quote, type Side } from "@/lib/trading/math";
import { faNum, toAsciiDigits } from "@/lib/format";
import { cn } from "@/lib/cn";
import { pendingStart, stopStart, type Ticket, type TicketPlan } from "./order-panel";
import { lots as fmtLots, px, usd } from "./format";

const num = (s: string) => {
  const n = Number(toAsciiDigits(s).replace(/[,٬\s]/g, "").replace("٫", "."));
  return s.trim() && Number.isFinite(n) ? n : null;
};

function StepButton({ onStep, label, children, className }: { onStep: () => void; label: string; children: React.ReactNode; className?: string }) {
  const timers = useRef<{ wait?: ReturnType<typeof setTimeout>; repeat?: ReturnType<typeof setInterval> }>({});
  const step = useRef(onStep);
  step.current = onStep;
  const stop = () => {
    clearTimeout(timers.current.wait);
    clearInterval(timers.current.repeat);
  };
  useEffect(() => stop, []);
  return (
    <button
      type="button"
      aria-label={label}
      className={cn("inline-flex size-11 shrink-0 touch-none items-center justify-center rounded-xl bg-surface-2 text-ink-2 select-none active:bg-line", className)}
      onPointerDown={(e) => {
        e.preventDefault();
        step.current();
        timers.current.wait = setTimeout(() => {
          timers.current.repeat = setInterval(() => step.current(), 70);
        }, 400);
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          step.current();
        }
      }}
    >
      {children}
    </button>
  );
}

function Stepper({
  id,
  label,
  value,
  onChange,
  onStep,
  placeholder,
  tone,
  clearable,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  onStep: (dir: 1 | -1) => void;
  placeholder?: string;
  tone?: string;
  clearable?: boolean;
}) {
  return (
    <div className="grid min-w-0 gap-1">
      <div className="flex items-center justify-between">
        <label htmlFor={id} className={cn("text-xs font-semibold", tone ?? "text-ink-2")}>
          {label}
        </label>
        {clearable && value ? (
          <button type="button" onClick={() => onChange("")} className="text-[11px] text-muted underline-offset-4 hover:underline">
            حذف
          </button>
        ) : null}
      </div>
      <div className="flex items-center gap-2" dir="ltr">
        <StepButton onStep={() => onStep(-1)} label={`کم کردن ${label}`}>
          <Minus className="size-4" aria-hidden />
        </StepButton>
        <input
          id={id}
          className="h-11 w-0 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 text-center font-mono text-base font-semibold tabular-nums outline-none placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:text-muted focus:border-brand"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
        <StepButton onStep={() => onStep(1)} label={`زیاد کردن ${label}`}>
          <Plus className="size-4" aria-hidden />
        </StepButton>
      </div>
    </div>
  );
}

const KINDS: { id: "market" | "limit" | "stop"; label: string }[] = [
  { id: "market", label: "مارکت" },
  { id: "limit", label: "لیمیت" },
  { id: "stop", label: "استاپ" },
];

export function OrderSheet({
  inst,
  quote,
  ticket,
  setTicket,
  plan,
  commissionPerLot,
  freeMarginCents,
  disabledReason,
  onSubmit,
  onCancel,
}: {
  inst: Instrument;
  quote: Quote | undefined;
  ticket: Ticket;
  setTicket: (patch: Partial<Ticket>) => void;
  plan: TicketPlan;
  commissionPerLot: number;
  freeMarginCents: number | null;
  disabledReason: string | null;
  onSubmit: () => Promise<void>;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const buy = ticket.side === "buy";
  const kind: "market" | "limit" | "stop" = ticket.mode === "market" ? "market" : (ticket.kind ?? "limit");
  const point = 10 ** -inst.digits;
  const fix = (n: number) => n.toFixed(inst.digits);
  const entry = plan.entry ?? (quote ? (buy ? quote.ask : quote.bid) : null);

  const setKind = (k: "market" | "limit" | "stop") => {
    if (k === "market") setTicket({ mode: "market", kind: undefined, price: "" });
    else if (quote) setTicket({ mode: "pending", kind: k, price: pendingStart(inst, ticket.side, k, quote) });
  };
  const setSide = (side: Side) => {
    if (side === ticket.side) return;
    const price = ticket.mode === "pending" && quote ? pendingStart(inst, side, ticket.kind ?? "limit", quote) : "";
    setTicket({ side, price, sl: "", tp: "" });
  };
  const stepLots = (dir: 1 | -1) => {
    const now = num(ticket.volume) ?? inst.minLot;
    const next = roundLots(Math.min(inst.maxLot, Math.max(inst.minLot, now + dir * inst.lotStep)), inst.lotStep);
    setTicket({ sizing: "lots", volume: fmtLots(next) });
  };
  const stepPrice = (field: "price" | "sl" | "tp", dir: 1 | -1) => {
    const current = num(ticket[field]);
    if (current === null) {
      if (field === "price" && quote) setTicket({ price: pendingStart(inst, ticket.side, ticket.kind ?? "limit", quote) });
      else if (field !== "price" && entry !== null) setTicket({ [field]: stopStart(inst, ticket.side, entry, field) });
      return;
    }
    setTicket({ [field]: fix(Math.max(point, current + dir * point)) });
  };

  const vol = num(ticket.volume);
  const volCheck = vol === null ? null : checkVolume(inst, vol);
  const commission = plan.volume !== null && commissionPerLot > 0 ? commissionUsd(commissionPerLot, plan.volume) : null;
  const noMargin = plan.marginUsd !== null && freeMarginCents !== null && plan.marginUsd * 100 > freeMarginCents;
  const problem = plan.problem ?? disabledReason ?? (noMargin ? "مارجین آزاد حساب برای این حجم کافی نیست." : null);
  const title = `${buy ? "خرید" : "فروش"} ${kind === "market" ? "مارکت" : kind === "limit" ? "لیمیت" : "استاپ"}`;

  return (
    <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label={`سفارش جدید ${inst.id}`}>
      <button type="button" className="absolute inset-0 bg-black/40" aria-label="بستن" onClick={onCancel} />
      <form
        className="absolute inset-x-0 bottom-0 grid max-h-[88dvh] gap-4 overflow-y-auto rounded-t-3xl border-t border-line bg-surface px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_-20px_50px_-20px_rgb(0_0_0/0.5)]"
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
        <div aria-hidden className="mx-auto h-1 w-10 rounded-full bg-line-strong" />
        <div className="flex items-center justify-between gap-3">
          <div className="grid">
            <span className="font-mono text-lg font-bold" dir="ltr">
              {inst.id}
            </span>
            <span className="text-xs text-muted">{inst.name}</span>
          </div>
          <div className="flex items-center gap-3 font-mono text-sm font-bold tabular-nums" dir="ltr">
            <span className="text-bad">{px(inst, quote?.bid ?? null)}</span>
            <span className="text-good">{px(inst, quote?.ask ?? null)}</span>
          </div>
          <button type="button" onClick={onCancel} className="inline-flex size-10 items-center justify-center rounded-xl text-ink-2 hover:bg-surface-2" aria-label="بستن">
            <X className="size-5" aria-hidden />
          </button>
        </div>

        <div className="grid gap-2">
          <span className="text-xs font-semibold text-ink-2">نوع سفارش</span>
          <div className="grid grid-cols-3 gap-1 rounded-2xl bg-surface-2 p-1" role="radiogroup" aria-label="نوع سفارش">
            {KINDS.map((k) => (
              <button
                key={k.id}
                type="button"
                role="radio"
                aria-checked={kind === k.id}
                onClick={() => setKind(k.id)}
                className={cn("h-10 rounded-xl text-sm font-semibold transition", kind === k.id ? "bg-surface text-ink shadow-sm" : "text-muted")}
              >
                {k.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-1 rounded-2xl bg-surface-2 p-1" role="radiogroup" aria-label="جهت معامله">
            {(["sell", "buy"] as Side[]).map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={ticket.side === s}
                onClick={() => setSide(s)}
                className={cn(
                  "h-10 rounded-xl text-sm font-semibold transition",
                  ticket.side === s ? (s === "buy" ? "bg-good text-paper" : "bg-bad text-paper") : "text-muted",
                )}
              >
                {s === "buy" ? "خرید (Buy)" : "فروش (Sell)"}
              </button>
            ))}
          </div>
        </div>

        <Stepper id="sheet-lots" label="حجم (لات)" value={ticket.volume} onChange={(v) => setTicket({ sizing: "lots", volume: v })} onStep={stepLots} />
        {volCheck && "error" in volCheck ? <p className="-mt-2 text-xs text-bad">{volCheck.error}</p> : null}

        {kind !== "market" ? (
          <Stepper id="sheet-price" label={`قیمت ${title}`} value={ticket.price} onChange={(price) => setTicket({ price })} onStep={(d) => stepPrice("price", d)} />
        ) : null}

        <div className="grid gap-3">
          <Stepper
            id="sheet-sl"
            label="حد ضرر (SL)"
            tone="text-bad"
            value={ticket.sl}
            onChange={(sl) => setTicket({ sl })}
            onStep={(d) => stepPrice("sl", d)}
            placeholder="ندارد"
            clearable
          />
          <Stepper
            id="sheet-tp"
            label="حد سود (TP)"
            tone="text-good"
            value={ticket.tp}
            onChange={(tp) => setTicket({ tp })}
            onStep={(d) => stepPrice("tp", d)}
            placeholder="ندارد"
            clearable
          />
        </div>

        <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-2xl bg-surface-2/70 p-3 text-xs">
          <div className="flex justify-between gap-2">
            <dt className="text-muted">ریسک</dt>
            <dd className="font-mono font-semibold text-bad" dir="ltr">
              {usd(plan.riskUsd)}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted">سود هدف</dt>
            <dd className="font-mono font-semibold text-good" dir="ltr">
              {usd(plan.rewardUsd)}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted">مارجین</dt>
            <dd className={cn("font-mono font-semibold", noMargin ? "text-bad" : "text-ink")} dir="ltr">
              {usd(plan.marginUsd)}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted">اسپرد</dt>
            <dd className="font-mono font-semibold text-ink" dir="ltr">
              {quote ? ((quote.ask - quote.bid) / inst.pip).toFixed(1) : "—"}
            </dd>
          </div>
          {commission !== null ? (
            <div className="col-span-2 flex justify-between gap-2" title={`${faNum(commissionPerLot, 2)} دلار برای هر لات، هنگام بستن پوزیشن`}>
              <dt className="text-muted">کمیسیون</dt>
              <dd className="font-mono font-semibold text-ink" dir="ltr">
                {usd(commission)}
              </dd>
            </div>
          ) : null}
        </dl>

        {problem ? (
          <p role="alert" className="-mt-1 text-sm text-bad">
            {problem}
          </p>
        ) : !ticket.sl.trim() ? (
          <p className="-mt-1 text-xs text-warn">این معامله حد ضرر ندارد؛ ضرر آن فقط با حد ضرر روزانه و کلی چالش محدود می‌شود.</p>
        ) : null}

        <button
          type="submit"
          disabled={Boolean(problem) || busy || plan.volume === null}
          className={cn(
            "inline-flex h-13 items-center justify-center gap-2 rounded-2xl text-base font-bold text-paper transition active:brightness-95 disabled:opacity-50",
            buy ? "bg-good" : "bg-bad",
          )}
        >
          {busy ? <LoaderCircle className="size-5 animate-spin" aria-hidden /> : null}
          {kind === "market" ? `${title} · ${plan.volume !== null ? fmtLots(plan.volume) : "—"} لات` : `ثبت ${title} · ${plan.volume !== null ? fmtLots(plan.volume) : "—"} لات`}
        </button>
      </form>
    </div>
  );
}
