import { afterAll, describe, expect, it } from "vitest";
import http from "node:http";
import net from "node:net";
import type { AddressInfo } from "node:net";
import { diagnoseWebSocket } from "@/server/trading/ws-diagnose";

const servers: (http.Server | net.Server)[] = [];
afterAll(() => servers.forEach((s) => s.close()));

async function answering(reply: string): Promise<number> {
  const server = http.createServer((_req, res) => res.writeHead(200).end("not a websocket"));
  server.on("upgrade", (_req, socket) => socket.end(reply));
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return (server.address() as AddressInfo).port;
}

describe("diagnoseWebSocket", () => {
  it("names a server that refuses the connection, or accepts it and stays silent", async () => {
    const closed = net.createServer();
    await new Promise<void>((r) => closed.listen(0, "127.0.0.1", r));
    const port = (closed.address() as AddressInfo).port;
    await new Promise((r) => closed.close(r));
    expect(await diagnoseWebSocket(`ws://127.0.0.1:${port}/stream/v1`)).toMatch(/refused the connection \(ECONNREFUSED\).*VPN/);

    const silent = net.createServer(() => {});
    servers.push(silent);
    await new Promise<void>((r) => silent.listen(0, "127.0.0.1", r));
    const why = await diagnoseWebSocket(`ws://127.0.0.1:${(silent.address() as AddressInfo).port}/stream/v1`, 300);
    expect(why).toMatch(/did not answer the WebSocket handshake/);
  });

  it("reads what the server answers the handshake", async () => {
    const forbidden = await answering("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n");
    expect(await diagnoseWebSocket(`ws://127.0.0.1:${forbidden}/stream/v1`)).toMatch(/refused the WebSocket \(HTTP 403\).*IP address/);
    const missing = await answering("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n");
    expect(await diagnoseWebSocket(`ws://127.0.0.1:${missing}/stream/v1`)).toMatch(/HTTP 404 at \/stream\/v1.*STREAMDATA_ENDPOINTS/);
    const moved = await answering("HTTP/1.1 301 Moved Permanently\r\nLocation: wss://example.test/\r\nContent-Length: 0\r\n\r\n");
    expect(await diagnoseWebSocket(`ws://127.0.0.1:${moved}/stream/v1`)).toMatch(/HTTP 301.*moved/);
    const works = await answering("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: x\r\n\r\n");
    expect(await diagnoseWebSocket(`ws://127.0.0.1:${works}/stream/v1`)).toMatch(/temporary/);
  });

  it("names a host that does not resolve", async () => {
    expect(await diagnoseWebSocket("ws://no-such-host.invalid/stream/v1")).toMatch(/does not resolve/);
    expect(await diagnoseWebSocket("not a url")).toMatch(/not a valid address/);
  });
});
