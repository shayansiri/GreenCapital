"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarPlus, Eye, ImagePlus, Megaphone, Pencil, Plus, RefreshCw, Trash2, Upload, Video, X } from "lucide-react";
import { AnnouncementDialog } from "@/components/announcements/announcement-popup";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FormAlert } from "@/components/ui/form-alert";
import { Modal } from "@/components/ui/modal";
import { EmptyState } from "@/components/dashboard/empty-state";
import { PageHeader } from "@/components/dashboard/page-header";
import { deleteAnnouncementAction, saveAnnouncementAction, setAnnouncementActiveAction, type AnnouncementResult } from "@/server/actions/announcements";
import { MEDIA_MAX_BYTES, MEDIA_TYPES, MEDIA_TYPES_FA, type AnnouncementAudience, type AnnouncementPlacement } from "@/lib/announcements";
import { JALALI_MONTHS, addDays, dayKeyFa, dayKeyToJalali, jalaliMonthLength, jalaliToDayKey } from "@/lib/jalali";
import { faDateTime, faNum } from "@/lib/format";
import type { Tone } from "@/lib/labels";
import { cn } from "@/lib/cn";

export type AdminMedia = { id: string; kind: "image" | "video"; url: string; size: number; name: string };

export type AdminAnnouncement = {
  id: string;
  title: string;
  body: string;
  media: AdminMedia | null;
  buttonLabel: string | null;
  buttonUrl: string | null;
  audience: AnnouncementAudience;
  placement: AnnouncementPlacement;
  startsAt: string | null;
  endsAt: string | null;
  isActive: boolean;
  views: number;
  updatedAt: number;
};

const PLACEMENTS: { value: AnnouncementPlacement; label: string }[] = [
  { value: "both", label: "صفحه اصلی سایت و داشبورد" },
  { value: "site", label: "فقط صفحه اصلی سایت" },
  { value: "app", label: "فقط داشبورد معامله‌گران" },
];
const AUDIENCES: { value: AnnouncementAudience; label: string }[] = [
  { value: "everyone", label: "همه بازدیدکنندگان" },
  { value: "users", label: "فقط کاربرانی که وارد شده‌اند" },
];
const PLACE_SHORT: Record<AnnouncementPlacement, string> = { both: "سایت و داشبورد", site: "صفحه اصلی سایت", app: "داشبورد" };

const MB = 1024 * 1024;
const fmtSize = (n: number) => (n >= MB ? `${faNum(n / MB, 1)} مگابایت` : `${faNum(Math.max(1, Math.round(n / 1024)))} کیلوبایت`);

type Draft = {
  id: string | null;
  title: string;
  body: string;
  media: AdminMedia | null;
  buttonLabel: string;
  buttonUrl: string;
  audience: AnnouncementAudience;
  placement: AnnouncementPlacement;
  startsAt: string | null;
  endsAt: string | null;
  isActive: boolean;
  showAgain: boolean;
};

const blank = (): Draft => ({
  id: null,
  title: "",
  body: "",
  media: null,
  buttonLabel: "",
  buttonUrl: "",
  audience: "everyone",
  placement: "both",
  startsAt: null,
  endsAt: null,
  isActive: true,
  showAgain: false,
});
const toDraft = (a: AdminAnnouncement): Draft => ({
  id: a.id,
  title: a.title,
  body: a.body,
  media: a.media,
  buttonLabel: a.buttonLabel ?? "",
  buttonUrl: a.buttonUrl ?? "",
  audience: a.audience,
  placement: a.placement,
  startsAt: a.startsAt,
  endsAt: a.endsAt,
  isActive: a.isActive,
  showAgain: false,
});

function statusOf(a: AdminAnnouncement, today: string): [string, Tone] {
  if (!a.isActive) return ["غیرفعال", "neutral"];
  if (a.startsAt && a.startsAt > today) return [`از ${dayKeyFa(a.startsAt)}`, "warn"];
  if (a.endsAt && a.endsAt < today) return ["پایان یافته", "neutral"];
  return ["در حال نمایش", "good"];
}

function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition disabled:opacity-50",
        checked ? "bg-brand" : "bg-line-strong",
      )}
    >
      <span className={cn("absolute size-5 rounded-full bg-white shadow transition-all", checked ? "start-[1.375rem]" : "start-0.5")} />
    </button>
  );
}

function MediaThumb({ media }: { media: AdminMedia | null }) {
  if (!media) {
    return (
      <span className="flex h-full w-full items-center justify-center text-muted">
        <Megaphone className="size-7" aria-hidden />
      </span>
    );
  }
  return media.kind === "video" ? (
    <span className="relative block h-full w-full">
      <video src={media.url} className="h-full w-full object-cover" muted playsInline preload="metadata" />
      <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] text-white">
        <Video className="size-3" aria-hidden /> ویدیو
      </span>
    </span>
  ) : (
    // eslint-disable-next-line @next/next/no-img-element -- uploaded file served by our own route
    <img src={media.url} alt="" className="h-full w-full object-cover" />
  );
}

function upload(file: File, onProgress: (f: number) => void): Promise<AdminMedia> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/admin/media?name=${encodeURIComponent(file.name)}`);
    xhr.setRequestHeader("Content-Type", file.type);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      let data: { error?: string } & Partial<AdminMedia> = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
      }
      if (xhr.status === 200 && data.id) resolve(data as AdminMedia);
      else reject(new Error(data.error ?? (xhr.status === 413 ? "حجم فایل بیشتر از حد مجاز است." : "بارگذاری انجام نشد؛ دوباره تلاش کنید.")));
    };
    xhr.onerror = () => reject(new Error("اتصال قطع شد؛ دوباره تلاش کنید."));
    xhr.send(file);
  });
}

function MediaField({ media, onChange, onBusy }: { media: AdminMedia | null; onChange: (m: AdminMedia | null) => void; onBusy: (busy: boolean) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    const kind = MEDIA_TYPES[file.type];
    if (!kind) return setError(`فقط ${MEDIA_TYPES_FA} پذیرفته می‌شود.`);
    if (file.size > MEDIA_MAX_BYTES[kind]) return setError(`حداکثر حجم ${kind === "image" ? "تصویر" : "ویدیو"} ${faNum(MEDIA_MAX_BYTES[kind] / MB)} مگابایت است.`);
    setProgress(0);
    onBusy(true);
    try {
      onChange(await upload(file, setProgress));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setProgress(null);
      onBusy(false);
    }
  };

  return (
    <div className="grid gap-1.5">
      <span className="text-sm font-semibold">تصویر یا ویدیو (اختیاری)</span>
      <input
        ref={input}
        type="file"
        className="hidden"
        accept={Object.keys(MEDIA_TYPES).join(",")}
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {progress !== null ? (
        <div className="rounded-xl border border-line p-4" role="status">
          <div className="mb-2 flex items-center justify-between text-sm">
            <span className="flex items-center gap-2 text-ink-2">
              <Upload className="size-4" aria-hidden /> در حال بارگذاری…
            </span>
            <span className="font-mono">{faNum(Math.round(progress * 100))}٪</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
            <div className="h-full rounded-full bg-brand transition-[width]" style={{ width: `${progress * 100}%` }} />
          </div>
        </div>
      ) : media ? (
        <div className="overflow-hidden rounded-xl border border-line">
          {media.kind === "video" ? (
            <video src={media.url} className="block max-h-64 w-full bg-black" controls playsInline preload="metadata" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- uploaded file served by our own route
            <img src={media.url} alt="" className="block max-h-64 w-full bg-surface-2 object-contain" />
          )}
          <div className="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2 text-xs">
            <span className="min-w-0 flex-1 truncate text-muted" dir="auto" title={media.name}>
              {media.kind === "video" ? "ویدیو" : "تصویر"} · {media.name} · {fmtSize(media.size)}
            </span>
            <button type="button" className={buttonClass("ghost", "sm")} onClick={() => input.current?.click()}>
              <RefreshCw className="size-3.5" aria-hidden /> تعویض
            </button>
            <button type="button" className={buttonClass("ghost", "sm", "text-bad")} onClick={() => onChange(null)}>
              <Trash2 className="size-3.5" aria-hidden /> حذف فایل
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void pick(e.dataTransfer.files?.[0]);
          }}
          className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line-strong px-4 py-7 text-center text-muted transition hover:border-brand hover:text-ink"
        >
          <ImagePlus className="size-7" aria-hidden />
          <span className="text-sm font-semibold">انتخاب یا رها کردن فایل</span>
          <span className="text-xs leading-5">تصویر JPG، PNG، WebP یا GIF تا ۱۰ مگابایت · ویدیو MP4 (پخش در همه مرورگرها)، WebM یا MOV تا ۱۰۰ مگابایت</span>
        </button>
      )}
      {error ? <p className="text-xs text-bad">{error}</p> : null}
    </div>
  );
}

function JalaliDateField({
  id,
  label,
  value,
  onChange,
  emptyText,
  startFrom,
}: {
  id: string;
  label: string;
  value: string | null;
  onChange: (v: string | null) => void;
  emptyText: string;
  startFrom: string;
}) {
  if (!value) {
    return (
      <div className="grid gap-1.5">
        <span className="text-sm font-semibold">{label}</span>
        <button
          type="button"
          id={id}
          onClick={() => onChange(startFrom)}
          className="flex h-[2.6rem] items-center justify-between gap-2 rounded-[10px] border border-line-strong px-3 text-sm text-muted transition hover:border-brand hover:text-ink"
        >
          {emptyText}
          <span className="inline-flex items-center gap-1 text-brand">
            <CalendarPlus className="size-4" aria-hidden /> تعیین تاریخ
          </span>
        </button>
      </div>
    );
  }
  const [jy, jm, jd] = dayKeyToJalali(value);
  const thisYear = dayKeyToJalali(startFrom)[0];
  const years = Array.from({ length: 7 }, (_, i) => thisYear - 1 + i);
  const set = (y: number, m: number, d: number) => onChange(jalaliToDayKey(y, m, Math.min(d, jalaliMonthLength(y, m))));
  const sel = "field !px-2 text-sm";
  return (
    <fieldset className="grid gap-1.5">
      <legend className="mb-1.5 text-sm font-semibold">{label}</legend>
      <div className="flex items-center gap-1.5">
        <select aria-label="روز" className={cn(sel, "w-16")} value={jd} onChange={(e) => set(jy, jm, Number(e.target.value))} id={id}>
          {Array.from({ length: jalaliMonthLength(jy, jm) }, (_, i) => i + 1).map((d) => (
            <option key={d} value={d}>
              {faNum(d)}
            </option>
          ))}
        </select>
        <select aria-label="ماه" className={cn(sel, "min-w-0 flex-1")} value={jm} onChange={(e) => set(jy, Number(e.target.value), jd)}>
          {JALALI_MONTHS.map((name, i) => (
            <option key={name} value={i + 1}>
              {name}
            </option>
          ))}
        </select>
        <select aria-label="سال" className={cn(sel, "w-20")} value={jy} onChange={(e) => set(Number(e.target.value), jm, jd)}>
          {years.map((y) => (
            <option key={y} value={y}>
              {y.toLocaleString("fa-IR", { useGrouping: false })}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => onChange(null)}
          className="inline-flex size-[2.6rem] shrink-0 items-center justify-center rounded-[10px] text-muted hover:bg-surface-2 hover:text-ink"
          aria-label={`حذف ${label}`}
          title={emptyText}
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
    </fieldset>
  );
}

function Editor({ draft: initial, today, onClose, onSaved }: { draft: Draft; today: string; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState(initial);
  const [uploading, setUploading] = useState(false);
  const [saving, startSaving] = useTransition();
  const [preview, setPreview] = useState(false);
  const [result, setResult] = useState<Extract<AnnouncementResult, { ok: false }> | null>(null);
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const isNew = !d.id;
  const fieldError = (field: string) => (result?.field === field ? <p className="text-xs text-bad">{result.error}</p> : null);
  const button = d.buttonLabel.trim() && d.buttonUrl.trim() ? { label: d.buttonLabel.trim(), url: d.buttonUrl.trim() } : null;

  const save = () =>
    startSaving(async () => {
      const r = await saveAnnouncementAction({
        id: d.id,
        title: d.title,
        body: d.body,
        mediaId: d.media?.id ?? null,
        buttonLabel: d.buttonLabel,
        buttonUrl: d.buttonUrl,
        audience: d.audience,
        placement: d.placement,
        startsAt: d.startsAt,
        endsAt: d.endsAt,
        isActive: d.isActive,
        showAgain: d.showAgain,
      });
      if (r.ok) onSaved();
      else setResult(r);
    });

  return (
    <>
      <Modal
        open
        size="lg"
        onClose={onClose}
        title={isNew ? "اعلان جدید" : "ویرایش اعلان"}
        footer={
          <>
            <Button type="button" variant="ghost" className="me-auto" disabled={!d.title.trim()} onClick={() => setPreview(true)}>
              <Eye className="size-4" aria-hidden /> پیش‌نمایش
            </Button>
            <Button type="button" variant="ghost" onClick={onClose}>
              انصراف
            </Button>
            <Button type="button" disabled={saving || uploading || d.title.trim().length < 2} onClick={save}>
              {saving ? "در حال ذخیره…" : isNew ? "انتشار" : "ذخیره"}
            </Button>
          </>
        }
      >
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5 sm:col-span-2">
            <Field label="عنوان" htmlFor="an-title">
              <input id="an-title" className="field" maxLength={120} value={d.title} onChange={(e) => set({ title: e.target.value })} placeholder="مثلاً: ۳۰٪ تخفیف چالش‌های ۳ و ۵ هزار دلاری" />
            </Field>
            {fieldError("title")}
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Field label="متن پیام" htmlFor="an-body" hint={`${faNum(d.body.length)} از ۴۰۰۰ حرف`}>
              <textarea id="an-body" className="field min-h-[120px] leading-7" maxLength={4000} value={d.body} onChange={(e) => set({ body: e.target.value })} />
            </Field>
            {fieldError("body")}
          </div>
          <div className="sm:col-span-2">
            <MediaField media={d.media} onChange={(media) => set({ media })} onBusy={setUploading} />
            {fieldError("media")}
          </div>
          <div className="grid gap-1.5">
            <Field label="متن دکمه (اختیاری)" htmlFor="an-blabel">
              <input id="an-blabel" className="field" maxLength={40} value={d.buttonLabel} onChange={(e) => set({ buttonLabel: e.target.value })} placeholder="مثلاً: خرید چالش" />
            </Field>
            {fieldError("buttonLabel")}
          </div>
          <div className="grid gap-1.5">
            <Field label="نشانی دکمه" htmlFor="an-burl" hint={
                <>
                  صفحه‌ای از سایت مثل <span dir="ltr">/dashboard/new-challenge</span> یا نشانی کامل <span dir="ltr">https://…</span>
                </>
              }>
              <input id="an-burl" className="field text-start" dir="ltr" value={d.buttonUrl} onChange={(e) => set({ buttonUrl: e.target.value })} placeholder="/dashboard/new-challenge" />
            </Field>
            {fieldError("buttonUrl")}
          </div>
          <Field label="محل نمایش" htmlFor="an-place">
            <select id="an-place" className="field" value={d.placement} onChange={(e) => set({ placement: e.target.value as AnnouncementPlacement })}>
              {PLACEMENTS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="مخاطب" htmlFor="an-aud" hint={d.placement === "app" ? "داشبورد فقط برای کاربران واردشده است." : undefined}>
            <select id="an-aud" className="field" value={d.audience} onChange={(e) => set({ audience: e.target.value as AnnouncementAudience })}>
              {AUDIENCES.map((a) => (
                <option key={a.value} value={a.value}>
                  {a.label}
                </option>
              ))}
            </select>
          </Field>
          <JalaliDateField id="an-start" label="شروع نمایش" value={d.startsAt} onChange={(startsAt) => set({ startsAt })} emptyText="از همین حالا" startFrom={today} />
          <div className="grid gap-1.5">
            <JalaliDateField
              id="an-end"
              label="پایان نمایش"
              value={d.endsAt}
              onChange={(endsAt) => set({ endsAt })}
              emptyText="بدون پایان"
              startFrom={addDays(d.startsAt ?? today, 7)}
            />
            {fieldError("endsAt")}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={d.isActive} onChange={(isActive) => set({ isActive })} label="فعال" /> فعال
          </label>
          {!isNew ? (
            <div className="sm:col-span-2">
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={d.showAgain} onChange={(showAgain) => set({ showAgain })} label="نمایش دوباره" /> دوباره به کسانی که این پیام را بسته‌اند نشان داده شود
              </label>
              <p className="mt-1 text-xs leading-6 text-muted">هر بازدیدکننده هر پیام را یک بار می‌بیند؛ با روشن کردن این گزینه، بعد از ذخیره یک بار دیگر برایشان باز می‌شود.</p>
            </div>
          ) : null}
          {result && !result.field ? <FormAlert error={result.error} className="sm:col-span-2" /> : null}
        </div>
      </Modal>
      {preview ? (
        <AnnouncementDialog
          a={{ title: d.title.trim(), body: d.body.trim(), media: d.media ? { kind: d.media.kind, url: d.media.url } : null, button }}
          onClose={() => setPreview(false)}
          preview
        />
      ) : null}
    </>
  );
}

export function AnnouncementsAdmin({ items, today, title, description }: { items: AdminAnnouncement[]; today: string; title: string; description: string }) {
  const router = useRouter();
  const [editing, setEditing] = useState<Draft | null>(null);
  const [deleting, setDeleting] = useState<AdminAnnouncement | null>(null);
  const [previewing, setPreviewing] = useState<AdminAnnouncement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, startBusy] = useTransition();

  const run = (fn: () => Promise<AnnouncementResult>, after?: () => void) =>
    startBusy(async () => {
      const r = await fn();
      if (!r.ok) setError(r.error);
      else {
        setError(null);
        after?.();
        router.refresh();
      }
    });

  const newButton = (
    <Button type="button" onClick={() => setEditing(blank())}>
      <Plus className="size-4" aria-hidden /> اعلان جدید
    </Button>
  );

  return (
    <>
      <PageHeader title={title} description={description} actions={items.length ? newButton : null} />
      {error ? <FormAlert error={error} className="mb-4" /> : null}
      {items.length === 0 ? (
        <EmptyState
          icon={<Megaphone className="size-5" aria-hidden />}
          title="هنوز اعلانی ساخته نشده"
          body="مثلاً کد تخفیف، چالش تازه یا اطلاعیه به‌روزرسانی پلتفرم را با یک تصویر یا ویدیو به همه نشان دهید."
          action={newButton}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {items.map((a) => {
            const [label, tone] = statusOf(a, today);
            return (
              <article key={a.id} className={cn("card flex flex-col overflow-hidden", !a.isActive && "opacity-75")}>
                <button type="button" className="block h-40 w-full overflow-hidden bg-surface-2" onClick={() => setPreviewing(a)} aria-label={`پیش‌نمایش ${a.title}`}>
                  <MediaThumb media={a.media} />
                </button>
                <div className="flex flex-1 flex-col p-4">
                  <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                    <Badge tone={tone}>{label}</Badge>
                    <Badge>{PLACE_SHORT[a.placement]}</Badge>
                    {a.audience === "users" ? <Badge tone="info">فقط کاربران</Badge> : null}
                  </div>
                  <h3 className="font-semibold leading-7">{a.title}</h3>
                  {a.body ? <p className="mt-1 line-clamp-2 text-sm leading-6 text-ink-2">{a.body}</p> : null}
                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                    <span className="inline-flex items-center gap-1">
                      <Eye className="size-3.5" aria-hidden /> {faNum(a.views)} بازدید
                    </span>
                    {a.endsAt ? <span>تا {dayKeyFa(a.endsAt)}</span> : null}
                    <span>ویرایش {faDateTime(new Date(a.updatedAt))}</span>
                  </div>
                  <div className="mt-auto flex items-center gap-1 pt-3">
                    <Switch
                      checked={a.isActive}
                      disabled={busy}
                      onChange={(v) => run(() => setAnnouncementActiveAction(a.id, v))}
                      label={a.isActive ? `غیرفعال کردن ${a.title}` : `فعال کردن ${a.title}`}
                    />
                    <span className="ms-2 text-xs text-muted">{a.isActive ? "فعال" : "غیرفعال"}</span>
                    <div className="ms-auto flex gap-1">
                      <button type="button" className={buttonClass("ghost", "sm", "size-8 !px-0")} onClick={() => setPreviewing(a)} aria-label={`پیش‌نمایش ${a.title}`} title="پیش‌نمایش">
                        <Eye className="size-4" aria-hidden />
                      </button>
                      <button type="button" className={buttonClass("ghost", "sm", "size-8 !px-0")} onClick={() => setEditing(toDraft(a))} aria-label={`ویرایش ${a.title}`} title="ویرایش">
                        <Pencil className="size-4" aria-hidden />
                      </button>
                      <button type="button" className={buttonClass("ghost", "sm", "size-8 !px-0 hover:text-bad")} onClick={() => setDeleting(a)} aria-label={`حذف ${a.title}`} title="حذف">
                        <Trash2 className="size-4" aria-hidden />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {editing ? (
        <Editor
          key={editing.id ?? "new"}
          draft={editing}
          today={today}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      ) : null}
      {previewing ? (
        <AnnouncementDialog
          a={{
            title: previewing.title,
            body: previewing.body,
            media: previewing.media ? { kind: previewing.media.kind, url: previewing.media.url } : null,
            button: previewing.buttonLabel && previewing.buttonUrl ? { label: previewing.buttonLabel, url: previewing.buttonUrl } : null,
          }}
          onClose={() => setPreviewing(null)}
          preview
        />
      ) : null}
      <Modal
        open={Boolean(deleting)}
        size="sm"
        onClose={() => setDeleting(null)}
        title="حذف اعلان"
        footer={
          <>
            <Button type="button" variant="ghost" className="me-auto" onClick={() => setDeleting(null)}>
              انصراف
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={busy}
              onClick={() => deleting && run(() => deleteAnnouncementAction(deleting.id), () => setDeleting(null))}
            >
              حذف اعلان
            </Button>
          </>
        }
      >
        <p className="text-sm leading-7">اعلان «{deleting?.title}» و فایل آن حذف می‌شود.</p>
      </Modal>
    </>
  );
}
