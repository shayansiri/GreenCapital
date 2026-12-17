"use client";

import { useFormStatus } from "react-dom";
import { FlaskConical, LoaderCircle } from "lucide-react";
import { startDemoAction } from "@/server/actions/demo";
import { buttonClass } from "@/components/ui/button";

function Submit({ label, variant, size }: { label: string; variant: "mint" | "primary" | "secondary"; size: "md" | "lg" }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={buttonClass(variant, size, variant === "mint" ? "btn-glow" : undefined)}>
      {pending ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <FlaskConical className="size-4" aria-hidden />}
      {pending ? "در حال آماده‌سازی حساب دمو…" : label}
    </button>
  );
}

export function DemoButton({
  label = "امتحان رایگان با حساب دمو",
  variant = "mint",
  size = "lg",
}: {
  label?: string;
  variant?: "mint" | "primary" | "secondary";
  size?: "md" | "lg";
}) {
  return (
    <form action={startDemoAction}>
      <Submit label={label} variant={variant} size={size} />
    </form>
  );
}
