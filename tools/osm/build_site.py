"""Build the Einstein Loop site from OpenStreetMap data.

    python tools/osm/build_site.py --fetch   # refresh data/osm/einstein-loop.osm.json from the OSM API
    python tools/osm/build_site.py           # rebuild config/loop.json and config/site.json from the cache

Inputs are public OpenStreetMap data (c) OpenStreetMap contributors, ODbL 1.0. The cache keeps
only the elements the app draws, and drops every addr:* tag and every name except streets,
the school, bus stops and the park: the app names places by street, never by address.

Outputs, in a local metric frame centred on the Einstein Loop (x east, y north, metres):
  config/loop.json  the four curb roads the simulator uses (A-D, clockwise), curb segments,
                    four destinations and two entries; same shape the simulator always read.
  config/site.json  scenery for the 3D view: footprints and heights, every street, paths,
                    parks, bus stops and crossings.
Curb capacities are assumptions (about 6.7 m per car on usable curb) until a field survey.
"""

from __future__ import annotations

import argparse
import json
import math
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / "data" / "osm" / "einstein-loop.osm.json"
BBOX = (-73.8295, 40.8590, -73.8175, 40.8690)  # min lon, min lat, max lon, max lat
USER_AGENT = "coop-city-parking-demo/1.0 (synthetic research demo)"

LOOP_WAYS = {
    "A": ("Hutchinson River Parkway East", "service road on the parkway's east side"),
    "B": ("Einstein Loop North", ""),
    "C": ("Einstein Loop East", ""),
    "D": ("Einstein Loop South", ""),
}
# Destinations: OSM way ids of the footprints, with the road their door faces.
DESTINATIONS = [
    ("B1", 282177043, "Section 5 shops", "B"),
    ("B2", 282176049, "P.S. 160 school", "D"),
    ("B3", 282177050, "East tower", "C"),
    ("B4", 282177089, "North tower", "B"),
]
KEEP_NAMES = {"highway", "amenity", "leisure", "public_transport", "railway", "waterway"}
DROP_PREFIXES = ("addr:", "tiger:", "nycdoitt:", "phone", "website", "owner", "opening_hours", "image", "email")
CURB_CLEAR_M = 14  # no parking this close to a corner (crossings and turning room)
METRES_PER_CAR = 6.7
SPEED_M_S = 5.5
TOWER_MIN_M = 30


def t_index(group: list, way_id: int) -> int:
    return [t[0] for t in group].index(way_id)


def fetch() -> None:
    url = "https://api.openstreetmap.org/api/0.6/map.json?bbox=" + ",".join(f"{v:.4f}" for v in BBOX)
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=120) as r:
        raw = json.load(r)
    CACHE.parent.mkdir(parents=True, exist_ok=True)
    CACHE.write_text(json.dumps(trim(raw), separators=(",", ":")) + "\n")
    print(f"wrote {CACHE.relative_to(ROOT)}")


def clean_tags(tags: dict) -> dict:
    out = {k: v for k, v in tags.items() if not k.startswith(DROP_PREFIXES)}
    if "name" in out and not (KEEP_NAMES & out.keys() or out.get("building") == "school"):
        out.pop("name")
    return out


def wanted(tags: dict) -> bool:
    return any(k in tags for k in ("building", "highway", "leisure", "landuse", "natural", "amenity", "waterway", "public_transport", "railway"))


def trim(raw: dict) -> dict:
    els = raw["elements"]
    ways = [e for e in els if e["type"] == "way" and wanted(e.get("tags", {}))]
    used = {n for w in ways for n in w["nodes"]}
    nodes = [e for e in els if e["type"] == "node" and (e["id"] in used or wanted(e.get("tags", {})))]
    out = []
    for n in nodes:
        item = {"type": "node", "id": n["id"], "lat": n["lat"], "lon": n["lon"]}
        if n.get("tags"):
            item["tags"] = clean_tags(n["tags"])
        out.append(item)
    for w in ways:
        out.append({"type": "way", "id": w["id"], "nodes": w["nodes"], "tags": clean_tags(w["tags"])})
    return {"attribution": "(c) OpenStreetMap contributors, ODbL 1.0, https://www.openstreetmap.org/copyright", "bbox": BBOX, "elements": out}


class Frame:
    """Equirectangular projection around an anchor; plenty accurate across a few hundred metres."""

    def __init__(self, lat: float, lon: float):
        self.lat, self.lon = lat, lon
        self.kx = 111_320.0 * math.cos(math.radians(lat))
        self.ky = 111_320.0

    def xy(self, lat: float, lon: float) -> tuple[float, float]:
        return (round((lon - self.lon) * self.kx, 2), round((lat - self.lat) * self.ky, 2))


def build() -> None:
    data = json.loads(CACHE.read_text())
    nodes = {e["id"]: e for e in data["elements"] if e["type"] == "node"}
    ways = [e for e in data["elements"] if e["type"] == "way"]
    by_name: dict[str, list[dict]] = {}
    for w in ways:
        if "highway" in w["tags"] and "name" in w["tags"]:
            by_name.setdefault(w["tags"]["name"], []).append(w)

    # Corners: shared end nodes of the loop's ways.
    def ends(name: str) -> set[int]:
        return {n for w in by_name[name] for n in (w["nodes"][0], w["nodes"][-1])}

    north, east, south = ends("Einstein Loop North"), ends("Einstein Loop East"), ends("Einstein Loop South")
    parkway = {n for w in by_name["Hutchinson River Parkway East"] for n in w["nodes"]}
    corner_ids = {
        "W": next(iter(south & parkway)),
        "N": next(iter(north & parkway)),
        "E": next(iter(north & east)),
        "S": next(iter(east & south)),
    }
    # Anchor the frame at the loop's centre so the scene orbits around the block.
    clat = sum(nodes[i]["lat"] for i in corner_ids.values()) / 4
    clon = sum(nodes[i]["lon"] for i in corner_ids.values()) / 4
    f = Frame(round(clat, 7), round(clon, 7))
    P = lambda nid: f.xy(nodes[nid]["lat"], nodes[nid]["lon"])  # noqa: E731
    C = {k: P(v) for k, v in corner_ids.items()}

    # Clockwise from the west corner: A W->N (parkway service road), B N->E, C E->S, D S->W.
    legs = {"A": ("W", "N"), "B": ("N", "E"), "C": ("E", "S"), "D": ("S", "W")}
    roads = []
    segments = []
    for rid, (a, b) in legs.items():
        start, end = C[a], C[b]
        length = math.dist(start, end)
        name, note = LOOP_WAYS[rid]
        roads.append({"road_id": rid, "name": name, "start": list(start), "end": list(end), "travel_s": round(length / SPEED_M_S), **({"note": note} if note else {})})
        for side in ("inner", "outer"):
            from_s, to_s = CURB_CLEAR_M, round(length - CURB_CLEAR_M)
            usable = to_s - from_s
            segments.append(
                {
                    "segment_id": f"{rid}-{'in' if side == 'inner' else 'out'}",
                    "road_id": rid,
                    "side": side,
                    "from_s": from_s,
                    "to_s": to_s,
                    "capacity": int(usable // METRES_PER_CAR),
                    "length_m": usable,
                }
            )

    way_by_id = {w["id"]: w for w in ways}

    def ring(w: dict) -> list[list[float]]:
        pts = [list(P(n)) for n in w["nodes"] if n in nodes]
        return pts[:-1] if len(pts) > 1 and pts[0] == pts[-1] else pts

    def height(w: dict) -> float:
        t = w["tags"]
        if "height" in t:
            return float(t["height"])
        return float(t.get("building:levels", 2)) * 3.2

    def road_line(rid: str) -> tuple[tuple[float, float], tuple[float, float]]:
        r = next(r for r in roads if r["road_id"] == rid)
        return tuple(r["start"]), tuple(r["end"])

    def dist_to_line(p, line) -> float:
        (x1, y1), (x2, y2) = line
        dx, dy = x2 - x1, y2 - y1
        t = max(0.0, min(1.0, ((p[0] - x1) * dx + (p[1] - y1) * dy) / (dx * dx + dy * dy)))
        return math.hypot(p[0] - (x1 + t * dx), p[1] - (y1 + t * dy))

    # Every tower in the section is a home. Name each by the nearest street that is not the loop
    # (people say "the Erdman Place towers"), with a compass word when two share a street.
    loop_names = {n for n, _ in LOOP_WAYS.values()} | {"Einstein Loop"}
    side_streets = [(w["tags"]["name"], [P(n) for n in w["nodes"] if n in nodes]) for w in ways if w["tags"].get("highway") in ("residential", "tertiary", "unclassified") and w["tags"].get("name") and w["tags"]["name"] not in loop_names]
    listed = {d[1] for d in DESTINATIONS}
    towers = []
    for w in ways:
        if "building" in w["tags"] and w["id"] not in listed and height(w) > TOWER_MIN_M:
            pts = ring(w)
            c = (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
            street = min(side_streets, key=lambda st: min(dist_to_line(c, (a, b)) for a, b in zip(st[1], st[1][1:])))[0] if side_streets else "Co-op City"
            faces = min("ABCD", key=lambda r: min(dist_to_line(p, road_line(r)) for p in pts))
            towers.append((w["id"], c, street, faces))
    towers.sort(key=lambda x: math.hypot(*x[1]))
    destinations = list(DESTINATIONS)
    for i, (way_id, c, street, faces) in enumerate(towers):
        twins = sorted((t for t in towers if t[2] == street), key=lambda t: t[1][0])
        suffix = "" if len(twins) == 1 else f" ({'west' if t_index(twins, way_id) == 0 else 'east' if t_index(twins, way_id) == len(twins) - 1 else 'middle'})"
        destinations.append((f"B{len(DESTINATIONS) + i + 1}", way_id, f"{street} tower{suffix}", faces))

    buildings = []
    for bid, way_id, name, faces in destinations:
        w = way_by_id[way_id]
        pts = ring(w)
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        door = min(pts, key=lambda p: dist_to_line(p, road_line(faces)))
        buildings.append(
            {
                "building_id": bid,
                "name": name,
                "center": [round(sum(xs) / len(xs), 1), round(sum(ys) / len(ys), 1)],
                "size": [round(max(xs) - min(xs), 1), round(max(ys) - min(ys), 1)],
                "height_m": round(height(w), 1),
                "entrance": [round(door[0], 1), round(door[1], 1)],
                "faces_road": faces,
                "osm_way": way_id,
                "home": "tower" in name.lower(),
            }
        )

    loop = {
        "geometry_version": "einstein-loop-osm-v1",
        "label": "Einstein Loop, Co-op City (Bronx). Street and building geometry from OpenStreetMap (c) OpenStreetMap contributors, ODbL. Curb capacities are assumptions until a field survey; all parking data is synthetic.",
        "frame": {
            "description": "Local metric frame: origin at the centre of the Einstein Loop, +x east, +y north, metres.",
            "wgs84_anchor": {"lat": f.lat, "lon": f.lon, "note": "Real anchor: the average of the loop's four corner nodes in OpenStreetMap."},
        },
        "road_width_m": 12,
        "curb_offset_m": 5,
        "loop_half_size_m": round(max(math.hypot(*c) for c in C.values()) * 0.75),
        "circulation": "simulated one-way clockwise: A Hutchinson River Pkwy E (south-west to north), B Einstein Loop North, C Einstein Loop East, D Einstein Loop South. The real streets are two-way.",
        "roads": roads,
        "segments": segments,
        "capacity_source": f"assumption: about {METRES_PER_CAR} m per car on curb more than {CURB_CLEAR_M} m from a corner; hydrants, driveways and signs not yet surveyed",
        "buildings": buildings,
        "entries": [
            {"entry_id": "E1", "name": "West corner (signal at Hutchinson River Pkwy E)", "corner": list(C["W"]), "first_road": "A"},
            {"entry_id": "E2", "name": "North corner (signal at Hutchinson River Pkwy E)", "corner": list(C["N"]), "first_road": "B"},
            {"entry_id": "E3", "name": "South-east corner (from the Section 5 side streets)", "corner": list(C["S"]), "first_road": "D"},
        ],
        "exits": [
            {"exit_id": "X1", "corner": list(C["W"]), "after_road": "D"},
            {"exit_id": "X2", "corner": list(C["N"]), "after_road": "A"},
        ],
        "fallback_facilities": [
            {
                "facility_id": "G-example",
                "name": "Example Garage G",
                "status": "listed facility (example) - availability NOT verified, no reservation, no visitor eligibility assumed",
                "approx_walk_m": 450,
            }
        ],
    }

    site = {
        "kind": "site",
        "source": "OpenStreetMap",
        "attribution": "© OpenStreetMap contributors (ODbL 1.0)",
        "anchor": {"lat": f.lat, "lon": f.lon},
        "buildings": [],
        "roads": [],
        "paths": [],
        "areas": [],
        "bus_stops": [],
        "crossings": [],
        "rails": [],
        "waterways": [],
    }
    home_ids = set(json.loads((Path(__file__).with_name("southern_homes.json")).read_text())["osm_way_ids"])
    dest_ways = {d[1]: d[0] for d in destinations}
    area_kind = {"playground": "playground", "pitch": "pitch", "park": "park", "grass": "grass", "scrub": "scrub", "parking": "parking", "water": "water", "beach": "sand"}
    road_width = {"motorway": 11, "trunk": 10, "primary": 10, "secondary": 9, "tertiary": 8, "unclassified": 7, "residential": 7, "service": 4.5}
    for w in ways:
        t = w["tags"]
        pts = ring(w)
        if len(pts) < 2:
            continue
        if "building" in t:
            kind = "school" if t["building"] == "school" else "tower" if height(w) > 30 else "low"
            item = {"kind": kind, "height_m": round(height(w), 1), "footprint": pts}
            if w["id"] in home_ids:
                item["residential"] = True
            if w["id"] == 282174290:
                item["name"] = "United Methodist Church of Co-op City"
            if w["id"] in dest_ways:
                item["building_id"] = dest_ways[w["id"]]
            if kind == "school" and "name" in t:
                item["name"] = t["name"]
            site["buildings"].append(item)
        elif t.get("highway") in road_width:
            if t["highway"] == "service" and t.get("service") == "parking_aisle":
                continue
            site["roads"].append(
                {
                    "kind": t["highway"],
                    "name": t.get("name"),
                    "width_m": road_width[t["highway"]] * (1.3 if t.get("lanes") in ("3", "4") else 1.0),
                    "oneway": t.get("oneway") == "yes",
                    "line": [list(P(n)) for n in w["nodes"] if n in nodes],
                }
            )
        elif t.get("railway") == "rail" and t.get("service") != "crossover":
            site["rails"].append({"name": t.get("name"), "line": [list(P(n)) for n in w["nodes"] if n in nodes]})
        elif t.get("waterway") in ("river", "stream") or t.get("natural") == "coastline":
            site["waterways"].append({"kind": t.get("waterway", "shore"), "name": t.get("name"), "line": [list(P(n)) for n in w["nodes"] if n in nodes]})
        elif t.get("highway") in ("footway", "cycleway", "path", "pedestrian"):
            site["paths"].append({"kind": t["highway"], "line": [list(P(n)) for n in w["nodes"] if n in nodes]})
        else:
            k = t.get("leisure") or t.get("amenity") or t.get("landuse") or t.get("natural")
            if k in area_kind and w["nodes"][0] == w["nodes"][-1]:
                site["areas"].append({"kind": area_kind[k], "ring": pts, **({"name": t["name"]} if "name" in t else {}), **({"sport": t["sport"]} if "sport" in t else {})})
    for n in nodes.values():
        t = n.get("tags", {})
        if t.get("highway") == "bus_stop":
            site["bus_stops"].append({"name": t.get("name"), "at": list(P(n["id"]))})
        elif t.get("highway") == "crossing" or t.get("crossing"):
            site["crossings"].append({"at": list(P(n["id"])), "signal": t.get("crossing") == "traffic_signals"})

    (ROOT / "config" / "loop.json").write_text(json.dumps(loop, indent=2, ensure_ascii=False) + "\n")
    (ROOT / "config" / "site.json").write_text(json.dumps(site, separators=(",", ":"), ensure_ascii=False) + "\n")
    print(f"corners {C}")
    for r in roads:
        print(f"road {r['road_id']} {r['name']}: {math.dist(r['start'], r['end']):.0f} m")
    print(f"segments {[(s['segment_id'], s['capacity']) for s in segments]} total {sum(s['capacity'] for s in segments)}")
    print(f"site: {len(site['buildings'])} buildings, {len(site['roads'])} roads, {len(site['paths'])} paths, {len(site['areas'])} areas, {len(site['rails'])} rail ways, {len(site['waterways'])} waterways")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--fetch", action="store_true", help="download a fresh extract from the OpenStreetMap API first")
    args = ap.parse_args()
    if args.fetch:
        fetch()
    build()
