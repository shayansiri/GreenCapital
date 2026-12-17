"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Plus, Search, X } from "lucide-react";
import { GROUP_LABEL, INSTRUMENTS, INSTRUMENT_MAP, TRADED_GROUPS } from "@/lib/trading/instruments";
import { Modal } from "@/components/ui/modal";
import type { Quote } from "@/lib/trading/math";
import { cn } from "@/lib/cn";
import { px } from "./format";

function Row({ symbol, quote, selected, onSelect, onRemove }: { symbol: string; quote?: Quote; selected: boolean; onSelect: () => void; onRemove?: () => void }) {
  const inst = INSTRUMENT_MAP[symbol];
  const prev = useRef<number | null>(null);
  const [flash, setFlash] = useState<"up" | "down" | null>(null);
  useEffect(() => {
    if (!quote) return;
    if (prev.current !== null && quote.bid !== prev.current) {
      setFlash(quote.bid > prev.current ? "up" : "down");
      const t = setTimeout(() => setFlash(null), 600);
      prev.current = quote.bid;
      return () => clearTimeout(t);
    }
    prev.current = quote.bid;
  }, [quote]);
  return (
    <li className="group relative">
      <button
        type="button"
        onClick={onSelect}
        aria-current={selected ? "true" : undefined}
        className={cn(
          "grid w-full grid-cols-[1fr_auto] items-center gap-x-2 border-b border-line px-3 py-2 text-start transition",
          selected ? "bg-brand-soft" : "hover:bg-surface-2",
        )}
      >
        <span className="min-w-0">
          <span className="block font-mono text-[13px] font-semibold" dir="ltr">
            {symbol}
          </span>
          <span className="block truncate text-[11px] text-muted">{inst?.name}</span>
        </span>
        <span className="text-end font-mono text-xs tabular-nums" dir="ltr">
          <span className={cn("block transition-colors", flash === "up" && "text-good", flash === "down" && "text-bad")}>{px(inst, quote?.bid)}</span>
          <span className="block text-muted">{px(inst, quote?.ask)}</span>
        </span>
      </button>
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          className="absolute top-1 left-1 hidden size-5 items-center justify-center rounded text-muted hover:bg-surface hover:text-bad group-hover:flex"
          aria-label={`حذف ${symbol} از فهرست`}
        >
          <X className="size-3" aria-hidden />
        </button>
      ) : null}
    </li>
  );
}

export function Watchlist({
  symbols,
  locked,
  quotes,
  selected,
  onSelect,
  onAdd,
  onRemove,
}: {
  symbols: string[];
  locked: Set<string>;
  quotes: Record<string, Quote>;
  selected: string;
  onSelect: (s: string) => void;
  onAdd: (s: string) => void;
  onRemove: (s: string) => void;
}) {
  const groups = TRADED_GROUPS;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <Plus className="size-4 shrink-0 text-muted" aria-hidden />
        <label htmlFor="add-symbol" className="sr-only">
          افزودن نماد
        </label>
        <select
          id="add-symbol"
          className="field !py-1 text-sm"
          value=""
          onChange={(e) => {
            if (e.target.value) onAdd(e.target.value);
          }}
        >
          <option value="">افزودن نماد…</option>
          {groups.map((g) => (
            <optgroup key={g} label={GROUP_LABEL[g]}>
              {INSTRUMENTS.filter((i) => i.group === g && !symbols.includes(i.id)).map((i) => (
                <option key={i.id} value={i.id}>
                  {i.id} – {i.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>
      <div className="grid grid-cols-[1fr_auto] px-3 py-1 text-[11px] text-muted">
        <span>نماد</span>
        <span dir="ltr">Bid / Ask</span>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {symbols.map((s) => (
          <Row key={s} symbol={s} quote={quotes[s]} selected={s === selected} onSelect={() => onSelect(s)} onRemove={locked.has(s) || symbols.length <= 1 ? undefined : () => onRemove(s)} />
        ))}
      </ul>
    </div>
  );
}

export function MobileSymbolPicker({
  symbols,
  locked,
  selected,
  onSelect,
  onAdd,
  onRemove,
}: {
  symbols: string[];
  locked: Set<string>;
  selected: string;
  onSelect: (s: string) => void;
  onAdd: (s: string) => void;
  onRemove: (s: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const matches = (id: string, name: string) => !q || id.toLowerCase().includes(q) || name.includes(query.trim());
  const pick = (id: string) => {
    if (!symbols.includes(id)) onAdd(id);
    onSelect(id);
    setOpen(false);
    setQuery("");
  };
  return (
    <div className="flex items-center gap-1">
      <select
        aria-label="نماد"
        className="field !h-9 !w-[7.5rem] !border-white/12 !bg-white/8 !py-1 font-mono !text-sm !text-on-evergreen"
        value={selected}
        onChange={(e) => onSelect(e.target.value)}
        dir="ltr"
      >
        {symbols.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-white/12 bg-white/8 text-on-evergreen"
        aria-label="افزودن نماد به فهرست"
      >
        <Plus className="size-4" aria-hidden />
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="افزودن نماد">
        <label className="relative mb-3 block">
          <span className="sr-only">جست‌وجوی نماد</span>
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="جست‌وجو: EURUSD، طلا…" className="field !ps-9" />
        </label>
        <div className="grid gap-4">
          {TRADED_GROUPS.map((g) => {
            const list = INSTRUMENTS.filter((i) => i.group === g && matches(i.id, i.name));
            if (!list.length) return null;
            return (
              <section key={g}>
                <h3 className="mb-1 text-xs font-semibold text-muted">{GROUP_LABEL[g]}</h3>
                <ul className="divide-y divide-line rounded-xl border border-line">
                  {list.map((i) => {
                    const listed = symbols.includes(i.id);
                    const removable = listed && !locked.has(i.id) && symbols.length > 1;
                    return (
                      <li key={i.id} className="flex items-center gap-2">
                        <button type="button" onClick={() => pick(i.id)} className="flex min-w-0 flex-1 items-center justify-between gap-3 px-3 py-2.5 text-start">
                          <span className="min-w-0">
                            <span className="block font-mono text-sm font-semibold" dir="ltr">
                              {i.id}
                            </span>
                            <span className="block truncate text-xs text-muted">{i.name}</span>
                          </span>
                          {listed ? (
                            <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-brand">
                              <Check className="size-3.5" aria-hidden />
                              در فهرست
                            </span>
                          ) : (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-brand-soft px-2.5 py-1 text-xs font-semibold text-brand">
                              <Plus className="size-3.5" aria-hidden />
                              افزودن
                            </span>
                          )}
                        </button>
                        {removable ? (
                          <button
                            type="button"
                            onClick={() => onRemove(i.id)}
                            className="me-2 inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-bad"
                            aria-label={`حذف ${i.id} از فهرست`}
                          >
                            <X className="size-4" aria-hidden />
                          </button>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      </Modal>
    </div>
  );
}
