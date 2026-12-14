/** AT-05 (demo half) / FR-07: mock alerts deduplicate, fail closed and never leave the page. */
import { afterEach, describe, expect, test, vi } from "vitest";
import { ALERT_CHANNEL, alertLog, type AlertSubscription } from "../src/domain/alerts";
import type { PlanContext } from "../src/domain/plan";
import { SEGMENT_IDS, type Observation } from "../src/contract/types";
import { baseline, geometry, scenario } from "./load";

const ctx = (id: string): PlanContext => ({ fixture: scenario(id), geometry, baseline });
const sub = (over: Partial<AlertSubscription> = {}): AlertSubscription => ({
  id: "sub-1", createdT: 61500, building: "B2", entry: "E1", walkToleranceM: 200, targetT: 65100, windowEndT: 65700, threshold: "medium", revokedT: null, ...over,
});

afterEach(() => vi.restoreAllMocks());

/** A crafted feed: every side full except B-in and B-out, which take turns being open every 10 minutes. */
function flappingContext(stopAfter: number): PlanContext {
  const fx = scenario("sim05-now-vs-arrival");
  const obs: Observation[] = [];
  for (let t = 60000; t <= stopAfter; t += 600) {
    for (const seg of SEGMENT_IDS) {
      const cap = fx.capacities[seg];
      const turn = Math.floor((t - 60000) / 600) % 2 === 0 ? "B-in" : "B-out";
      const gaps = seg === turn ? 3 : 0;
      obs.push({
        ...fx.observations[0]!, observation_id: `x-${seg}-${t}`, idempotency_key: `x-${seg}-${t}`, segment_id: seg,
        observed_t: t, received_t: t + 30, occupied_count: cap - gaps, usable_gap_count: gaps, quality: "good", coverage_fraction: 1, reason: null,
      });
    }
  }
  return { fixture: { ...fx, observations: obs }, geometry, baseline };
}

describe("mock alerts", () => {
  test("a threshold crossing is delivered once in-app; repeats are suppressed as duplicates", () => {
    const log = alertLog(ctx("sim03-loop-full"), sub({ createdT: 64800, targetT: 68400, windowEndT: 72900, building: "B1", walkToleranceM: 250 }), 72900);
    expect(log.length).toBeGreaterThan(0);
    const delivered = log.filter((e) => e.outcome === "delivered");
    expect(delivered.some(e => e.kind === "below_threshold")).toBe(true);
    const keys = delivered.map((e) => e.dedupeKey);
    expect(new Set(keys).size).toBe(keys.length);
    for (const e of log) expect(e.channel).toBe(ALERT_CHANNEL);
  });

  test("history is a pure function of the clock (seek back and forth gives the same log)", () => {
    const c = ctx("sim05-now-vs-arrival");
    const a = alertLog(c, sub(), 65700);
    const b = alertLog(c, sub(), 65700);
    expect(a).toEqual(b);
    expect(alertLog(c, sub(), 63000)).toEqual(a.filter((e) => e.t <= 63000));
  });

  test("a flapping recommendation is delivered once per side, then suppressed as duplicate", () => {
    const log = alertLog(flappingContext(64800), sub({ createdT: 60600, targetT: 61200, windowEndT: 64800, building: "B4" }), 64800);
    const sideChanges = log.filter((e) => e.kind === "side_changed");
    expect(sideChanges.length).toBeGreaterThan(3);
    expect(sideChanges.filter((e) => e.outcome === "delivered").length).toBeLessThanOrEqual(2);
    expect(sideChanges.some((e) => e.outcome === "suppressed_duplicate")).toBe(true);
  });

  test("changes seen only through stale evidence are suppressed, not sent (fail closed)", () => {
    // The feed stops at 61200; afterwards every change rests on old or pattern-only evidence.
    const log = alertLog(flappingContext(61200), sub({ createdT: 60600, targetT: 61800, windowEndT: 66000, building: "B4" }), 66000);
    const late = log.filter((e) => e.t > 61200 + 15 * 60);
    expect(late.length).toBeGreaterThan(0);
    expect(late.every((e) => e.outcome === "suppressed_stale")).toBe(true);
  });

  test("nothing is delivered after the window expires or after revoking", () => {
    const c = ctx("sim03-loop-full");
    const base = sub({ createdT: 64800, targetT: 70200, windowEndT: 71400 });
    const revoked = alertLog(c, { ...base, revokedT: 66000 }, 71400);
    expect(revoked.filter((e) => e.t >= 66000 && e.outcome === "delivered")).toHaveLength(0);
    const expired = alertLog(c, { ...base, windowEndT: 66000 }, 71400);
    expect(expired.filter((e) => e.t > 66000 && e.outcome === "delivered")).toHaveLength(0);
  });

  test("no outbound request is made", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    alertLog(ctx("sim03-loop-full"), sub({ createdT: 64800, targetT: 70200, windowEndT: 71400 }), 71400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
