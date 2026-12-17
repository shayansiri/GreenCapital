import { cn } from "@/lib/cn";

type MeterTone = "brand" | "warn" | "bad" | "gold";

const fills: Record<MeterTone, string> = {
  brand: "bg-gradient-to-l from-[#14995a] to-[#4ff0a0] shadow-[0_0_12px_rgb(79_240_160/0.45)]",
  warn: "bg-gradient-to-l from-[#b97a06] to-[#f5c04a] shadow-[0_0_12px_rgb(245_192_74/0.4)]",
  bad: "bg-gradient-to-l from-[#b3261e] to-[#f58a80] shadow-[0_0_12px_rgb(245_138_128/0.4)]",
  gold: "bg-gradient-to-l from-[#c98e10] to-[#ffe58a] shadow-[0_0_12px_rgb(255_229_138/0.45)]",
};

export function Meter({
  label,
  valueText,
  fraction,
  tone = "brand",
  caption,
  className,
  onDark = false,
}: {
  label: string;
  valueText: string;
  fraction: number;
  tone?: MeterTone;
  caption?: string;
  className?: string;
  onDark?: boolean;
}) {
  const pct = Math.max(0, Math.min(1, fraction)) * 100;
  return (
    <div className={cn("min-w-0", className)}>
      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
        <span className={onDark ? "text-on-evergreen-muted" : "text-ink-2"}>{label}</span>
        <span className={cn("font-semibold", onDark ? "text-on-evergreen" : "text-ink")}>{valueText}</span>
      </div>
      <div
        className={cn("h-2.5 overflow-hidden rounded-full p-px", onDark ? "bg-white/12" : "bg-chart-track")}
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
      >
        <div className={cn("h-full rounded-full", fills[tone])} style={{ width: `${pct}%` }} />
      </div>
      {caption ? (
        <p className={cn("mt-1 text-xs", onDark ? "text-on-evergreen-muted" : "text-muted")}>{caption}</p>
      ) : null}
    </div>
  );
}

export function lossTone(fraction: number): MeterTone {
  if (fraction >= 0.8) return "bad";
  if (fraction >= 0.5) return "warn";
  return "brand";
}
