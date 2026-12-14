/**
 * The NYC calendar (calendar fixture, from config/nyc_calendar.json): days that suspend street
 * cleaning or meters, and weekdays the public schools are closed. Mirrors sim/coopsim/calendar.py.
 * Before setCalendar runs, or outside the dates it covers, weekdays are school days and every rule runs.
 */
import type { CalendarFixture } from "../contract/types";

export interface DayStatus {
  aspSuspended: boolean;
  metersSuspended: boolean;
  schoolDay: boolean;
  /** Why street cleaning is off today, if it is. */
  holiday: string | null;
  /** Why schools are closed on a weekday, if they are. */
  schoolClosure: string | null;
}

let calendar: CalendarFixture | null = null;

export function setCalendar(c: CalendarFixture | null): void {
  calendar = c;
}

function school(c: CalendarFixture | null, iso: string, weekend: boolean): [boolean, string | null] {
  if (weekend) return [false, null];
  if (!c) return [true, null];
  if (c.school_years.some((y) => y.first_day <= iso && iso <= y.last_day)) {
    const closed = c.school_closed.find((x) => x.from <= iso && iso <= x.to);
    return closed ? [false, closed.name] : [true, null];
  }
  const first = c.school_years.map((y) => y.first_day).sort()[0]!;
  const last = c.school_years.map((y) => y.last_day).sort().at(-1)!;
  return first <= iso && iso <= last ? [false, "Summer break"] : [true, null];
}

/** Status of a local date (YYYY-MM-DD). */
export function dayStatus(iso: string, weekend: boolean): DayStatus {
  const hit = calendar?.asp_suspended.find((h) => h.date === iso);
  const [schoolDay, schoolClosure] = school(calendar, iso, weekend);
  return { aspSuspended: !!hit, metersSuspended: !!hit?.meters_suspended, schoolDay, holiday: hit?.name ?? null, schoolClosure };
}
