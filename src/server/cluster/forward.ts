import "server-only";
import { timingSafeEqual } from "node:crypto";
import { clusterConfig } from "./config";
import { clusterNode } from "./node";
import { LEADER_OPS, type LeaderOp, type LeaderOps } from "./ops";

export const CLUSTER_HEADER = "x-gc-cluster";
const HOPS_HEADER = "x-gc-hops";
const waitMs = () => clusterConfig().leaseMs + 6_000;

const readBodies = new WeakMap<Request, ArrayBuffer>();

export async function readJson(req: Request): Promise<unknown> {
  const kept = readBodies.get(req);
  return kept ? JSON.parse(new TextDecoder().decode(kept)) : req.json();
}

export function fromCluster(req: Request | Headers): boolean {
  const { enabled, secret } = clusterConfig();
  const given = (req instanceof Headers ? req : req.headers).get(CLUSTER_HEADER) ?? "";
  if (!enabled || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

const busy = (text = "سرور معاملات در حال جابه‌جایی است؛ چند ثانیه بعد دوباره امتحان کنید.") =>
  Response.json({ error: text }, { status: 503, headers: { "Retry-After": "2", "Cache-Control": "no-store" } });

const HOP_HEADERS = new Set(["host", "connection", "keep-alive", "transfer-encoding", "content-length", "upgrade", "expect", "te", "trailer", "proxy-connection"]);
HOP_HEADERS.add("accept-encoding");
const NOT_SENT_IF_REFUSED = new Set(["ECONNREFUSED", "EHOSTUNREACH", "ENETUNREACH", "ENOTFOUND", "EAI_AGAIN"]);

function notSent(e: unknown): boolean {
  const code = (e as { cause?: { code?: string } })?.cause?.code;
  return Boolean(code && NOT_SENT_IF_REFUSED.has(code));
}

export async function forwardToLeader(req: Request): Promise<Response | null> {
  const hops = Number(req.headers.get(HOPS_HEADER) ?? 0);
  if (hops >= 2) return busy();
  const repeatable = req.method === "GET" || req.method === "HEAD" || Boolean(req.headers.get("idempotency-key"));
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer();
  if (body) readBodies.set(req, body);
  const url = new URL(req.url);
  const headers = new Headers();
  req.headers.forEach((v, k) => {
    if (!HOP_HEADERS.has(k)) headers.set(k, v);
  });
  if (!headers.has("x-forwarded-host") && req.headers.get("host")) headers.set("x-forwarded-host", req.headers.get("host")!);
  if (!headers.has("x-forwarded-proto")) headers.set("x-forwarded-proto", url.protocol.replace(":", ""));
  headers.set(CLUSTER_HEADER, clusterConfig().secret);
  headers.set(HOPS_HEADER, String(hops + 1));

  const deadline = performance.now() + waitMs();
  let skipTerm: number | undefined;
  for (;;) {
    const left = deadline - performance.now();
    const target = await clusterNode().leaderToForward(Math.max(0, left), skipTerm);
    if (target === "self") return null;
    if (!target) return busy();
    const watch = watchLeader(req.signal, target.term);
    try {
      const res = await fetch(`${target.nodeUrl}${url.pathname}${url.search}`, {
        method: req.method,
        headers,
        body,
        redirect: "manual",
        cache: "no-store",
        signal: watch.signal,
      });
      if (res.status === 503 && res.headers.get("x-gc-not-leader") === "1") {
        watch.done();
        skipTerm = target.term;
        await res.body?.cancel().catch(() => {});
        continue;
      }
      const out = new Headers(res.headers);
      out.delete("content-encoding");
      out.delete("content-length");
      out.delete("transfer-encoding");
      watch.answered();
      const passed = res.body?.pipeThrough(new TransformStream({ flush: () => watch.done() })) ?? null;
      if (!passed) watch.done();
      return new Response(passed, { status: res.status, statusText: res.statusText, headers: out });
    } catch (e) {
      watch.done();
      if (req.signal.aborted) return busy("درخواست لغو شد.");
      if (!repeatable && !notSent(e)) {
        return Response.json({ error: "ارتباط با سرور معاملات قطع شد؛ وضعیت معاملات را بررسی کنید و در صورت نیاز دوباره امتحان کنید." }, { status: 502 });
      }
      skipTerm = target.term;
      if (performance.now() >= deadline) return busy();
    }
  }
}

function watchLeader(outer: AbortSignal | null, term: number) {
  const ctl = new AbortController();
  const done = () => {
    clearInterval(timer);
    clearTimeout(noAnswer);
    outer?.removeEventListener("abort", abort);
  };
  const abort = () => {
    done();
    ctl.abort();
  };
  const timer = setInterval(() => {
    const node = clusterNode();
    if (node.isLeader() || (node.leader && node.leader.term !== term)) abort();
  }, 500);
  const noAnswer = setTimeout(abort, 30_000);
  outer?.addEventListener("abort", abort);
  return {
    signal: ctl.signal,
    answered: () => clearTimeout(noAnswer),
    done,
  };
}

export async function leaderCall<K extends LeaderOp>(op: K, args: Parameters<LeaderOps[K]>[0]): Promise<Awaited<ReturnType<LeaderOps[K]>>> {
  const node = clusterNode();
  const run = () => (LEADER_OPS[op] as (a: typeof args) => Promise<Awaited<ReturnType<LeaderOps[K]>>>)(args);
  if (node.isLeader()) return run();
  const deadline = performance.now() + waitMs();
  let skipTerm: number | undefined;
  for (;;) {
    const target = await node.leaderToForward(Math.max(0, deadline - performance.now()), skipTerm);
    if (target === "self") return run();
    if (!target) throw new Error("[cluster] no server is running the trading engine");
    const watch = watchLeader(null, target.term);
    try {
      const res = await fetch(`${target.nodeUrl}/api/cluster/rpc`, {
        method: "POST",
        headers: { "content-type": "application/json", [CLUSTER_HEADER]: clusterConfig().secret },
        body: JSON.stringify({ op, args }),
        cache: "no-store",
        signal: watch.signal,
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: unknown; error?: string; notLeader?: boolean };
      watch.done();
      if (res.ok && data.ok) return data.result as Awaited<ReturnType<LeaderOps[K]>>;
      if (!data.notLeader) {
        const err = new Error(data.error ?? `[cluster] ${op} failed on the leader`);
        if (res.status === 400) err.name = "DomainError";
        throw err;
      }
      skipTerm = target.term;
    } catch (e) {
      watch.done();
      if ((e as Error).name === "DomainError" || performance.now() >= deadline) throw e;
      skipTerm = target.term;
    }
  }
}
