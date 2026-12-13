import { describe, expect, test } from "vitest";
import type { CurbRule } from "../src/contract/types";
import { blockingNow, clock12, momentOf, nextSweepIn, ruleText } from "../src/domain/curbRules";
import { geometry, scenario } from "./load";

const rulesOf = (seg: string) => geometry.segments.find((s) => s.segment_id === seg)!.curb_rules!.rules as CurbRule[];

describe("posted curb rules", () => {
  test("every loop side carries its NYC DOT signs", () => {
    for (const s of geometry.segments) expect(s.curb_rules?.source).toMatch(/NYC/);
  });

  test("read the way the sign reads", () => {
    expect(clock12("09:30")).toBe("9:30 AM");
    expect(clock12("19:00")).toBe("7 PM");
    expect(rulesOf("D-out").map(ruleText)).toEqual(["No standing on school days 7 AM–6 PM", "Street cleaning Thursday 9:30 AM–11 AM"]);
    expect(rulesOf("D-in").map(ruleText)).toContain("2-hour meter 9 AM–7 PM, except Sunday");
  });

  test("the school side is closed on a school-day afternoon and open in the evening", () => {
    const tue = { weekday: "Tue" as const, schoolDay: true };
    expect(blockingNow(rulesOf("D-out"), { ...tue, secondOfDay: 15 * 3600 })).toHaveLength(1);
    expect(blockingNow(rulesOf("D-out"), { ...tue, secondOfDay: 19 * 3600 })).toHaveLength(0);
    expect(blockingNow(rulesOf("D-out"), { weekday: "Sat", schoolDay: false, secondOfDay: 15 * 3600 })).toHaveLength(0);
  });

  test("street cleaning: closed in the window, counts down to the next one", () => {
    const thu = (h: number) => ({ weekday: "Thu" as const, schoolDay: true, secondOfDay: h * 3600 });
    expect(blockingNow(rulesOf("B-out"), thu(10))).toHaveLength(1);
    expect(nextSweepIn(rulesOf("B-out"), thu(10))).toBe(0);
    expect(nextSweepIn(rulesOf("B-out"), thu(9))).toBe(1800);
    expect(nextSweepIn(rulesOf("B-out"), thu(12))).toBe(7 * 86400 - 12 * 3600 + 9.5 * 3600);
    expect(nextSweepIn(rulesOf("B-in"), { weekday: "Tue", schoolDay: true, secondOfDay: 20 * 3600 })).toBe(4 * 3600 + 9.5 * 3600);
  });

  test("the scenario day is read in New York time", () => {
    const fx = scenario("sim01-normal-weekday");
    const m = momentOf(fx.clock.start_utc, 17 * 3600);
    expect(m.secondOfDay).toBe(17 * 3600);
    expect(["Mon", "Tue", "Wed", "Thu", "Fri"]).toContain(m.weekday);
  });
});
