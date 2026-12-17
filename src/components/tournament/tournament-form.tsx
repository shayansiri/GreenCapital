"use client";

import { useActionState, useMemo, useState } from "react";
import { Crown, Lock, Medal, Plus, RotateCcw, Trash2 } from "lucide-react";
import { saveTournamentAction } from "@/server/actions/tournaments";
import { Field } from "@/components/ui/field";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { ActionForm } from "@/components/ui/action-form";
import { cn } from "@/lib/cn";
import { faNum } from "@/lib/format";
import { JALALI_MONTHS, dayKeyToJalali, jalaliMonthLength, jalaliToDayKey } from "@/lib/jalali";
import { CRITERION_LABEL, NUMBER_CRITERIA, ordinalFa, type NumberCriterion } from "@/lib/tournament";

export type TournamentFormValues = { f: Record<string, string>; splits: string[]; perks: string[] };

const FROZEN = [
  "startsAt",
  "endsAt",
  "startingBalance",
  "leverage",
  "entryFee",
  "jackpotFeePct",
  "secondaryFeePct",
  "jackpotCarry",
  "secondaryCarry",
  "carriedFromId",
  "perksNeedQualification",
  "unqualifiedPolicy",
  "fraudPolicy",
  "earlyCount",
  "earlyPlanId",
  "lossDailyPct",
  "lossTotalPct",
  "retries",
  ...(["jackpot", "secondary"] as const).flatMap((p) => [`${p}.requireClean`, ...NUMBER_CRITERIA.flatMap((k) => [`${p}.${k}`, `${p}.${k}.on`])]),
];

const UNIT: Record<NumberCriterion, string> = {
  minProfitPct: "٪",
  minTrades: "معامله",
  maxDrawdownPct: "٪",
  maxDailyDrawdownPct: "٪",
  maxTrailingDrawdownPct: "٪",
  minProfitFactor: "",
  minTradingDays: "روز",
  maxRiskPerTradePct: "٪",
};

const HINT: Partial<Record<NumberCriterion, string>> = {
  maxDrawdownPct: "از بالانس اولیه، روی اکوییتی",
  maxDailyDrawdownPct: "از بالانس ابتدای هر روز",
  maxTrailingDrawdownPct: "از بالاترین اکوییتی تا آن لحظه؛ با هر سقف تازه بالا می‌رود",
  maxRiskPerTradePct: "بیشترین زیان شناور یک معامله، از بالانس اولیه",
};

function Toggle({ name, checked, onChange, label }: { name: string; checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="relative inline-flex shrink-0 cursor-pointer items-center" title={checked ? "فعال" : "غیرفعال"}>
      <input type="checkbox" name={name} checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label={label} className="peer sr-only" />
      <span className="h-6 w-11 rounded-full bg-line-strong transition peer-checked:bg-brand peer-focus-visible:ring-2 peer-focus-visible:ring-brand peer-focus-visible:ring-offset-2" />
      <span className="absolute start-0.5 top-0.5 size-5 rounded-full bg-white shadow transition peer-checked:-translate-x-5" />
    </label>
  );
}

function CriterionRow({ prefix, k, values }: { prefix: string; k: NumberCriterion; values: TournamentFormValues }) {
  const [on, setOn] = useState(values.f[`${prefix}.${k}.on`] === "on");
  const id = `${prefix}.${k}`;
  return (
    <div className={cn("grid gap-2 rounded-xl p-3 ring-1 transition", on ? "bg-surface ring-line-strong" : "bg-surface-2/40 ring-line")}>
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className={cn("text-sm font-semibold", !on && "text-muted")}>
          {CRITERION_LABEL[k]}
        </label>
        <Toggle name={`${id}.on`} checked={on} onChange={setOn} label={`${CRITERION_LABEL[k]} فعال باشد`} />
      </div>
      <div className={cn(!on && "opacity-45")}>
        <NumInput name={id} defaultValue={values.f[id] ?? ""} suffix={UNIT[k]} readOnly={!on} />
      </div>
      {HINT[k] ? <p className="text-[11px] leading-5 text-muted">{HINT[k]}</p> : null}
      {!on ? <p className="text-[11px] text-muted">غیرفعال: بررسی و نمایش داده نمی‌شود.</p> : null}
    </div>
  );
}

function CleanRow({ prefix, values }: { prefix: string; values: TournamentFormValues }) {
  const [on, setOn] = useState(values.f[`${prefix}.requireClean`] === "on");
  return (
    <div className={cn("flex items-center justify-between gap-3 rounded-xl p-3 ring-1 sm:col-span-2", on ? "bg-surface ring-line-strong" : "bg-surface-2/40 ring-line")}>
      <div>
        <div className={cn("text-sm font-semibold", !on && "text-muted")}>{CRITERION_LABEL.requireClean}</div>
        <p className="text-[11px] leading-5 text-muted">بدون هشدار تقلب در «تشخیص تقلب»</p>
      </div>
      <Toggle name={`${prefix}.requireClean`} checked={on} onChange={setOn} label={`${CRITERION_LABEL.requireClean} فعال باشد`} />
    </div>
  );
}

function Section({ title, hint, icon, children, locked }: { title: string; hint?: string; icon?: React.ReactNode; children: React.ReactNode; locked?: boolean }) {
  return (
    <section className="card p-5">
      <h2 className="flex items-center gap-2 font-semibold">
        {icon}
        {title}
        {locked ? (
          <span className="ms-auto inline-flex items-center gap-1 text-xs font-normal text-muted">
            <Lock className="size-3.5" aria-hidden />
            قفل پس از انتشار
          </span>
        ) : null}
      </h2>
      {hint ? <p className="mt-1 text-xs leading-6 text-muted">{hint}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function NumInput({
  name,
  defaultValue,
  placeholder,
  suffix,
  id,
  readOnly,
}: {
  name: string;
  defaultValue: string;
  placeholder?: string;
  suffix?: string;
  id?: string;
  readOnly?: boolean;
}) {
  return (
    <div className="relative">
      <input
        id={id ?? name}
        name={name}
        defaultValue={defaultValue}
        readOnly={readOnly}
        dir="ltr"
        inputMode="decimal"
        autoComplete="off"
        placeholder={placeholder}
        className={cn("field text-left", suffix && "pr-16")}
      />
      {suffix ? <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted">{suffix}</span> : null}
    </div>
  );
}

function JalaliDateTime({ name, defaultValue, optional, label, hint }: { name: string; defaultValue: string; optional?: boolean; label: string; hint?: string }) {
  const [value, setValue] = useState(defaultValue);
  const [key, time] = value ? value.split("T") : ["", "00:00"];
  const today = new Date().toISOString().slice(0, 10);
  const [jy, jm, jd] = dayKeyToJalali(key || today);
  const thisYear = dayKeyToJalali(today)[0];
  const set = (y: number, m: number, d: number, t = time || "00:00") => setValue(`${jalaliToDayKey(y, m, Math.min(d, jalaliMonthLength(y, m)))}T${t}`);
  return (
    <Field label={label} htmlFor={`${name}-d`} hint={hint}>
      <input type="hidden" name={name} value={value} />
      {optional && !value ? (
        <button type="button" onClick={() => set(jy, jm, jd, "23:59")} className="field text-start text-muted hover:text-ink">
          تعیین نشده (تا پایان تورنومنت) · تعیین کنید
        </button>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          <select id={`${name}-d`} aria-label="روز" value={jd} onChange={(e) => set(jy, jm, Number(e.target.value))} className="field w-auto">
            {Array.from({ length: jalaliMonthLength(jy, jm) }, (_, i) => i + 1).map((d) => (
              <option key={d} value={d}>
                {faNum(d)}
              </option>
            ))}
          </select>
          <select aria-label="ماه" value={jm} onChange={(e) => set(jy, Number(e.target.value), jd)} className="field w-auto">
            {JALALI_MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </select>
          <select aria-label="سال" value={jy} onChange={(e) => set(Number(e.target.value), jm, jd)} className="field w-auto">
            {[thisYear - 1, thisYear, thisYear + 1, thisYear + 2].map((y) => (
              <option key={y} value={y}>
                {faNum(y)}
              </option>
            ))}
          </select>
          <input type="time" aria-label="ساعت" value={time} onChange={(e) => set(jy, jm, jd, e.target.value || "00:00")} dir="ltr" className="field w-auto" />
          {optional ? (
            <button type="button" onClick={() => setValue("")} className="px-2 text-xs text-muted hover:text-bad">
              حذف
            </button>
          ) : null}
        </div>
      )}
    </Field>
  );
}

function CriteriaFields({ prefix, values }: { prefix: "jackpot" | "secondary"; values: TournamentFormValues }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {NUMBER_CRITERIA.map((k) => (
        <CriterionRow key={k} prefix={prefix} k={k} values={values} />
      ))}
      <CleanRow prefix={prefix} values={values} />
    </div>
  );
}

function SplitEditor({ initial }: { initial: { split: string; perk: string }[] }) {
  const [rows, setRows] = useState(initial.length ? initial : [{ split: "100", perk: "" }]);
  const sum = useMemo(() => rows.reduce((a, r) => a + (Number(r.split.replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))) || 0), 0), [rows]);
  const update = (i: number, patch: Partial<{ split: string; perk: string }>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="grid gap-2">
      {rows.map((r, i) => (
        <div key={i} className="grid grid-cols-[4.5rem_6.5rem_1fr_auto] items-center gap-2">
          <span className="text-sm font-semibold">نفر {ordinalFa(i + 2)}</span>
          <div className="relative">
            <input
              name="split"
              aria-label={`سهم نفر ${ordinalFa(i + 2)}`}
              value={r.split}
              onChange={(e) => update(i, { split: e.target.value })}
              dir="ltr"
              inputMode="decimal"
              className="field pr-8 text-left"
            />
            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted">٪</span>
          </div>
          <input name="perk" aria-label={`جایزه غیرنقدی نفر ${ordinalFa(i + 2)}`} value={r.perk} onChange={(e) => update(i, { perk: e.target.value })} placeholder="جایزه غیرنقدی (اختیاری)" className="field" />
          <button
            type="button"
            onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
            disabled={rows.length === 1}
            aria-label="حذف رتبه"
            className="inline-flex size-9 items-center justify-center rounded-lg text-muted hover:bg-bad-soft hover:text-bad disabled:opacity-40"
          >
            <Trash2 className="size-4" aria-hidden />
          </button>
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={() => setRows((rs) => [...rs, { split: "0", perk: "" }])}
          disabled={rows.length >= 20}
          className="inline-flex items-center gap-1 text-sm text-brand hover:underline disabled:opacity-40"
        >
          <Plus className="size-4" aria-hidden />
          رتبه دیگر
        </button>
        <span className={cn("num text-sm", Math.abs(sum - 100) < 0.001 ? "text-good" : "text-bad")}>مجموع: {faNum(sum, 2)}٪ از ۱۰۰٪</span>
      </div>
    </div>
  );
}

function FrozenMirror({ values }: { values: TournamentFormValues }) {
  return (
    <>
      {FROZEN.map((k) => (values.f[k] ? <input key={k} type="hidden" name={k} value={values.f[k]} /> : null))}
      {values.splits.map((s, i) => (
        <input key={`s${i}`} type="hidden" name="split" value={s} />
      ))}
      {values.splits.map((_, i) => (
        <input key={`p${i}`} type="hidden" name="perk" value={values.perks[i] ?? ""} />
      ))}
    </>
  );
}

export type BonusPlanOption = { id: string; label: string };

function EarlyBonusFields({ values, plans, locked }: { values: TournamentFormValues; plans: BonusPlanOption[]; locked: boolean }) {
  const [count, setCount] = useState(values.f.earlyCount || "0");
  const on = Number(count.replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))) > 0;
  if (locked) {
    const plan = plans.find((p) => p.id === values.f.earlyPlanId);
    return (
      <p className="text-sm">
        {Number(values.f.earlyCount) > 0 ? (
          <>
            <span className="num">{faNum(Number(values.f.earlyCount))}</span> ثبت‌نام اول: حساب چالش {plan?.label ?? "—"}
          </>
        ) : (
          "غیرفعال"
        )}
      </p>
    );
  }
  return (
    <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
      <Field label="تعداد ثبت‌نام‌های اول" htmlFor="earlyCount" hint="۰: بدون جایزه.">
        <input
          id="earlyCount"
          name="earlyCount"
          value={count}
          onChange={(e) => setCount(e.target.value)}
          dir="ltr"
          inputMode="numeric"
          className="field text-left"
        />
      </Field>
      <Field label="بالانس حساب چالش" htmlFor="earlyPlanId" hint="سایزهای «چالش‌ها و قیمت‌ها»؛ برای سایزی که فروخته نمی‌شود، آن را آنجا بسازید و غیرفعال کنید.">
        <select id="earlyPlanId" name="earlyPlanId" defaultValue={values.f.earlyPlanId} disabled={!on} className="field disabled:opacity-50">
          <option value="">انتخاب کنید…</option>
          {plans.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </Field>
    </div>
  );
}

function LossRetryFields({ values, locked }: { values: TournamentFormValues; locked: boolean }) {
  if (locked) {
    const pct = (v: string | undefined) => (v ? <span className="num">{faNum(Number(v), 2)}٪</span> : "بدون حد");
    const retries = Number(values.f.retries || 0);
    return (
      <ul className="grid gap-1.5 text-sm sm:grid-cols-3">
        <li className="flex justify-between gap-2 rounded-lg bg-surface-2/50 px-3 py-1.5">
          <span className="text-ink-2">حد ضرر روزانه</span>
          <span className="font-medium">{pct(values.f.lossDailyPct)}</span>
        </li>
        <li className="flex justify-between gap-2 rounded-lg bg-surface-2/50 px-3 py-1.5">
          <span className="text-ink-2">حد ضرر کلی</span>
          <span className="font-medium">{pct(values.f.lossTotalPct)}</span>
        </li>
        <li className="flex justify-between gap-2 rounded-lg bg-surface-2/50 px-3 py-1.5">
          <span className="text-ink-2">تلاش مجدد</span>
          <span className="font-medium">{retries ? <span className="num">{faNum(retries)} بار</span> : "ندارد"}</span>
        </li>
      </ul>
    );
  }
  return (
    <div className="grid items-start gap-4 sm:grid-cols-3">
      <Field label="حد ضرر روزانه" htmlFor="lossDailyPct" hint="از بالانس ابتدای هر روز (نیمه‌شب تهران)، روی اکوییتی. خالی: بدون حد.">
        <NumInput name="lossDailyPct" defaultValue={values.f.lossDailyPct ?? ""} placeholder="بدون حد" suffix="٪" />
      </Field>
      <Field label="حد ضرر کلی" htmlFor="lossTotalPct" hint="از بالانس اولیه، روی اکوییتی. خالی: فقط با صفر شدن حساب.">
        <NumInput name="lossTotalPct" defaultValue={values.f.lossTotalPct ?? ""} placeholder="بدون حد" suffix="٪" />
      </Field>
      <Field label="تعداد تلاش مجدد" htmlFor="retries" hint="۰: بدون تلاش مجدد. هر تلاش یک حساب تازه با بالانس کامل و رایگان است.">
        <NumInput name="retries" defaultValue={values.f.retries ?? "0"} suffix="بار" />
      </Field>
    </div>
  );
}

export function TournamentForm({
  id,
  values,
  locked,
  carryNote,
  plans,
}: {
  id?: string;
  values: TournamentFormValues;
  locked: boolean;
  carryNote?: string;
  plans: BonusPlanOption[];
}) {
  const [state, action] = useActionState(saveTournamentAction, {});
  const splits = values.splits.map((s, i) => ({ split: s, perk: values.perks[i] ?? "" }));
  return (
    <ActionForm action={action} className="grid gap-5">
      {id ? <input type="hidden" name="id" value={id} /> : null}
      {locked ? <FrozenMirror values={values} /> : null}

      <Section title="مشخصات و زمان‌بندی">
        <div className="grid gap-4">
          <Field label="نام تورنومنت" htmlFor="name">
            <input id="name" name="name" defaultValue={values.f.name} required className="field" placeholder="Trade Jackpot آذر ۱۴۰۵" />
          </Field>
          <Field label="توضیحات (اختیاری)" htmlFor="description" hint="در صفحه تورنومنت به معامله‌گرها نشان داده می‌شود.">
            <textarea id="description" name="description" defaultValue={values.f.description} rows={3} className="field" />
          </Field>
          <fieldset disabled={locked} className="grid gap-4 sm:grid-cols-2">
            <JalaliDateTime name={locked ? "_startsAt" : "startsAt"} defaultValue={values.f.startsAt} label="شروع معاملات (به وقت تهران)" />
            <JalaliDateTime name={locked ? "_endsAt" : "endsAt"} defaultValue={values.f.endsAt} label="پایان معاملات (به وقت تهران)" hint="در این لحظه همه معاملات باز بسته می‌شود." />
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <JalaliDateTime name="registrationEndsAt" defaultValue={values.f.registrationEndsAt} optional label="مهلت ثبت‌نام (اختیاری)" />
            <Field label="ظرفیت (اختیاری)" htmlFor="maxEntries" hint="خالی: بدون محدودیت">
              <NumInput name="maxEntries" defaultValue={values.f.maxEntries} placeholder="۵۰۰" suffix="نفر" />
            </Field>
          </div>
        </div>
      </Section>

      <Section title="حساب و ورودی" locked={locked} hint="همه شرکت‌کننده‌ها با حساب یکسان شروع می‌کنند. ورودی صفر یعنی ثبت‌نام رایگان.">
        <fieldset disabled={locked} className="grid gap-4 sm:grid-cols-3">
          <Field label="بالانس اولیه" htmlFor="startingBalance">
            <NumInput name={locked ? "_startingBalance" : "startingBalance"} id="startingBalance" defaultValue={values.f.startingBalance} suffix="دلار" />
          </Field>
          <Field label="اهرم" htmlFor="leverage">
            <input id="leverage" name={locked ? "_leverage" : "leverage"} defaultValue={values.f.leverage} dir="ltr" className="field text-start" placeholder="1:100" />
          </Field>
          <Field label="هزینه ورودی" htmlFor="entryFee">
            <NumInput name={locked ? "_entryFee" : "entryFee"} id="entryFee" defaultValue={values.f.entryFee} suffix="دلار" />
          </Field>
        </fieldset>
      </Section>

      <Section
        title="استخرهای جایزه"
        hint="هر استخر = مبلغ پایه + مبلغ منتقل‌شده از دوره قبل + درصدی از هر ورودی پرداخت‌شده. پس از انتشار، مبلغ پایه فقط بیشتر می‌شود."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-3 rounded-xl bg-gold-soft/40 p-4 ring-1 ring-gold/25">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Crown className="size-4 text-gold" aria-hidden />
              جک‌پات
            </div>
            <Field label="مبلغ پایه" htmlFor="jackpotBase">
              <NumInput name="jackpotBase" defaultValue={values.f.jackpotBase} suffix="دلار" />
            </Field>
            <fieldset disabled={locked} className="grid gap-3">
              <Field label="سهم از هر ورودی" htmlFor="jackpotFeePct">
                <NumInput name={locked ? "_jackpotFeePct" : "jackpotFeePct"} id="jackpotFeePct" defaultValue={values.f.jackpotFeePct} suffix="٪" />
              </Field>
              <Field label="منتقل‌شده از دوره قبل" htmlFor="jackpotCarry">
                <NumInput name={locked ? "_jackpotCarry" : "jackpotCarry"} id="jackpotCarry" defaultValue={values.f.jackpotCarry} suffix="دلار" />
              </Field>
            </fieldset>
          </div>
          <div className="grid gap-3 rounded-xl bg-brand-soft/40 p-4 ring-1 ring-brand/20">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Medal className="size-4 text-brand" aria-hidden />
              استخر جانبی (رتبه‌های بعدی)
            </div>
            <Field label="مبلغ پایه" htmlFor="secondaryBase">
              <NumInput name="secondaryBase" defaultValue={values.f.secondaryBase} suffix="دلار" />
            </Field>
            <fieldset disabled={locked} className="grid gap-3">
              <Field label="سهم از هر ورودی" htmlFor="secondaryFeePct">
                <NumInput name={locked ? "_secondaryFeePct" : "secondaryFeePct"} id="secondaryFeePct" defaultValue={values.f.secondaryFeePct} suffix="٪" />
              </Field>
              <Field label="منتقل‌شده از دوره قبل" htmlFor="secondaryCarry">
                <NumInput name={locked ? "_secondaryCarry" : "secondaryCarry"} id="secondaryCarry" defaultValue={values.f.secondaryCarry} suffix="دلار" />
              </Field>
            </fieldset>
          </div>
        </div>
        {!locked ? <input type="hidden" name="carriedFromId" value={values.f.carriedFromId ?? ""} /> : null}
        {carryNote ? <p className="mt-3 text-xs leading-6 text-ink-2">{carryNote}</p> : null}
      </Section>

      <fieldset disabled={locked} className="grid gap-5">
        <Section
          title="حد ضرر و تلاش مجدد"
          icon={<RotateCcw className="size-4 text-brand" aria-hidden />}
          locked={locked}
          hint="با عبور اکوییتی از حد ضرر، حساب تورنومنت از دست می‌رود: معاملاتش بسته می‌شود و از رتبه‌بندی خارج می‌شود. با تلاش مجدد، معامله‌گر تا پایان مسابقه می‌تواند حساب تازه‌ای با بالانس کامل بگیرد و دوباره برای بردن رقابت کند؛ فقط آخرین حساب او حساب می‌شود."
        >
          <LossRetryFields values={values} locked={locked} />
        </Section>
        <Section
          title="شروط جک‌پات (رتبه اول)"
          icon={<Crown className="size-4 text-gold" aria-hidden />}
          locked={locked}
          hint="جک‌پات فقط وقتی پرداخت می‌شود که نفر اول همه این شروط را داشته باشد؛ وگرنه به دوره بعد منتقل می‌شود. هر شرط را با کلید کنارش فعال یا غیرفعال کنید؛ شرط غیرفعال بررسی و نمایش داده نمی‌شود و عددش برای بعد می‌ماند."
        >
          {locked ? <LockedCriteria values={values} prefix="jackpot" /> : <CriteriaFields prefix="jackpot" values={values} />}
        </Section>
        <Section
          title="شروط رتبه‌های بعدی"
          icon={<Medal className="size-4 text-brand" aria-hidden />}
          locked={locked}
          hint="سخت‌تر از یک مسابقه معمولی و آسان‌تر از جک‌پات. هر رتبه فقط با داشتن شروط فعال سهمش را می‌گیرد. هر شرط را با کلید کنارش فعال یا غیرفعال کنید."
        >
          {locked ? <LockedCriteria values={values} prefix="secondary" /> : <CriteriaFields prefix="secondary" values={values} />}
        </Section>
        <Section
          title="جایزه ثبت‌نام زودهنگام"
          locked={locked}
          hint="چند ثبت‌نام اول (به ترتیب تکمیل ثبت‌نام و پرداخت) علاوه بر حساب تورنومنت، یک حساب چالش دو مرحله‌ای رایگان با بالانس انتخابی هم می‌گیرند؛ مثل خرید چالش تحویل داده می‌شود."
        >
          <EarlyBonusFields values={values} plans={plans} locked={locked} />
        </Section>
        <Section title="تقسیم استخر جانبی" locked={locked} hint="رتبه اول سهمی از استخر جانبی ندارد. مجموع درصدها باید ۱۰۰ باشد.">
          {locked ? (
            <ul className="grid gap-1.5 text-sm">
              {values.splits.map((s, i) => (
                <li key={i}>
                  نفر {ordinalFa(i + 2)}: <span className="num">{s}٪</span>
                  {values.perks[i] ? ` + ${values.perks[i]}` : ""}
                </li>
              ))}
            </ul>
          ) : (
            <SplitEditor initial={splits} />
          )}
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <Field label="اگر رتبه‌ای شروط را نداشت" htmlFor="unqualifiedPolicy">
              <select id="unqualifiedPolicy" name={locked ? "_unqualifiedPolicy" : "unqualifiedPolicy"} defaultValue={values.f.unqualifiedPolicy} className="field">
                <option value="next_rank">سهمش به رتبه بعدی برسد</option>
                <option value="rollover">سهمش به دوره بعد منتقل شود</option>
              </select>
            </Field>
            <Field label="هشدارهای تقلب" htmlFor="fraudPolicy" hint="برای شرط «رعایت قوانین ضدتقلب».">
              <select id="fraudPolicy" name={locked ? "_fraudPolicy" : "fraudPolicy"} defaultValue={values.f.fraudPolicy} className="field">
                <option value="open">هشدارهای تأییدشده و بررسی‌نشده رد می‌کنند</option>
                <option value="confirmed">فقط هشدارهای تأییدشده رد می‌کنند</option>
              </select>
            </Field>
            <label className="flex cursor-pointer items-center gap-2 text-sm sm:col-span-2">
              <input
                type="checkbox"
                name={locked ? "_perksNeedQualification" : "perksNeedQualification"}
                defaultChecked={values.f.perksNeedQualification === "on"}
                className="size-4 accent-[var(--brand)]"
              />
              جایزه غیرنقدی هم فقط به رتبه‌ای داده شود که شروط را دارد
            </label>
          </div>
        </Section>
      </fieldset>

      <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-2xl bg-surface/90 p-3 shadow-lg ring-1 ring-line backdrop-blur">
        <SubmitButton pendingText="در حال ذخیره…">{id ? "ذخیره تغییرات" : "ساخت پیش‌نویس"}</SubmitButton>
        {state.ok && state.message ? <span className="text-sm text-good">{state.message}</span> : null}
        <div className="min-w-0 flex-1">
          <FormAlert error={state.error} />
        </div>
      </div>
    </ActionForm>
  );
}

function LockedCriteria({ values, prefix }: { values: TournamentFormValues; prefix: "jackpot" | "secondary" }) {
  return (
    <ul className="grid gap-1.5 text-sm sm:grid-cols-2">
      {NUMBER_CRITERIA.map((k) => {
        const on = values.f[`${prefix}.${k}.on`] === "on";
        const v = values.f[`${prefix}.${k}`];
        return (
          <li key={k} className={cn("flex justify-between gap-2 rounded-lg bg-surface-2/50 px-3 py-1.5", !on && "opacity-60")}>
            <span className="text-ink-2">{CRITERION_LABEL[k]}</span>
            <span className="num font-medium">{on && v ? `${v} ${UNIT[k]}` : "غیرفعال"}</span>
          </li>
        );
      })}
      <li className="flex justify-between gap-2 rounded-lg bg-surface-2/50 px-3 py-1.5">
        <span className="text-ink-2">{CRITERION_LABEL.requireClean}</span>
        <span className="font-medium">{values.f[`${prefix}.requireClean`] === "on" ? "اجباری" : "غیرفعال"}</span>
      </li>
    </ul>
  );
}
