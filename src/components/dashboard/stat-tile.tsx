import { cn } from "@/lib/cn";

export function StatTile({
  label,
  value,
  note,
  icon,
  tone = "default",
}: {
  label: string;
  value: React.ReactNode;
  note?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: "default" | "gold" | "attention";
}) {
  return (
    <div
      className={cn(
        "card relative isolate flex min-w-0 flex-col gap-2.5 overflow-hidden p-4 sm:p-5",
        tone === "gold" && "ring-1 ring-gold/45",
        tone === "attention" && "ring-1 ring-warn/40",
      )}
    >
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute -top-12 -left-12 -z-10 size-36 rounded-full",
          tone === "gold"
            ? "bg-[radial-gradient(closest-side,rgb(255_201_40/0.22),transparent)]"
            : tone === "attention"
              ? "bg-[radial-gradient(closest-side,rgb(245_192_74/0.2),transparent)]"
              : "bg-[radial-gradient(closest-side,var(--glow),transparent)]",
        )}
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm text-ink-2">{label}</span>
        {icon ? (
          <span className={cn("flex size-9 items-center justify-center rounded-xl", tone === "gold" ? "gem-gold" : tone === "attention" ? "gem-warn" : "gem")}>
            {icon}
          </span>
        ) : null}
      </div>
      <div className="truncate font-display text-2xl text-ink sm:text-[1.75rem]">{value}</div>
      {note ? <div className="text-xs text-muted">{note}</div> : null}
    </div>
  );
}
