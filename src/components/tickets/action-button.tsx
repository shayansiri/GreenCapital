"use client";

import { useActionState } from "react";
import type { ActionState } from "@/server/actions/state";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { ActionForm } from "@/components/ui/action-form";

export function ActionButton({
  action,
  fields,
  children,
  variant = "secondary",
  pendingText,
}: {
  action: (state: ActionState, fd: FormData) => Promise<ActionState>;
  fields: Record<string, string>;
  children: React.ReactNode;
  variant?: "primary" | "secondary" | "danger" | "ghost";
  pendingText?: string;
}) {
  const [state, formAction] = useActionState(action, {});
  return (
    <ActionForm action={formAction} className="grid gap-2">
      {Object.entries(fields).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <SubmitButton variant={variant} size="sm" pendingText={pendingText}>
        {children}
      </SubmitButton>
      <FormAlert error={state.error} />
    </ActionForm>
  );
}
