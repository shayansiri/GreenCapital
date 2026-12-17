import { db } from "@/server/db";
import { countView } from "@/server/services/announcements";
import { clientIp } from "@/server/request";
import { allow } from "@/server/rate-limit";

export async function POST(req: Request) {
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (id && (await allow(`ann-view:${id}:${(await clientIp()) ?? "?"}`, 1, 6 * 3_600_000))) await countView(db, id);
  return new Response(null, { status: 204 });
}
