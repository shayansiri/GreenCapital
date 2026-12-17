import { createHmac, timingSafeEqual } from "node:crypto";
import { DomainError } from "@/lib/errors";
import { connectProblem, cryptoFetch, NOWPAYMENTS_PROXY_HINT } from "@/server/outbound";

export const NOWPAYMENTS_API = "https://api.nowpayments.io/v1";
export const NOWPAYMENTS_SANDBOX_API = "https://api-sandbox.nowpayments.io/v1";
export const NOWPAYMENTS_PAY_DAYS = 7;
export const NOWPAYMENTS_MAX_BODY = 64 * 1024;

export type NowPaymentsConfig = {
  apiKey: string;
  sandbox?: boolean;
  baseUrl?: string;
  fetchImpl?: (url: string, init: RequestInit) => Promise<Response>;
};

export const nowpaymentsBase = (cfg: Pick<NowPaymentsConfig, "sandbox" | "baseUrl">) => (cfg.baseUrl?.trim() || (cfg.sandbox ? NOWPAYMENTS_SANDBOX_API : NOWPAYMENTS_API)).replace(/\/+$/, "");

export const validNowId = (v: unknown): string | null => {
  const s = typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? String(v) : typeof v === "string" ? v.trim() : "";
  return /^\d{1,20}$/.test(s) ? s : null;
};

function errorText(status: number, message: string | null): string {
  if (status === 401 || status === 403) return "کلید API نامعتبر است (کلید سندباکس با حالت واقعی، یا برعکس، کار نمی‌کند)";
  if (status === 404) return "موردی با این شناسه پیدا نشد";
  if (status === 429) return "تعداد درخواست‌ها بیش از حد مجاز است؛ کمی بعد دوباره امتحان کنید";
  if (status === 400) return `درخواست پذیرفته نشد${message ? ` (${message})` : ""}`;
  return `خطای HTTP ${status}${message ? ` (${message})` : ""}`;
}

type Reply = { status: number; json: Record<string, unknown> | null };

async function call(cfg: NowPaymentsConfig, path: string, init: { method: "GET" | "POST"; body?: unknown; withKey?: boolean }): Promise<Reply> {
  const doFetch = cfg.fetchImpl ?? (await cryptoFetch());
  const headers: Record<string, string> = { Accept: "application/json" };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (init.withKey !== false) headers["x-api-key"] = cfg.apiKey;
  let res: Response;
  try {
    res = await doFetch(`${nowpaymentsBase(cfg)}/${path}`, {
      method: init.method,
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    console.error(`[nowpayments] ${path}:`, e);
    const problem = connectProblem(e, process.env.NOWPAYMENTS_PROXY?.trim() ? "NOWPAYMENTS_PROXY" : "PAYMENT_PROXY");
    throw new DomainError(
      problem
        ? `ارتباط با درگاه NOWPayments برقرار نشد: ${problem}. ${NOWPAYMENTS_PROXY_HINT}`
        : "ارتباط با درگاه NOWPayments برقرار نشد؛ چند لحظه بعد دوباره امتحان کنید.",
    );
  }
  let json: Record<string, unknown> | null = null;
  try {
    const parsed = (await res.json()) as unknown;
    json = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

const messageOf = (json: Record<string, unknown> | null) => (typeof json?.message === "string" && json.message ? json.message.slice(0, 200) : null);

function httpsLink(v: unknown): string | null {
  if (typeof v !== "string" || !v) return null;
  try {
    return new URL(v).protocol === "https:" ? v : null;
  } catch {
    return null;
  }
}

export type NowInvoice = { id: string; url: string };

export async function nowpaymentsCreateInvoice(
  cfg: NowPaymentsConfig,
  input: { priceCents: number; orderId: string; ipnUrl: string; returnUrl: string; payCurrency?: string },
): Promise<NowInvoice> {
  const { status, json } = await call(cfg, "invoice", {
    method: "POST",
    body: {
      price_amount: Math.round(input.priceCents) / 100,
      price_currency: "usd",
      order_id: input.orderId,
      order_description: `Order ${input.orderId.replace(/[^A-Za-z0-9]/g, "").slice(0, 8).toUpperCase()}`,
      ipn_callback_url: input.ipnUrl,
      success_url: input.returnUrl,
      cancel_url: input.returnUrl,
      partially_paid_url: input.returnUrl,
      ...(input.payCurrency ? { pay_currency: input.payCurrency } : {}),
    },
  });
  if (status !== 200 && status !== 201) throw new DomainError(`درگاه NOWPayments درخواست پرداخت را نپذیرفت: ${errorText(status, messageOf(json))}.`);
  const id = validNowId(json?.id);
  const url = httpsLink(json?.invoice_url);
  if (!id || !url) throw new DomainError("پاسخ درگاه NOWPayments کامل نبود (شناسه یا لینک فاکتور نداشت).");
  return { id, url };
}

export type NowPayment = {
  paymentId: string;
  status: string;
  orderId: string | null;
  invoiceId: string | null;
  priceAmount: number | null;
  priceCurrency: string | null;
  actuallyPaid: number | null;
  payCurrency: string | null;
  payinHash: string | null;
  parentPaymentId: string | null;
};

const num = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const text = (v: unknown, max = 200) => (typeof v === "string" && v ? v.slice(0, max) : typeof v === "number" ? String(v) : null);

export function parseNowPayment(json: Record<string, unknown> | null): NowPayment | null {
  if (!json) return null;
  const paymentId = validNowId(json.payment_id);
  if (!paymentId) return null;
  return {
    paymentId,
    status: typeof json.payment_status === "string" ? json.payment_status.toLowerCase() : "",
    orderId: text(json.order_id, 100),
    invoiceId: validNowId(json.invoice_id),
    priceAmount: num(json.price_amount),
    priceCurrency: typeof json.price_currency === "string" ? json.price_currency.toLowerCase() : null,
    actuallyPaid: num(json.actually_paid),
    payCurrency: typeof json.pay_currency === "string" ? json.pay_currency.toLowerCase() : null,
    payinHash: text(json.payin_hash, 200),
    parentPaymentId: validNowId(json.parent_payment_id),
  };
}

export type NowInquiry = { found: true; payment: NowPayment } | { found: false; message: string };

export async function nowpaymentsPayment(cfg: NowPaymentsConfig, paymentId: string): Promise<NowInquiry> {
  const id = validNowId(paymentId);
  if (!id) return { found: false, message: "شماره پرداخت نامعتبر است" };
  const { status, json } = await call(cfg, `payment/${id}`, { method: "GET" });
  if (status !== 200) return { found: false, message: errorText(status, messageOf(json)) };
  const payment = parseNowPayment(json);
  if (!payment) return { found: false, message: "پاسخ NOWPayments شماره پرداخت نداشت" };
  return { found: true, payment };
}

export async function nowpaymentsTest(cfg: NowPaymentsConfig): Promise<{ ok: boolean; message: string; currencies: string[] }> {
  const up = await call(cfg, "status", { method: "GET", withKey: false });
  if (up.status !== 200) return { ok: false, message: `سرویس NOWPayments پاسخ درست نداد (${errorText(up.status, messageOf(up.json))}).`, currencies: [] };
  const coins = await call(cfg, "merchant/coins", { method: "GET" });
  if (coins.status !== 200) return { ok: false, message: `اتصال برقرار شد اما ${errorText(coins.status, messageOf(coins.json))}.`, currencies: [] };
  const list = Array.isArray(coins.json?.selectedCurrencies) ? (coins.json!.selectedCurrencies as unknown[]).filter((c): c is string => typeof c === "string") : [];
  const shown = list.length ? `ارزهای فعال: ${list.slice(0, 30).join("، ")}${list.length > 30 ? ` و ${list.length - 30} ارز دیگر` : ""}` : "هنوز هیچ ارزی در Settings ← Coins فعال نشده است";
  return { ok: true, message: `اتصال برقرار است و کلید API پذیرفته شد. ${shown}.`, currencies: list };
}


function sorted(v: unknown, arraysAsObjects: boolean): unknown {
  if (Array.isArray(v)) return arraysAsObjects ? Object.fromEntries(v.map((x, i) => [String(i), sorted(x, true)])) : v.map((x) => sorted(x, false));
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v as object).sort()) out[k] = sorted((v as Record<string, unknown>)[k], arraysAsObjects);
    return out;
  }
  return v;
}

const sign = (body: unknown, secret: string, arraysAsObjects: boolean) => createHmac("sha512", secret).update(JSON.stringify(sorted(body, arraysAsObjects)), "utf8").digest("hex");

function sameHex(a: string, b: string): boolean {
  const x = Buffer.from(a.trim().toLowerCase(), "utf8");
  const y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}

function sortedRawText(text: string, arraysAsObjects: boolean): string | null {
  let i = 0;
  const ws = () => {
    while (i < text.length && " \t\r\n".includes(text[i])) i++;
  };
  const str = (): string => {
    const start = i;
    i++;
    while (i < text.length && text[i] !== '"') i += text[i] === "\\" ? 2 : 1;
    if (i >= text.length) throw new Error("bad string");
    i++;
    return text.slice(start, i);
  };
  const value = (depth: number): string => {
    if (depth > 20) throw new Error("too deep");
    ws();
    const c = text[i];
    if (c === "{") {
      i++;
      const entries: { key: string; raw: string; v: string }[] = [];
      ws();
      if (text[i] === "}") i++;
      else
        for (;;) {
          ws();
          if (text[i] !== '"') throw new Error("bad key");
          const raw = str();
          ws();
          if (text[i++] !== ":") throw new Error("bad colon");
          const v = value(depth + 1);
          entries.push({ key: JSON.parse(raw) as string, raw, v });
          ws();
          if (text[i] === ",") i++;
          else if (text[i] === "}") {
            i++;
            break;
          } else throw new Error("bad object");
        }
      entries.sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : 0));
      return "{" + entries.map((e) => e.raw + ":" + e.v).join(",") + "}";
    }
    if (c === "[") {
      i++;
      const items: string[] = [];
      ws();
      if (text[i] === "]") i++;
      else
        for (;;) {
          items.push(value(depth + 1));
          ws();
          if (text[i] === ",") i++;
          else if (text[i] === "]") {
            i++;
            break;
          } else throw new Error("bad array");
        }
      return arraysAsObjects ? "{" + items.map((v, n) => '"' + n + '":' + v).join(",") + "}" : "[" + items.join(",") + "]";
    }
    if (c === '"') return str();
    const m = /^(-?\d+(\.\d+)?([eE][+-]?\d+)?|true|false|null)/.exec(text.slice(i, i + 64));
    if (!m) throw new Error("bad value");
    i += m[0].length;
    return m[0];
  };
  try {
    const out = value(0);
    ws();
    return i === text.length ? out : null;
  } catch {
    return null;
  }
}

const hmacHex = (text: string, secret: string) => createHmac("sha512", secret).update(text, "utf8").digest("hex");

export function verifyNowpaymentsSignature(rawBody: string, signature: string | null, secret: string): { ok: true; body: Record<string, unknown> } | { ok: false } {
  if (!signature || !secret) return { ok: false };
  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return { ok: false };
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false };
  const candidates = [sign(body, secret, false), sign(body, secret, true), hmacHex(rawBody, secret)];
  for (const asObjects of [false, true]) {
    const t = sortedRawText(rawBody, asObjects);
    if (t) candidates.push(hmacHex(t, secret));
  }
  let ok = false;
  for (const c of candidates) ok = sameHex(signature, c) || ok;
  return ok ? { ok: true, body: body as Record<string, unknown> } : { ok: false };
}

export function describeRejectedNotification(rawBody: string, signature: string | null, secret: string): string {
  let sortedAlready = "?";
  let numbersAsWritten = "?";
  try {
    const parsed = JSON.parse(rawBody) as unknown;
    const raw = sortedRawText(rawBody, false);
    sortedAlready = String(raw === rawBody);
    numbersAsWritten = String(raw === JSON.stringify(sorted(parsed, false)));
  } catch {
  }
  const key = secret.length >= 8 ? `${secret.slice(0, 2)}...${secret.slice(-2)} (${secret.length} chars)` : `${secret.length} chars`;
  return `signature ${signature ? signature.length + " chars" : "missing"}, body ${Buffer.byteLength(rawBody, "utf8")} bytes, saved IPN key ${key}, body already sorted and compact: ${sortedAlready}, rewriting it changes nothing: ${numbersAsWritten}`;
}

export const nowpaymentsSign = (body: Record<string, unknown>, secret: string) => sign(body, secret, false);
