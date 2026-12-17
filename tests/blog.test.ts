import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { blogPosts, media, users } from "@/server/db/schema";
import { blogCategories, deletePost, postBySlug, publishedPosts, relatedPosts, savePost, sitemapPosts, type PostInput } from "@/server/services/blog";
import { dropUnusedMedia, recordMedia } from "@/server/services/announcements";
import { articleLinks, countWords, mediaIdsIn, parseArticle } from "@/lib/blog-markdown";
import { countPhrase, normalizeFa, slugify, splitTags } from "@/lib/blog";
import { analyzeSeo, type SeoInput } from "@/lib/blog-seo";

describe("the article format", () => {
  it("reads headings, lists, quotes, pictures and safe links, never HTML", () => {
    const blocks = parseArticle(
      [
        "## مدیریت ریسک",
        "متن **مهم** با [قوانین](/rules) و [منبع](https://example.com/a) و [بد](javascript:alert(1))",
        "- اول",
        "- دوم",
        "1. یک",
        "۲. دو",
        "> نقل‌قول",
        "![نمودار](/api/media?id=abc123 \"زیرنویس\")",
        "![بد](javascript:x)",
        "---",
        "### مدیریت ریسک",
        "<script>alert(1)</script>",
      ].join("\n"),
    );
    expect(blocks.map((b) => b.kind)).toEqual(["h2", "p", "ul", "ol", "quote", "img", "p", "hr", "h3", "p"]);
    expect(blocks[0]).toMatchObject({ id: "مدیریت-ریسک" });
    expect(blocks[8]).toMatchObject({ id: "مدیریت-ریسک-2" });
    expect(blocks[5]).toEqual({ kind: "img", src: "/api/media?id=abc123", alt: "نمودار", caption: "زیرنویس" });
    expect(articleLinks(blocks)).toEqual(["/rules", "https://example.com/a"]);
    expect(blocks[1]).toMatchObject({ kind: "p", text: "متن مهم با قوانین و منبع و [بد](javascript:alert(1))" });
    expect(blocks.at(-1)).toMatchObject({ kind: "p", text: "<script>alert(1)</script>" });
    expect(mediaIdsIn("![a](/api/media?id=x1) و ![b](/api/media?id=y2)")).toEqual(["x1", "y2"]);
    expect(countWords("می‌شود و  مدیریت‌ریسک ۲۰۲۶")).toBe(4);
  });

  it("finds a keyword whatever ي/ك and half-spaces it is written with, and makes Persian addresses", () => {
    expect(normalizeFa("مدیريت ريسك")).toBe("مدیریت ریسک");
    expect(countPhrase("پاس کردن چالش؛ چالش‌ها و پاس‌کردن چالش", "پاس کردن چالش")).toBe(1);
    expect(countPhrase("مدیريت ريسك در پراپ. مدیریت ریسک!", "مدیریت ریسک")).toBe(2);
    expect(slugify("مدیریت ریسک در چالش پراپ؛ راهنمای کامل!")).toBe("مدیریت-ریسک-در-چالش-پراپ-راهنمای-کامل");
    expect(slugify("How to Pass")).toBe("how-to-pass");
    expect(splitTags("پراپ، چالش,پراپ ,  ریسک")).toEqual(["پراپ", "چالش", "ریسک"]);
  });
});

function goodArticle(): SeoInput {
  const para = (n: number) => `این بخش درباره مدیریت ریسک در معاملات است و نکته‌های کاربردی را توضیح می‌دهد. ${"معامله‌گر باید حجم را بر اساس حد ضرر تعیین کند. ".repeat(n)}`;
  const body = [
    `مدیریت ریسک مهم‌ترین مهارت برای پاس کردن چالش است و در این مقاله قدم‌به‌قدم آن را یاد می‌گیرید. ${para(2)}`,
    "## چرا مدیریت ریسک مهم است",
    para(12),
    "![نمودار مدیریت ریسک در چالش](/api/media?id=pic1)",
    "## قدم‌های عملی",
    para(12),
    "- حجم را از حد ضرر حساب کنید",
    "- در هر معامله یک درصد ریسک کنید",
    "### اشتباه‌های رایج",
    para(12),
    `[قوانین چالش](/rules) را بخوانید و [این راهنما](https://www.investopedia.com/terms/r/riskmanagement.asp) را هم ببینید.`,
    "## جمع‌بندی",
    para(10),
  ].join("\n");
  return {
    title: "مدیریت ریسک در چالش پراپ؛ راهنمای کامل",
    slug: "مدیریت-ریسک-در-چالش-پراپ",
    excerpt: "راهنمای مدیریت ریسک برای پاس کردن چالش پراپ.",
    body,
    focusKeyword: "مدیریت ریسک",
    seoTitle: "مدیریت ریسک در چالش پراپ: راهنمای کامل",
    metaDescription: "مدیریت ریسک در چالش پراپ را قدم‌به‌قدم یاد بگیرید: تعیین حجم از حد ضرر، درصد ریسک هر معامله و اشتباه‌هایی که حساب را ناموفق می‌کنند.",
    hasCover: true,
    coverAlt: "مدیریت ریسک در معاملات پراپ",
    others: [{ title: "پاس کردن فاز ۱", focusKeyword: "پاس کردن چالش" }],
  };
}

describe("the SEO checklist", () => {
  it("rates a well-made article good, every check in order", () => {
    const r = analyzeSeo(goodArticle());
    const bad = r.checks.filter((c) => c.status !== "good").map((c) => `${c.id}: ${c.label}`);
    expect(bad).toEqual([]);
    expect(r).toMatchObject({ score: 100, grade: "good" });
    expect(r.words).toBeGreaterThan(600);
    expect(r.snippet.title).toBe("مدیریت ریسک در چالش پراپ: راهنمای کامل | گرین کپیتال");
  });

  it("names what is missing in a bare article", () => {
    const r = analyzeSeo({ title: "سلام", slug: "salam", excerpt: "", body: "یک متن کوتاه.", focusKeyword: "", seoTitle: "", metaDescription: "", hasCover: false, coverAlt: "" });
    expect(r.grade).toBe("poor");
    const status = Object.fromEntries(r.checks.map((c) => [c.id, c.status]));
    expect(status).toMatchObject({ "kw-set": "bad", "title-length": "bad", "meta-length": "bad", length: "bad", cover: "warn", internal: "warn" });
  });

  it("catches a keyword left out, stuffed, or already another article's", () => {
    const base = goodArticle();
    const ids = (input: SeoInput) => Object.fromEntries(analyzeSeo(input).checks.map((c) => [c.id, c.status]));
    expect(ids({ ...base, focusKeyword: "مدیريت‌ ريسك" })["kw-title"]).toBe("good");
    expect(ids({ ...base, seoTitle: "راهنمای کامل برای معامله‌گران تازه‌کار و مدیریت ریسک" })["kw-title"]).toBe("warn");
    expect(ids({ ...base, metaDescription: "متنی دیگر بدون عبارت اصلی که به اندازه کافی بلند است تا طولش مناسب باشد و فقط کلمه کلیدی را نداشته باشد. این جمله آن را کامل‌تر می‌کند." })["kw-meta"]).toBe("bad");
    expect(ids({ ...base, body: `${base.body}\n${"مدیریت ریسک ".repeat(60)}` })["kw-density"]).toBe("bad");
    expect(ids({ ...base, others: [{ title: "مقاله قدیمی", focusKeyword: "مديريت ريسك" }] })["kw-unique"]).toBe("bad");
    expect(ids({ ...base, coverAlt: "" })["cover-alt"]).toBe("bad");
    expect(ids({ ...base, body: base.body.replace("![نمودار مدیریت ریسک در چالش]", "![]") })["image-alt"]).toBe("bad");
    expect(ids({ ...base, body: `# عنوان دوم\n${base.body}` }).h1).toBe("warn");
  });
});

describe("blog articles", async () => {
  const [admin] = await db.insert(users).values({ name: "نویسنده بلاگ", email: "blog-admin@test.ir", passwordHash: "x", role: "admin" }).returning();
  const input = (over: Partial<PostInput> = {}): PostInput => ({
    title: "مدیریت ریسک در چالش",
    slug: "",
    excerpt: "خلاصه",
    body: "## بخش\nمتن",
    coverMediaId: null,
    coverAlt: "",
    category: "آموزش",
    tags: "ریسک، چالش",
    focusKeyword: "مدیریت ریسک",
    seoTitle: "",
    metaDescription: "",
    status: "draft",
    publishedAt: null,
    ...over,
  });

  it("saves drafts out of sight and publishes them with a Persian address", async () => {
    const draft = await savePost(db, admin.id, null, input());
    expect(draft).toMatchObject({ slug: "مدیریت-ریسک-در-چالش", status: "draft", publishedAt: null, authorId: admin.id });
    expect(await postBySlug(db, draft.slug)).toBeNull();
    expect(await postBySlug(db, draft.slug, { includeDrafts: true })).toMatchObject({ id: draft.id, authorName: "نویسنده بلاگ" });
    await expect(savePost(db, admin.id, null, input({ slug: "مدیریت ریسک در چالش" }))).rejects.toThrow("استفاده شده است");
    await expect(savePost(db, admin.id, null, input({ title: "کو" }))).rejects.toThrow("عنوان مقاله");

    const live = await savePost(db, admin.id, draft.id, input({ status: "published" }));
    expect(live.publishedAt).toBeInstanceOf(Date);
    expect(await postBySlug(db, live.slug)).toMatchObject({ id: live.id });
    const again = await savePost(db, admin.id, draft.id, input({ status: "published", title: "مدیریت ریسک در چالش پراپ", slug: live.slug }), new Date(Date.now() + 60_000));
    expect(+again.publishedAt!).toBe(+live.publishedAt!);
    expect(again.tags).toBe("ریسک، چالش");
  });

  it("lists published articles by page and category, with related ones and the sitemap", async () => {
    const at = (min: number) => new Date(Date.now() - min * 60_000);
    for (let i = 0; i < 14; i++) {
      await savePost(db, admin.id, null, input({ title: `مقاله شماره ${i + 1} درباره بازار`, category: i % 2 ? "تحلیل" : "آموزش", tags: i === 4 ? "ریسک" : "بازار", status: "published" }), at(100 - i));
    }
    const first = await publishedPosts(db, {});
    expect(first.posts).toHaveLength(12);
    expect(first.posts.slice(0, 2).map((p) => p.title)).toEqual(["مدیریت ریسک در چالش پراپ", "مقاله شماره 14 درباره بازار"]);
    expect(first.pages).toBe(2);
    expect((await publishedPosts(db, { page: 2 })).posts).toHaveLength(3);
    expect((await publishedPosts(db, { category: "تحلیل" })).total).toBe(7);
    expect(await blogCategories(db)).toEqual(expect.arrayContaining([{ category: "آموزش", count: 8 }, { category: "تحلیل", count: 7 }]));

    const risk = (await postBySlug(db, "مدیریت-ریسک-در-چالش"))!;
    const related = await relatedPosts(db, risk, 3);
    expect(related.map((p) => p.title)).toEqual(["مقاله شماره 5 درباره بازار", "مقاله شماره 13 درباره بازار", "مقاله شماره 11 درباره بازار"]);
    expect(related.every((p) => p.id !== risk.id)).toBe(true);
    expect((await sitemapPosts(db)).length).toBe(15);
  });

  it("keeps the pictures articles use when unused uploads are cleared", async () => {
    const pic = (name: string) => recordMedia(db, { kind: "image", mimeType: "image/webp", size: 10, name, storageKey: "a".repeat(32), uploadedBy: admin.id });
    const cover = await pic("cover");
    const inline = await pic("inline");
    const unused = await pic("unused");
    const post = await savePost(db, admin.id, null, input({ title: "مقاله با تصویر", coverMediaId: cover.id, coverAlt: "تصویر", body: `متن\n![نمودار](/api/media?id=${inline.id})` }));
    await dropUnusedMedia(db, new Date(Date.now() + 2 * 86_400_000));
    const left = (await db.select({ id: media.id }).from(media)).map((m) => m.id);
    expect(left).toEqual(expect.arrayContaining([cover.id, inline.id]));
    expect(left).not.toContain(unused.id);
    await expect(savePost(db, admin.id, post.id, input({ title: "مقاله با تصویر", coverMediaId: "nope" }))).rejects.toThrow("تصویر شاخص");
    await deletePost(db, admin.id, post.id);
    expect(await db.select().from(blogPosts).where(eq(blogPosts.id, post.id))).toEqual([]);
  });
});
