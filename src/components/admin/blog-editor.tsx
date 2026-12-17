"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Bold,
  CircleAlert,
  CircleCheck,
  CircleX,
  ExternalLink,
  Heading2,
  Heading3,
  ImagePlus,
  Link2,
  List,
  ListOrdered,
  LoaderCircle,
  Minus,
  Quote,
  Trash2,
  Upload,
} from "lucide-react";
import { deletePostAction, savePostAction } from "@/server/actions/blog";
import { ActionForm } from "@/components/ui/action-form";
import { Field } from "@/components/ui/field";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { buttonClass } from "@/components/ui/button";
import { ArticleBody } from "@/components/blog/article-body";
import { cn } from "@/lib/cn";
import { faNum } from "@/lib/format";
import { BLOG_LIMITS, postPath, slugify } from "@/lib/blog";
import { parseArticle } from "@/lib/blog-markdown";
import { analyzeSeo, SEO_GRADE_LABEL, SEO_GROUP_LABEL, type SeoGroup, type SeoReport, type SeoStatus } from "@/lib/blog-seo";

export type EditorPost = {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  body: string;
  coverMediaId: string | null;
  coverUrl: string | null;
  coverAlt: string;
  category: string;
  tags: string;
  focusKeyword: string;
  seoTitle: string;
  metaDescription: string;
  status: "draft" | "published";
};

type Values = Omit<EditorPost, "id" | "status" | "coverUrl" | "coverMediaId">;

const EMPTY: Values = { title: "", slug: "", excerpt: "", body: "", coverAlt: "", category: "", tags: "", focusKeyword: "", seoTitle: "", metaDescription: "" };

function uploadImage(file: File, onProgress: (f: number) => void): Promise<{ id: string; url: string }> {
  return new Promise((resolve, reject) => {
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) return reject(new Error("فقط تصویر JPG، PNG، WebP یا GIF پذیرفته می‌شود."));
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/admin/media?name=${encodeURIComponent(file.name)}`);
    xhr.setRequestHeader("Content-Type", file.type);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      let data: { id?: string; url?: string; error?: string } = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
      }
      if (xhr.status === 200 && data.id && data.url) resolve({ id: data.id, url: data.url });
      else reject(new Error(data.error ?? (xhr.status === 413 ? "حجم تصویر بیشتر از ۱۰ مگابایت است." : "بارگذاری انجام نشد؛ دوباره تلاش کنید.")));
    };
    xhr.onerror = () => reject(new Error("اتصال قطع شد؛ دوباره تلاش کنید."));
    xhr.send(file);
  });
}

function Counter({ value, max, good }: { value: string; max: number; good?: [number, number] }) {
  const n = [...value.trim()].length;
  const tone = n > max ? "text-bad" : good ? (n >= good[0] && n <= good[1] ? "text-good" : "text-warn") : n > max * 0.9 ? "text-warn" : "text-muted";
  return (
    <span className={cn("font-mono text-xs tabular-nums", tone)} dir="ltr">
      {n}/{good ? `${good[0]}–${good[1]}` : max}
    </span>
  );
}

const STATUS_ICON: Record<SeoStatus, React.ReactNode> = {
  good: <CircleCheck className="mt-0.5 size-4 shrink-0 text-good" aria-label="خوب" />,
  warn: <CircleAlert className="mt-0.5 size-4 shrink-0 text-warn" aria-label="قابل بهبود" />,
  bad: <CircleX className="mt-0.5 size-4 shrink-0 text-bad" aria-label="مشکل" />,
};

function ScoreRing({ report }: { report: SeoReport }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const color = report.grade === "good" ? "var(--good)" : report.grade === "ok" ? "var(--warn)" : "var(--bad)";
  return (
    <div className="flex items-center gap-3">
      <svg viewBox="0 0 64 64" className="size-16 shrink-0 -rotate-90" aria-hidden>
        <circle cx="32" cy="32" r={r} fill="none" stroke="var(--line)" strokeWidth="6" />
        <circle cx="32" cy="32" r={r} fill="none" stroke={color} strokeWidth="6" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - report.score / 100)} />
      </svg>
      <div>
        <p className="font-display text-2xl" style={{ color }}>
          {faNum(report.score)}
          <span className="text-sm text-muted"> / ۱۰۰</span>
        </p>
        <p className="text-xs text-muted">
          سئو: {SEO_GRADE_LABEL[report.grade]}، {faNum(report.words)} کلمه، {faNum(report.readingMinutes)} دقیقه مطالعه
        </p>
      </div>
    </div>
  );
}

function GooglePreview({ report, host }: { report: SeoReport; host: string }) {
  const title = [...report.snippet.title].length > 62 ? `${[...report.snippet.title].slice(0, 60).join("")}…` : report.snippet.title;
  return (
    <div className="min-w-0 rounded-xl border border-line bg-white p-3.5 text-start dark:bg-[#202124]">
      <p className="truncate text-xs text-[#4d5156] dark:text-[#bdc1c6]" dir="ltr">
        {host} › blog › {report.snippet.path.replace(/^\/blog\//, "")}
      </p>
      <p className="mt-1 line-clamp-1 text-[1.05rem] leading-7 text-[#1a0dab] dark:text-[#8ab4f8]">{title || "عنوان مقاله"}</p>
      <p className="line-clamp-2 text-[0.82rem] leading-6 text-[#4d5156] dark:text-[#bdc1c6]">{report.snippet.description || "توضیحات متا…"}</p>
    </div>
  );
}

function Checklist({ report }: { report: SeoReport }) {
  const groups = Object.keys(SEO_GROUP_LABEL) as SeoGroup[];
  const order: Record<SeoStatus, number> = { bad: 0, warn: 1, good: 2 };
  return (
    <div className="grid gap-4">
      {groups.map((g) => {
        const items = report.checks.filter((c) => c.group === g).sort((a, b) => order[a.status] - order[b.status]);
        if (!items.length) return null;
        return (
          <div key={g}>
            <p className="mb-1.5 text-xs font-semibold text-muted">{SEO_GROUP_LABEL[g]}</p>
            <ul className="grid gap-1.5">
              {items.map((c) => (
                <li key={c.id} className="flex items-start gap-2 text-[0.82rem] leading-6">
                  {STATUS_ICON[c.status]}
                  <span className={c.status === "good" ? "text-ink-2" : "text-ink"}>{c.label}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

type Tool = "h2" | "h3" | "bold" | "link" | "ul" | "ol" | "quote" | "hr";

function applyTool(value: string, start: number, end: number, tool: Tool, href?: string): { value: string; start: number; end: number } {
  const sel = value.slice(start, end);
  const wrap = (before: string, after: string, placeholder: string) => {
    const inner = sel || placeholder;
    const next = value.slice(0, start) + before + inner + after + value.slice(end);
    return { value: next, start: start + before.length, end: start + before.length + inner.length };
  };
  if (tool === "bold") return wrap("**", "**", "متن پررنگ");
  if (tool === "link") return wrap("[", `](${href || "/"})`, "متن لینک");
  if (tool === "hr") {
    const insert = `${start > 0 && value[start - 1] !== "\n" ? "\n" : ""}---\n`;
    const next = value.slice(0, start) + insert + value.slice(end);
    return { value: next, start: start + insert.length, end: start + insert.length };
  }
  const lineStart = value.lastIndexOf("\n", start - 1) + 1;
  const lineEndAt = value.indexOf("\n", end);
  const lineEnd = lineEndAt < 0 ? value.length : lineEndAt;
  const lines = value.slice(lineStart, lineEnd).split("\n");
  const prefix = { h2: "## ", h3: "### ", ul: "- ", ol: "", quote: "> " }[tool];
  const changed = lines.map((l, i) => {
    const bare = l.replace(/^(#{1,3}\s+|[-*•]\s+|[0-9۰-۹]+[.)]\s+|>\s?)/, "");
    return (tool === "ol" ? `${i + 1}. ` : prefix) + bare;
  });
  const text = changed.join("\n");
  const next = value.slice(0, lineStart) + text + value.slice(lineEnd);
  return { value: next, start: lineStart, end: lineStart + text.length };
}

export function BlogEditor({
  post,
  others,
  categories,
  siteHost,
}: {
  post: EditorPost | null;
  others: { title: string; focusKeyword: string }[];
  categories: string[];
  siteHost: string;
}) {
  const [state, action] = useActionState(savePostAction, {});
  const [deleteState, deleteAction] = useActionState(deletePostAction, {});
  const [v, setV] = useState<Values>(post ? { ...EMPTY, ...post } : EMPTY);
  const [cover, setCover] = useState<{ id: string; url: string } | null>(post?.coverMediaId && post.coverUrl ? { id: post.coverMediaId, url: post.coverUrl } : null);
  const [slugEdited, setSlugEdited] = useState(Boolean(post));
  const [tab, setTab] = useState<"write" | "preview">("write");
  const [upload, setUpload] = useState<{ target: "cover" | "body"; progress: number } | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [dirty, setDirty] = useState(false);
  const body = useRef<HTMLTextAreaElement>(null);
  const coverInput = useRef<HTMLInputElement>(null);
  const bodyImageInput = useRef<HTMLInputElement>(null);

  const set = (k: keyof Values, value: string) => {
    setV((old) => ({ ...old, [k]: value }));
    setDirty(true);
  };
  const slug = slugEdited ? v.slug : slugify(v.title);
  const report = useMemo(
    () => analyzeSeo({ ...v, slug, hasCover: Boolean(cover), coverAlt: v.coverAlt, others, siteHost }),
    [v, slug, cover, others, siteHost],
  );
  const blocks = useMemo(() => (tab === "preview" ? parseArticle(v.body) : []), [tab, v.body]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const tool = (t: Tool) => {
    const el = body.current;
    if (!el) return;
    let href: string | undefined;
    if (t === "link") {
      const answer = window.prompt("نشانی لینک: صفحه‌ای از سایت (مثل /rules) یا نشانی کامل (https://…)", "/");
      if (answer === null) return;
      href = answer.trim();
    }
    const r = applyTool(el.value, el.selectionStart, el.selectionEnd, t, href);
    set("body", r.value);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(r.start, r.end);
    });
  };

  const pickImage = async (file: File | undefined, target: "cover" | "body") => {
    if (!file) return;
    setUploadError("");
    setUpload({ target, progress: 0 });
    try {
      const pic = await uploadImage(file, (p) => setUpload({ target, progress: p }));
      if (target === "cover") {
        setCover(pic);
        if (!v.coverAlt) set("coverAlt", v.focusKeyword || v.title);
      } else {
        const el = body.current;
        const at = el?.selectionStart ?? v.body.length;
        const line = `![توضیح تصویر](${pic.url})`;
        const before = v.body.slice(0, at);
        const insert = `${before && !before.endsWith("\n") ? "\n" : ""}${line}\n`;
        set("body", before + insert + v.body.slice(at));
        requestAnimationFrame(() => {
          if (!el) return;
          el.focus();
          const s = at + insert.indexOf("توضیح تصویر");
          el.setSelectionRange(s, s + "توضیح تصویر".length);
        });
      }
      setDirty(true);
    } catch (e) {
      setUploadError((e as Error).message);
    } finally {
      setUpload(null);
    }
  };

  const tools: [Tool, React.ReactNode, string][] = [
    ["h2", <Heading2 key="h2" className="size-4" />, "زیرعنوان (##)"],
    ["h3", <Heading3 key="h3" className="size-4" />, "زیرعنوان کوچک (###)"],
    ["bold", <Bold key="b" className="size-4" />, "پررنگ (**متن**)"],
    ["link", <Link2 key="l" className="size-4" />, "لینک ([متن](نشانی))"],
    ["ul", <List key="ul" className="size-4" />, "فهرست (-)"],
    ["ol", <ListOrdered key="ol" className="size-4" />, "فهرست شماره‌دار (1.)"],
    ["quote", <Quote key="q" className="size-4" />, "نقل‌قول (>)"],
    ["hr", <Minus key="hr" className="size-4" />, "خط جداکننده (---)"],
  ];

  return (
    <div className="grid gap-4">
      <ActionForm action={action} className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_24rem]" onChange={() => setDirty(true)}>
        {post ? <input type="hidden" name="id" value={post.id} /> : null}
        <input type="hidden" name="coverMediaId" value={cover?.id ?? ""} />

        <div className="grid min-w-0 gap-5">
          <div className="card grid grid-cols-1 gap-4 p-5">
            <Field label="عنوان مقاله (H1)" htmlFor="post-title" hint={<Counter value={v.title} max={BLOG_LIMITS.title} />}>
              <input
                id="post-title"
                name="title"
                value={v.title}
                onChange={(e) => set("title", e.target.value)}
                required
                maxLength={BLOG_LIMITS.title}
                className="field text-lg font-semibold"
                placeholder="مثلاً: مدیریت ریسک در چالش پراپ؛ راهنمای کامل"
              />
            </Field>
            <Field
              label="نشانی مقاله (slug)"
              htmlFor="post-slug"
              hint={
                <>
                  <span dir="ltr" className="inline-block">
                    {siteHost}
                    /blog/{slug || "…"}
                  </span>
                  {slugEdited ? null : " (خودکار از عنوان؛ برای تغییر، بنویسید)"}
                </>
              }
            >
              <input
                id="post-slug"
                name="slug"
                value={slug}
                onChange={(e) => {
                  setSlugEdited(true);
                  set("slug", e.target.value.replace(/\s+/g, "-"));
                }}
                maxLength={BLOG_LIMITS.slug}
                className="field"
                placeholder="modiriat-risk یا مدیریت-ریسک"
              />
            </Field>
          </div>

          <div className="card grid grid-cols-1 gap-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div role="tablist" aria-label="متن مقاله" className="inline-flex rounded-lg border border-line p-0.5 text-sm">
                {(["write", "preview"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="tab"
                    aria-selected={tab === t}
                    onClick={() => setTab(t)}
                    className={cn("rounded-md px-3 py-1.5", tab === t ? "bg-brand text-white" : "text-ink-2 hover:text-ink")}
                  >
                    {t === "write" ? "نوشتن" : "پیش‌نمایش"}
                  </button>
                ))}
              </div>
              <span className="text-xs text-muted">
                {faNum(report.words)} کلمه، {faNum(report.readingMinutes)} دقیقه مطالعه
              </span>
            </div>
            {tab === "write" ? (
              <>
                <div role="toolbar" aria-label="قالب متن" className="flex flex-wrap gap-1 rounded-lg border border-line bg-surface-2/50 p-1">
                  {tools.map(([t, icon, label]) => (
                    <button key={t} type="button" title={label} aria-label={label} onClick={() => tool(t)} className="inline-flex size-9 items-center justify-center rounded-md text-ink-2 hover:bg-surface hover:text-ink">
                      {icon}
                    </button>
                  ))}
                  <button
                    type="button"
                    title="افزودن تصویر به متن"
                    aria-label="افزودن تصویر به متن"
                    disabled={Boolean(upload)}
                    onClick={() => bodyImageInput.current?.click()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-md px-2.5 text-sm text-ink-2 hover:bg-surface hover:text-ink disabled:opacity-50"
                  >
                    {upload?.target === "body" ? <LoaderCircle className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}
                    {upload?.target === "body" ? `${faNum(Math.round(upload.progress * 100))}٪` : "تصویر"}
                  </button>
                  <input ref={bodyImageInput} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={(e) => (void pickImage(e.target.files?.[0], "body"), (e.target.value = ""))} />
                </div>
                <textarea
                  ref={body}
                  id="post-body"
                  name="body"
                  aria-label="متن مقاله"
                  value={v.body}
                  onChange={(e) => set("body", e.target.value)}
                  maxLength={BLOG_LIMITS.body}
                  rows={22}
                  className="field min-h-[28rem] font-[inherit] leading-8"
                  placeholder={"پاراگراف اول: کلمه کلیدی را همین‌جا بیاورید.\n\n## زیرعنوان اول\nمتن این بخش…\n\n- نکته اول\n- نکته دوم\n\n[قوانین چالش](/rules)"}
                />
                <p className="text-xs leading-6 text-muted">
                  هر خط یک پاراگراف است. <span dir="ltr">##</span> زیرعنوان، <span dir="ltr">###</span> زیرعنوان کوچک، <span dir="ltr">**متن**</span> پررنگ،{" "}
                  <span dir="ltr">[متن](نشانی)</span> لینک، <span dir="ltr">-</span> فهرست، <span dir="ltr">&gt;</span> نقل‌قول، و{" "}
                  <span dir="ltr">![توضیح](تصویر)</span> تصویر.
                </p>
              </>
            ) : (
              <>
                <input type="hidden" name="body" value={v.body} />
                <div className="min-h-[28rem] rounded-xl border border-line p-5">
                  {blocks.length ? <ArticleBody blocks={blocks} /> : <p className="text-sm text-muted">هنوز متنی نوشته نشده است.</p>}
                </div>
              </>
            )}
          </div>

          <div className="card grid grid-cols-1 gap-4 p-5">
            <Field label="خلاصه مقاله" htmlFor="post-excerpt" hint={<>در فهرست بلاگ و بالای مقاله نمایش داده می‌شود. <Counter value={v.excerpt} max={BLOG_LIMITS.excerpt} /></>}>
              <textarea id="post-excerpt" name="excerpt" value={v.excerpt} onChange={(e) => set("excerpt", e.target.value)} maxLength={BLOG_LIMITS.excerpt} rows={3} className="field" />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="دسته‌بندی" htmlFor="post-category">
                <input id="post-category" name="category" list="blog-categories" value={v.category} onChange={(e) => set("category", e.target.value)} maxLength={BLOG_LIMITS.category} className="field" placeholder="مثلاً: مدیریت ریسک" />
                <datalist id="blog-categories">
                  {categories.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </Field>
              <Field label="برچسب‌ها" htmlFor="post-tags" hint="با ویرگول جدا کنید.">
                <input id="post-tags" name="tags" value={v.tags} onChange={(e) => set("tags", e.target.value)} maxLength={BLOG_LIMITS.tags} className="field" placeholder="پراپ، چالش، حد ضرر" />
              </Field>
            </div>
          </div>
        </div>

        <div className="grid min-w-0 gap-5 lg:sticky lg:top-4 [&>*]:min-w-0">
          <div className="card grid grid-cols-1 gap-3 p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold">انتشار</span>
              <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", post?.status === "published" ? "bg-good-soft text-good" : "bg-surface-2 text-ink-2")}>
                {post?.status === "published" ? "منتشر شده" : post ? "پیش‌نویس" : "جدید"}
              </span>
            </div>
            <FormAlert error={state.error} />
            <div className="flex flex-wrap gap-2 [&>*]:flex-1">
              <SubmitButton name="status" value="draft" variant="secondary" pendingText="در حال ذخیره…" disabled={Boolean(upload)}>
                {post?.status === "published" ? "برگرداندن به پیش‌نویس" : "ذخیره پیش‌نویس"}
              </SubmitButton>
              <SubmitButton name="status" value="published" pendingText="در حال ذخیره…" disabled={Boolean(upload)}>
                {post?.status === "published" ? "به‌روزرسانی" : "انتشار"}
              </SubmitButton>
            </div>
            {post ? (
              <Link href={postPath(post.slug)} target="_blank" className="inline-flex items-center gap-1.5 text-sm text-brand hover:underline">
                <ExternalLink className="size-4" aria-hidden />
                {post.status === "published" ? "مشاهده در سایت" : "پیش‌نمایش در سایت"}
              </Link>
            ) : null}
          </div>

          <div className="card grid grid-cols-1 gap-4 p-5">
            <p className="text-sm font-semibold">چک‌لیست سئو</p>
            <ScoreRing report={report} />
            <Field label="کلمه کلیدی اصلی" htmlFor="post-keyword" hint="عبارتی که می‌خواهید مقاله با آن در گوگل پیدا شود.">
              <input id="post-keyword" name="focusKeyword" value={v.focusKeyword} onChange={(e) => set("focusKeyword", e.target.value)} maxLength={BLOG_LIMITS.focusKeyword} className="field" placeholder="مثلاً: مدیریت ریسک" />
            </Field>
            <Field label="عنوان سئو" htmlFor="post-seo-title" hint={<>خالی: همان عنوان مقاله. نام سایت به آن اضافه می‌شود. <Counter value={v.seoTitle || v.title} max={BLOG_LIMITS.seoTitle} /></>}>
              <input id="post-seo-title" name="seoTitle" value={v.seoTitle} onChange={(e) => set("seoTitle", e.target.value)} maxLength={BLOG_LIMITS.seoTitle} className="field" placeholder={v.title} />
            </Field>
            <Field label="توضیحات متا" htmlFor="post-meta" hint={<>متن زیر عنوان در نتایج گوگل. <Counter value={v.metaDescription} max={BLOG_LIMITS.metaDescription} good={[120, 160]} /></>}>
              <textarea id="post-meta" name="metaDescription" value={v.metaDescription} onChange={(e) => set("metaDescription", e.target.value)} maxLength={BLOG_LIMITS.metaDescription} rows={3} className="field" />
            </Field>
            <div className="grid grid-cols-1 gap-1.5">
              <span className="text-xs font-semibold text-muted">پیش‌نمایش در نتایج گوگل</span>
              <GooglePreview report={report} host={siteHost} />
            </div>
            <Checklist report={report} />
          </div>

          <div className="card grid grid-cols-1 gap-3 p-5">
            <p className="text-sm font-semibold">تصویر شاخص</p>
            {cover ? (
              // eslint-disable-next-line @next/next/no-img-element -- an upload of this site
              <img src={cover.url} alt="" className="aspect-[16/9] w-full rounded-xl border border-line object-cover" />
            ) : null}
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={Boolean(upload)} onClick={() => coverInput.current?.click()} className={buttonClass("secondary", "sm")}>
                {upload?.target === "cover" ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Upload className="size-4" aria-hidden />}
                {upload?.target === "cover" ? `${faNum(Math.round(upload.progress * 100))}٪` : cover ? "تغییر تصویر" : "بارگذاری تصویر"}
              </button>
              {cover ? (
                <button type="button" onClick={() => (setCover(null), setDirty(true))} className={buttonClass("ghost", "sm", "text-bad")}>
                  <Trash2 className="size-4" aria-hidden />
                  حذف
                </button>
              ) : null}
              <input ref={coverInput} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={(e) => (void pickImage(e.target.files?.[0], "cover"), (e.target.value = ""))} />
            </div>
            <p className="text-xs leading-6 text-muted">پیشنهاد: ۱۲۰۰×۶۳۰ پیکسل (نسبت ۱۶ به ۹)، WebP یا JPG، تا ۱۰ مگابایت. در اشتراک‌گذاری در شبکه‌های اجتماعی هم نمایش داده می‌شود.</p>
            {cover ? (
              <Field label="توضیح تصویر (alt)" htmlFor="post-cover-alt" hint="تصویر را برای کسی که آن را نمی‌بیند توصیف کنید؛ کلمه کلیدی را هم بیاورید.">
                <input id="post-cover-alt" name="coverAlt" value={v.coverAlt} onChange={(e) => set("coverAlt", e.target.value)} maxLength={BLOG_LIMITS.coverAlt} className="field" />
              </Field>
            ) : null}
            <FormAlert error={uploadError} />
          </div>
        </div>
      </ActionForm>

      {post ? (
        <ActionForm
          action={(fd) => {
            if (window.confirm(`مقاله «${post.title}» برای همیشه حذف شود؟`)) deleteAction(fd);
          }}
          className="flex flex-wrap items-center justify-end gap-3"
        >
          <input type="hidden" name="id" value={post.id} />
          <FormAlert error={deleteState.error} />
          <SubmitButton variant="danger" size="sm" pendingText="در حال حذف…">
            <Trash2 className="size-4" aria-hidden />
            حذف مقاله
          </SubmitButton>
        </ActionForm>
      ) : null}
    </div>
  );
}
