/**
 * Posted NYC DOT curb rules (from config/curb_rules.json via the geometry fixture), in plain words,
 * and which of them apply at a given scenario moment. Scenarios start at local midnight, so
 * seconds-of-day come straight from the scenario clock.
 */
import type { CurbRule, SegmentId, Weekday } from "../contract/types";
import { localHHMMToT } from "./time";

const DAY_ORDER: Weekday[] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_NAME: Record<Weekday, string> = { Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday", Sat: "Saturday", Sun: "Sunday" };

/** "09:30" -> "9:30 AM", "19:00" -> "7 PM". */
export function clock12(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  const ap = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 || 12;
  return m ? `${h12}:${String(m).padStart(2, "0")} ${ap}` : `${h12} ${ap}`;
}

function dayRange(days: Weekday[]): string {
  if (days.length === 6 && !days.includes("Sun")) return "except Sunday";
  if (days.length === 7) return "every day";
  return days.map((d) => DAY_NAME[d]).join(" and ");
}

/** Plain-English sign text, short enough for a chip. */
export function ruleText(r: CurbRule): string {
  switch (r.kind) {
    case "sweeping":
      return `Street cleaning ${dayRange(r.days)} ${clock12(r.start)}–${clock12(r.end)}`;
    case "school_no_standing":
      return `No standing on school days ${clock12(r.start)}–${clock12(r.end)}`;
    case "metered":
      return `${r.max_hours}-hour meter ${clock12(r.start)}–${clock12(r.end)}, ${dayRange(r.days)}`;
    case "angle_back_in":
      return "Back-in angle parking";
    case "bus_stop":
      return "Bus stop on this side";
  }
}

export interface Moment {
  weekday: Weekday;
  /** Seconds after local midnight. */
  secondOfDay: number;
  schoolDay: boolean;
}

const fmtWeekday = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" });

export function momentOf(startUtc: string, t: number, schoolDay: (weekday: Weekday) => boolean = (d) => d !== "Sat" && d !== "Sun"): Moment {
  const weekday = fmtWeekday.format(new Date(Date.parse(startUtc) + t * 1000)) as Weekday;
  return { weekday, secondOfDay: ((t % 86400) + 86400) % 86400, schoolDay: schoolDay(weekday) };
}

function within(r: { start: string; end: string }, s: number): boolean {
  return s >= localHHMMToT(r.start) && s < localHHMMToT(r.end);
}

/** Why each side is closed to residents at this moment (only sides that are closed appear). */
export function closures(rulesBySide: Partial<Record<SegmentId, readonly CurbRule[]>>, m: Moment): Partial<Record<SegmentId, CurbRule>> {
  const out: Partial<Record<SegmentId, CurbRule>> = {};
  for (const [seg, rules] of Object.entries(rulesBySide) as [SegmentId, readonly CurbRule[]][]) {
    const r = blockingNow(rules, m)[0];
    if (r) out[seg] = r;
  }
  return out;
}

/** Short label for a closed side: "School zone till 6 PM", "Street cleaning till 11 AM". */
export function closedLabel(r: CurbRule): string {
  if (r.kind === "school_no_standing") return `School zone till ${clock12(r.end)}`;
  if (r.kind === "sweeping") return `Street cleaning till ${clock12(r.end)}`;
  return "Closed";
}

/** Rules that stop an ordinary resident parking on this side right now. */
export function blockingNow(rules: readonly CurbRule[], m: Moment): CurbRule[] {
  return rules.filter((r) => {
    if (r.kind === "sweeping") return r.days.includes(m.weekday) && within(r, m.secondOfDay);
    if (r.kind === "school_no_standing") return m.schoolDay && within(r, m.secondOfDay);
    return false;
  });
}

/** Seconds until this side's next street cleaning starts (0 while it is underway), within a week. */
export function nextSweepIn(rules: readonly CurbRule[], m: Moment): number | null {
  let best: number | null = null;
  for (const r of rules) {
    if (r.kind !== "sweeping") continue;
    for (const d of r.days) {
      const ahead = (DAY_ORDER.indexOf(d) - DAY_ORDER.indexOf(m.weekday) + 7) % 7;
      const start = ahead * 86400 + localHHMMToT(r.start);
      const end = ahead * 86400 + localHHMMToT(r.end);
      const wait = m.secondOfDay >= end && ahead === 0 ? start + 7 * 86400 - m.secondOfDay : Math.max(0, start - m.secondOfDay);
      if (best === null || wait < best) best = wait;
    }
  }
  return best;
}
