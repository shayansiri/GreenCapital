import { db } from "@/server/db";
import { clientIp } from "@/server/request";
import { allow } from "@/server/rate-limit";
import { saveDeviceProfile } from "@/server/services/device-profiles";

export async function POST(req: Request) {
  const ip = await clientIp();
  if (!(await allow(`device:${ip ?? "?"}`, 30, 60 * 60 * 1000))) return new Response(null, { status: 429 });
  const text = await req.text();
  if (text.length > 12_000) return new Response(null, { status: 413 });
  let body: { fingerprint?: unknown; hardware?: unknown; profile?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    return new Response(null, { status: 400 });
  }
  const ok = await saveDeviceProfile(db, { fingerprint: body.fingerprint, hardware: body.hardware, profile: body.profile, ip });
  return new Response(null, { status: ok ? 204 : 400 });
}
