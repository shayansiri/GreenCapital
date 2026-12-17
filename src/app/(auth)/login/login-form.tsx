"use client";

import { useActionState } from "react";
import Link from "next/link";
import { loginAction } from "@/server/actions/auth";
import { Field } from "@/components/ui/field";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { ActionForm } from "@/components/ui/action-form";

export function LoginForm({ next }: { next?: string }) {
  const [state, action] = useActionState(loginAction, {});
  return (
    <ActionForm action={action} className="grid gap-4">
      <input type="hidden" name="next" value={next ?? ""} />
      <Field label="ایمیل" htmlFor="email">
        <input id="email" name="email" type="email" required autoComplete="email" dir="ltr" className="field text-start" placeholder="you@example.com" />
      </Field>
      <Field label="رمز عبور" htmlFor="password">
        <input id="password" name="password" type="password" required autoComplete="current-password" dir="ltr" className="field text-start" />
      </Field>
      <Link href="/forgot-password" className="-mt-2 justify-self-end text-sm font-semibold text-brand hover:underline">
        رمز عبور را فراموش کرده‌ای؟
      </Link>
      <FormAlert error={state.error} />
      <SubmitButton size="lg" pendingText="در حال ورود…">ورود به داشبورد</SubmitButton>
    </ActionForm>
  );
}
