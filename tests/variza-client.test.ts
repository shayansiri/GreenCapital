import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { varizaToman } from "@/lib/variza-price";
import { varizaCreateLink, varizaSignatureValid, type VarizaLinkRequest } from "@/server/variza";

const req: VarizaLinkRequest = { amount: 4685625, return_url: "https://example.com/p/1", title: "t", expires_in: "1h" };
const ok = { slug: "abc", pay_url: "https://variza.ir/p/abc", expires_at: "2030-01-01T00:00:00Z", amount: req.amount };
const json = (status: number, body: unknown, headers?: Record<string, string>) => new Response(JSON.stringify(body), { status, headers });
const run = async (...answers: (Response | Error)[]) => {
  const fetchImpl = vi.fn(async () => {
    const a = answers.shift()!;
    if (a instanceof Error) throw a;
    return a;
  });
  const result = await varizaCreateLink({ apiKey: "k", fetchImpl, sleep: async () => {} }, req);
  return { result, calls: fetchImpl.mock.calls.length };
};
const refused = () => Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });

describe("Variza price", () => {
  it("adds the markup", () => {
    expect(varizaToman(4900, 85000, 0)).toBe(4165000);
    expect(varizaToman(4900, 85000, 12.5)).toBe(4685625);
    expect(() => varizaToman(4900, 0, 0)).toThrow();
  });
});

describe("Variza link", () => {
  it("is created on a complete 201", async () => expect((await run(json(201, ok))).result.kind).toBe("created"));
  it("is not asked twice when the outcome is unknown", async () => {
    for (const a of [json(500, {}), json(408, {}), new Error("timeout"), json(201, { slug: "abc" }), json(201, { ...ok, amount: 1 })]) {
      const r = await run(a);
      expect([r.result.kind, r.calls]).toEqual(["unknown", 1]);
    }
  });
  it("is rejected without retry on 401 and 422", async () => {
    for (const s of [401, 422]) expect(await run(json(s, {}))).toMatchObject({ result: { kind: "rejected" }, calls: 1 });
  });
  it("retries 429 and unsent requests, at most three times", async () => {
    expect((await run(json(429, {}, { "retry-after": "1" }), json(201, ok))).calls).toBe(2);
    expect(await run(refused(), refused(), refused())).toMatchObject({ result: { kind: "rejected" }, calls: 3 });
    expect((await run(json(429, {}, { "retry-after": "60" }))).calls).toBe(1);
  });
});

describe("Variza webhook signature", () => {
  it("accepts only the exact body and secret", () => {
    const body = Buffer.from('{"event":"payment.paid"}');
    const sig = `sha256=${createHmac("sha256", "s").update(body).digest("hex")}`;
    expect(varizaSignatureValid(body, sig, "s")).toBe(true);
    expect(varizaSignatureValid(Buffer.from("{}"), sig, "s")).toBe(false);
    expect(varizaSignatureValid(body, sig, "x")).toBe(false);
    expect(varizaSignatureValid(body, null, "s")).toBe(false);
  });
});
