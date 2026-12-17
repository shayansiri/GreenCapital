import { faNum } from "./format";
import { articleLinks, articleText, countWords, parseArticle, readingMinutes, type Block } from "./blog-markdown";
import { countPhrase, hasPhrase, normalizeFa, TITLE_SUFFIX, words } from "./blog";


export type SeoInput = {
  title: string;
  slug: string;
  excerpt: string;
  body: string;
  focusKeyword: string;
  seoTitle: string;
  metaDescription: string;
  hasCover: boolean;
  coverAlt: string;
  others?: { title: string; focusKeyword: string }[];
  siteHost?: string | null;
};

export type SeoStatus = "good" | "warn" | "bad";
export type SeoGroup = "keyword" | "meta" | "content" | "media" | "links";
export type SeoCheck = { id: string; group: SeoGroup; status: SeoStatus; label: string };

export const SEO_GROUP_LABEL: Record<SeoGroup, string> = {
  keyword: "کلمه کلیدی",
  meta: "عنوان، توضیحات و نشانی",
  content: "محتوا و ساختار",
  media: "تصاویر",
  links: "لینک‌ها",
};

export type SeoReport = {
  score: number;
  grade: "good" | "ok" | "poor";
  checks: SeoCheck[];
  words: number;
  readingMinutes: number;
  snippet: { title: string; description: string; path: string };
};

const len = (s: string) => [...s.trim()].length;
const fa = (n: number) => faNum(n);

export const fullTitle = (input: { seoTitle: string; title: string }) => `${(input.seoTitle.trim() || input.title.trim())}${TITLE_SUFFIX}`;

export function snippetDescription(input: { metaDescription: string; excerpt: string }, text: string): string {
  const d = input.metaDescription.trim() || input.excerpt.trim() || text.replace(/\s+/g, " ").trim();
  return [...d].length > 160 ? `${[...d].slice(0, 157).join("").trim()}…` : d;
}

function isInternal(href: string, siteHost?: string | null) {
  if (href.startsWith("/") || href.startsWith("#")) return true;
  try {
    return Boolean(siteHost) && new URL(href).host === siteHost;
  } catch {
    return false;
  }
}

export function analyzeSeo(input: SeoInput): SeoReport {
  const blocks = parseArticle(input.body);
  const text = articleText(blocks);
  const totalWords = countWords(text);
  const kw = input.focusKeyword.trim();
  const title = fullTitle(input);
  const pageTitle = input.seoTitle.trim() || input.title.trim();
  const description = input.metaDescription.trim() || input.excerpt.trim();
  const checks: SeoCheck[] = [];
  const add = (group: SeoGroup, id: string, status: SeoStatus, label: string) => checks.push({ id, group, status, label });

  const headings = blocks.filter((b): b is Extract<Block, { kind: "h1" | "h2" | "h3" }> => b.kind === "h1" || b.kind === "h2" || b.kind === "h3");
  const images = blocks.filter((b): b is Extract<Block, { kind: "img" }> => b.kind === "img");
  const paragraphs = blocks.filter((b): b is Extract<Block, { kind: "p" }> => b.kind === "p");

  if (!kw) {
    add("keyword", "kw-set", "bad", "کلمه کلیدی اصلی تعیین نشده است؛ عبارتی را بنویسید که می‌خواهید مقاله با آن در گوگل پیدا شود.");
  } else {
    add("keyword", "kw-set", "good", `کلمه کلیدی اصلی: «${kw}»`);
    const titleWords = words(pageTitle);
    const at = titleWords.findIndex((_, i) => words(kw).every((w, j) => titleWords[i + j] === w));
    if (at < 0) add("keyword", "kw-title", "bad", "کلمه کلیدی در عنوان سئو (یا عنوان مقاله) نیامده است.");
    else if (at > Math.max(2, Math.floor(titleWords.length / 3))) add("keyword", "kw-title", "warn", "کلمه کلیدی در عنوان هست؛ بهتر است نزدیک ابتدای عنوان بیاید.");
    else add("keyword", "kw-title", "good", "کلمه کلیدی در ابتدای عنوان آمده است.");

    if (!description) add("keyword", "kw-meta", "bad", "توضیحات متا و خلاصه مقاله خالی است؛ کلمه کلیدی در توضیحات نیست.");
    else if (hasPhrase(description, kw)) add("keyword", "kw-meta", "good", "کلمه کلیدی در توضیحات متا آمده است.");
    else add("keyword", "kw-meta", "bad", "کلمه کلیدی در توضیحات متا نیامده است.");

    const slugWords = input.slug.split("-").map((w) => normalizeFa(w));
    if (words(kw).every((w) => slugWords.includes(w))) add("keyword", "kw-slug", "good", "کلمه کلیدی در نشانی (slug) مقاله آمده است.");
    else add("keyword", "kw-slug", "warn", "کلمه کلیدی در نشانی (slug) مقاله نیامده است.");

    const intro = paragraphs[0]?.text ?? "";
    const firstTenth = (text.match(/\S+/g) ?? []).slice(0, Math.max(40, Math.ceil(totalWords / 10))).join(" ");
    if (!totalWords) add("keyword", "kw-intro", "bad", "متن مقاله هنوز نوشته نشده است.");
    else if (hasPhrase(intro, kw) || hasPhrase(firstTenth, kw)) add("keyword", "kw-intro", "good", "کلمه کلیدی در پاراگراف اول آمده است.");
    else add("keyword", "kw-intro", "bad", "کلمه کلیدی در پاراگراف اول (ابتدای مقاله) نیامده است.");

    if (headings.some((h) => h.kind !== "h1" && hasPhrase(h.text, kw))) add("keyword", "kw-heading", "good", "کلمه کلیدی در یکی از زیرعنوان‌ها آمده است.");
    else add("keyword", "kw-heading", "warn", "کلمه کلیدی (یا بخشی از آن) را در یکی از زیرعنوان‌های ## یا ### بیاورید.");

    if (totalWords >= 50) {
      const n = countPhrase(text, kw);
      const density = (n * words(kw).length * 100) / totalWords;
      const shown = `${fa(n)} بار، چگالی ${faNum(Math.round(density * 10) / 10, 1)}٪`;
      if (density > 3.5) add("keyword", "kw-density", "bad", `کلمه کلیدی بیش از حد تکرار شده (${shown})؛ گوگل این را پرکردن کلمه کلیدی می‌داند. بین ۰٫۵ تا ۲٫۵ درصد کافی است.`);
      else if (density > 2.5) add("keyword", "kw-density", "warn", `کلمه کلیدی کمی زیاد تکرار شده (${shown})؛ بین ۰٫۵ تا ۲٫۵ درصد مناسب است.`);
      else if (density < 0.5) add("keyword", "kw-density", "warn", `کلمه کلیدی کم تکرار شده (${shown})؛ بین ۰٫۵ تا ۲٫۵ درصد مناسب است.`);
      else add("keyword", "kw-density", "good", `تکرار کلمه کلیدی مناسب است (${shown}).`);
    }

    const alts = [input.hasCover ? input.coverAlt : "", ...images.map((i) => i.alt)].filter(Boolean);
    if (alts.length) {
      if (alts.some((a) => hasPhrase(a, kw))) add("keyword", "kw-alt", "good", "کلمه کلیدی در توضیح (alt) یکی از تصاویر آمده است.");
      else add("keyword", "kw-alt", "warn", "کلمه کلیدی را در توضیح (alt) دست‌کم یکی از تصاویر بیاورید.");
    }

    const clash = (input.others ?? []).find((o) => o.focusKeyword.trim() && normalizeFa(o.focusKeyword) === normalizeFa(kw));
    if (clash) add("keyword", "kw-unique", "bad", `این کلمه کلیدی، کلمه کلیدی مقاله «${clash.title}» هم هست؛ دو مقاله برای یک عبارت با هم رقابت می‌کنند.`);
    else add("keyword", "kw-unique", "good", "این کلمه کلیدی در مقاله دیگری استفاده نشده است.");
  }

  const tl = len(title);
  if (!pageTitle) add("meta", "title-length", "bad", "عنوان مقاله نوشته نشده است.");
  else if (tl >= 30 && tl <= 60) add("meta", "title-length", "good", `طول عنوان در نتایج جست‌وجو مناسب است (${fa(tl)} نویسه، همراه با نام سایت).`);
  else if (tl > 60 && tl <= 70) add("meta", "title-length", "warn", `عنوان کمی بلند است (${fa(tl)} نویسه)؛ گوگل بیش از حدود ۶۰ نویسه را کوتاه می‌کند.`);
  else if (tl > 70) add("meta", "title-length", "bad", `عنوان خیلی بلند است (${fa(tl)} نویسه)؛ در نتایج جست‌وجو بریده می‌شود. عنوان سئو کوتاه‌تری بنویسید.`);
  else add("meta", "title-length", tl >= 20 ? "warn" : "bad", `عنوان کوتاه است (${fa(tl)} نویسه)؛ ۳۰ تا ۶۰ نویسه مناسب است.`);

  const dl = len(description);
  if (!input.metaDescription.trim()) {
    add("meta", "meta-length", input.excerpt.trim() ? "warn" : "bad", input.excerpt.trim() ? "توضیحات متا نوشته نشده؛ خلاصه مقاله جای آن نمایش داده می‌شود. توضیحاتی ۱۲۰ تا ۱۶۰ نویسه‌ای بنویسید." : "توضیحات متا نوشته نشده است.");
  } else if (dl >= 120 && dl <= 160) add("meta", "meta-length", "good", `طول توضیحات متا مناسب است (${fa(dl)} نویسه).`);
  else if ((dl >= 70 && dl < 120) || (dl > 160 && dl <= 180)) add("meta", "meta-length", "warn", `طول توضیحات متا ${fa(dl)} نویسه است؛ ۱۲۰ تا ۱۶۰ نویسه مناسب است.`);
  else add("meta", "meta-length", "bad", `طول توضیحات متا ${fa(dl)} نویسه است؛ ۱۲۰ تا ۱۶۰ نویسه مناسب است.`);

  const sl = len(input.slug);
  if (!sl) add("meta", "slug", "bad", "نشانی (slug) مقاله خالی است.");
  else if (sl <= 75) add("meta", "slug", "good", `نشانی مقاله کوتاه و خواناست (${fa(sl)} نویسه).`);
  else add("meta", "slug", "warn", `نشانی مقاله بلند است (${fa(sl)} نویسه)؛ کوتاه‌ترش کنید.`);

  if (input.excerpt.trim()) add("meta", "excerpt", "good", "خلاصه مقاله برای فهرست بلاگ نوشته شده است.");
  else add("meta", "excerpt", "warn", "خلاصه مقاله خالی است؛ در فهرست بلاگ ابتدای متن نمایش داده می‌شود.");

  if (totalWords >= 600) add("content", "length", "good", `طول مقاله مناسب است (${fa(totalWords)} کلمه).`);
  else if (totalWords >= 300) add("content", "length", "warn", `مقاله ${fa(totalWords)} کلمه است؛ برای رقابت در نتایج گوگل دست‌کم ۶۰۰ کلمه بنویسید.`);
  else add("content", "length", "bad", `مقاله کوتاه است (${fa(totalWords)} کلمه)؛ دست‌کم ۳۰۰ و بهتر ۶۰۰ کلمه یا بیشتر بنویسید.`);

  const h2 = headings.filter((h) => h.kind === "h2").length;
  if (h2) add("content", "h2", "good", `مقاله ${fa(h2)} زیرعنوان اصلی (##) دارد.`);
  else add("content", "h2", totalWords >= 300 ? "bad" : "warn", "مقاله زیرعنوان ندارد؛ متن را با زیرعنوان‌های ## بخش‌بندی کنید.");

  if (headings.some((h) => h.kind === "h1")) add("content", "h1", "warn", "در متن از عنوان سطح یک (#) استفاده شده؛ عنوان مقاله خودش H1 است. در متن از ## و ### استفاده کنید.");

  const firstH2 = blocks.findIndex((b) => b.kind === "h2");
  const firstH3 = blocks.findIndex((b) => b.kind === "h3");
  if (firstH3 >= 0 && (firstH2 < 0 || firstH3 < firstH2)) add("content", "order", "warn", "زیرعنوان ### پیش از اولین ## آمده؛ ترتیب عنوان‌ها را رعایت کنید.");

  let run = 0;
  let longestRun = 0;
  for (const b of blocks) {
    if (b.kind === "h1" || b.kind === "h2" || b.kind === "h3") run = 0;
    else run += countWords(b.kind === "ul" || b.kind === "ol" ? b.texts.join(" ") : "text" in b ? b.text : "");
    longestRun = Math.max(longestRun, run);
  }
  if (totalWords >= 300) {
    if (longestRun > 300) add("content", "sections", "warn", `بخشی از مقاله ${fa(longestRun)} کلمه بدون زیرعنوان دارد؛ هر ۳۰۰ کلمه یک زیرعنوان بگذارید.`);
    else add("content", "sections", "good", "زیرعنوان‌ها در متن خوب پخش شده‌اند.");
  }

  const longest = Math.max(0, ...paragraphs.map((p) => countWords(p.text)));
  if (paragraphs.length) {
    if (longest > 150) add("content", "paragraphs", "warn", `طولانی‌ترین پاراگراف ${fa(longest)} کلمه است؛ پاراگراف‌ها را زیر ۱۵۰ کلمه نگه دارید.`);
    else add("content", "paragraphs", "good", "پاراگراف‌ها کوتاه و خوانا هستند.");
  }

  if (totalWords >= 100) {
    const sentences = text
      .split(/[.!?؟…\n]+/)
      .map((s) => countWords(s))
      .filter((n) => n > 0);
    const avg = sentences.length ? totalWords / sentences.length : 0;
    const shown = faNum(Math.round(avg * 10) / 10, 1);
    if (avg <= 20) add("content", "sentences", "good", `جمله‌ها کوتاه و خوانا هستند (میانگین ${shown} کلمه).`);
    else add("content", "sentences", "warn", `میانگین طول جمله‌ها ${shown} کلمه است؛ جمله‌های کوتاه‌تر (زیر ۲۰ کلمه) خواناترند.`);
  }

  if (input.hasCover) {
    add("media", "cover", "good", "تصویر شاخص دارد (در اشتراک‌گذاری و نتایج جست‌وجو نمایش داده می‌شود).");
    if (input.coverAlt.trim()) add("media", "cover-alt", "good", "توضیح (alt) تصویر شاخص نوشته شده است.");
    else add("media", "cover-alt", "bad", "توضیح (alt) تصویر شاخص نوشته نشده است.");
  } else add("media", "cover", "warn", "تصویر شاخص ندارد؛ در اشتراک‌گذاری در شبکه‌های اجتماعی تصویری نمایش داده نمی‌شود.");

  if (!images.length) add("media", "images", totalWords >= 600 ? "warn" : "good", totalWords >= 600 ? "متن مقاله تصویر ندارد؛ یک تصویر یا نمودار متن بلند را خواناتر می‌کند." : "تصویر داخل متن لازم نیست.");
  else {
    const missing = images.filter((i) => !i.alt).length;
    if (missing) add("media", "image-alt", "bad", `${fa(missing)} تصویر داخل متن توضیح (alt) ندارد.`);
    else add("media", "image-alt", "good", `همه ${fa(images.length)} تصویر داخل متن توضیح (alt) دارند.`);
  }

  const links = articleLinks(blocks);
  const internal = links.filter((l) => isInternal(l, input.siteHost)).length;
  const external = links.length - internal;
  if (internal) add("links", "internal", "good", `${fa(internal)} لینک به صفحه‌های خود سایت دارد.`);
  else add("links", "internal", "warn", "لینک داخلی ندارد؛ به صفحه‌های مرتبط سایت (مثلاً /rules یا مقاله دیگر) لینک دهید.");
  if (external) add("links", "external", "good", `${fa(external)} لینک به منبع بیرونی دارد.`);
  else add("links", "external", "warn", "لینک بیرونی ندارد؛ لینک به یک منبع معتبر به اعتبار مقاله کمک می‌کند.");

  const points = checks.reduce((s, c) => s + (c.status === "good" ? 1 : c.status === "warn" ? 0.5 : 0), 0);
  const score = checks.length ? Math.round((points / checks.length) * 100) : 0;
  return {
    score,
    grade: score >= 80 ? "good" : score >= 50 ? "ok" : "poor",
    checks,
    words: totalWords,
    readingMinutes: readingMinutes(totalWords),
    snippet: { title, description: snippetDescription(input, text), path: `/blog/${input.slug}` },
  };
}

export const SEO_GRADE_LABEL: Record<SeoReport["grade"], string> = { good: "خوب", ok: "قابل قبول", poor: "ضعیف" };
