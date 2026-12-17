import { sql } from "drizzle-orm";
import type { Executor } from "@/server/db";

const NOW = sql`CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)`;

export const ENGINE_LEASE = "engine";

export class FencedError extends Error {
  constructor(message = "this server no longer holds the trading lease") {
    super(message);
    this.name = "FencedError";
  }
}

export type LeaseHolder = { nodeId: string; nodeUrl: string; term: number; expiresAt: number; now: number };

export async function dbNow(ex: Executor): Promise<number> {
  const [row] = await ex.all<{ now: number }>(sql`select ${NOW} as now`);
  return Number(row.now);
}

export async function tryAcquire(ex: Executor, name: string, nodeId: string, nodeUrl: string, ttlMs: number): Promise<number | null> {
  const alive = await ex.all(sql`select 1 from cluster_leases where name = ${name} and expires_at >= ${NOW}`);
  if (alive.length) return null;
  const rows = await ex.all<{ term: number }>(sql`
    insert into cluster_leases (name, node_id, node_url, term, expires_at, acquired_at)
    values (${name}, ${nodeId}, ${nodeUrl}, 1, ${NOW} + ${ttlMs}, ${NOW})
    on conflict(name) do update set
      node_id = excluded.node_id, node_url = excluded.node_url, term = cluster_leases.term + 1,
      expires_at = excluded.expires_at, acquired_at = excluded.acquired_at
    where cluster_leases.expires_at < ${NOW}
    returning term`);
  return rows[0] ? Number(rows[0].term) : null;
}

export async function renew(ex: Executor, name: string, nodeId: string, term: number, ttlMs: number): Promise<boolean> {
  const rows = await ex.all<{ term: number }>(sql`
    update cluster_leases set expires_at = ${NOW} + ${ttlMs}
    where name = ${name} and node_id = ${nodeId} and term = ${term}
    returning term`);
  return rows.length > 0;
}

export async function release(ex: Executor, name: string, nodeId: string, term: number): Promise<void> {
  await ex.run(sql`update cluster_leases set expires_at = 0 where name = ${name} and node_id = ${nodeId} and term = ${term}`);
}

export async function expireHolder(ex: Executor, name: string, nodeId: string): Promise<void> {
  await ex.run(sql`update cluster_leases set expires_at = 0 where name = ${name} and node_id = ${nodeId}`);
}

export async function holder(ex: Executor, name: string): Promise<LeaseHolder | null> {
  const [row] = await ex.all<{ node_id: string; node_url: string; term: number; expires_at: number; now: number }>(
    sql`select node_id, node_url, term, expires_at, ${NOW} as now from cluster_leases where name = ${name}`,
  );
  if (!row || Number(row.expires_at) <= Number(row.now)) return null;
  return { nodeId: row.node_id, nodeUrl: row.node_url, term: Number(row.term), expiresAt: Number(row.expires_at), now: Number(row.now) };
}

export async function assertHolder(ex: Executor, name: string, nodeId: string, term: number): Promise<void> {
  const rows = await ex.all(sql`select 1 from cluster_leases where name = ${name} and node_id = ${nodeId} and term = ${term}`);
  if (!rows.length) throw new FencedError();
}
