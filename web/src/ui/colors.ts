import type { Mode, SegmentId } from "../contract/types";
import { SEGMENT_IDS } from "../contract/types";
import type { ArrivalPlan } from "../domain/plan";
import type { Snapshot } from "../domain/replay";

export const COLOR = {
  free: "#19a463",
  full: "#e0453a",
  partial: "#f09a1a",
  stale: "#8a78c9",
  unknown: "#8a949e",
  high: "#19a463",
  medium: "#f09a1a",
  low: "#e0453a",
} as const;

/** One colour rule for both the 2D schematic and the 3D scene. */
export function curbColors(mode: Mode, plan: ArrivalPlan, snap: Snapshot): Record<SegmentId, string> {
  const out = {} as Record<SegmentId, string>;
  for (const seg of SEGMENT_IDS) {
    const side = plan.sides.find((s) => s.segment === seg)!;
    if (mode === "simulation") {
      const free = snap.capacity[seg] - snap.occupancy[seg];
      out[seg] = free === 0 ? COLOR.full : free <= 2 ? COLOR.partial : COLOR.free;
    } else if (mode === "last_observed") out[seg] = COLOR[side.observed.status];
    else out[seg] = COLOR[side.band];
  }
  return out;
}

/** VIS-05 style aggregate meters for "Last observed": a fraction per side, never individual cars. */
export function observedMeters(plan: ArrivalPlan, capacities: Record<SegmentId, number>) {
  const out: Partial<Record<SegmentId, { fraction: number; color: string }>> = {};
  for (const s of plan.sides) {
    const occ = s.observed.occupied;
    const known = s.observed.status !== "unknown" && occ !== null;
    out[s.segment] = { fraction: known ? Math.min(1, occ / capacities[s.segment]) : 0.08, color: COLOR[s.observed.status] };
  }
  return out;
}
