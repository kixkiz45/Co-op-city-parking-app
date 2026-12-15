/**
 * Background life around the loop: through traffic on the nearby roads and people on the
 * footpaths. It is scenery only. It never parks, never touches the curb model or the snapshot,
 * and every position is a pure function of (layout, time) so it needs no state.
 */
import { isHighway } from "./cameraCoverage";
import { isReplayStreet } from "./streetLayout";
import type { GeometryFixture, SiteFixture } from "../contract/types";
import type { Vec2 } from "./geometry";

export interface Lane {
  highway?:boolean;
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
  route?:string;
  highway?:boolean;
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

export function polyline(pts: Vec2[]): { cum: number[]; len: number } {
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

export const near = (pts: Vec2[], r: number) => pts.some((p) => Math.hypot(p[0], p[1]) < r);

/** Ease the heading over the few metres around each street corner. */
function roundCorners(points: Vec2[]): Vec2[] {
  const result = [points[0]!];
  for (let i=1; i<points.length-1; i++) {
    const a=points[i-1]!, b=points[i]!, c=points[i+1]!;
    const ab=Math.hypot(a[0]-b[0],a[1]-b[1]), bc=Math.hypot(c[0]-b[0],c[1]-b[1]);
    if (!ab || !bc) continue;
    const trim=Math.min(4,ab*.4,bc*.4);
    const start:Vec2=[b[0]+(a[0]-b[0])*trim/ab,b[1]+(a[1]-b[1])*trim/ab];
    const end:Vec2=[b[0]+(c[0]-b[0])*trim/bc,b[1]+(c[1]-b[1])*trim/bc];
    for(let step=0;step<=4;step++){
      const t=step/4,u=1-t;
      result.push([u*u*start[0]+2*u*t*b[0]+t*t*end[0],u*u*start[1]+2*u*t*b[1]+t*t*end[1]]);
    }
  }
  result.push(points[points.length-1]!);
  return result;
}

/** Join successive pieces of the same street before laying out its traffic lanes.
 * Keep forks independent so a vehicle never jumps between branches.
 */
export function trafficLanes(site: SiteFixture, loop: GeometryFixture["roads"], radius = 650): Lane[] {
  const lanes: Lane[] = [];
  const roads = site.roads.filter(r => r.line.length > 1 && near(r.line, radius) && !isReplayStreet(r,loop));
  const used = new Set<typeof roads[number]>();
  // Trace the connected two-way route from the school frontage around the homes.
  // Consume its ways so independent through traffic cannot spawn on top of it.
  const names = ["Hutchinson River Parkway East","Boller Avenue","Hunter Avenue","Earhart Lane","Erskine Place"];
  const start = loop.find(r => r.name === names[0])?.start;
  let cursor = start;
  const corridor: Vec2[] = [];
  const pieces: typeof roads = [];
  for (const name of names) {
    const at = cursor;
    if (!at) break;
    const same = (p:Vec2) => p[0]===at[0] && p[1]===at[1];
    const road = roads.find(r => r.name===name && !r.oneway &&
      (same(r.line[0]!) || same(r.line[r.line.length-1]!)));
    if (!road) break;
    const pts = same(road.line[0]!) ? road.line : [...road.line].reverse();
    corridor.push(...(corridor.length ? pts.slice(1) : pts));
    pieces.push(road);
    cursor = pts[pts.length-1];
  }
  // End loops behind the buildings share an interior map node with their approach.
  // Start the ring at that node, circle it once, and exit in the opposite travel lane.
  function returnLoop(approach: Vec2[], name: string) {
    const end = approach[approach.length-1]!;
    const ring = roads.find(r => r.name === name && r.line.length > 3 &&
      r.line[0]!.toString() === r.line[r.line.length-1]!.toString() &&
      r.line.some(p => p[0]===end[0] && p[1]===end[1]));
    if (!ring) return false;
    const vertices = ring.line.slice(0,-1);
    const index = vertices.findIndex(p=>p[0]===end[0] && p[1]===end[1]);
    const circuit = [...vertices.slice(index+1),...vertices.slice(0,index+1)];
    const path = [...approach,...circuit,...approach.slice(0,-1).reverse()];
    const pts = roundCorners(offsetLine(path,1.65));
    lanes.push({pts,...polyline(pts),speed:6.5,gap:49,phase:lanes.length*17});
    used.add(ring);
    return true;
  }
  if (pieces.length===names.length) {
    for (const road of pieces) used.add(road);
    if (!returnLoop(corridor,"Erskine Place")) {
      for (const line of [corridor,[...corridor].reverse()]) {
        const pts = roundCorners(offsetLine(line,1.8));
        lanes.push({pts,...polyline(pts),speed:7.2,gap:48,phase:lanes.length*21});
      }
    }
  }
  for (const road of roads) {
    if ((road.name === "Elgar Place" || road.name === "Erdman Place") && !road.oneway &&
        road.line[0]!.toString() !== road.line[road.line.length-1]!.toString() &&
        returnLoop(road.line,road.name)) used.add(road);
  }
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
      if (len > 20) lanes.push({ highway:isHighway(r.kind), pts, cum, len, speed: speed * (0.92 + 0.04 * (n % 4)), gap, phase: (idx * 37 + n * 13) % gap });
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
export function trafficAt(lanes: readonly Lane[], t: number, level: number, max: number, count?:{quarterHour:number;contains:(x:number,y:number)=>boolean}): Mover[] {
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
      const sample=unit(li,car);
      if ((!count || lane.highway) && sample>=keep)continue;
      const position = s + (unit(li + 101, car) - 0.5) * lane.gap * 0.32;
      if (position < 0 || position > lane.len) continue;
      const pose=along(lane,position);
      const threshold=count && !lane.highway && Math.sin(pose.heading)<0 && count.contains(pose.x,pose.y)
        ? Math.min(1,count.quarterHour*lane.gap/(900*lane.speed)) : keep;
      if(sample>=threshold)continue;
      const key = li * 7919 + (((car % 7919) + 7919) % 7919);
      out.push({ ...pose, highway:lane.highway, key, ...(key % POLICE_EVERY === 0 ? { police: true } : {}) });
    }
  });
  // A crowded scene must not starve streets near the end of the map file.
  if (out.length > max) {
    out.sort((a,b) => unit(19,a.key) - unit(19,b.key));
    out.length = max;
  }
  return out;
}

