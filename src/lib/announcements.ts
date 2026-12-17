
export type AnnouncementAudience = "everyone" | "users";
export type AnnouncementPlacement = "site" | "app" | "both";

export const MEDIA_TYPES: Record<string, "image" | "video"> = {
  "image/jpeg": "image",
  "image/png": "image",
  "image/webp": "image",
  "image/gif": "image",
  "video/mp4": "video",
  "video/webm": "video",
  "video/quicktime": "video",
};

export const MEDIA_MAX_BYTES = { image: 10 * 1024 * 1024, video: 100 * 1024 * 1024 } as const;

export const MEDIA_TYPES_FA = "تصویر (JPG، PNG، WebP، GIF) یا ویدیو (MP4، WebM، MOV)";

export type PublicAnnouncement = {
  id: string;
  title: string;
  body: string;
  media: { kind: "image" | "video"; url: string } | null;
  button: { label: string; url: string } | null;
  version: number;
};

export type AnnouncementFields = {
  title: string;
  body: string;
  buttonLabel?: string | null;
  buttonUrl?: string | null;
  startsAt?: string | null;
  endsAt?: string | null;
};

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

export function isSafeButtonUrl(url: string): boolean {
  return url === "/" || /^\/[^/\\\s][^\s]*$/.test(url) || /^https:\/\/[^\s]+$/i.test(url);
}

export function announcementError(a: AnnouncementFields): { field: string; message: string } | null {
  const title = a.title.trim();
  if (title.length < 2 || title.length > 120) return { field: "title", message: "عنوان باید ۲ تا ۱۲۰ حرف باشد." };
  if (a.body.trim().length > 4000) return { field: "body", message: "متن پیام حداکثر ۴۰۰۰ حرف است." };
  const label = a.buttonLabel?.trim() ?? "";
  const url = a.buttonUrl?.trim() ?? "";
  if (label || url) {
    if (!label || label.length > 40) return { field: "buttonLabel", message: "متن دکمه باید ۱ تا ۴۰ حرف باشد." };
    if (!isSafeButtonUrl(url)) return { field: "buttonUrl", message: "نشانی دکمه باید مثل /dashboard/new-challenge یا https://… باشد." };
  }
  for (const k of ["startsAt", "endsAt"] as const) {
    const v = a[k];
    if (v && !DAY_KEY.test(v)) return { field: k, message: "تاریخ معتبر نیست." };
  }
  if (a.startsAt && a.endsAt && a.endsAt < a.startsAt) return { field: "endsAt", message: "تاریخ پایان قبل از تاریخ شروع است." };
  return null;
}

type Showable = { isActive: boolean; placement: AnnouncementPlacement; audience: AnnouncementAudience; startsAt: string | null; endsAt: string | null };

export function announcementVisible(a: Showable, where: "site" | "app", signedIn: boolean, today: string): boolean {
  return (
    a.isActive &&
    (a.placement === "both" || a.placement === where) &&
    (a.audience === "everyone" || signedIn) &&
    (!a.startsAt || a.startsAt <= today) &&
    (!a.endsAt || a.endsAt >= today)
  );
}

export function tehranDayKey(at: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

export const mediaUrl = (id: string) => `/api/media?id=${encodeURIComponent(id)}`;
