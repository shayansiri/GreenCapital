import { Clock } from "lucide-react";
import { cn } from "@/lib/cn";

export function SoonBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[linear-gradient(135deg,#ffe08a,#e9a92c)] px-1.5 py-px text-[0.65rem] leading-4 font-bold text-[#3a2600]",
        "shadow-[0_0_0_1px_rgb(255_255_255/0.3)_inset,0_4px_12px_-4px_rgb(233_169_44/0.7)]",
        className,
      )}
    >
      <Clock className="size-3" aria-hidden />
      به‌زودی
    </span>
  );
}
