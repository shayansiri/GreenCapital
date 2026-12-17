import { and, desc, eq, inArray, isNotNull, lt, notInArray, sql } from "drizzle-orm";
import type { Executor } from "@/server/db";
import { announcements, media, type Announcement, type Media } from "@/server/db/schema";
import { DomainError } from "@/lib/errors";
import {
  announcementError,
  announcementVisible,
  mediaUrl,
  tehranDayKey,
  type AnnouncementAudience,
  type AnnouncementPlacement,
  type PublicAnnouncement,
} from "@/lib/announcements";
import { removeStoredMedia } from "@/server/media";
import { blogMediaIds } from "./blog";
import { logActivity } from "./activity";


export type AnnouncementWithMedia = Announcement & { media: Pick<Media, "id" | "kind" | "mimeType" | "size" | "name"> | null };

export type AnnouncementInput = {
  id?: string | null;
  title: string;
  body: string;
  mediaId?: string | null;
  buttonLabel?: string | null;
  buttonUrl?: string | null;
  audience: AnnouncementAudience;
  placement: AnnouncementPlacement;
  startsAt?: string | null;
  endsAt?: string | null;
  isActive: boolean;
  showAgain?: boolean;
};

export class AnnouncementFieldError extends DomainError {
  constructor(
    message: string,
    readonly field: string,
  ) {
    super(message);
  }
}

const AUDIENCES: AnnouncementAudience[] = ["everyone", "users"];
const PLACEMENTS: AnnouncementPlacement[] = ["site", "app", "both"];
const PLACE_FA: Record<AnnouncementPlacement, string> = { site: "صفحه اصلی", app: "داشبورد", both: "صفحه اصلی و داشبورد" };

export async function listAnnouncements(ex: Executor): Promise<AnnouncementWithMedia[]> {
  const rows = await ex
    .select({ a: announcements, m: { id: media.id, kind: media.kind, mimeType: media.mimeType, size: media.size, name: media.name } })
    .from(announcements)
    .leftJoin(media, eq(media.id, announcements.mediaId))
    .orderBy(desc(announcements.createdAt));
  return rows.map(({ a, m }) => ({ ...a, media: m?.id ? m : null }));
}

export async function saveAnnouncement(ex: Executor, adminId: string, input: AnnouncementInput, now = new Date()): Promise<Announcement> {
  const fields = {
    title: input.title.trim(),
    body: input.body.trim(),
    buttonLabel: input.buttonLabel?.trim() || null,
    buttonUrl: input.buttonUrl?.trim() || null,
    startsAt: input.startsAt || null,
    endsAt: input.endsAt || null,
  };
  const bad = announcementError(fields);
  if (bad) throw new AnnouncementFieldError(bad.message, bad.field);
  if (!AUDIENCES.includes(input.audience)) throw new AnnouncementFieldError("مخاطب را انتخاب کنید.", "audience");
  if (!PLACEMENTS.includes(input.placement)) throw new AnnouncementFieldError("محل نمایش را انتخاب کنید.", "placement");
  if (input.mediaId) {
    const [m] = await ex.select({ id: media.id }).from(media).where(eq(media.id, input.mediaId)).limit(1);
    if (!m) throw new AnnouncementFieldError("فایل پیدا نشد؛ دوباره بارگذاری کنید.", "media");
  }
  const values = {
    ...fields,
    mediaId: input.mediaId || null,
    audience: input.audience,
    placement: input.placement,
    isActive: Boolean(input.isActive),
    updatedAt: now,
  };

  const saved = await ex.transaction(async (tx) => {
    if (input.id) {
      const [prev] = await tx.select().from(announcements).where(eq(announcements.id, input.id)).limit(1);
      if (!prev) throw new DomainError("اعلان پیدا نشد.");
      const [row] = await tx
        .update(announcements)
        .set({ ...values, version: prev.version + (input.showAgain ? 1 : 0) })
        .where(eq(announcements.id, prev.id))
        .returning();
      await logActivity(tx, {
        actorId: adminId,
        action: "announcement.updated",
        entityType: "announcement",
        entityId: row.id,
        summary: `اعلان «${row.title}» ویرایش شد${input.showAgain ? " و دوباره نمایش داده می‌شود" : ""}`,
      });
      return row;
    }
    const [row] = await tx
      .insert(announcements)
      .values({ ...values, createdBy: adminId, createdAt: now })
      .returning();
    await logActivity(tx, {
      actorId: adminId,
      action: "announcement.created",
      entityType: "announcement",
      entityId: row.id,
      summary: `اعلان «${row.title}» برای ${PLACE_FA[row.placement]} ساخته شد`,
    });
    return row;
  });
  await dropUnusedMedia(ex, now);
  return saved;
}

export async function setAnnouncementActive(ex: Executor, adminId: string, id: string, active: boolean) {
  const [row] = await ex.update(announcements).set({ isActive: active, updatedAt: new Date() }).where(eq(announcements.id, id)).returning();
  if (!row) throw new DomainError("اعلان پیدا نشد.");
  await logActivity(ex, {
    actorId: adminId,
    action: active ? "announcement.enabled" : "announcement.disabled",
    entityType: "announcement",
    entityId: id,
    summary: `اعلان «${row.title}» ${active ? "فعال" : "غیرفعال"} شد`,
  });
  return row;
}

export async function deleteAnnouncement(ex: Executor, adminId: string, id: string) {
  const [row] = await ex.delete(announcements).where(eq(announcements.id, id)).returning();
  if (!row) throw new DomainError("اعلان پیدا نشد.");
  await logActivity(ex, { actorId: adminId, action: "announcement.deleted", entityType: "announcement", entityId: id, summary: `اعلان «${row.title}» حذف شد` });
  await dropUnusedMedia(ex);
  return row;
}

export async function recordMedia(ex: Executor, input: Omit<typeof media.$inferInsert, "id" | "createdAt">) {
  const name = input.name.replace(/[^\p{L}\p{N} ._-]/gu, "").trim().slice(0, 80) || input.kind;
  const [row] = await ex.insert(media).values({ ...input, name }).returning();
  return row;
}

export async function getMedia(ex: Executor, id: string) {
  const [row] = await ex.select().from(media).where(eq(media.id, id)).limit(1);
  return row ?? null;
}

export async function dropUnusedMedia(ex: Executor, now = new Date()) {
  const used = ex.select({ id: announcements.mediaId }).from(announcements).where(isNotNull(announcements.mediaId));
  const inBlog = await blogMediaIds(ex);
  const old = await ex
    .select()
    .from(media)
    .where(and(notInArray(media.id, used), inBlog.length ? notInArray(media.id, inBlog) : undefined, lt(media.createdAt, new Date(+now - 86_400_000))));
  if (!old.length) return 0;
  await ex.delete(media).where(inArray(media.id, old.map((m) => m.id)));
  await Promise.all(old.map((m) => removeStoredMedia(m.storageKey).catch(() => undefined)));
  return old.length;
}

export async function visibleAnnouncements(ex: Executor, where: "site" | "app", signedIn: boolean, now = new Date()): Promise<PublicAnnouncement[]> {
  const today = tehranDayKey(now);
  const rows = await listAnnouncements(ex);
  return rows
    .filter((a) => announcementVisible(a, where, signedIn, today))
    .map((a) => ({
      id: a.id,
      title: a.title,
      body: a.body,
      media: a.media ? { kind: a.media.kind, url: mediaUrl(a.media.id) } : null,
      button: a.buttonLabel && a.buttonUrl ? { label: a.buttonLabel, url: a.buttonUrl } : null,
      version: a.version,
    }));
}

export async function countView(ex: Executor, id: string) {
  await ex.update(announcements).set({ views: sql`${announcements.views} + 1` }).where(eq(announcements.id, id));
}
