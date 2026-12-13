/**
 * Deterministic, cursor-independent replay of truth events into versioned snapshots.
 * Mirrors sim/coopsim/replay.py. Rendering never changes occupancy: views only read snapshots.
 */
import type { BuildingId, EntryId, RoadId, ScenarioFixture, SegmentId, SimEvent } from "../contract/types";
import { SEGMENT_IDS } from "../contract/types";

export type VehicleState = "seeking" | "parked" | "departing" | "exited";

export interface VehicleView {
  readonly id: string;
  readonly state: VehicleState;
  readonly enteredT: number;
  readonly lastEventT: number;
  readonly lastEventSeq: number;
  readonly lastEventType: SimEvent["type"];
  readonly road?: RoadId;
  readonly segment?: SegmentId;
  readonly slot?: number;
  readonly lap: number;
  readonly entry?: EntryId;
  readonly building?: BuildingId;
  readonly profile?: SimEvent["profile"];
  readonly followsApp: boolean;
  readonly reroutes: number;
  readonly exitReason?: string;
}

export interface Counts {
  entered: number;
  seeking: number;
  parked: number;
  departing: number;
  exited: number;
}

export interface Snapshot {
  /** seq of the last applied event (-1 before the first). Views compare this to prove they agree. */
  readonly version: number;
  readonly t: number;
  readonly capacity: Readonly<Record<SegmentId, number>>;
  readonly occupancy: Readonly<Record<SegmentId, number>>;
  readonly slots: Readonly<Record<SegmentId, ReadonlyMap<number, string>>>;
  readonly vehicles: ReadonlyMap<string, VehicleView>;
  readonly counts: Readonly<Counts>;
  readonly activeDisruptions: readonly string[];
}

export class ReplayError extends Error {}

interface MutableState {
  version: number;
  t: number;
  capacity: Record<SegmentId, number>;
  slots: Record<SegmentId, Map<number, string>>;
  vehicles: Map<string, VehicleView>;
  disruptions: Set<string>;
}

function emptyState(capacities: Record<SegmentId, number>): MutableState {
  const slots = {} as Record<SegmentId, Map<number, string>>;
  for (const s of SEGMENT_IDS) slots[s] = new Map();
  return { version: -1, t: 0, capacity: { ...capacities }, slots, vehicles: new Map(), disruptions: new Set() };
}

function cloneState(s: MutableState): MutableState {
  const slots = {} as Record<SegmentId, Map<number, string>>;
  for (const id of SEGMENT_IDS) slots[id] = new Map(s.slots[id]);
  return { version: s.version, t: s.t, capacity: { ...s.capacity }, slots, vehicles: new Map(s.vehicles), disruptions: new Set(s.disruptions) };
}

function need<T>(value: T | undefined, what: string, e: SimEvent): T {
  if (value === undefined) throw new ReplayError(`event ${e.seq} (${e.type}) is missing ${what}`);
  return value;
}

function applyEvent(s: MutableState, e: SimEvent, strict: boolean): void {
  if (strict && e.seq !== s.version + 1) throw new ReplayError(`sequence gap: expected ${s.version + 1}, got ${e.seq}`);
  if (strict && e.t < s.t) throw new ReplayError(`time went backwards at seq ${e.seq}`);
  s.version = e.seq;
  s.t = e.t;
  const vid = e.vehicle_id;
  const prev = vid ? s.vehicles.get(vid) : undefined;
  const base = (state: VehicleState, extra: Partial<VehicleView> = {}): VehicleView => ({
    ...(prev as VehicleView),
    state,
    lastEventT: e.t,
    lastEventSeq: e.seq,
    lastEventType: e.type,
    ...extra,
  });
  switch (e.type) {
    case "enter": {
      const id = need(vid, "vehicle_id", e);
      if (prev) throw new ReplayError(`${id} entered twice`);
      s.vehicles.set(id, {
        id, state: "seeking", enteredT: e.t, lastEventT: e.t, lastEventSeq: e.seq, lastEventType: e.type,
        lap: 0, entry: e.entry_id, building: e.building_id, profile: e.profile, followsApp: e.follows_app === true, reroutes: 0,
      });
      return;
    }
    case "seek":
    case "reroute": {
      if (prev?.state !== "seeking") throw new ReplayError(`${vid} ${e.type} while ${prev?.state}`);
      s.vehicles.set(vid!, base("seeking", {
        road: e.type === "seek" ? e.road_id : e.to_road_id,
        lap: e.lap ?? prev.lap,
        reroutes: prev.reroutes + (e.type === "reroute" ? 1 : 0),
      }));
      return;
    }
    case "park": {
      if (prev?.state !== "seeking") throw new ReplayError(`${vid} parked while ${prev?.state}`);
      const seg = need(e.segment_id, "segment_id", e);
      const slot = need(e.slot, "slot", e);
      if (s.slots[seg].has(slot)) throw new ReplayError(`slot ${seg}#${slot} double-occupied`);
      s.slots[seg].set(slot, vid!);
      s.vehicles.set(vid!, base("parked", { segment: seg, slot, road: seg[0] as RoadId }));
      break;
    }
    case "depart": {
      const seg = need(e.segment_id, "segment_id", e);
      const slot = need(e.slot, "slot", e);
      if (s.slots[seg].get(slot) !== vid) throw new ReplayError(`${vid} departed from a slot it did not hold`);
      s.slots[seg].delete(slot);
      s.vehicles.set(vid!, base("departing", { segment: seg, slot }));
      break;
    }
    case "exit": {
      if (prev?.state !== "seeking" && prev?.state !== "departing") throw new ReplayError(`${vid} exited while ${prev?.state}`);
      s.vehicles.set(vid!, base("exited", { exitReason: e.reason }));
      return;
    }
    case "capacity_change":
      s.capacity[need(e.segment_id, "segment_id", e)] = need(e.capacity, "capacity", e);
      break;
    case "disruption_start":
      s.disruptions.add(need(e.disruption_id, "disruption_id", e));
      return;
    case "disruption_end":
      s.disruptions.delete(need(e.disruption_id, "disruption_id", e));
      return;
  }
  if (strict) {
    for (const seg of SEGMENT_IDS) {
      if (s.slots[seg].size > s.capacity[seg]) throw new ReplayError(`${seg} over capacity at seq ${e.seq}`);
    }
  }
}

function freeze(s: MutableState): Snapshot {
  const counts: Counts = { entered: 0, seeking: 0, parked: 0, departing: 0, exited: 0 };
  for (const v of s.vehicles.values()) {
    counts.entered += 1;
    counts[v.state] += 1;
  }
  const occupancy = {} as Record<SegmentId, number>;
  for (const seg of SEGMENT_IDS) occupancy[seg] = s.slots[seg].size;
  const c = cloneState(s);
  return Object.freeze({
    version: s.version,
    t: s.t,
    capacity: Object.freeze(c.capacity),
    occupancy: Object.freeze(occupancy),
    slots: Object.freeze(c.slots),
    vehicles: c.vehicles,
    counts: Object.freeze(counts),
    activeDisruptions: Object.freeze([...s.disruptions].sort()),
  });
}

export function checkConservation(snap: Snapshot): void {
  const c = snap.counts;
  if (c.entered !== c.seeking + c.parked + c.departing + c.exited) throw new ReplayError("conservation broken");
  let parkedSlots = 0;
  for (const seg of SEGMENT_IDS) {
    const occ = snap.occupancy[seg];
    if (occ < 0 || occ > snap.capacity[seg]) throw new ReplayError(`${seg} occupancy ${occ} outside 0..${snap.capacity[seg]}`);
    parkedSlots += occ;
  }
  if (parkedSlots !== c.parked) throw new ReplayError("parked vehicles and occupied slots disagree");
}

/** Snapshots every `interval` events; `at(t)` = nearest checkpoint + forward replay. */
export class Replay {
  readonly events: readonly SimEvent[];
  readonly duration: number;
  private readonly checkpoints: { index: number; state: MutableState }[] = [];
  private readonly capacities: Record<SegmentId, number>;
  private cache: { t: number; snap: Snapshot } | null = null;

  constructor(fixture: Pick<ScenarioFixture, "events" | "capacities" | "clock">, readonly interval = 200, readonly strict = true) {
    this.events = fixture.events;
    this.capacities = fixture.capacities;
    this.duration = fixture.clock.duration_s;
    let state = emptyState(this.capacities);
    this.checkpoints.push({ index: 0, state: cloneState(state) });
    this.events.forEach((e, i) => {
      applyEvent(state, e, strict);
      if ((i + 1) % interval === 0) this.checkpoints.push({ index: i + 1, state: cloneState(state) });
    });
  }

  /** Number of events with t <= time. */
  countUpTo(time: number): number {
    let lo = 0;
    let hi = this.events.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.events[mid]!.t <= time) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /** Snapshot after every event with t <= time; snapshot.t is the display clock. */
  at(time: number): Snapshot {
    const t = Math.max(0, Math.min(Math.floor(time), this.duration));
    if (this.cache?.t === t) return this.cache.snap;
    const upto = this.countUpTo(t);
    let cp = this.checkpoints[0]!;
    for (const c of this.checkpoints) {
      if (c.index <= upto) cp = c;
      else break;
    }
    const state = cloneState(cp.state);
    for (let i = cp.index; i < upto; i++) applyEvent(state, this.events[i]!, false);
    state.t = t;
    const snap = freeze(state);
    this.cache = { t, snap };
    return snap;
  }

  /**
   * Reconnect: given a snapshot the client already holds and a batch of events that may be
   * duplicated or out of order, replay only events newer than the snapshot version, in sequence.
   */
  static resume(snap: Snapshot, batch: readonly SimEvent[], until: number): Snapshot {
    const state: MutableState = {
      version: snap.version,
      t: snap.t,
      capacity: { ...snap.capacity },
      slots: Object.fromEntries(SEGMENT_IDS.map((s) => [s, new Map(snap.slots[s])])) as Record<SegmentId, Map<number, string>>,
      vehicles: new Map(snap.vehicles),
      disruptions: new Set(snap.activeDisruptions),
    };
    const newer = [...new Map(batch.filter((e) => e.seq > snap.version).map((e) => [e.seq, e])).values()].sort((a, b) => a.seq - b.seq);
    for (const e of newer) {
      if (e.t > until) break;
      applyEvent(state, e, true);
    }
    state.t = Math.max(state.t, until);
    return freeze(state);
  }
}
