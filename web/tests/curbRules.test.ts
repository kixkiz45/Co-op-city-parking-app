import { describe, expect, test } from "vitest";
import type { CurbRule } from "../src/contract/types";
import { blockingNow, clock12, dayNotice, momentOf, nextSweepIn, ruleText } from "../src/domain/curbRules";
import type { CalendarFixture } from "../src/contract/types";
import { setCalendar } from "../src/domain/calendar";
import { geometry, readJson, scenario } from "./load";

setCalendar(readJson<CalendarFixture>("calendar.json"));
// Tuesday 2026-11-10 at local midnight; Wednesday the 11th is Veterans Day.
const START = "2026-11-10T05:00:00Z";
const at = (day: number, h: number) => momentOf(START, day * 86400 + h * 3600);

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
    expect(blockingNow(rulesOf("D-out"), at(0, 15))).toHaveLength(1);
    expect(blockingNow(rulesOf("D-out"), at(0, 19))).toHaveLength(0);
    expect(blockingNow(rulesOf("D-out"), at(4, 15))).toHaveLength(0); // Saturday
  });

  test("street cleaning: closed in the window, counts down to the next one", () => {
    const thu = (h: number) => at(2, h);
    expect(blockingNow(rulesOf("B-out"), thu(10))).toHaveLength(1);
    expect(nextSweepIn(rulesOf("B-out"), thu(10))).toBe(0);
    expect(nextSweepIn(rulesOf("B-out"), thu(9))).toBe(1800);
    expect(nextSweepIn(rulesOf("B-out"), thu(12))).toBe(7 * 86400 - 12 * 3600 + 9.5 * 3600);
    // Tuesday night to next Wednesday's sweep, skipping Veterans Day.
    expect(nextSweepIn(rulesOf("B-in"), at(0, 20))).toBe(7 * 86400 + 4 * 3600 + 9.5 * 3600);
  });

  test("holidays: Veterans Day suspends street cleaning and closes schools, meters still run", () => {
    const vets = at(1, 10);
    expect(vets).toMatchObject({ weekday: "Wed", aspSuspended: true, metersSuspended: false, schoolDay: false, holiday: "Veterans Day", schoolClosure: "Veterans Day" });
    expect(blockingNow(rulesOf("B-in"), vets)).toHaveLength(0);
    expect(blockingNow(rulesOf("D-out"), vets)).toHaveLength(0);
    expect(blockingNow(rulesOf("B-in"), at(8, 10))).toHaveLength(1); // the next Wednesday sweeps as usual
    expect(momentOf("2026-12-28T05:00:00Z", 12 * 3600)).toMatchObject({ schoolDay: false, schoolClosure: "Winter recess", aspSuspended: false });
    expect(momentOf("2026-12-25T05:00:00Z", 12 * 3600)).toMatchObject({ aspSuspended: true, metersSuspended: true, holiday: "Christmas Day" });
  });

  test("the scenario day is read in New York time", () => {
    const fx = scenario("sim01-normal-weekday");
    const m = momentOf(fx.clock.start_utc, 17 * 3600);
    expect(m.secondOfDay).toBe(17 * 3600);
    expect(["Mon", "Tue", "Wed", "Thu", "Fri"]).toContain(m.weekday);
  });

  test("a one-line notice only on days the calendar changes the rules", () => {
    expect(dayNotice(at(0, 10))).toBeNull();
    expect(dayNotice(at(1, 10))).toBe("Alternate side parking is suspended today (Veterans Day): no street cleaning. Meters still run. Schools are closed, so the school-day zone is open.");
    expect(dayNotice(momentOf("2026-12-28T05:00:00Z", 0))).toBe("Schools are closed (Winter recess), so the school-day zone is open.");
  });
});
