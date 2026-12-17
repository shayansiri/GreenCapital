import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { attachments, tickets } from "@/server/db/schema";
import { getCurrentUser } from "@/server/auth/session";
import { readStoredFile } from "@/server/storage";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const { id } = await ctx.params;
  const [row] = await db
    .select({ file: attachments, ownerId: tickets.userId })
    .from(attachments)
    .innerJoin(tickets, eq(tickets.id, attachments.ticketId))
    .where(eq(attachments.id, id))
    .limit(1);
  if (!row || (row.ownerId !== user.id && user.role !== "admin")) return new Response("Not found", { status: 404 });

  let data: Buffer;
  try {
    data = await readStoredFile(row.file.storageKey);
  } catch {
    return new Response("Not found", { status: 404 });
  }
  const isImage = row.file.mimeType.startsWith("image/");
  const headers: Record<string, string> = {
    "Content-Type": row.file.mimeType,
    "Content-Length": String(data.length),
    "Content-Disposition": `${isImage ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(row.file.fileName)}`,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store",
  };
  if (isImage) headers["Content-Security-Policy"] = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'";
  return new Response(new Uint8Array(data), { headers });
}
