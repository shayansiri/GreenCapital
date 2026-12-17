"use client";

import { useEffect, useState } from "react";
import { LoaderCircle, Pencil, Plus, Trash2, X } from "lucide-react";
import { INSTRUMENT_MAP, unitFa, type Instrument } from "@/lib/trading/instruments";
import { faNum, money, toAsciiDigits } from "@/lib/format";
import { cn } from "@/lib/cn";
import { MAX_TP_LEVELS, SHORT_TRADE_PHASES, checkTpLevels, maxTrailPips, roundLots, shareOfLots, type TpLevel } from "@/lib/trading/math";
import { SHORT_TRADE_SECONDS } from "@/config/business";
import type { AccountSnapshot, LiveOrder, PositionView } from "@/server/trading/engine";
import { Modal } from "@/components/ui/modal";
import { buttonClass } from "@/components/ui/button";
import { AdjustableTable } from "@/components/ui/adjustable-table";
import type { BalanceAdjustmentRow, ClosedTrade, PositionExtras } from "./use-terminal";
import { lots, px, timeText, usdCents } from "./format";

const SIDE_FA = { buy: "خرید", sell: "فروش" } as const;
const TYPE_FA = { buy_limit: "خرید لیمیت", buy_stop: "خرید استاپ", sell_limit: "فروش لیمیت", sell_stop: "فروش استاپ" } as const;
const REASON_FA = { manual: "دستی", sl: "حد ضرر", tp: "حد سود", breach: "عبور از حد ضرر چالش", admin: "پشتیبانی", profit_cap: "سقف سود روزانه", floating_risk: "ریسک شناور", demo_refill: "موجودی تمام شد", tournament_end: "پایان تورنومنت", target: "رسیدن به هدف", expired: "پایان مهلت", news: "اخبار مهم" } as const;

const Spinner = () => <LoaderCircle className="size-4 animate-spin" aria-hidden />;

const Num = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <span className={cn("font-mono tabular-nums", className)} dir="ltr">
    {children}
  </span>
);

function CardButton({ label, danger, disabled, onClick, children }: { label: string; danger?: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-label={label}
      className={cn(
        "inline-flex size-9 items-center justify-center rounded-lg border border-line text-ink-2 active:scale-95 disabled:opacity-50",
        danger ? "active:bg-bad-soft active:text-bad" : "active:bg-surface-2",
      )}
    >
      {children}
    </button>
  );
}

const num = (s: string) => {
  const n = Number(toAsciiDigits(s).trim());
  return s.trim() && Number.isFinite(n) && n > 0 ? n : null;
};

type Editing = { kind: "position"; item: PositionView } | { kind: "order"; item: LiveOrder };

function suggestTrail(inst: Instrument, p: PositionView) {
  const price = p.currentPrice ?? p.openPrice;
  const d = p.sl !== null && Math.abs(price - p.sl) >= inst.pip ? Math.abs(price - p.sl) : Math.max(inst.pip * 20, price * 0.002);
  return String(Math.min(maxTrailPips(inst), Math.round((d / inst.pip) * 10) / 10));
}

const fa = (n: number) => n.toLocaleString("fa-IR");
const pctText = (n: number) => String(Number(n.toFixed(2)));

type TpRow = { price: string; pct: string };

function lotsForShare(inst: Instrument, volume: number, pct: number | null) {
  if (pct === null || pct >= 100) return null;
  const v = roundLots((volume * pct) / 100, inst.lotStep);
  return v >= inst.minLot ? v : null;
}

function stepOf(inst: Instrument, p: PositionView, sl: number | null) {
  if (sl !== null && Math.abs(p.openPrice - sl) >= inst.pip) return Math.abs(p.openPrice - sl);
  return Math.max(inst.pip * 20, (p.currentPrice ?? p.openPrice) * 0.002);
}

function spreadSteps(inst: Instrument, p: PositionView, tp: string, sl: number | null, total: number): { rows: TpRow[]; tp: string } {
  const dir = p.side === "buy" ? 1 : -1;
  const ref = p.currentPrice ?? p.openPrice;
  const target = num(tp);
  let start = ref;
  let step: number;
  if (target !== null && dir * (target - ref) > 0) step = (target - ref) / total;
  else {
    step = stepOf(inst, p, sl);
    if (dir * (ref - p.openPrice) <= 0) start = p.openPrice;
  }
  const fmt = (n: number) => n.toFixed(inst.digits);
  const pct = pctText(100 / total);
  return {
    rows: Array.from({ length: total - 1 }, (_, i) => ({ price: fmt(start + dir * (i + 1) * step), pct })),
    tp: target !== null && dir * (target - ref) > 0 ? tp : fmt(start + dir * total * step),
  };
}

function TpLevelsEditor({
  inst,
  position,
  rows,
  setRows,
  tp,
  setTp,
  sl,
  error,
}: {
  inst: Instrument;
  position: PositionView;
  rows: TpRow[];
  setRows: (rows: TpRow[]) => void;
  tp: string;
  setTp: (tp: string) => void;
  sl: number | null;
  error: string | null;
}) {
  const dir = position.side === "buy" ? 1 : -1;
  const ref = position.currentPrice ?? position.openPrice;
  const fmt = (n: number) => n.toFixed(inst.digits);
  const shares = rows.map((r) => num(r.pct));
  const levelLots = shares.map((pct) => lotsForShare(inst, position.volume, pct));
  const used = levelLots.reduce<number>((sum, v) => sum + (v ?? 0), 0);
  const rest = roundLots(position.volume - used, inst.lotStep);
  const restPct = Math.max(0, 100 - shares.reduce<number>((sum, v) => sum + (v ?? 0), 0));

  const preset = (total: number) => {
    const next = spreadSteps(inst, position, tp, sl, total);
    setRows(next.rows);
    setTp(next.tp);
  };

  const addRow = () => {
    const last = rows.length ? num(rows[rows.length - 1].price) : null;
    const from = last ?? (dir * (ref - position.openPrice) > 0 ? ref : position.openPrice);
    const target = num(tp);
    const price = target !== null && dir * (target - from) > inst.pip ? from + (target - from) / 2 : from + dir * stepOf(inst, position, sl);
    setRows([...rows, { price: fmt(price), pct: pctText(Math.max(1, restPct / 2)) }]);
  };

  const update = (i: number, patch: Partial<TpRow>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <div className="grid gap-2.5">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="تعداد مراحل حد سود">
        <span className="text-xs text-ink-2">چیدن سریع:</span>
        {[2, 3, 4, 5].map((total) => (
          <button
            key={total}
            type="button"
            disabled={position.volume < total * inst.minLot - inst.lotStep / 2}
            onClick={() => preset(total)}
            className={cn(
              "rounded-lg border px-2 py-1 text-xs transition disabled:opacity-40",
              rows.length + 1 === total ? "border-brand/60 bg-brand-soft text-brand" : "border-line text-ink-2 hover:border-line-strong hover:text-ink",
            )}
          >
            {fa(total)} مرحله
          </button>
        ))}
      </div>
      <div className="grid gap-1.5">
        <div className="grid grid-cols-[2.25rem_minmax(0,1fr)_4.75rem_2.75rem_1.75rem] items-center gap-1 sm:grid-cols-[2.75rem_minmax(0,1fr)_5.5rem_3.5rem_1.75rem] sm:gap-1.5 text-[11px] text-muted">
          <span>مرحله</span>
          <span>قیمت</span>
          <span>درصد حجم</span>
          <span>لات</span>
          <span />
        </div>
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-[2.25rem_minmax(0,1fr)_4.75rem_2.75rem_1.75rem] items-center gap-1 sm:grid-cols-[2.75rem_minmax(0,1fr)_5.5rem_3.5rem_1.75rem] sm:gap-1.5">
            <span className="font-mono text-xs font-semibold text-good" dir="ltr">
              TP{i + 1}
            </span>
            <input
              className="field px-2 font-mono sm:px-3"
              dir="ltr"
              inputMode="decimal"
              value={r.price}
              onChange={(e) => update(i, { price: e.target.value })}
              aria-label={`قیمت حد سود مرحله ${fa(i + 1)}`}
            />
            <label className="relative" dir="ltr">
              <input
                className="field ps-2 pe-5 font-mono sm:ps-3"
                dir="ltr"
                inputMode="decimal"
                value={r.pct}
                onChange={(e) => update(i, { pct: e.target.value })}
                aria-label={`درصد حجم مرحله ${fa(i + 1)}`}
              />
              <span className="pointer-events-none absolute inset-y-0 end-1.5 flex items-center text-xs text-muted sm:end-2">%</span>
            </label>
            <span className={cn("font-mono text-xs", levelLots[i] === null ? "text-bad" : "text-ink-2")} dir="ltr">
              {levelLots[i] === null ? "—" : lots(levelLots[i])}
            </span>
            <button
              type="button"
              onClick={() => setRows(rows.filter((_, j) => j !== i))}
              className="inline-flex size-7 items-center justify-center rounded-md text-muted hover:bg-bad-soft hover:text-bad"
              aria-label={`حذف مرحله ${fa(i + 1)}`}
            >
              <Trash2 className="size-3.5" aria-hidden />
            </button>
          </div>
        ))}
        <div className="grid grid-cols-[2.25rem_minmax(0,1fr)_4.75rem_2.75rem_1.75rem] items-center gap-1 sm:grid-cols-[2.75rem_minmax(0,1fr)_5.5rem_3.5rem_1.75rem] sm:gap-1.5">
          <span className="font-mono text-xs font-semibold text-good" dir="ltr">
            TP{rows.length + 1}
          </span>
          <input
            className="field px-2 font-mono sm:px-3"
            dir="ltr"
            inputMode="decimal"
            value={tp}
            onChange={(e) => setTp(e.target.value)}
            placeholder="بدون حد سود"
            aria-label="قیمت حد سود نهایی"
          />
          <span className="text-[11px] leading-4 text-ink-2 sm:text-xs">بقیه {fa(Math.round(restPct * 100) / 100)}٪</span>
          <span className={cn("font-mono text-xs", rest < inst.minLot ? "text-bad" : "text-ink-2")} dir="ltr">
            {rest < inst.minLot ? "—" : lots(rest)}
          </span>
          <span />
        </div>
      </div>
      {rows.length < MAX_TP_LEVELS ? (
        <button type="button" onClick={addRow} className={buttonClass("ghost", "sm", "justify-self-start")}>
          <Plus className="size-4" aria-hidden />
          افزودن مرحله
        </button>
      ) : null}
      {error ? <p className="text-xs leading-6 text-bad">{error}</p> : null}
      <p className="text-xs leading-6 text-muted">
        هر مرحله که قیمت به آن برسد، همان حجم بسته می‌شود و بقیه پوزیشن باز می‌ماند؛ مرحله آخر هر چه مانده را می‌بندد. اگر حد سود نهایی خالی باشد،
        چیدن سریع مراحل را به فاصله حد ضرر (۱R، ۲R، ۳R…) می‌چیند.
      </p>
    </div>
  );
}

function EditDialog({
  editing,
  livePrice,
  onClose,
  onSave,
}: {
  editing: Editing;
  livePrice: number | null;
  onClose: () => void;
  onSave: (price: number | null, sl: number | null, tp: number | null, extra?: PositionExtras) => Promise<void>;
}) {
  const inst = INSTRUMENT_MAP[editing.item.symbol];
  const position = editing.kind === "position" ? editing.item : null;
  const [price, setPrice] = useState(editing.kind === "order" ? String(editing.item.price) : "");
  const [sl, setSl] = useState(editing.item.sl ? String(editing.item.sl) : "");
  const [tp, setTp] = useState(editing.item.tp ? String(editing.item.tp) : "");
  const [trailOn, setTrailOn] = useState(position?.trailPips != null);
  const [trail, setTrail] = useState(position ? (position.trailPips != null ? String(position.trailPips) : suggestTrail(inst, position)) : "");
  const [multiOn, setMultiOn] = useState((position?.tpLevels.length ?? 0) > 0);
  const [rows, setRows] = useState<TpRow[]>(
    () => position?.tpLevels.map((l) => ({ price: String(l.price), pct: pctText((l.volume / position.volume) * 100) })) ?? [],
  );
  const [busy, setBusy] = useState(false);
  const trailPips = num(trail);
  const unit = unitFa(inst);
  let levels: TpLevel[] | null = null;
  let levelsError: string | null = null;
  if (position && multiOn) {
    const typed = rows.map((r) => ({ price: num(r.price), volume: lotsForShare(inst, position.volume, num(r.pct)) }));
    const bad = typed.findIndex((l) => l.price === null || l.volume === null);
    if (!rows.length) levelsError = "دست‌کم یک مرحله اضافه کنید یا یکی از چیدمان‌های سریع را بزنید.";
    else if (bad >= 0) levelsError = `قیمت و درصد مرحله ${fa(bad + 1)} را درست وارد کنید (حجم هر مرحله دست‌کم ${inst.minLot} لات).`;
    else {
      const ref = livePrice ?? position.currentPrice ?? position.openPrice;
      const checked = checkTpLevels(inst, position.side, ref, position.volume, typed as TpLevel[], num(tp));
      if ("error" in checked) levelsError = checked.error;
      else levels = checked.levels;
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      size={position && multiOn ? "md" : "sm"}
      title={editing.kind === "position" ? `ویرایش حد ضرر و سود ${editing.item.symbol}` : `ویرایش سفارش ${editing.item.symbol}`}
      footer={
        <>
          <button type="button" className={buttonClass("ghost", "sm", "me-auto")} onClick={onClose}>
            انصراف
          </button>
          <button
            type="button"
            disabled={busy || (trailOn && trailPips === null) || (multiOn && levels === null)}
            className={buttonClass("primary", "sm")}
            onClick={async () => {
              setBusy(true);
              try {
                if (position) await onSave(null, num(sl), num(tp), { trailPips: trailOn ? trailPips : null, tpLevels: multiOn ? levels : null });
                else await onSave(num(price), num(sl), num(tp));
                onClose();
              } catch {
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? <Spinner /> : null}
            ذخیره
          </button>
        </>
      }
    >
      <div className="grid gap-3">
        {editing.kind === "order" ? (
          <label className="grid gap-1 text-sm">
            <span className="font-semibold">قیمت سفارش</span>
            <input className="field font-mono" dir="ltr" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
          </label>
        ) : null}
        <label className="grid gap-1 text-sm">
          <span className="font-semibold">حد ضرر (خالی = بدون حد ضرر)</span>
          <input className="field font-mono" dir="ltr" inputMode="decimal" value={sl} onChange={(e) => setSl(e.target.value)} placeholder={px(inst, null)} />
        </label>
        {!multiOn ? (
          <label className="grid gap-1 text-sm">
            <span className="font-semibold">حد سود (خالی = بدون حد سود)</span>
            <input className="field font-mono" dir="ltr" inputMode="decimal" value={tp} onChange={(e) => setTp(e.target.value)} />
          </label>
        ) : null}
        {position ? (
          <div className={cn("grid gap-2 rounded-xl border p-3 text-sm transition", multiOn ? "border-good/40 bg-good-soft/40" : "border-line")}>
            <label className="flex cursor-pointer items-center gap-2 font-semibold">
              <input
                type="checkbox"
                checked={multiOn}
                onChange={(e) => {
                  setMultiOn(e.target.checked);
                  if (e.target.checked && !rows.length && position.volume >= 3 * inst.minLot) {
                    const next = spreadSteps(inst, position, tp, num(sl), 3);
                    setRows(next.rows);
                    setTp(next.tp);
                  }
                }}
                className="size-4 accent-[var(--brand)]"
              />
              حد سود چندمرحله‌ای (Multi TP)
            </label>
            {multiOn ? (
              <TpLevelsEditor inst={inst} position={position} rows={rows} setRows={setRows} tp={tp} setTp={setTp} sl={num(sl)} error={levelsError} />
            ) : (
              <p className="text-xs leading-6 text-muted">پوزیشن را در چند قیمت و هر بار با بخشی از حجم ببندید؛ مثلاً ۳ مرحله با ۳۳٪ حجم در هر کدام.</p>
            )}
          </div>
        ) : null}
        {position ? (
          <div className={cn("grid gap-2 rounded-xl border p-3 text-sm transition", trailOn ? "border-brand/40 bg-brand-soft/40" : "border-line")}>
            <label className="flex cursor-pointer items-center gap-2 font-semibold">
              <input type="checkbox" checked={trailOn} onChange={(e) => setTrailOn(e.target.checked)} className="size-4 accent-[var(--brand)]" />
              حد ضرر متحرک (Trailing Stop)
            </label>
            {trailOn ? (
              <>
                <label className="flex items-center gap-2">
                  <span className="shrink-0 text-ink-2">فاصله از قیمت</span>
                  <input
                    className="field font-mono"
                    dir="ltr"
                    inputMode="decimal"
                    value={trail}
                    onChange={(e) => setTrail(e.target.value)}
                    aria-label={`فاصله حد ضرر متحرک (${unit})`}
                  />
                  <span className="shrink-0 text-ink-2">{unit}</span>
                </label>
                <p className="text-xs leading-6 text-muted">
                  حد ضرر همیشه {trailPips === null ? "…" : <span className="font-mono">{trailPips}</span>} {unit} پشت قیمت می‌ماند و فقط به سمت سود جلو
                  می‌آید؛ حتی وقتی پلتفرم بسته است. اگر حد ضرر بالا نزدیک‌تر باشد، از همان شروع می‌کند.
                </p>
              </>
            ) : null}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

const CLOSE_SHARES = [0.25, 0.5, 0.75, 1];

function useShortTradeLeft(phase: string, openTime: number): number {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!SHORT_TRADE_PHASES.includes(phase)) return;
    const tick = () => setLeft(Math.max(0, Math.ceil((openTime + SHORT_TRADE_SECONDS * 1000 - Date.now()) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [phase, openTime]);
  return left;
}

function VoidedProfit({ cents, className }: { cents: number | null | undefined; className?: string }) {
  if (!cents) return null;
  return (
    <span
      className={cn("rounded bg-warn-soft px-1.5 font-sans text-[11px] whitespace-nowrap text-warn", className)}
      title={`${money(cents)} سود این معامله محاسبه نشد: کمتر از ${faNum(SHORT_TRADE_SECONDS)} ثانیه پس از باز شدن بسته شد.`}
    >
      سود زیر {faNum(SHORT_TRADE_SECONDS)} ثانیه محاسبه نشد
    </span>
  );
}

export function ClosePositionDialog({
  position,
  phase,
  onClose,
  onConfirm,
}: {
  position: PositionView;
  phase: string;
  onClose: () => void;
  onConfirm: (volume?: number) => Promise<void>;
}) {
  const inst = INSTRUMENT_MAP[position.symbol];
  const [volume, setVolume] = useState(lots(position.volume));
  const [busy, setBusy] = useState(false);
  const shortLeft = useShortTradeLeft(phase, position.openTime);
  const v = num(volume);
  const net = position.profitCents === null ? null : position.profitCents - position.commissionCents;
  const part = v !== null && v < position.volume ? v : null;
  const partNet = net !== null && part !== null ? Math.round((net * part) / position.volume) : null;
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`بستن ${SIDE_FA[position.side]} ${position.symbol}`}
      footer={
        <>
          <button type="button" className={buttonClass("ghost", "sm", "me-auto")} onClick={onClose}>
            انصراف
          </button>
          <button
            type="button"
            disabled={busy || v === null}
            className={buttonClass("danger", "sm")}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm(v !== null && v < position.volume ? v : undefined);
                onClose();
              } catch {
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? <Spinner /> : null}
            بستن در قیمت بازار
          </button>
        </>
      }
    >
      <div className="grid gap-3 text-sm">
        <p className="text-ink-2">
          سود/زیان فعلی:{" "}
          <span className={cn("font-mono font-semibold", (position.profitCents ?? 0) >= 0 ? "text-good" : "text-bad")} dir="ltr">
            {usdCents(net, true)}
          </span>
        </p>
        {shortLeft > 0 ? (
          <p className="rounded-lg bg-warn-soft px-3 py-2 text-xs leading-6 text-warn" role="note">
            این پوزیشن کمتر از {faNum(SHORT_TRADE_SECONDS)} ثانیه است که باز شده: اگر تا <span className="font-semibold">{faNum(shortLeft)} ثانیه</span> دیگر بسته شود، سود آن محاسبه
            نمی‌شود، اما ضرر آن محاسبه می‌شود.
          </p>
        ) : null}
        <div className="grid gap-1.5">
          <label htmlFor="close-volume" className="font-semibold">
            حجم بستن (لات)
          </label>
          <div className="grid grid-cols-4 gap-1.5" dir="ltr" role="group" aria-label="درصد حجم پوزیشن">
            {CLOSE_SHARES.map((share) => {
              const amount = shareOfLots(inst, position.volume, share);
              const chosen = amount !== null && v !== null && Math.abs(v - amount) < inst.lotStep / 2;
              return (
                <button
                  key={share}
                  type="button"
                  disabled={amount === null}
                  aria-pressed={chosen}
                  onClick={() => amount !== null && setVolume(lots(amount))}
                  title={amount === null ? "کمتر از حداقل حجم" : `${lots(amount)} لات`}
                  className={cn(
                    "grid rounded-lg border px-1 py-1.5 font-mono leading-tight transition disabled:opacity-40",
                    chosen ? "border-bad/60 bg-bad-soft text-bad" : "border-line text-ink-2 hover:border-line-strong hover:text-ink",
                  )}
                >
                  <span className="text-sm font-semibold">{share * 100}%</span>
                  <span className="text-[0.7rem] opacity-75">{amount === null ? "—" : lots(amount)}</span>
                </button>
              );
            })}
          </div>
          <input id="close-volume" className="field font-mono" dir="ltr" inputMode="decimal" value={volume} onChange={(e) => setVolume(e.target.value)} />
          <span className="text-xs text-muted">
            {part !== null && partNet !== null ? (
              <>
                سود/زیان این بخش: ≈{" "}
                <span className={cn("font-mono font-semibold", partNet >= 0 ? "text-good" : "text-bad")} dir="ltr">
                  {usdCents(partNet, true)}
                </span>{" "}
                · باقی‌مانده {lots(position.volume - part)} لات
              </>
            ) : (
              <>یکی از درصدها را بزنید یا حجم دلخواه را بنویسید (از {lots(position.volume)} لات).</>
            )}
          </span>
        </div>
      </div>
    </Modal>
  );
}

export function TradesPanel({
  account,
  canTrade,
  onSelectSymbol,
  onClosePosition,
  onModifyPosition,
  onCancelOrder,
  onModifyOrder,
  onCloseAll,
  loadHistory,
}: {
  account: AccountSnapshot;
  canTrade: boolean;
  onSelectSymbol: (s: string) => void;
  onClosePosition: (p: PositionView) => void;
  onModifyPosition: (id: string, sl: number | null, tp: number | null, extra: PositionExtras) => Promise<void>;
  onCancelOrder: (id: string) => Promise<void>;
  onModifyOrder: (id: string, price: number, sl: number | null, tp: number | null) => Promise<void>;
  onCloseAll: () => Promise<void>;
  loadHistory: () => Promise<{ trades: ClosedTrade[]; adjustments: BalanceAdjustmentRow[] }>;
}) {
  const [tab, setTab] = useState<"positions" | "orders" | "history">("positions");
  const [editing, setEditing] = useState<Editing | null>(null);
  const [working, setWorking] = useState<Set<string>>(new Set());
  const track = async (key: string, fn: () => Promise<void>) => {
    setWorking((w) => new Set(w).add(key));
    try {
      await fn();
    } finally {
      setWorking((w) => {
        const next = new Set(w);
        next.delete(key);
        return next;
      });
    }
  };
  const [history, setHistory] = useState<
    ({ kind: "trade"; at: number; trade: ClosedTrade } | { kind: "adjustment"; at: number; adjustment: BalanceAdjustmentRow })[] | null
  >(null);
  const [historyKey, setHistoryKey] = useState(0);
  const openCount = account.positions.length;

  useEffect(() => {
    if (tab !== "history") return;
    let cancelled = false;
    loadHistory()
      .then(({ trades, adjustments }) => {
        if (cancelled) return;
        const rows = [
          ...trades.map((trade) => ({ kind: "trade" as const, at: trade.closeTime ? +new Date(trade.closeTime) : 0, trade })),
          ...adjustments.map((adjustment) => ({ kind: "adjustment" as const, at: +new Date(adjustment.createdAt), adjustment })),
        ].sort((a, b) => b.at - a.at);
        setHistory(rows);
      })
      .catch(() => !cancelled && setHistory([]));
    return () => {
      cancelled = true;
    };
  }, [tab, historyKey, loadHistory]);
  useEffect(() => setHistoryKey((k) => k + 1), [openCount]);

  const floating = account.positions.reduce((s, p) => s + (p.profitCents ?? 0) - p.commissionCents, 0);
  const tabs = [
    { id: "positions" as const, label: `پوزیشن‌ها (${account.positions.length})` },
    { id: "orders" as const, label: `سفارش‌ها (${account.orders.length})` },
    { id: "history" as const, label: "تاریخچه" },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-1 border-b border-line px-2 max-lg:gap-0 max-lg:px-1" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "border-b-2 px-3 py-2 text-sm whitespace-nowrap max-lg:flex-1 max-lg:px-1.5 max-lg:text-[13px]",
              tab === t.id ? "border-brand font-semibold text-ink" : "border-transparent text-ink-2 hover:text-ink",
            )}
          >
            {t.label}
          </button>
        ))}
        {tab === "positions" && account.positions.length ? (
          <div className="ms-auto flex items-center gap-3 text-sm max-lg:hidden">
            <span className={cn("font-mono font-semibold", floating >= 0 ? "text-good" : "text-bad")} dir="ltr">
              {usdCents(floating, true)}
            </span>
            {canTrade ? (
              <button
                type="button"
                disabled={working.has("all")}
                className={buttonClass("ghost", "sm", "text-bad")}
                onClick={() => {
                  void track("all", onCloseAll);
                }}
              >
                {working.has("all") ? <Spinner /> : null}
                بستن همه
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      {tab === "positions" && account.positions.length ? (
        <div className="flex items-center justify-between gap-3 border-b border-line bg-surface-2/40 px-3 py-1.5 text-[13px] lg:hidden">
          <span className="text-ink-2">
            سود/زیان باز: <Num className={cn("font-semibold", floating >= 0 ? "text-good" : "text-bad")}>{usdCents(floating, true)}</Num>
          </span>
          {canTrade ? (
            <button type="button" disabled={working.has("all")} className={buttonClass("ghost", "sm", "text-bad")} onClick={() => void track("all", onCloseAll)}>
              {working.has("all") ? <Spinner /> : null}
              بستن همه
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="table-wrap min-h-0 flex-1 overflow-y-auto max-lg:overflow-x-hidden">
        {tab === "positions" ? (
          account.positions.length ? (
            <>
              <ul className="divide-y divide-line lg:hidden">
                {account.positions.map((p) => {
                  const inst = INSTRUMENT_MAP[p.symbol];
                  const net = p.profitCents === null ? null : p.profitCents - p.commissionCents;
                  return (
                    <li key={p.id} className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <button type="button" className="font-semibold" onClick={() => onSelectSymbol(p.symbol)}>
                          {p.symbol}
                        </button>
                        <span className={cn("text-xs font-semibold", p.side === "buy" ? "text-good" : "text-bad")}>{SIDE_FA[p.side]}</span>
                        <Num className="text-xs text-ink-2">{lots(p.volume)}</Num>
                        <Num className={cn("ms-auto text-[15px] font-bold", (net ?? 0) >= 0 ? "text-good" : "text-bad")}>{usdCents(net, true)}</Num>
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <div className="min-w-0 flex-1">
                          <Num className="text-[13px] text-ink-2">
                            {px(inst, p.openPrice)} → {px(inst, p.currentPrice)}
                          </Num>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted">
                            <span>
                              SL <Num className="text-ink-2">{px(inst, p.sl)}</Num>
                              {p.trailPips !== null ? <span className="ms-1 rounded bg-brand-soft px-1 font-semibold text-brand">متحرک</span> : null}
                            </span>
                            <span>
                              TP <Num className="text-ink-2">{px(inst, p.tp)}</Num>
                              {p.tpLevels.length ? <span className="ms-1 rounded bg-good-soft px-1 font-semibold text-good">{fa(p.tpLevels.length + 1)} مرحله</span> : null}
                            </span>
                            <Num>{timeText(p.openTime)}</Num>
                          </div>
                        </div>
                        {canTrade ? (
                          <div className="flex shrink-0 gap-1.5">
                            <CardButton label={`ویرایش ${p.symbol}`} onClick={() => setEditing({ kind: "position", item: p })}>
                              <Pencil className="size-4" aria-hidden />
                            </CardButton>
                            <CardButton label={`بستن ${p.symbol}`} danger onClick={() => onClosePosition(p)}>
                              <X className="size-4" aria-hidden />
                            </CardButton>
                          </div>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
              <div className="max-lg:hidden">
                <AdjustableTable id="terminal-positions">
                  <table className="data-table text-[13px]">
                    <thead>
                      <tr>
                        <th>نماد</th>
                        <th>نوع</th>
                        <th>حجم</th>
                        <th>ورود</th>
                        <th>قیمت فعلی</th>
                        <th>SL</th>
                        <th>TP</th>
                        <th>زمان</th>
                        <th>سود/زیان</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody className="font-mono tabular-nums">
                      {account.positions.map((p) => {
                        const inst = INSTRUMENT_MAP[p.symbol];
                        const net = p.profitCents === null ? null : p.profitCents - p.commissionCents;
                        return (
                          <tr key={p.id}>
                            <td>
                              <button type="button" className="font-semibold hover:text-brand" onClick={() => onSelectSymbol(p.symbol)}>
                                {p.symbol}
                              </button>
                            </td>
                            <td className={cn("font-sans", p.side === "buy" ? "text-good" : "text-bad")}>{SIDE_FA[p.side]}</td>
                            <td>{lots(p.volume)}</td>
                            <td>{px(inst, p.openPrice)}</td>
                            <td>{px(inst, p.currentPrice)}</td>
                            <td>
                              <span className="inline-flex items-center gap-1.5">
                                {px(inst, p.sl)}
                                {p.trailPips !== null ? (
                                  <span
                                    className="rounded bg-brand-soft px-1 py-px font-sans text-[10px] font-semibold text-brand"
                                    title={`حد ضرر متحرک: ${p.trailPips} ${unitFa(inst)} پشت قیمت`}
                                  >
                                    متحرک
                                  </span>
                                ) : null}
                              </span>
                            </td>
                            <td>
                              <span className="inline-flex items-center gap-1.5">
                                {px(inst, p.tp)}
                                {p.tpLevels.length ? (
                                  <span
                                    className="rounded bg-good-soft px-1 py-px font-sans text-[10px] font-semibold text-good"
                                    title={[
                                      ...p.tpLevels.map((l, i) => `TP${i + 1}: ${px(inst, l.price)} · ${lots(l.volume)} لات`),
                                      `TP${p.tpLevels.length + 1}: ${px(inst, p.tp)} · باقی‌مانده`,
                                    ].join("\n")}
                                  >
                                    {fa(p.tpLevels.length + 1)} مرحله
                                  </span>
                                ) : null}
                              </span>
                            </td>
                            <td className="text-end text-xs whitespace-nowrap text-muted" dir="ltr">{timeText(p.openTime)}</td>
                            <td className={cn("text-end font-semibold", (net ?? 0) >= 0 ? "text-good" : "text-bad")} dir="ltr">
                              {usdCents(net, true)}
                            </td>
                            <td>
                              {canTrade ? (
                                <span className="flex justify-end gap-1">
                                  <button type="button" className="inline-flex size-7 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-ink" onClick={() => setEditing({ kind: "position", item: p })} aria-label={`ویرایش ${p.symbol}`}>
                                    <Pencil className="size-3.5" aria-hidden />
                                  </button>
                                  <button type="button" className="inline-flex size-7 items-center justify-center rounded-md text-muted hover:bg-bad-soft hover:text-bad" onClick={() => onClosePosition(p)} aria-label={`بستن ${p.symbol}`}>
                                    <X className="size-4" aria-hidden />
                                  </button>
                                </span>
                              ) : null}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </AdjustableTable>
              </div>
            </>
          ) : (
            <p className="p-6 text-center text-sm text-muted">پوزیشن بازی ندارید.</p>
          )
        ) : null}

        {tab === "orders" ? (
          account.orders.length ? (
            <>
              <ul className="divide-y divide-line lg:hidden">
                {account.orders.map((o) => {
                  const inst = INSTRUMENT_MAP[o.symbol];
                  return (
                    <li key={o.id} className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold">{o.symbol}</span>
                        <span className={cn("text-xs font-semibold", o.type.startsWith("buy") ? "text-good" : "text-bad")}>{TYPE_FA[o.type]}</span>
                        <Num className="text-xs text-ink-2">{lots(o.volume)}</Num>
                        <Num className="ms-auto text-[15px] font-bold">{px(inst, o.price)}</Num>
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted">
                          <span>
                            SL <Num className="text-ink-2">{px(inst, o.sl)}</Num>
                          </span>
                          <span>
                            TP <Num className="text-ink-2">{px(inst, o.tp)}</Num>
                          </span>
                          <Num>{timeText(o.createdAt)}</Num>
                        </div>
                        {canTrade ? (
                          <div className="flex shrink-0 gap-1.5">
                            <CardButton label={`ویرایش سفارش ${o.symbol}`} onClick={() => setEditing({ kind: "order", item: o })}>
                              <Pencil className="size-4" aria-hidden />
                            </CardButton>
                            <CardButton label={`لغو سفارش ${o.symbol}`} danger disabled={working.has(o.id)} onClick={() => void track(o.id, () => onCancelOrder(o.id))}>
                              {working.has(o.id) ? <Spinner /> : <X className="size-4" aria-hidden />}
                            </CardButton>
                          </div>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
              <div className="max-lg:hidden">
                <AdjustableTable id="terminal-orders">
                  <table className="data-table text-[13px]">
                    <thead>
                      <tr>
                        <th>نماد</th>
                        <th>نوع</th>
                        <th>حجم</th>
                        <th>قیمت</th>
                        <th>SL</th>
                        <th>TP</th>
                        <th>ثبت</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody className="font-mono tabular-nums">
                      {account.orders.map((o) => {
                        const inst = INSTRUMENT_MAP[o.symbol];
                        return (
                          <tr key={o.id}>
                            <td className="font-semibold">{o.symbol}</td>
                            <td className="font-sans">{TYPE_FA[o.type]}</td>
                            <td>{lots(o.volume)}</td>
                            <td>{px(inst, o.price)}</td>
                            <td>{px(inst, o.sl)}</td>
                            <td>{px(inst, o.tp)}</td>
                            <td className="text-end text-xs whitespace-nowrap text-muted" dir="ltr">{timeText(o.createdAt)}</td>
                            <td>
                              {canTrade ? (
                                <span className="flex justify-end gap-1">
                                  <button type="button" className="inline-flex size-7 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-ink" onClick={() => setEditing({ kind: "order", item: o })} aria-label={`ویرایش سفارش ${o.symbol}`}>
                                    <Pencil className="size-3.5" aria-hidden />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={working.has(o.id)}
                                    className="inline-flex size-7 items-center justify-center rounded-md text-muted hover:bg-bad-soft hover:text-bad"
                                    onClick={() => void track(o.id, () => onCancelOrder(o.id))}
                                    aria-label={`لغو سفارش ${o.symbol}`}
                                  >
                                    {working.has(o.id) ? <Spinner /> : <X className="size-4" aria-hidden />}
                                  </button>
                                </span>
                              ) : null}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </AdjustableTable>
              </div>
            </>
          ) : (
            <p className="p-6 text-center text-sm text-muted">سفارش در انتظاری ندارید.</p>
          )
        ) : null}

        {tab === "history" ? (
          history === null ? (
            <p className="p-6 text-center text-sm text-muted">در حال بارگذاری…</p>
          ) : history.length ? (
            <>
              <ul className="divide-y divide-line lg:hidden">
                {history.map((row) => {
                  if (row.kind === "adjustment") {
                    const a = row.adjustment;
                    return (
                      <li key={a.id} className="bg-warn-soft/40 px-3 py-2.5">
                        <div className="flex items-start gap-2">
                          <span className="min-w-0 flex-1 text-xs leading-6 text-warn">{a.reason}</span>
                          <Num className={cn("shrink-0 text-[15px] font-bold", a.amountCents >= 0 ? "text-good" : "text-bad")}>{usdCents(a.amountCents, true)}</Num>
                        </div>
                        <Num className="text-[11px] text-muted">{timeText(new Date(a.createdAt))}</Num>
                      </li>
                    );
                  }
                  const t = row.trade;
                  const inst = INSTRUMENT_MAP[t.symbol];
                  const net = (t.profitCents ?? 0) - t.commissionCents;
                  return (
                    <li key={t.id} className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold">{t.symbol}</span>
                        <span className={cn("text-xs font-semibold", t.side === "buy" ? "text-good" : "text-bad")}>{SIDE_FA[t.side]}</span>
                        <Num className="text-xs text-ink-2">{lots(t.volume)}</Num>
                        <Num className={cn("ms-auto text-[15px] font-bold", net >= 0 ? "text-good" : "text-bad")}>{usdCents(net, true)}</Num>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                        <Num className="text-[13px] text-ink-2">
                          {px(inst, t.openPrice)} → {px(inst, t.closePrice)}
                        </Num>
                        {t.closeReason ? <span className="rounded bg-surface-2 px-1.5 text-[11px] text-ink-2">{REASON_FA[t.closeReason]}</span> : null}
                        <VoidedProfit cents={t.voidedProfitCents} />
                        <Num className="ms-auto text-[11px] text-muted">{timeText(t.closeTime ? new Date(t.closeTime) : null)}</Num>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <div className="max-lg:hidden">
                <AdjustableTable id="terminal-history">
                  <table className="data-table text-[13px]">
                    <thead>
                      <tr>
                        <th>بسته شدن</th>
                        <th>نماد</th>
                        <th>نوع</th>
                        <th>حجم</th>
                        <th>ورود</th>
                        <th>خروج</th>
                        <th>دلیل</th>
                        <th>سود خالص</th>
                      </tr>
                    </thead>
                    <tbody className="font-mono tabular-nums">
                      {history.map((row) => {
                        if (row.kind === "adjustment") {
                          const a = row.adjustment;
                          return (
                            <tr key={a.id} className="bg-warn-soft/40">
                              <td className="text-end text-xs whitespace-nowrap text-muted" dir="ltr">{timeText(new Date(a.createdAt))}</td>
                              <td colSpan={6} className="font-sans text-xs text-warn">
                                {a.reason}
                              </td>
                              <td className={cn("text-end font-semibold", a.amountCents >= 0 ? "text-good" : "text-bad")} dir="ltr">
                                {usdCents(a.amountCents, true)}
                              </td>
                            </tr>
                          );
                        }
                        const t = row.trade;
                        const inst = INSTRUMENT_MAP[t.symbol];
                        const net = (t.profitCents ?? 0) - t.commissionCents;
                        return (
                          <tr key={t.id}>
                            <td className="text-end text-xs whitespace-nowrap text-muted" dir="ltr">{timeText(t.closeTime ? new Date(t.closeTime) : null)}</td>
                            <td className="font-semibold">{t.symbol}</td>
                            <td className={cn("font-sans", t.side === "buy" ? "text-good" : "text-bad")}>{SIDE_FA[t.side]}</td>
                            <td>{lots(t.volume)}</td>
                            <td>{px(inst, t.openPrice)}</td>
                            <td>{px(inst, t.closePrice)}</td>
                            <td className="font-sans text-xs">
                              {t.closeReason ? REASON_FA[t.closeReason] : "—"}
                              <VoidedProfit cents={t.voidedProfitCents} className="ms-1.5" />
                            </td>
                            <td className={cn("text-end font-semibold", net >= 0 ? "text-good" : "text-bad")} dir="ltr">
                              {usdCents(net, true)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </AdjustableTable>
              </div>
            </>
          ) : (
            <p className="p-6 text-center text-sm text-muted">هنوز معامله‌ای بسته نشده است.</p>
          )
        ) : null}
      </div>

      {editing ? (
        <EditDialog
          editing={editing}
          livePrice={editing.kind === "position" ? (account.positions.find((p) => p.id === editing.item.id)?.currentPrice ?? null) : null}
          onClose={() => setEditing(null)}
          onSave={async (price, sl, tp, extra) => {
            if (editing.kind === "position") await onModifyPosition(editing.item.id, sl, tp, extra ?? {});
            else if (price !== null) await onModifyOrder(editing.item.id, price, sl, tp);
          }}
        />
      ) : null}
    </div>
  );
}
