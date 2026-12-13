/**
 * Background life around the loop: through traffic on the nearby roads and people on the
 * footpaths. It is scenery only. It never parks, never touches the curb model or the snapshot,
 * and every position is a pure function of (layout, time) so it needs no state.
 */
import type { SiteFixture } from "../contract/types";
import type { Vec2 } from "../domain/geometry";

export interface Lane {
  pts: Vec2[];
  /** Cumulative distance at each point. */
  cum: number[];
  len: number;
  speed: number;
  /** Metres between vehicles at full daytime traffic. */
  gap: number;
  phase: number;
}

export interface Mover {
  x: number;
  y: number;
  heading: number;
  /** Stable per-mover number for colour and size. */
  key: number;
  /** Metres per second, for people (drives the walk or jog animation's pace). */
  speed?: number;
  /** A jogger rather than a walker. */
  jog?: boolean;
}

const SPEED: Record<string, number> = { motorway: 22, trunk: 18, primary: 14, secondary: 12, tertiary: 11, unclassified: 9, residential: 8, service: 5 };
const GAP: Record<string, number> = { motorway: 45, trunk: 55, primary: 70, secondary: 80, tertiary: 90, unclassified: 140, residential: 170, service: 220 };

function polyline(pts: Vec2[]): { cum: number[]; len: number } {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  return { cum, len: cum[cum.length - 1]! };
}

/** Shifts a polyline sideways (positive = right of travel). */
export function offsetLine(pts: Vec2[], d: number): Vec2[] {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)]!;
    const b = pts[Math.min(pts.length - 1, i + 1)]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [p[0] + ((b[1] - a[1]) / l) * d, p[1] - ((b[0] - a[0]) / l) * d];
  });
}

/** Point and heading at distance `s` along a lane. */
export function along(lane: Pick<Lane, "pts" | "cum">, s: number): { x: number; y: number; heading: number } {
  const { pts, cum } = lane;
  let i = 1;
  while (i < cum.length - 1 && cum[i]! < s) i++;
  const a = pts[i - 1]!;
  const b = pts[i]!;
  const seg = cum[i]! - cum[i - 1]! || 1;
  const k = Math.min(1, Math.max(0, (s - cum[i - 1]!) / seg));
  return { x: a[0] + (b[0] - a[0]) * k, y: a[1] + (b[1] - a[1]) * k, heading: Math.atan2(b[1] - a[1], b[0] - a[0]) };
}

const near = (pts: Vec2[], r: number) => pts.some((p) => Math.hypot(p[0], p[1]) < r);

/**
 * Traffic lanes for every drawn road within `radius` of the loop centre, except the loop's own
 * streets (`exclude`), whose cars come from the simulation. One-way roads get one lane per 3.6 m of
 * width; two-way roads get one lane each way.
 */
export function trafficLanes(site: SiteFixture, exclude: ReadonlySet<string>, radius = 480): Lane[] {
  const lanes: Lane[] = [];
  site.roads.forEach((r, idx) => {
    if (r.name && exclude.has(r.name)) return;
    if (r.line.length < 2 || !near(r.line, radius)) return;
    const speed = SPEED[r.kind] ?? 8;
    const gap = GAP[r.kind] ?? 200;
    const make = (pts: Vec2[], n: number) => {
      const { cum, len } = polyline(pts);
      if (len > 20) lanes.push({ pts, cum, len, speed: speed * (0.92 + 0.04 * (n % 4)), gap, phase: (idx * 37 + n * 13) % gap });
    };
    if (r.oneway) {
      const n = Math.max(1, Math.round(r.width_m / 3.6));
      for (let k = 0; k < n; k++) make(offsetLine(r.line, (k - (n - 1) / 2) * 3.4), k);
    } else {
      const off = Math.max(1.6, r.width_m / 4);
      make(offsetLine(r.line, off), 0);
      make(offsetLine([...r.line].reverse(), off), 1);
    }
  });
  return lanes;
}

/** Share of daytime traffic at a given time of day (seconds after midnight). */
export function trafficLevel(secondsOfDay: number): number {
  const h = (((secondsOfDay / 3600) % 24) + 24) % 24;
  const peak = (c: number, w: number) => Math.exp(-(((h - c) / w) ** 2));
  return Math.min(1, 0.18 + 0.55 * peak(8, 1.6) + 0.6 * peak(17.5, 2) + 0.35 * peak(13, 3.5));
}

/** A stable 0..1 value per car, so thinning picks the same cars every frame. */
function unit(lane: number, car: number): number {
  const x = Math.sin(lane * 127.1 + car * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Vehicles on all lanes at wall-clock time `t` seconds. Each lane has fixed slots `lane.gap` apart
 * that drive at the lane's speed; `level` (0..1) and the `max` budget only decide which slots hold a
 * car. So a change in traffic adds or removes cars but never moves one (no jumps).
 */
export function trafficAt(lanes: readonly Lane[], t: number, level: number, max: number): Mover[] {
  const out: Mover[] = [];
  const slots = lanes.reduce((n, l) => n + l.len / l.gap, 0);
  const keep = Math.min(Math.max(0.15, level), max / Math.max(1, slots));
  lanes.forEach((lane, li) => {
    const travelled = t * lane.speed + lane.phase;
    const first = Math.floor(travelled / lane.gap);
    for (let s = travelled - first * lane.gap, k = 0; s < lane.len && out.length < max; s += lane.gap, k++) {
      const car = first - k;
      if (unit(li, car) >= keep) continue;
      out.push({ ...along(lane, s), key: li * 7919 + (((car % 7919) + 7919) % 7919) });
    }
  });
  return out;
}

export interface Walk {
  pts: Vec2[];
  cum: number[];
  len: number;
  people: { start: number; speed: number; side: number; key: number; jog: boolean }[];
}

/** People on the footpaths within `radius`: about one per `spacing` metres, each walking back and forth. */
export function walks(site: SiteFixture, radius = 260, spacing = 45): Walk[] {
  const out: Walk[] = [];
  site.paths.forEach((p, idx) => {
    if (p.line.length < 2 || !near(p.line, radius)) return;
    const { cum, len } = polyline(p.line);
    if (len < 12) return;
    const n = Math.max(1, Math.round(len / spacing));
    const people = Array.from({ length: n }, (_, k) => {
      const key = idx * 131 + k * 17;
      // About one in eight is out for a run.
      const jog = key % 8 === 3;
      return { start: ((key * 7.31) % 1) * 2 * len, speed: jog ? 2.6 + ((key % 5) / 5) * 0.6 : 1.1 + ((key % 7) / 7) * 0.5, side: (key % 2 ? 1 : -1) * 0.7, key, jog };
    });
    out.push({ pts: p.line, cum, len, people });
  });
  return out;
}

/** Where everyone is at time `t`; `level` (0..1) thins the crowd at night. */
export function peopleAt(ws: readonly Walk[], t: number, level: number, max: number): Mover[] {
  const out: Mover[] = [];
  for (const w of ws) {
    for (const p of w.people) {
      if (out.length >= max) return out;
      if ((p.key % 100) / 100 >= level) continue;
      // Ping-pong: walk to the end, turn round, walk back.
      const d = (p.start + t * p.speed) % (2 * w.len);
      const back = d > w.len;
      const s = back ? 2 * w.len - d : d;
      const at = along(w, s);
      const heading = back ? at.heading + Math.PI : at.heading;
      out.push({ x: at.x - Math.sin(heading) * p.side, y: at.y + Math.cos(heading) * p.side, heading, key: p.key, speed: p.speed, jog: p.jog });
    }
  }
  return out;
}
