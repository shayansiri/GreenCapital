import fs from "node:fs";

const BASE = process.env.BASE ?? "http://localhost:3000";
const all = JSON.parse(fs.readFileSync(process.env.USERS, "utf8"));
const N = Math.min(all.length, Number(process.env.N ?? all.length));
const RAMP = Number(process.env.RAMP ?? 30) * 1000;
const DURATION = Number(process.env.DURATION ?? 180) * 1000;
const MIN_GAP = Number(process.env.MIN_GAP ?? 6) * 1000;
const MAX_GAP = Number(process.env.MAX_GAP ?? 20) * 1000;
const WATCH = ["EURUSD", "GBPUSD", "USDJPY", "XAUUSD", "US30", "NAS100", "USOIL", "BTCUSD", "ETHUSD"];
const CHARTS = ["EURUSD", "EURUSD", "EURUSD", "XAUUSD", "XAUUSD", "GBPUSD", "US30", "NAS100", "USDJPY", "EURJPY", "AUDUSD", "USOIL"];
const TFS = ["1m", "5m", "15m", "15m", "1h", "4h"];
const COUNT = { "1m": 10081, "5m": 2017, "15m": 673, "30m": 600, "1h": 600, "4h": 600, "1D": 600 };
const pick = (a) => a[Math.floor(Math.random() * a.length)];

const lat = {};
const errors = {};
const note = (kind, ms) => (lat[kind] ??= []).push(ms);
const fail = (kind, why) => {
  errors[kind] ??= {};
  errors[kind][why] = (errors[kind][why] ?? 0) + 1;
};
let quoteDelays = [];
let quotesSeen = 0;
let accountEvents = 0;
let streamsOpen = 0;
let maxStreamsOpen = 0;
let measuring = false;
const pct = (arr, p) => {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]);
};
const summary = (arr) => (arr?.length ? { n: arr.length, p50: pct(arr, 50), p95: pct(arr, 95), p99: pct(arr, 99), max: Math.round(arr.reduce((m, x) => (x > m ? x : m), -Infinity)) } : null);

const serverPid = Number(process.env.SERVER_PID);
const tck = 100;
let cpuSamples = [];
let busiestSamples = [];
let rssSamples = [];
let processes = 1;
let last = new Map();
let lastAt = 0;
function tree(pid) {
  const out = [pid];
  try {
    for (const t of fs.readdirSync(`/proc/${pid}/task`)) {
      for (const c of fs.readFileSync(`/proc/${pid}/task/${t}/children`, "utf8").split(" ").filter(Boolean)) out.push(...tree(Number(c)));
    }
  } catch {}
  return out;
}
function sampleServer() {
  const now = performance.now();
  const ticks = new Map();
  let rss = 0;
  for (const pid of tree(serverPid)) {
    try {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1].split(" ");
      ticks.set(pid, Number(stat[11]) + Number(stat[12]));
      rss += Number(fs.readFileSync(`/proc/${pid}/status`, "utf8").match(/VmRSS:\s+(\d+)/)?.[1] ?? 0) / 1024;
    } catch {}
  }
  if (lastAt && measuring) {
    const secs = (now - lastAt) / 1000;
    let total = 0;
    let busiest = 0;
    for (const [pid, t] of ticks) {
      const pct = ((t - (last.get(pid) ?? t)) / tck / secs) * 100;
      total += pct;
      busiest = Math.max(busiest, pct);
    }
    cpuSamples.push(total);
    busiestSamples.push(busiest);
    rssSamples.push(rss);
    processes = Math.max(processes, [...ticks.keys()].filter((p) => p !== serverPid || ticks.size === 1).length);
  }
  last = ticks;
  lastAt = now;
}
setInterval(sampleServer, 2000).unref();

async function timed(kind, url, init = {}, okStatuses = [200, 201]) {
  const t0 = performance.now();
  try {
    const res = await fetch(BASE + url, init);
    const body = await res.text();
    const ms = performance.now() - t0;
    if (measuring || kind === "page" || kind === "candles") note(kind, ms);
    if (!okStatuses.includes(res.status)) {
      let why = `HTTP ${res.status}`;
      try {
        why += ` ${JSON.parse(body).error ?? ""}`;
      } catch {}
      fail(kind, why.trim());
      return null;
    }
    return body ? JSON.parse(body.startsWith("<") ? "{}" : body) : {};
  } catch (e) {
    fail(kind, e.cause?.code ?? e.name ?? String(e));
    return null;
  }
}

class Trader {
  constructor({ token, accountId }) {
    this.cookie = `sabz_session=${token}`;
    this.acc = accountId;
    this.chart = pick(CHARTS);
    this.positions = [];
    this.headers = { Cookie: this.cookie };
    this.jsonHeaders = { Cookie: this.cookie, Origin: BASE, "Content-Type": "application/json" };
  }
  async start() {
    await timed("page", `/trade/${this.acc}`, { headers: this.headers });
    await this.loadChart("15m");
    this.openStream();
    this.loop();
  }
  async loadChart(tf) {
    await timed("candles", `/api/terminal/candles?symbol=${this.chart}&tf=${tf}&count=${COUNT[tf]}&quick=1`, { headers: this.headers });
  }
  openStream() {
    const ctrl = new AbortController();
    this.ctrl = ctrl;
    const t0 = performance.now();
    (async () => {
      let open = false;
      try {
        const res = await fetch(`${BASE}/api/terminal/stream?account=${this.acc}&symbols=${WATCH.join(",")}&chart=${this.chart}`, { headers: this.headers, signal: ctrl.signal });
        if (res.status !== 200) return fail("stream", `HTTP ${res.status}`);
        note("stream-connect", performance.now() - t0);
        open = true;
        streamsOpen++;
        maxStreamsOpen = Math.max(maxStreamsOpen, streamsOpen);
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          for (let i = buf.indexOf("\n\n"); i >= 0; i = buf.indexOf("\n\n")) {
            const block = buf.slice(0, i);
            buf = buf.slice(i + 2);
            this.onEvent(block);
          }
        }
        if (!ctrl.signal.aborted) fail("stream", "ended by server");
      } catch (e) {
        if (!ctrl.signal.aborted) fail("stream", e.cause?.code ?? e.name);
      } finally {
        if (open) streamsOpen--;
      }
    })();
  }
  onEvent(block) {
    let event = "message";
    let data = "";
    for (const line of block.split("\n")) {
      if (line.startsWith("event: ")) event = line.slice(7);
      else if (line.startsWith("data: ")) data += line.slice(6);
    }
    if (!data) return;
    if (event === "quotes") {
      const now = Date.now();
      for (const q of JSON.parse(data)) {
        quotesSeen++;
        if (measuring && Math.random() < 0.05) quoteDelays.push(now - q.time);
      }
    } else if (event === "account") {
      accountEvents++;
      this.positions = JSON.parse(data).positions.map((p) => ({ id: p.id, volume: p.volume }));
    }
  }
  loop() {
    const next = () => setTimeout(() => this.act().finally(() => !this.stopped && next()), MIN_GAP + Math.random() * (MAX_GAP - MIN_GAP));
    next();
  }
  async act() {
    const r = Math.random();
    const q = `account=${this.acc}`;
    const trade = this.chart;
    if (this.positions.length < 4 && r < 0.5) {
      const res = await timed("open", `/api/terminal/orders?${q}`, {
        method: "POST",
        headers: this.jsonHeaders,
        body: JSON.stringify({ kind: "market", symbol: trade, side: Math.random() < 0.5 ? "buy" : "sell", volume: 0.1, sl: null, tp: null }),
      });
      if (res?.account) this.positions = res.account.positions.map((p) => ({ id: p.id, volume: p.volume }));
    } else if (this.positions.length && r < 0.8) {
      const p = pick(this.positions);
      const part = Math.random() < 0.3 && p.volume >= 0.02 ? `&volume=${(Math.floor((p.volume / 2) * 100) / 100).toFixed(2)}` : "";
      const res = await timed(part ? "close-part" : "close", `/api/terminal/positions?${q}&id=${p.id}${part}`, { method: "DELETE", headers: this.jsonHeaders });
      if (res?.account) this.positions = res.account.positions.map((x) => ({ id: x.id, volume: x.volume }));
    } else if (this.positions.length && r < 0.9) {
      const p = pick(this.positions);
      await timed("trailing", `/api/terminal/positions?${q}&id=${p.id}`, {
        method: "PATCH",
        headers: this.jsonHeaders,
        body: JSON.stringify({ sl: null, tp: null, trailPips: 15 + Math.round(Math.random() * 30) }),
      });
    } else {
      this.ctrl?.abort();
      this.chart = pick(CHARTS);
      await this.loadChart(pick(TFS));
      this.openStream();
      note("switch", 0);
    }
  }
  stop() {
    this.stopped = true;
    this.ctrl?.abort();
  }
}

const traders = all.slice(0, N).map((u) => new Trader(u));
console.log(`${N} traders, ramp ${RAMP / 1000}s, then ${DURATION / 1000}s measured; actions every ${MIN_GAP / 1000}-${MAX_GAP / 1000}s`);
const started = Date.now();
await Promise.all(traders.map((t, i) => new Promise((r) => setTimeout(() => t.start().then(r, r), (i / N) * RAMP))));
console.log(`all connected after ${Math.round((Date.now() - started) / 1000)}s; streams open: ${streamsOpen}`);
measuring = true;
const q0 = quotesSeen;
const a0 = accountEvents;
const t0 = Date.now();
const progress = setInterval(() => {
  const s = (Date.now() - t0) / 1000;
  console.log(
    `  ${Math.round(s)}s: streams ${streamsOpen}, quotes/s ${Math.round((quotesSeen - q0) / s)}, cpu ${Math.round(cpuSamples.at(-1) ?? 0)}%, rss ${Math.round(rssSamples.at(-1) ?? 0)} MB, trades ${(lat.open?.length ?? 0) + (lat.close?.length ?? 0) + (lat["close-part"]?.length ?? 0)}`,
  );
}, 30_000);
await new Promise((r) => setTimeout(r, DURATION));
measuring = false;
clearInterval(progress);
const secs = (Date.now() - t0) / 1000;
for (const t of traders) t.stop();
const mock = await fetch(process.env.MOCK_STATS ?? "http://127.0.0.1:7071/stats").then((r) => r.json()).catch(() => null);
const result = {
  traders: N,
  measuredSeconds: Math.round(secs),
  streams: { maxOpen: maxStreamsOpen },
  latencyMs: Object.fromEntries(Object.entries(lat).map(([k, v]) => [k, summary(v)])),
  actionsPerSecond: Number(((["open", "close", "close-part", "trailing"].reduce((n, k) => n + (lat[k]?.length ?? 0), 0)) / secs).toFixed(1)),
  quotes: { deliveredPerSecond: Math.round((quotesSeen - q0) / secs), perTraderPerSecond: Number(((quotesSeen - q0) / secs / N).toFixed(1)), delayMs: summary(quoteDelays) },
  accountUpdatesPerSecond: Math.round((accountEvents - a0) / secs),
  errors,
  server: { processes, cpuPercent: summary(cpuSamples), busiestPercent: summary(busiestSamples), rssMB: summary(rssSamples) },
  oanda: mock,
};
console.log(JSON.stringify(result, null, 2));
fs.writeFileSync(process.env.OUT ?? "result.json", JSON.stringify(result, null, 2));
process.exit(0);
