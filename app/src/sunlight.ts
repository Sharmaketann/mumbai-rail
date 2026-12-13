/**
 * Time-of-day lighting from the real sun over Mumbai.
 *
 * sunAt() gives the sun's height and compass direction for an IST date and time (NOAA-style approximation,
 * good to a fraction of a degree, which is plenty for lighting). lightAt() turns that into colours and
 * strengths, blended smoothly by sun height, so dawn, the harsh midday sun, golden evening light and night
 * fade into each other instead of switching.
 */
const LAT = 19.076, LON = 72.8777; // Mumbai
const RAD = Math.PI / 180;

export type Phase = "morning" | "afternoon" | "evening" | "night";
export const PHASE_LABEL: Record<Phase, string> = { morning: "Morning sunshine", afternoon: "Afternoon sunburn", evening: "Evening sunset", night: "Night" };
export const PHASE_ICON: Record<Phase, string> = { morning: "🌤", afternoon: "☀️", evening: "🌇", night: "🌙" };

export interface Sun { elevation: number; azimuth: number; morning: boolean }

/** Sun position for an IST calendar date ("YYYY-MM-DD") and IST seconds since midnight. */
export function sunAt(istDate: string, istSec: number): Sun {
  const [y, m, d] = istDate.split("-").map(Number);
  const ms = Date.UTC(y, m - 1, d) + (istSec - 5.5 * 3600) * 1000;
  const n = ms / 86400000 - 10957.5; // days since J2000.0
  const g = (357.529 + 0.98560028 * n) * RAD;
  const q = 280.459 + 0.98564736 * n;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const e = (23.439 - 0.00000036 * n) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * n) % 24;
  let H = ((gmst * 15 + LON) * RAD - ra) % (2 * Math.PI); // hour angle
  if (H > Math.PI) H -= 2 * Math.PI;
  if (H < -Math.PI) H += 2 * Math.PI;
  const lat = LAT * RAD;
  const el = Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(lat) - Math.sin(lat) * Math.cos(H));
  return { elevation: el / RAD, azimuth: ((az / RAD) + 360) % 360, morning: H < 0 };
}

export function phaseOf(sun: Sun): Phase {
  if (sun.elevation < -6) return "night"; // after civil twilight
  if (sun.morning) return "morning";
  return sun.elevation > 15 ? "afternoon" : "evening";
}

export interface Light {
  phase: Phase;
  theme: "day" | "night";
  /** Direction towards the sun (x east, y north, z up), unit length. Below the horizon: a fixed moonlight direction. */
  dir: [number, number, number];
  sunColor: string; sunIntensity: number;
  skyColor: string; groundColor: string; hemiIntensity: number;
  /** Colour wash over the map (multiplied), with its strength. */
  tint: string; tintAlpha: number;
  sky: string; horizon: string; fog: string;
  shadowAlpha: number;
  /** Lighting of 3D buildings (MapLibre): compass direction and angle from overhead. */
  bldAzimuth: number; bldPolar: number; bldIntensity: number; bldColor: string;
}

type Key = { el: number; sun: string; si: number; sky: string; ground: string; hi: number; tint: string; ta: number; skyc: string; hor: string; fog: string; sh: number; bi: number };
// keyframes by sun height; morning light is pinker and softer, evening light deeper orange
const EVENING: Key[] = [
  { el: -14, sun: "#8fa6d6", si: 0.35, sky: "#3a4a6b", ground: "#0e1116", hi: 0.4, tint: "#000000", ta: 0, skyc: "#070b16", hor: "#141c30", fog: "#0e1116", sh: 0, bi: 0.25 },
  { el: -6, sun: "#7e77c8", si: 0.45, sky: "#5b5f9a", ground: "#151826", hi: 0.6, tint: "#2c2a78", ta: 0.32, skyc: "#1d2150", hor: "#7a4f78", fog: "#2a2440", sh: 0, bi: 0.25 },
  { el: -1.5, sun: "#ff6a3d", si: 0.8, sky: "#d9a8b4", ground: "#5a4650", hi: 0.9, tint: "#d0607a", ta: 0.16, skyc: "#5a5fa8", hor: "#ff7b4a", fog: "#e3a58c", sh: 0.08, bi: 0.3 },
  { el: 3, sun: "#ff8a45", si: 1.25, sky: "#ffd6bc", ground: "#9a8070", hi: 1.05, tint: "#ff8a4a", ta: 0.12, skyc: "#8fb2e0", hor: "#ff9a5a", fog: "#f2c4a0", sh: 0.16, bi: 0.38 },
  { el: 10, sun: "#ffb46a", si: 1.6, sky: "#ffead6", ground: "#b4a292", hi: 1.08, tint: "#ffb066", ta: 0.09, skyc: "#8cbcec", hor: "#ffd6a6", fog: "#f3e1cc", sh: 0.2, bi: 0.45 },
  { el: 25, sun: "#fff0d4", si: 1.9, sky: "#ffffff", ground: "#bfc3c8", hi: 1.1, tint: "#ffe6b0", ta: 0.04, skyc: "#78b0ea", hor: "#dbeaf7", fog: "#eef2f5", sh: 0.22, bi: 0.5 },
  { el: 50, sun: "#fffaf0", si: 2.2, sky: "#ffffff", ground: "#c8ccd0", hi: 1.18, tint: "#ffe9b0", ta: 0.08, skyc: "#64a6ee", hor: "#e8f2fb", fog: "#f3f5f6", sh: 0.26, bi: 0.55 },
];
const MORNING: Key[] = EVENING.map((k) => {
  if (k.el === -1.5) return { ...k, sun: "#ff8f70", sky: "#d9a6c0", tint: "#e08aa8", ta: 0.2, hor: "#ffa088", fog: "#ebc0b8" };
  if (k.el === 3) return { ...k, sun: "#ffa070", sky: "#ffd0b8", tint: "#ffa888", ta: 0.15, hor: "#ffb490", fog: "#f5d4c4" };
  if (k.el === 10) return { ...k, sun: "#ffcf96", tint: "#ffc890", ta: 0.08, hor: "#ffe0bc" };
  return k;
});

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mixC = (a: string, b: string, t: number) => "#" + hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * t).toString(16).padStart(2, "0")).join("");
const mixN = (a: number, b: number, t: number) => a + (b - a) * t;

export function lightAt(sun: Sun): Light {
  const keys = sun.morning ? MORNING : EVENING;
  const el = Math.max(keys[0].el, Math.min(keys[keys.length - 1].el, sun.elevation));
  let i = 0;
  while (i < keys.length - 2 && el > keys[i + 1].el) i++;
  const a = keys[i], b = keys[i + 1];
  const t = (el - a.el) / (b.el - a.el);
  // the light direction: the sun when it's up, otherwise a soft moonlight from high in the south-west
  const lit = sun.elevation > -1.5;
  const e = Math.max(lit ? 2 : 50, lit ? sun.elevation : 50) * RAD, az = (lit ? sun.azimuth : 225) * RAD;
  return {
    phase: phaseOf(sun),
    theme: sun.elevation < -6 ? "night" : "day",
    dir: [Math.cos(e) * Math.sin(az), Math.cos(e) * Math.cos(az), Math.sin(e)],
    sunColor: mixC(a.sun, b.sun, t), sunIntensity: mixN(a.si, b.si, t),
    skyColor: mixC(a.sky, b.sky, t), groundColor: mixC(a.ground, b.ground, t), hemiIntensity: mixN(a.hi, b.hi, t),
    tint: mixC(a.tint, b.tint, t), tintAlpha: mixN(a.ta, b.ta, t),
    sky: mixC(a.skyc, b.skyc, t), horizon: mixC(a.hor, b.hor, t), fog: mixC(a.fog, b.fog, t),
    shadowAlpha: mixN(a.sh, b.sh, t),
    bldColor: mixC(mixC(a.sun, b.sun, t), "#ffffff", 0.65), // buildings are only warmed by the sun's colour, not dyed
    bldAzimuth: lit ? sun.azimuth : 225, bldPolar: lit ? Math.min(80, Math.max(5, 90 - sun.elevation)) : 40, bldIntensity: mixN(a.bi, b.bi, t),
  };
}

/** Fixed lighting for the manual Day / Night choices: a clear late-morning sun, or night. */
export function manualLight(theme: "day" | "night"): Light {
  const l = lightAt(theme === "day" ? { elevation: 40, azimuth: 150, morning: true } : { elevation: -20, azimuth: 0, morning: false });
  return { ...l, tintAlpha: theme === "day" ? 0 : l.tintAlpha };
}
