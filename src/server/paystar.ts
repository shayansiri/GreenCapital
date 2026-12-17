import { createHmac } from "node:crypto";
import { DomainError } from "@/lib/errors";
import { connectProblem, paymentFetch, PROXY_HINT } from "@/server/outbound";

export const PAYSTAR_API = "https://core.paystar.ir/api/pardakht";
export const PAYSTAR_MIN_RIAL = 5_000;

export type PayStarConfig = {
  gatewayId: string;
  signKey: string;
  apiUrl?: string;
  fetchImpl?: (url: string, init: RequestInit) => Promise<Response>;
};

const STATUS_FA: Record<string, string> = {
  "-1": "درخواست نامعتبر (خطا در پارامترهای ورودی)",
  "-2": "درگاه فعال نیست",
  "-3": "توکن تکراری است",
  "-4": "مبلغ بیشتر از سقف مجاز درگاه است",
  "-5": "شناسه ref_num معتبر نیست",
  "-6": "تراکنش قبلاً تأیید شده است",
  "-7": "پارامترهای ارسال‌شده نامعتبر است",
  "-8": "تراکنش را نمی‌توان تأیید کرد",
  "-9": "تراکنش تأیید نشد",
  "-16": "موجودی کیف پول کارمزد درگاه کافی نیست",
  "-98": "تراکنش ناموفق",
  "-99": "تراکنش ناموفق",
};
export const paystarStatusText = (status: unknown) => STATUS_FA[String(status)] ?? `کد ${String(status)}`;

const sign = (key: string, message: string) => createHmac("sha512", key).update(message, "utf8").digest("hex");

type Reply = { status?: number | string; message?: string; data?: Record<string, unknown> };

async function post(cfg: PayStarConfig, path: string, body: Record<string, unknown>): Promise<Reply> {
  const doFetch = cfg.fetchImpl ?? (await paymentFetch());
  let res: Response;
  try {
    res = await doFetch(`${(cfg.apiUrl ?? PAYSTAR_API).replace(/\/$/, "")}/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Bearer ${cfg.gatewayId}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    console.error(`[paystar] ${path}:`, e);
    const problem = connectProblem(e);
    throw new DomainError(
      problem ? `ارتباط با درگاه پی‌استار برقرار نشد: ${problem}. ${PROXY_HINT}` : "ارتباط با درگاه پی‌استار برقرار نشد؛ چند لحظه بعد دوباره امتحان کنید.",
    );
  }
  try {
    return (await res.json()) as Reply;
  } catch {
    throw new DomainError(`پاسخ درگاه پی‌استار قابل خواندن نبود (HTTP ${res.status}).`);
  }
}

export type CreateInput = {
  amountRial: number;
  orderId: string;
  callback: string;
  name?: string;
  phone?: string;
  mail?: string;
  description?: string;
};

export async function paystarCreate(cfg: PayStarConfig, input: CreateInput): Promise<{ token: string; refNum: string; url: string }> {
  const amount = Math.round(input.amountRial);
  if (amount < PAYSTAR_MIN_RIAL) throw new DomainError(`حداقل مبلغ پرداخت با پی‌استار ${PAYSTAR_MIN_RIAL} ریال است.`);
  const reply = await post(cfg, "create", {
    amount,
    order_id: input.orderId,
    callback: input.callback,
    sign: sign(cfg.signKey, `${amount}#${input.orderId}#${input.callback}`),
    ...(input.name ? { name: input.name } : {}),
    ...(input.phone ? { phone: input.phone } : {}),
    ...(input.mail ? { mail: input.mail } : {}),
    ...(input.description ? { description: input.description } : {}),
  });
  const token = reply.data?.token;
  const refNum = reply.data?.ref_num;
  if (Number(reply.status) !== 1 || typeof token !== "string" || !token) {
    throw new DomainError(`درگاه پی‌استار درخواست پرداخت را نپذیرفت: ${reply.message || paystarStatusText(reply.status)}`);
  }
  return { token, refNum: String(refNum ?? ""), url: `${(cfg.apiUrl ?? PAYSTAR_API).replace(/\/$/, "")}/payment?token=${encodeURIComponent(token)}` };
}

export type VerifyInput = { amountRial: number; refNum: string; cardNumber?: string; trackingCode?: string };
export type VerifyResult = { ok: true; alreadyVerified: boolean; priceRial: number | null; cardNumber: string | null } | { ok: false; status: string; message: string };

export async function paystarVerify(cfg: PayStarConfig, input: VerifyInput): Promise<VerifyResult> {
  const amount = Math.round(input.amountRial);
  const messages = [`${amount}#${input.refNum}`];
  if (input.cardNumber && input.trackingCode) messages.unshift(`${amount}#${input.refNum}#${input.cardNumber}#${input.trackingCode}`);
  let last: Reply = {};
  for (const message of messages) {
    last = await post(cfg, "verify", { ref_num: input.refNum, amount, sign: sign(cfg.signKey, message) });
    const status = String(last.status);
    if (status === "1") {
      const price = Number(last.data?.price);
      return { ok: true, alreadyVerified: false, priceRial: Number.isFinite(price) ? price : null, cardNumber: (last.data?.card_number as string | undefined) ?? null };
    }
    if (status === "-6") return { ok: true, alreadyVerified: true, priceRial: null, cardNumber: null };
    if (status !== "-1" && status !== "-7") break;
  }
  return { ok: false, status: String(last.status), message: last.message || paystarStatusText(last.status) };
}
