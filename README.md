# Mumbai Rail 3D

An unofficial 3D map of Mumbai's metro and suburban trains, showing scheduled (not live)
train positions and next-train countdowns. Not affiliated with Indian Railways, Western
Railway, Central Railway, MMRDA, MMRCL or Mumbai Metro One.

Status: **v1 complete for Metro Lines 1, 2A, 7 and 3** (3D map, countdowns, on board + share my train, route planner with fares, nearest station, station pages with photos, light that follows the real sun, offline app). Suburban lines (Phase 5b) wait for official timetables.
See `docs/phase7-final.md` (and earlier phase reports in `docs/`). Checks: `cd app && npm run build && npm run preview`, then `npm run check:offline`, `npm run check:acceptance`, `npm run check:polish`.

Run the app: `cd app && npm install && npm run dev`, then open http://127.0.0.1:5180/.
After changing timetable data, re-export it for the app:
`python3 pipeline/export_app.py --all` (exports every built line and the `lines.json` index).

## Layout

```
pipeline/
  fetch_osm.py        download a line's route relations from OpenStreetMap (dated raw file)
  build_line.py       raw OSM + line config -> GTFS feed + GeoJSON preview
  validate_gtfs.py    structural, geometry and timing checks -> markdown report
  lines/line1.json    Line 1 config: station codes, name fixes, timing model (approximate)
  raw/                dated OSM extracts (inputs, kept for reproducibility)
public/data/gtfs/line1/  generated GTFS (+ preview.geojson, build_meta.json)
docs/                 phase reports
app/                  web app (Phase 3+)
```

## Rebuild Line 1 data

Python 3 standard library only; no packages needed.

```
python3 pipeline/fetch_osm.py --ref 1 --route subway
python3 pipeline/build_line.py pipeline/lines/line1.json
python3 pipeline/validate_gtfs.py public/data/gtfs/line1 docs/phase2-line1-validation.md
```

To check the geometry visually, drop `public/data/gtfs/line1/preview.geojson` onto geojson.io.

## Updating timings

Edit `timing` in the line's config (first/last trains, frequency bands, end-to-end time,
valid dates) and re-run `build_line.py` and `validate_gtfs.py`. When an official timetable
is found, replace the generated trips with it and update `DATA_SOURCES.md`.

## Data and credits

See `DATA_SOURCES.md`. Map and track data © OpenStreetMap contributors (ODbL).
