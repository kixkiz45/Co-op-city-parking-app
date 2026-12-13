/**
 * Driving times over the real street network (OpenStreetMap roads in site.json), so "where are you"
 * can rank curb sides by how soon you can reach them. One-way streets are respected. Speeds are
 * typical urban driving speeds, not limits, and are an assumption until measured.
 */
import type { SiteFixture } from "../contract/types";
import type { Vec2 } from "./geometry";

/** Typical driving speed by road kind, m/s (about 14 to 65 km/h). */
export const DRIVE_SPEED: Record<string, number> = {
  motorway: 18, trunk: 15, primary: 12, secondary: 11, tertiary: 10, unclassified: 8, residential: 7, service: 4,
};
/** Getting from a tapped spot to the nearest road (pulling out of a lot or driveway), m/s. */
const OFF_ROAD_SPEED = 3;
/** Roads tried as the start when the nearest one leads nowhere. */
const START_CANDIDATES = 4;

interface Edge {
  a: number;
  b: number;
  speed: number;
  oneway: boolean;
  /** Index of the OSM road this edge belongs to. */
  road: number;
}

export interface RoadGraph {
  nodes: Vec2[];
  edges: Edge[];
  out: { to: number; s: number }[][];
}

export function buildRoadGraph(site: Pick<SiteFixture, "roads">): RoadGraph {
  const index = new Map<string, number>();
  const nodes: Vec2[] = [];
  const id = (p: Vec2) => {
    const k = `${p[0]},${p[1]}`;
    let i = index.get(k);
    if (i === undefined) {
      i = nodes.length;
      nodes.push(p);
      index.set(k, i);
    }
    return i;
  };
  const edges: Edge[] = [];
  site.roads.forEach((r, road) => {
    const speed = DRIVE_SPEED[r.kind];
    if (!speed) return;
    for (let k = 1; k < r.line.length; k++) edges.push({ a: id(r.line[k - 1]!), b: id(r.line[k]!), speed, oneway: r.oneway, road });
  });
  const out: RoadGraph["out"] = nodes.map(() => []);
  for (const e of edges) {
    const s = dist(nodes[e.a]!, nodes[e.b]!) / e.speed;
    out[e.a]!.push({ to: e.b, s });
    if (!e.oneway) out[e.b]!.push({ to: e.a, s });
  }
  return { nodes, edges, out };
}

const dist = (p: Vec2, q: Vec2) => Math.hypot(p[0] - q[0], p[1] - q[1]);

interface Snap {
  edge: Edge;
  /** 0 at edge.a, 1 at edge.b. */
  f: number;
  at: Vec2;
  off: number;
}

/** Closest point on any drivable road. */
export function snap(g: RoadGraph, p: Vec2): Snap {
  return nearestSnaps(g, p, 1)[0]!;
}

/** The nearest point on each of the `k` nearest roads to `p`, nearest first. */
function nearestSnaps(g: RoadGraph, p: Vec2, k: number): Snap[] {
  const all: Snap[] = g.edges.map((edge) => {
    const a = g.nodes[edge.a]!;
    const b = g.nodes[edge.b]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy || 1;
    const f = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
    const at: Vec2 = [a[0] + dx * f, a[1] + dy * f];
    return { edge, f, at, off: dist(p, at) };
  });
  const seen = new Set<number>();
  return all.sort((x, y) => x.off - y.off).filter((x) => !seen.has(x.edge.road) && !!seen.add(x.edge.road)).slice(0, k);
}

export interface Reach {
  /** Seconds of driving to reach the target, or null when no legal route exists in the mapped area. */
  s: number | null;
  /** The route as a polyline from the start to the target (empty when unreachable). */
  path: Vec2[];
}

/**
 * Driving time from `from` to each target point. Dijkstra over the street graph; the start and each
 * target sit part-way along their nearest road, and a one-way road is only driven forwards.
 */
export function driveTimes(g: RoadGraph, from: Vec2, targets: readonly Vec2[]): Reach[] {
  // The nearest road can be a dead end for a car (a one-way ramp, a cut-off service road). Try the
  // next nearest few and keep the start that reaches the most targets, nearest first on a tie.
  let best: Reach[] = [];
  let bestCount = -1;
  for (const start of nearestSnaps(g, from, START_CANDIDATES)) {
    const r = fromStart(g, start, targets);
    const count = r.filter((x) => x.s !== null).length;
    if (count > bestCount) {
      best = r;
      bestCount = count;
    }
    if (count === targets.length) break;
  }
  return best;
}

function fromStart(g: RoadGraph, start: Snap, targets: readonly Vec2[]): Reach[] {
  const n = g.nodes.length;
  const cost = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const edgeS = (e: Edge) => dist(g.nodes[e.a]!, g.nodes[e.b]!) / e.speed;
  const pullOut = start.off / OFF_ROAD_SPEED;
  const heap: [number, number][] = [];
  const push = (node: number, c: number, p: number) => {
    if (c >= cost[node]!) return;
    cost[node] = c;
    prev[node] = p;
    heap.push([c, node]);
    let i = heap.length - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (heap[up]![0] <= heap[i]![0]) break;
      [heap[up], heap[i]] = [heap[i]!, heap[up]!];
      i = up;
    }
  };
  const pop = () => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l]![0] < heap[m]![0]) m = l;
        if (r < heap.length && heap[r]![0] < heap[m]![0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i]!, heap[m]!];
        i = m;
      }
    }
    return top;
  };
  const se = start.edge;
  push(se.b, pullOut + (1 - start.f) * edgeS(se), -2);
  if (!se.oneway) push(se.a, pullOut + start.f * edgeS(se), -2);
  while (heap.length) {
    const [c, node] = pop();
    if (c > cost[node]!) continue;
    for (const { to, s } of g.out[node]!) push(to, c + s, node);
  }
  const trace = (node: number): Vec2[] => {
    const pts: Vec2[] = [];
    for (let i = node; i >= 0; i = prev[i]!) pts.push(g.nodes[i]!);
    pts.push(start.at);
    return pts.reverse();
  };
  return targets.map((t) => {
    const end = snap(g, t);
    const e = end.edge;
    const sameEdge = e === se && (end.f >= start.f || !e.oneway);
    const direct = sameEdge ? pullOut + Math.abs(end.f - start.f) * edgeS(e) : Infinity;
    const viaA = cost[e.a]! + end.f * edgeS(e);
    const viaB = e.oneway ? Infinity : cost[e.b]! + (1 - end.f) * edgeS(e);
    const s = Math.min(direct, viaA, viaB);
    if (!Number.isFinite(s)) return { s: null, path: [] };
    const path = s === direct ? [start.at, end.at] : [...trace(s === viaA ? e.a : e.b), end.at];
    return { s, path };
  });
}

/** WGS84 to the site's local metric frame (+x east, +y north, metres from the anchor). */
export function toLocal(anchor: { lat: number; lon: number }, lat: number, lon: number): Vec2 {
  const k = Math.cos((anchor.lat * Math.PI) / 180);
  return [(lon - anchor.lon) * 111_320 * k, (lat - anchor.lat) * 110_574];
}
