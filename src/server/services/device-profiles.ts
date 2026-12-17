import { eq, inArray, sql } from "drizzle-orm";
import type { Executor } from "@/server/db";
import { deviceProfiles } from "@/server/db/schema";
import { cleanFingerprint } from "@/lib/device";
import { sanitizeProfile, type DeviceProfile } from "@/lib/device-profile";

export async function saveDeviceProfile(
  ex: Executor,
  input: { fingerprint: unknown; hardware: unknown; profile: unknown; ip: string | null },
  now = new Date(),
): Promise<boolean> {
  const fingerprint = cleanFingerprint(typeof input.fingerprint === "string" ? input.fingerprint : null);
  const hardwareId = cleanFingerprint(typeof input.hardware === "string" ? input.hardware : null);
  const profile = sanitizeProfile(input.profile);
  if (!fingerprint || !profile) return false;
  if (!profile.battery) {
    const [old] = await ex.select({ profile: deviceProfiles.profile }).from(deviceProfiles).where(eq(deviceProfiles.fingerprint, fingerprint)).limit(1);
    if (old && /"battery":true/.test(old.profile)) profile.battery = true;
  }
  const json = JSON.stringify(profile);
  await ex
    .insert(deviceProfiles)
    .values({ fingerprint, hardwareId, profile: json, webdriver: profile.webdriver === true, lastIp: input.ip, firstSeenAt: now, lastSeenAt: now })
    .onConflictDoUpdate({
      target: deviceProfiles.fingerprint,
      set: {
        hardwareId,
        profile: json,
        webdriver: sql`${deviceProfiles.webdriver} or ${profile.webdriver === true ? 1 : 0}`,
        lastIp: input.ip,
        reports: sql`${deviceProfiles.reports} + 1`,
        lastSeenAt: now,
      },
    });
  return true;
}

export async function profilesOf(ex: Executor, fingerprints: string[]) {
  const out = new Map<string, { profile: DeviceProfile; hardwareId: string | null; webdriver: boolean }>();
  const list = [...new Set(fingerprints)].filter(Boolean);
  if (!list.length) return out;
  const rows = await ex.select().from(deviceProfiles).where(inArray(deviceProfiles.fingerprint, list));
  for (const r of rows) {
    try {
      out.set(r.fingerprint, { profile: JSON.parse(r.profile) as DeviceProfile, hardwareId: r.hardwareId, webdriver: r.webdriver });
    } catch {
    }
  }
  return out;
}
