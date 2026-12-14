"""The NYC calendar (config/nyc_calendar.json): which days suspend street cleaning or meters, and
which weekdays the public schools are closed.

Outside the dates the file covers, a weekday counts as a school day and street cleaning runs.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import date
from functools import lru_cache

from .paths import CONFIG_DIR


@dataclass(frozen=True)
class DayStatus:
    asp_suspended: bool
    meters_suspended: bool
    school_day: bool
    holiday: str | None  # why street cleaning is off, if it is
    school_closure: str | None  # why schools are closed on a weekday, if they are


@lru_cache(maxsize=1)
def load() -> dict:
    return json.loads((CONFIG_DIR / "nyc_calendar.json").read_text())


def _school(cal: dict, d: date) -> tuple[bool, str | None]:
    if d.weekday() >= 5:
        return False, None
    iso = d.isoformat()
    years = cal["school_years"]
    if any(y["first_day"] <= iso <= y["last_day"] for y in years):
        for c in cal["school_closed"]:
            if c["from"] <= iso <= c["to"]:
                return False, c["name"]
        return True, None
    first, last = min(y["first_day"] for y in years), max(y["last_day"] for y in years)
    if first <= iso <= last:  # between two known school years
        return False, "Summer break"
    return True, None


def day_status(d: date, cal: dict | None = None) -> DayStatus:
    cal = cal or load()
    iso = d.isoformat()
    hit = next((h for h in cal["asp_suspended"] if h["date"] == iso), None)
    school, closure = _school(cal, d)
    return DayStatus(
        asp_suspended=hit is not None,
        meters_suspended=bool(hit and hit.get("meters_suspended")),
        school_day=school,
        holiday=hit["name"] if hit else None,
        school_closure=closure,
    )
