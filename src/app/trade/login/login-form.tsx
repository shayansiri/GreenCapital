"use client";

import { useActionState } from "react";
import { terminalLoginAction } from "@/server/actions/terminal";
import { Field } from "@/components/ui/field";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { ActionForm } from "@/components/ui/action-form";

export function TerminalLoginForm({ login }: { login?: string }) {
  const [state, action] = useActionState(terminalLoginAction, {});
  return (
    <ActionForm action={action} className="grid gap-4">
      <Field label="شماره حساب (نام کاربری)" htmlFor="login">
        <input id="login" name="login" defaultValue={login} required dir="ltr" autoComplete="username" className="field text-start font-mono" placeholder="51204123" />
      </Field>
      <Field label="رمز عبور حساب" htmlFor="password" hint="رمزی که پشتیبانی برای این حساب تخصیص داده و در داشبورد شما نمایش داده می‌شود.">
        <input id="password" name="password" type="password" required dir="ltr" autoComplete="current-password" className="field text-start font-mono" />
      </Field>
      <FormAlert error={state.error} />
      <SubmitButton size="lg" pendingText="در حال ورود…">
        ورود به پلتفرم
      </SubmitButton>
    </ActionForm>
  );
}
