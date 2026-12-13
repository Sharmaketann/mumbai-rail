# Phase 7: Polish and final checks

Date: 2026-12-14 · Status: **v1 complete for the four metro lines**. Suburban lines (Phase 5b) wait for official timetables.

## Performance (`npm run check:polish`, headless Chrome on this Mac, production build)

| Measure | Before polish | After polish |
|---|---|---|
| Frame rate, desktop, 60 trains moving | 60 fps | **60 fps** |
| Frame rate with CPU slowed 4× (≈ mid-range Android) | 60 fps, worst frame 67 ms | **60 fps, worst frame 17 ms** |
| Our per-frame work (labels + camera), median / 95th % at 4× slower CPU | 0.4 / 1.1 ms | 0.4 / 1.0 ms |
| Memory over two service hours (clock at 120×) | – | **+0.3 to +0.6 MB, flat** |
| App code (gzipped) | – | 353 KB (mostly MapLibre + three.js) |
| All timetable data (gzipped) | – | 148 KB (brief budget: 3 MB) |

Fixes: the station card is only rebuilt when its content changes, and 2D train dots stop updating while they're
fully faded out in 3D. The one-hour memory test showed +1.5–2.3 MB, which turned out to be the morning ramp-up
(more trains in service); from 09:00 it stays flat.

Not measured: a real phone. Headless Chrome with CPU throttling is a proxy, not a substitute.

## Accessibility (axe-core 4.10.2)

**0 violations** in four states: main view, station list, route panel, night mode. Fixes in this phase:
- The map now sits in a `<main>` landmark with a description that points to the station list.
- The 73 floating station labels are out of the tab order (mouse/touch shortcuts only); the station list, which carries
  every countdown as text, is the keyboard and screen-reader way in.
- Earlier phases: visible focus outlines, Esc closes panels and returns focus, ← → move between stations,
  reduced motion respected (no camera flights, no pulsing).

Not done: testing with a real screen reader (VoiceOver / TalkBack).

## Acceptance tests (brief §8)

| # | Test | Result |
|---|---|---|
| 1 | Train positions match the timetable | **Pass** (`check:acceptance`): standing trains within 7.2 m of the platform centre; every moving train between its scheduled stops |
| 2 | Andheri countdowns equal the timetable | **Pass**: worked out independently from the data and compared with the card |
| 3 | A trip crossing midnight | **Pass**: 23:46 and 23:50 Line 1 trips still running at 00:05 |
| 4 | Sunday calendar changes the trains | **Not applicable yet**: no published weekday/Sunday difference for the metro, so every line runs one daily calendar |
| 5 | 3D↔2D and day↔night both ways | **Pass** |
| 6 | Phone 390×844 | **Pass** (Phase 3–6 checks): no sideways scroll, bottom sheet, nothing overlapping |
| 7 | Airplane mode | **Pass** (`check:offline`, 10/10) |
| 8 | Reduced motion | **Pass**: selecting a station jumps, no flight |
| 9 | Lighthouse PWA + performance ≥ 85 | **Partly**: Chrome's own installability check passes; Lighthouse itself isn't installed here |

### Bug found by test 1
Standing trains were up to 90 m off their platforms. OpenStreetMap places each direction's stop point where the
*front* of the train halts, at opposite ends of the platform. Stations are now built at the platform centre and
trains are positioned between platform centres, so they stand on the platform and still move smoothly.

## Final screenshot set (brief §1.8, adapted to the metro)

| # | Brief asks | Delivered | File |
|---|---|---|---|
| 1 | Andheri day, metro + suburban train | Andheri day, Line 1 train at the platform (no suburban trains yet) | `screenshots/final-1-andheri-day.png` |
| 2 | Same at night | Same at night | `screenshots/final-2-andheri-night.png` |
| 3 | Ghatkopar Metro 1 ↔ Central | Ghatkopar, Line 1 terminus (no Central line yet) | `screenshots/final-3-ghatkopar.png` |
| 4 | Line 3 near BKC, tunnel visible | As asked | `screenshots/final-4-line3-bkc-tunnel.png` |
| 5 | Whole network in 2D at zoom 11 | The four metro lines in 2D | `screenshots/final-5-network-2d.png` |
| 6 | Phone, Dadar sheet peek and open | Dadar (Line 3), peek and open | `screenshots/final-6a-phone-dadar-peek.png`, `final-6b-phone-dadar-open.png` |
| 7 | On board, Western fast past Bandra | On board, Line 3 train approaching Bandra Colony | `screenshots/final-7-on-board-line3.png` |

## What's left

1. **Phase 5b, suburban lines:** needs official Western and Central Railway timetables (see `DATA_SOURCES.md`).
   Then screenshots 1, 3 and 7 can be retaken as the brief describes.
2. **Real-device checks:** frame rate on a mid-range Android phone, VoiceOver / TalkBack, Lighthouse.
3. **Data:** official metro timetables (all current times are approximate); confirm train lengths and the
   Line 2A/7 last-train time (23:00 is assumed).
4. **Small polish:** a collapsible route panel on phones; Hindi labels (partial in OpenStreetMap); Line 2B and
   newer Line 9 sections as they open.
5. **Hosting:** the app is a static site (`app/dist`), ready for Vercel or Cloudflare Pages from your account.

## Follow-up fixes (14 Dec, after review)

- **Trains shown while the metro is closed:** screenshots and test links pin the clock with `?t=`. Those views now
  show an amber "Simulated time · Back to live" badge. At the real time with no trains running, the top bar says
  "Metro closed now · first trains from 05:30".
- **Trains stopping past the station after the fix:** the offline worker served the page from its cache first, so
  the first visit after an update still ran the old code. The page and timetables are now network-first, with the
  cache used when offline or after 4 s. The hashed code files stay cache-first. New test: "a new build shows on
  the next visit" (`check:offline`, 11/11).
- Re-checked at close zoom on every line (Andheri L1, Goregaon W L2A, Aarey L7, Siddhivinayak L3): standing
  trains sit inside the platform. The small teal boxes beside Line 3 stations are the station entrances.

## Train models per line (14 Dec)

No downloadable model of these trains exists with a licence that suits a free public app. The research covered
Sketchfab, TurboSquid, CGTrader, GitHub and others. The nearest candidates were a Delhi metro (CC BY, 248k faces)
and a Sydney Metropolis ported from a game mod, whose rights are unclear. So the trains are **built in code**
(`app/src/trains.ts`) from published figures, with shapes and colours simplified from public photos. Photos were
used as reference only; nothing was copied, and there are no logos.

| Line | Real train | Built as | Not published → approximated |
|---|---|---|---|
| 1 | CRRC Nanjing Puzhen, 4 cars, stainless steel | Silver body, rounded nose with a blue lower front and black windscreen | Car lengths (cab 23.0 m, middle 22.0 m), width (sources say 2.9–3.2 m; 3.2 used) |
| 2A / 7 | BEML MRS1, 6 cars, 3.2 m wide, ~3.96 m tall; one shared fleet | Royal blue, white lower band, yellow roof-edge and skirt lines, yellow windscreen outline | Car lengths taken from BEML's general catalogue (21.05 / 20.8 m) |
| 3 | Alstom Metropolis, 8 cars, 3.2 m wide, ~177–180 m per train | Warm grey sides, aqua roof band, all-aqua sloping nose, sand panel behind the cab | Cab vs middle car split (22.3 / 21.8 m) |

Every car has 4 doors a side (with door windows), window bands between them, roof units, an underframe, two bogies
with wheels and gangway bellows. Leading cabs show white headlights and trailing cabs red tail lights. At night,
the windows glow and the lamps brighten.

**Performance:** each line draws its trains with 3 instanced meshes (leading cab, trailing cab, middle car)
instead of about 5 meshes per car. That is ~2,000 draw calls down to 12, for about 266,000 triangles at 62 trains.
The result was 60 fps with the CPU slowed 4× (worst frame 17 ms). JavaScript memory at start fell from ~65 MB
to ~27 MB.

Close-ups: `screenshots/train-l1.png`, `train-l2a.png`, `train-l7.png`, `train-l3.png`, `train-l1n.png` (night).
