import { DomainError } from "@/lib/errors";
import { connectProblem, paymentFetch, PROXY_HINT } from "@/server/outbound";

export const TETRAMINATOR_API = "https://api.tetraminator.com/v1";
export const TETRAMINATOR_PAY_PAGE = "https://pay.tetraminator.com/invoice/{pay_id}/bank";

export function tetraminatorPayPage(template: string, payId: string): string {
  return (template.trim() || TETRAMINATOR_PAY_PAGE).replaceAll("{pay_id}", encodeURIComponent(payId));
}

export function validPayPageTemplate(template: string): boolean {
  if (!template.includes("{pay_id}")) return false;
  try {
    return new URL(template.replaceAll("{pay_id}", "x")).protocol === "https:";
  } catch {
    return false;
  }
}
export const TETRAMINATOR_PAY_MINUTES = 60;
export const TETRAMINATOR_MIN_TOMAN = 50_000;
export const TETRAMINATOR_MAX_TOMAN = 10_000_000;

export type TetraminatorConfig = {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: (url: string, init: RequestInit) => Promise<Response>;
};

const base = (cfg: TetraminatorConfig) => (cfg.baseUrl?.trim() || TETRAMINATOR_API).replace(/\/+$/, "");

function errorText(status: number, during: "create" | "inquiry"): string {
  if (status === 400) return "درخواست پذیرفته نشد: مبلغ خارج از محدوده فروشگاه است یا آدرس بازگشت (callback) نامعتبر یا داخلی است";
  if (status === 401) return "کلید API فرستاده نشد";
  if (status === 403) return during === "inquiry" ? "کلید API نامعتبر است، فروشگاه غیرفعال است یا این فاکتور مال فروشگاه دیگری است" : "کلید API نامعتبر است یا فروشگاه غیرفعال است";
  if (status === 404) return "فاکتوری با این شناسه پیدا نشد";
  return `خطای HTTP ${status}`;
}

async function call(cfg: TetraminatorConfig, path: string, init: { method: "GET" | "POST"; body?: unknown }): Promise<{ status: number; json: Record<string, unknown> | null }> {
  const doFetch = cfg.fetchImpl ?? (await paymentFetch());
  let res: Response;
  try {
    res = await doFetch(`${base(cfg)}/${path}`, {
      method: init.method,
      headers: { "Content-Type": "application/json", Accept: "application/json", "X-API-KEY": cfg.apiKey },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    console.error(`[tetraminator] ${path}:`, e);
    const problem = connectProblem(e);
    throw new DomainError(
      problem
        ? `ارتباط با درگاه تترامیناتور برقرار نشد: ${problem}. ${PROXY_HINT}`
        : "ارتباط با درگاه تترامیناتور برقرار نشد؛ چند لحظه بعد دوباره امتحان کنید.",
    );
  }
  let json: Record<string, unknown> | null = null;
  try {
    json = (await res.json()) as Record<string, unknown>;
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

export type Invoice = { payId: string; url: string | null; paymentLink: string | null; miniAppLink: string | null; gatewayLink: string | null };

export async function tetraminatorCreate(cfg: TetraminatorConfig, input: { priceToman: number; callbackUrl: string; chatId?: number }): Promise<Invoice> {
  const price = Math.round(input.priceToman);
  const { status, json } = await call(cfg, "invoice/create", {
    method: "POST",
    body: { price, callback_url: input.callbackUrl, ...(input.chatId ? { chat_id: input.chatId } : {}) },
  });
  const payId = json?.pay_id;
  const link = (v: unknown) => {
    if (typeof v !== "string" || !v) return null;
    try {
      const u = new URL(v);
      return u.protocol === "https:" || u.protocol === "http:" ? v : null;
    } catch {
      return null;
    }
  };
  const url = link(json?.url) ?? link(json?.gateway_link) ?? link(json?.mini_app_link) ?? link(json?.payment_link);
  if (status !== 201 && status !== 200) {
    const detail = typeof json?.message === "string" && json.message ? ` (${json.message})` : "";
    throw new DomainError(`درگاه تترامیناتور درخواست پرداخت را نپذیرفت: ${errorText(status, "create")}${detail}.`);
  }
  if (json?.status !== true || typeof payId !== "string" || !payId || !/^[\w-]{1,100}$/.test(payId)) {
    throw new DomainError("پاسخ درگاه تترامیناتور کامل نبود (شناسه فاکتور pay_id نداشت).");
  }
  return { payId, url, paymentLink: link(json?.payment_link), miniAppLink: link(json?.mini_app_link), gatewayLink: link(json?.gateway_link) };
}

export type Inquiry =
  | { found: true; paid: boolean; paymentStatus: string; amountToman: number | null }
  | { found: false; message: string };

export async function tetraminatorInquiry(cfg: TetraminatorConfig, payId: string): Promise<Inquiry> {
  const { status, json } = await call(cfg, `payment/inquiry/${encodeURIComponent(payId)}`, { method: "GET" });
  if (status !== 200 || !json) return { found: false, message: errorText(status, "inquiry") };
  const amount = Number(json.amount);
  const paymentStatus = typeof json.payment_status === "string" ? json.payment_status : "";
  return {
    found: true,
    paid: json.status === true && paymentStatus === "paid" && json.pay_id === payId,
    paymentStatus,
    amountToman: Number.isFinite(amount) ? amount : null,
  };
}

export async function tetraminatorTest(cfg: TetraminatorConfig): Promise<{ ok: boolean; message: string }> {
  const { status } = await call(cfg, "payment/inquiry/connection-test-0", { method: "GET" });
  if (status === 404 || status === 200) return { ok: true, message: "اتصال برقرار است و کلید API پذیرفته شد." };
  return { ok: false, message: `اتصال برقرار شد اما ${errorText(status, "inquiry")}.` };
}

export function isLocalAddress(address: string): boolean {
  let host: string;
  try {
    const u = new URL(address);
    if (u.protocol !== "https:" && u.protocol !== "http:") return true;
    host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  } catch {
    return true;
  }
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host === "0.0.0.0" || host === "::1") return true;
  const ip = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
  if (!ip) return !host.includes(".");
  const [a, b] = [Number(ip[1]), Number(ip[2])];
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254);
}
