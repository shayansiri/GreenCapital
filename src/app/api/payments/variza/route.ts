import { createHash } from "node:crypto";
import { db } from "@/server/db";
import { getSiteSettings } from "@/server/services/site-settings";
import { varizaKeys } from "@/server/services/variza-settings";
import { varizaSignatureValid } from "@/server/variza";
import { receiveVarizaDelivery } from "@/server/services/variza";

export const dynamic = "force-dynamic";
const MAX = 64 * 1024;

async function readBody(req: Request): Promise<Buffer | null> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = req.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX) return null;
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export async function POST(req: Request) {
  const secret = varizaKeys(await getSiteSettings(db)).secret;
  if (!secret) return new Response(null, { status: 503 });
  const raw = await readBody(req);
  if (!raw) return new Response(null, { status: 413 });
  if (!varizaSignatureValid(raw, req.headers.get("x-webhook-signature"), secret)) return new Response(null, { status: 401 });
  const id = req.headers.get("x-delivery-id")?.slice(0, 200) || createHash("sha256").update(raw).digest("hex");
  try {
    await receiveVarizaDelivery(db, id, raw.toString("utf8"));
  } catch {
    console.error(`[variza] could not store delivery ${id}`);
    return new Response(null, { status: 500 });
  }
  return Response.json({ ok: true });
}
