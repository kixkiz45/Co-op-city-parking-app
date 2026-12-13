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
