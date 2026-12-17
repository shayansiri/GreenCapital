import { db } from "@/server/db";
import { getCurrentUser } from "@/server/auth/session";
import { visibleAnnouncements } from "@/server/services/announcements";

export async function GET(req: Request) {
  const where = new URL(req.url).searchParams.get("placement") === "app" ? "app" : "site";
  const user = await getCurrentUser();
  const items = await visibleAnnouncements(db, where, Boolean(user));
  return Response.json({ items }, { headers: { "Cache-Control": "private, no-store" } });
}
