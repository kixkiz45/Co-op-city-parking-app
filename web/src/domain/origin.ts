/**
 * Where the driver is starting from. Three quick ways to say it: pick a landmark, tap the map, or
 * opt in to the phone's GPS. A GPS fix is converted to the local frame in the browser and is never
 * stored or sent anywhere.
 */
import type { GeometryFixture, SiteFixture } from "../contract/types";
import type { Vec2 } from "./geometry";
import { toLocal } from "./route";

export type OriginSource = "landmark" | "map" | "gps";

export interface Origin {
  at: Vec2;
  label: string;
  source: OriginSource;
}

/** Farther than this from the loop's centre, the mapped streets cannot route you. */
export const COVERAGE_RADIUS_M = 650;

const centroid = (pts: readonly Vec2[]): Vec2 => [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];

function streetMiddle(site: Pick<SiteFixture, "roads">, name: string): Vec2 | undefined {
  const lines = site.roads.filter((r) => r.name === name).map((r) => r.line);
  const longest = lines.sort((a, b) => b.length - a.length)[0];
  return longest ? longest[Math.floor(longest.length / 2)] : undefined;
}

/** Quick picks, nearest-to-the-loop first. Every point comes from OpenStreetMap or the loop model. */
export function landmarks(site: Pick<SiteFixture, "roads" | "areas" | "bus_stops">, geometry: Pick<GeometryFixture, "buildings">): Origin[] {
  const out: Origin[] = [];
  const add = (label: string, at: Vec2 | undefined) => at && out.push({ label, at, source: "landmark" });
  const building = (name: string) => geometry.buildings.find((b) => b.name === name)?.entrance;
  add("P.S. 160 school", building("P.S. 160 school"));
  add("Boller Avenue church entrance", [-262, -280]);
  add("Section 5 shops", building("Section 5 shops"));
  add("Bus stop on Loop South", site.bus_stops.find((b) => b.name?.includes("Einstein Loop South"))?.at);
  // The shopping-centre lot across the parkway: the parking area nearest the loop on the west side.
  const lot = site.areas
    .filter((a) => a.kind === "parking")
    .map((a) => centroid(a.ring))
    .filter((c) => c[0] < -150)
    .sort((a, b) => Math.hypot(...a) - Math.hypot(...b))[0];
  add("Bay Plaza parking lot", lot);
  for (const b of geometry.buildings) if (b.home) add(b.name, b.entrance);
  for (const street of ["Erdman Place", "Elgar Place", "Erskine Place", "Hunter Avenue", "Boller Avenue", "Palmer Avenue", "Stillwell Avenue"]) add(street, streetMiddle(site, street));
  return out;
}

export type GpsResult = { ok: true; origin: Origin } | { ok: false; reason: string };

/** Turns a GPS fix into an origin, refusing one outside the mapped area or too vague to route. */
export function originFromGps(anchor: { lat: number; lon: number }, lat: number, lon: number, accuracyM: number): GpsResult {
  const at = toLocal(anchor, lat, lon);
  const away = Math.hypot(at[0], at[1]);
  if (away > COVERAGE_RADIUS_M) return { ok: false, reason: `You are about ${(away / 1000).toFixed(1)} km from the Einstein Loop, outside the area this demo maps. Pick a spot instead.` };
  if (accuracyM > 150) return { ok: false, reason: `Your phone's fix is only good to about ${Math.round(accuracyM)} m. Tap the map instead.` };
  return { ok: true, origin: { at, label: `Your location (±${Math.round(accuracyM)} m)`, source: "gps" } };
}
