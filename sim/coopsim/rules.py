"""The posted curb rules (config/curb_rules.json) as they apply on the simulated day.

Street cleaning and the school-day zone close a side for a window: drivers avoid it from half an
hour before, and cars parked there move out shortly before it starts. A metered side limits a stay
to its posted hours while the meter runs. School staff may use the school-day zone (Kwame's report;
the sign itself says only "no standing school days").
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from zoneinfo import ZoneInfo

from .calendar import day_status
from .config import hhmm_to_s

WEEKDAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
#: Drivers steer clear of a side this long before it closes, and cars start leaving this early.
LEAD_S = 2700
CLEAR_S = 2700
STAFF_PROFILE = "school_staff"


@dataclass(frozen=True)
class Window:
    start: int
    end: int
    kind: str  # "street_cleaning" | "school_zone"


@dataclass(frozen=True)
class Meter:
    start: int
    end: int
    max_s: int


def local_day(cfg: dict) -> tuple[str, bool]:
    """Weekday of the scenario's first local day, and whether schools are open (cfg can override)."""
    start = datetime.fromisoformat(cfg["start_utc"].replace("Z", "+00:00")).astimezone(ZoneInfo("America/New_York"))
    weekday = WEEKDAYS[start.weekday()]
    return weekday, cfg.get("school_day", day_status(start.date()).school_day)


class DayRules:
    def __init__(self, curb_rules: dict, cfg: dict):
        self.weekday, self.school_day = local_day(cfg)
        start = datetime.fromisoformat(cfg["start_utc"].replace("Z", "+00:00")).astimezone(ZoneInfo("America/New_York"))
        status = day_status(start.date())
        # NYC suspends alternate side parking on legal and religious holidays (config/nyc_calendar.json).
        self.cleaning_suspended = bool(cfg.get("asp_suspended", status.asp_suspended))
        self.meters_suspended = status.meters_suspended
        self.windows: dict[str, list[Window]] = {}
        self.meters: dict[str, Meter] = {}
        for sid, seg in curb_rules.get("segments", {}).items():
            wins = []
            for r in seg["rules"]:
                if r["kind"] == "sweeping" and self.weekday in r["days"] and not self.cleaning_suspended:
                    wins.append(Window(hhmm_to_s(r["start"]), hhmm_to_s(r["end"]), "street_cleaning"))
                elif r["kind"] == "school_no_standing" and self.school_day:
                    wins.append(Window(hhmm_to_s(r["start"]), hhmm_to_s(r["end"]), "school_zone"))
                elif r["kind"] == "metered" and self.weekday in r["days"] and not self.meters_suspended:
                    self.meters[sid] = Meter(hhmm_to_s(r["start"]), hhmm_to_s(r["end"]), r["max_hours"] * 3600)
            self.windows[sid] = wins

    @staticmethod
    def exempt(w: Window, profile: str) -> bool:
        return w.kind == "school_zone" and profile == STAFF_PROFILE

    def closed(self, sid: str, t: int, profile: str) -> Window | None:
        """The window that keeps this driver off the side at time t (or about to), if any."""
        for w in self.windows.get(sid, []):
            if not self.exempt(w, profile) and w.start - LEAD_S <= t < w.end:
                return w
        return None

    def meter_deadline(self, sid: str, t: int) -> int | None:
        """Latest legal departure for a car parked at t, while the meter runs that day."""
        m = self.meters.get(sid)
        if m is None or t >= m.end:
            return None
        return max(t, m.start) + m.max_s if max(t, m.start) + m.max_s < m.end else None
