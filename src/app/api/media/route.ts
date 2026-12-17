import { db } from "@/server/db";
import { getMedia } from "@/server/services/announcements";
import { mediaResponse } from "@/server/media";

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id") ?? "";
  const file = id ? await getMedia(db, id) : null;
  if (!file) return new Response("Not found", { status: 404 });
  return mediaResponse(file, req.headers.get("range"));
}
