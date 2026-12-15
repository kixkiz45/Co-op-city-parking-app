/**
 * Where each vehicle is drawn at display time `t`. A pure projection of the event stream: it reads
 * events and geometry and never changes occupancy (VIS-02). Parked cars always sit on the slot the
 * snapshot says they hold, so the scene and the list can never disagree on counts.
 */
import type { RoadId, SimEvent } from "../contract/types";
import type { LoopGeometry, Vec2 } from "./geometry";
import type { Snapshot, VehicleView } from "./replay";

export interface Pose {
  bay?:string;street?:string;
  id: string;
  x: number;
  y: number;
  heading: number;
  state: VehicleView["state"];
  profile?: VehicleView["profile"];
}

export class MotionIndex {
  private readonly byVehicle = new Map<string, SimEvent[]>();

  constructor(events: readonly SimEvent[], private readonly geo: LoopGeometry) {
    for (const e of events) {
      if (!e.vehicle_id) continue;
      const list = this.byVehicle.get(e.vehicle_id);
      if (list) list.push(e);
      else this.byVehicle.set(e.vehicle_id, [e]);
    }
  }

  eventsOf(id: string): readonly SimEvent[] {
    return this.byVehicle.get(id) ?? [];
  }

  private next(v: VehicleView): SimEvent | undefined {
    const list = this.byVehicle.get(v.id);
    if (!list) return undefined;
    const i = list.findIndex((e) => e.seq === v.lastEventSeq);
    return i >= 0 ? list[i + 1] : undefined;
  }

  /** The road a seeking car is currently driving (its latest seek). */
  private currentRoadStart(v: VehicleView): { road: RoadId; t0: number } | undefined {
    const list = this.byVehicle.get(v.id) ?? [];
    for (let i = list.length - 1; i >= 0; i--) {
      const e = list[i]!;
      if (e.seq > v.lastEventSeq) continue;
      if (e.type === "seek" && e.road_id) return { road: e.road_id, t0: e.t };
    }
    return undefined;
  }

  private along(road: RoadId, s: number, offset = 0): { p: Vec2; heading: number } {
    return { p: this.geo.pointAt(road, s, offset), heading: this.geo.heading(road) };
  }

  pose(v: VehicleView, t: number, animate: boolean): Pose | null {
    const base = { id: v.id, state: v.state, profile: v.profile };
    if (v.state === "exited") return null;
    if (v.state === "parked" && v.segment !== undefined && v.slot !== undefined) {
      const [x, y] = this.geo.slotPoint(v.segment, v.slot);
      return { ...base, x, y, bay:v.segment+"-"+v.slot,street:v.segment,heading: this.geo.parkedHeading(v.segment) };
    }
    const nxt = this.next(v);
    if (v.state === "departing" && v.segment !== undefined && v.slot !== undefined) {
      const road0 = this.geo.segment(v.segment).road_id;
      const s0 = this.geo.slotS(v.segment, v.slot);
      const legs: { road: RoadId; from: number; to: number }[] = [{ road: road0, from: s0, to: this.geo.roadLength(road0) }];
      let road = road0;
      const exitAfter = new Set(this.geo.g.exits.map((x) => x.after_road));
      while (!exitAfter.has(road)) {
        road = this.geo.nextRoad(road);
        legs.push({ road, from: 0, to: this.geo.roadLength(road) });
      }
      const total = legs.reduce((a, l) => a + (l.to - l.from), 0);
      const t0 = v.lastEventT;
      const t1 = nxt?.t ?? t0 + 60;
      let d = animate ? (Math.min(Math.max(t - t0, 0), t1 - t0) / Math.max(1, t1 - t0)) * total : 0;
      for (const leg of legs) {
        const len = leg.to - leg.from;
        if (d <= len) {
          const { p, heading } = this.along(leg.road, leg.from + d, leg === legs[0] ? this.geo.sideOffset(v.segment) * Math.max(0, 1 - d / 12) : 0);
          return { ...base, x: p[0], y: p[1], heading };
        }
        d -= len;
      }
      const last = legs[legs.length - 1]!;
      const { p, heading } = this.along(last.road, last.to);
      return { ...base, x: p[0], y: p[1], heading };
    }
    // Seeking: drive the current road from its start.
    const cur = this.currentRoadStart(v);
    if (!cur) {
      const corner = this.geo.g.entries.find((e) => e.entry_id === v.entry)?.corner ?? [0, 0];
      return { ...base, x: corner[0], y: corner[1], heading: 0 };
    }
    const len = this.geo.roadLength(cur.road);
    const travel = this.geo.road(cur.road).travel_s;
    let s = animate ? Math.min(len, ((t - cur.t0) / travel) * len) : 0;
    let offset = 0;
    if (nxt?.type === "park" && nxt.segment_id !== undefined && nxt.slot !== undefined && animate) {
      const target = this.geo.slotS(nxt.segment_id, nxt.slot);
      const frac = Math.min(1, Math.max(0, (t - cur.t0) / Math.max(1, nxt.t - cur.t0)));
      s = target * frac;
      offset = this.geo.sideOffset(nxt.segment_id) * Math.max(0, (frac - 0.85) / 0.15);
    }
    const { p, heading } = this.along(cur.road, Math.max(0, s), offset);
    return { ...base, x: p[0], y: p[1], heading };
  }

  poses(snapshot: Snapshot, t: number, animate: boolean): Pose[] {
    const out: Pose[] = [];
    for (const v of snapshot.vehicles.values()) {
      const p = this.pose(v, t, animate);
      if (p) out.push(p);
    }
    return out;
  }
}
