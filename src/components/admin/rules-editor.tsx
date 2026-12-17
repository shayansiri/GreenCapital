"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Baseline, Bold, Eye, Filter, Heading2, Highlighter, History, ListPlus, Plus, RemoveFormatting, Save, Trash2, TriangleAlert, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form-alert";
import { PageHeader } from "@/components/dashboard/page-header";
import { RuleList } from "@/components/rules/rule-list";
import { saveRulesAction } from "@/server/actions/rules";
import {
  MAX_RULE_ITEMS,
  MAX_RULE_LENGTH,
  RULE_COLORS,
  RULE_COLOR_LABEL,
  RULE_PLACES,
  RULE_PLACE_LABEL,
  RULE_SCOPES,
  RULE_SCOPE_LABEL,
  rulesFor,
  sameRules,
  scopeOf,
  type ChallengeKind,
  type Rule,
  type RuleColor,
  type RuleItem,
  type RuleScope,
} from "@/lib/site-rules";
import { faDateTime, faNum } from "@/lib/format";
import { cn } from "@/lib/cn";

export type RuleVersionView = { version: string; savedAt: number | null; savedBy: string | null; items: RuleItem[] };

const newId = (p: string) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
const blankRule = (scope: Rule["scope"] = "all"): Rule => ({ kind: "rule", id: newId("r"), text: "", bold: false, color: "default", important: false, place: "both", scope });

const SWATCH: Record<RuleColor, string> = {
  default: "bg-ink-2",
  red: "bg-bad",
  amber: "bg-warn",
  green: "bg-good",
  blue: "bg-info",
};

const SCOPE_BADGE: Record<RuleScope, string> = {
  all: "bg-surface-2 text-ink-2",
  challenge: "bg-info-soft text-info",
  target: "bg-gold-soft text-gold",
};

const KINDS: ChallengeKind[] = ["challenge", "target"];

type Filter = "every" | ChallengeKind;

function shownIds(list: RuleItem[], filter: Filter): Set<string> {
  if (filter === "every") return new Set(list.map((it) => it.id));
  const fits = (it: RuleItem) => it.kind === "rule" && (scopeOf(it) === "all" || scopeOf(it) === filter);
  const ids = new Set<string>();
  list.forEach((it, i) => {
    if (it.kind === "rule") {
      if (fits(it)) ids.add(it.id);
      return;
    }
    const under: RuleItem[] = [];
    for (let k = i + 1; k < list.length && list[k].kind === "rule"; k++) under.push(list[k]);
    if (!under.length || under.some(fits)) ids.add(it.id);
  });
  return ids;
}

const TOOLS = [
  { mark: "**", label: "پررنگ (بولد)", icon: Bold, className: "" },
  { mark: "!!", label: "قرمز", icon: Baseline, className: "text-bad" },
  { mark: "==", label: "هایلایت", icon: Highlighter, className: "text-gold" },
] as const;

export function RulesEditor({ current, history }: { current: RuleVersionView; history: RuleVersionView[] }) {
  const router = useRouter();
  const [items, setItems] = useState<RuleItem[]>(current.items);
  const [saved, setSaved] = useState<RuleItem[]>(current.items);
  const [version, setVersion] = useState(current.version);
  const [status, setStatus] = useState<{ error?: string; message?: string; index?: number | null }>({});
  const [preview, setPreview] = useState<"rules" | "purchase">("rules");
  const [previewKind, setPreviewKind] = useState<ChallengeKind>("challenge");
  const [filter, setFilter] = useState<Filter>("every");
  const [pending, startTransition] = useTransition();
  const boxes = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const cards = useRef<Record<string, HTMLDivElement | null>>({});
  const dirty = !sameRules(items, saved) || items.length !== saved.length;

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const update = (id: string, patch: Partial<Rule> | { text: string }) =>
    setItems((list) => list.map((it) => (it.id === id ? ({ ...it, ...patch } as RuleItem) : it)));
  const shown = shownIds(items, filter);
  const order = items.filter((it) => shown.has(it.id)).map((it) => it.id);
  const move = (id: string, by: -1 | 1) =>
    setItems((list) => {
      const visible = list.filter((it) => shownIds(list, filter).has(it.id));
      const other = visible[visible.findIndex((it) => it.id === id) + by];
      const item = list.find((it) => it.id === id);
      if (!other || !item) return list;
      const rest = list.filter((it) => it.id !== id);
      const at = rest.findIndex((it) => it.id === other.id) + (by === 1 ? 1 : 0);
      return [...rest.slice(0, at), item, ...rest.slice(at)];
    });
  const newRule = () => blankRule(filter === "every" ? "all" : filter);
  const showKind = (f: Filter) => {
    setFilter(f);
    if (f !== "every") setPreviewKind(f);
  };
  const insertAt = (i: number, item: RuleItem) => {
    setItems((list) => [...list.slice(0, i), item, ...list.slice(i)]);
    requestAnimationFrame(() => {
      cards.current[item.id]?.scrollIntoView({ block: "center", behavior: "smooth" });
      boxes.current[item.id]?.focus();
    });
  };
  const remove = (id: string) => setItems((list) => list.filter((it) => it.id !== id));

  function wrap(rule: Rule, mark: string) {
    const box = boxes.current[rule.id];
    const start = box?.selectionStart ?? rule.text.length;
    const end = box?.selectionEnd ?? rule.text.length;
    const words = rule.text.slice(start, end) || "متن";
    update(rule.id, { text: rule.text.slice(0, start) + mark + words + mark + rule.text.slice(end) });
    requestAnimationFrame(() => {
      box?.focus();
      box?.setSelectionRange(start + mark.length, start + mark.length + words.length);
    });
  }
  function clearMarks(rule: Rule) {
    const box = boxes.current[rule.id];
    const start = box?.selectionStart ?? 0;
    const end = box?.selectionEnd ?? 0;
    const strip = (t: string) => t.replace(/\*\*|!!|==/g, "");
    update(rule.id, { text: start === end ? strip(rule.text) : rule.text.slice(0, start) + strip(rule.text.slice(start, end)) + rule.text.slice(end) });
  }

  function save() {
    setStatus({});
    startTransition(async () => {
      const r = await saveRulesAction(items);
      if (r.ok) {
        setSaved(items);
        setVersion(r.version);
        setStatus({ message: `قوانین منتشر شد (نسخه ${r.version}). از این لحظه در صفحه قوانین و صفحه خرید دیده می‌شود.` });
        router.refresh();
      } else {
        setStatus({ error: r.error, index: r.index });
        const bad = r.index != null ? items[r.index] : null;
        if (bad && !shown.has(bad.id)) setFilter("every");
        if (bad) requestAnimationFrame(() => cards.current[bad.id]?.scrollIntoView({ block: "center", behavior: "smooth" }));
      }
    });
  }

  let ruleNo = 0;
  return (
    <>
      <PageHeader
        title="قوانین سایت"
        description="قوانین را بنویسید، مرتب کنید و مشخص کنید هر قانون برای کدام چالش است: همه چالش‌ها، چالش دو فازی یا چالش هدف. هر چالش در صفحه قوانین خودش، بخش خودش در متن قوانین و شرایط و صفحه خریدش فقط قوانین مشترک و قوانین خودش را نشان می‌دهد."
        actions={
          <span className="rounded-full bg-surface-2 px-3 py-1 text-xs text-ink-2">
            نسخه فعلی: <span dir="ltr" className="inline-block font-mono font-semibold text-ink">{version}</span>
          </span>
        }
      />

      <div className="mb-5 grid gap-1.5 rounded-2xl border border-line bg-surface-2/40 px-4 py-3 text-sm leading-7 text-ink-2">
        <p>
          برای قالب‌دادن به <strong className="text-ink">بخشی از متن</strong>، آن را انتخاب کنید و یکی از دکمه‌های بالای کادر را بزنید (یا خودتان بنویسید):{" "}
          <code className="rounded bg-surface px-1.5 font-sans font-semibold whitespace-nowrap text-ink">**پررنگ**</code> ،{" "}
          <code className="rounded bg-surface px-1.5 font-sans font-semibold whitespace-nowrap text-ink">!!قرمز!!</code> ،{" "}
          <code className="rounded bg-surface px-1.5 font-sans font-semibold whitespace-nowrap text-ink">==هایلایت==</code>. برای <strong className="text-ink">کل یک قانون</strong>، گزینه‌های زیر کادر را بزنید.
        </p>
        <p>
          زیر هر قانون، با گزینه <strong className="text-ink">«برای»</strong> مشخص کنید قانون مال کدام چالش است. قانون‌های «همه چالش‌ها» برای هر دو نوع چالش نمایش داده می‌شوند.
        </p>
        <p className="text-xs text-muted">با هر ذخیره نسخه تازه‌ای ساخته می‌شود: خریدهای بعدی با همین نسخه ثبت می‌شوند و هر سفارش قبلی نسخه‌ای را که پذیرفته نگه می‌دارد.</p>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_26rem]">
        <div className="grid gap-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="inline-flex items-center gap-1.5 text-xs text-muted">
              <Filter className="size-3.5" aria-hidden />
              نمایش قوانین:
            </span>
            <div className="flex rounded-lg bg-surface-2 p-0.5 text-xs" role="tablist" aria-label="قوانین کدام چالش">
              {(["every", ...KINDS] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  role="tab"
                  aria-selected={filter === f}
                  onClick={() => showKind(f)}
                  className={cn("rounded-md px-3 py-1.5 transition", filter === f ? "bg-surface font-semibold text-ink shadow-sm" : "text-muted hover:text-ink")}
                >
                  {f === "every" ? "همه" : RULE_SCOPE_LABEL[f]}
                </button>
              ))}
            </div>
            {filter !== "every" ? <span className="text-xs text-muted">قوانین «همه چالش‌ها» هم نمایش داده می‌شوند؛ قانون تازه برای {RULE_SCOPE_LABEL[filter]} ساخته می‌شود.</span> : null}
          </div>
          {items.map((it, i) => {
            if (!shown.has(it.id)) return null;
            const isBad = status.index === i && Boolean(status.error);
            const at = order.indexOf(it.id);
            if (it.kind === "rule") ruleNo++;
            return (
              <div
                key={it.id}
                ref={(el) => {
                  cards.current[it.id] = el;
                }}
                className={cn("card grid gap-3 p-4", it.kind === "heading" && "bg-surface-2/50", isBad && "ring-2 ring-bad")}
              >
                <div className="flex items-center gap-2">
                  <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", it.kind === "heading" ? "bg-ink/10 text-ink" : "bg-brand-soft text-brand")}>
                    {it.kind === "heading" ? "تیتر بخش" : `قانون ${faNum(ruleNo)}`}
                  </span>
                  {it.kind === "rule" ? <span className={cn("rounded-full px-2 py-0.5 text-[0.7rem] font-semibold", SCOPE_BADGE[scopeOf(it)])}>{RULE_SCOPE_LABEL[scopeOf(it)]}</span> : null}
                  {it.kind === "rule" && it.important ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-bad">
                      <TriangleAlert className="size-3.5" aria-hidden />
                      مهم
                    </span>
                  ) : null}
                  <div className="ms-auto flex items-center gap-0.5">
                    <IconButton label="بالاتر" onClick={() => move(it.id, -1)} disabled={at === 0}>
                      <ArrowUp className="size-4" />
                    </IconButton>
                    <IconButton label="پایین‌تر" onClick={() => move(it.id, 1)} disabled={at === order.length - 1}>
                      <ArrowDown className="size-4" />
                    </IconButton>
                    <IconButton label="افزودن قانون زیر این" onClick={() => insertAt(i + 1, newRule())} disabled={items.length >= MAX_RULE_ITEMS}>
                      <ListPlus className="size-4" />
                    </IconButton>
                    <IconButton label="حذف" onClick={() => remove(it.id)} danger>
                      <Trash2 className="size-4" />
                    </IconButton>
                  </div>
                </div>

                {it.kind === "heading" ? (
                  <input
                    aria-label="تیتر بخش"
                    value={it.text}
                    onChange={(e) => update(it.id, { text: e.target.value })}
                    className="field font-display text-base"
                    placeholder="مثلاً: برداشت سود"
                    maxLength={120}
                  />
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-1" role="toolbar" aria-label="قالب متن انتخاب‌شده">
                      {TOOLS.map((t) => (
                        <button
                          key={t.mark}
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => wrap(it, t.mark)}
                          title={`${t.label}: متن را انتخاب کنید و بزنید`}
                          aria-label={`قالب ${t.label} برای متن انتخاب‌شده`}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-xs font-semibold text-ink-2 transition hover:border-brand hover:text-ink"
                        >
                          <t.icon className={cn("size-4", t.className)} aria-hidden />
                          {t.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => clearMarks(it)}
                        title="پاک کردن قالب از متن انتخاب‌شده (یا کل قانون)"
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs text-muted transition hover:bg-surface-2 hover:text-ink"
                      >
                        <RemoveFormatting className="size-4" aria-hidden />
                        پاک کردن قالب
                      </button>
                    </div>
                    <textarea
                      ref={(el) => {
                        boxes.current[it.id] = el;
                      }}
                      aria-label={`متن قانون ${faNum(ruleNo)}`}
                      value={it.text}
                      onChange={(e) => update(it.id, { text: e.target.value })}
                      rows={3}
                      maxLength={MAX_RULE_LENGTH}
                      className="field min-h-24 leading-7"
                      placeholder="متن قانون را بنویسید…"
                    />
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-3 text-sm">
                      <label className="inline-flex cursor-pointer items-center gap-2">
                        <input type="checkbox" checked={it.bold} onChange={(e) => update(it.id, { bold: e.target.checked })} className="size-4 accent-[var(--brand)]" />
                        <span className="font-bold">کل قانون پررنگ</span>
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-2">
                        <input type="checkbox" checked={it.important} onChange={(e) => update(it.id, { important: e.target.checked })} className="size-4 accent-[var(--bad)]" />
                        <span className="text-bad">مهم (کادر قرمز و نشان «مهم»)</span>
                      </label>
                      <fieldset className="flex items-center gap-1.5">
                        <legend className="sr-only">رنگ متن</legend>
                        <span className="text-xs text-muted">رنگ:</span>
                        {RULE_COLORS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => update(it.id, { color: c })}
                            aria-pressed={it.color === c}
                            title={RULE_COLOR_LABEL[c]}
                            aria-label={`رنگ ${RULE_COLOR_LABEL[c]}`}
                            className={cn(
                              "flex size-6 items-center justify-center rounded-full ring-offset-2 ring-offset-surface transition",
                              it.color === c ? "ring-2 ring-brand" : "hover:ring-1 hover:ring-line-strong",
                            )}
                          >
                            <span className={cn("size-4 rounded-full", SWATCH[c])} />
                          </button>
                        ))}
                      </fieldset>
                      <label className="inline-flex items-center gap-2">
                        <span className="text-xs text-muted">برای:</span>
                        <select value={scopeOf(it)} onChange={(e) => update(it.id, { scope: e.target.value as RuleScope })} className="field h-9 w-auto py-0 text-sm">
                          {RULE_SCOPES.map((sc) => (
                            <option key={sc} value={sc}>
                              {RULE_SCOPE_LABEL[sc]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="inline-flex items-center gap-2">
                        <span className="text-xs text-muted">نمایش در:</span>
                        <select value={it.place} onChange={(e) => update(it.id, { place: e.target.value as Rule["place"] })} className="field h-9 w-auto py-0 text-sm">
                          {RULE_PLACES.map((p) => (
                            <option key={p} value={p}>
                              {RULE_PLACE_LABEL[p]}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </>
                )}
                {isBad ? <p className="text-sm text-bad">{status.error}</p> : null}
              </div>
            );
          })}

          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={() => insertAt(items.length, newRule())} disabled={items.length >= MAX_RULE_ITEMS}>
              <Plus className="size-4" aria-hidden />
              افزودن قانون
            </Button>
            <Button type="button" variant="ghost" onClick={() => insertAt(items.length, { kind: "heading", id: newId("h"), text: "" })} disabled={items.length >= MAX_RULE_ITEMS}>
              <Heading2 className="size-4" aria-hidden />
              افزودن تیتر بخش
            </Button>
            <span className="ms-auto self-center text-xs text-muted">
              {faNum(items.length)} از {faNum(MAX_RULE_ITEMS)} مورد
            </span>
          </div>
        </div>

        <aside className="grid gap-4 xl:sticky xl:top-6">
          <section className="card overflow-hidden">
            <div className="flex items-center gap-2 border-b border-line px-4 py-3">
              <Eye className="size-4 text-brand" aria-hidden />
              <h2 className="text-sm font-semibold">پیش‌نمایش</h2>
              <div className="ms-auto flex rounded-lg bg-surface-2 p-0.5 text-xs" role="tablist" aria-label="کدام صفحه">
                {(["rules", "purchase"] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    role="tab"
                    aria-selected={preview === w}
                    onClick={() => setPreview(w)}
                    className={cn("rounded-md px-2.5 py-1 transition", preview === w ? "bg-surface font-semibold text-ink shadow-sm" : "text-muted hover:text-ink")}
                  >
                    {w === "rules" ? "صفحه قوانین" : "صفحه خرید"}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2 border-b border-line px-4 py-2 text-xs">
              <span className="text-muted">چالش:</span>
              <div className="flex rounded-lg bg-surface-2 p-0.5" role="tablist" aria-label="پیش‌نمایش کدام چالش">
                {KINDS.map((k) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={previewKind === k}
                    onClick={() => setPreviewKind(k)}
                    className={cn("rounded-md px-2.5 py-1 transition", previewKind === k ? "bg-surface font-semibold text-ink shadow-sm" : "text-muted hover:text-ink")}
                  >
                    {RULE_SCOPE_LABEL[k]}
                  </button>
                ))}
              </div>
            </div>
            <div className="max-h-[32rem] overflow-y-auto p-4">
              {rulesFor(items, preview, previewKind).length ? (
                <RuleList items={rulesFor(items, preview, previewKind)} variant={preview === "purchase" ? "compact" : "page"} />
              ) : (
                <p className="text-sm text-muted">قانونی برای این صفحه نیست.</p>
              )}
            </div>
          </section>

          {history.length ? (
            <section className="card overflow-hidden">
              <div className="flex items-center gap-2 border-b border-line px-4 py-3">
                <History className="size-4 text-brand" aria-hidden />
                <h2 className="text-sm font-semibold">نسخه‌های قبلی</h2>
              </div>
              <ul className="divide-y divide-line/70 text-sm">
                {history.map((h, i) => (
                  <li key={h.version} className="flex items-center gap-3 px-4 py-2.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span dir="ltr" className="font-mono text-xs font-semibold">
                          {h.version}
                        </span>
                        {i === 0 ? <span className="rounded-full bg-brand-soft px-2 py-px text-[0.68rem] text-brand">فعلی</span> : null}
                      </div>
                      <div className="truncate text-xs text-muted">
                        {h.savedAt ? faDateTime(new Date(h.savedAt)) : ""}
                        {h.savedBy ? ` · ${h.savedBy}` : ""}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setItems(h.items);
                        setStatus({ message: `نسخه ${h.version} در ویرایشگر باز شد. برای انتشار دوباره، «ذخیره و انتشار» را بزنید.` });
                      }}
                      className="ms-auto shrink-0 rounded-lg px-2 py-1 text-xs text-brand hover:bg-brand-soft"
                    >
                      باز کردن در ویرایشگر
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </aside>
      </div>

      <div className="sticky bottom-0 z-10 -mx-4 mt-6 border-t border-line bg-paper/90 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" onClick={save} disabled={pending || !dirty}>
            <Save className="size-4" aria-hidden />
            {pending ? "در حال ذخیره…" : "ذخیره و انتشار"}
          </Button>
          <Button type="button" variant="ghost" onClick={() => (setItems(saved), setStatus({}))} disabled={pending || !dirty}>
            <Undo2 className="size-4" aria-hidden />
            لغو تغییرات
          </Button>
          <span className={cn("text-sm", dirty ? "font-semibold text-warn" : "text-muted")}>{dirty ? "تغییرات ذخیره نشده دارید." : "همه تغییرات منتشر شده است."}</span>
          {status.error && status.index == null ? <FormAlert error={status.error} className="w-full" /> : null}
          {status.message ? <FormAlert message={status.message} className="w-full" /> : null}
        </div>
      </div>
    </>
  );
}

function IconButton({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className={cn(
        "flex size-8 items-center justify-center rounded-lg text-muted transition disabled:opacity-30",
        danger ? "hover:bg-bad-soft hover:text-bad" : "hover:bg-surface-2 hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}
