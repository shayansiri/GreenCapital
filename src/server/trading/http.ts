import "server-only";
import { z } from "zod";
import { DomainError, isDomainError } from "@/lib/errors";
import { sameOrigin, terminalAccess, type TerminalAccess } from "./access";
import { MAX_TP_LEVELS } from "@/lib/trading/math";
import { currentPlatform, platform } from "./index";
import { clusterEnabled } from "@/server/cluster/config";
import { isLeader } from "@/server/cluster/node";
import { forwardToLeader, fromCluster, readJson } from "@/server/cluster/forward";

export const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
export const fail = (error: string, status = 400) => json({ error }, status);

export const accountOf = (req: Request) => new URL(req.url).searchParams.get("account") ?? "";

export function idOf(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) throw new DomainError("درخواست معتبر نیست.");
  return id;
}

export const notLeader = () => Response.json({ error: "not the leader" }, { status: 503, headers: { "x-gc-not-leader": "1", "Retry-After": "1" } });

export async function onLeaderOrForward(req: Request): Promise<Response | null> {
  if (isLeader()) return null;
  if (fromCluster(req)) return notLeader();
  return forwardToLeader(req);
}

export function requestKey(req: Request): string | null {
  const key = req.headers.get("idempotency-key");
  if (!key) return null;
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(key)) throw new DomainError("درخواست معتبر نیست.");
  return key;
}

export async function forAccount(
  accountId: string,
  opts: { trade: boolean; req: Request },
  handler: (access: TerminalAccess, p: ReturnType<typeof platform>) => Promise<Response>,
): Promise<Response> {
  const forwarded = await onLeaderOrForward(opts.req);
  if (forwarded) return forwarded;
  if (opts.trade && !(await sameOrigin())) return fail("درخواست از این سایت ارسال نشده است.", 403);
  const access = await terminalAccess(accountId);
  if (!access) return fail("برای دسترسی به این حساب وارد شوید.", 401);
  if (opts.trade && !access.canTrade) return fail("شما فقط اجازه مشاهده این حساب را دارید.", 403);
  const p = clusterEnabled() ? currentPlatform() : platform();
  if (!p) return fromCluster(opts.req) ? notLeader() : fail("سرور معاملات در حال جابه‌جایی است؛ چند ثانیه بعد دوباره امتحان کنید.", 503);
  await p.ready;
  try {
    return await handler(access, p);
  } catch (e) {
    if (isDomainError(e)) return fail(e.message);
    if (e instanceof z.ZodError) return fail(e.issues[0]?.message ?? "درخواست معتبر نیست.");
    console.error("[terminal]", e);
    return fail("خطای داخلی؛ دوباره امتحان کنید.", 500);
  }
}

export async function body(req: Request): Promise<unknown> {
  try {
    return await readJson(req);
  } catch {
    throw new DomainError("درخواست معتبر نیست.");
  }
}

const price = z.number({ message: "قیمت معتبر وارد کنید." }).positive("قیمت معتبر وارد کنید.");
const optionalPrice = price.nullable().optional();
const symbol = z.string().min(3).max(12);
const volume = z.number({ message: "حجم معامله را وارد کنید." }).positive("حجم معامله را وارد کنید.");

export const orderSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("market"), symbol, side: z.enum(["buy", "sell"]), volume, sl: optionalPrice, tp: optionalPrice }),
  z.object({
    kind: z.literal("pending"),
    symbol,
    type: z.enum(["buy_limit", "sell_limit", "buy_stop", "sell_stop"]),
    volume,
    price,
    sl: optionalPrice,
    tp: optionalPrice,
  }),
]);

export const stopsSchema = z.object({
  sl: price.nullable(),
  tp: price.nullable(),
  trailPips: z.number({ message: "فاصله حد ضرر متحرک را وارد کنید." }).nullable().optional(),
  tpLevels: z
    .array(z.object({ price, volume }))
    .max(MAX_TP_LEVELS, `حداکثر ${MAX_TP_LEVELS} مرحله پیش از حد سود نهایی مجاز است.`)
    .nullable()
    .optional(),
});
export const orderEditSchema = z.object({ price, sl: price.nullable(), tp: price.nullable() });
