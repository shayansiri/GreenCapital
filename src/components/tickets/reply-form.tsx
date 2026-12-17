"use client";

import { useActionState, useEffect, useRef } from "react";
import type { ActionState } from "@/server/actions/state";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { ActionForm } from "@/components/ui/action-form";

export function ReplyForm({
  ticketId,
  action,
  placeholder = "پیام خود را بنویسید…",
}: {
  ticketId: string;
  action: (state: ActionState, fd: FormData) => Promise<ActionState>;
  placeholder?: string;
}) {
  const [state, formAction] = useActionState(action, {});
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state]);
  return (
    <ActionForm ref={ref} action={formAction} className="card grid gap-3 p-4">
      <input type="hidden" name="ticketId" value={ticketId} />
      <label htmlFor="reply-body" className="text-sm font-semibold">
        پاسخ
      </label>
      <textarea id="reply-body" name="body" rows={3} className="field leading-7" placeholder={placeholder} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <input
          id="reply-files"
          name="files"
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,application/pdf"
          aria-label="پیوست فایل"
          className="max-w-full text-xs text-muted file:me-3 file:rounded-md file:border-0 file:bg-brand-soft file:px-3 file:py-1 file:text-xs file:font-semibold file:text-brand"
        />
        <SubmitButton size="sm" pendingText="در حال ارسال…">
          ارسال پیام
        </SubmitButton>
      </div>
      <FormAlert error={state.error} message={state.message} />
    </ActionForm>
  );
}
