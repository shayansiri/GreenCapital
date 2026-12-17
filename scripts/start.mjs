#!/usr/bin/env node
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
const require = createRequire(import.meta.url);
require("@next/env").loadEnvConfig(root, false, { info: () => {}, error: console.error });
const nextBin = require.resolve("next/dist/bin/next");

const argv = process.argv.slice(2);
const flag = (...names) => {
  const i = argv.findIndex((a) => names.includes(a));
  return i >= 0 ? argv[i + 1] : undefined;
};
const PORT = Number(flag("-p", "--port") ?? process.env.PORT ?? 3000);
const HOST = flag("-H", "--hostname");
const asked = Number(process.env.WEB_CONCURRENCY);
const WORKERS = Number.isInteger(asked) && asked > 0 ? Math.min(asked, 64) : Math.max(1, os.availableParallelism());

if (WORKERS === 1) {
  const child = spawn(process.execPath, [nextBin, "start", ...argv], { stdio: "inherit", env: process.env });
  for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(sig, () => child.kill(sig));
  child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
} else {
  runCluster();
}

function runCluster() {
  const base = Number(process.env.WORKER_PORT ?? PORT + 1);
  const shared = (process.env.CLUSTER_NODE_URL ?? "").trim().replace(/\/+$/, "");
  let reachHost = "127.0.0.1";
  if (shared) {
    try {
      reachHost = new URL(shared).hostname;
    } catch {
      fatal("CLUSTER_NODE_URL must look like http://10.0.0.11:3000");
    }
  }
  const bindHost = shared ? "0.0.0.0" : "127.0.0.1";
  const secret = process.env.CLUSTER_SECRET || (shared ? fatal("CLUSTER_SECRET is required with CLUSTER_NODE_URL") : randomBytes(24).toString("base64url"));
  const idBase = process.env.CLUSTER_NODE_ID?.trim() || os.hostname();

  const workers = Array.from({ length: WORKERS }, (_, i) => ({ n: i + 1, port: base + i, nodeId: "", child: null, healthy: false, leader: false, conns: 0, restarts: 0, startedAt: 0, stopping: false }));
  let shuttingDown = false;
  const limits = new Map();

  const log = (msg) => console.log(`[start] ${msg}`);

  function start(w) {
    w.healthy = false;
    w.leader = false;
    w.stopping = false;
    w.startedAt = Date.now();
    w.nodeId = `${idBase}-w${w.n}-${randomBytes(2).toString("hex")}`;
    const env = {
      ...process.env,
      PORT: String(w.port),
      CLUSTER_NODE_URL: `http://${reachHost}:${w.port}`,
      CLUSTER_SECRET: secret,
      CLUSTER_NODE_ID: w.nodeId,
      GC_WORKER: String(w.n),
      GC_WORKERS: String(WORKERS),
    };
    const child = spawn(process.execPath, [nextBin, "start", "-p", String(w.port), "-H", bindHost], { env, stdio: ["ignore", "pipe", "pipe", "ipc"] });
    w.child = child;
    prefix(child.stdout, process.stdout, `[w${w.n}] `);
    prefix(child.stderr, process.stderr, `[w${w.n}] `);
    child.on("message", (m) => onMessage(child, m));
    child.on("exit", (code, signal) => {
      w.child = null;
      w.healthy = false;
      w.leader = false;
      if (shuttingDown || w.stopping) return;
      const other = workers.find((o) => o !== w && o.child?.connected && o.healthy);
      if (other) other.child.send({ t: "gc:dead", nodeId: w.nodeId });
      w.restarts = Date.now() - w.startedAt > 60_000 ? 0 : w.restarts + 1;
      const wait = Math.min(30_000, 1000 * 2 ** Math.min(w.restarts, 5));
      log(`worker ${w.n} exited (${signal ?? code}); starting it again in ${wait / 1000}s`);
      setTimeout(() => !shuttingDown && start(w), wait);
    });
  }

  function onMessage(child, m) {
    if (!m || typeof m !== "object") return;
    if (m.t === "gc:allow") {
      const now = Date.now();
      const recent = (limits.get(m.key) ?? []).filter((t) => now - t < m.windowMs);
      const ok = recent.length < m.limit;
      if (ok) recent.push(now);
      limits.set(m.key, recent);
      if (limits.size > 20_000) limits.clear();
      if (child.connected) child.send({ t: "gc:allow", id: m.id, ok });
    }
  }

  function check(w) {
    if (!w.child) return;
    const req = http.get({ host: "127.0.0.1", port: w.port, path: "/api/health", timeout: 3000 }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (body += c));
      res.on("end", () => {
        const wasHealthy = w.healthy;
        w.healthy = res.statusCode === 200;
        try {
          w.leader = JSON.parse(body).role === "leader";
        } catch {
          w.leader = false;
        }
        if (w.healthy && !wasHealthy) log(`worker ${w.n} ready on :${w.port}${w.leader ? " (trading engine)" : ""}`);
      });
    });
    req.on("timeout", () => req.destroy());
    req.on("error", () => {
      w.healthy = false;
    });
  }
  setInterval(() => workers.forEach(check), 1000).unref();

  function pick(exclude) {
    const up = workers.filter((w) => w.child && w.healthy && !w.stopping && !exclude.has(w));
    const web = up.filter((w) => !w.leader);
    const pool = web.length ? web : up.length ? up : workers.filter((w) => w.child && !w.stopping && !exclude.has(w));
    let best = null;
    for (const w of pool) if (!best || w.conns < best.conns) best = w;
    return best;
  }

  const balancer = net.createServer({ pauseOnConnect: true, noDelay: true, keepAlive: true }, (client) => {
    const tried = new Set();
    let upstream = null;
    client.on("error", () => upstream?.destroy());
    client.on("close", () => upstream?.destroy());
    const attempt = () => {
      const w = pick(tried);
      if (!w || client.destroyed) return client.destroy();
      tried.add(w);
      const up = net.connect({ port: w.port, host: "127.0.0.1", noDelay: true });
      upstream = up;
      let connected = false;
      up.once("connect", () => {
        connected = true;
        w.conns++;
        up.setKeepAlive(true, 30_000);
        client.pipe(up);
        up.pipe(client);
        client.resume();
      });
      up.on("error", () => {
        if (!connected && tried.size < workers.length) return attempt();
        client.destroy();
      });
      up.on("close", () => {
        if (!connected) return;
        w.conns--;
        client.destroy();
      });
    };
    attempt();
  });
  balancer.on("error", (e) => fatal(`cannot listen on port ${PORT}: ${e.message}`));

  log(`${WORKERS} workers on ports ${base}–${base + WORKERS - 1}, balancer on port ${PORT}`);
  start(workers[0]);
  const firstUp = setInterval(() => {
    if (!workers[0].healthy) return;
    clearInterval(firstUp);
    for (const w of workers.slice(1)) start(w);
    balancer.listen(PORT, HOST, () => log(`listening on ${HOST ?? "all interfaces"}:${PORT}`));
  }, 250);

  const stop = (w, timeoutMs = 20_000) =>
    new Promise((resolve) => {
      const child = w.child;
      if (!child) return resolve();
      w.stopping = true;
      const kill = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
      child.once("exit", () => {
        clearTimeout(kill);
        resolve();
      });
      child.kill("SIGTERM");
    });

  let rolling = false;
  process.on("SIGHUP", async () => {
    if (rolling || shuttingDown) return;
    rolling = true;
    log("restarting the workers one at a time");
    for (const w of [...workers].sort((a, b) => Number(a.leader) - Number(b.leader))) {
      await stop(w);
      if (shuttingDown) break;
      start(w);
      const until = Date.now() + 120_000;
      while (!w.healthy && Date.now() < until && !shuttingDown) await new Promise((r) => setTimeout(r, 250));
    }
    rolling = false;
    log("restart finished");
  });

  const shutdown = async (sig) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log(`${sig}: stopping`);
    balancer.close();
    await Promise.all(workers.map((w) => stop(w)));
    process.exit(0);
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

function prefix(from, to, tag) {
  let rest = "";
  from.setEncoding("utf8");
  from.on("data", (chunk) => {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop() ?? "";
    if (lines.length) to.write(lines.map((l) => tag + l).join("\n") + "\n");
  });
  from.on("end", () => rest && to.write(tag + rest + "\n"));
}

function fatal(msg) {
  console.error(`[start] ${msg}`);
  process.exit(1);
}
