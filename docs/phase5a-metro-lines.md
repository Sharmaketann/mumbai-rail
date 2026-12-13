# Phase 5a: Metro Lines 2A, 7 and 3

Date: 2026-12-14 · Status: **waiting for approval** (brief §5, gate 5, first half)

Phase 5 was split in two. **5a** (this) adds the remaining metro lines and makes the app multi-line.
**5b** adds the suburban network (Western, Central, Harbour, Trans-Harbour with fast/slow and AC) once an
official suburban timetable source is settled, so those trains aren't built on guesses.

## Screenshots

| # | View | File |
|---|---|---|
| 1 | The 4-line network in 2D, 08:30, Marol Naka card | `screenshots/phase5a-1-network-2d.jpg` |
| 2 | Line 7 (20 m) crossing Line 1 (12 m) at Western Express Highway / Gundavali | `screenshots/phase5a-2-weh-gundavali-crossing.jpg` |
| 3 | Line 3 underground at BKC: see-through tunnel, station box, a train inside | `screenshots/phase5a-3-line3-tunnel-bkc.jpg` |

## Lines now in the app

| Line | Route | Stations | Length | Journey | Trips/day | Form |
|---|---|---|---|---|---|---|
| 1 Blue | Versova – Ghatkopar | 12 | 11.2 km | 21.0 min | 459 | Viaduct at 12 m |
| 2A Yellow | Andheri (West) – Dahisar (East) | 17 | 17.8 km | 32.5 min | 276 | Viaduct at 16 m |
| 7 Red | Gundavali – Dahisar (East) – Kashigaon (runs through onto Line 9) | 17 | 19.3 km | 34.9 min | 276 | Viaduct at 20 m |
| 3 Aqua | Aarey JVLR – Cuffe Parade | 27 | 33.0 km | 56.9 min | 320 | Tunnel at −18 m |

Every line passes all 28 timetable checks (`docs/phase5-line*-validation.md`). All app data together is
148 KB compressed.

## Interchanges (found automatically: stations of different lines within 350 m)

- D. N. Nagar / Andheri (West): Lines 1 and 2A
- Western Express Highway / Gundavali: Lines 1 and 7
- Marol Naka: Lines 1 and 3
- Dahisar (East): Lines 2A and 7

Each shows as one label with a colour dot per line, one card listing every line's departures, a bigger dot in 2D,
and line badges in the station list.

## What changed in the app

- One 3D layer per line, each with its own height, train length (4/6/6/8 cars) and look. Line 3 is a see-through
  tube with an underground station box and two street entrances per station, and a dashed line on the surface.
- Cards, the station list (grouped by line), "I'm on board", the halo, train dots and the 2D view all work across lines.
- Prev/next station follows the line you selected the station from.

## Data decisions and gaps (see DATA_SOURCES.md)

- **All metro times are approximate.** No line publishes a stop-by-stop timetable.
- **Lines 2A and 7: last train 23:00 is assumed**; the first train (05:50) and frequencies come from news reports
  of MMRDA's 8 Apr 2026 timetable.
- **Line 7 runs through onto Line 9** since April 2026, so it is modelled as Gundavali ↔ Kashigaon. Direct 2A–7
  running ended then; change at Dahisar (East).
- **Viaduct heights** (16 m for 2A, 20 m for 7) were chosen so the lines visibly cross over Line 1. They are not surveyed.
- **Train lengths** per line are close to published figures, not confirmed.
- **Line 2B** and the newer **Line 9** stations beyond Kashigaon are not added yet (sections are still opening).

## Bugs found and fixed

- OpenStreetMap labels the shared Dahisar station "[Line 7]" and "[Line 9]", which made it two stations; name
  cleaning now drops route tags but keeps real name parts like "(East)".
- The station-dot and train-dot sizes used zoom inside a multiplication, which MapLibre rejects. **This also
  silently broke the train dots after the Phase 4 "bigger dot for your train" change**; both are fixed.
- The public Overpass server was at capacity; the download now retries with growing waits.

## Not checked yet

- Frame rate with 60+ trains (the preview pane runs in the background); please check on a laptop and an Android phone.
- Phone layout of the longer interchange cards (unchanged layout code; not re-screenshotted).
