import type { BuildingId, SegmentId } from "../contract/types";

export function segmentName(seg: SegmentId): string {
  const [road, side] = seg.split("-");
  return `Road ${road}, ${side === "in" ? "building side" : "outer side"}`;
}

export function segmentShort(seg: SegmentId): string {
  const [road, side] = seg.split("-");
  return `${road} ${side === "in" ? "inner" : "outer"}`;
}

export function buildingName(b: BuildingId): string {
  return `Building ${b.slice(1)}`;
}

export const MODE_LABEL = {
  simulation: "Simulation",
  last_observed: "Last observed",
  arrival_forecast: "Arrival forecast",
} as const;
