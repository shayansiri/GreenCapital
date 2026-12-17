import { Flame } from "lucide-react";
import { cn } from "@/lib/cn";

export function HotBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[linear-gradient(135deg,#ff8a3d,#f0412f)] px-1.5 py-px text-[0.65rem] leading-4 font-bold text-white",
        "shadow-[0_0_0_1px_rgb(255_255_255/0.18)_inset,0_4px_12px_-4px_rgb(240_65_47/0.8)]",
        className,
      )}
    >
      <Flame className="size-3" aria-hidden />
      داغ
    </span>
  );
}
