import { getCurrentUser } from "@/server/auth/session";
import { terminalSessionAccount } from "@/server/trading/access";
import { platform } from "@/server/trading";
import { fail, json, notLeader } from "@/server/trading/http";
import { fromCluster } from "@/server/cluster/forward";
import { isLeader } from "@/server/cluster/node";
import { fromLeaderCached, NowLeader } from "@/server/cluster/shared-cache";
import { isTimeframe } from "@/lib/trading/candles";
import { INSTRUMENT_MAP } from "@/lib/trading/instruments";
import { UpstreamError } from "@/server/trading/feeds/types";

export async function GET(req: Request) {
  if (fromCluster(req) && !isLeader()) return notLeader();
  if (!(await getCurrentUser()) && !(await terminalSessionAccount())) return fail("وارد شوید.", 401);
  const url = new URL(req.url);
  const symbol = url.searchParams.get("symbol") ?? "";
  const tf = url.searchParams.get("tf");
  if (!INSTRUMENT_MAP[symbol] || !isTimeframe(tf)) return fail("نماد یا تایم‌فریم معتبر نیست.");
  if (!isLeader()) {
    try {
      const key = [symbol, tf, url.searchParams.get("count") ?? "", url.searchParams.get("quick") ?? ""].join("|");
      return await fromLeaderCached(req, key);
    } catch (e) {
      if (!(e instanceof NowLeader)) return fail("سرور معاملات در حال جابه‌جایی است.", 503);
    }
  }
  const full = platform().hub.historyCount(symbol, tf);
  const asked = Number(url.searchParams.get("count"));
  const count = asked > 0 ? Math.min(full, Math.max(50, asked)) : full;
  try {
    if (url.searchParams.get("quick") === "1") {
      const { bars, complete } = await platform().hub.historyQuick(symbol, tf, count);
      return json({ symbol, tf, bars, complete });
    }
    const bars = await platform().hub.history(symbol, tf, count);
    return json({ symbol, tf, bars, complete: true });
  } catch (e) {
    if (!(e instanceof UpstreamError) && (e as Error)?.name !== "UpstreamError") console.error("[candles]", symbol, tf, e);
    const recent = platform().hub.recentCandles(symbol, tf, count);
    if (recent.length) {
      return json({ symbol, tf, bars: recent, complete: true, note: "تاریخچه این نماد فعلاً در دسترس نیست؛ کندل‌های قیمت زنده از زمان روشن شدن سرور نمایش داده می‌شود." });
    }
    return fail("تاریخچه قیمت این نماد در دسترس نیست.", 502);
  }
}
