"""Reference replay of truth events (mirrors web/src/domain/replay.ts)."""

from __future__ import annotations

from dataclasses import dataclass, field


class ReplayError(AssertionError):
    pass


@dataclass
class State:
    t: int = 0
    version: int = -1
    capacity: dict[str, int] = field(default_factory=dict)
    occupied: dict[str, dict[int, str]] = field(default_factory=dict)  # segment -> slot -> vehicle
    vehicle_state: dict[str, str] = field(default_factory=dict)
    vehicle_segment: dict[str, str] = field(default_factory=dict)

    def counts(self) -> dict[str, int]:
        out = {"seeking": 0, "parked": 0, "departing": 0, "exited": 0}
        for s in self.vehicle_state.values():
            out[s] += 1
        out["entered"] = len(self.vehicle_state)
        return out

    def occupancy(self) -> dict[str, int]:
        return {sid: len(slots) for sid, slots in self.occupied.items()}


def initial_state(capacities: dict[str, int]) -> State:
    return State(capacity=dict(capacities), occupied={sid: {} for sid in capacities})


def apply(state: State, e: dict, check: bool = True) -> None:
    if check and e["seq"] != state.version + 1:
        raise ReplayError(f"sequence gap: expected {state.version + 1}, got {e['seq']}")
    if check and e["t"] < state.t:
        raise ReplayError(f"time went backwards at seq {e['seq']}")
    state.t, state.version = e["t"], e["seq"]
    kind, vid = e["type"], e.get("vehicle_id")
    if kind == "enter":
        if vid in state.vehicle_state:
            raise ReplayError(f"{vid} entered twice")
        state.vehicle_state[vid] = "seeking"
    elif kind in ("seek", "reroute"):
        if state.vehicle_state.get(vid) != "seeking":
            raise ReplayError(f"{vid} {kind} while {state.vehicle_state.get(vid)}")
    elif kind == "park":
        if state.vehicle_state.get(vid) != "seeking":
            raise ReplayError(f"{vid} parked while {state.vehicle_state.get(vid)}")
        sid, slot = e["segment_id"], e["slot"]
        if slot in state.occupied[sid]:
            raise ReplayError(f"slot {sid}#{slot} double-occupied")
        state.occupied[sid][slot] = vid
        state.vehicle_state[vid] = "parked"
        state.vehicle_segment[vid] = sid
    elif kind == "depart":
        sid, slot = e["segment_id"], e["slot"]
        if state.occupied[sid].get(slot) != vid:
            raise ReplayError(f"{vid} departed from a slot it did not hold")
        del state.occupied[sid][slot]
        state.vehicle_state[vid] = "departing"
        state.vehicle_segment.pop(vid, None)
    elif kind == "exit":
        if state.vehicle_state.get(vid) not in ("seeking", "departing"):
            raise ReplayError(f"{vid} exited while {state.vehicle_state.get(vid)}")
        state.vehicle_state[vid] = "exited"
    elif kind == "capacity_change":
        state.capacity[e["segment_id"]] = e["capacity"]
    if check:
        verify(state)


def verify(state: State) -> None:
    c = state.counts()
    if c["entered"] != c["seeking"] + c["parked"] + c["departing"] + c["exited"]:
        raise ReplayError("conservation broken")
    for sid, slots in state.occupied.items():
        if len(slots) > state.capacity[sid]:
            raise ReplayError(f"{sid} over capacity: {len(slots)} > {state.capacity[sid]}")
    if sum(len(s) for s in state.occupied.values()) != c["parked"]:
        raise ReplayError("parked vehicles and occupied slots disagree")


def replay(capacities: dict[str, int], events: list[dict], until_t: int | None = None, check: bool = True) -> State:
    state = initial_state(capacities)
    for e in events:
        if until_t is not None and e["t"] > until_t:
            break
        apply(state, e, check)
    return state


def occupancy_timeline(capacities: dict[str, int], events: list[dict]) -> dict[str, list[tuple[int, int, int]]]:
    """Per segment: list of (t, occupied, capacity) after each change, in event order."""
    state = initial_state(capacities)
    out: dict[str, list[tuple[int, int, int]]] = {sid: [(0, 0, cap)] for sid, cap in capacities.items()}
    for e in events:
        apply(state, e, check=False)
        sid = e.get("segment_id")
        if e["type"] in ("park", "depart", "capacity_change") and sid:
            out[sid].append((e["t"], len(state.occupied[sid]), state.capacity[sid]))
    return out


def value_at(timeline: list[tuple[int, int, int]], t: int) -> tuple[int, int]:
    """(occupied, capacity) after all changes with time <= t."""
    lo, hi = 0, len(timeline)
    while lo < hi:
        mid = (lo + hi) // 2
        if timeline[mid][0] <= t:
            lo = mid + 1
        else:
            hi = mid
    _, occ, cap = timeline[max(lo - 1, 0)]
    return occ, cap
