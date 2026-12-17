"use client";

import { useEffect, useState } from "react";
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from "lucide-react";
import { cn } from "@/lib/cn";

export type ToastLevel = "info" | "success" | "warn" | "error";
type Item = { id: number; level: ToastLevel; text: string };

const listeners = new Set<(item: Item) => void>();
let nextId = 1;

export function toast(text: string, level: ToastLevel = "info") {
  const item = { id: nextId++, level, text };
  for (const l of listeners) l(item);
}

const ICON = { info: Info, success: CircleCheck, warn: TriangleAlert, error: CircleAlert };
const TONE = {
  info: "border-info/40 text-info",
  success: "border-good/40 text-good",
  warn: "border-warn/40 text-warn",
  error: "border-bad/50 text-bad",
};

export function Toaster() {
  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => {
    const add = (item: Item) => {
      setItems((list) => [...list.slice(-3), item]);
      setTimeout(() => setItems((list) => list.filter((i) => i.id !== item.id)), item.level === "error" ? 12_000 : 6000);
    };
    listeners.add(add);
    return () => void listeners.delete(add);
  }, []);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4" role="status" aria-live="polite">
      {items.map((t) => {
        const Icon = ICON[t.level];
        return (
          <div key={t.id} className={cn("pointer-events-auto flex max-w-lg items-start gap-2 rounded-xl border bg-surface px-3 py-2.5 text-sm shadow-card", TONE[t.level])}>
            <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span className="leading-6 text-ink">{t.text}</span>
            <button type="button" onClick={() => setItems((l) => l.filter((i) => i.id !== t.id))} className="text-muted hover:text-ink" aria-label="بستن پیام">
              <X className="size-4" aria-hidden />
            </button>
          </div>
        );
      })}
    </div>
  );
}
