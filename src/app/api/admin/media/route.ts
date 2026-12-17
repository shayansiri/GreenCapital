import { db } from "@/server/db";
import { getCurrentUser } from "@/server/auth/session";
import { sameOrigin } from "@/server/trading/access";
import { saveUpload, TooLarge } from "@/server/media";
import { recordMedia } from "@/server/services/announcements";
import { isDomainError } from "@/lib/errors";
import { mediaUrl } from "@/lib/announcements";

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (user?.role !== "admin") return json({ error: "دسترسی ندارید." }, 403);
  if (!(await sameOrigin())) return json({ error: "درخواست از این سایت ارسال نشده است." }, 403);
  try {
    const saved = await saveUpload(req.body, req.headers.get("content-type") ?? "", Number(req.headers.get("content-length") ?? 0));
    const row = await recordMedia(db, { ...saved, name: new URL(req.url).searchParams.get("name") ?? "", uploadedBy: user.id });
    return json({ id: row.id, kind: row.kind, mimeType: row.mimeType, size: row.size, name: row.name, url: mediaUrl(row.id) });
  } catch (e) {
    if (isDomainError(e)) return json({ error: e.message }, e instanceof TooLarge ? 413 : 400);
    console.error("[media] upload failed", e);
    return json({ error: "بارگذاری انجام نشد؛ دوباره تلاش کنید." }, 500);
  }
}
