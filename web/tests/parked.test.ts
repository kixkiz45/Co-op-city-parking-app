import { afterEach, describe, expect, test } from "vitest";
import type { CurbRule } from "../src/contract/types";
import { currentDeadline, loadParked, moveDeadlines, reminders, saveParked } from "../src/domain/parked";
import type { CalendarFixture } from "../src/contract/types";
import { setCalendar } from "../src/domain/calendar";
import { geometry, readJson } from "./load";

const rulesOf = (seg: string) => geometry.segments.find((s) => s.segment_id === seg)!.curb_rules!.rules as CurbRule[];
// Scenarios in these tests start Tuesday 2026-11-10 at local midnight.
const START = "2026-11-10T05:00:00Z";
const H = 3600;
const WED = 24 * H;

describe("I parked here", () => {
  test("parked on Loop South inside on Tuesday night: pay the meter at 9, move for the sweeper at 9:30 Wednesday", () => {
    const d = moveDeadlines(rulesOf("D-in"), START, 21 * H);
    expect(d.map((x) => [x.kind, x.atT])).toEqual([
      ["metered", WED + 9 * H],
      ["sweeping", WED + 9.5 * H],
    ]);
    expect(d[1]!.why).toBe("Street cleaning 9:30 AM–11 AM");
  });

  test("the evening-before reminder is skipped when you park after it; the last call is an hour ahead", () => {
    const parked = 21 * H;
    const r = reminders(moveDeadlines(rulesOf("D-in"), START, parked), parked);
    expect(r.map((x) => x.atT)).toEqual([WED + 8 * H, WED + 8.5 * H]);
    expect(r[1]!.text).toMatch(/Street cleaning .* starts in about an hour/);
  });

  test("parked Tuesday afternoon: a reminder the evening before the sweeper", () => {
    const parked = 16 * H + 30 * 60; // 4:30 PM + 2 h ends before the 7 PM meter close
    const d = moveDeadlines(rulesOf("D-in"), START, parked);
    expect(d[0]).toMatchObject({ kind: "metered", atT: parked + 2 * H, why: "2-hour meter runs out" });
    const r = reminders(d, parked);
    expect(r.some((x) => x.atT === 20 * H && /Tomorrow: street cleaning/.test(x.text))).toBe(true);
  });

  test("once the meter closes, the next rule is the one that matters", () => {
    const parked = 16 * H + 30 * 60;
    const d = moveDeadlines(rulesOf("D-in"), START, parked);
    expect(currentDeadline(d, 18 * H)?.kind).toBe("metered"); // overdue until 7 PM
    expect(currentDeadline(d, 20 * H)).toMatchObject({ kind: "sweeping", atT: WED + 9.5 * H });
  });

  test("a meter limit that outlasts the meter hours is no deadline", () => {
    const d = moveDeadlines(rulesOf("D-in"), START, 18 * H);
    expect(d.find((x) => x.kind === "metered")?.atT).toBe(WED + 9 * H);
  });

  test("parking in the school zone during school hours says move now", () => {
    const d = moveDeadlines(rulesOf("D-out"), START, 17 * H + 5 * 60);
    expect(d[0]).toMatchObject({ kind: "school_no_standing", now: true });
    expect(reminders(d, 17 * H + 5 * 60)[0]!.text).toMatch(/^Move now/);
  });

  test("Loop North outside (angle parking) only moves for its Thursday sweep", () => {
    const d = moveDeadlines(rulesOf("B-out"), START, 12 * H);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ kind: "sweeping", atT: 2 * WED + 9.5 * H });
  });

  test("remembered per scenario on this device only", () => {
    const mem = new Map<string, string>();
    const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    saveParked("sim01", { segment: "D-in", parkedT: 100 }, store);
    expect(loadParked("sim01", store)).toEqual({ segment: "D-in", parkedT: 100 });
    expect(loadParked("sim02", store)).toBeNull();
    saveParked("sim01", null, store);
    expect(loadParked("sim01", store)).toBeNull();
    mem.set("coop-parked", "not json");
    expect(loadParked("sim01", store)).toBeNull();
  });
});

describe("I parked here, on the real NYC calendar", () => {
  afterEach(() => setCalendar(null));

  test("Veterans Day: no sweeper on Wednesday the 11th, so the next move is the following Wednesday; the meter still runs", () => {
    setCalendar(readJson<CalendarFixture>("calendar.json"));
    const d = moveDeadlines(rulesOf("D-in"), START, 21 * H);
    expect(d.map((x) => [x.kind, x.atT])).toEqual([
      ["metered", WED + 9 * H],
      ["sweeping", WED + 7 * 24 * H + 9.5 * H],
    ]);
  });

  test("no school-zone deadline on a school holiday", () => {
    setCalendar(readJson<CalendarFixture>("calendar.json"));
    const d = moveDeadlines(rulesOf("D-out"), START, 20 * H);
    // Tuesday evening: Wednesday is Veterans Day, so the school zone next applies Thursday at 7.
    expect(d.find((x) => x.kind === "school_no_standing")!.atT).toBe(WED + 24 * H + 7 * H);
  });
});
