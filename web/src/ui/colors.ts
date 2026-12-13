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
  closed: "#5b6470",
} as const;

/** Sides a posted rule closes to residents, with the short reason ("School zone till 6 PM"). */
export type Closed = Partial<Record<SegmentId, string>>;

/** One colour rule for both the 2D schematic and the 3D scene. */
export function curbColors(mode: Mode, plan: ArrivalPlan, snap: Snapshot, closed: Closed = {}): Record<SegmentId, string> {
  const out = {} as Record<SegmentId, string>;
  for (const seg of SEGMENT_IDS) {
    const side = plan.sides.find((s) => s.segment === seg)!;
    if (mode !== "arrival_forecast" ? closed[seg] : side.closedBy) out[seg] = COLOR.closed;
    else if (mode === "simulation") {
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

export interface CalloutSide {
  /** "inside" or "outside" the loop. */
  side: string;
  /** e.g. "5 open", "Full", "94%", "No view" */
  value: string;
  color: string;
}

/** One floating callout per street: its name, then what each curb side says. */
export interface CurbCallout {
  street: string;
  sides: CalloutSide[];
}

/**
 * What each street says in the 3D view. Simulation shows the true count of open spaces,
 * Last observed shows the synthetic feed's count (or why there isn't one), and the forecast shows
 * the chance of at least one space at arrival. Only the simulation knows which spaces are open.
 */
export function curbCallouts(mode: Mode, plan: ArrivalPlan, snap: Snapshot, street: (road: string) => string, closed: Closed = {}): Record<string, CurbCallout> {
  const colors = curbColors(mode, plan, snap, closed);
  const out: Record<string, CurbCallout> = {};
  for (const seg of SEGMENT_IDS) {
    const [road, inOut] = seg.split("-") as [string, string];
    const side = plan.sides.find((s) => s.segment === seg)!;
    let value: string;
    const shut = mode !== "arrival_forecast" ? closed[seg] : side.closedBy;
    if (shut) value = shut;
    else if (mode === "simulation") {
      const free = snap.capacity[seg] - snap.occupancy[seg];
      value = free === 0 ? "Full" : `${free} open`;
    } else if (mode === "last_observed") {
      const o = side.observed;
      value = o.status === "unknown" ? "No view" : o.gaps === null ? "?" : o.gaps === 0 ? "Full" : `${o.gaps} open`;
    } else {
      const p = side.forecast.p;
      value = p === null ? "No estimate" : `${Math.round(p * 100)}%`;
    }
    (out[road] ??= { street: street(road), sides: [] }).sides.push({ side: inOut === "in" ? "inside" : "outside", value, color: colors[seg] });
  }
  return out;
}

/** Slot numbers with no car in them (simulation truth only). */
export function openSlots(snap: Snapshot, closed: Closed = {}): Record<SegmentId, number[]> {
  const out = {} as Record<SegmentId, number[]>;
  for (const seg of SEGMENT_IDS) {
    const taken = snap.slots[seg];
    out[seg] = [];
    if (closed[seg]) continue; // an empty curb under a "no standing" sign is not an open space
    for (let i = 0; i < snap.capacity[seg]; i++) if (!taken.has(i)) out[seg].push(i);
  }
  return out;
}

/** The one live figure shown over the 3D map, per mode. */
export function sceneHud(mode: Mode, plan: ArrivalPlan, snap: Snapshot, at: string, closed: Closed = {}): { value: string; label: string; color: string } {
  if (mode === "simulation") {
    const open = SEGMENT_IDS.reduce((n, s) => n + (closed[s] ? 0 : snap.capacity[s] - snap.occupancy[s]), 0);
    return { value: String(open), label: open === 1 ? "open space on the loop now" : "open spaces on the loop now", color: open === 0 ? COLOR.full : open <= 4 ? COLOR.partial : COLOR.free };
  }
  if (mode === "last_observed") {
    const seen = plan.sides.filter((s) => s.observed.gaps !== null && s.observed.status !== "unknown");
    const open = seen.reduce((n, s) => n + (s.observed.gaps ?? 0), 0);
    return { value: String(open), label: `open in the last count · ${seen.length} of 8 sides seen`, color: open === 0 ? COLOR.full : COLOR.free };
  }
  const best = plan.best;
  if (!best || best.forecast.p === null) return { value: "–", label: `no side has an estimate for ${at}`, color: COLOR.unknown };
  return { value: `${Math.round(best.forecast.p * 100)}%`, label: `best chance of a space at ${at}`, color: COLOR[best.band] };
}
