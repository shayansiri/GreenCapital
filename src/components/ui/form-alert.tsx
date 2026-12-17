import { CircleAlert, CircleCheck } from "lucide-react";
import { cn } from "@/lib/cn";

export function FormAlert({ error, message, className }: { error?: string; message?: string; className?: string }) {
  if (!error && !message) return null;
  const isError = Boolean(error);
  const Icon = isError ? CircleAlert : CircleCheck;
  return (
    <div
      role={isError ? "alert" : "status"}
      className={cn(
        "flex items-start gap-2 rounded-[10px] px-3 py-2.5 text-sm leading-6",
        isError ? "bg-bad-soft text-bad" : "bg-good-soft text-good",
        className,
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{error ?? message}</span>
    </div>
  );
}
