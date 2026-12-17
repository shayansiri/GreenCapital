import { createHmac, timingSafeEqual } from "node:crypto";
import { paymentFetch } from "@/server/outbound";

export const VARIZA_API = "https://variza.ir/api/v1/pay";

export type VarizaLinkRequest = { amount: number; return_url: string; title: string; expires_in: "30m" | "1h" | "2h"; card_last_4?: string };
export type VarizaLink =
  | { kind: "created"; slug: string; payUrl: string; expiresAt: string }
  | { kind: "rejected"; reason: string }
  | { kind: "unknown"; reason: string };

export type VarizaConfig = {
  apiKey: string;
  fetchImpl?: (url: string, init: RequestInit) => Promise<Response>;
  sleep?: (ms: number) => Promise<unknown>;
};

const NOT_SENT = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "EHOSTUNREACH", "ENETUNREACH", "UND_ERR_CONNECT_TIMEOUT"]);

export async function varizaCreateLink(cfg: VarizaConfig, request: VarizaLinkRequest): Promise<VarizaLink> {
  const doFetch = cfg.fetchImpl ?? (await paymentFetch());
  const sleep = cfg.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  for (let attempt = 1; ; attempt++) {
    const backoff = 500 * 2 ** attempt + Math.floor(Math.random() * 250);
    let res: Response;
    try {
      res = await doFetch(VARIZA_API, {
        method: "POST",
        headers: { authorization: `Bearer ${cfg.apiKey}`, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(request),
        redirect: "manual",
        signal: AbortSignal.timeout(12_000),
      });
    } catch (e) {
      const err = e as { code?: string; cause?: { code?: string } };
      const code = err.cause?.code ?? err.code ?? "";
      if (!NOT_SENT.has(code)) return { kind: "unknown", reason: "no answer from Variza" };
      if (attempt >= 3) return { kind: "rejected", reason: `cannot reach Variza (${code})` };
      await sleep(backoff);
      continue;
    }
    if (res.status === 429) {
      const after = Number(res.headers.get("retry-after"));
      if (attempt >= 3 || after > 10) return { kind: "rejected", reason: "too many requests" };
      await sleep(after > 0 ? after * 1000 : backoff);
      continue;
    }
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (res.status >= 400 && res.status < 500 && res.status !== 408) {
      const reason = res.status === 401 || res.status === 403 ? "invalid API key" : String(data?.message ?? `HTTP ${res.status}`).slice(0, 200);
      return { kind: "rejected", reason };
    }
    const { slug, pay_url: payUrl, expires_at: expiresAt, amount } = data ?? {};
    if (res.status === 201 && typeof slug === "string" && slug && typeof payUrl === "string" && payUrl.startsWith("https://") && typeof expiresAt === "string" && !Number.isNaN(Date.parse(expiresAt)) && Number(amount) === request.amount) {
      return { kind: "created", slug, payUrl, expiresAt };
    }
    return { kind: "unknown", reason: `unexpected answer (HTTP ${res.status})` };
  }
}

export function varizaSignatureValid(rawBody: Buffer, header: string | null, secret: string): boolean {
  if (!secret || !header) return false;
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
