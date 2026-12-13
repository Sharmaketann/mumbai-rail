# Data sources

Every piece of data in this app, where it came from, its licence and when it was taken.
Update this file whenever a source is added or refreshed.

| Data | Source | Licence | Taken | Notes |
|---|---|---|---|---|
| Metro Line 1 track shapes (both directions) | OpenStreetMap relations 3808111 (Versova → Ghatkopar) and 7684032 (Ghatkopar → Versova), via Overpass API | ODbL 1.0: credit "© OpenStreetMap contributors" in the app | 2026-12-14 | Raw extract: `pipeline/raw/osm_subway_1_2026-12-14.json`. 11.24 km / 11.23 km. |
| Metro Line 1 stations, English and Marathi names | OpenStreetMap station areas around the route's stops | ODbL 1.0 | 2026-12-14 | Hindi name for Andheri corrected locally (OSM had the "East" form on Andheri West); report upstream. |
| Metro Line 1 timings | First/last train and frequency from [metroeasy.com](https://metroeasy.com/india/mumbai-metro/) and [Rustomjee (Mar 2026)](https://www.rustomjee.com/blog/mumbai-metro-line-1/) | Facts only, no content copied | 2026-12-14 | **Approximate.** No official stop-by-stop timetable found. Trips are generated from first/last train, peak 3.5 min / off-peak 7–8 min frequency and a 21-minute end-to-end time (`pipeline/lines/line1.json`). Shown as "approximate" in the app. |

## Not used, on purpose

- Third-party app data (m-Indicator and similar): their data is their own.
- Live train positions: none are published for Mumbai. Every position in the app is scheduled.

## Still to find

- An official Metro Line 1 timetable (Mumbai Metro One / MMRDA).
- MMRDA's own timetable document for Lines 2A, 7, 9, 2B (reported effective 8 Apr 2026).
- Western Railway suburban timetable (revised 1 Sep 2026) and Central Railway suburban timetable, as official files.

## Added in Phase 5a (2026-12-14)

| Data | Source | Licence | Taken | Notes |
|---|---|---|---|---|
| Lines 2A, 7, 9, 3 track shapes and stations | OpenStreetMap route relations (ref 2, 7, 9, 3) via Overpass | ODbL 1.0 | 2026-12-14 | Raw extracts in `pipeline/raw/`. Line 7 is joined with Line 9 (through running since Apr 2026). |
| Lines 2A and 7 timings | News reports of MMRDA's 8 Apr 2026 timetable: [Free Press Journal](https://www.freepressjournal.in/mumbai/mmrda-unveils-new-metro-timetables-as-mumbai-crosses-100-km-network-second-only-to-delhi), [Lokmat Times](https://www.lokmattimes.com/mumbai/mumbai-metro-timetable-updated-ahead-of-lines-9-2b-rollout-check-timings-and-new-schedule-here-a525) | Facts only | 2026-12-14 | **Approximate.** First train 05:50, peak ~6 min, off-peak 8–10 min. **Last train 23:00 assumed.** Running times from a speed profile × 1.3. |
| Line 3 timings | [Free Press Journal (revised timings)](https://www.freepressjournal.in/mumbai/mumbai-metro-3-aqua-line-to-run-as-per-revised-timings-from-today-1st-train-to-depart-at-555-am-now-worli-to-cuffe-parade-stretch-opening-soon), [ThePrint (337 trips)](https://theprint.in/india/46-trips-added-to-mumbais-metro-line-3-daily-services-now-reach-337/3089676/) | Facts only | 2026-12-14 | **Approximate.** First 05:55, last 22:30 from both ends; ~5 min peak, ~8 min off-peak inferred from the trip count. |
| Viaduct heights, tunnel depth, train lengths | Chosen for the visual model | – | – | Not surveyed. 2A at 16 m and 7 at 20 m so they read as crossing over Line 1. |

## Train appearance (rolling stock)

Sizes and car counts: Wikipedia articles on Lines 1, 2A/7 and 3; Railway Gazette (BEML 378-car order; Alstom
31 trains); The Metro Rail Guy (BEML rendering, line colours); Alstom press releases (Line 3 mock-up, 2019; launch,
2024); BEML stainless-steel car catalogue (car lengths, general rather than this fleet). Liveries were simplified from
public photos on Wikimedia Commons, used as reference only. Nothing was copied or downloaded, and there are no logos.
See `docs/phase7-final.md` for which figures are approximate.

## Photos, station facts and fares

- Photos: Wikimedia Commons via Wikidata (`pipeline/fetch_photos.py`). Free licences only (CC0, CC BY, CC BY-SA,
  public domain), each credited in the app with author, licence and a link to its Commons page. Not copied: the app
  loads Wikimedia's thumbnails.
- Station opening dates: Wikidata (CC0).
- Fares: MMMOCL FAQ (distance bands, marked "proposed"); Free Press Journal reports (Line 3 ₹60 end to end, 18 Sep
  2025; Line 9 ₹50 Gundavali–Kashigaon, 7 Apr 2026; Line 1 ₹40 above 8 km, 7 Nov 2025; 2A/7 launch maximum ₹60,
  18 Jan 2023). Line 1's full station-to-station table exists only on unofficial sites and is not used.
