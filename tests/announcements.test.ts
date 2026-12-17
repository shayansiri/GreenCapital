import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { announcements, media, users } from "@/server/db/schema";
import {
  countView,
  deleteAnnouncement,
  dropUnusedMedia,
  listAnnouncements,
  recordMedia,
  saveAnnouncement,
  setAnnouncementActive,
  visibleAnnouncements,
  type AnnouncementInput,
} from "@/server/services/announcements";
import { mediaResponse, saveUpload } from "@/server/media";
import { announcementVisible, isSafeButtonUrl, tehranDayKey } from "@/lib/announcements";

let seq = 0;
async function admin() {
  seq++;
  const [u] = await db.insert(users).values({ name: `a${seq}`, email: `a${seq}@ann.test`, passwordHash: "x", role: "admin" }).returning();
  return u;
}
const base: AnnouncementInput = { title: "تخفیف ویژه", body: "۳۰٪ تخفیف", audience: "everyone", placement: "both", isActive: true };
const streamOf = (bytes: Uint8Array) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(bytes);
      c.close();
    },
  });
const now = new Date("2026-11-11T06:30:00Z");

describe("announcements", () => {
  it("check what the admin writes", async () => {
    const a = await admin();
    await expect(saveAnnouncement(db, a.id, { ...base, title: "x" })).rejects.toThrow("عنوان");
    await expect(saveAnnouncement(db, a.id, { ...base, buttonLabel: "خرید", buttonUrl: "javascript:alert(1)" })).rejects.toThrow("نشانی دکمه");
    await expect(saveAnnouncement(db, a.id, { ...base, startsAt: "2026-11-20", endsAt: "2026-11-10" })).rejects.toThrow("پایان");
    await expect(saveAnnouncement(db, a.id, { ...base, mediaId: "missing" })).rejects.toThrow("فایل");
    expect(isSafeButtonUrl("/dashboard/new-challenge")).toBe(true);
    expect(isSafeButtonUrl("https://t.me/example")).toBe(true);
    expect(isSafeButtonUrl("//evil.example")).toBe(false);
    expect(isSafeButtonUrl("http://plain.example")).toBe(false);
  });

  it("show only where, to whom and when the admin chose, newest first", async () => {
    const a = await admin();
    await saveAnnouncement(db, a.id, { ...base, title: "قدیمی سایت", placement: "site" }, new Date(+now - 60_000));
    await saveAnnouncement(db, a.id, { ...base, title: "فقط کاربران", placement: "app", audience: "users" }, now);
    await saveAnnouncement(db, a.id, { ...base, title: "آینده", startsAt: "2026-11-20" }, now);
    await saveAnnouncement(db, a.id, { ...base, title: "تمام‌شده", endsAt: "2026-11-10" }, now);
    const off = await saveAnnouncement(db, a.id, { ...base, title: "خاموش" }, now);
    await setAnnouncementActive(db, a.id, off.id, false);

    const titles = async (where: "site" | "app", signedIn: boolean) => (await visibleAnnouncements(db, where, signedIn, now)).map((x) => x.title);
    expect(await titles("site", false)).toEqual(["قدیمی سایت"]);
    expect(await titles("app", false)).toEqual([]);
    expect(await titles("app", true)).toEqual(["فقط کاربران"]);
    expect(announcementVisible({ isActive: true, placement: "both", audience: "everyone", startsAt: null, endsAt: "2026-11-11" }, "site", false, tehranDayKey(now))).toBe(true);
    expect(tehranDayKey(new Date("2026-11-11T21:00:00Z"))).toBe("2026-11-12");
  });

  it("show again only when asked, and count views", async () => {
    const a = await admin();
    const first = await saveAnnouncement(db, a.id, { ...base, title: "دوباره" }, now);
    expect(first.version).toBe(1);
    const edited = await saveAnnouncement(db, a.id, { ...base, id: first.id, title: "دوباره!" }, now);
    expect(edited.version).toBe(1);
    const again = await saveAnnouncement(db, a.id, { ...base, id: first.id, title: "دوباره!", showAgain: true }, now);
    expect(again.version).toBe(2);
    await countView(db, first.id);
    await countView(db, first.id);
    const [row] = await db.select().from(announcements).where(eq(announcements.id, first.id));
    expect(row.views).toBe(2);
    await expect(saveAnnouncement(db, a.id, { ...base, id: first.id, buttonLabel: "", buttonUrl: "/dashboard" }, now)).rejects.toThrow("متن دکمه");
    await expect(saveAnnouncement(db, a.id, { ...base, id: first.id, buttonLabel: "خرید", buttonUrl: "" }, now)).rejects.toThrow("نشانی دکمه");
  });

  it("store uploads, serve them in ranges, and drop files no message uses", async () => {
    const a = await admin();
    await expect(saveUpload(streamOf(new Uint8Array([1])), "image/svg+xml", 1)).rejects.toThrow("فقط");
    await expect(saveUpload(streamOf(new Uint8Array([1])), "image/png", 11 * 1024 * 1024)).rejects.toThrow("۱۰");
    const bytes = new Uint8Array(Array.from({ length: 1000 }, (_, i) => i % 256));
    const saved = await saveUpload(streamOf(bytes), "image/png; charset=binary", bytes.length);
    expect(saved).toMatchObject({ kind: "image", mimeType: "image/png", size: 1000 });
    const file = await recordMedia(db, { ...saved, name: "بنر <یلدا>.png", uploadedBy: a.id });
    expect(file.name).toBe("بنر یلدا.png");

    const whole = await mediaResponse(file, null);
    expect(whole.status).toBe(200);
    expect((await whole.arrayBuffer()).byteLength).toBe(1000);
    const part = await mediaResponse(file, "bytes=100-199");
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 100-199/1000");
    expect(new Uint8Array(await part.arrayBuffer())[0]).toBe(100);
    expect((await mediaResponse(file, "bytes=5000-")).status).toBe(416);

    const ann = await saveAnnouncement(db, a.id, { ...base, title: "با تصویر", mediaId: file.id }, now);
    const listed = (await listAnnouncements(db)).find((x) => x.id === ann.id)!;
    expect(listed.media).toMatchObject({ id: file.id, kind: "image" });
    expect((await visibleAnnouncements(db, "site", false, now)).find((x) => x.id === ann.id)?.media).toEqual({ kind: "image", url: `/api/media?id=${file.id}` });

    const onDisk = path.join(process.env.UPLOAD_DIR!, "media", file.storageKey);
    expect(await dropUnusedMedia(db, new Date(Date.now() + 2 * 86_400_000))).toBe(0);
    await deleteAnnouncement(db, a.id, ann.id);
    expect(existsSync(onDisk)).toBe(true);
    expect(await dropUnusedMedia(db, new Date(Date.now() + 2 * 86_400_000))).toBe(1);
    expect(existsSync(onDisk)).toBe(false);
    expect(await db.select().from(media).where(eq(media.id, file.id))).toHaveLength(0);
  });
});
