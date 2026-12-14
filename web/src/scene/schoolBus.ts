/**
 * Yellow school buses at P.S. 160 on school days: they come down Einstein Loop South, pull in to
 * the school-side curb (posted "No standing school days 7 AM to 6 PM", so it is free for them),
 * wait with their red lights flashing while children get on or off, and drive on.
 *
 * Scenery only, like ambient.ts: a pure function of the scenario clock, never part of the curb
 * model. The times are a typical New York City elementary school day, not a published schedule.
 */
import type { RoadId, SegmentId } from "../contract/types";
import type { LoopGeometry } from "../domain/geometry";

export interface BusPose {
  x: number;
  y: number;
  heading: number;
  /** Stopped at the curb with red lights flashing. */
  loading: boolean;
  key: number;
}

/** Road and stop positions (metres along the road) for the buses, front to back. */
export const SCHOOL_ROAD: RoadId = "D";
export const SCHOOL_SIDE: SegmentId = "D-out";
const STOPS_S = [150, 134, 118];
/** First bus reaches the curb at these times (seconds after midnight); the others follow every 4 minutes. */
const RUNS = [
  { arrive: 7 * 3600 + 25 * 60, dwell: 9 * 60 },
  { arrive: 14 * 3600 + 20 * 60, dwell: 14 * 60 },
];
const GAP_S = 4 * 60;
/** Seconds to drive in from the start of the road, and out to its end. */
const DRIVE_IN = 30;
const DRIVE_OUT = 14;

const smooth = (k: number) => k * k * (3 - 2 * k);

/** Where each school bus is at `secondOfDay`, or none outside the runs and on days without school. */
export function schoolBusesAt(geo: LoopGeometry, secondOfDay: number, schoolDay: boolean): BusPose[] {
  if (!schoolDay) return [];
  const t = ((secondOfDay % 86400) + 86400) % 86400;
  const len = geo.roadLength(SCHOOL_ROAD);
  const curb = geo.sideOffset(SCHOOL_SIDE);
  const heading = geo.heading(SCHOOL_ROAD);
  const out: BusPose[] = [];
  RUNS.forEach((run, r) => {
    STOPS_S.forEach((stopS, k) => {
      const atCurb = run.arrive + k * GAP_S;
      // All of this run's buses leave together once the last one has loaded.
      const leave = run.arrive + (STOPS_S.length - 1) * GAP_S + run.dwell;
      const key = r * 10 + k;
      if (t >= atCurb - DRIVE_IN && t < atCurb) {
        const p = smooth((t - (atCurb - DRIVE_IN)) / DRIVE_IN);
        const [x, y] = geo.pointAt(SCHOOL_ROAD, stopS * p, curb * Math.min(1, p * 1.4));
        out.push({ x, y, heading, loading: false, key });
      } else if (t >= atCurb && t < leave) {
        const [x, y] = geo.pointAt(SCHOOL_ROAD, stopS, curb);
        out.push({ x, y, heading, loading: true, key });
      } else if (t >= leave && t < leave + DRIVE_OUT + k * 4) {
        // The front bus pulls out first; each one behind follows four seconds later.
        const k2 = Math.max(0, Math.min(1, (t - leave - k * 4) / DRIVE_OUT));
        const p = k2 * k2;
        const [x, y] = geo.pointAt(SCHOOL_ROAD, stopS + (len + 20 - stopS) * p, curb * (1 - Math.min(1, p * 3)));
        out.push({ x, y, heading, loading: k2 === 0, key });
      }
    });
  });
  return out;
}
