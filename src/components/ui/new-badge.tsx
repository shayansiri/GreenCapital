import { cn } from "@/lib/cn";

export function NewBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full bg-[linear-gradient(135deg,#ffe58a,#e0a11c)] px-1.5 py-px text-[0.65rem] leading-4 font-extrabold text-[#2a1c02]",
        "shadow-[0_0_0_1px_rgb(255_255_255/0.25)_inset,0_4px_12px_-4px_rgb(224_161_28/0.9)]",
        className,
      )}
    >
      جدید
    </span>
  );
}
