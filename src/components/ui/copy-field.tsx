"use client";

import { useState } from "react";
import { Check, Copy, Eye, EyeOff } from "lucide-react";
import { cn } from "@/lib/cn";

export function CopyField({
  label,
  value,
  secret = false,
  className,
}: {
  label: string;
  value: string;
  secret?: boolean;
  className?: string;
}) {
  const [shown, setShown] = useState(!secret);
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setShown(true);
    }
  }

  return (
    <div className={cn("min-w-0", className)}>
      <div className="eyebrow mb-1">{label}</div>
      <div className="flex items-center gap-1 rounded-[10px] border border-line bg-surface-2/60 ps-3 pe-1 py-1">
        <span className="ltr min-w-0 flex-1 truncate text-start font-mono text-[0.9rem] text-ink select-all">
          {shown ? value : "••••••••••"}
        </span>
        {secret ? (
          <button
            type="button"
            onClick={() => setShown((s) => !s)}
            className="inline-flex size-8 items-center justify-center rounded-md text-muted hover:bg-surface hover:text-ink"
            aria-label={shown ? "پنهان کردن رمز" : "نمایش رمز"}
          >
            {shown ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
          </button>
        ) : null}
        <button
          type="button"
          onClick={copy}
          className="inline-flex size-8 items-center justify-center rounded-md text-muted hover:bg-surface hover:text-ink"
          aria-label={`کپی ${label}`}
        >
          {copied ? <Check className="size-4 text-good" aria-hidden /> : <Copy className="size-4" aria-hidden />}
        </button>
      </div>
    </div>
  );
}
