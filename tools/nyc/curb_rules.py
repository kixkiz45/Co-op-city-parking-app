"""Real curb rules from NYC DOT's posted parking signs (NYC Open Data).

    python tools/nyc/curb_rules.py --fetch   # refresh data/nyc/signs.json from data.cityofnewyork.us
    python tools/nyc/curb_rules.py           # rebuild config/curb_rules.json from the cache

Source: "Parking Regulation Locations and Signs" (dataset nfid-uabd), NYC Department of
Transportation via NYC Open Data, public under the NYC Open Data terms of use. The cache keeps only
the signs on the streets this app covers, and only the fields it needs.

Each simulated curb side is matched to the signs on that street and side, then the sign text is
parsed into rules: street sweeping (alternate side), school-day no standing, metered time limits,
back-in angle parking and bus stops. "No standing anytime" signs mark short zones (corners,
hydrants, bus stops) that the curb model already leaves out, so they are counted, not applied.
"""

from __future__ import annotations

import argparse
import json
import re
import urllib.parse
import urllib.request
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / "data" / "nyc" / "signs.json"
OUT = ROOT / "config" / "curb_rules.json"
DATASET = "nfid-uabd"
API = f"https://data.cityofnewyork.us/resource/{DATASET}.json"
FIELDS = ("order_number", "on_street", "from_street", "to_street", "side_of_street", "sign_code", "sign_description", "distance_from_intersection", "arrow_direction", "record_type")
# Every street in the covered section, so later coverage can reuse the same cache.
STREETS = (
    "EINSTEIN LOOP", "HUTCHINSON RIVER PARKWAY E", "HUTCH RIVER PARKWAY E", "ERDMAN PLACE", "ELGAR PLACE",
    "ERSKINE PLACE", "EARHART LANE", "HUNTER AVENUE", "BOLLER AVENUE", "STILLWELL AVENUE",
)
# Simulated curb side -> (street, side of street) in the DOT data. Inner = the shops side of the loop.
SEGMENT_SIGNS = {
    "A-in": ("HUTCHINSON RIVER PARKWAY EAST", "E"),
    "A-out": ("HUTCHINSON RIVER PARKWAY EAST", "W"),
    "B-in": ("EINSTEIN LOOP NORTH", "S"),
    "B-out": ("EINSTEIN LOOP NORTH", "N"),
    "C-in": ("EINSTEIN LOOP EAST", "W"),
    "C-out": ("EINSTEIN LOOP EAST", "E"),
    "D-in": ("EINSTEIN LOOP SOUTH", "N"),
    "D-out": ("EINSTEIN LOOP SOUTH", "S"),
}
DAYS = {"MONDAY": "Mon", "TUESDAY": "Tue", "WEDNESDAY": "Wed", "THURSDAY": "Thu", "FRIDAY": "Fri", "SATURDAY": "Sat", "SUNDAY": "Sun"}
TIME = r"(\d{1,2}(?::\d\d)?(?:AM|PM)|NOON|MIDNIGHT)"


def hhmm(t: str) -> str:
    """'9:30AM' -> '09:30', '7PM' -> '19:00', 'NOON' -> '12:00'."""
    if t == "NOON":
        return "12:00"
    if t == "MIDNIGHT":
        return "00:00"
    m = re.fullmatch(r"(\d{1,2})(?::(\d\d))?(AM|PM)", t)
    if not m:
        raise ValueError(t)
    h = int(m.group(1)) % 12 + (12 if m.group(3) == "PM" else 0)
    return f"{h:02d}:{m.group(2) or '00'}"


def parse(desc: str) -> dict | None:
    """One sign's text -> one rule, or None for signs that do not limit parking (panels, locators)."""
    d = re.sub(r"\s+", " ", desc.upper())
    if m := re.search(rf"SANITATION BROOM SYMBOL\) ([A-Z &]+?) {TIME}-{TIME}", d):
        days = [DAYS[w] for w in re.findall(r"[A-Z]+", m.group(1)) if w in DAYS]
        return {"kind": "sweeping", "days": days, "start": hhmm(m.group(2)), "end": hhmm(m.group(3))}
    if m := re.search(rf"NO STANDING SCHOOL DAYS {TIME}-{TIME}", d):
        return {"kind": "school_no_standing", "days": "school_days", "start": hhmm(m.group(1)), "end": hhmm(m.group(2))}
    if m := re.search(rf"(\d) HMP {TIME}-{TIME}( EXCEPT SUNDAY)?", d):
        days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] if m.group(4) else list(DAYS.values())
        return {"kind": "metered", "max_hours": int(m.group(1)), "days": days, "start": hhmm(m.group(2)), "end": hhmm(m.group(3))}
    if "BACK IN ANGLE PARKING" in d:
        return {"kind": "angle_back_in"}
    if d.startswith("BUS STOP"):
        return {"kind": "bus_stop"}
    if "NO STANDING ANYTIME" in d or "NO PARKING ANYTIME" in d:
        return {"kind": "no_standing_zone"}
    return None


def fetch() -> None:
    rows: dict[str, dict] = {}
    for street in STREETS:
        where = f"borough='Bronx' AND upper(on_street) like '%{street}%' AND record_type='Current'"
        url = f"{API}?{urllib.parse.urlencode({'$where': where, '$limit': 5000})}"
        with urllib.request.urlopen(url, timeout=60) as r:
            for row in json.load(r):
                key = f"{row['order_number']}|{row.get('sign_code')}|{row.get('distance_from_intersection')}|{row.get('arrow_direction')}"
                rows[key] = {k: row[k] for k in FIELDS if k in row}
    signs = sorted(rows.values(), key=lambda r: (r["on_street"], r.get("from_street", ""), r.get("side_of_street", ""), r["order_number"], r.get("sign_code", "")))
    CACHE.parent.mkdir(parents=True, exist_ok=True)
    CACHE.write_text(json.dumps({"source": f"NYC Open Data, dataset {DATASET} (NYC DOT parking regulation signs)", "signs": signs}, indent=1) + "\n")
    print(f"cached {len(signs)} signs on {len(STREETS)} streets")


def matches(sign: dict, street: str, side: str) -> bool:
    if sign["on_street"].replace("HUTCH RIVER", "HUTCHINSON RIVER") != street or sign.get("side_of_street") != side:
        return False
    # The parkway service road runs far beyond the loop: keep only the block between the loop's corners.
    if street.startswith("HUTCHINSON"):
        ends = f"{sign.get('from_street', '')} {sign.get('to_street', '')}"
        return "EINSTEIN LOOP SOUTH" in ends and "EINSTEIN LOOP NORTH" in ends
    return True


def build() -> dict:
    signs = json.loads(CACHE.read_text())["signs"]
    out = {}
    for seg, (street, side) in SEGMENT_SIGNS.items():
        mine = [s for s in signs if matches(s, street, side)]
        rules, zones = [], 0
        for s in mine:
            r = parse(s["sign_description"])
            if r is None:
                continue
            if r["kind"] == "no_standing_zone":
                zones += 1
            elif r not in rules:
                rules.append(r)
        kinds = Counter(r["kind"] for r in rules)
        out[seg] = {
            "street": street.title(),
            "side_of_street": side,
            "signs": len(mine),
            "no_standing_zone_signs": zones,
            "rules": sorted(rules, key=lambda r: (r["kind"], json.dumps(r))),
            "note": "no regulation signs on record for this side" if not mine else ", ".join(sorted(kinds)),
        }
    doc = {
        "source": "NYC DOT parking regulation signs, NYC Open Data dataset nfid-uabd",
        "verified": "posted signs on record with NYC DOT; not field-checked",
        "segments": out,
    }
    OUT.write_text(json.dumps(doc, indent=2) + "\n")
    return doc


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--fetch", action="store_true", help="refresh the cached signs from NYC Open Data first")
    if ap.parse_args().fetch:
        fetch()
    doc = build()
    for seg, v in doc["segments"].items():
        print(seg, v["street"], v["side_of_street"], v["signs"], "signs:", [r["kind"] + (f" {r.get('days')} {r.get('start')}-{r.get('end')}" if "start" in r else "") for r in v["rules"]])
