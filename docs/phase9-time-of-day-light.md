# Time-of-day lighting

Date: 2026-12-14.

The map is lit by the **real sun over Mumbai** for the current date and time (IST), or for the simulated time when
`?t=` is set. Everything is computed on the device; no weather or sun service is called.

| Phase | When (on 14 Dec) | What you see |
|---|---|---|
| 🌤 Morning sunshine | dawn → solar noon (12:33) | Pink-gold dawn, then soft warm light from the east-south-east; long shadows shortening |
| ☀️ Afternoon sunburn | after noon, sun above 15° | Bright, slightly warm-white light, short shadows, a faint warm haze |
| 🌇 Evening sunset | sun below 15° → end of twilight (sun 6° below the horizon) | Golden then orange light from the west-south-west, long shadows, lavender dusk |
| 🌙 Night | sun more than 6° below the horizon | Night map, lit train windows, soft moonlight |

- **Sun position:** standard astronomical formulas (`app/src/sunlight.ts`). For 14 Dec it gives sunrise 07:04,
  solar noon 12:33 (sun 47.7° high) and sunset 18:03, matching published times for Mumbai. Phases shift through the
  year automatically.
- **Smooth changes:** the light colour, brightness, sky, a light colour wash over the map, building lighting and
  shadow strength are blended by the sun's height, so nothing switches abruptly except the day ↔ night map
  colours (at the end of twilight).
- **Shadows:** the elevated lines' ground shadows follow the sun's direction and length. They are capped at the
  length a 12° sun gives, and fade out after sunset.
- **Control:** the ◐ button. The first press flips what you see (day ↔ night), the second flips back, and the third
  returns to automatic. `?theme=day` or `?theme=night` in the link fixes it.

## Checks
- Frame rate: steady at 60 fps on a 4× slower CPU, including while the sun moves quickly through sunset (60× clock).
  A full day ↔ night switch recolours the base map and costs one 33 ms frame. That happens at dawn and dusk, or
  when the button is pressed.
- Accessibility: 0 violations. Acceptance 7/7.

## Fixed along the way
The offline check sometimes found Line 3's timetable missing from the offline cache. The page was telling the
offline worker which files to keep before the largest timetable had finished downloading. It now waits for all
timetables, and also saves the station-info file. Offline check: 5/5 runs pass (previously 2 of 4 failed).
