"""Five-minute departure frequencies from synthetic parking sessions, with a chronological holdout."""
from collections import defaultdict
from datetime import date
import json

from .build import CONTRACT_VERSION
from .engine import simulate
from .geometry import Loop
from .history import history_days
from .paths import FIXTURE_DIR


def dwell_bucket(start, now):
    if start == 0:
        return "overnight"  # already present at midnight, actual arrival unknown
    minutes = (now - start) / 60
    return str(sum(minutes >= limit for limit in (15, 30, 60, 120, 240)))


def samples(events, day):
    parked = {}
    cut = 0
    for cutoff in range(0, 86400 - 300, 300):
        while cut < len(events) and events[cut]["t"] <= cutoff:
            e = events[cut]
            vehicle = e.get("vehicle_id")
            if e["type"] == "park":
                parked[vehicle] = (e["segment_id"], e["t"])
            elif e["type"] == "depart":
                parked.pop(vehicle, None)
            cut += 1
        leaving = set()
        end = cut
        while end < len(events) and events[end]["t"] <= cutoff + 300:
            if events[end]["type"] == "depart":
                leaving.add(events[end]["vehicle_id"])
            end += 1
        curb = {}
        for vehicle, (side, start) in parked.items():
            key = f"{side}|{day}|{cutoff // 1800}"
            outcome = vehicle in leaving
            curb[key] = curb.get(key, False) or outcome
            yield key + "|" + dwell_bucket(start, cutoff), outcome
        yield from curb.items()


def build():
    loop = Loop.load()
    counts = defaultdict(lambda: [0, 0])
    scored = 0
    squared_error = 0.
    for day in history_days():
        if day.date >= date(2026, 11, 9):
            break  # all training and validation precede the interactive scenarios
        training = day.index < 140
        events = simulate(loop, day.cfg, day.seed).events
        for key, outcome in samples(events, "off" if day.weekend else "weekday"):
            if training:
                cell = counts[key]
                cell[0] += int(outcome)
                cell[1] += 1
            elif key.count("|") == 2 and key in counts:
                hits, n = counts[key]
                if n >= 30:
                    squared_error += ((hits + 1) / (n + 2) - outcome) ** 2
                    scored += 1
    doc = {"contract_version": CONTRACT_VERSION, "namespace": "synthetic", "days": 140,
           "horizon_s": 300, "trained_through": "2026-10-18", "heldout_days": 21,
           "heldout_curb_windows": scored, "heldout_curb_brier": round(squared_error / scored, 4),
           "counts": dict(sorted(counts.items()))}
    (FIXTURE_DIR / "departures.json").write_text(json.dumps(doc, separators=(",", ":")) + "\n")
