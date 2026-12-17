"use client";

import { useFormStatus } from "react-dom";
import { LoaderCircle, LogOut } from "lucide-react";

export function LogoutButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending}
      className="inline-flex size-8 items-center justify-center rounded-lg text-on-evergreen-muted hover:bg-white/8 hover:text-on-evergreen disabled:cursor-wait"
      aria-label="خروج از حساب"
      title="خروج"
    >
      {pending ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <LogOut className="size-4" aria-hidden />}
    </button>
  );
}
