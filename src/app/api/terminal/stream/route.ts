import { INSTRUMENT_MAP } from "@/lib/trading/instruments";
import type { Quote } from "@/lib/trading/math";
import { isDomainError } from "@/lib/errors";
import type { AccountSnapshot } from "@/server/trading/engine";
import { terminalAccess } from "@/server/trading/access";
import { fromCluster } from "@/server/cluster/forward";
import { clusterNode } from "@/server/cluster/node";
import { liveSource } from "@/server/cluster/live";
import { accountOf, fail, notLeader } from "@/server/trading/http";

const FLUSH_MS = 250;
const HEARTBEAT_MS = 15_000;
const MAX_SYMBOLS = 40;
const UNWATCH_GRACE_MS = 3_000;

export async function GET(req: Request) {
  if (fromCluster(req) && !clusterNode().isLeader()) return notLeader();
  const accountId = accountOf(req);
  const access = await terminalAccess(accountId);
  if (!access) return fail("برای دسترسی به این حساب وارد شوید.", 401);
  const src = liveSource();
  if (!src) return fail("سرور معاملات در حال جابه‌جایی است.", 503);
  let first: AccountSnapshot;
  try {
    await src.ready();
    first = await src.snapshot(accountId);
  } catch (e) {
    if (isDomainError(e) || (e as Error)?.name === "DomainError") return fail((e as Error).message);
    return fail("سرور معاملات در حال جابه‌جایی است.", 503);
  }

  const url = new URL(req.url);
  const chart = url.searchParams.get("chart") ?? "";
  const symbols = new Set(
    (url.searchParams.get("symbols") ?? "")
      .split(",")
      .filter((s) => INSTRUMENT_MAP[s])
      .slice(0, MAX_SYMBOLS),
  );
  if (INSTRUMENT_MAP[chart]) symbols.add(chart);
  for (const p of first.positions) symbols.add(p.symbol);
  for (const o of first.orders) symbols.add(o.symbol);

  const enc = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          cleanup();
        }
      };

      const pending = new Map<string, Quote>();
      let accountDirty = false;
      let rev = first.rev;
      let latest: AccountSnapshot | null = null;
      send("hello", { simulated: src.simulated, canTrade: access.canTrade, viewer: access.viewer });
      send("costs", { commissions: src.commissions() });
      send("account", first);
      const initial = [...symbols].map((s) => src.quote(s)).filter(Boolean);
      if (initial.length) send("quotes", initial);
      const bar = src.lastMinute(chart);
      if (bar) send("bar", { symbol: chart, bar });

      const important = [chart, ...first.positions.map((p) => p.symbol), ...first.orders.map((o) => o.symbol)];
      const unwatch = src.watch(
        important,
        [...symbols].filter((s) => !important.includes(s)),
      );
      const offQuote = src.onQuote((q) => {
        if (symbols.has(q.symbol)) pending.set(q.symbol, q);
      });
      const offAccount = src.subscribe(accountId, (e) => {
        if (e.type === "notice") send("notice", { level: e.level, text: e.text });
        else if (e.snapshot) latest = e.snapshot;
        else accountDirty = true;
      });
      const offCosts = src.onCosts(() => send("costs", { commissions: src.commissions() }));

      const flush = setInterval(() => {
        if (!src.current()) {
          cleanup();
          return;
        }
        if (pending.size) {
          const quotes = [...pending.values()];
          pending.clear();
          send("quotes", quotes);
          if (quotes.some((q) => q.symbol === chart)) {
            const b = src.lastMinute(chart);
            if (b) send("bar", { symbol: chart, bar: b });
          }
        }
        if (latest) {
          const snap: AccountSnapshot = latest;
          latest = null;
          if (snap.rev > rev) {
            rev = snap.rev;
            send("account", snap);
          }
        }
        if (accountDirty) {
          accountDirty = false;
          src
            .snapshot(accountId)
            .then((snap) => {
              if (snap.rev <= rev) return;
              rev = snap.rev;
              send("account", snap);
            })
            .catch(() => {});
        }
      }, FLUSH_MS);
      const heartbeat = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(enc.encode(`: ping\n\n`));
        } catch {
          cleanup();
        }
      }, HEARTBEAT_MS);

      cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(flush);
        clearInterval(heartbeat);
        offQuote();
        offAccount();
        offCosts();
        setTimeout(unwatch, UNWATCH_GRACE_MS);
        try {
          controller.close();
        } catch {
        }
      };
      req.signal.addEventListener("abort", () => cleanup());
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
