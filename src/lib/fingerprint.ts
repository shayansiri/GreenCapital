import type { DeviceProfile } from "./device-profile";
import { parseUserAgent } from "./device";

export function hash53(str: string, seed: number) {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
}

const hash = (parts: unknown[]) => {
  const text = parts.map((p) => (Array.isArray(p) ? p.join(",") : String(p ?? ""))).join("|");
  return hash53(text, 1) + hash53(text, 2);
};

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([p, new Promise<T>((r) => setTimeout(() => r(fallback), ms))]).catch(() => fallback);
}

const FONTS = [
  "Arial", "Arial Black", "Bahnschrift", "Calibri", "Cambria", "Candara", "Comic Sans MS", "Consolas", "Constantia", "Corbel",
  "Courier New", "Ebrima", "Franklin Gothic Medium", "Gabriola", "Gadugi", "Georgia", "Impact", "Lucida Console", "Lucida Sans Unicode",
  "Malgun Gothic", "Microsoft Sans Serif", "MS Gothic", "Palatino Linotype", "Segoe Print", "Segoe Script", "Segoe UI", "Segoe UI Emoji",
  "SimSun", "Sylfaen", "Tahoma", "Times New Roman", "Trebuchet MS", "Verdana", "Yu Gothic",
  "Helvetica Neue", "Menlo", "Monaco", "Avenir", "Futura", "Geneva", "Gill Sans", "Optima", "Baskerville", "Didot", "Geeza Pro", "Apple Color Emoji",
  "DejaVu Sans", "Liberation Sans", "Ubuntu", "Noto Sans", "Cantarell", "Droid Sans", "Roboto", "Noto Color Emoji",
  "B Nazanin", "B Mitra", "B Titr", "B Lotus", "B Yekan", "B Zar", "B Koodak", "IRANSans", "IRANSansWeb", "IRANYekan", "Vazir", "Sahel", "Shabnam", "Samim", "Tanha", "Yekan", "Nazanin",
];

function installedFonts(): string[] {
  const c = document.createElement("canvas").getContext("2d");
  if (!c) return [];
  const sample = "mmmmmmmmmmlli1WwQ@#ابپتثجچ۱۲۳";
  const bases = ["monospace", "serif", "sans-serif"];
  const width = (family: string) => {
    c.font = `72px ${family}`;
    return c.measureText(sample).width;
  };
  const base = bases.map(width);
  return FONTS.filter((f) => bases.some((b, i) => width(`'${f}', ${b}`) !== base[i]));
}

function webgl(): { gpu?: string; params?: string } {
  try {
    const gl = (document.createElement("canvas").getContext("webgl") ?? document.createElement("canvas").getContext("experimental-webgl")) as WebGLRenderingContext | null;
    if (!gl) return {};
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const gpu = info ? `${gl.getParameter(info.UNMASKED_VENDOR_WEBGL)} · ${gl.getParameter(info.UNMASKED_RENDERER_WEBGL)}` : `${gl.getParameter(gl.VENDOR)} · ${gl.getParameter(gl.RENDERER)}`;
    const p = (k: number) => {
      const v = gl.getParameter(k);
      return v && typeof v === "object" && "length" in v ? Array.from(v as ArrayLike<number>).join("x") : String(v);
    };
    const hp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
    const params = [
      p(gl.MAX_TEXTURE_SIZE),
      p(gl.MAX_VIEWPORT_DIMS),
      p(gl.MAX_RENDERBUFFER_SIZE),
      p(gl.MAX_VERTEX_ATTRIBS),
      p(gl.MAX_VARYING_VECTORS),
      p(gl.MAX_FRAGMENT_UNIFORM_VECTORS),
      p(gl.ALIASED_LINE_WIDTH_RANGE),
      hp ? `${hp.rangeMin}/${hp.rangeMax}/${hp.precision}` : "",
      (gl.getSupportedExtensions() ?? []).length,
    ].join(";");
    return { gpu, params };
  } catch {
    return {};
  }
}

function canvasHash(): string | undefined {
  try {
    const c = document.createElement("canvas");
    c.width = 240;
    c.height = 60;
    const ctx = c.getContext("2d");
    if (!ctx) return undefined;
    const g = ctx.createLinearGradient(0, 0, 240, 0);
    g.addColorStop(0, "#0b7f48");
    g.addColorStop(1, "#e2be62");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 240, 60);
    ctx.textBaseline = "alphabetic";
    ctx.font = "18px Arial";
    ctx.fillStyle = "#069";
    ctx.fillText("Green Capital ✓ گرین 😀", 4, 24);
    ctx.font = "italic 14px serif";
    ctx.fillStyle = "rgba(255, 80, 0, 0.6)";
    ctx.fillText("Cwm fjordbank glyphs vext quiz ۱۲۳", 6, 48);
    ctx.globalCompositeOperation = "multiply";
    ctx.beginPath();
    ctx.arc(200, 30, 22, 0, Math.PI * 2);
    ctx.fillStyle = "#f2f";
    ctx.fill();
    return hash53(c.toDataURL(), 7);
  } catch {
    return undefined;
  }
}

async function audioHash(): Promise<string | undefined> {
  try {
    const AC = window.OfflineAudioContext ?? (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
    if (!AC) return undefined;
    const ctx = new AC(1, 5000, 44100);
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.value = 10000;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -50;
    comp.knee.value = 40;
    comp.ratio.value = 12;
    comp.attack.value = 0;
    comp.release.value = 0.25;
    osc.connect(comp);
    comp.connect(ctx.destination);
    osc.start(0);
    const buf = await ctx.startRendering();
    const data = buf.getChannelData(0);
    let sum = 0;
    for (let i = 4500; i < 5000; i++) sum += Math.abs(data[i]);
    return sum.toFixed(8);
  } catch {
    return undefined;
  }
}

function mathHash() {
  const m = Math;
  return hash53([m.tan(-1e300), m.acos(0.123124234234234), m.asinh(1), m.atanh(0.5), m.cbrt(100), m.cosh(10), m.expm1(1), m.log1p(10), m.sinh(1), m.tanh(1), m.pow(Math.PI, -100)].join(","), 3);
}

async function voices(): Promise<number | undefined> {
  const s = window.speechSynthesis;
  if (!s) return undefined;
  if (s.getVoices().length) return s.getVoices().length;
  return withTimeout(
    new Promise<number>((resolve) => s.addEventListener("voiceschanged", () => resolve(s.getVoices().length), { once: true })),
    400,
    s.getVoices().length,
  );
}

type UAData = {
  getHighEntropyValues(hints: string[]): Promise<Record<string, unknown>>;
};

async function clientHints(): Promise<{ os?: string; model?: string; arch?: string; browser?: string }> {
  const ua = (navigator as Navigator & { userAgentData?: UAData }).userAgentData;
  if (!ua) return {};
  const v = await withTimeout(ua.getHighEntropyValues(["platform", "platformVersion", "architecture", "bitness", "model", "fullVersionList"]), 500, {} as Record<string, unknown>);
  const brands = (v.fullVersionList as { brand: string; version: string }[] | undefined)?.filter((b) => !/Not.?A.?Brand|Chromium/i.test(b.brand)) ?? [];
  return {
    os: [v.platform, v.platformVersion].filter(Boolean).join(" ") || undefined,
    model: (v.model as string) || undefined,
    arch: [v.architecture, v.bitness ? `${v.bitness}-bit` : ""].filter(Boolean).join(" ") || undefined,
    browser: brands.length ? `${brands[0].brand} ${brands[0].version}` : undefined,
  };
}

type BatteryManager = { charging: boolean; level: number };

async function hasBattery(): Promise<true | undefined> {
  const n = navigator as Navigator & { getBattery?: () => Promise<BatteryManager> };
  if (typeof n.getBattery !== "function") return undefined;
  const b = await withTimeout(n.getBattery(), 500, null);
  return b && (!b.charging || b.level < 1) ? true : undefined;
}

export type Fingerprint = { fingerprint: string; hardware: string; profile: DeviceProfile };

export async function collectFingerprint(): Promise<Fingerprint> {
  const n = navigator as Navigator & { deviceMemory?: number };
  const [audio, voiceCount, hints, battery] = await Promise.all([withTimeout(audioHash(), 800, undefined), voices(), clientHints(), hasBattery()]);
  const gl = webgl();
  const ua = parseUserAgent(n.userAgent);
  const media = (q: string) => window.matchMedia?.(q).matches ?? false;
  const profile: DeviceProfile = {
    gpu: gl.gpu,
    webgl: gl.params,
    screen: `${screen.width}x${screen.height}, ${screen.colorDepth}bit`,
    dpr: window.devicePixelRatio,
    gamut: media("(color-gamut: rec2020)") ? "rec2020" : media("(color-gamut: p3)") ? "p3" : "srgb",
    hdr: media("(dynamic-range: high)"),
    cores: n.hardwareConcurrency,
    memory: n.deviceMemory,
    touch: n.maxTouchPoints,
    platform: n.platform,
    os: hints.os,
    model: hints.model,
    arch: hints.arch,
    browser: hints.browser ?? `${ua.browser} · ${ua.os}`,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    languages: (n.languages ?? [n.language]).join(","),
    fonts: installedFonts(),
    voices: voiceCount,
    audio,
    canvas: canvasHash(),
    math: mathHash(),
    webdriver: n.webdriver === true,
    headless: /HeadlessChrome/.test(n.userAgent),
    battery,
  };
  const size = [screen.width, screen.height].sort((a, b) => a - b).join("x");
  const hardwareParts = [profile.gpu, profile.webgl, size, screen.colorDepth, profile.cores, profile.memory, profile.touch, profile.platform, profile.timezone, profile.fonts];
  const hardware = hash(["hw", ...hardwareParts]);
  const fingerprint = hash(["fp", ...hardwareParts, ua.browser, profile.canvas, profile.audio, profile.math, profile.languages]);
  return { fingerprint, hardware, profile };
}
