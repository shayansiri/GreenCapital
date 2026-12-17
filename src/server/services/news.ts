import { and, asc, between, eq, ne } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "@/server/db";
import { newsEvents } from "@/server/db/schema";
import { DomainError } from "@/lib/errors";
import { logActivity } from "@/server/services/activity";
import { NEWS_CURRENCIES, newsName, parseNewsTime, tehranMoment, type NewsItem } from "@/lib/news";

export const newsInputSchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "روز خبر را انتخاب کنید."),
  time: z.string().transform((t, ctx) => {
    const time = parseNewsTime(t);
    if (!time) {
      ctx.addIssue({ code: "custom", message: "ساعت خبر را به شکل ۱۶:۳۰ (به وقت تهران) بنویسید." });
      return z.NEVER;
    }
    return time;
  }),
  currency: z.enum(NEWS_CURRENCIES, { message: "ارز خبر را انتخاب کنید." }),
  title: z.string().trim().min(2, "عنوان خبر را بنویسید.").max(120, "عنوان خبر حداکثر ۱۲۰ حرف است."),
});

const toItem = (r: { id: string; at: Date; currency: string; title: string }): NewsItem => ({ id: r.id, at: +r.at, currency: r.currency, title: r.title });

export async function newsBetween(ex: Executor, from: number, to: number): Promise<NewsItem[]> {
  const rows = await ex
    .select({ id: newsEvents.id, at: newsEvents.at, currency: newsEvents.currency, title: newsEvents.title })
    .from(newsEvents)
    .where(between(newsEvents.at, new Date(from), new Date(to)))
    .orderBy(asc(newsEvents.at), asc(newsEvents.currency));
  return rows.map(toItem);
}

export async function saveNews(ex: Executor, actorId: string, raw: unknown, id: string | null = null): Promise<NewsItem> {
  const parsed = newsInputSchema.safeParse(raw);
  if (!parsed.success) throw new DomainError(parsed.error.issues[0]?.message ?? "اطلاعات خبر معتبر نیست.");
  const { day, time, currency, title } = parsed.data;
  const at = new Date(tehranMoment(day, time));
  const [same] = await ex
    .select({ id: newsEvents.id })
    .from(newsEvents)
    .where(and(eq(newsEvents.at, at), eq(newsEvents.currency, currency), eq(newsEvents.title, title), id ? ne(newsEvents.id, id) : undefined))
    .limit(1);
  if (same) throw new DomainError("همین خبر با همین ساعت و ارز قبلاً ثبت شده است.");
  let item: NewsItem;
  if (id) {
    const [row] = await ex.update(newsEvents).set({ at, currency, title }).where(eq(newsEvents.id, id)).returning();
    if (!row) throw new DomainError("این خبر پیدا نشد؛ شاید حذف شده باشد.");
    item = toItem(row);
  } else {
    const [row] = await ex.insert(newsEvents).values({ at, currency, title, createdBy: actorId }).returning();
    item = toItem(row);
  }
  await logActivity(ex, { actorId, action: id ? "news.updated" : "news.created", entityType: "news", entityId: item.id, summary: `${id ? "ویرایش" : "ثبت"} ${newsName(item)}` });
  return item;
}

export async function deleteNews(ex: Executor, actorId: string, id: string) {
  const [row] = await ex.delete(newsEvents).where(eq(newsEvents.id, id)).returning();
  if (!row) throw new DomainError("این خبر پیدا نشد؛ شاید قبلاً حذف شده باشد.");
  await logActivity(ex, { actorId, action: "news.deleted", entityType: "news", entityId: id, summary: `حذف ${newsName(toItem(row))}` });
}
