import { proxyUrl, redactProxy } from "@/server/trading/net";

type Fetch = (url: string, init: RequestInit) => Promise<Response>;
const cache = new Map<string, { spec: string; fetch: Fetch }>();

async function proxiedFetch(name: string, what: string): Promise<Fetch> {
  const spec = process.env[name]?.trim() ?? "";
  if (!spec) return fetch;
  const hit = cache.get(name);
  if (hit?.spec === spec) return hit.fetch;
  const url = proxyUrl(spec);
  if (!url) {
    console.error(`[payments] ${name} "${spec}" is not a proxy address; use for example http://127.0.0.1:10809 or socks5://127.0.0.1:10808. Connecting directly.`);
    cache.set(name, { spec, fetch });
    return fetch;
  }
  const undici = await import("undici");
  const dispatcher = url.protocol.startsWith("socks")
    ? new undici.Socks5ProxyAgent(url.toString().replace(/^socks:/, "socks5:"))
    : new undici.ProxyAgent({ uri: url.toString(), proxyTunnel: true });
  const proxied: Fetch = (u, init) => undici.fetch(u, { ...(init as object), dispatcher } as never) as unknown as Promise<Response>;
  cache.set(name, { spec, fetch: proxied });
  console.log(`[payments] ${what} go through ${name} ${redactProxy(url.toString())}`);
  return proxied;
}

export async function paymentFetch(): Promise<Fetch> {
  return proxiedFetch("PAYMENT_PROXY", "gateway and rate requests");
}

export async function cryptoFetch(): Promise<Fetch> {
  if (process.env.NOWPAYMENTS_PROXY?.trim()) return proxiedFetch("NOWPAYMENTS_PROXY", "NOWPayments requests");
  return paymentFetch();
}

export function connectProblem(e: unknown, proxyName = "PAYMENT_PROXY"): string | null {
  const err = e as { name?: string; cause?: { code?: string; message?: string } };
  const code = err.cause?.code ?? "";
  const via = process.env[proxyName]?.trim() ? `از طریق ${proxyName}` : "مستقیم";
  if (err.name === "TimeoutError" || code === "UND_ERR_CONNECT_TIMEOUT" || code === "ETIMEDOUT")
    return `اتصال ${via} به سرور در زمان مقرر برقرار نشد`;
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "نام سرور پیدا نشد (DNS)";
  if (code === "ECONNREFUSED" || code === "ECONNRESET" || code === "UND_ERR_SOCKET") return `اتصال ${via} به سرور رد یا قطع شد`;
  return null;
}

export const PROXY_HINT =
  "اگر از VPN استفاده می‌کنید، Node.js از پراکسی سیستم استفاده نمی‌کند: پراکسی محلی VPN را در PAYMENT_PROXY فایل ‎.env بگذارید (مثلاً http://127.0.0.1:10809) یا حالت TUN را در برنامه VPN روشن کنید.";

export const NOWPAYMENTS_PROXY_HINT =
  "سرور داخل ایران معمولاً مستقیم به NOWPayments نمی‌رسد: آدرس یک پراکسی خارج از ایران را در NOWPAYMENTS_PROXY فایل ‎.env بگذارید (مثلاً http://آدرس:پورت یا socks5://آدرس:پورت) و سرویس را دوباره راه‌اندازی کنید. این فقط NOWPayments را از پراکسی می‌گذراند و درگاه‌های ریالی مستقیم می‌مانند.";
