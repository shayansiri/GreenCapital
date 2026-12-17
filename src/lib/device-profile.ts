export type DeviceProfile = {
  gpu?: string;
  webgl?: string;
  screen?: string;
  dpr?: number;
  gamut?: string;
  hdr?: boolean;
  cores?: number;
  memory?: number;
  touch?: number;
  platform?: string;
  os?: string;
  model?: string;
  arch?: string;
  browser?: string;
  timezone?: string;
  languages?: string;
  fonts?: string[];
  voices?: number;
  audio?: string;
  canvas?: string;
  math?: string;
  webdriver?: boolean;
  headless?: boolean;
  battery?: boolean;
};

const STRINGS = ["gpu", "webgl", "screen", "gamut", "platform", "os", "model", "arch", "browser", "timezone", "languages", "audio", "canvas", "math"] as const;
const NUMBERS = ["dpr", "cores", "memory", "touch", "voices"] as const;
const FLAGS = ["hdr", "webdriver", "headless", "battery"] as const;

export function sanitizeProfile(input: unknown): DeviceProfile | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const src = input as Record<string, unknown>;
  const out: DeviceProfile = {};
  for (const k of STRINGS) {
    const v = src[k];
    if (typeof v === "string" && v.trim()) out[k] = v.trim().slice(0, 200);
  }
  for (const k of NUMBERS) {
    const v = src[k];
    if (typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 100_000) out[k] = Math.round(v * 100) / 100;
  }
  for (const k of FLAGS) if (typeof src[k] === "boolean") out[k] = src[k] as boolean;
  if (Array.isArray(src.fonts)) {
    out.fonts = src.fonts.filter((f): f is string => typeof f === "string" && f.length > 0 && f.length <= 40).slice(0, 80);
  }
  return Object.keys(out).length ? out : null;
}

export function gpuName(gpu: string | undefined): string | undefined {
  if (!gpu) return undefined;
  const renderer = gpu.includes(" · ") ? gpu.split(" · ").slice(1).join(" · ") : gpu;
  const inner = renderer.replace(/^ANGLE \((.*)\)$/, "$1");
  const name = inner.split(",").slice(0, 2).join(",").trim();
  return name.length > 42 ? `${name.slice(0, 40)}…` : name;
}

export function profileSummary(p: DeviceProfile | null | undefined): string {
  if (!p) return "—";
  const parts = [gpuName(p.gpu), p.screen, p.cores ? `${p.cores} CPU` : null, p.memory ? `${p.memory}GB` : null, p.model || p.os || p.platform].filter(Boolean);
  return parts.join(" · ") || "—";
}
