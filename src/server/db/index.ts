import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient, type Client, type InStatement, type Transaction, type TransactionMode } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import type { ResultSet } from "@libsql/client";
import * as schema from "./schema";

const WRITE = /^\s*(insert|update|delete|replace|create|drop|alter)\b/i;
const POOL = 8;

function serializeWrites(client: Client): Client {
  let tail: Promise<void> = Promise.resolve();
  const lock = (): Promise<() => void> => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const before = tail;
    tail = before.then(() => held);
    return before.then(() => release);
  };
  const locked = async <T>(run: () => Promise<T>): Promise<T> => {
    const release = await lock();
    try {
      return await run();
    } finally {
      release();
    }
  };
  const sqlOf = (stmt: InStatement | string) => (typeof stmt === "string" ? stmt : stmt.sql);

  return new Proxy(client, {
    get(target, prop, receiver) {
      if (prop === "execute") {
        return (stmt: InStatement | string, args?: unknown) => {
          const run = () => (args === undefined ? target.execute(stmt as InStatement) : target.execute(stmt as string, args as never));
          return WRITE.test(sqlOf(stmt)) ? locked(run) : run();
        };
      }
      if (prop === "batch" || prop === "executeMultiple" || prop === "migrate") {
        const fn = Reflect.get(target, prop, receiver) as (...a: unknown[]) => Promise<unknown>;
        return (...a: unknown[]) => locked(() => fn.apply(target, a));
      }
      if (prop === "transaction") {
        return async (mode?: TransactionMode) => {
          const release = await lock();
          let tx: Transaction;
          try {
            tx = await target.transaction(mode);
          } catch (e) {
            release();
            throw e;
          }
          let done = false;
          const finish = () => {
            if (!done) {
              done = true;
              release();
            }
          };
          return new Proxy(tx, {
            get(t, p) {
              if (p === "commit" || p === "rollback") {
                const fn = Reflect.get(t, p) as () => Promise<void>;
                return async () => {
                  try {
                    return await fn.call(t);
                  } finally {
                    finish();
                  }
                };
              }
              if (p === "close") {
                return () => {
                  try {
                    t.close();
                  } finally {
                    finish();
                  }
                };
              }
              const v = Reflect.get(t, p);
              return typeof v === "function" ? v.bind(t) : v;
            },
          });
        };
      }
      const v = Reflect.get(target, prop, receiver);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
}

function createDb() {
  const url = process.env.DATABASE_URL ?? "file:./data/sabzineh.db";
  if (url.startsWith("file:")) {
    const file = url.startsWith("file://") ? fileURLToPath(url) : url.slice("file:".length);
    mkdirSync(path.dirname(path.resolve(/*turbopackIgnore: true*/ file)), { recursive: true });
  }
  const client = createClient({
    url,
    authToken: process.env.DATABASE_AUTH_TOKEN || undefined,
    timeout: 5000,
    concurrency: POOL,
  });
  if (url.startsWith("file:")) {
    client.execute("PRAGMA journal_mode=WAL").catch(() => {});
    const sync = /^(off|normal|full|extra)$/i.test(process.env.GC_SQLITE_SYNCHRONOUS ?? "") ? process.env.GC_SQLITE_SYNCHRONOUS! : "NORMAL";
    const warm = () => client.execute(`PRAGMA synchronous=${sync}`);
    void Promise.all(Array.from({ length: POOL }, warm)).catch(() => {});
  }
  return drizzle(url.startsWith("file:") ? serializeWrites(client) : client, { schema });
}

const globalForDb = globalThis as unknown as { __sabzinehDb?: ReturnType<typeof createDb> };

export const db = globalForDb.__sabzinehDb ?? createDb();
if (process.env.NODE_ENV !== "production") globalForDb.__sabzinehDb = db;

export type Executor = BaseSQLiteDatabase<"async", ResultSet, typeof schema>;

export { schema };
