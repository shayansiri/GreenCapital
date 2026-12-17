import http from "node:http";
import { INSTRUMENTS } from "../../src/lib/trading/instruments";

const PORT = Number(process.env.PORT ?? 7071);
const TICKS = Number(process.env.TICKS ?? 8);
const LATENCY = Number(process.env.LATENCY ?? 200);

const NAMED: Record<string, string> = {
  XAUUSD: "XAU_USD", XAGUSD: "XAG_USD", USOIL: "WTICO_USD", UKOIL: "BCO_USD", US30: "US30_USD", NAS100: "NAS100_USD",
  SPX500: "SPX500_USD", GER40: "DE30_EUR", UK100: "UK100_GBP", JPN225: "JP225_USD",
};
type Px = { bid: number; digits: number; spread: number; vol: number };
const prices = new Map<string, Px>();
for (const i of INSTRUMENTS) {
  const name = NAMED[i.id] ?? (i.group === "forex" ? `${i.id.slice(0, 3)}_${i.id.slice(3)}` : null);
  if (name) prices.set(name, { bid: i.sim.price, digits: i.digits, spread: i.sim.spread, vol: i.sim.vol });
}

const stats = {
  startedAt: Date.now(),
  streamsOpened: 0,
  activeStreams: 0,
  maxActiveStreams: 0,
  streamInstruments: [] as number[],
  ticksSent: 0,
  restRequests: 0,
  candleRequests: 0,
  candleKeys: new Set<string>(),
  maxRestPerSecond: 0,
  maxNewConnectionsPerSecond: 0,
  other: 0,
};
let restThisSecond = 0;
let connectionsThisSecond = 0;
setInterval(() => {
  stats.maxRestPerSecond = Math.max(stats.maxRestPerSecond, restThisSecond);
  stats.maxNewConnectionsPerSecond = Math.max(stats.maxNewConnectionsPerSecond, connectionsThisSecond);
  restThisSecond = 0;
  connectionsThisSecond = 0;
}, 1000).unref();

function tick(name: string): string {
  const p = prices.get(name)!;
  p.bid *= 1 + (Math.random() - 0.5) * p.vol * 0.002;
  const bid = p.bid.toFixed(p.digits);
  const ask = (p.bid + p.spread).toFixed(p.digits);
  stats.ticksSent++;
  return JSON.stringify({ type: "PRICE", instrument: name, time: (Date.now() / 1000).toFixed(6), bids: [{ price: bid }], asks: [{ price: ask }] }) + "\n";
}

const GRAN_MS: Record<string, number> = { M1: 60e3, M5: 300e3, M15: 900e3, M30: 1800e3, H1: 3600e3, H4: 14400e3, D: 86400e3 };

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const path = url.pathname;
  if (path === "/stats") {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ...stats, candleKeys: stats.candleKeys.size, uptimeS: Math.round((Date.now() - stats.startedAt) / 1000) }));
    return;
  }
  const stream = /\/v3\/accounts\/[^/]+\/pricing\/stream$/.test(path);
  if (!stream && path.startsWith("/v3/")) {
    stats.restRequests++;
    restThisSecond++;
  }
  if (/^\/v3\/accounts\/[^/]+\/instruments$/.test(path)) {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ instruments: [...prices.keys()].map((name) => ({ name })) }));
    return;
  }
  if (path === "/v3/accounts") {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ accounts: [{ id: "101-004-0000000-001" }] }));
    return;
  }
  if (stream) {
    const names = (url.searchParams.get("instruments") ?? "").split(",").filter((n) => prices.has(n));
    stats.streamsOpened++;
    stats.activeStreams++;
    stats.maxActiveStreams = Math.max(stats.maxActiveStreams, stats.activeStreams);
    stats.streamInstruments.push(names.length);
    res.writeHead(200, { "Content-Type": "application/octet-stream", "Transfer-Encoding": "chunked" });
    for (const n of names) res.write(tick(n));
    const every = 20;
    const chance = (TICKS * every) / 1000;
    const timer = setInterval(() => {
      let out = "";
      for (const n of names) if (Math.random() < chance) out += tick(n);
      if (out) res.write(out);
    }, every);
    const hb = setInterval(() => res.write(JSON.stringify({ type: "HEARTBEAT", time: (Date.now() / 1000).toFixed(6) }) + "\n"), 5000);
    const end = () => {
      clearInterval(timer);
      clearInterval(hb);
      stats.activeStreams--;
    };
    req.on("close", end);
    return;
  }
  const candles = path.match(/^\/v3\/instruments\/([A-Z0-9_]+)\/candles$/);
  if (candles && prices.has(candles[1])) {
    stats.candleRequests++;
    const gran = url.searchParams.get("granularity") ?? "M15";
    const count = Math.min(5000, Number(url.searchParams.get("count") ?? 500));
    stats.candleKeys.add(`${candles[1]}:${gran}:${count}`);
    const p = prices.get(candles[1])!;
    const step = GRAN_MS[gran] ?? 900e3;
    const to = url.searchParams.get("to");
    const last = Math.floor((to ? Number(to) * 1000 : Date.now()) / step) * step;
    let c = p.bid;
    const list: { time: string; complete: boolean; volume: number; bid: Record<"o" | "h" | "l" | "c", string> }[] = [];
    for (let k = count - 1; k >= 0; k--) {
      const o = c;
      c = o * (1 + (Math.random() - 0.5) * p.vol * 0.05);
      const h = Math.max(o, c) * (1 + Math.random() * p.vol * 0.01);
      const l = Math.min(o, c) * (1 - Math.random() * p.vol * 0.01);
      const f = (x: number) => x.toFixed(p.digits);
      list.push({ time: ((last - k * step) / 1000).toFixed(6), complete: k > 0, volume: 100, bid: { o: f(o), h: f(h), l: f(l), c: f(c) } });
    }
    setTimeout(() => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ instrument: candles[1], granularity: gran, candles: list }));
    }, LATENCY);
    return;
  }
  stats.other++;
  res.statusCode = 404;
  res.end("not found");
});
server.on("connection", (socket) => {
  connectionsThisSecond++;
  if (process.env.LOG_CONNECTIONS) socket.once("data", (d) => console.log(new Date().toISOString().slice(11, 23), "new connection:", d.toString().split(" ").slice(0, 2).join(" ").slice(0, 90)));
});
server.keepAliveTimeout = 65_000;
server.listen(PORT, "127.0.0.1");
const streamHost = http.createServer((req, res) => server.emit("request", req, res));
streamHost.on("connection", () => connectionsThisSecond++);
streamHost.listen(PORT + 1, "127.0.0.1", () =>
  console.log(`mock OANDA: API on :${PORT}, stream on :${PORT + 1}, ${prices.size} instruments, ${TICKS} ticks/s each`),
);
