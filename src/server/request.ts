import { cookies, headers } from "next/headers";
import { DEVICE_COOKIE, FINGERPRINT_COOKIE, HARDWARE_COOKIE, cleanDeviceId, cleanFingerprint } from "@/lib/device";

export async function clientIp(): Promise<string | null> {
  const h = await headers();
  return h.get("cf-connecting-ip") || h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null;
}

export type ClientInfo = {
  ip: string | null;
  userAgent: string | null;
  deviceId?: string | null;
  fingerprint?: string | null;
  hardwareId?: string | null;
};

export async function clientInfo(): Promise<ClientInfo> {
  const [h, jar] = await Promise.all([headers(), cookies()]);
  return {
    ip: await clientIp(),
    userAgent: h.get("user-agent")?.slice(0, 400) || null,
    deviceId: cleanDeviceId(jar.get(DEVICE_COOKIE)?.value),
    fingerprint: cleanFingerprint(jar.get(FINGERPRINT_COOKIE)?.value),
    hardwareId: cleanFingerprint(jar.get(HARDWARE_COOKIE)?.value),
  };
}

export async function siteOrigin(): Promise<string> {
  const configured = process.env.SITE_URL?.trim().replace(/\/$/, "");
  if (configured) return configured;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}
