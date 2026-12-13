"""Observation ingest and forecast rules (AT-03, FR-03..05, SIM-04)."""

import copy
import json

import pytest

from coopsim.forecast import STALE_S, band, forecast, ingest, status, validate
from coopsim.paths import FIXTURE_DIR

BASELINE = json.loads((FIXTURE_DIR / "baseline.json").read_text())
CAPS = {"A-in": 16}


def obs(i, observed_t, received_t, gaps=3, occ=None, quality="good", key=None, namespace="synthetic"):
    return {
        "observation_id": f"o{i}", "idempotency_key": key or f"k{i}", "segment_id": "A-in", "geometry_version": "g",
        "observed_t": observed_t, "received_t": received_t, "observed_at": "x", "received_at": "x",
        "source_type": "synthetic_observer", "count_method": "manual_round",
        "occupied_count": None if quality == "blocked" else (occ if occ is not None else 16 - gaps),
        "usable_gap_count": None if quality == "blocked" else gaps, "quality": quality, "coverage_fraction": 1.0,
        "mode": "last_observed", "namespace": namespace, "reason": None,
    }


def test_late_older_record_never_supersedes_newer():
    feed = [obs(1, 1000, 1100, gaps=0), obs(2, 400, 1200, gaps=5)]  # second arrives later but is older
    latest = ingest(feed, CAPS, 1300)
    assert latest["latest"]["A-in"]["observation_id"] == "o1"
    assert latest["log"]["older_than_current"] == 1


def test_duplicate_is_dropped_by_idempotency_key():
    feed = [obs(1, 1000, 1100, gaps=0), obs(2, 1000, 1150, gaps=6, key="k1")]
    result = ingest(feed, CAPS, 1300)
    assert result["latest"]["A-in"]["usable_gap_count"] == 0
    assert result["log"]["duplicate"] == 1


@pytest.mark.parametrize("bad", [dict(occ=20, gaps=0), dict(occ=-1, gaps=17), dict(occ=10, gaps=9)])
def test_corrupt_count_cannot_invent_an_open_curb(bad):
    feed = [obs(1, 1000, 1100, gaps=0), obs(2, 1300, 1400, **bad)]
    result = ingest(feed, CAPS, 1500)
    assert result["latest"]["A-in"]["observation_id"] == "o1"
    assert status(result["latest"]["A-in"], 1500) == "full"


def test_record_not_yet_received_is_invisible():
    feed = [obs(1, 1000, 1100, gaps=0), obs(2, 1200, 2000, gaps=8)]
    assert ingest(feed, CAPS, 1500)["latest"]["A-in"]["observation_id"] == "o1"


def test_dropped_record_leaves_stale_not_free():
    feed = [obs(1, 1000, 1100, gaps=0)]
    assert status(ingest(feed, CAPS, 1000 + STALE_S + 1)["latest"]["A-in"], 1000 + STALE_S + 1) == "stale"


def test_blocked_view_is_unknown_and_short_forecast_abstains():
    feed = [obs(1, 61200, 61300, gaps=4), obs(2, 61800, 61900, quality="blocked")]
    latest = ingest(feed, CAPS, 62000)["latest"]["A-in"]
    assert status(latest, 62000) == "unknown"
    f = forecast("A-in", 62000, 62000 + 15 * 60, latest, BASELINE["table"], "weekday")
    assert f["p"] is None and f["abstain_reason"] == "observer_blocked"
    far = forecast("A-in", 62000, 62000 + 60 * 60, latest, BASELINE["table"], "weekday")
    assert far["basis"] == "baseline_only"


def test_synthetic_record_is_rejected_by_a_non_synthetic_store():
    assert validate(obs(1, 0, 1, namespace="external_historical"), 16) == "wrong_namespace"


def test_weekend_has_no_baseline_so_long_horizon_abstains():
    f = forecast("A-in", 60000, 63600, None, BASELINE["table"], "weekend")
    assert f["p"] is None and f["abstain_reason"] == "not_enough_data"


def test_bands_have_documented_thresholds():
    assert [band(p) for p in (None, 0.1, 0.4, 0.69, 0.7)] == ["unknown", "low", "medium", "medium", "high"]


def test_forecast_uses_only_observations_received_by_the_cutoff():
    fx = json.loads((FIXTURE_DIR / "scenarios" / "sim05-now-vs-arrival.json").read_text())
    as_of = fx["demo"]["now_t"]
    future_poisoned = copy.deepcopy(fx["observations"])
    for o in future_poisoned:
        if o["received_t"] > as_of and o["quality"] != "blocked":
            o["occupied_count"], o["usable_gap_count"] = 0, fx["capacities"][o["segment_id"]]
    a = ingest(fx["observations"], fx["capacities"], as_of)["latest"]
    b = ingest(future_poisoned, fx["capacities"], as_of)["latest"]
    for seg in fx["capacities"]:
        fa = forecast(seg, as_of, as_of + 3600, a.get(seg), BASELINE["table"], "weekday")
        fb = forecast(seg, as_of, as_of + 3600, b.get(seg), BASELINE["table"], "weekday")
        assert fa == fb


def test_golden_cases_match_current_rules():
    golden = json.loads((FIXTURE_DIR / "golden" / "forecast-cases.json").read_text())
    cache = {}
    for case in golden["cases"]:
        if "segment_id" not in case:
            continue
        sid = case["scenario_id"]
        fx = cache.setdefault(sid, json.loads((FIXTURE_DIR / "scenarios" / f"{sid}.json").read_text()))
        latest = ingest(fx["observations"], fx["capacities"], case["as_of_t"])["latest"].get(case["segment_id"])
        f = forecast(case["segment_id"], case["as_of_t"], case["as_of_t"] + case["horizon_min"] * 60, latest, BASELINE["table"], "weekday")
        assert f["basis"] == case["basis"] and f["abstain_reason"] == case["abstain_reason"]
        assert (f["p"] is None) == (case["p"] is None)
        if f["p"] is not None:
            assert abs(f["p"] - case["p"]) < golden["tolerance"]
