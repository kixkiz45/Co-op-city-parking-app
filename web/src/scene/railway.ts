/**
 * The Northeast Corridor behind the towers and the Hutchinson River beyond it, both from
 * OpenStreetMap. Trains run on a simple synthetic timetable tied to the scenario clock, so seeking
 * shows the same train in the same place every time.
 */
import type { SiteFixture } from "../contract/types";
import type { Vec2 } from "../domain/geometry";
import { along } from "./ambient";

export interface Track {
  pts: Vec2[];
  cum: number[];
  len: number;
}

/** A train every 12 minutes, alternating direction; about 50 mph through the section. */
export const TRAIN_PERIOD_S = 720;
export const TRAIN_SPEED_M_S = 22;
export const TRAIN_CARS = 7;
export const CAR_LEN_M = 25;
const CAR_GAP_M = 1;

const close = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.5;

function measure(pts: Vec2[]): Track {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  return { pts, cum, len: cum[cum.length - 1]! };
}

/** Joins the mapped rail ways end to end into continuous tracks, longest first. */
export function tracks(site: Pick<SiteFixture, "rails">): Track[] {
  const pieces = (site.rails ?? []).map((r) => r.line.map((p) => [p[0], p[1]] as Vec2)).filter((l) => l.length > 1);
  const chains: Vec2[][] = [];
  while (pieces.length) {
    let chain = pieces.shift()!;
    for (let grew = true; grew; ) {
      grew = false;
      for (let i = 0; i < pieces.length; i++) {
        const p = pieces[i]!;
        const head = chain[0]!;
        const tail = chain[chain.length - 1]!;
        let joined: Vec2[] | null = null;
        if (close(tail, p[0]!)) joined = [...chain, ...p.slice(1)];
        else if (close(tail, p[p.length - 1]!)) joined = [...chain, ...[...p].reverse().slice(1)];
        else if (close(head, p[p.length - 1]!)) joined = [...p, ...chain.slice(1)];
        else if (close(head, p[0]!)) joined = [...[...p].reverse(), ...chain.slice(1)];
        if (joined) {
          chain = joined;
          pieces.splice(i, 1);
          grew = true;
          break;
        }
      }
    }
    chains.push(chain);
  }
  const sorted = chains.map(measure).sort((a, b) => b.len - a.len);
  // Point every track the same way as the longest, so "reversed" means the opposite direction.
  const ref = sorted[0]?.pts[0];
  return sorted.map((t) => {
    const d0 = ref ? Math.hypot(t.pts[0]![0] - ref[0], t.pts[0]![1] - ref[1]) : 0;
    const d1 = ref ? Math.hypot(t.pts[t.pts.length - 1]![0] - ref[0], t.pts[t.pts.length - 1]![1] - ref[1]) : 0;
    return d1 < d0 ? measure([...t.pts].reverse()) : t;
  });
}

export interface CarPose {
  x: number;
  y: number;
  heading: number;
}

/**
 * Where each rail car is at scenario time `t`, or an empty list between trains. Even-numbered runs
 * use the first track one way, odd runs the second track (or the first, reversed) the other way.
 */
export function trainAt(ts: readonly Track[], t: number): CarPose[] {
  if (!ts.length) return [];
  const run = Math.floor(t / TRAIN_PERIOD_S);
  const into = t - run * TRAIN_PERIOD_S;
  const reverse = run % 2 === 1;
  const track = ts[reverse && ts.length > 1 ? 1 : 0]!;
  const trainLen = TRAIN_CARS * (CAR_LEN_M + CAR_GAP_M);
  const head = into * TRAIN_SPEED_M_S;
  if (head - trainLen > track.len) return [];
  const out: CarPose[] = [];
  for (let k = 0; k < TRAIN_CARS; k++) {
    const mid = head - k * (CAR_LEN_M + CAR_GAP_M) - CAR_LEN_M / 2;
    if (mid < 0 || mid > track.len) continue;
    const s = reverse ? track.len - mid : mid;
    const at = along(track, s);
    out.push({ x: at.x, y: at.y, heading: reverse ? at.heading + Math.PI : at.heading });
  }
  return out;
}
