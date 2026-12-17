import { db, type Executor } from "@/server/db";
import { clusterConfig } from "./config";
import { ENGINE_LEASE, assertHolder, expireHolder, holder, release, renew, tryAcquire, type LeaseHolder } from "./lease";

export type Role = "single" | "leader" | "standby";

export type LeadHandlers = {
  lead: (term: number) => Promise<void>;
  stepDown: (reason: string) => Promise<void>;
};

class ClusterNode {
  readonly config = clusterConfig();
  role: Role = this.config.enabled ? "standby" : "single";
  term = 0;
  leader: LeaseHolder | null = null;
  private handlers: LeadHandlers | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private busy = false;
  private lastRenewal = 0;
  private stopped = false;

  isLeader() {
    return this.role === "single" || this.role === "leader";
  }

  start(handlers: LeadHandlers) {
    if (this.timer || !this.config.enabled) return;
    this.handlers = handlers;
    const every = Math.max(500, Math.floor(this.config.leaseMs / 4));
    void this.tick();
    this.timer = setInterval(() => void this.tick(), every);
    this.timer.unref?.();
  }

  private async tick() {
    if (this.busy || this.stopped) return;
    this.busy = true;
    const { nodeId, nodeUrl, leaseMs } = this.config;
    try {
      if (this.role === "leader") {
        let ours: boolean | null = null;
        try {
          ours = await renew(db, ENGINE_LEASE, nodeId, this.term, leaseMs);
        } catch (e) {
          console.error("[cluster] renewing the lease failed", e);
        }
        if (ours) this.lastRenewal = performance.now();
        else if (ours === false) await this.stepDown("another server took over the lease");
        else if (performance.now() - this.lastRenewal > leaseMs * 0.8) await this.stepDown("the lease could not be renewed in time");
        return;
      }
      const term = await tryAcquire(db, ENGINE_LEASE, nodeId, nodeUrl, leaseMs);
      if (term !== null) {
        this.role = "leader";
        this.term = term;
        this.lastRenewal = performance.now();
        this.leader = { nodeId, nodeUrl, term, expiresAt: 0, now: 0 };
        console.log(`[cluster] ${nodeId} is now the leader (term ${term})`);
        try {
          await this.handlers?.lead(term);
        } catch (e) {
          console.error("[cluster] starting the engine failed", e);
          await this.stepDown("the engine did not start", true);
        }
      } else {
        this.leader = await holder(db, ENGINE_LEASE);
      }
    } catch (e) {
      console.error("[cluster] lease check failed", e);
    } finally {
      this.busy = false;
    }
  }

  async stepDown(reason: string, giveUp = false) {
    if (this.role !== "leader") return;
    const term = this.term;
    this.role = "standby";
    this.leader = null;
    console.warn(`[cluster] ${this.config.nodeId} stepped down (term ${term}): ${reason}`);
    try {
      await this.handlers?.stepDown(reason);
    } catch (e) {
      console.error("[cluster] stopping the engine failed", e);
    }
    if (giveUp) await release(db, ENGINE_LEASE, this.config.nodeId, term).catch(() => {});
  }

  async fence(ex: Executor, term: number) {
    if (this.role === "single") return;
    await assertHolder(ex, ENGINE_LEASE, this.config.nodeId, term);
  }

  async leaderToForward(waitMs: number, notTerm?: number): Promise<LeaseHolder | "self" | null> {
    const until = performance.now() + waitMs;
    for (;;) {
      if (this.isLeader()) return "self";
      const h = await holder(db, ENGINE_LEASE).catch(() => null);
      if (h && h.nodeId !== this.config.nodeId && h.term !== notTerm) return h;
      if (performance.now() >= until) return null;
      await new Promise((r) => setTimeout(r, 300));
    }
  }

  async forgetDead(nodeId: string) {
    if (!this.config.enabled || nodeId === this.config.nodeId) return;
    if (this.leader && this.leader.nodeId !== nodeId) return;
    await expireHolder(db, ENGINE_LEASE, nodeId);
    console.warn(`[cluster] ${nodeId} exited; taking over its lease without waiting for it to run out`);
    await this.tick();
  }

  async shutdown() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    await this.stepDown("shutting down", true);
  }
}

const g = globalThis as unknown as { __gcClusterNode?: ClusterNode };

export function clusterNode(): ClusterNode {
  g.__gcClusterNode ??= new ClusterNode();
  return g.__gcClusterNode;
}

export const isLeader = () => clusterNode().isLeader();
