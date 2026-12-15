# Neighborhood activity and camera learning

Open **Explore the map → Neighborhood activity**. Select a day and season, then preview 6 PM near the shops or 11:05 AM near the church. The school-day replay shows staff departures from 2:50 to 3:15 PM and school buses at 2:26 PM. SIM-08 shows a sweeper on the inside curbs from 10 to 10:06 AM. SIM-09 suspends sweeping and school service. These times for staff and municipal vehicles are illustrative.

## Inputs

* [NYC DOT pedestrian counts](https://data.cityofnewyork.us/d/ct66-47at) at [sensor 300043073](https://data.cityofnewyork.us/d/6up2-gnw8) in Concrete Plant Park in the Bronx. The profile uses 2025 local hours with eight quarter-hour directional readings combined. Crossings are a proxy for changes in activity. They cannot establish unique residents or absolute counts on Section 5 sidewalks.
* [NOAA Central Park daily observations](https://www.ncei.noaa.gov/data/global-historical-climatology-network-daily/access/USW00094728.csv) matched by 2025 date. Rain means at least 1 mm of precipitation. Snowfall takes precedence. Ratios compare daily traffic to dry days within seasons with four or more qualifying days. These associations include day-level confounders. Fog uses an assumed adjustment.
* [MTA hourly bus ridership](https://data.ny.gov/d/gxb3-akrn) for BX23 in 2025, summed over fare classes and payment methods. Route-wide hourly averages shape boarding demand. Stop allocations and dwell times are simulated.
* [MTA Bronx and Bus Company GTFS](https://www.mta.info/developers) fall 2026 schedule, with calendar exceptions. Stops 101729, 101730, 101737 and 101738 use the mapped local frontage positions. [Esri aerial view](https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export?bbox=-73.825,40.8638,-73.822,40.8664&bboxSR=4326&imageSR=3857&size=490,560&format=jpg&f=image) provided a visual check. Shelters, riders and short approach animations are illustrative. No live bus tracking. Arrivals after GTFS hour 24 and carryover trips from the previous day are omitted.
* [Co-op City Times, April 4, 2026](https://issuu.com/cctimes/docs/co-op_city_times_04-04-26) lists an 11:15 AM Sunday English service at 2350 Palmer Avenue. This example informs the arrival and exit pattern. Deli visits, shopping peaks, parking durations and the number of individuals shown are assumptions. The model uses group activity, with no inference about actual individuals.

The day selector swaps activity patterns and reference service dates within November 2026. The season selector changes walking demand. Neither rewrites the dated core replay, lighting or posted restrictions. The surrounding-street model handles short pickups, fewer openings in adverse weather, school and shopping demand. The weather selector overrides the simulated weather independently.

## Rebuilding the data

Run `python3 web/scripts/section5_transit.py gtfs_bx.zip gtfs_busco.zip` with MTA feeds covering the reference dates. Run `python3 web/scripts/activity_profiles.py peds.csv USW00094728.csv bx23.csv` with the inputs above. The pedestrian file uses sensor_id, travelmode, timestamp and counts. The bus file uses transit_timestamp and the hourly sum of ridership aliased to riders. Supply local dates in 2025. All inputs are public aggregate data.

## What learns

The browser keeps the newest 600 network snapshots in IndexedDB and retains turnover events and grouped training counts separately. One simulation key attaches all observing cameras to the same track. The network sees synthetic scene objects projected into rooftop lenses. It does not run a pixel detector on every frame.

Each completed window needs an initial view and five consecutive scenario minutes with unchanged context. Missing bays cannot label a departure. Vacancies and replacements can. A complete arrival scan requires every slot on the curb to be observed. Scripted camera turnover demonstrations have no training bay ID. The target is observed occupancy, never a predicted color. Replaying the same scenario, conditions and window overwrites the same training entry.

For each matching street or curb, half-hour, weather, season and day pattern, the app estimates rates from previous completed samples. Ten or more matched observations can adjust the offline loop estimate with a smoothed proportion weighted at most 35%. Arrival ranking uses complete scans and still respects closures and abstentions. Surrounding streets report observed turnover alongside their simulated cycle estimates. Raw video clips, loop model weights and synthetic camera counts remain separate. Repeated simulated observations do not establish real-world accuracy. The browser must keep running the simulation for new data to be collected.
