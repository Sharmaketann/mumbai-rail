# Phase 4: UI

Date: 2026-12-14 · Status: **waiting for approval** (brief §5, gate 4)

## Screenshots

| # | View | File |
|---|---|---|
| 1 | 2D view of Line 1, zoom 13, 08:30 | `screenshots/phase4-1-2d-overview.jpg` |
| 2 | "I'm on board" following a Ghatkopar-bound train, desktop | `screenshots/phase4-2-on-board-desktop.jpg` |
| 3 | Same on a 390×844 phone | `screenshots/phase4-3-on-board-phone.jpg` |
| 4 | Stations & transfers list, night, 00:05 (after the last train) | `screenshots/phase4-4-station-list-night-0005.jpg` |
| 5 | Halo on the train you are riding | `screenshots/phase4-5-followed-train-halo.png` |

## What was added

- **2D view.** The 3D/2D switch animates the tilt from 58° to 0° and fades the 3D scene, buildings and
  shadow over 0.6 s (and back). 2D shows a flat blue line, white station dots, and a blue dot for every
  train, updated four times a second. Station pills drop to ground level. `?view=2d` opens straight in 2D.
  The same flat line, dots and train dots also appear when zoomed out in 3D, fading out from zoom 14.5 to 16.2.
- **Stations & transfers.** A panel listing Line 1 in order on a drawn line, with Marathi names, station codes
  and the next two trains each way as text. Search by name, code or Marathi. Tapping a station flies there.
  The list is also the screen-reader text for every countdown.
- **About (?).** Unofficial notice, what "scheduled" and "approximate" mean here, keyboard keys, data version and
  validity dates, credits.
- **I'm on board.** From any station card: choose a direction, and the app picks the train at or next arriving at
  that station. The camera rides behind it (heading up the screen, 65° tilt, zoom ≥ 17, smoothed), the train gets a
  soft blue halo (a larger dot in 2D), the next stop's pill is highlighted, and a banner shows
  "Next: Andheri in 1 min · Ghatkopar in 17 min · 9 stops left". It ends by itself 5 s after the terminus.
  Exit with the button, Esc, or by dragging the map.
- **Countdowns over an hour away** show as clock times ("05:36"), not "332 min".
- **Keyboard:** ← → move between stations, Esc closes panels or stops following; focus returns to the button.

## Checks done

| Check | Result |
|---|---|
| 2D switch: tilt 0, 3D opacity 0, train dots drawn | Pass (pitch 0, opacity 0, 14 trains) |
| Midnight: at 00:05 the 23:46 and 23:50 Versova-bound trips still run; Andheri shows "Now" | Pass (acceptance test 3) |
| After the last train: next departures show 05:36, 05:44 … | Pass |
| On board: banner text, halo, camera 65° / zoom 17 | Pass |
| Station search "naka" → Marol Naka, Saki Naka | Pass |
| Esc closes the list and returns focus to its button | Pass |
| Phone 390×844: no horizontal scroll; header, banner and buttons don't collide | Pass |
| Type check, production build, no console errors | Pass |

## Bugs found and fixed while testing

- Panels and the on-board banner showed while officially hidden (component `display` rules beat the
  `hidden` attribute). Fixed with one global rule.
- The tilt and zoom when boarding were cancelled by the per-frame follow; both now blend in inside the follow.
- On phones the header buttons collided with the 3D/2D switch and the banner covered the theme button.

## Not done or not checked

- **Plan route** is a disabled button: it's Phase 6 in the brief.
- **Platform side** in the on-board banner: not in the data, so not shown.
- **Hindi** language toggle: Hindi names are partial in OpenStreetMap (v1.1, as agreed).
- **Frame rate** still not measured (the preview pane runs in the background); please check on a laptop and an Android phone.
- **Real screen reader** (VoiceOver/TalkBack) not run; structure and labels are in place.
