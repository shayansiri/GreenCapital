import type { Metadata } from "next";
import { db } from "@/server/db";
import { listAnnouncements } from "@/server/services/announcements";
import { AnnouncementsAdmin } from "@/components/admin/announcements-admin";
import { mediaUrl, tehranDayKey } from "@/lib/announcements";

export const metadata: Metadata = { title: "اعلان‌ها" };

export default async function AdminAnnouncementsPage() {
  const rows = await listAnnouncements(db);
  return (
    <>
      <AnnouncementsAdmin
        title="اعلان‌ها"
        description="پیامی که هنگام باز کردن صفحه اصلی سایت یا داشبورد معامله‌گر در یک پنجره باز می‌شود، با تصویر یا ویدیو و دکمه. هر کس هر پیام را یک بار می‌بیند."
        today={tehranDayKey()}
        items={rows.map((a) => ({
          id: a.id,
          title: a.title,
          body: a.body,
          media: a.media ? { id: a.media.id, kind: a.media.kind, url: mediaUrl(a.media.id), size: a.media.size, name: a.media.name } : null,
          buttonLabel: a.buttonLabel,
          buttonUrl: a.buttonUrl,
          audience: a.audience,
          placement: a.placement,
          startsAt: a.startsAt,
          endsAt: a.endsAt,
          isActive: a.isActive,
          views: a.views,
          updatedAt: +a.updatedAt,
        }))}
      />
    </>
  );
}
