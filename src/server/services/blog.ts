import { and, desc, eq, isNotNull, lte, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "@/server/db";
import { blogPosts, media, users, type BlogStatus } from "@/server/db/schema";
import { DomainError } from "@/lib/errors";
import { BLOG_LIMITS, BLOG_PAGE_SIZE, SLUG_PATTERN, normalizeFa, slugify, splitTags } from "@/lib/blog";
import { mediaIdsIn } from "@/lib/blog-markdown";
import { mediaUrl } from "@/lib/announcements";
import { logActivity } from "./activity";

export type BlogPost = typeof blogPosts.$inferSelect;
export type PostWithAuthor = BlogPost & { authorName: string | null; coverUrl: string | null };

const withCover = <T extends { coverMediaId: string | null }>(p: T) => ({ ...p, coverUrl: p.coverMediaId ? mediaUrl(p.coverMediaId) : null });

const text = (max: number, label: string) => z.string().trim().max(max, `${label} حداکثر ${max.toLocaleString("fa-IR")} نویسه است.`);

export const postInputSchema = z.object({
  title: z.string().trim().min(3, "عنوان مقاله را بنویسید (دست‌کم ۳ نویسه).").max(BLOG_LIMITS.title, `عنوان حداکثر ${BLOG_LIMITS.title.toLocaleString("fa-IR")} نویسه است.`),
  slug: text(BLOG_LIMITS.slug, "نشانی مقاله"),
  excerpt: text(BLOG_LIMITS.excerpt, "خلاصه"),
  body: text(BLOG_LIMITS.body, "متن مقاله"),
  coverMediaId: z.string().trim().max(64).nullable(),
  coverAlt: text(BLOG_LIMITS.coverAlt, "توضیح تصویر شاخص"),
  category: text(BLOG_LIMITS.category, "دسته‌بندی"),
  tags: text(BLOG_LIMITS.tags, "برچسب‌ها"),
  focusKeyword: text(BLOG_LIMITS.focusKeyword, "کلمه کلیدی"),
  seoTitle: text(BLOG_LIMITS.seoTitle, "عنوان سئو"),
  metaDescription: text(BLOG_LIMITS.metaDescription, "توضیحات متا"),
  status: z.enum(["draft", "published"]),
  publishedAt: z.date().nullable(),
});
export type PostInput = z.input<typeof postInputSchema>;

export async function savePost(ex: Executor, adminId: string, id: string | null, raw: PostInput, now = new Date()): Promise<BlogPost> {
  const parsed = postInputSchema.safeParse(raw);
  if (!parsed.success) throw new DomainError(parsed.error.issues[0]?.message ?? "اطلاعات مقاله معتبر نیست.");
  const input = parsed.data;
  const slug = (input.slug ? slugify(input.slug) : slugify(input.title)) || "";
  if (!slug || !SLUG_PATTERN.test(slug)) throw new DomainError("نشانی مقاله فقط از حروف، عدد و خط تیره تشکیل می‌شود.");
  const [taken] = await ex
    .select({ id: blogPosts.id, title: blogPosts.title })
    .from(blogPosts)
    .where(and(eq(blogPosts.slug, slug), id ? ne(blogPosts.id, id) : undefined));
  if (taken) throw new DomainError(`نشانی «${slug}» برای مقاله «${taken.title}» استفاده شده است؛ نشانی دیگری انتخاب کنید.`);
  if (input.coverMediaId) {
    const [pic] = await ex.select({ kind: media.kind }).from(media).where(eq(media.id, input.coverMediaId));
    if (pic?.kind !== "image") throw new DomainError("تصویر شاخص پیدا نشد؛ دوباره بارگذاری کنید.");
  }
  const existing = id ? (await ex.select().from(blogPosts).where(eq(blogPosts.id, id)))[0] : null;
  if (id && !existing) throw new DomainError("مقاله پیدا نشد.");
  const publishedAt = input.status === "published" ? (input.publishedAt ?? existing?.publishedAt ?? now) : (input.publishedAt ?? existing?.publishedAt ?? null);
  const values = {
    ...input,
    slug,
    tags: splitTags(input.tags).join("، "),
    coverAlt: input.coverMediaId ? input.coverAlt : "",
    publishedAt,
    updatedAt: now,
  };
  const saved = existing
    ? (await ex.update(blogPosts).set(values).where(eq(blogPosts.id, existing.id)).returning())[0]
    : (await ex.insert(blogPosts).values({ ...values, authorId: adminId, createdAt: now }).returning())[0];
  const what = existing ? (existing.status !== saved.status ? (saved.status === "published" ? "منتشر شد" : "به پیش‌نویس برگشت") : "ویرایش شد") : saved.status === "published" ? "نوشته و منتشر شد" : "به‌صورت پیش‌نویس نوشته شد";
  await logActivity(ex, { actorId: adminId, action: "blog.saved", entityType: "blog_post", entityId: saved.id, summary: `مقاله «${saved.title}» ${what}` });
  return saved;
}

export async function deletePost(ex: Executor, adminId: string, id: string) {
  const [post] = await ex.delete(blogPosts).where(eq(blogPosts.id, id)).returning();
  if (!post) throw new DomainError("مقاله پیدا نشد.");
  await logActivity(ex, { actorId: adminId, action: "blog.deleted", entityType: "blog_post", entityId: id, summary: `مقاله «${post.title}» حذف شد` });
}

const isLive = (now: Date) => and(eq(blogPosts.status, "published" as BlogStatus), isNotNull(blogPosts.publishedAt), lte(blogPosts.publishedAt, now));

export async function listPostsForAdmin(ex: Executor) {
  return ex.select().from(blogPosts).orderBy(desc(blogPosts.updatedAt));
}

export async function getPost(ex: Executor, id: string) {
  const [row] = await ex.select().from(blogPosts).where(eq(blogPosts.id, id));
  return row ?? null;
}

export async function publishedPosts(ex: Executor, opts: { page?: number; category?: string; now?: Date } = {}) {
  const now = opts.now ?? new Date();
  const page = Math.max(1, Math.floor(opts.page ?? 1));
  const where = and(isLive(now), opts.category ? eq(blogPosts.category, opts.category) : undefined);
  const [rows, [{ n }]] = await Promise.all([
    ex
      .select({ post: blogPosts, authorName: users.name })
      .from(blogPosts)
      .leftJoin(users, eq(users.id, blogPosts.authorId))
      .where(where)
      .orderBy(desc(blogPosts.publishedAt))
      .limit(BLOG_PAGE_SIZE)
      .offset((page - 1) * BLOG_PAGE_SIZE),
    ex.select({ n: sql<number>`count(*)` }).from(blogPosts).where(where),
  ]);
  return {
    posts: rows.map((r) => withCover({ ...r.post, authorName: r.authorName })),
    page,
    pages: Math.max(1, Math.ceil(Number(n) / BLOG_PAGE_SIZE)),
    total: Number(n),
  };
}

export async function blogCategories(ex: Executor, now = new Date()) {
  const rows = await ex
    .select({ category: blogPosts.category, n: sql<number>`count(*)` })
    .from(blogPosts)
    .where(and(isLive(now), ne(blogPosts.category, "")))
    .groupBy(blogPosts.category)
    .orderBy(desc(sql`count(*)`));
  return rows.map((r) => ({ category: r.category, count: Number(r.n) }));
}

export async function postBySlug(ex: Executor, slug: string, opts: { includeDrafts?: boolean; now?: Date } = {}): Promise<PostWithAuthor | null> {
  const [row] = await ex
    .select({ post: blogPosts, authorName: users.name })
    .from(blogPosts)
    .leftJoin(users, eq(users.id, blogPosts.authorId))
    .where(and(eq(blogPosts.slug, slug), opts.includeDrafts ? undefined : isLive(opts.now ?? new Date())));
  return row ? withCover({ ...row.post, authorName: row.authorName }) : null;
}

export async function relatedPosts(ex: Executor, post: BlogPost, n = 3, now = new Date()) {
  const rows = await ex
    .select()
    .from(blogPosts)
    .where(and(isLive(now), ne(blogPosts.id, post.id)))
    .orderBy(desc(blogPosts.publishedAt))
    .limit(50);
  const tags = new Set(splitTags(post.tags).map(normalizeFa));
  const score = (p: BlogPost) => (post.category && p.category === post.category ? 2 : 0) + splitTags(p.tags).filter((t) => tags.has(normalizeFa(t))).length;
  return rows
    .map((p, i) => ({ p, s: score(p), i }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, n)
    .map(({ p }) => withCover(p));
}

export async function sitemapPosts(ex: Executor, now = new Date()) {
  return ex
    .select({ slug: blogPosts.slug, title: blogPosts.title, excerpt: blogPosts.excerpt, metaDescription: blogPosts.metaDescription, publishedAt: blogPosts.publishedAt, updatedAt: blogPosts.updatedAt, category: blogPosts.category })
    .from(blogPosts)
    .where(isLive(now))
    .orderBy(desc(blogPosts.publishedAt));
}

export async function blogMediaIds(ex: Executor): Promise<string[]> {
  const rows = await ex.select({ cover: blogPosts.coverMediaId, body: blogPosts.body }).from(blogPosts);
  return [...new Set(rows.flatMap((r) => [...(r.cover ? [r.cover] : []), ...mediaIdsIn(r.body)]))];
}
