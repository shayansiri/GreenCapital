const hits = new Map<string, number[]>();

function allowHere(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) hits.clear();
  return true;
}

type Reply = { t: "gc:allow"; id: number; ok: boolean };
const g = globalThis as unknown as { __gcLimits?: { seq: number; waiting: Map<number, (ok: boolean) => void> } };

function shared() {
  if (!process.env.GC_WORKERS || typeof process.send !== "function" || !process.connected) return null;
  if (!g.__gcLimits) {
    const state = { seq: 0, waiting: new Map<number, (ok: boolean) => void>() };
    process.on("message", (m: Reply) => {
      if (m?.t !== "gc:allow") return;
      state.waiting.get(m.id)?.(m.ok);
      state.waiting.delete(m.id);
    });
    g.__gcLimits = state;
  }
  return g.__gcLimits;
}

export async function allow(key: string, limit: number, windowMs: number): Promise<boolean> {
  const s = shared();
  if (!s) return allowHere(key, limit, windowMs);
  const id = ++s.seq;
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      s.waiting.delete(id);
      resolve(allowHere(key, limit, windowMs));
    }, 1000);
    s.waiting.set(id, (ok) => {
      clearTimeout(timer);
      resolve(ok);
    });
    try {
      process.send!({ t: "gc:allow", id, key, limit, windowMs });
    } catch {
      clearTimeout(timer);
      s.waiting.delete(id);
      resolve(allowHere(key, limit, windowMs));
    }
  });
}
