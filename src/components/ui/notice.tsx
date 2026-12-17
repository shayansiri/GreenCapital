import { CircleCheck } from "lucide-react";

export function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div role="status" className="mb-5 flex items-start gap-2 rounded-xl border border-good/30 bg-good-soft px-4 py-3 text-sm leading-7 text-good">
      <CircleCheck className="mt-1 size-5 shrink-0" aria-hidden />
      <span>{children}</span>
    </div>
  );
}
