"use client";

import { useActionState, useState } from "react";
import { RotateCcw, Trophy } from "lucide-react";
import { joinTournamentAction, retryTournamentAction, setPrizeWalletAction } from "@/server/actions/tournaments";
import { ActionForm } from "@/components/ui/action-form";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { Field } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { faNum } from "@/lib/format";

export function JoinForm({
  tournamentId,
  feeLabel,
  free,
  methods,
  tomanPerUsd,
  feeCents,
}: {
  tournamentId: string;
  feeLabel: string;
  free: boolean;
  methods: { id: string; label: string; kind: "demo" | "paystar" | "tetraminator" | "nowpayments" | "variza" }[];
  tomanPerUsd: number | null;
  feeCents: number;
}) {
  const [state, action] = useActionState(joinTournamentAction, {});
  const [method, setMethod] = useState(methods[0]?.id ?? "");
  const chosen = methods.find((m) => m.id === method);
  return (
    <ActionForm action={action} className="grid gap-4">
      <input type="hidden" name="tournamentId" value={tournamentId} />
      {!free ? (
        <fieldset className="grid gap-2">
          <legend className="mb-1.5 text-sm font-semibold">روش پرداخت ورودی ({feeLabel})</legend>
          {methods.length === 0 ? <p className="text-sm text-bad">در حال حاضر روش پرداختی فعال نیست؛ با پشتیبانی تماس بگیرید.</p> : null}
          {methods.map((m) => (
            <label
              key={m.id}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2.5 text-sm ring-1 ring-line transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand",
                method === m.id ? "bg-brand-soft ring-brand" : "hover:ring-line-strong",
              )}
            >
              <input type="radio" name="paymentMethod" value={m.id} checked={method === m.id} onChange={() => setMethod(m.id)} className="size-4 accent-[var(--brand)]" />
              <span className="flex-1">{m.label}</span>
              {m.kind === "demo" ? <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[0.65rem] text-muted">آزمایشی</span> : null}
            </label>
          ))}
          {(chosen?.kind === "paystar" || chosen?.kind === "tetraminator") && tomanPerUsd ? (
            <p className="text-xs leading-6 text-muted">
              مبلغ قابل پرداخت: {faNum(Math.round((feeCents * tomanPerUsd) / 100))} تومان
              {chosen.kind === "tetraminator" ? " · مهلت پرداخت در درگاه ۶۰ دقیقه است." : ""}
            </p>
          ) : null}
          {chosen?.kind === "nowpayments" ? (
            <p className="text-xs leading-6 text-muted">مبلغ قابل پرداخت: {faNum(feeCents / 100)} دلار (به ارز دیجیتال). در صفحه پرداخت، ارز را انتخاب می‌کنید و ثبت‌نام بعد از تأیید شبکه انجام می‌شود.</p>
          ) : null}
        </fieldset>
      ) : null}
      <label className="flex cursor-pointer items-start gap-2 text-sm leading-7">
        <input type="checkbox" name="acceptRules" required className="mt-1.5 size-4 shrink-0 accent-[var(--brand)]" />
        شروط این تورنومنت، تقسیم جوایز و قوانین ضدتقلب را خواندم و می‌پذیرم. می‌دانم جک‌پات فقط با احراز همه شروط آن پرداخت می‌شود.
      </label>
      <FormAlert error={state.error} />
      <SubmitButton variant="gold" size="lg" pendingText="در حال ثبت‌نام…" disabled={!free && methods.length === 0}>
        <Trophy className="size-4" aria-hidden />
        {free ? "ثبت‌نام رایگان" : `پرداخت ${feeLabel} و ثبت‌نام`}
      </SubmitButton>
    </ActionForm>
  );
}

export function PrizeWalletForm({
  entryId,
  tournamentId,
  methods,
  current,
}: {
  entryId: string;
  tournamentId: string;
  methods: { id: string; label: string; addressLabel: string; placeholder: string }[];
  current: { method: string | null; address: string | null };
}) {
  const [state, action] = useActionState(setPrizeWalletAction, {});
  const [method, setMethod] = useState(current.method ?? methods[0].id);
  const m = methods.find((x) => x.id === method) ?? methods[0];
  return (
    <ActionForm action={action} className="grid gap-3">
      <input type="hidden" name="entryId" value={entryId} />
      <input type="hidden" name="tournamentId" value={tournamentId} />
      <Field label="شبکه" htmlFor="pw-method">
        <select id="pw-method" name="method" value={method} onChange={(e) => setMethod(e.target.value)} className="field">
          {methods.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label={m.addressLabel} htmlFor="pw-address">
        <input id="pw-address" name="address" defaultValue={current.address ?? ""} required dir="ltr" placeholder={m.placeholder} className="field text-start font-mono" />
      </Field>
      <FormAlert error={state.error} />
      {state.ok && state.message ? <p className="text-sm text-good">{state.message}</p> : null}
      <SubmitButton size="sm" variant="secondary" pendingText="در حال ثبت…">
        ثبت آدرس کیف پول
      </SubmitButton>
    </ActionForm>
  );
}

export function RetryForm({ tournamentId, left }: { tournamentId: string; left: number }) {
  const [state, action] = useActionState(retryTournamentAction, {});
  return (
    <ActionForm action={action} className="grid w-full max-w-sm gap-3">
      <input type="hidden" name="tournamentId" value={tournamentId} />
      <FormAlert error={state.error} />
      <SubmitButton variant="gold" size="lg" pendingText="در حال ساخت حساب تازه…">
        <RotateCcw className="size-4" aria-hidden />
        تلاش مجدد با حساب تازه
      </SubmitButton>
      <p className="text-center text-xs text-[#f4efe2]/60">
        <span className="num">{faNum(left)}</span> فرصت باقی‌مانده · رایگان
      </p>
    </ActionForm>
  );
}
