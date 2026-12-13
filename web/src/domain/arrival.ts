/**
 * "Watch my arrival" (VIS-04) and the arrival-preview ghost (VIS-06).
 *
 * Watch my arrival SELECTS a simulated car that enters near the chosen time and heads to the chosen
 * building. It obeys the same capacity and queue rules as every other car, so it can fail. The ghost
 * is a suggested route drawn at a future time; it is never a tracked vehicle.
 */
import type { BuildingId, EntryId, RoadId, SegmentId, SimEvent } from "../contract/types";
import type { LoopGeometry, Vec2 } from "./geometry";

export type ExampleOutcome =
  | { kind: "parked"; segment: SegmentId; t: number; searchS: number; reroutes: number; lap: number }
  | { kind: "gave_up"; t: number; searchS: number; reroutes: number }
  | { kind: "unfinished"; reroutes: number };

export interface ExampleCar {
  vehicleId: string;
  enterT: number;
  entry: EntryId;
  building: BuildingId;
  matchedBuilding: boolean;
  matchedEntry: boolean;
  outcome: ExampleOutcome;
  roadsTried: RoadId[];
}

export function outcomeOf(events: readonly SimEvent[]): { outcome: ExampleOutcome; roadsTried: RoadId[] } {
  const enter = events.find((e) => e.type === "enter")!;
  const roadsTried = events.filter((e) => e.type === "seek").map((e) => e.road_id!);
  const reroutes = events.filter((e) => e.type === "reroute").length;
  const park = events.find((e) => e.type === "park");
  if (park) return { outcome: { kind: "parked", segment: park.segment_id!, t: park.t, searchS: park.t - enter.t, reroutes, lap: park.lap ?? 0 }, roadsTried };
  const exit = events.find((e) => e.type === "exit");
  if (exit) return { outcome: { kind: "gave_up", t: exit.t, searchS: exit.t - enter.t, reroutes }, roadsTried };
  return { outcome: { kind: "unfinished", reroutes }, roadsTried };
}

/** First simulated arrival at or after `fromT` for this building, preferring the same entry. */
export function findExampleCar(
  allEvents: readonly SimEvent[],
  eventsOf: (id: string) => readonly SimEvent[],
  building: BuildingId,
  entry: EntryId,
  fromT: number,
): ExampleCar | null {
  const arrivals = allEvents.filter((e) => e.type === "enter" && e.entry_id && e.t >= fromT);
  const ranked = [
    arrivals.find((e) => e.building_id === building && e.entry_id === entry),
    arrivals.find((e) => e.building_id === building),
    arrivals[0],
  ];
  const pick = ranked.find((e) => e !== undefined);
  if (!pick) return null;
  const { outcome, roadsTried } = outcomeOf(eventsOf(pick.vehicle_id!));
  return {
    vehicleId: pick.vehicle_id!,
    enterT: pick.t,
    entry: pick.entry_id!,
    building: pick.building_id ?? building,
    matchedBuilding: pick.building_id === building,
    matchedEntry: pick.building_id === building && pick.entry_id === entry,
    outcome,
    roadsTried,
  };
}

/** Ghost route: from the entry corner along the one-way loop to the slot nearest the building. */
export function ghostRoute(geo: LoopGeometry, entry: EntryId, segment: SegmentId, building: BuildingId): { points: Vec2[]; at: Vec2; heading: number } {
  const g = geo.g;
  const seg = geo.segment(segment);
  const b = g.buildings.find((x) => x.building_id === building)!;
  let bestSlot = 0;
  let bestD = Infinity;
  for (let k = 0; k < seg.capacity; k++) {
    const [x, y] = geo.slotPoint(segment, k);
    const d = Math.abs(x - b.entrance[0]) + Math.abs(y - b.entrance[1]);
    if (d < bestD) {
      bestD = d;
      bestSlot = k;
    }
  }
  const first = g.entries.find((e) => e.entry_id === entry)!.first_road;
  const points: Vec2[] = [];
  let road = first;
  for (let i = 0; i < 4 && road !== seg.road_id; i++) {
    points.push(geo.pointAt(road, 0), geo.pointAt(road, geo.roadLength(road)));
    road = geo.nextRoad(road);
  }
  const s = geo.slotS(segment, bestSlot);
  points.push(geo.pointAt(seg.road_id, 0), geo.pointAt(seg.road_id, Math.max(0, s - 6)));
  const at = geo.slotPoint(segment, bestSlot);
  points.push(at);
  return { points, at, heading: geo.heading(seg.road_id) };
}
