import type { BuildingId, GeometryFixture, SegmentId } from "../contract/types";

/** Street and destination names come from the loaded geometry; generic names until then. */
const names = { roads: {} as Record<string, string>, buildings: {} as Record<string, string> };

export function setPlaceNames(g: Pick<GeometryFixture, "roads" | "buildings">): void {
  names.roads = Object.fromEntries(g.roads.map((r) => [r.road_id, r.name]));
  names.buildings = Object.fromEntries(g.buildings.map((b) => [b.building_id, b.name]));
}

export function roadName(road: string): string {
  return names.roads[road] ?? `Road ${road}`;
}

/** "inner" curbs face into the loop, "outer" curbs face away from it. */
export function segmentName(seg: SegmentId): string {
  const [road, side] = seg.split("-");
  return `${roadName(road!)}, ${side === "in" ? "inside curb" : "outside curb"}`;
}

export function segmentShort(seg: SegmentId): string {
  const [road, side] = seg.split("-");
  return `${road} ${side === "in" ? "inside" : "outside"}`;
}

export function buildingName(b: BuildingId): string {
  return names.buildings[b] ?? `Building ${b.slice(1)}`;
}

export const MODE_LABEL = {
  simulation: "Simulation",
  last_observed: "Last observed",
  arrival_forecast: "Arrival forecast",
} as const;

/** Compact street name for map callouts, e.g. "Einstein Loop North" -> "Loop North". */
export function streetShort(road: string): string {
  return roadName(road).replace(/^Einstein Loop /, "Loop ").replace(/^Hutchinson River Parkway/, "Hutch River Pkwy");
}
