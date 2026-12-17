"use client";

import { useActionState, useRef, useState } from "react";
import Link from "next/link";
import { Dices } from "lucide-react";
import { createDiscountAction, updateDiscountAction } from "@/server/actions/admin";
import { Field } from "@/components/ui/field";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { ActionForm } from "@/components/ui/action-form";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { faNum, sizeLabel } from "@/lib/format";

function randomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint32Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

export type DiscountEdit = {
  id: string;
  code: string;
  kind: "percent" | "fixed";
  value: number;
  maxUses: number | null;
  usedCount: number;
  expires: string | null;
  planIds: string[] | null;
  note: string | null;
  isActive: boolean;
};

export function DiscountForm({ plans, edit }: { plans: { id: string; accountSize: number; isActive: boolean }[]; edit?: DiscountEdit }) {
  const [state, action] = useActionState(edit ? updateDiscountAction : createDiscountAction, {});
  const [kind, setKind] = useState<"percent" | "fixed">(edit?.kind ?? "percent");
  const [scope, setScope] = useState<"all" | "some">(edit?.planIds ? "some" : "all");
  const [expiry, setExpiry] = useState<"keep" | "none" | "days">(edit?.expires ? "keep" : "none");
  const code = useRef<HTMLInputElement>(null);
  const days = (
    <input id="d-days" name="validDays" dir="ltr" inputMode="numeric" className="field text-start" placeholder="30" required={!!edit} />
  );
  return (
    <ActionForm action={action} className="grid gap-4">
      {edit ? <input type="hidden" name="id" value={edit.id} /> : null}
      <Field label="کد" htmlFor="d-code" hint="حروف لاتین و عدد؛ معامله‌گر بدون توجه به بزرگی و کوچکی حروف وارد می‌کند.">
        <div className="flex gap-1">
          <input
            id="d-code"
            ref={code}
            name="code"
            required
            dir="ltr"
            autoComplete="off"
            defaultValue={edit?.code}
            className="field text-start font-mono uppercase"
            placeholder="YALDA30"
          />
          <button
            type="button"
            onClick={() => {
              if (code.current) code.current.value = randomCode();
            }}
            className="inline-flex size-[2.6rem] shrink-0 items-center justify-center rounded-[10px] border border-line-strong text-muted hover:border-brand hover:text-brand"
            aria-label="ساخت کد تصادفی"
            title="ساخت کد تصادفی"
          >
            <Dices className="size-4" aria-hidden />
          </button>
        </div>
      </Field>
      <div className="grid grid-cols-[1fr_8rem] items-start gap-2">
        <Field label={kind === "percent" ? "درصد تخفیف" : "مبلغ تخفیف (دلار)"} htmlFor="d-value">
          <input
            id="d-value"
            name="value"
            required
            dir="ltr"
            inputMode="decimal"
            defaultValue={edit?.value}
            className="field text-start"
            placeholder={kind === "percent" ? "20" : "50"}
          />
        </Field>
        <Field label="نوع" htmlFor="d-kind">
          <select id="d-kind" name="kind" value={kind} onChange={(e) => setKind(e.target.value as "percent" | "fixed")} className="field">
            <option value="percent">درصد</option>
            <option value="fixed">مبلغ ثابت</option>
          </select>
        </Field>
      </div>
      {edit ? (
        <>
          <Field label="سقف استفاده (کل خریدها)" htmlFor="d-max" hint={`خالی: نامحدود. تا حالا ${faNum(edit.usedCount)} بار استفاده شده.`}>
            <input id="d-max" name="maxUses" dir="ltr" inputMode="numeric" defaultValue={edit.maxUses ?? ""} className="field text-start" placeholder="100" />
          </Field>
          <div className={cn("grid items-start gap-2", expiry === "days" && "grid-cols-[1fr_6rem]")}>
            <Field label="انقضا" htmlFor="d-expiry">
              <select id="d-expiry" name="expiry" value={expiry} onChange={(e) => setExpiry(e.target.value as typeof expiry)} className="field">
                {edit.expires ? <option value="keep">بدون تغییر (تا {edit.expires})</option> : null}
                <option value="none">بدون انقضا</option>
                <option value="days">چند روز از امروز</option>
              </select>
            </Field>
            {expiry === "days" ? (
              <Field label="روز" htmlFor="d-days">
                {days}
              </Field>
            ) : null}
          </div>
        </>
      ) : (
        <div className="grid grid-cols-2 items-start gap-2">
          <Field label="سقف استفاده" htmlFor="d-max" hint="خالی: نامحدود">
            <input id="d-max" name="maxUses" dir="ltr" inputMode="numeric" className="field text-start" placeholder="100" />
          </Field>
          <Field label="اعتبار (روز)" htmlFor="d-days" hint="خالی: بدون انقضا">
            {days}
          </Field>
        </div>
      )}
      <fieldset className="grid gap-2">
        <legend className="mb-1.5 text-sm font-medium">چالش‌های مشمول</legend>
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface-2/60 p-1 text-sm ring-1 ring-line">
          {(
            [
              ["all", "همه چالش‌ها"],
              ["some", "فقط چالش‌های انتخابی"],
            ] as const
          ).map(([value, label]) => (
            <label
              key={value}
              className={cn(
                "flex cursor-pointer items-center justify-center rounded-lg px-2 py-1.5 text-center transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand",
                scope === value ? "bg-surface font-semibold text-ink shadow-sm ring-1 ring-line-strong" : "text-muted hover:text-ink",
              )}
            >
              <input type="radio" name="scope" value={value} checked={scope === value} onChange={() => setScope(value)} className="sr-only" />
              {label}
            </label>
          ))}
        </div>
        {scope === "some" ? (
          <div className="grid grid-cols-2 gap-1.5">
            {plans.map((p) => (
              <label
                key={p.id}
                className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm ring-1 ring-line transition hover:ring-brand has-[:checked]:bg-brand-soft has-[:checked]:ring-brand has-[:focus-visible]:ring-2"
              >
                <input
                  type="checkbox"
                  name="planIds"
                  value={p.id}
                  defaultChecked={edit?.planIds?.includes(p.id)}
                  className="size-4 shrink-0 accent-[var(--brand)]"
                />
                <span className={cn("min-w-0 truncate", !p.isActive && "text-muted")}>{sizeLabel(p.accountSize)}</span>
              </label>
            ))}
          </div>
        ) : null}
        {scope === "some" ? <p className="text-xs text-muted">کد فقط هنگام خرید همین سایزها پذیرفته می‌شود.</p> : null}
      </fieldset>
      <Field label="یادداشت (اختیاری)" htmlFor="d-note">
        <input id="d-note" name="note" defaultValue={edit?.note ?? ""} className="field" placeholder="مثلاً کمپین یلدا، اینستاگرام" />
      </Field>
      {edit ? (
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" name="isActive" defaultChecked={edit.isActive} className="size-4 accent-[var(--brand)]" />
          کد فعال است
        </label>
      ) : null}
      <p className="text-xs leading-6 text-muted">
        {edit
          ? "خریدهای قبلی با همان کد و مبلغ تخفیفی که خریده شده‌اند ثبت می‌مانند؛ تغییرات فقط برای خریدهای بعدی است."
          : "هر معامله‌گر می‌تواند یک کد را برای چند خرید استفاده کند؛ سقف استفاده کل خریدها را می‌شمارد. تخفیف هیچ‌وقت از قیمت چالش بیشتر نمی‌شود."}
      </p>
      <FormAlert error={state.error} />
      {edit ? (
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <SubmitButton pendingText="در حال ذخیره…">ذخیره تغییرات</SubmitButton>
          <Link href="/admin/discounts" className={buttonClass("ghost", "md")}>
            انصراف
          </Link>
        </div>
      ) : (
        <SubmitButton pendingText="در حال ساخت…">ساخت کد تخفیف</SubmitButton>
      )}
    </ActionForm>
  );
}
