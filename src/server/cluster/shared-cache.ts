import "server-only";
import { forwardToLeader } from "./forward";

type Answer = { status: number; body: Uint8Array; type: string };
type Entry = { at: number; answer: Promise<Answer> };

const TTL_MS = 3_000;
const MAX_ENTRIES = 300;
const g = globalThis as unknown as { __gcLeaderCache?: Map<string, Entry> };
const cache = (g.__gcLeaderCache ??= new Map());

export class NowLeader extends Error {}

export async function fromLeaderCached(req: Request, key: string): Promise<Response> {
  const now = performance.now();
  let entry = cache.get(key);
  if (!entry || now - entry.at > TTL_MS) {
    const answer = forwardToLeader(req).then(async (res): Promise<Answer> => {
      if (!res) throw new NowLeader();
      return { status: res.status, body: new Uint8Array(await res.arrayBuffer()), type: res.headers.get("content-type") ?? "application/json" };
    });
    entry = { at: now, answer };
    cache.set(key, entry);
    answer.then(
      (a) => a.status !== 200 && cache.get(key) === entry && cache.delete(key),
      () => cache.get(key) === entry && cache.delete(key),
    );
    if (cache.size > MAX_ENTRIES) {
      for (const [k, e] of cache) if (now - e.at > TTL_MS || cache.size > MAX_ENTRIES) cache.delete(k);
    }
  }
  const a = await entry.answer;
  return new Response(a.body.slice(), { status: a.status, headers: { "Content-Type": a.type, "Cache-Control": "no-store" } });
}
