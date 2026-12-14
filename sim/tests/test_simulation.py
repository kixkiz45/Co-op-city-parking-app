"""SIM-01..07 truth-stream invariants, determinism and scenario-specific behaviour."""

import json

import pytest

from coopsim.build import build_scenario
from coopsim.canonical import event_digest
from coopsim.config import load_raw, scenario_config
from coopsim.engine import simulate
from coopsim.geometry import Loop
from coopsim.replay import ReplayError, apply, initial_state, replay, verify

RAW = load_raw()
SCENARIOS = [s["scenario_id"] for s in RAW["scenarios"]]


@pytest.fixture(scope="module")
def loop():
    return Loop.load()


@pytest.fixture(scope="module")
def built(loop):
    return {sid: build_scenario(loop, sid, RAW) for sid in SCENARIOS}


def test_required_scenarios_exist():
    # SIM-01..07 from the SRS, plus SIM-08 (street cleaning, from the posted NYC signs) and SIM-09 (a holiday).
    assert sorted(s["sim_ref"] for s in RAW["scenarios"]) == [f"SIM-0{i}" for i in range(1, 10)]


@pytest.mark.parametrize("sid", SCENARIOS)
def test_same_seed_and_version_gives_same_digest(loop, built, sid):
    again = build_scenario(loop, sid, RAW)
    assert again["event_digest"] == built[sid]["event_digest"]
    assert again["observations"] == built[sid]["observations"]


def test_different_seed_changes_the_digest(loop):
    spec, cfg = scenario_config("sim01-normal-weekday")
    a = event_digest(simulate(loop, cfg, spec["seed"]).events)
    b = event_digest(simulate(loop, cfg, spec["seed"] + 1).events)
    assert a != b


@pytest.mark.parametrize("sid", SCENARIOS)
def test_conservation_and_capacity_hold_after_every_event(built, sid):
    fx = built[sid]
    state = initial_state(fx["capacities"])
    for e in fx["events"]:
        apply(state, e, check=True)  # raises on any violated invariant
        for seg, slots in state.occupied.items():
            assert 0 <= len(slots) <= state.capacity[seg]
    c = state.counts()
    assert c["entered"] == c["seeking"] + c["parked"] + c["departing"] + c["exited"]


@pytest.mark.parametrize("sid", SCENARIOS)
def test_one_vehicle_never_occupies_two_segments(built, sid):
    holding: dict[str, str] = {}
    for e in built[sid]["events"]:
        if e["type"] == "park":
            assert e["vehicle_id"] not in holding
            holding[e["vehicle_id"]] = e["segment_id"]
        elif e["type"] == "depart":
            assert holding.pop(e["vehicle_id"]) == e["segment_id"]


def test_replay_rejects_double_counting():
    caps = {"A-in": 1}
    events = [
        {"seq": 0, "t": 0, "type": "enter", "vehicle_id": "syn-0001"},
        {"seq": 1, "t": 1, "type": "park", "vehicle_id": "syn-0001", "segment_id": "A-in", "slot": 0},
        {"seq": 2, "t": 2, "type": "enter", "vehicle_id": "syn-0001"},
    ]
    with pytest.raises(ReplayError):
        replay(caps, events)


def test_rerouted_car_is_the_same_car_on_the_next_road(built):
    """Correlated pressure: a reroute moves the same vehicle; it is never a new arrival."""
    events = built["sim03-loop-full"]["events"]
    entered = set()
    for e in events:
        if e["type"] == "enter":
            entered.add(e["vehicle_id"])
        if e["type"] == "reroute":
            assert e["vehicle_id"] in entered
            assert e["to_road_id"] != e["road_id"]


def test_sim01_overnight_is_stable_and_morning_empties(built):
    fx = built["sim01-normal-weekday"]
    caps = fx["capacities"]
    occ = lambda t: sum(replay(caps, fx["events"], until_t=t, check=False).occupancy().values())
    assert occ(3 * 3600) == occ(5 * 3600)
    assert occ(11 * 3600) < occ(5 * 3600) - 20
    assert occ(23 * 3600) > occ(11 * 3600) + 20


def test_sim02_interruption_is_labelled_synthetic_and_adds_demand(built):
    fx = built["sim02-garage-interruption"]
    assert [d["kind"] for d in fx["disruptions"]] == ["garage_interruption"]
    assert fx["disruptions"][0]["review_status"] == "synthetic_example"
    extra = [e for e in fx["events"] if e["type"] == "enter" and e.get("reason") == "garage_interruption"]
    assert len(extra) > 25
    roads = {e["road_id"] for e in fx["events"] if e["type"] == "seek" and e["vehicle_id"] in {x["vehicle_id"] for x in extra}}
    assert roads == {"A", "B", "C", "D"}


def test_sim03_full_loop_circulates_gives_up_then_recovers(built):
    fx = built["sim03-loop-full"]
    caps = fx["capacities"]
    at_full = replay(caps, fx["events"], until_t=21 * 3600, check=False).occupancy()
    # The school side (D-out) is a school-day zone until 6 PM (posted sign), so it is still refilling;
    # metered sides turn over in the day and fill last.
    assert all(at_full[s] >= caps[s] - 1 for s in caps if s != "D-out"), at_full
    at_six = replay(caps, fx["events"], until_t=18 * 3600, check=False).occupancy()
    assert at_six["D-out"] == 0 and at_full["D-out"] > at_six["D-out"]
    assert fx["stats"]["gave_up"] > 10
    late = replay(caps, fx["events"], until_t=23 * 3600 + 1800, check=False).occupancy()
    assert sum(late.values()) < sum(at_full.values())


def test_sim04_blocked_and_late_records_exist(built):
    fx = built["sim04-observer-blocked"]
    blocked = [o for o in fx["observations"] if o["quality"] == "blocked"]
    assert blocked and all(o["segment_id"].startswith("B-") for o in blocked)
    assert all(o["occupied_count"] is None and o["usable_gap_count"] is None for o in blocked)
    late = [o for o in fx["observations"] if o["segment_id"].startswith("C-") and o["received_t"] - o["observed_t"] > 1500]
    assert late


def test_sim06_followers_herd_onto_a_side(built):
    """Followers who see the same observer round are mostly sent to the same side."""
    fx = built["sim06-herding"]
    groups: dict[int, list[str]] = {}
    for e in fx["events"]:
        if e["type"] == "enter" and e.get("follows_app") and "segment_id" in e:
            groups.setdefault((e["t"] - 180) // 600, []).append(e["segment_id"])
    assert sum(len(g) for g in groups.values()) > 20
    busy = [g for g in groups.values() if len(g) >= 3]
    shares = [max(g.count(s) for s in g) / len(g) for g in busy]
    assert busy and sum(shares) / len(shares) > 0.6


def test_sim07_cones_never_evict_and_feed_is_messy(built):
    fx = built["sim07-irregular-replay"]
    changes = [e for e in fx["events"] if e["type"] == "capacity_change"]
    assert len(changes) == 4
    for e in changes:
        if "requested_capacity" in e:
            assert e["capacity"] >= e["requested_capacity"]
    faults = set(fx["observation_faults"].values())
    assert {"duplicate", "corrupt", "reordered"} <= faults
    received = [o["received_t"] for o in fx["observations"]]
    observed = [o["observed_t"] for o in fx["observations"]]
    assert received == sorted(received) and observed != sorted(observed)


@pytest.mark.parametrize("sid", SCENARIOS)
def test_events_are_integer_only_and_ids_are_synthetic(built, sid):
    for e in built[sid]["events"]:
        assert not any(isinstance(v, float) for v in e.values())
        if "vehicle_id" in e:
            assert e["vehicle_id"].startswith("syn-")
