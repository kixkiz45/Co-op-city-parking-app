import math

import pytest

from coopsim.geometry import Loop


@pytest.fixture(scope="module")
def loop():
    return Loop.load()


def test_eight_segments_two_sides_per_road(loop):
    assert sorted(loop.segments) == ["A-in", "A-out", "B-in", "B-out", "C-in", "C-out", "D-in", "D-out"]
    for road in "ABCD":
        assert sorted(s.side for s in loop.segments_on(road)) == ["inner", "outer"]


def test_loop_is_connected_and_clockwise(loop):
    for road_id, road in loop.roads.items():
        nxt = loop.roads[loop.next_road(road_id)]
        assert road.end == nxt.start, "roads must chain into one closed loop"
    # Signed area of the corner polygon is negative for a clockwise loop.
    pts = [loop.roads[r].start for r in loop.road_order]
    area = sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1])) / 2
    assert area < 0


@pytest.mark.parametrize("road_id", list("ABCD"))
def test_inner_side_faces_buildings_outer_side_faces_away(loop, road_id):
    inner = next(s for s in loop.segments_on(road_id) if s.side == "inner")
    outer = next(s for s in loop.segments_on(road_id) if s.side == "outer")
    mid = lambda sid: tuple(sum(c) / 2 for c in zip(*loop.curb_line(sid)))
    assert math.hypot(*mid(inner.segment_id)) < math.hypot(*mid(outer.segment_id))


@pytest.mark.parametrize("road_id", list("ABCD"))
def test_curb_lines_follow_approach_direction(loop, road_id):
    road = loop.roads[road_id]
    for seg in loop.segments_on(road_id):
        (x0, y0), (x1, y1) = loop.curb_line(seg.segment_id)
        dx, dy = road.direction
        assert (x1 - x0) * dx + (y1 - y0) * dy > 0


def test_slots_stay_inside_their_stretch(loop):
    for sid, seg in loop.segments.items():
        s_values = [loop.slot_s(sid, k) for k in range(seg.capacity)]
        assert seg.from_s < min(s_values) and max(s_values) < seg.to_s
        assert s_values == sorted(s_values)


def test_wgs84_round_trip_on_the_real_anchor(loop):
    a = loop.raw["frame"]["wgs84_anchor"]
    assert 40.86 < a["lat"] < 40.87 and -73.83 < a["lon"] < -73.82, "anchor should sit on the Einstein Loop"
    for sid in loop.segments:
        for x, y in loop.curb_line(sid):
            lon, lat = loop.to_wgs84(x, y)
            bx, by = loop.from_wgs84(lon, lat)
            assert abs(bx - x) < 0.05 and abs(by - y) < 0.05


def near_side(loop, b, road):
    return next(s.segment_id for s in loop.segments_on(road) if not loop.crosses_road(b, s.segment_id))


def test_walk_table_prefers_the_near_curb_of_the_facing_road(loop):
    for b in loop.buildings.values():
        walks = loop.walk_m[b["building_id"]]
        assert walks[near_side(loop, b["building_id"], b["faces_road"])] == min(walks.values())


def test_far_curb_costs_a_road_crossing(loop):
    for b in loop.buildings:
        for road in "ABCD":
            near = near_side(loop, b, road)
            far = next(s.segment_id for s in loop.segments_on(road) if s.segment_id != near)
            assert loop.walk_m[b][far] > loop.walk_m[b][near]


def test_shops_sit_inside_the_loop_and_the_others_outside(loop):
    assert not loop.crosses_road("B1", "B-in")
    for b, road in (("B2", "D"), ("B3", "C"), ("B4", "B")):
        assert not loop.crosses_road(b, f"{road}-out"), b


def test_detour_follows_one_way_order(loop):
    assert loop.detour_s("E1", "A-in") == 0
    r = loop.roads
    assert loop.detour_s("E1", "D-out") == r["A"].travel_s + r["B"].travel_s + r["C"].travel_s
    assert loop.detour_s("E2", "B-out") == 0
    assert loop.detour_s("E2", "A-in") == r["B"].travel_s + r["C"].travel_s + r["D"].travel_s
