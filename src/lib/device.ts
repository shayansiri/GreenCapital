export type DeviceInfo = { browser: string; os: string; type: "mobile" | "tablet" | "desktop" | "unknown" };

const BROWSERS: [RegExp, string][] = [
  [/EdgA?\/([\d]+)/, "Edge"],
  [/OPR\/([\d]+)|Opera\/([\d]+)/, "Opera"],
  [/SamsungBrowser\/([\d]+)/, "Samsung Internet"],
  [/YaBrowser\/([\d]+)/, "Yandex"],
  [/Vivaldi\/([\d]+)/, "Vivaldi"],
  [/Firefox\/([\d]+)|FxiOS\/([\d]+)/, "Firefox"],
  [/CriOS\/([\d]+)/, "Chrome"],
  [/Chrome\/([\d]+)/, "Chrome"],
  [/Version\/([\d]+)[\d.]* (?:Mobile\/\S+ )?Safari\//, "Safari"],
];

function osOf(ua: string): string {
  let m: RegExpMatchArray | null;
  if ((m = ua.match(/Windows NT ([\d.]+)/))) return m[1] === "10.0" ? "Windows 10/11" : `Windows ${m[1]}`;
  if ((m = ua.match(/(?:iPhone|CPU) OS (\d+)/))) return `iOS ${m[1]}`;
  if (/iPad/.test(ua)) return "iPadOS";
  if ((m = ua.match(/Android (\d+)/))) return `Android ${m[1]}`;
  if (/Mac OS X/.test(ua)) return "macOS";
  if (/CrOS/.test(ua)) return "ChromeOS";
  if (/Linux/.test(ua)) return "Linux";
  return "نامشخص";
}

export function parseUserAgent(ua: string | null | undefined): DeviceInfo {
  if (!ua) return { browser: "نامشخص", os: "نامشخص", type: "unknown" };
  let browser = "نامشخص";
  for (const [re, name] of BROWSERS) {
    const m = ua.match(re);
    if (m) {
      const version = m.slice(1).find(Boolean);
      browser = version ? `${name} ${version}` : name;
      break;
    }
  }
  const type = /iPad|Tablet|SM-T\d|Nexus (7|9|10)/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))
    ? "tablet"
    : /Mobi|iPhone|Android/.test(ua)
      ? "mobile"
      : /Windows|Macintosh|X11|CrOS|Linux/.test(ua)
        ? "desktop"
        : "unknown";
  return { browser, os: osOf(ua), type };
}

export const DEVICE_TYPE_LABEL: Record<DeviceInfo["type"], string> = {
  mobile: "موبایل",
  tablet: "تبلت",
  desktop: "کامپیوتر",
  unknown: "نامشخص",
};

export function browserLabel(ua: string | null | undefined): string {
  const d = parseUserAgent(ua);
  return `${d.browser} · ${d.os}`;
}

export type DeviceKind = "mobile" | "tablet" | "laptop" | "computer" | "unknown";

export const DEVICE_KIND_LABEL: Record<DeviceKind, string> = {
  mobile: "موبایل",
  tablet: "تبلت",
  laptop: "لپ‌تاپ",
  computer: "لپ‌تاپ یا کامپیوتر",
  unknown: "نامشخص",
};

export function deviceKind(
  ua: string | null | undefined,
  profile?: { touch?: number; platform?: string; battery?: boolean } | null,
): DeviceKind {
  const type = parseUserAgent(ua).type;
  if (type === "mobile" || type === "tablet") return type;
  const platform = profile?.platform ?? "";
  const touch = (profile?.touch ?? 0) > 1;
  if (/iPhone|iPod/.test(platform)) return "mobile";
  if (/iPad/.test(platform) || (/^Mac/.test(platform) && touch)) return "tablet";
  if (/^Linux (arm|aarch64)/i.test(platform) && touch) return "mobile";
  if (type === "desktop" || /^(Win|Mac|Linux|X11|CrOS)/.test(platform)) return profile?.battery ? "laptop" : "computer";
  return "unknown";
}

export function deviceLabel(ua: string | null | undefined): string {
  const d = parseUserAgent(ua);
  return [d.browser, d.os, DEVICE_TYPE_LABEL[d.type]].join(" · ");
}


export const DEVICE_COOKIE = "gc_did";
export const FINGERPRINT_COOKIE = "gc_fp";
export const HARDWARE_COOKIE = "gc_hw";

export function cleanDeviceId(v: string | undefined | null): string | null {
  return v && /^[a-z0-9-]{16,64}$/i.test(v) ? v.toLowerCase() : null;
}

export function cleanFingerprint(v: string | undefined | null): string | null {
  return v && /^[a-f0-9]{16,64}$/i.test(v) ? v.toLowerCase() : null;
}

export function shortDevice(v: string | null | undefined) {
  return v ? v.replace(/-/g, "").slice(0, 8).toUpperCase() : null;
}
