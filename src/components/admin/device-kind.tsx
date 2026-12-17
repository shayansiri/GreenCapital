import { CircleHelp, Laptop, Monitor, Smartphone, Tablet } from "lucide-react";
import { DEVICE_KIND_LABEL, type DeviceKind } from "@/lib/device";
import { cn } from "@/lib/cn";

const ICON: Record<DeviceKind, typeof Laptop> = { mobile: Smartphone, tablet: Tablet, laptop: Laptop, computer: Monitor, unknown: CircleHelp };

const HINT: Partial<Record<DeviceKind, string>> = {
  laptop: "باتری این دستگاه در حال شارژ یا تخلیه دیده شده است",
  computer: "مرورگر کامپیوتر؛ باتری دیده نشده (کامپیوتر رومیزی، یا لپ‌تاپی که همیشه به برق وصل و پر بوده یا مرورگرش باتری را نشان نمی‌دهد)",
};

export function DeviceKindTag({ kind, className }: { kind: DeviceKind | null | undefined; className?: string }) {
  if (!kind) return <span className="text-muted">—</span>;
  const Icon = ICON[kind];
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap", kind === "unknown" && "text-muted", className)} title={HINT[kind]}>
      <Icon className="size-3.5 shrink-0 text-muted" aria-hidden />
      {DEVICE_KIND_LABEL[kind]}
    </span>
  );
}
