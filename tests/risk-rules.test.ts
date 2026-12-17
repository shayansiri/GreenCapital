import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { getPlan, savePlan } from "@/server/services/plans";
import { limitPct, phasesText, planRiskLimits, type PlanRiskFields } from "@/lib/risk-rules";
import { ruleRows, snapshotFromPlan } from "@/lib/rules";
import { toPublicPlan } from "@/lib/public-plan";

const ALL = "phase1,phase2,funded";
const fields = (over: Partial<PlanRiskFields> = {}): PlanRiskFields => ({
  profitCapEnabled: true,
  profitCapPct: 2,
  profitCapPhases: ALL,
  floatingRiskEnabled: true,
  floatingRiskPct: 2,
  floatingRiskPhases: ALL,
  floatingRiskAction: "close",
  newsPhases: "funded",
  ...over,
});

const planInput = {
  name: "چالش ۵ هزار",
  accountSize: "5000",
  price: "49",
  phase1Target: "8",
  phase2Target: "5",
  maxDailyLoss: "5",
  maxTotalLoss: "10",
  minTradingDays: "4",
  leverage: "1:100",
  profitSplit: "80",
  platform: "Green Trader",
  sortOrder: "0",
  isActive: true,
  isPopular: false,
};

describe("each challenge's risk rules", () => {
  it("are checked in the stages chosen for them, never in the demo or tournaments", () => {
    const limits = planRiskLimits(fields({ floatingRiskPhases: "phase2,funded", profitCapEnabled: false }));
    expect(limits).toEqual({ profitCap: null, floatingRisk: { pct: 2, phases: ["phase2", "funded"], action: "close" }, news: ["funded"] });
    expect(limitPct(limits.floatingRisk, "funded")).toBe(2);
    expect(limitPct(limits.floatingRisk, "phase1")).toBeNull();
    expect(limitPct(limits.floatingRisk, "demo")).toBeNull();
    expect(limitPct(limits.floatingRisk, "tournament")).toBeNull();
    expect(planRiskLimits(fields({ profitCapPhases: "" })).profitCap).toBeNull();
    expect(phasesText(["funded"])).toBe("فقط در حساب واقعی");
    expect(phasesText(["phase1", "funded"])).toBe("در فاز ۱ و حساب واقعی");
  });

  it("change the challenge's rules table", () => {
    const plan = { name: "چالش ۱۰ هزار", accountSize: 10_000, phase1Target: 8, phase2Target: 5, maxDailyLoss: 5, maxTotalLoss: 10, minTradingDays: 4, leverage: "1:100", profitSplit: 80, platform: "Green Trader" };
    const rows = (f: PlanRiskFields) => ruleRows(snapshotFromPlan(plan), planRiskLimits(f));
    expect(rows(fields()).map((r) => r.label)).toEqual(expect.arrayContaining(["حداکثر سود روزانه", "ریسک شناور"]));
    const off = rows(fields({ profitCapEnabled: false, floatingRiskEnabled: false })).map((r) => r.label);
    expect(off).not.toContain("حداکثر سود روزانه");
    expect(off).not.toContain("ریسک شناور");
    const floating = rows(fields({ floatingRiskPct: 1.5, floatingRiskPhases: "funded", floatingRiskAction: "fail" })).find((r) => r.label === "ریسک شناور")!;
    expect(floating.value).toBe("۱٫۵٪");
    expect(floating.detail).toContain("فقط در حساب واقعی");
    expect(floating.detail).toContain("۱۵۰ دلار");
    expect(floating.detail).toContain("ناموفق");
    const cap = rows(fields({ profitCapPct: 3, profitCapPhases: "phase1,phase2" })).find((r) => r.label === "حداکثر سود روزانه")!;
    expect(cap).toMatchObject({ value: "۳٪" });
    expect(cap.detail).toContain("در فاز ۱ و فاز ۲");
  });

  it("are saved with the challenge, checked, and shown with it", async () => {
    const id = await savePlan(db, null, planInput);
    expect(await getPlan(db, id)).toMatchObject(fields());
    const save = (over: Record<string, unknown>) =>
      savePlan(db, id, {
        ...planInput,
        profitCapEnabled: true,
        profitCapPct: "3",
        profitCapPhases: ["phase1", "phase2"],
        floatingRiskEnabled: true,
        floatingRiskPct: "1.5",
        floatingRiskPhases: ["funded"],
        floatingRiskAction: "fail",
        ...over,
      });
    await expect(save({ floatingRiskPct: "0" })).rejects.toThrow("درصد ریسک شناور");
    await expect(save({ profitCapPct: "80" })).rejects.toThrow("درصد سقف سود روزانه");
    await expect(save({ floatingRiskPhases: [] })).rejects.toThrow("برای ریسک شناور دست‌کم یکی از مراحل");
    await save({ profitCapEnabled: false, profitCapPhases: [] });
    expect(await getPlan(db, id)).toMatchObject({ profitCapEnabled: false, profitCapPhases: "" });

    await save({});
    const plan = (await getPlan(db, id))!;
    expect(plan).toMatchObject(fields({ profitCapPct: 3, profitCapPhases: "phase1,phase2", floatingRiskPct: 1.5, floatingRiskPhases: "funded", floatingRiskAction: "fail" }));
    expect(toPublicPlan(plan).risk).toEqual({
      profitCap: { pct: 3, phases: ["phase1", "phase2"] },
      floatingRisk: { pct: 1.5, phases: ["funded"], action: "fail" },
      news: ["funded"],
    });
  });
});
