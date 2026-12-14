/** Local-frame placement shared by the 2D schematic and the 3D scene (mirrors sim/coopsim/geometry.py). */
import type { GeometryFixture, RoadId, SegmentId } from "../contract/types";

export type Vec2 = [number, number];

const ANGLED_REACH_M = 1.1;

export class LoopGeometry {
  private readonly roads: Map<RoadId, GeometryFixture["roads"][number]>;
  private readonly segs: Map<SegmentId, GeometryFixture["segments"][number]>;
  readonly order: RoadId[];

  constructor(readonly g: GeometryFixture) {
    this.roads = new Map(g.roads.map((r) => [r.road_id, r]));
    this.segs = new Map(g.segments.map((s) => [s.segment_id, s]));
    this.order = g.roads.map((r) => r.road_id);
  }

  road(id: RoadId) {
    return this.roads.get(id)!;
  }
  segment(id: SegmentId) {
    return this.segs.get(id)!;
  }
  roadLength(id: RoadId): number {
    const r = this.road(id);
    return Math.hypot(r.end[0] - r.start[0], r.end[1] - r.start[1]);
  }
  direction(id: RoadId): Vec2 {
    const r = this.road(id);
    const len = this.roadLength(id);
    return [(r.end[0] - r.start[0]) / len, (r.end[1] - r.start[1]) / len];
  }
  /** Unit normal toward the loop centre (clockwise loop: right-hand side of travel). */
  innerNormal(id: RoadId): Vec2 {
    const [dx, dy] = this.direction(id);
    return [dy, -dx];
  }
  pointAt(id: RoadId, s: number, offset = 0): Vec2 {
    const r = this.road(id);
    const [dx, dy] = this.direction(id);
    const [nx, ny] = this.innerNormal(id);
    return [r.start[0] + dx * s + nx * offset, r.start[1] + dy * s + ny * offset];
  }
  sideOffset(seg: SegmentId): number {
    return this.segment(seg).side === "inner" ? this.g.curb_offset_m : -this.g.curb_offset_m;
  }
  slotS(seg: SegmentId, slot: number): number {
    const s = this.segment(seg);
    return s.from_s + ((slot + 0.5) * (s.to_s - s.from_s)) / s.capacity;
  }
  /** D-in is the resident-described school-facing layout. Other angled rows come from posted signs. */
  parksAngled(seg: SegmentId): boolean {
    return seg === "D-in" || !!this.segment(seg).curb_rules?.rules.some((r) => r.kind === "angle_back_in");
  }
  slotPoint(seg: SegmentId, slot: number): Vec2 {
    const s = this.segment(seg);
    const off = this.sideOffset(seg);
    // An angled car reaches further from the curb, so its centre sits about a metre further out.
    const reach = this.parksAngled(seg) ? off - Math.sign(off) * ANGLED_REACH_M : off;
    return this.pointAt(s.road_id, this.slotS(seg, slot), reach);
  }
  /** Which way a parked car faces: along the road, or (backed in) 45 degrees toward the street. */
  parkedHeading(seg: SegmentId): number {
    const h = this.heading(this.segment(seg).road_id);
    return this.parksAngled(seg) ? h + Math.sign(this.sideOffset(seg)) * (Math.PI / 4) : h;
  }
  midpoint(seg: SegmentId, extraOffset = 0): Vec2 {
    const s = this.segment(seg);
    const off = this.sideOffset(seg);
    return this.pointAt(s.road_id, (s.from_s + s.to_s) / 2, off + Math.sign(off) * extraOffset);
  }
  nextRoad(id: RoadId): RoadId {
    return this.order[(this.order.indexOf(id) + 1) % this.order.length]!;
  }
  /** Heading angle (radians, from +x) of travel on a road. */
  heading(id: RoadId): number {
    const [dx, dy] = this.direction(id);
    return Math.atan2(dy, dx);
  }
}
