"""Loop geometry (Einstein Loop, from OpenStreetMap): local metric frame, slots, walk table and WGS84 GeoJSON.

GIS stays separate from observations, forecasts and routing (SRS guardrail): this module only
describes where things are, never how full they are.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass, replace
from functools import cached_property
from pathlib import Path

from .paths import CONFIG_DIR

#: Curb length per back-in angled stall: a 2.6 m stall at 45 degrees takes about 3.6 m along the curb.
ANGLE_STALL_M = 3.6

METRES_PER_DEG_LAT = 111_320.0
ROAD_CROSSING_M = 12  # crossing the road to reach an outer-side stretch


@dataclass(frozen=True)
class Road:
    road_id: str
    start: tuple[float, float]
    end: tuple[float, float]
    travel_s: int

    @property
    def length(self) -> float:
        return math.dist(self.start, self.end)

    @property
    def direction(self) -> tuple[float, float]:
        dx, dy = self.end[0] - self.start[0], self.end[1] - self.start[1]
        n = math.hypot(dx, dy)
        return dx / n, dy / n

    def inner_normal(self) -> tuple[float, float]:
        """Unit normal pointing toward the loop centre (the building side)."""
        dx, dy = self.direction
        # Clockwise loop: the centre is on the right-hand side of travel.
        return dy, -dx

    def point_at(self, s: float, offset: float) -> tuple[float, float]:
        dx, dy = self.direction
        nx, ny = self.inner_normal()
        return (self.start[0] + dx * s + nx * offset, self.start[1] + dy * s + ny * offset)


@dataclass(frozen=True)
class Segment:
    segment_id: str
    road_id: str
    side: str
    from_s: float
    to_s: float
    capacity: int
    length_m: float


class Loop:
    def __init__(self, raw: dict):
        self.raw = raw
        self.geometry_version: str = raw["geometry_version"]
        self.curb_offset: float = raw["curb_offset_m"]
        self.roads: dict[str, Road] = {
            r["road_id"]: Road(r["road_id"], tuple(r["start"]), tuple(r["end"]), r["travel_s"]) for r in raw["roads"]
        }
        self.road_order: list[str] = [r["road_id"] for r in raw["roads"]]
        self.segments: dict[str, Segment] = {
            s["segment_id"]: Segment(
                s["segment_id"], s["road_id"], s["side"], s["from_s"], s["to_s"], s["capacity"], s["length_m"]
            )
            for s in raw["segments"]
        }
        self.buildings: dict[str, dict] = {b["building_id"]: b for b in raw["buildings"]}
        self.entries: dict[str, dict] = {e["entry_id"]: e for e in raw["entries"]}
        self.exits_after_road: dict[str, str] = {x["after_road"]: x["exit_id"] for x in raw["exits"]}

    @classmethod
    def load(cls, path: Path | None = None) -> "Loop":
        loop = cls(json.loads((path or CONFIG_DIR / "loop.json").read_text()))
        rules = CONFIG_DIR / "curb_rules.json"
        if path is None and rules.exists():
            loop.apply_curb_rules(json.loads(rules.read_text()))
        return loop

    def apply_curb_rules(self, doc: dict):
        """Posted signs change the curb itself: back-in angle parking fits more cars per metre."""
        self.curb_rules = doc
        for sid, seg in list(self.segments.items()):
            if self.parks_angled(sid):
                self.segments[sid] = replace(seg, capacity=int(seg.length_m // ANGLE_STALL_M))

    def parks_angled(self, sid: str) -> bool:
        seg = self.curb_rules.get("segments", {}).get(sid, {})
        return any(r["kind"] == "angle_back_in" for r in seg.get("rules", []))

    def capacity_source(self, sid: str) -> str:
        if self.parks_angled(sid):
            return f"posted back-in angle parking (NYC DOT signs): about {ANGLE_STALL_M} m of curb per stall; stalls not yet surveyed"
        return self.raw["capacity_source"]

    #: Posted NYC DOT rules per curb side (tools/nyc/curb_rules.py); empty when not loaded.
    curb_rules: dict = {}

    def rules_of(self, sid: str) -> dict | None:
        seg = self.curb_rules.get("segments", {}).get(sid)
        if seg is None:
            return None
        return {"source": self.curb_rules["source"], "verified": self.curb_rules["verified"], "signs": seg["signs"], "rules": seg["rules"]}

    # --- topology -------------------------------------------------------------------------
    def next_road(self, road_id: str) -> str:
        i = self.road_order.index(road_id)
        return self.road_order[(i + 1) % len(self.road_order)]

    def segments_on(self, road_id: str) -> list[Segment]:
        return [s for s in self.segments.values() if s.road_id == road_id]

    def roads_from_entry(self, entry_id: str) -> list[str]:
        first = self.entries[entry_id]["first_road"]
        i = self.road_order.index(first)
        return self.road_order[i:] + self.road_order[:i]

    def detour_s(self, entry_id: str, segment_id: str) -> int:
        """Driving seconds from an entry to the start of the segment's road (one-way loop)."""
        order = self.roads_from_entry(entry_id)
        road = self.segments[segment_id].road_id
        return sum(self.roads[r].travel_s for r in order[: order.index(road)])

    # --- placement ------------------------------------------------------------------------
    def side_offset(self, seg: Segment) -> float:
        return self.curb_offset if seg.side == "inner" else -self.curb_offset

    def curb_line(self, segment_id: str) -> list[tuple[float, float]]:
        seg = self.segments[segment_id]
        road = self.roads[seg.road_id]
        off = self.side_offset(seg)
        return [road.point_at(seg.from_s, off), road.point_at(seg.to_s, off)]

    def slot_s(self, segment_id: str, slot: int) -> float:
        seg = self.segments[segment_id]
        return seg.from_s + (slot + 0.5) * (seg.to_s - seg.from_s) / seg.capacity

    def slot_point(self, segment_id: str, slot: int) -> tuple[float, float]:
        seg = self.segments[segment_id]
        return self.roads[seg.road_id].point_at(self.slot_s(segment_id, slot), self.side_offset(seg))

    # --- walking --------------------------------------------------------------------------
    def crosses_road(self, building_id: str, segment_id: str) -> bool:
        """True when the curb is on the far side of its road from the building's door."""
        seg = self.segments[segment_id]
        road = self.roads[seg.road_id]
        ex, ey = self.buildings[building_id]["entrance"]
        nx, ny = road.inner_normal()
        door_side = (ex - road.start[0]) * nx + (ey - road.start[1]) * ny
        return (door_side > 0) != (self.side_offset(seg) > 0)

    def slot_walk_m(self, building_id: str, segment_id: str, slot: int) -> float:
        """Straight-line walk with a 20% allowance for paths, plus a crossing when needed."""
        ex, ey = self.buildings[building_id]["entrance"]
        px, py = self.slot_point(segment_id, slot)
        crossing = ROAD_CROSSING_M if self.crosses_road(building_id, segment_id) else 0
        return 1.2 * math.hypot(px - ex, py - ey) + crossing

    @cached_property
    def walk_m(self) -> dict[str, dict[str, int]]:
        """Walk from each building entrance to the nearest slot of each stretch (rounded metres)."""
        return {
            b: {
                sid: round(min(self.slot_walk_m(b, sid, k) for k in range(seg.capacity)))
                for sid, seg in self.segments.items()
            }
            for b in self.buildings
        }

    def nearest_slots(self, building_id: str, segment_id: str) -> list[int]:
        seg = self.segments[segment_id]
        return sorted(range(seg.capacity), key=lambda k: (self.slot_walk_m(building_id, segment_id, k), k))

    # --- interchange ----------------------------------------------------------------------
    def to_wgs84(self, x: float, y: float) -> tuple[float, float]:
        a = self.raw["frame"]["wgs84_anchor"]
        lat = a["lat"] + y / METRES_PER_DEG_LAT
        lon = a["lon"] + x / (METRES_PER_DEG_LAT * math.cos(math.radians(a["lat"])))
        return round(lon, 7), round(lat, 7)

    def from_wgs84(self, lon: float, lat: float) -> tuple[float, float]:
        a = self.raw["frame"]["wgs84_anchor"]
        y = (lat - a["lat"]) * METRES_PER_DEG_LAT
        x = (lon - a["lon"]) * METRES_PER_DEG_LAT * math.cos(math.radians(a["lat"]))
        return x, y

    def geojson(self) -> dict:
        features = []
        for sid, seg in self.segments.items():
            features.append(
                {
                    "type": "Feature",
                    "properties": {
                        "segment_id": sid,
                        "road_id": seg.road_id,
                        "side": seg.side,
                        "capacity": seg.capacity,
                        "geometry_version": self.geometry_version,
                        "schematic": False,
                        "source": "OpenStreetMap-derived road line; curb offset assumed",
                    },
                    "geometry": {"type": "LineString", "coordinates": [list(self.to_wgs84(*p)) for p in self.curb_line(sid)]},
                }
            )
        return {"type": "FeatureCollection", "features": features}

    def fixture(self, contract_version: str) -> dict:
        return {
            "kind": "geometry",
            "contract_version": contract_version,
            "geometry_version": self.geometry_version,
            "label": self.raw["label"],
            "frame": self.raw["frame"],
            "road_width_m": self.raw["road_width_m"],
            "curb_offset_m": self.curb_offset,
            "loop_half_size_m": self.raw["loop_half_size_m"],
            "circulation": self.raw["circulation"],
            "roads": self.raw["roads"],
            "segments": [
                {
                    "segment_id": sid,
                    "road_id": seg.road_id,
                    "side": seg.side,
                    "capacity": seg.capacity,
                    "capacity_source": self.capacity_source(sid),
                    "length_m": seg.length_m,
                    "from_s": seg.from_s,
                    "to_s": seg.to_s,
                    "local_line": [list(p) for p in self.curb_line(sid)],
                    "geometry_version": self.geometry_version,
                    "verified_at": None,
                    **({"curb_rules": r} if (r := self.rules_of(sid)) else {}),
                }
                for sid, seg in self.segments.items()
            ],
            "buildings": self.raw["buildings"],
            "entries": self.raw["entries"],
            "exits": self.raw["exits"],
            "fallback_facilities": self.raw["fallback_facilities"],
            "walk_m": self.walk_m,
            "detour_s": {e: {sid: self.detour_s(e, sid) for sid in self.segments} for e in self.entries},
            "geojson": self.geojson(),
        }
