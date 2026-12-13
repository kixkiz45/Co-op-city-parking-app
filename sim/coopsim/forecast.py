"""Observation ingest, B0 / B1 baselines and the blended forecast.

This is the reference specification. web/src/domain/{observations,forecast}.ts implements the same
rules and is checked against golden cases written by `python -m coopsim build`.
"""

from __future__ import annotations

import math

MODEL_VERSION = "b0-b1-blend-1.0.0"
FEATURE_VERSION = "tow15-lastobs-1.0.0"
STALE_S = 15 * 60          # manual counts become stale after 15 minutes (SRS §05 proposed default)
TAU_MIN = 20.0             # persistence decay time constant
MIN_SUPPORT = 20           # B0 minimum pooled samples, fixed before evaluation
BIN_MIN = 15
BANDS = (("high", 0.70), ("medium", 0.40), ("low", 0.0))


def band(p: float | None) -> str:
    if p is None:
        return "unknown"
    for name, lo in BANDS:
        if p >= lo:
            return name
    return "low"


# --- ingest -------------------------------------------------------------------------------

def validate(o: dict, capacity: int) -> str | None:
    if o["namespace"] != "synthetic":
        return "wrong_namespace"
    if o["quality"] == "blocked":
        return None
    occ, gaps = o["occupied_count"], o["usable_gap_count"]
    if occ is None or not (0 <= occ <= capacity):
        return "impossible_count"
    if gaps is not None and (gaps < 0 or occ + gaps > capacity):
        return "impossible_count"
    if o["received_t"] < o["observed_t"]:
        return "received_before_observed"
    return None


def ingest(observations: list[dict], capacities: dict[str, int], as_of: int) -> dict:
    """Fold every observation received by `as_of` into the latest accepted record per segment."""
    seen: set[str] = set()
    latest: dict[str, dict] = {}
    log = {"accepted": 0, "duplicate": 0, "rejected": 0, "older_than_current": 0}
    for o in sorted(observations, key=lambda r: (r["received_t"], r["observation_id"])):
        if o["received_t"] > as_of:
            break
        if o["idempotency_key"] in seen:
            log["duplicate"] += 1
            continue
        seen.add(o["idempotency_key"])
        if validate(o, capacities[o["segment_id"]]):
            log["rejected"] += 1
            continue
        cur = latest.get(o["segment_id"])
        if cur is not None and o["observed_t"] <= cur["observed_t"]:
            log["older_than_current"] += 1
            continue
        latest[o["segment_id"]] = o
        log["accepted"] += 1
    return {"latest": latest, "log": log}


def status(o: dict | None, as_of: int) -> str:
    if o is None:
        return "unknown"
    if o["quality"] == "blocked":
        return "unknown"
    if as_of - o["observed_t"] > STALE_S:
        return "stale"
    if o["usable_gap_count"] is None:
        return "partial"
    return "full" if o["usable_gap_count"] == 0 else "free"


# --- B0 seasonal ---------------------------------------------------------------------------

def tod_bin(t: int) -> int:
    return (t % 86400) // (BIN_MIN * 60)


def b0(table: dict, segment_id: str, day_type: str, t: int) -> tuple[float | None, int]:
    rows = table.get(segment_id, {}).get(day_type)
    if rows is None:
        return None, 0
    nbins = len(rows)
    i = tod_bin(t)
    k = n = 0
    for j in (i - 1, i, i + 1):
        kk, nn = rows[j % nbins]
        k += kk
        n += nn
    if n < MIN_SUPPORT:
        return None, n
    return (k + 1) / (n + 2), n


# --- B1 persistence + blend -----------------------------------------------------------------

def p_now(gaps: int) -> float:
    if gaps >= 3:
        return 0.97
    if gaps == 2:
        return 0.90
    if gaps == 1:
        return 0.75
    return 0.05


def forecast(segment_id: str, as_of: int, target_t: int, latest: dict | None, table: dict, day_type: str) -> dict:
    h_min = max(0.0, (target_t - as_of) / 60.0)
    p0, support = b0(table, segment_id, day_type, target_t)
    out = {
        "segment_id": segment_id, "as_of_t": as_of, "target_t": target_t, "p": None, "basis": None,
        "abstain_reason": None, "evidence_age_s": None, "baseline_p": p0, "baseline_support": support,
        "persistence_p": None, "weight_recent": 0.0, "model_version": MODEL_VERSION, "feature_version": FEATURE_VERSION,
        "cutoff_t": as_of,
    }
    st = status(latest, as_of)
    if latest is not None:
        out["evidence_age_s"] = as_of - latest["observed_t"]
    if st in ("free", "full"):
        age_min = (as_of - latest["observed_t"]) / 60.0
        pn = p_now(latest["usable_gap_count"])
        w = math.exp(-(h_min + age_min) / TAU_MIN)
        out["persistence_p"], out["weight_recent"] = pn, w
        if p0 is not None:
            out["p"], out["basis"] = w * pn + (1 - w) * p0, "recent_and_baseline"
        elif h_min <= 15:
            out["p"], out["basis"] = w * pn + (1 - w) * 0.5, "recent_only"
        else:
            out["abstain_reason"] = "not_enough_data"
        return out
    blocked = latest is not None and latest["quality"] == "blocked" and as_of - latest["observed_t"] <= STALE_S
    if blocked and h_min < 30:
        out["abstain_reason"] = "observer_blocked"
        return out
    if p0 is not None:
        out["p"], out["basis"] = p0, "baseline_only"
        return out
    out["abstain_reason"] = "not_enough_data"
    return out


def persistence_only(latest: dict | None, as_of: int, target_t: int) -> float | None:
    """B1 alone (for evaluation): recent status decayed toward 0.5, abstains when not fresh."""
    if status(latest, as_of) not in ("free", "full"):
        return None
    h_min = max(0.0, (target_t - as_of) / 60.0)
    age_min = (as_of - latest["observed_t"]) / 60.0
    w = math.exp(-(h_min + age_min) / TAU_MIN)
    return w * p_now(latest["usable_gap_count"]) + (1 - w) * 0.5
