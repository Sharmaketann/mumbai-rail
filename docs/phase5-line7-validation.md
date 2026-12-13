# GTFS check: `public/data/gtfs/line7`

Run 2026-12-14 01:21 · 28 checks · **0 failed**

> Stand-in checker. The official MobilityData validator needs Java 17, which is not installed on this machine.

| # | Check | Result | Detail |
|---|---|---|---|
| 1 | agency.txt present with required columns | PASS | 1 rows |
| 2 | routes.txt present with required columns | PASS | 1 rows |
| 3 | stops.txt present with required columns | PASS | 51 rows |
| 4 | trips.txt present with required columns | PASS | 276 rows |
| 5 | stop_times.txt present with required columns | PASS | 4692 rows |
| 6 | calendar.txt present with required columns | PASS | 1 rows |
| 7 | shapes.txt present with required columns | PASS | 367 rows |
| 8 | feed_info.txt present with required columns | PASS | 1 rows |
| 9 | stop_id unique | PASS | 51 ids |
| 10 | trip_id unique | PASS | 276 ids |
| 11 | route_id unique | PASS | 1 ids |
| 12 | service_id unique | PASS | 1 ids |
| 13 | trips → routes/services/shapes exist | PASS |  |
| 14 | stop_times → trips/stops exist | PASS |  |
| 15 | platforms point at real parent stations | PASS | 17 stations |
| 16 | trips stop at platforms, not station records | PASS |  |
| 17 | all stops inside the Mumbai region | PASS | [] |
| 18 | shape distances only increase | PASS | L7-N: 19.33 km, L7-S: 19.35 km |
| 19 | stop_sequence unique within each trip | PASS |  |
| 20 | times move forward (arrive ≤ depart < next arrival) | PASS |  |
| 21 | stop distances increase and stay on the shape | PASS |  |
| 22 | every platform within 50 m of its track | PASS | worst 0.0 m (nearest shape vertex) |
| 23 | speeds between stops plausible (15–90 km/h) | PASS | min 35, median 43, max 49 km/h |
| 24 | trip durations match the line's timing model | PASS | 34.0–34.1 min (model 34.1–34.1) |
| 25 | trips after midnight use 24:xx times | PASS | 0 trips end after midnight |
| 26 | service calendar covers today | PASS | DAILY: 20261214–20270614 |
| 27 | feed_info dates cover today | PASS | version l7-approx-2026-12-14 |
| 28 | route colours are 6-digit hex | PASS |  |

## Service pattern (for review)

| Direction | Trips | First | Last | Smallest gap | Largest gap |
|---|---|---|---|---|---|
| 0 · to Kashigaon | 138 | 05:50 | 23:00 | 6.0 min | 10.0 min |
| 1 · to Gundavali | 138 | 05:50 | 23:00 | 6.0 min | 10.0 min |
