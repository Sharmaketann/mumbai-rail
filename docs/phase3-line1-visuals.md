# Phase 3: Metro Line 1 visuals

Date: 2026-12-14 · Status: **waiting for approval of the look** (brief §5, gate 3)

## Screenshots

| # | View | File |
|---|---|---|
| 1 | Andheri, pitch ~60°, day, 08:31 IST, station card open | `screenshots/phase3-1-andheri-day.jpg` |
| 2 | Same view at night, 20:41 IST | `screenshots/phase3-2-andheri-night.jpg` |
| 3 | Phone 390×844, Andheri, bottom sheet at peek height | `screenshots/phase3-3-phone-andheri.jpg` |
| – | Close-up before the see-through roof fix (for comparison) | `screenshots/phase3-0-closeup-before-roof-fix.jpg` |

Brief screenshot #1 asks for a metro **and a suburban** train at Andheri. Suburban trains arrive in
Phase 5, so these show Metro Line 1 trains only; the Western line tracks are visible under the viaduct.

## What is on screen

- **Base map:** OpenFreeMap (Positron) vector tiles, recoloured to the brief's day and night palettes.
  Map labels for stations, transit and points of interest are hidden so they never compete with ours.
- **3D buildings** from OpenStreetMap heights (12 m where unknown), slightly see-through.
- **Viaduct** at 12 m: deck, parapets, blue edge stripes, round piers with cap beams every 30 m,
  a sleeper bed and two rails per direction on each real OSM track, and a ground shadow offset from the sun.
- **12 stations:** side platforms, a see-through roof on columns, a glazed concourse under the deck.
- **Trains:** 4-car sets (21.5 m cars), white body with a blue band, dark window strip, cab
  windscreen, white headlights at the front, red tail lights at the back. Lit windows at night.
- **Motion:** positions come from the Line 1 GTFS every frame. Trains accelerate, cruise, brake and
  dwell 30 s, centred on the platform. 14 trains on the line at 08:30.
- **Station labels:** pills above the roofs, positioned from the 3D camera, with overlap hiding.
- **Overview line:** a solid blue line at zoom ≤ 15, fading out as the 3D viaduct takes over.
- **Station card:** next 3 departures per direction ("Now" when a train is at the platform),
  Marathi name, prev/next station, the "approximate times" note and data date. Bottom sheet on phones.
- **Header clock in IST**, day/night toggle, home button, "Unofficial · scheduled, not live" footer.

## Differences from the brief (decided while building)

| Brief | Built | Why |
|---|---|---|
| Deck #F7F7F5 | #E6E4DF | Near-white deck on a near-white map made white trains invisible (see the before screenshot). |
| Opaque station roof | 42% see-through roof | An opaque roof hid trains at the platform, the most important moment. |
| 3D buildings #E9E8E4 | #EEEDE9 at 78% opacity | Separates buildings from the viaduct. |
| Fly-to, 3D/2D, I'm on board, route planner | Fly-to on station select works; 2D toggle shown but disabled | 2D, on board and route planning are Phase 4/6. |

## Versus the reference (bkkskytrain.online)

- **Same:** pitched 3D map with an elevated line, trains moving on it, per-direction countdown cards,
  station pills, minimal top bar, light and dark modes.
- **Missing for now:** "I'm on board" and "Plan route" buttons (Phase 4/6), 2D mode (Phase 4),
  station list (Phase 4), installable app (Phase 6).
- **Ours adds:** Marathi names, a clear "approximate, not live" notice, ground shadows, see-through roofs.

## Checks done

- Type check and production build pass (JS 345 KB gzipped, mostly MapLibre + three.js).
- No console errors in day, night, desktop or phone.
- Phone 390×844: no horizontal scroll (page width = 390), card is a bottom sheet, banner clear of buttons.
- Countdowns match the timetable: at 08:31:40 the Ghatkopar-bound train is at Andheri and the card shows "Now".

## Not checked yet

- **Frame rate:** not measured. The preview pane was in the background, which pauses animation.
  Measure on a laptop and a mid-range Android phone before Phase 4 closes.
- **Car length/width and 4-car formation** are close to published figures but not confirmed.
- **Midnight trips** (24:09, 24:11) not yet viewed on screen (acceptance test 3).

## Try it

```
cd app && npm install && npm run dev
```
Open http://127.0.0.1:5180/. Testing parameters: `?t=08:31:40` (start time IST), `?speed=10`,
`?theme=night`, `?station=MRN`, `?z=17.5&b=-24` (zoom and bearing).
