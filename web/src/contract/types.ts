/** Types for contract/coop-parking.schema.json (v1.0.0). Keep in step with the schema. */

export const CONTRACT_VERSION = "1.0.0";

export type Namespace = "synthetic" | "external_historical" | "local_observed";
export type Mode = "simulation" | "last_observed" | "arrival_forecast";
export type SegmentId = "A-in" | "A-out" | "B-in" | "B-out" | "C-in" | "C-out" | "D-in" | "D-out";
export type RoadId = "A" | "B" | "C" | "D";
export type BuildingId = `B${number}`;
export type EntryId = "E1" | "E2" | "E3";
export type Side = "inner" | "outer";

export const SEGMENT_IDS: readonly SegmentId[] = ["A-in", "A-out", "B-in", "B-out", "C-in", "C-out", "D-in", "D-out"];

export type EventType =
  | "enter" | "seek" | "park" | "reroute" | "depart" | "exit"
  | "capacity_change" | "disruption_start" | "disruption_end";

export interface SimEvent {
  seq: number;
  t: number;
  type: EventType;
  vehicle_id?: string;
  segment_id?: SegmentId;
  road_id?: RoadId;
  to_road_id?: RoadId;
  slot?: number;
  entry_id?: EntryId;
  exit_id?: "X1" | "X2";
  building_id?: BuildingId;
  profile?: "resident_evening" | "resident_errand" | "worker_daytime" | "visitor_short" | "overnight" | "school_staff" | "shopper_metered";
  walk_tolerance_m?: number;
  follows_app?: boolean;
  lap?: number;
  reason?: string;
  capacity?: number;
  requested_capacity?: number;
  disruption_id?: string;
}

export type Quality = "good" | "degraded" | "blocked";

export interface Observation {
  observation_id: string;
  idempotency_key: string;
  segment_id: SegmentId;
  geometry_version: string;
  observed_t: number;
  received_t: number;
  observed_at: string;
  received_at: string;
  source_type: "synthetic_observer";
  count_method: "manual_round";
  occupied_count: number | null;
  usable_gap_count: number | null;
  quality: Quality;
  coverage_fraction: number;
  mode: "last_observed";
  namespace: Namespace;
  reason: string | null;
}

export interface Disruption {
  disruption_id: string;
  kind: "garage_interruption" | "curb_capacity_reduction";
  label: string;
  segment_id?: SegmentId;
  start_t: number;
  end_t: number;
  capacity_override: number | null;
  review_status: "synthetic_example";
  provenance: string;
}

export interface ScenarioFixture {
  kind: "scenario";
  contract_version: string;
  namespace: "synthetic";
  mode: "simulation";
  synthetic_label: string;
  scenario: {
    scenario_id: string;
    sim_ref: string;
    name: string;
    description: string;
    seed: number;
    engine_version: string;
    config_digest: string;
  };
  clock: { start_utc: string; tz: "America/New_York"; duration_s: number; day_type: "weekday" | "weekend" };
  geometry_version: string;
  capacities: Record<SegmentId, number>;
  events: SimEvent[];
  event_digest: string;
  observations: Observation[];
  /** Test-report metadata only. App code must never read this. */
  observation_faults: Record<string, string>;
  disruptions: Disruption[];
  demo: { now_t: number; eta_min: number; building_id: BuildingId; walk_tolerance_m: number; talking_point: string };
  stats: Record<string, unknown>;
}

export interface GeometrySegment {
  segment_id: SegmentId;
  road_id: RoadId;
  side: Side;
  capacity: number;
  capacity_source: string;
  length_m: number;
  from_s: number;
  to_s: number;
  local_line: [[number, number], [number, number]];
  geometry_version: string;
  verified_at: null;
  /** Posted NYC DOT signs for this side, parsed into rules (tools/nyc/curb_rules.py). */
  curb_rules?: { source: string; verified: string; signs: number; rules: CurbRule[] };
}

export type Weekday = "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun";
export type CurbRule =
  | { kind: "sweeping"; days: Weekday[]; start: string; end: string }
  | { kind: "school_no_standing"; days: "school_days"; start: string; end: string }
  | { kind: "metered"; max_hours: number; days: Weekday[]; start: string; end: string }
  | { kind: "angle_back_in" }
  | { kind: "bus_stop" };

export interface GeometryFixture {
  kind: "geometry";
  contract_version: string;
  geometry_version: string;
  label: string;
  road_width_m: number;
  curb_offset_m: number;
  loop_half_size_m: number;
  circulation: string;
  roads: { road_id: RoadId; name: string; start: [number, number]; end: [number, number]; travel_s: number }[];
  segments: GeometrySegment[];
  buildings: { building_id: BuildingId; name: string; center: [number, number]; size: [number, number]; height_m: number; entrance: [number, number]; faces_road: RoadId; home?: boolean }[];
  entries: { entry_id: EntryId; name: string; corner: [number, number]; first_road: RoadId }[];
  exits: { exit_id: "X1" | "X2"; corner: [number, number]; after_road: RoadId }[];
  fallback_facilities: { facility_id: string; name: string; status: string; approx_walk_m: number }[];
  walk_m: Record<BuildingId, Record<SegmentId, number>>;
  detour_s: Record<EntryId, Record<SegmentId, number>>;
  geojson: { type: "FeatureCollection"; features: unknown[] };
}

/** Scenery derived from OpenStreetMap (tools/osm/build_site.py). Never used for decisions. */
export interface SiteFixture {
  kind: "site";
  contract_version: string;
  source: string;
  attribution: string;
  anchor: { lat: number; lon: number };
  buildings: { kind: "tower" | "school" | "low"; residential?: boolean; height_m: number; footprint: [number, number][]; building_id?: BuildingId; name?: string }[];
  roads: { kind: string; name: string | null; width_m: number; oneway: boolean; line: [number, number][] }[];
  paths: { kind: string; line: [number, number][] }[];
  areas: { kind: string; ring: [number, number][]; name?: string; sport?: string }[];
  bus_stops: { name: string | null; at: [number, number] }[];
  crossings: { at: [number, number]; signal: boolean }[];
  /** Mapped railway lines (the Northeast Corridor behind the towers). */
  rails?: { name: string | null; line: [number, number][] }[];
  /** Rivers and shorelines. */
  waterways?: { kind: string; name: string | null; line: [number, number][] }[];
}

/** NYC holidays, meter holidays and school closures (config/nyc_calendar.json). Dates are local YYYY-MM-DD. */
export interface CalendarFixture {
  contract_version: string;
  label: string;
  sources: Record<string, string>;
  asp_coverage: { from: string; to: string };
  asp_suspended: { date: string; name: string; meters_suspended?: boolean }[];
  school_years: { first_day: string; last_day: string; verified: boolean }[];
  school_closed: { from: string; to: string; name: string; verified: boolean }[];
}

export interface BaselineFixture {
  kind: "baseline";
  contract_version: string;
  namespace: "synthetic";
  model_version: string;
  bin_minutes: number;
  min_support: number;
  training: Record<string, unknown>;
  table: Record<SegmentId, { weekday?: [number, number][]; weekend?: [number, number][] }>;
}

export interface FixtureIndex {
  kind: "fixture_index";
  contract_version: string;
  engine_version: string;
  namespace: "synthetic";
  label: string;
  scenarios: { scenario_id: string; sim_ref: string; name: string; file: string; seed: number; event_digest: string }[];
}
