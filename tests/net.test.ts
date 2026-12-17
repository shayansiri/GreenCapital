import { createServer as createHttpServer, type Server } from "node:http";
import { createServer as createTcpServer, connect, type AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { proxyUrl, redactProxy } from "@/server/trading/net";

const listen = (server: Server | ReturnType<typeof createTcpServer>) =>
  new Promise<number>((resolve) => server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port)));

function connectProxy() {
  const seen: string[] = [];
  const server = createHttpServer();
  server.on("connect", (req, client) => {
    seen.push(req.url ?? "");
    const [host, port] = (req.url ?? "").split(":");
    const up = connect(Number(port), host.endsWith(".test") ? "127.0.0.1" : host, () => {
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      up.pipe(client);
      client.pipe(up);
    });
    up.on("error", () => client.destroy());
  });
  return { server, seen };
}

function socksProxy() {
  const seen: string[] = [];
  const server = createTcpServer((client) => {
    client.once("data", () => {
      client.write(Buffer.from([5, 0]));
      client.once("data", (req) => {
        let host = "";
        let at = 4;
        if (req[3] === 3) {
          host = req.subarray(5, 5 + req[4]).toString();
          at = 5 + req[4];
        } else {
          host = [...req.subarray(4, 8)].join(".");
          at = 8;
        }
        const port = req.readUInt16BE(at);
        seen.push(`${host}:${port}`);
        const up = connect(port, host.endsWith(".test") ? "127.0.0.1" : host, () => {
          client.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]));
          up.pipe(client);
          client.pipe(up);
        });
        up.on("error", () => client.destroy());
      });
    });
  });
  return { server, seen };
}

async function freshNet(proxy: string) {
  vi.resetModules();
  process.env.MARKET_PROXY = proxy;
  return import("@/server/trading/net");
}

describe("price source network", () => {
  const servers: { close: () => void }[] = [];
  afterEach(() => {
    delete process.env.MARKET_PROXY;
    vi.restoreAllMocks();
    for (const s of servers.splice(0)) s.close();
  });

  it("reads proxy addresses the way people write them", () => {
    expect(proxyUrl("127.0.0.1:10809")?.toString()).toBe("http://127.0.0.1:10809/");
    expect(proxyUrl("socks5://127.0.0.1:10808")?.protocol).toBe("socks5:");
    expect(proxyUrl("socks://127.0.0.1:1080")?.protocol).toBe("socks:");
    expect(proxyUrl("ftp://127.0.0.1:21")).toBeNull();
    expect(proxyUrl("  ")).toBeNull();
    expect(redactProxy("http://user:secret@127.0.0.1:8080")).toBe("http://127.0.0.1:8080");
  });

  it("says so when nothing listens at MARKET_PROXY, and names the proxy in errors", async () => {
    const probe = createTcpServer();
    const port = await listen(probe);
    probe.close();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const net = await freshNet(`127.0.0.1:${port}`);
    await net.prepareMarketNetwork();
    expect(errors).toHaveBeenCalledWith(expect.stringContaining(`nothing answers at MARKET_PROXY http://127.0.0.1:${port}`));
    const failure = await net.marketFetch("https://api-fxpractice.oanda.com/v3/accounts").catch((e: unknown) => e);
    expect(net.describeNetError("https://api-fxpractice.oanda.com/v3/accounts", failure, 1000)).toBe(
      `MARKET_PROXY 127.0.0.1:${port} refused the connection (ECONNREFUSED) — is the VPN app running, and is this its proxy port?`,
    );
  });

  it.each([
    ["an HTTP proxy", "http", connectProxy],
    ["a SOCKS5 proxy", "socks5", socksProxy],
  ])("reaches a source only the proxy can reach, through %s", async (_label, scheme, make) => {
    const site = createHttpServer((_req, res) => res.end('{"ok":true}'));
    const sitePort = await listen(site);
    const proxy = make();
    const proxyPort = await listen(proxy.server);
    servers.push(site, proxy.server);
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(process, "emitWarning").mockImplementation(() => {});
    const net = await freshNet(`${scheme}://127.0.0.1:${proxyPort}`);
    await net.prepareMarketNetwork();
    const res = await net.marketFetch(`http://prices.test:${sitePort}/v3/accounts`);
    expect(await res.json()).toEqual({ ok: true });
    expect(proxy.seen).toEqual([`prices.test:${sitePort}`]);
  });
});
