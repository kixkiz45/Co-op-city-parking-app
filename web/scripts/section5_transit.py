"""Run with Python 3 and the Bronx and Bus Company zip paths from
https://www.mta.info/developers (fall 2026 GTFS snapshot)."""
import csv, io, json, sys, zipfile
from pathlib import Path

days = ["20261110", "20261111", "20261118", "20261113", "20261115","20261125"]
stops = ["101729", "101730", "101737", "101738"]
out = {d: [] for d in days}
for path in sys.argv[1:]:
    with zipfile.ZipFile(path) as z:
        def read(name):
            return csv.DictReader(io.TextIOWrapper(z.open(name + ".txt"), encoding="utf-8-sig"))
        service = {d: {r["service_id"] for r in read("calendar")
                       if r["start_date"] <= d <= r["end_date"] and
                       r[__import__("datetime").date.fromisoformat(d[:4]+"-"+d[4:6]+"-"+d[6:]).strftime("%A").lower()] == "1"} for d in days}
        for r in read("calendar_dates"):
            if r["date"] in service:
                ids = service[r["date"]]
                (ids.add if r["exception_type"] == "1" else ids.discard)(r["service_id"])
        trips = {r["trip_id"]: (r["route_id"], r["service_id"]) for r in read("trips")}
        for r in read("stop_times"):
            if r["stop_id"] not in stops or not r["arrival_time"]:
                continue
            route, sid = trips[r["trip_id"]]
            h, m, s = map(int, r["arrival_time"].split(":"))
            for d in days:
                if sid in service[d] and h < 24:
                    out[d].append([h*3600+m*60+s, stops.index(r["stop_id"]), route])
for rows in out.values():
    rows.sort()
    assert rows
    print(len(rows), sorted(set(r[2] for r in rows)))
(Path(__file__).parents[1]/"src/domain/section5Transit.json").write_text(json.dumps(out,separators=(",",":"))+"\n")
