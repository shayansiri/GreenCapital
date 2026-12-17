import { afterAll, describe, expect, it } from "vitest";
import http from "node:http";
import net from "node:net";
import type { AddressInfo } from "node:net";
import { tetraminatorTest } from "@/server/tetraminator";
import { nowpaymentsTest } from "@/server/nowpayments";

const target = http.createServer((_req, res) => {
  res.writeHead(404, { "content-type": "application/json" });
  res.end("{}");
});
let tunnels = 0;
const proxy = http.createServer();
proxy.on("connect", (req, client, head) => {
  tunnels++;
  const [host, port] = String(req.url).split(":");
  const upstream = net.connect(Number(port), host, () => {
    client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    upstream.write(head);
    upstream.pipe(client);
    client.pipe(upstream);
  });
  upstream.on("error", () => client.destroy());
});
const listen = (s: http.Server) => new Promise<number>((r) => s.listen(0, "127.0.0.1", () => r((s.address() as AddressInfo).port)));
const targetPort = await listen(target);
const proxyPort = await listen(proxy);

afterAll(() => {
  target.close();
  proxy.close();
  delete process.env.PAYMENT_PROXY;
  delete process.env.NOWPAYMENTS_PROXY;
});

describe("payment requests and PAYMENT_PROXY", () => {
  it("goes through the proxy when PAYMENT_PROXY is set", async () => {
    process.env.PAYMENT_PROXY = `http://127.0.0.1:${proxyPort}`;
    const r = await tetraminatorTest({ apiKey: "k", baseUrl: `http://127.0.0.1:${targetPort}/v1` });
    expect(r.ok).toBe(true);
    expect(tunnels).toBe(1);
  });

  it("connects directly without it, and says what to try when the server cannot be reached", async () => {
    delete process.env.PAYMENT_PROXY;
    expect((await tetraminatorTest({ apiKey: "k", baseUrl: `http://127.0.0.1:${targetPort}/v1` })).ok).toBe(true);
    expect(tunnels).toBe(1);
    const free = http.createServer();
    const port = await listen(free);
    await new Promise((r) => free.close(r));
    await expect(tetraminatorTest({ apiKey: "k", baseUrl: `http://127.0.0.1:${port}/v1` })).rejects.toThrow(/رد یا قطع شد.*PAYMENT_PROXY/);
  });
});

describe("NOWPayments and NOWPAYMENTS_PROXY", () => {
  it("only NOWPayments goes through its own proxy; the Iranian gateways stay direct", async () => {
    delete process.env.PAYMENT_PROXY;
    process.env.NOWPAYMENTS_PROXY = `http://127.0.0.1:${proxyPort}`;
    const before = tunnels;
    await nowpaymentsTest({ apiKey: "k", baseUrl: `http://127.0.0.1:${targetPort}/v1` }).catch(() => null);
    expect(tunnels).toBeGreaterThan(before);
    const after = tunnels;
    expect((await tetraminatorTest({ apiKey: "k", baseUrl: `http://127.0.0.1:${targetPort}/v1` })).ok).toBe(true);
    expect(tunnels).toBe(after);
    delete process.env.NOWPAYMENTS_PROXY;
  });

  it("says to set NOWPAYMENTS_PROXY (not PAYMENT_PROXY) when it cannot be reached", async () => {
    delete process.env.PAYMENT_PROXY;
    delete process.env.NOWPAYMENTS_PROXY;
    const free = http.createServer();
    const port = await listen(free);
    await new Promise((r) => free.close(r));
    await expect(nowpaymentsTest({ apiKey: "k", baseUrl: `http://127.0.0.1:${port}/v1` })).rejects.toThrow(/NOWPAYMENTS_PROXY.*درگاه‌های ریالی مستقیم/);
  });
});
