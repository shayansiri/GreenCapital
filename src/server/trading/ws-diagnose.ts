import { lookup } from "node:dns/promises";
import { randomBytes } from "node:crypto";
import { connect } from "node:net";
import http from "node:http";
import https from "node:https";

export async function diagnoseWebSocket(url: string, timeoutMs = 8000): Promise<string> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return `"${url}" is not a valid address`;
  }
  const secure = u.protocol === "wss:" || u.protocol === "https:";
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const port = Number(u.port) || (secure ? 443 : 80);
  const seconds = Math.round(timeoutMs / 1000);
  const blocked =
    "something between this server and it blocks the connection; on a computer, a VPN in TUN or global mode often does " +
    "(turn it off or exclude .ir sites; StreamData is reached directly unless STREAMDATA_VIA_PROXY=true, and its other server is tried next)";

  try {
    await lookup(host);
  } catch (e) {
    const code = (e as { code?: string }).code ?? (e as Error).message;
    return `${host} does not resolve (${code}): check this server's DNS and internet connection (a VPN may not resolve Iranian names)`;
  }

  const tcp = await new Promise<string | null>((resolve) => {
    const socket = connect({ host, port });
    const done = (problem: string | null) => {
      socket.destroy();
      resolve(problem);
    };
    socket.setTimeout(timeoutMs, () => done("timeout"));
    socket.once("connect", () => done(null));
    socket.once("error", (e: Error & { code?: string }) => done(e.code ?? e.message));
  });
  if (tcp === "timeout") return `port ${port} of ${host} does not answer (nothing in ${seconds} s): ${blocked}`;
  if (tcp) return `port ${port} of ${host} refused the connection (${tcp}): ${blocked}`;

  const answer = await new Promise<{ status: number | null; problem: string | null }>((resolve) => {
    const req = (secure ? https : http).request({
      host,
      port,
      path: `${u.pathname}${u.search}` || "/",
      method: "GET",
      timeout: timeoutMs,
      headers: {
        Host: u.host,
        Connection: "Upgrade",
        Upgrade: "websocket",
        "Sec-WebSocket-Version": "13",
        "Sec-WebSocket-Key": randomBytes(16).toString("base64"),
      },
    });
    req.once("upgrade", (_res, socket) => {
      socket.destroy();
      resolve({ status: 101, problem: null });
    });
    req.once("response", (res) => {
      res.resume();
      resolve({ status: res.statusCode ?? null, problem: null });
    });
    req.once("timeout", () => {
      req.destroy();
      resolve({ status: null, problem: "timeout" });
    });
    req.once("error", (e: Error & { code?: string }) => resolve({ status: null, problem: e.code ?? e.message }));
    req.end();
  });

  if (answer.status === 101) return "the WebSocket handshake works when tried again: the failure was temporary (the source or the network was briefly unavailable)";
  if (answer.problem === "timeout") return `${host} accepted the connection but did not answer the WebSocket handshake in ${seconds} s: ${blocked}`;
  if (answer.problem) return `the WebSocket handshake with ${host} failed (${answer.problem})${secure ? "" : ": try the https:// address in STREAMDATA_ENDPOINTS"}`;
  const status = answer.status ?? 0;
  if (status === 401 || status === 403)
    return `${host} refused the WebSocket (HTTP ${status}): it may not accept this server's IP address (a foreign or VPN address), or the account is blocked; ask StreamData`;
  if (status === 301 || status === 302 || status === 307 || status === 308 || status === 426)
    return `${host} answered HTTP ${status} instead of a WebSocket: the address has probably moved (for example to wss://); ask StreamData for its current servers and set STREAMDATA_ENDPOINTS`;
  if (status === 404 || status === 400 || status === 410)
    return `${host} answered HTTP ${status} at ${u.pathname || "/"}: the WebSocket address has probably changed; ask StreamData for its current servers and set STREAMDATA_ENDPOINTS`;
  if (status >= 500) return `${host} answered HTTP ${status}: StreamData's server has a problem right now; it is retried automatically`;
  return `${host} answered HTTP ${status} instead of a WebSocket; ask StreamData whether the WebSocket address is still ${u.protocol}//${u.host}${u.pathname}`;
}
