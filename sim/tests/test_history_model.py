"""Six months of synthetic history and the M1 model trained on it."""

import gzip
import json
from datetime import date
from pathlib import Path

from coopsim.geometry import Loop
from coopsim.history import DAYS, day_weather, history_day
from coopsim.model import TRAIN_DAYS, features, predict, run, train

ROOT = Path(__file__).resolve().parents[2]


def test_history_covers_six_months_on_the_real_calendar():
    first, last = history_day(0), history_day(DAYS - 1)
    assert (first.date, last.date) == (date(2026, 6, 1), date(2026, 11, 29))
    vets = history_day((date(2026, 11, 11) - first.date).days)
    assert vets.holiday == "Veterans Day" and not vets.school_day and vets.cfg["day_type"] == "weekday"
    sat = history_day((date(2026, 11, 14) - first.date).days)
    assert sat.weekend and sat.cfg["day_type"] == "weekend"
    assert sat.cfg["profile_scale"]["worker_daytime"] < 0.3
    # Local midnight in New York, across the DST change.
    assert history_day(0).cfg["start_utc"] == "2026-06-01T04:00:00Z"
    assert last.cfg["start_utc"] == "2026-11-29T05:00:00Z"


def test_history_days_are_repeatable():
    assert history_day(40) == history_day(40)


def test_weather_matches_the_scene_pattern():
    assert day_weather(date(2026, 7, 4)) == day_weather(date(2026, 7, 4))
    assert {day_weather(date(2026, 1, d)).kind for d in range(1, 32)} >= {"dry", "snow"}


def test_features_see_the_posted_rules_and_the_count():
    loop = Loop.load()
    wed = history_day((date(2026, 11, 18) - date(2026, 6, 1)).days)
    r = run(loop, wed)
    f = features(r.info, "B-in", 9 * 3600, 10 * 3600, None)
    assert "B-in|closed" in f  # Wednesday sweep, 9:30-11
    assert "obs:unknown|h60" in f


def test_training_learns_a_simple_signal():
    rows = [(["bias", "a"], 1)] * 50 + [(["bias", "b"], 0)] * 50
    w = train(rows)
    assert predict(w, ["bias", "a"]) > 0.8 and predict(w, ["bias", "b"]) < 0.2


def test_committed_report_m1_beats_the_blend_on_the_holdout():
    report = json.loads((ROOT / "docs" / "reports" / "model-vs-blend.json").read_text())
    assert report["history"]["days"] == DAYS and f"({TRAIN_DAYS} days)" in report["history"]["train"]
    for h in ("15", "30", "60"):
        m1, blend = report["common_subset"]["M1"][h], report["common_subset"]["blend"][h]
        assert m1["brier"] < blend["brier"], h
    csv = gzip.decompress((ROOT / "data" / "history" / "occupancy-15min.csv.gz").read_bytes()).decode().splitlines()
    assert csv[0].startswith("date,weekday,day_type") and len(csv) == 1 + DAYS * 96 * 8
