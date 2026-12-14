"""Six months of synthetic history: one simulated day per calendar date, June to November 2026.

Each day is the base scenario adjusted for what that date really was in New York: weekday or
weekend, holidays and school breaks (config/nyc_calendar.json, through DayRules), the summer
vacation dip, and a seeded wet-weather pattern that matches the 3D scene's synthetic weather
(web/src/domain/weather.ts). Everything is synthetic; nothing here is an observation.
"""

from __future__ import annotations

import math
import random
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from .calendar import day_status
from .config import load_raw, merge

TZ = ZoneInfo("America/New_York")
FIRST_DAY = date(2026, 6, 1)
DAYS = 182  # through 2026-11-29
HISTORY_SEED = 9_000

#: Mean temperature (°F) and chance of a wet day, by month (same table as weather.ts).
CLIMATE = [(33, .36), (35, .33), (43, .36), (54, .36), (63, .36), (72, .33), (78, .33), (77, .33), (70, .3), (58, .3), (48, .33), (38, .36)]


def _rand(seed: int) -> float:
    x = math.sin(seed * 12.9898 + 78.233) * 43758.5453
    return x - math.floor(x)


@dataclass(frozen=True)
class DayWeather:
    kind: str  # "dry" | "rain" | "snow"
    start_h: float
    hours: float
    temp_f: int


def day_weather(d: date) -> DayWeather:
    """The day's wet spell, as weather.ts draws it (temperature taken at the spell's middle)."""
    mean, wet = CLIMATE[d.month - 1]
    seed = d.year * 400 + d.month * 31 + d.day
    start = 4 + _rand(seed + 3) * 15
    length = 2 + _rand(seed + 4) * 5
    mid = start + length / 2
    temp = round(mean + (_rand(seed) - 0.5) * 16 + 7 * math.sin((mid - 9) / 24 * 2 * math.pi))
    if _rand(seed + 1) >= wet:
        return DayWeather("dry", 0, 0, temp)
    return DayWeather("snow" if temp <= 34 else "rain", start, length, temp)


@dataclass(frozen=True)
class HistoryDay:
    index: int
    date: date
    weekday: str
    weekend: bool
    holiday: str | None
    school_day: bool
    weather: DayWeather
    cfg: dict
    seed: int


def _start_utc(d: date) -> str:
    local = datetime.combine(d, time(0), TZ)
    return local.astimezone(ZoneInfo("UTC")).strftime("%Y-%m-%dT%H:%M:%SZ")


def history_day(i: int, raw: dict | None = None) -> HistoryDay:
    raw = raw or load_raw()
    d = FIRST_DAY + timedelta(days=i)
    seed = HISTORY_SEED + i
    rng = random.Random(f"history6m:{seed}")
    status = day_status(d)
    weekday = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")[d.weekday()]
    weekend = weekday in ("Sat", "Sun")
    off = weekend or status.meters_suspended  # major holidays look like a Sunday
    wx = day_weather(d)
    noise = rng.uniform(0.9, 1.1)
    scale = {"worker_daytime": 1.0, "resident_errand": 1.0, "visitor_short": 1.0, "resident_evening": 1.0, "shopper_metered": 1.0}
    overnight = dict(raw["base"]["overnight"])
    occupancy = raw["base"]["initial_occupancy"]
    if off:
        # Few commuters; errands and visitors spread through the day; people sleep in.
        scale.update(worker_daytime=0.15, resident_errand=1.5, visitor_short=1.7, resident_evening=0.7,
                     shopper_metered=0.5 if weekday == "Sun" or status.meters_suspended else 1.2)
        overnight["morning_departure_share"] = 0.3
    elif status.holiday:
        scale.update(worker_daytime=0.6, resident_errand=1.2, visitor_short=1.3)
    if d.month in (7, 8):
        occupancy -= 0.05  # vacation: a few cars are away all week
        scale["resident_evening"] *= 0.9
    if wx.kind == "rain":
        scale["resident_errand"] *= 0.8
        scale["visitor_short"] *= 0.8
        overnight["morning_departure_share"] *= 0.9
    elif wx.kind == "snow":
        scale["resident_errand"] *= 0.5
        scale["visitor_short"] *= 0.5
        overnight["morning_departure_share"] *= 0.7
    scale = {k: round(v * noise, 3) for k, v in scale.items()}
    cfg = merge(raw["base"], {
        "start_utc": _start_utc(d),
        "day_type": "weekend" if off else "weekday",
        "initial_occupancy": round(occupancy, 3),
        "overnight": overnight,
        "profile_scale": scale,
    })
    return HistoryDay(i, d, weekday, off, status.holiday, status.school_day, wx, cfg, seed)


def history_days() -> list[HistoryDay]:
    raw = load_raw()
    return [history_day(i, raw) for i in range(DAYS)]
