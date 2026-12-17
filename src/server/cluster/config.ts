import os from "node:os";

export type ClusterConfig = {
  enabled: boolean;
  nodeId: string;
  nodeUrl: string;
  secret: string;
  leaseMs: number;
};

let cached: ClusterConfig | null = null;

export function clusterConfig(): ClusterConfig {
  if (cached) return cached;
  const nodeUrl = (process.env.CLUSTER_NODE_URL ?? "").trim().replace(/\/+$/, "");
  const enabled = nodeUrl !== "";
  const secret = process.env.CLUSTER_SECRET ?? "";
  if (enabled && secret.length < 16) throw new Error("[cluster] CLUSTER_SECRET (16+ characters, the same on every server) is required with CLUSTER_NODE_URL");
  if (enabled && !/^https?:\/\/[^/\s]+$/i.test(nodeUrl)) throw new Error("[cluster] CLUSTER_NODE_URL must look like http://10.0.0.11:3000");
  const asked = Number(process.env.CLUSTER_LEASE_MS);
  const leaseMs = Number.isFinite(asked) && asked > 0 ? Math.min(60_000, Math.max(3_000, Math.round(asked))) : 10_000;
  const nodeId = process.env.CLUSTER_NODE_ID?.trim() || `${os.hostname()}-${process.pid}-${Math.random().toString(36).slice(2, 6)}`;
  cached = { enabled, nodeId, nodeUrl, secret, leaseMs };
  return cached;
}

export const clusterEnabled = () => clusterConfig().enabled;
