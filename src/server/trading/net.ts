import { connect } from "node:net";
import { tradingConfig as cfg } from "./config";

type Proxied = {
  fetch: (url: string, init: RequestInit & { dispatcher: unknown }) => Promise<Response>;
  WebSocket: new (url: string, init: { dispatcher: unknown }) => WebSocket;
  dispatcher: unknown;
};
let proxied: Proxied | null = null;
let proxyAt: { host: string; port: number } | null = null;

export function proxyUrl(spec: string): URL | null {
  const text = spec.trim();
  if (!text) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`);
    return ["http:", "https:", "socks:", "socks5:"].includes(u.protocol) && u.hostname ? u : null;
  } catch {
    return null;
  }
}

function proxyAddress(u: URL): { host: string; port: number } {
  const port = Number(u.port) || (u.protocol === "https:" ? 443 : u.protocol.startsWith("socks") ? 1080 : 80);
  return { host: u.hostname.replace(/^\[|\]$/g, ""), port };
}

export function redactProxy(url: string): string {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}`;
  } catch {
    return "(invalid MARKET_PROXY)";
  }
}

function probe(host: string, port: number, timeoutMs = 3000): Promise<string | null> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const done = (problem: string | null) => {
      socket.destroy();
      resolve(problem);
    };
    socket.setTimeout(timeoutMs, () => done("no answer"));
    socket.once("connect", () => done(null));
    socket.once("error", (e: Error & { code?: string }) => done(e.code ?? e.message));
  });
}

export async function prepareMarketNetwork(): Promise<void> {
  if (!cfg.marketProxy || proxied) return;
  const url = proxyUrl(cfg.marketProxy);
  if (!url) {
    console.error(`[market] MARKET_PROXY "${cfg.marketProxy}" is not a proxy address; use for example http://127.0.0.1:10809 or socks5://127.0.0.1:10808. Connecting directly for now.`);
    return;
  }
  const shown = redactProxy(url.toString());
  try {
    const undici = await import("undici");
    const dispatcher = url.protocol.startsWith("socks")
      ? new undici.Socks5ProxyAgent(url.toString().replace(/^socks:/, "socks5:"))
      : new undici.ProxyAgent({ uri: url.toString(), proxyTunnel: true });
    proxied = { fetch: undici.fetch as unknown as Proxied["fetch"], WebSocket: undici.WebSocket as unknown as Proxied["WebSocket"], dispatcher };
    proxyAt = proxyAddress(url);
    const problem = await probe(proxyAt.host, proxyAt.port);
    if (problem) {
      console.error(
        `[market] nothing answers at MARKET_PROXY ${shown} (${problem}). Open the VPN app and put its local proxy port in MARKET_PROXY ` +
          "(the HTTP port, e.g. http://127.0.0.1:10809, or the SOCKS port as socks5://127.0.0.1:10808); prices cannot load until then.",
      );
    } else console.log(`[market] price sources are reached through the proxy ${shown}`);
  } catch (e) {
    const message = (e as Error).message;
    console.error(
      /Cannot find|Can't resolve|MODULE_NOT_FOUND/i.test(message)
        ? "[market] MARKET_PROXY needs the 'undici' package, which is not installed: run `npm install`, then start again. Connecting directly for now."
        : `[market] MARKET_PROXY could not be used (${message}); connecting directly`,
    );
  }
}

export function describeNetError(url: string, e: unknown, timeoutMs: number): string {
  const err = e as Error & { cause?: { code?: string; message?: string; address?: string; port?: number } };
  const cause = err.cause;
  if (proxyAt && cause && cause.port === proxyAt.port && (cause.address === proxyAt.host || cause.address === "127.0.0.1" || cause.address === "::1")) {
    return `MARKET_PROXY ${proxyAt.host}:${proxyAt.port} refused the connection (${cause.code ?? "error"}) — is the VPN app running, and is this its proxy port?`;
  }
  const reason = err.name === "AbortError" ? `timeout after ${timeoutMs} ms` : (cause?.code ?? cause?.message ?? err.message);
  return `${new URL(url).host}: ${reason}`;
}

export function marketFetch(url: string, init: RequestInit = {}): Promise<Response> {
  return proxied ? proxied.fetch(url, { ...init, dispatcher: proxied.dispatcher }) : fetch(url, init);
}

export function pooledMarketFetch(connections: number): (url: string, init?: RequestInit) => Promise<Response> {
  let pool: Promise<((url: string, init: RequestInit) => Promise<Response>) | null> | null = null;
  return async (url, init = {}) => {
    if (proxied) return marketFetch(url, init);
    pool ??= import("undici")
      .then((undici) => {
        const dispatcher = new undici.Agent({ connections, keepAliveTimeout: 60_000, keepAliveMaxTimeout: 10 * 60_000 });
        const pooledFetch = undici.fetch as unknown as Proxied["fetch"];
        return (u: string, i: RequestInit) => pooledFetch(u, { ...i, dispatcher });
      })
      .catch(() => null);
    const pooled = await pool;
    return pooled ? pooled(url, init) : fetch(url, init);
  };
}

export function openMarketSocket(url: string): WebSocket {
  return proxied ? new proxied.WebSocket(url, { dispatcher: proxied.dispatcher }) : new WebSocket(url);
}

const unreachable = /CONNECT_TIMEOUT|ENOTFOUND|ECONNREFUSED|ECONNRESET|EAI_AGAIN|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|socket hang up|timeout after/i;
let hinted = false;

export function reachHint(message: string): string {
  return unreachable.test(message) ? unreachableHint() : "";
}

export function unreachableHint(): string {
  if (hinted) return "";
  hinted = true;
  return cfg.marketProxy
    ? ` — the source is unreachable even through MARKET_PROXY; check that the proxy/VPN is running`
    : ` — this computer cannot reach the source directly. If you use a VPN or proxy, set MARKET_PROXY in .env (e.g. MARKET_PROXY=http://127.0.0.1:10809) or turn on the VPN's TUN/system-wide mode`;
}
