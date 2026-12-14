/**
 * "I parked here": when the posted signs say the car has to move, and when to remind the driver.
 * Pure functions of (rules, scenario clock, NYC calendar), so seeking the clock replays the same reminders.
 * Holidays that suspend street cleaning or meters skip that day's deadline.
 * Scenario t is seconds after the scenario's local midnight and may run past the first day.
 */
import type { CurbRule } from "../contract/types";
import { clock12, momentOf } from "./curbRules";
import { localHHMMToT } from "./time";

export interface ParkedCar {
  segment: string;
  parkedT: number;
}

export type DeadlineKind = "sweeping" | "school_no_standing" | "metered";

export interface MoveDeadline {
  kind: DeadlineKind;
  /** Scenario seconds when the car must be gone (or the meter must be paid). */
  atT: number;
  /** When the rule stops applying; after this the deadline no longer matters. */
  endT: number;
  /** The car is already where a sign forbids it. */
  now: boolean;
  why: string;
}

export interface Reminder {
  atT: number;
  deadline: MoveDeadline;
  text: string;
}

const DAY = 86400;
/** Two weeks and a day, so a skipped holiday still finds the next week's rule. */
const LOOKAHEAD_DAYS = 15;
/** Evening-before nudge for next-morning rules, and the last call before any deadline. */
const EVENING_HHMM = "20:00";
const LAST_CALL_S = 3600;

/** The deadline that matters at `asOf`: the earliest one whose rule has not ended yet. */
export function currentDeadline(deadlines: readonly MoveDeadline[], asOf: number): MoveDeadline | null {
  return deadlines.find((d) => asOf < d.endT) ?? null;
}

/** Each rule's next moment the car has to be gone, earliest first. Angle parking and bus stops never move a parked car. */
export function moveDeadlines(rules: readonly CurbRule[], startUtc: string, parkedT: number): MoveDeadline[] {
  const out: MoveDeadline[] = [];
  const day0 = Math.floor(parkedT / DAY) * DAY;
  for (const r of rules) {
    if (r.kind !== "sweeping" && r.kind !== "school_no_standing" && r.kind !== "metered") continue;
    for (let k = 0; k < LOOKAHEAD_DAYS; k++) {
      const dayStart = day0 + k * DAY;
      const day = momentOf(startUtc, dayStart + 12 * 3600);
      const applies =
        r.kind === "school_no_standing" ? day.schoolDay : r.days.includes(day.weekday) && !(r.kind === "sweeping" ? day.aspSuspended : day.metersSuspended);
      if (!applies) continue;
      const from = dayStart + localHHMMToT(r.start);
      const to = dayStart + localHHMMToT(r.end);
      if (to <= parkedT) continue;
      if (r.kind === "metered") {
        // Parked inside the meter window: the time limit runs from now. Parked before it: pay or move when it starts.
        const inside = parkedT >= from;
        const limit = inside ? parkedT + r.max_hours * 3600 : from;
        if (inside && limit >= to) continue; // the limit outlasts the meter hours: nothing to do today
        out.push({ kind: "metered", atT: limit, endT: to, now: false, why: inside ? `${r.max_hours}-hour meter runs out` : `Meter starts at ${clock12(r.start)} (${r.max_hours}-hour limit)` });
      } else {
        const now = parkedT >= from;
        out.push({
          kind: r.kind,
          atT: now ? parkedT : from,
          endT: to,
          now,
          why: r.kind === "sweeping" ? `Street cleaning ${clock12(r.start)}–${clock12(r.end)}` : `School zone ${clock12(r.start)}–${clock12(r.end)}`,
        });
      }
      break;
    }
  }
  return out.sort((a, b) => a.atT - b.atT);
}

/** In-app reminders for the first deadline of each kind: the evening before (for morning rules a day ahead) and one hour before. */
export function reminders(deadlines: readonly MoveDeadline[], parkedT: number): Reminder[] {
  const out: Reminder[] = [];
  for (const d of deadlines) {
    if (d.now) {
      out.push({ atT: parkedT, deadline: d, text: `Move now: ${d.why.replace(/^./, (c) => c.toLowerCase())} is on.` });
      continue;
    }
    const evening = Math.floor(d.atT / DAY) * DAY - DAY + localHHMMToT(EVENING_HHMM);
    if (d.kind !== "metered" && evening > parkedT) out.push({ atT: evening, deadline: d, text: `Tomorrow: ${d.why.replace(/^./, (c) => c.toLowerCase())}. Move your car before it starts.` });
    const lastCall = d.atT - LAST_CALL_S;
    out.push({ atT: Math.max(parkedT, lastCall), deadline: d, text: d.kind === "metered" ? `${d.why} in about an hour.` : `${d.why} starts in about an hour. Move your car.` });
  }
  return out.sort((a, b) => a.atT - b.atT);
}

const KEY = "coop-parked";

/** The car is remembered on this device only, per scenario. */
export function loadParked(scenarioId: string, storage: Pick<Storage, "getItem"> | null = globalThis.localStorage ?? null): ParkedCar | null {
  try {
    const all = JSON.parse(storage?.getItem(KEY) ?? "{}") as Record<string, ParkedCar>;
    const p = all[scenarioId];
    return p && typeof p.segment === "string" && Number.isFinite(p.parkedT) ? p : null;
  } catch {
    return null;
  }
}

export function saveParked(scenarioId: string, car: ParkedCar | null, storage: Pick<Storage, "getItem" | "setItem"> | null = globalThis.localStorage ?? null): void {
  if (!storage) return;
  let all: Record<string, ParkedCar> = {};
  try {
    all = JSON.parse(storage.getItem(KEY) ?? "{}");
  } catch {
    all = {};
  }
  if (car) all[scenarioId] = car;
  else delete all[scenarioId];
  storage.setItem(KEY, JSON.stringify(all));
}
