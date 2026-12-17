"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarPlus, Clock3, Pencil, Save, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form-alert";
import { Badge } from "@/components/ui/badge";
import { deleteNewsAction, saveNewsAction } from "@/server/actions/news";
import {
  NEWS_CURRENCIES,
  NEWS_CURRENCY_LABEL,
  isNewsCurrency,
  newsClock,
  newsSymbols,
  newsWindow,
  tehranDay,
  tehranTimeInput,
  type NewsItem,
} from "@/lib/news";
import { faNum } from "@/lib/format";
import { cn } from "@/lib/cn";

export type NewsDay = { key: string; weekday: string; label: string };

type Draft = { id: string | null; day: string; time: string; currency: string; title: string };

function stateOf(e: NewsItem, now: number): { label: string; tone: "neutral" | "warn" | "info" } {
  const { from, to } = newsWindow(e.at);
  if (now >= to) return { label: "گذشته", tone: "neutral" };
  if (now >= from) return { label: "در جریان", tone: "warn" };
  return { label: "پیش رو", tone: "info" };
}

export function NewsCalendar({ days, items, now }: { days: NewsDay[]; items: NewsItem[]; now: number }) {
  const router = useRouter();
  const today = tehranDay(now);
  const firstDay = days.find((d) => d.key >= today)?.key ?? days[0].key;
  const blank = (keep?: Partial<Draft>): Draft => ({ id: null, day: firstDay, time: "", currency: "USD", title: "", ...keep });
  const [draft, setDraft] = useState<Draft>(blank());
  const [status, setStatus] = useState<{ error?: string; message?: string }>({});
  const [pending, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setStatus({});
    startTransition(async () => {
      const r = await saveNewsAction(draft);
      if (!r.ok) {
        setStatus({ error: r.error });
        return;
      }
      setStatus({ message: draft.id ? "تغییرات خبر ذخیره شد." : "خبر ثبت شد. برای خبر بعدی همان روز و ساعت نگه داشته شد." });
      setDraft(blank({ day: draft.day, time: draft.time, currency: draft.currency }));
      router.refresh();
    });
  }

  function edit(e: NewsItem) {
    setStatus({});
    setDraft({ id: e.id, day: tehranDay(e.at), time: tehranTimeInput(e.at), currency: e.currency, title: e.title });
    document.getElementById("news-form")?.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  function remove(e: NewsItem) {
    if (!window.confirm(`خبر «${e.title}» (${e.currency}، ساعت ${newsClock(e.at)}) حذف شود؟`)) return;
    setBusyId(e.id);
    startTransition(async () => {
      const r = await deleteNewsAction(e.id);
      setBusyId(null);
      if (!r.ok) setStatus({ error: r.error });
      else {
        if (draft.id === e.id) setDraft(blank());
        setStatus({ message: "خبر حذف شد." });
        router.refresh();
      }
    });
  }

  const byDay = new Map(days.map((d) => [d.key, items.filter((e) => tehranDay(e.at) === d.key)]));

  return (
    <div className="grid gap-5">
      <form id="news-form" onSubmit={submit} className={cn("card grid gap-4 p-4 sm:p-5", draft.id && "ring-2 ring-brand/40")}>
        <div className="flex items-center gap-2">
          <CalendarPlus className="size-4 text-brand" aria-hidden />
          <h2 className="text-sm font-semibold">{draft.id ? "ویرایش خبر" : "ثبت خبر مهم"}</h2>
          {draft.id ? (
            <button type="button" onClick={() => (setDraft(blank()), setStatus({}))} className="ms-auto inline-flex items-center gap-1 text-xs text-muted hover:text-ink">
              <X className="size-3.5" aria-hidden />
              انصراف از ویرایش
            </button>
          ) : null}
        </div>
        <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.2fr)_7rem_minmax(0,1.2fr)_minmax(0,2fr)]">
          <label className="grid gap-1.5 text-sm">
            <span className="font-semibold">روز</span>
            <select value={draft.day} onChange={(e) => set({ day: e.target.value })} className="field">
              {days.map((d) => (
                <option key={d.key} value={d.key}>
                  {d.weekday} {d.label}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-semibold">ساعت (تهران)</span>
            <input
              value={draft.time}
              onChange={(e) => set({ time: e.target.value })}
              required
              dir="ltr"
              inputMode="numeric"
              placeholder="16:30"
              maxLength={5}
              aria-describedby="news-time-hint"
              className="field text-center font-mono"
            />
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-semibold">ارز</span>
            <select value={draft.currency} onChange={(e) => set({ currency: e.target.value })} className="field">
              {NEWS_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c} · {NEWS_CURRENCY_LABEL[c]}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-semibold">عنوان خبر</span>
            <input value={draft.title} onChange={(e) => set({ title: e.target.value })} required maxLength={120} placeholder="مثلاً Non-Farm Payrolls" className="field" />
          </label>
        </div>
        <p id="news-time-hint" className="text-xs leading-6 text-muted">
          ساعت انتشار خبر را ۲۴ ساعته و به وقت تهران بنویسید. نمادهایی که با این خبر بسته می‌شوند:{" "}
          <span dir="ltr" className="font-mono text-ink-2">
            {isNewsCurrency(draft.currency) ? newsSymbols(draft.currency).join(" ") : ""}
          </span>
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending}>
            <Save className="size-4" aria-hidden />
            {pending ? "در حال ذخیره…" : draft.id ? "ذخیره تغییرات" : "ثبت خبر"}
          </Button>
          {status.error ? <FormAlert error={status.error} className="flex-1" /> : null}
          {status.message ? <FormAlert message={status.message} className="flex-1" /> : null}
        </div>
      </form>

      <div className="grid gap-3">
        {days.map((d) => {
          const list = byDay.get(d.key) ?? [];
          const isToday = d.key === today;
          return (
            <section key={d.key} className={cn("card overflow-hidden", isToday && "ring-1 ring-brand/40")}>
              <header className="flex items-center gap-2 border-b border-line bg-surface-2/40 px-4 py-2.5">
                <h3 className="text-sm font-semibold">
                  {d.weekday} <span className="font-normal text-ink-2">{d.label}</span>
                </h3>
                {isToday ? <Badge tone="good">امروز</Badge> : null}
                <span className="ms-auto text-xs text-muted">{list.length ? `${faNum(list.length)} خبر` : "خبری ثبت نشده"}</span>
                <button
                  type="button"
                  onClick={() => (set({ day: d.key, id: null }), document.getElementById("news-form")?.scrollIntoView({ block: "center", behavior: "smooth" }))}
                  className="rounded-lg px-2 py-1 text-xs text-brand hover:bg-brand-soft"
                >
                  + افزودن
                </button>
              </header>
              {list.length ? (
                <ul className="divide-y divide-line/70">
                  {list.map((e) => {
                    const st = stateOf(e, now);
                    const w = newsWindow(e.at);
                    const symbols = newsSymbols(e.currency);
                    return (
                      <li key={e.id} className={cn("flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 text-sm", draft.id === e.id && "bg-brand-soft/40", st.label === "گذشته" && "opacity-60")}>
                        <span className="inline-flex items-center gap-1 font-mono text-base font-semibold tabular-nums" dir="ltr">
                          <Clock3 className="size-3.5 text-muted" aria-hidden />
                          {tehranTimeInput(e.at)}
                        </span>
                        <span className="rounded-md bg-ink/[0.06] px-1.5 py-0.5 font-mono text-xs font-bold" title={isNewsCurrency(e.currency) ? NEWS_CURRENCY_LABEL[e.currency] : e.currency}>
                          {e.currency}
                        </span>
                        <span className="min-w-0 flex-1 basis-40 font-semibold" dir="auto">
                          {e.title}
                        </span>
                        <span className="text-xs text-muted" title={symbols.join("، ")}>
                          بدون معامله {newsClock(w.from)} تا {newsClock(w.to)} · {faNum(symbols.length)} نماد
                        </span>
                        <Badge tone={st.tone}>{st.label}</Badge>
                        <span className="flex items-center gap-0.5">
                          <button type="button" onClick={() => edit(e)} title="ویرایش" aria-label={`ویرایش ${e.title}`} className="flex size-8 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink">
                            <Pencil className="size-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => remove(e)}
                            disabled={busyId === e.id}
                            title="حذف"
                            aria-label={`حذف ${e.title}`}
                            className="flex size-8 items-center justify-center rounded-lg text-muted hover:bg-bad-soft hover:text-bad disabled:opacity-40"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </section>
          );
        })}
      </div>
    </div>
  );
}
