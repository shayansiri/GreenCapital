import { LogoMark } from "@/components/ui/logo";

export default function Loading() {
  return (
    <div role="status" className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-paper text-ink-2">
      <LogoMark className="size-12 animate-pulse" />
      <p className="text-sm">در حال باز کردن گرین تریدر…</p>
    </div>
  );
}
