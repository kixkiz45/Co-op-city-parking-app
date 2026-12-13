"""Imperfect observation stream, generated separately from truth.

Observer rounds sample truth at observed_t; faults (missed, duplicate, delayed, corrupt, partial,
blocked, late) are injected with their own seeded RNG. Records are emitted in *received* order, which
is the order a feed consumer would see them.
"""

from __future__ import annotations

import random
from datetime import datetime, timedelta, timezone

from .config import hhmm_to_s
from .replay import occupancy_timeline, value_at


def iso(start_utc: str, t: int) -> str:
    base = datetime.strptime(start_utc, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    return (base + timedelta(seconds=t)).strftime("%Y-%m-%dT%H:%M:%SZ")


def _in_window(rules: list[dict], sid: str, t: int) -> dict | None:
    for rule in rules:
        if sid in rule["segments"] and hhmm_to_s(rule["window"][0]) <= t < hhmm_to_s(rule["window"][1]):
            return rule
    return None


def generate_observations(
    scenario_id: str,
    cfg: dict,
    seed: int,
    capacities: dict[str, int],
    events: list[dict],
    geometry_version: str,
) -> tuple[list[dict], dict[str, str]]:
    oc = cfg["observation"]
    rng = random.Random(f"{seed}:observations")
    timeline = occupancy_timeline(capacities, events)
    start_utc = cfg["start_utc"]
    records: list[dict] = []
    faults: dict[str, str] = {}
    duration = cfg["duration_s"]

    for round_no, round_t in enumerate(range(0, duration, oc["round_s"])):
        for i, sid in enumerate(sorted(capacities)):
            observed_t = round_t + i * oc["stagger_s"]
            if observed_t >= duration:
                continue
            key = f"{scenario_id}:{sid}:r{round_no:03d}"
            obs_id = f"obs-{sid}-r{round_no:03d}"
            if rng.random() < oc["p_missed"]:
                continue
            occ, cap = value_at(timeline[sid], observed_t)
            received_t = observed_t + rng.randint(*oc["receive_delay_s"])
            quality, coverage, occupied, gaps, reason = "good", 1.0, occ, cap - occ, None
            fault = None

            blocked = _in_window(oc["blocked"], sid, observed_t)
            late = _in_window(oc["late"], sid, observed_t)
            if blocked:
                quality, coverage, occupied, gaps = "blocked", 0.0, None, None
                reason, fault = "view blocked (synthetic)", "blocked"
            elif rng.random() < oc["p_partial"]:
                coverage = round(rng.uniform(0.5, 0.8), 2)
                quality, occupied, gaps = "degraded", int(occ * coverage), None
                reason, fault = "partial view: occupied count is a lower bound, gaps unknown", "partial"
            elif rng.random() < oc["p_corrupt"]:
                occupied = cap + rng.randint(3, 9) if rng.random() < 0.5 else -rng.randint(1, 4)
                gaps = rng.randint(4, 12)
                fault = "corrupt"
            if late:
                received_t += late["extra_delay_s"]
                fault = fault or "delayed"
            elif rng.random() < oc["p_delayed"]:
                received_t += rng.randint(*oc["delayed_extra_s"])
                fault = fault or "reordered"

            record = {
                "observation_id": obs_id,
                "idempotency_key": key,
                "segment_id": sid,
                "geometry_version": geometry_version,
                "observed_t": observed_t,
                "received_t": received_t,
                "observed_at": iso(start_utc, observed_t),
                "received_at": iso(start_utc, received_t),
                "source_type": "synthetic_observer",
                "count_method": "manual_round",
                "occupied_count": occupied,
                "usable_gap_count": gaps,
                "quality": quality,
                "coverage_fraction": coverage,
                "mode": "last_observed",
                "namespace": "synthetic",
                "reason": reason,
            }
            records.append(record)
            if fault:
                faults[obs_id] = fault
            if rng.random() < oc["p_duplicate"]:
                dup = dict(record)
                dup["observation_id"] = obs_id + "-dup"
                dup["received_t"] = received_t + rng.randint(30, 900)
                dup["received_at"] = iso(start_utc, dup["received_t"])
                records.append(dup)
                faults[dup["observation_id"]] = "duplicate"

    records.sort(key=lambda r: (r["received_t"], r["observation_id"]))
    return records, faults
