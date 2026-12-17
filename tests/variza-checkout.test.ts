import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "@/server/services/site-settings";
import { paymentOptions } from "@/server/services/orders";

const variza = { enabled: true, apiKeyEnc: null, secretEnc: null, markupPct: 0, expiresIn: "1h" as const, card: "" };
const ids = (on: boolean) => paymentOptions({ ...DEFAULT_SETTINGS, payments: { ...DEFAULT_SETTINGS.payments, demo: true, tomanPerUsd: 85000 }, variza: { ...variza, enabled: on } }).map((m) => m.id);

describe("Variza checkout option", () => {
  it("changes nothing while off, and replaces the test rial gateway while on", () => {
    process.env.VARIZA_API_KEY = "k";
    process.env.VARIZA_WEBHOOK_SECRET = "s";
    expect(ids(false)).toContain("rial_gateway");
    expect(ids(false)).not.toContain("variza");
    expect(ids(true)).toContain("variza");
    expect(ids(true)).not.toContain("rial_gateway");
  });
});
