/** AT-02 / FR-02..06 / SIM-03..05: the resident decision. */
import { describe, expect, test } from "vitest";
import { planArrival, type PlanContext } from "../src/domain/plan";
import { LocalObservedStore } from "../src/domain/observations";
import type { ScenarioFixture } from "../src/contract/types";
import { baseline, geometry, scenario } from "./load";

const ctx = (fx: ScenarioFixture): PlanContext => ({ fixture: fx, geometry, baseline });
const demoPlan = (id: string) => {
  const fx = scenario(id);
  const d = fx.demo;
  return planArrival(ctx(fx), { asOf: d.now_t, targetT: d.now_t + d.eta_min * 60, building: d.building_id, walkToleranceM: d.walk_tolerance_m, entry: "E1" });
};

describe("SIM-05: best now is not best at arrival", () => {
  const plan = demoPlan("sim05-now-vs-arrival");
  test("recommendation differs from the last-observed best, with a reason and both times", () => {
    expect(plan.best).toBeDefined();
    expect(plan.bestNow).toBeDefined();
    expect(plan.differsFromNow).toBe(true);
    expect(plan.best!.segment).not.toBe(plan.bestNow!.segment);
    expect(plan.codes).toContain("now_differs_from_arrival");
    expect(plan.reasons.join(" ")).toMatch(/looks best right now/);
    expect(plan.reasons.join(" ")).toMatch(/\d{1,2}:\d{2} [AP]M/);
  });
  test("all eligible sides are considered and a fallback order exists", () => {
    expect(plan.sides).toHaveLength(8);
    expect(plan.fallback.order.length).toBeGreaterThan(0);
    expect(plan.fallback.facility.status).toMatch(/NOT verified/);
  });
  test("now/15/30/60 comparisons are provided", () => {
    expect(plan.comparisons.map((c) => c.minutesFromNow)).toEqual([0, 15, 30, 60]);
  });
});

describe("SIM-03: loop full", () => {
  test("says there is no good option and offers alternatives", () => {
    const plan = demoPlan("sim03-loop-full");
    expect(plan.fallback.needed).toBe(true);
    expect(plan.fallback.headline).toMatch(/No good option|full or unknown at last count/);
    expect(plan.codes).toContain("fallback");
  });
});

describe("SIM-04: blocked observer", () => {
  const plan = demoPlan("sim04-observer-blocked");
  test("Road B is unknown, abstains at short horizon and is never recommended", () => {
    const bSides = plan.sides.filter((s) => s.segment.startsWith("B"));
    for (const s of bSides) expect(s.observed.status).toBe("unknown");
    for (const s of bSides) expect(s.forecast.abstain_reason).toBe("observer_blocked");
    expect(plan.best?.segment.startsWith("B")).toBe(false);
    expect(plan.abstained.length).toBeGreaterThan(0);
  });
});

describe("evidence integrity", () => {
  test("every forecast reports its cutoff and model version", () => {
    const plan = demoPlan("sim01-normal-weekday");
    for (const s of plan.sides) {
      expect(s.forecast.cutoff_t).toBe(plan.input.asOf);
      expect(s.forecast.model_version).toMatch(/^b0-b1/);
    }
  });
  test("the local-observed store refuses synthetic records (AT-03)", () => {
    const store = new LocalObservedStore();
    const o = scenario("sim01-normal-weekday").observations[0]!;
    expect(store.submit(o, 16)).toEqual({ outcome: "invalid", reason: "wrong_namespace" });
    expect(store.size).toBe(0);
  });
  test("a walking limit excludes far sides from the recommendation", () => {
    const fx = scenario("sim01-normal-weekday");
    const plan = planArrival(ctx(fx), { asOf: 64800, targetT: 66000, building: "B1", walkToleranceM: 60, entry: "E1" });
    for (const s of plan.ranked) expect(s.walkM).toBeLessThanOrEqual(60);
  });
});
