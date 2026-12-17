"use client";

import { useActionState } from "react";
import { Trash2 } from "lucide-react";
import { deleteDiscountAction } from "@/server/actions/admin";
import { ActionForm } from "@/components/ui/action-form";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { faNum } from "@/lib/format";

export function DiscountDelete({ id, code, usedCount, label = false }: { id: string; code: string; usedCount: number; label?: boolean }) {
  const [state, action] = useActionState(deleteDiscountAction, {});
  const ask =
    `کد تخفیف ${code} برای همیشه حذف شود؟ دیگر کسی نمی‌تواند از آن استفاده کند.` +
    (usedCount > 0 ? ` ${faNum(usedCount)} خرید قبلی با همین کد و مبلغ تخفیف در سابقه می‌ماند.` : "");
  return (
    <ActionForm
      action={(fd) => {
        if (window.confirm(ask)) action(fd);
      }}
      className="grid gap-2"
    >
      <input type="hidden" name="id" value={id} />
      <SubmitButton variant={label ? "danger" : "ghost"} size="sm" pendingText={label ? "در حال حذف…" : undefined} aria-label={`حذف کد ${code}`} title="حذف کد">
        <Trash2 className="size-4" aria-hidden />
        {label ? "حذف کد" : null}
      </SubmitButton>
      <FormAlert error={state.error} />
    </ActionForm>
  );
}
