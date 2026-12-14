"""The NYC sign parser and the rules it produced for the loop's curb sides."""

import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("curb_rules", ROOT / "tools" / "nyc" / "curb_rules.py")
curb_rules = importlib.util.module_from_spec(spec)
spec.loader.exec_module(curb_rules)
RULES = json.loads((ROOT / "config" / "curb_rules.json").read_text())["segments"]


def test_parses_the_sign_texts_that_limit_parking():
    p = curb_rules.parse
    assert p("NO PARKING (SANITATION BROOM SYMBOL) WEDNESDAY 9:30AM-11AM <-> (SUPERSEDES SP-1)") == {"kind": "sweeping", "days": ["Wed"], "start": "09:30", "end": "11:00"}
    assert p("NO PARKING (SANITATION BROOM SYMBOL) MONDAY & THURSDAY 8AM-9:30AM -->")["days"] == ["Mon", "Thu"]
    assert p("NO STANDING SCHOOL DAYS 7AM-6PM --> (SUPERSEDES PS-87GA )") == {"kind": "school_no_standing", "days": "school_days", "start": "07:00", "end": "18:00"}
    assert p("2 HMP 9AM-7PM EXCEPT SUNDAY <-> (SUPERSEDES R7-182RB)") == {"kind": "metered", "max_hours": 2, "days": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], "start": "09:00", "end": "19:00"}
    assert p("BACK IN ANGLE PARKING ONLY --> (SUPERSEDES SP-7DA)") == {"kind": "angle_back_in"}
    assert p("PAY-BY-CELL LOCATOR NUMBER") is None
    assert p("LOCAL MTA BUS ROUTE PANEL (TEXT TO BE MODIFIED AS REQUESTED)") is None


def test_every_loop_side_is_swept_once_a_week_on_opposite_days():
    days = {seg: [r["days"] for r in v["rules"] if r["kind"] == "sweeping"] for seg, v in RULES.items()}
    for road in "BCD":
        assert days[f"{road}-in"] == [["Wed"]] and days[f"{road}-out"] == [["Thu"]], road


def test_school_side_of_loop_south_is_a_school_day_zone():
    kinds = {r["kind"] for r in RULES["D-out"]["rules"]}
    assert "school_no_standing" in kinds
    assert not any(r["kind"] == "school_no_standing" for seg, v in RULES.items() if seg != "D-out" for r in v["rules"])


def test_angle_parking_where_the_signs_say():
    angled = sorted(seg for seg, v in RULES.items() if any(r["kind"] == "angle_back_in" for r in v["rules"]))
    assert angled == ["B-out", "C-out"]


# --- the simulation obeys them -----------------------------------------------------------------
import pytest  # noqa: E402

from coopsim.config import scenario_config  # noqa: E402
from coopsim.engine import simulate  # noqa: E402
from coopsim.geometry import Loop  # noqa: E402
from coopsim.replay import replay  # noqa: E402


@pytest.fixture(scope="module")
def days():
    loop = Loop.load()
    out = {}
    for sid in ("sim01-normal-weekday", "sim08-street-cleaning", "sim09-holiday"):
        spec, cfg = scenario_config(sid)
        out[sid] = simulate(loop, cfg, spec["seed"])
    return out


def occupancy(sim, t):
    caps = {s: c.capacity_nominal for s, c in sim.curbs.items()}
    return replay(caps, sim.events, until_t=t, check=False).occupancy()


def test_only_school_staff_use_the_school_zone_on_a_school_day(days):
    sim = days["sim01-normal-weekday"]
    for e in sim.events:
        if e["type"] == "park" and e.get("segment_id") == "D-out" and 7 * 3600 <= e["t"] < 18 * 3600:
            assert sim.vehicles[e["vehicle_id"]].profile == "school_staff", e
    assert occupancy(sim, 10 * 3600)["D-out"] > 0  # staff are there


def test_the_swept_side_is_empty_while_the_sweeper_passes(days):
    sim = days["sim08-street-cleaning"]
    during = occupancy(sim, 10 * 3600)
    swept = [s for s, v in RULES.items() if any(r["kind"] == "sweeping" and "Wed" in r["days"] for r in v["rules"])]
    assert swept and all(during[s] == 0 for s in swept), during
    assert any(e["type"] == "depart" and e.get("reason") == "street_cleaning" for e in sim.events)
    # On a Tuesday nobody is swept off.
    assert not any(e.get("reason") == "street_cleaning" for e in days["sim01-normal-weekday"].events)


def test_meters_limit_daytime_stays(days):
    sim = days["sim01-normal-weekday"]
    parked = {}
    for e in sim.events:
        if e["type"] == "park":
            parked[e["vehicle_id"]] = (e["segment_id"], e["t"])
        elif e["type"] == "depart" and e["vehicle_id"] in parked:
            seg, t0 = parked.pop(e["vehicle_id"])
            if seg in ("B-in", "C-in", "D-in") and 9 * 3600 <= t0 < 16 * 3600:
                assert e["t"] - t0 <= 2 * 3600 + 600, (seg, t0, e["t"])


def test_shoppers_keep_loop_south_meters_busy_in_the_day(days):
    sim = days["sim01-normal-weekday"]
    profile = {e["vehicle_id"]: e.get("profile") for e in sim.events if e["type"] == "enter"}
    shopper_parks = [e for e in sim.events if e["type"] == "park" and profile.get(e["vehicle_id"]) == "shopper_metered"]
    on_loop_south = [e for e in shopper_parks if e["segment_id"] == "D-in"]
    assert len(shopper_parks) > 60
    assert len(on_loop_south) > len(shopper_parks) / 3


def test_every_tower_in_the_section_is_a_home_and_loop_south_fills_at_night(days):
    loop = Loop.load()
    homes = [b for b, rec in loop.buildings.items() if rec.get("home")]
    assert len(homes) == 10
    sim = days["sim01-normal-weekday"]
    homes_seen = {e.get("building_id") for e in sim.events if e["type"] == "enter" and e.get("profile") == "resident_evening"}
    assert homes_seen <= set(homes) and len(homes_seen) >= 8
    night = occupancy(sim, 23 * 3600)
    assert night["D-out"] >= sim.curbs["D-out"].capacity_nominal - 2


def test_towers_south_of_loop_south_drive_in_from_the_side_streets(days):
    sim = days["sim01-normal-weekday"]
    loop = Loop.load()
    south = {b for b, rec in loop.buildings.items() if rec.get("home") and rec["faces_road"] == "D"}
    entries = [e["entry_id"] for e in sim.events if e["type"] == "enter" and e.get("building_id") in south]
    assert entries.count("E3") > len(entries) / 2


def test_on_a_holiday_wednesday_nobody_is_swept_and_the_school_zone_is_open(days):
    sim = days["sim09-holiday"]
    assert not any(e.get("reason") == "street_cleaning" for e in sim.events)
    residents_in_school_zone = [
        e for e in sim.events
        if e["type"] == "park" and e.get("segment_id") == "D-out" and 7 * 3600 <= e["t"] < 18 * 3600
        and sim.vehicles[e["vehicle_id"]].profile != "school_staff"
    ]
    assert residents_in_school_zone


# --- the NYC calendar ---------------------------------------------------------------------------
from datetime import date  # noqa: E402

from coopsim.calendar import day_status  # noqa: E402


def test_calendar_suspends_cleaning_on_holidays_and_meters_only_on_major_ones():
    vets = day_status(date(2026, 11, 11))
    assert vets.asp_suspended and not vets.meters_suspended and vets.holiday == "Veterans Day"
    xmas = day_status(date(2026, 12, 25))
    assert xmas.asp_suspended and xmas.meters_suspended
    assert not day_status(date(2026, 11, 18)).asp_suspended


def test_calendar_knows_school_days_recesses_and_summer():
    assert day_status(date(2026, 11, 10)).school_day
    assert not day_status(date(2026, 11, 14)).school_day  # Saturday
    assert day_status(date(2026, 12, 28)).school_closure == "Winter recess"
    assert day_status(date(2027, 4, 26)).school_closure == "Spring recess"
    assert not day_status(date(2026, 9, 9)).school_day  # before the first day
    assert day_status(date(2026, 9, 10)).school_day
