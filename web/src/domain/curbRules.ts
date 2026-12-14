/**
 * Posted NYC DOT curb rules (from config/curb_rules.json via the geometry fixture), in plain words,
 * and which of them apply at a given scenario moment. Scenarios start at local midnight, so
 * seconds-of-day come straight from the scenario clock.
 */
import type { CurbRule, SegmentId, Weekday } from "../contract/types";
import { dayStatus, type DayStatus } from "./calendar";
import { localHHMMToT } from "./time";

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

export interface Moment extends DayStatus {
  startUtc: string;
  /** Scenario seconds. */
  t: number;
  weekday: Weekday;
  /** Seconds after local midnight. */
  secondOfDay: number;
}

const fmtDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", weekday: "short", year: "numeric", month: "2-digit", day: "2-digit" });

/** The local day at scenario time t: weekday, date status (holidays, school closures), time of day. */
export function momentOf(startUtc: string, t: number): Moment {
  const parts = Object.fromEntries(fmtDay.formatToParts(new Date(Date.parse(startUtc) + t * 1000)).map((p) => [p.type, p.value]));
  const weekday = parts.weekday as Weekday;
  const iso = `${parts.year}-${parts.month}-${parts.day}`;
  return { startUtc, t, weekday, secondOfDay: ((t % 86400) + 86400) % 86400, ...dayStatus(iso, weekday === "Sat" || weekday === "Sun") };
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
    if (r.kind === "sweeping") return !m.aspSuspended && r.days.includes(m.weekday) && within(r, m.secondOfDay);
    if (r.kind === "school_no_standing") return m.schoolDay && within(r, m.secondOfDay);
    return false;
  });
}

/** Seconds until this side's next street cleaning starts (0 while it is underway), within two weeks. Skips suspended days. */
export function nextSweepIn(rules: readonly CurbRule[], m: Moment): number | null {
  const sweeps = rules.filter((r): r is Extract<CurbRule, { kind: "sweeping" }> => r.kind === "sweeping");
  if (!sweeps.length) return null;
  const day0 = m.t - m.secondOfDay;
  for (let k = 0; k < 14; k++) {
    const day = momentOf(m.startUtc, day0 + k * 86400 + 12 * 3600);
    if (day.aspSuspended) continue;
    let best: number | null = null;
    for (const r of sweeps) {
      if (!r.days.includes(day.weekday)) continue;
      const start = k * 86400 + localHHMMToT(r.start);
      const end = k * 86400 + localHHMMToT(r.end);
      if (end <= m.secondOfDay) continue;
      const wait = Math.max(0, start - m.secondOfDay);
      if (best === null || wait < best) best = wait;
    }
    if (best !== null) return best;
  }
  return null;
}

/** One line about today's calendar when it changes the posted rules, else null. */
export function dayNotice(m: Moment): string | null {
  const parts: string[] = [];
  if (m.aspSuspended) {
    parts.push(`Alternate side parking is suspended today (${m.holiday}): no street cleaning. ${m.metersSuspended ? "Meters are off too." : "Meters still run."}`);
  }
  if (m.schoolClosure) {
    const why = m.schoolClosure === m.holiday ? "" : ` (${m.schoolClosure})`;
    parts.push(`Schools are closed${why}, so the school-day zone is open.`);
  }
  return parts.length ? parts.join(" ") : null;
}
