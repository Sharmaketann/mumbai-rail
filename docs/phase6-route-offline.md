# Phase 6: Route planner and installable offline app

Date: 2026-12-14 · Status: **waiting for approval** (brief §5, gate 6) · Done before 5b, which waits on official
suburban timetables.

## Screenshots

| # | View | File |
|---|---|---|
| 1 | Versova → Cuffe Parade, three options, route highlighted, desktop | `screenshots/phase6-1-route-desktop.png` |
| 2 | Kashigaon → D. N. Nagar / Andheri (West) on a 390×844 phone | `screenshots/phase6-2-route-phone.png` |
| 3 | 23:55, after the last train: tomorrow's first options, night theme | `screenshots/phase6-3-route-after-last-train.png` |

## Route planner

- **Plan route** from any station card or the panel: From / To with station search (English, codes, Marathi), swap,
  up to **3 options leaving now**, each with depart → arrive, minutes, changes, and every leg
  ("Line 1 → Ghatkopar · Versova 08:33 → Marol Naka 08:46 · 7 stops", "Walk 4 min to Line 3 at Marol Naka").
- On the map the chosen route is drawn bold with a white outline (walks dashed); other lines, dots and 3D layers fade;
  only the start, change and end stations keep labels; the map fits the route around the panels.
- **Engine:** Connection Scan Algorithm over 22,209 timetabled hops on 4 lines (`src/router.ts`). Changing lines costs a
  walk worked out from the distance between the two stations (1.1 m/s + 2 min for stairs and gates, minimum 3 min).
  Options that leave later but arrive at the same time replace earlier ones.
- After the last train it says so and offers tomorrow morning's first trains. Trips after midnight are handled.
- "AC only" from the brief isn't shown: every metro train is air-conditioned (stated in the panel). It returns with suburban lines.

| Journey checked (08:30) | Result |
|---|---|
| Versova → Cuffe Parade | Line 1 → Marol Naka, walk 4 min, Line 3 · 70 min |
| Dahisar (E) → Ghatkopar | Line 7 → Gundavali, walk 5 min to WEH, Line 1 · 49 min |
| Kashigaon → Andheri (W) | Line 7 → Dahisar (E), walk 4 min, Line 2A · 45 min |
| Versova → Ghatkopar at 23:54 | "No more trains tonight" → 05:30, 05:38, 05:46 (direct, 21 min) |

## Installable offline app

- `public/manifest.webmanifest` + icons (four line colours, drawn in code), so it can be added to the home screen.
- `public/sw.js` (service worker): app and timetables served from cache at once and refreshed in the background;
  map tiles, fonts and style kept once seen (capped at 3,000). On the first visit the page hands the worker the files it
  already loaded, so offline works after one visit.
- Offline notice: "Offline · times from the saved timetable (data from 14/12/2026). Map areas you haven't opened before may be blank."
- Only registered in production builds, so it never interferes with development.

## Checks (`npm run check:offline`, run in a throwaway headless Chrome against the production build)

| Check | Result |
|---|---|
| App loads online, service worker installs | Pass |
| All 4 timetables + index cached; app shell cached; seen map tiles cached | Pass |
| Chrome's own installability check (manifest, icons, worker) | Pass, no errors |
| **Airplane mode** (network off, browser cache off): app starts, 4 lines, 60 trains moving, notice shown, countdowns work | Pass (acceptance test 7) |

## Bugs found and fixed while testing

- Offline worked by accident at first (Chrome's ordinary cache); first-visit files weren't in the worker's cache. Fixed,
  and the test now disables the ordinary cache so only the worker can pass.
- The route line used a per-feature dash pattern, which MapLibre rejects, so it wasn't drawn. Now two layers.
- Labels along the whole network covered the route; the route was too thin at city zoom; on phones the route was fitted
  under the panel. All fixed.

## Not done / not checked

- **Lighthouse score** (acceptance test 9 asks ≥ 85 on mobile): Lighthouse isn't installed here; installability is
  verified with Chrome's own check instead.
- **Frame rate** still not measured on real devices.
- The built-in preview pane refuses service workers, so offline testing used headless Chrome.
- On phones the route panel and map share the screen tightly; a collapsible panel would help (later polish).
- Journey times inherit the metro's approximate timetables.
