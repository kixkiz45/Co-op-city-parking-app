"""Build 2025 relative activity curves. Inputs: NYC DOT ct66-47at CSV for
sensor 300043073, NOAA GHCN USW00094728 daily CSV and one or more MTA
gxb3-akrn CSVs grouped by transit_timestamp, sum(ridership) as riders for BX23.
All timestamps are local. The outputs are not Section 5 headcounts."""
import csv, datetime, json, sys
from collections import defaultdict
from pathlib import Path
from statistics import mean

def read(path):
    with open(path) as f:
        yield from csv.DictReader(f)

weather = {}
for r in read(sys.argv[2]):
    if r["DATE"].startswith("2025"):
        weather[r["DATE"]] = "snow" if int(r["SNOW"].strip() or 0)>0 else "rain" if int(r["PRCP"].strip() or 0)>=10 else "dry"
hourly=defaultdict(list)
for r in read(sys.argv[1]):
    if r["sensor_id"]=="300043073" and r["travelmode"]=="pedestrian" and r["counts"]:
        hourly[r["timestamp"][:13]].append(int(r["counts"]))
holidays="01-01 01-20 02-17 05-26 06-19 07-04 09-01 10-13 11-11 11-27 12-25".split()
data=defaultdict(list)
def features(stamp):
    day=datetime.date.fromisoformat(stamp[:10])
    season=["winter","spring","summer","fall"][(day.month%12)//3]
    group="holiday" if stamp[5:10] in holidays else ["weekday"]*4+["friday","saturday","sunday"]
    return season,group if isinstance(group,str) else group[day.weekday()],int(stamp[11:13])
for stamp,counts in hourly.items():
    if len(counts)!=8: continue
    season,group,h=features(stamp)
    for key in [season,season+"-"+group,group,season+"-"+weather[stamp[:10]]]:
        data[key,h].append(sum(counts))
for path in sys.argv[3:]:
    for r in read(path):
        season,group,h=features(r["transit_timestamp"])
        data["bus-"+group,h].append(int(r["riders"]))
def curve(key):
    return [round(mean(data[key,h] or [0]),2) for h in range(24)]
out={k:curve(k) for k,h in list(data) if k.startswith("bus-") or k in ["weekday","sunday","friday","holiday","winter","spring","summer","fall"]}
for season in ["winter","spring","summer","fall"]:
    for group in ["weekday","sunday","friday","holiday"]:
        # Shrink sparse holiday and weekend cells toward the seasonal curve.
        out[season+"-"+group]=[round(mean(data[season+"-"+group,h]+[out[season][h]]*4),2) for h in range(24)]
for kind in ["snow","rain"]:
    ratios=[]
    for season in ["winter","spring","summer","fall"]:
        key=season+"-"+kind
        if len(data[key,12])>=4:
            ratios.append(sum(curve(key))/sum(curve(season+"-dry")))
    out[kind]=round(mean(ratios),3)
print(out["rain"],out["snow"],out["winter-weekday"][18],out["summer-weekday"][18])
(Path(__file__).parents[1]/"src/domain/activityProfiles.json").write_text(json.dumps(out,sort_keys=True,indent=1)+"\n")
