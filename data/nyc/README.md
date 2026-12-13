# NYC parking regulation signs

`signs.json` is a trimmed extract of NYC DOT's posted parking signs for the streets around Einstein Loop, Co-op City, Bronx. It contains only the signs on those streets, and only the fields this app uses.

Source: "Parking Regulation Locations and Signs" (dataset `nfid-uabd`), NYC Department of Transportation, published on NYC Open Data (https://opendata.cityofnewyork.us/) under the NYC Open Data terms of use.

`tools/nyc/curb_rules.py` parses the sign text into rules per curb side and writes `config/curb_rules.json`. Run it with `--fetch` to refresh the extract. These are signs on record, not a field check: a sign can be missing, moved or newer than the data.
