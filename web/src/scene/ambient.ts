/**
 * Background life around the loop: through traffic on the nearby roads and people on the
 * footpaths. It is scenery only. It never parks, never touches the curb model or the snapshot,
 * and every position is a pure function of (layout, time) so it needs no state.
 */
import { mallPromenades } from "./einsteinMall";
import { isReplayStreet } from "../domain/streetLayout";
import type { GeometryFixture, SiteFixture } from "../contract/types";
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
  /** A police car (white, with a flashing light bar). */
  police?: boolean;
}

/** About one through car in this many is a police patrol. */
export const POLICE_EVERY = 23;

const SPEED: Record<string, number> = { motorway: 22, trunk: 18, primary: 14, secondary: 12, tertiary: 11, unclassified: 9, residential: 8, service: 5 };
const GAP: Record<string, number> = { motorway: 45, trunk: 55, primary: 70, secondary: 80, tertiary: 50, unclassified: 90, residential: 76, service: 145 };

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

/** Join successive pieces of the same street before laying out its traffic lanes.
 * Keep forks independent so a vehicle never jumps between branches.
 */
export function trafficLanes(site: SiteFixture, loop: GeometryFixture["roads"], radius = 650): Lane[] {
  const lanes: Lane[] = [];
  const roads = site.roads.filter(r => r.line.length > 1 && near(r.line, radius) && !isReplayStreet(r,loop));
  const used = new Set<typeof roads[number]>();
  roads.forEach((r, idx) => {
    if (used.has(r)) return;
    used.add(r);
    const line = [...r.line];
    if (r.name) {
      const compatible = roads.filter(other => other.name === r.name && other.kind === r.kind &&
        other.oneway === r.oneway && other.width_m === r.width_m);
      for (const append of [true,false]) {
        while (true) {
          const end = append ? line[line.length-1]! : line[0]!;
          const matches = compatible.flatMap(other => {
            if (used.has(other)) return [];
            const pts = other.line, first = pts[0]!, last = pts[pts.length-1]!;
            const same = (p: Vec2) => p[0] === end[0] && p[1] === end[1];
            if (same(append ? first : last)) return [{other, pts}];
            if (!r.oneway && same(append ? last : first)) return [{other,pts:[...pts].reverse()}];
            return [];
          });
          if (matches.length !== 1) break;
          const {other,pts} = matches[0]!;
          used.add(other);
          if (append) line.push(...pts.slice(1));
          else line.unshift(...pts.slice(0,-1));
        }
      }
    }
    const speed = SPEED[r.kind] ?? 8;
    const gap = GAP[r.kind] ?? 200;
    const make = (pts: Vec2[], n: number) => {
      const { cum, len } = polyline(pts);
      if (len > 20) lanes.push({ pts, cum, len, speed: speed * (0.92 + 0.04 * (n % 4)), gap, phase: (idx * 37 + n * 13) % gap });
    };
    if (r.oneway) {
      const n = Math.max(1, Math.round(r.width_m / 3.6));
      for (let k = 0; k < n; k++) make(offsetLine(line, (k - (n - 1) / 2) * 3.4), k);
    } else {
      const off = Math.max(1.6, r.width_m / 4);
      make(offsetLine(line, off), 0);
      make(offsetLine([...line].reverse(), off), 1);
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
    // A bounded pace change shared by a lane keeps following vehicles in order.
    const phase = li * 1.71;
    const travelled = t * lane.speed + lane.phase + lane.speed * 0.7 * (Math.sin(t/13 + phase) - Math.sin(phase));
    const first = Math.floor(travelled / lane.gap) + 1;
    for (let s = travelled - first * lane.gap, k = 0; s < lane.len + lane.gap * .16; s += lane.gap, k++) {
      const car = first - k;
      if (unit(li, car) >= keep) continue;
      const position = s + (unit(li + 101, car) - 0.5) * lane.gap * 0.32;
      if (position < 0 || position > lane.len) continue;
      const key = li * 7919 + (((car % 7919) + 7919) % 7919);
      out.push({ ...along(lane, position), key, ...(key % POLICE_EVERY === 0 ? { police: true } : {}) });
    }
  });
  // A crowded scene must not starve streets near the end of the map file.
  if (out.length > max) {
    out.sort((a,b) => unit(19,a.key) - unit(19,b.key));
    out.length = max;
  }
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
  const out: Walk[] = mallPromenades.map((pts, row) => {
    const {cum,len} = polyline(pts);
    const people = Array.from({length: 14}, (_, i) => ({
      start: (i + .35) * 2 * len / 14, speed: .85 + ((i * 7) % 11) / 16,
      side: .55, key: 900000 + row * 100 + i * 37, jog: false
    }));
    return {pts,cum,len,people};
  });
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

/** A mapped basketball court: its centre, long axis and half sizes (metres). */
export interface Court {
  cx: number;
  cy: number;
  /** Unit vector along the court's length, hoop to hoop. */
  ux: number;
  uy: number;
  halfLen: number;
  halfWid: number;
  index: number;
}

/** Basketball courts from the site's `sport=basketball` areas, as oriented rectangles. */
export function courts(site: SiteFixture): Court[] {
  return site.areas
    .filter((a) => a.sport === "basketball" && a.ring.length >= 4)
    .map((a, index) => {
      const r = a.ring;
      const cx = r.reduce((n, p) => n + p[0], 0) / r.length;
      const cy = r.reduce((n, p) => n + p[1], 0) / r.length;
      // The longest edge gives the court's direction.
      let best = 0;
      let ux = 1;
      let uy = 0;
      r.forEach((p, i) => {
        const q = r[(i + 1) % r.length]!;
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (l > best) [best, ux, uy] = [l, (q[0] - p[0]) / l, (q[1] - p[1]) / l];
      });
      const proj = (p: Vec2, ax: number, ay: number) => (p[0] - cx) * ax + (p[1] - cy) * ay;
      const halfLen = Math.max(...r.map((p) => Math.abs(proj(p, ux, uy))));
      const halfWid = Math.max(...r.map((p) => Math.abs(proj(p, -uy, ux))));
      return { cx, cy, ux, uy, halfLen, halfWid, index };
    });
}

/** Players on a court at hour `h`: none overnight, a pickup game in the afternoon and evening. */
export function playersOnCourt(court: Court, h: number): number {
  if (h < 7.5 || h >= 21.5) return 0;
  const evening = h >= 15 && h < 20.5;
  // Courts alternate so they are not identical: one runs 5-on-5 at peak, the other a smaller game.
  const peak = court.index % 2 === 0 ? 10 : 6;
  return evening ? peak : h >= 11 && h < 15 ? 4 : 2;
}

function courtPoint(c: Court, along: number, across: number): Vec2 {
  return [c.cx + c.ux * along - c.uy * across, c.cy + c.uy * along + c.ux * across];
}

/**
 * A pickup game at wall-clock time `t`: the play swings from one end of the court to the other and
 * back, and each player runs a lane around it. Positions are a pure function of time, like the
 * rest of the ambient scene. `secondsOfDay` sets how many are playing.
 */
export function gameAt(cs: readonly Court[], t: number, secondsOfDay: number): { players: Mover[]; balls: { x: number; y: number; h: number }[] } {
  const h = (((secondsOfDay / 3600) % 24) + 24) % 24;
  const players: Mover[] = [];
  const balls: { x: number; y: number; h: number }[] = [];
  for (const c of cs) {
    const n = playersOnCourt(c, h);
    if (!n) continue;
    // Where the play is along the court, -1..1: a possession takes about 14 s each way.
    const play = (time: number) => Math.sin((time + c.index * 5) * 0.22) * 0.62 + Math.sin((time + c.index * 3) * 0.61) * 0.12;
    const spot = (k: number, time: number): Vec2 => {
      const lane = n === 1 ? 0 : (k / (n - 1)) * 2 - 1;
      const along = (play(time) + Math.sin(time * (0.9 + k * 0.13) + k * 1.7) * 0.16) * c.halfLen;
      const across = (lane * 0.62 + Math.sin(time * (0.7 + k * 0.11) + k * 2.3) * 0.18) * c.halfWid;
      return courtPoint(c, Math.max(-c.halfLen + 1, Math.min(c.halfLen - 1, along)), Math.max(-c.halfWid + 0.8, Math.min(c.halfWid - 0.8, across)));
    };
    for (let k = 0; k < n; k++) {
      const [x, y] = spot(k, t);
      const [x2, y2] = spot(k, t + 0.2);
      const speed = Math.hypot(x2 - x, y2 - y) / 0.2;
      // Standing still they still face the play, which runs along the court.
      const heading = speed > 0.15 ? Math.atan2(y2 - y, x2 - x) : Math.atan2(c.uy, c.ux) * (k % 2 ? 1 : -1);
      players.push({ x, y, heading, key: 900000 + c.index * 100 + k, speed: Math.max(0.4, speed), jog: speed > 1.8 });
    }
    // The ball handler changes every 6 seconds; the ball bounces beside them (dribbling).
    const handler = players[players.length - n + (Math.floor(t / 6 + c.index) % n)]!;
    const bounce = Math.abs(Math.sin(t * 5.5));
    balls.push({ x: handler.x + Math.cos(handler.heading - 0.6) * 0.45, y: handler.y + Math.sin(handler.heading - 0.6) * 0.45, h: 0.12 + bounce * 0.85 });
  }
  return { players, balls };
}
