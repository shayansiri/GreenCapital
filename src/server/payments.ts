import { randomBytes } from "node:crypto";

export type ChargeRequest = { orderId: string; amountCents: number; method: string };
export type ChargeResult = { ok: true; reference: string } | { ok: false; reason: string };

export interface PaymentProvider {
  readonly id: string;
  readonly isDemo: boolean;
  charge(req: ChargeRequest): Promise<ChargeResult>;
}

export const demoProvider: PaymentProvider = {
  id: "demo",
  isDemo: true,
  async charge() {
    return { ok: true, reference: `DEMO-${randomBytes(5).toString("hex").toUpperCase()}` };
  },
};
