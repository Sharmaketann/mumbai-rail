import maplibregl, { type GeoJSONSource } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import "./style.css";
import { buildComplexes, loadAllLines, type Complex, type LineData, type Station, type Trip } from "./data";
import { addBuildings, addShadow, applyTheme, STYLE_URL, themedStyle, type Theme } from "./basemap";
import { Rail3D } from "./scene3d";
import { toLngLat } from "./geo";
import { firstDeparture, istSeconds, nextDepartures, tripClock } from "./sim";
import { Router, type Journey, type Leg } from "./router";
import { fareFor, rupees } from "./fares";
import { lightAt, manualLight, PHASE_ICON, PHASE_LABEL, sunAt, type Light } from "./sunlight";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const params = new URLSearchParams(location.search);
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---- simulated clock: real IST by default; ?t=08:30 jumps to a time, ?speed=10 runs faster (testing)
const parseHM = (s: string | null) => { const m = s?.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/); return m ? +m[1] * 3600 + +m[2] * 60 + +(m[3] ?? 0) : null; };
const startAt = parseHM(params.get("t")) ?? istSeconds();
const speed = Number(params.get("speed")) || 1;
const t0 = performance.now();
const now = () => (startAt + ((performance.now() - t0) / 1000) * speed) % 86400;
const hhmm = (s: number) => { s = Math.floor(((s % 86400) + 86400) % 86400); return `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}`; };
const mins = (sec: number) => (sec <= 30 ? "now" : `${Math.ceil(sec / 60)} min`);
/** Waits over an hour read better as a clock time ("05:37") than as "332 min". */
const wait = (sec: number, at: number) => (sec > 3600 ? `at ${hhmm(at)}` : mins(sec));
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
// line colours as accents, kept readable: text ON the colour is black or white, and text IN the colour is
// darkened (day) or lightened (night) until it reaches 4.5:1 contrast
const lum = (hex: string) => { const c = hex.replace("#", "").match(/\w\w/g)!.map((x) => { const v = parseInt(x, 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const mixHex = (hex: string, to: number, t: number) => "#" + hex.replace("#", "").match(/\w\w/g)!.map((x) => Math.round(parseInt(x, 16) + (to - parseInt(x, 16)) * t).toString(16).padStart(2, "0")).join("");
function setAccent(hex: string): void {
  const root = document.documentElement.style, L = lum(hex);
  root.setProperty("--accent", hex);
  root.setProperty("--accent-fg", ratio(L, 1) >= ratio(L, 0) ? "#ffffff" : "#111111");
  let day = hex, night = hex;
  for (let t = 0.05; ratio(lum(day), 1) < 4.5 && t <= 1; t += 0.05) day = mixHex(hex, 0, t);
  for (let t = 0.05; ratio(lum(night), lum("#14181f")) < 4.5 && t <= 1; t += 0.05) night = mixHex(hex, 255, t);
  root.setProperty("--accent-ink", day);
  root.setProperty("--accent-ink-night", night);
}
const badge = (l: LineData) => `<span class="line-badge" style="background:${l.line.color};color:${l.line.textColor}">${l.line.short}</span>`;

const istDate = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
// Lighting follows the real sun over Mumbai unless the visitor picks Day or Night (?theme=day|night pins it)
type LightMode = "auto" | Theme;
let lightMode: LightMode = params.get("theme") === "day" || params.get("theme") === "night" ? (params.get("theme") as Theme) : "auto";
const currentLight = (): Light => (lightMode === "auto" ? lightAt(sunAt(istDate(), now())) : manualLight(lightMode));
let theme: Theme = currentLight().theme;
document.documentElement.dataset.theme = theme;

const FADE_BY_ZOOM = ["interpolate", ["linear"], ["zoom"], 14.5, 1, 16.2, 0];
/** A size that grows with zoom and is multiplied per feature. MapLibre needs "zoom" at the top level, so the factor goes inside each stop. */
const zoomScaled = (stops: [number, number][], factor: unknown) => ["interpolate", ["linear"], ["zoom"], ...stops.flatMap(([z, v]) => [z, ["*", v, factor]])] as never;

// resolves once every timetable has downloaded, so the offline worker is told about all of them (not just the fast ones)
let markDataLoaded: () => void = () => {};
const dataLoaded = new Promise<void>((r) => (markDataLoaded = r));

async function boot(): Promise<void> {
  const [lines, baseStyle] = await Promise.all([loadAllLines(), fetch(STYLE_URL).then((r) => { if (!r.ok) throw new Error("map style unavailable"); return r.json(); })]);
  markDataLoaded();
  const rails = lines.map((l) => new Rail3D(l, theme));
  rails.forEach((r) => (r.now = now));
  const railOf = new Map(lines.map((l, i) => [l, rails[i]]));
  const complexes = buildComplexes(lines);
  const complexOf = new Map<string, Complex>();
  complexes.forEach((c) => c.stations.forEach((x) => complexOf.set(x.s.id, c)));
  const orders = new Map(lines.map((l) => [l, l.directions["0"].stops.map((pid) => l.stations.find((s) => s.platforms["0"]?.id === pid)!).filter(Boolean)]));
  const findCode = (code: string) => { for (const l of lines) { const s = l.stations.find((x) => x.code === code.toUpperCase()); if (s) return { s, line: l }; } return null; };
  const home = findCode("AND")!;

  const start = findCode(params.get("station") ?? "AND") ?? home;
  let selected: Complex = complexOf.get(start.s.id)!;
  let selLine: LineData = start.line;
  let mode: "3d" | "2d" = params.get("view") === "2d" ? "2d" : "3d";
  setAccent(selLine.line.color);

  const map = new maplibregl.Map({
    container: "map",
    style: themedStyle(baseStyle, theme),
    center: [start.s.lon, start.s.lat],
    zoom: Number(params.get("z")) || 15.6,
    pitch: mode === "2d" ? 0 : 58,
    bearing: Number(params.get("b")) || -20,
    maxPitch: mode === "2d" ? 0 : 70,
    antialias: true,
    attributionControl: false,
  });

  const empty = { type: "FeatureCollection" as const, features: [] };
  map.on("load", () => {
    addBuildings(map, theme);
    addShadow(map, theme, rails.flatMap((r) => (r.shadowRing ? [r.shadowRing] : [])));
    queueMicrotask(() => applyLight(true));
    map.addSource("mr-lines", { type: "geojson", data: { type: "FeatureCollection", features: rails.map((r) => ({ type: "Feature", properties: { color: r.data.line.color, tunnel: r.tunnel ? 1 : 0 }, geometry: { type: "LineString", coordinates: r.centre.pts.map(([x, y]) => toLngLat(x, y)) } })) } });
    const width = ["interpolate", ["linear"], ["zoom"], 10, 2.5, 14, 5, 16, 7, 18, 10];
    map.addLayer({ id: "mr-lines", type: "line", source: "mr-lines", filter: ["==", ["get", "tunnel"], 0], layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": ["get", "color"], "line-width": width as never, "line-opacity": FADE_BY_ZOOM as never } });
    // underground: dashed on the surface
    map.addLayer({ id: "mr-lines-tunnel", type: "line", source: "mr-lines", filter: ["==", ["get", "tunnel"], 1], layout: { "line-join": "round" },
      paint: { "line-color": ["get", "color"], "line-width": width as never, "line-dasharray": [1.4, 1], "line-opacity": FADE_BY_ZOOM as never } });
    map.addSource("mr-route", { type: "geojson", data: empty });
    map.addLayer({ id: "mr-route-casing", type: "line", source: "mr-route", layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#ffffff", "line-width": ["interpolate", ["linear"], ["zoom"], 9, 9, 14, 15, 17, 20] } });
    // rides solid, walks dashed (dash patterns can't vary per feature, so two layers)
    map.addLayer({ id: "mr-route", type: "line", source: "mr-route", filter: ["==", ["get", "walk"], 0], layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": ["get", "color"], "line-width": ["interpolate", ["linear"], ["zoom"], 9, 5.5, 14, 10, 17, 13] } });
    map.addLayer({ id: "mr-route-walk", type: "line", source: "mr-route", filter: ["==", ["get", "walk"], 1], layout: { "line-cap": "round" },
      paint: { "line-color": ["get", "color"], "line-width": ["interpolate", ["linear"], ["zoom"], 10, 3, 14, 5, 17, 8], "line-dasharray": [0.6, 1.4] } });
    map.addSource("mr-stations", { type: "geojson", data: { type: "FeatureCollection", features: complexes.map((c) => ({ type: "Feature", properties: { multi: c.stations.length > 1 ? 1 : 0 }, geometry: { type: "Point", coordinates: [c.lon, c.lat] } })) } });
    map.addLayer({ id: "mr-stations", type: "circle", source: "mr-stations",
      paint: { "circle-radius": zoomScaled([[10, 3], [14, 5], [17, 8]], ["+", 1, ["*", 0.5, ["get", "multi"]]]), "circle-color": "#ffffff", "circle-stroke-color": "#16181d", "circle-stroke-width": ["+", 2, ["get", "multi"]], "circle-opacity": FADE_BY_ZOOM as never, "circle-stroke-opacity": FADE_BY_ZOOM as never } });
    map.addSource("mr-trains", { type: "geojson", data: empty });
    map.addLayer({ id: "mr-trains", type: "circle", source: "mr-trains",
      paint: { "circle-radius": zoomScaled([[10, 3.5], [14, 6], [17, 9]], ["+", 1, ["*", 0.6, ["get", "sel"]]]), "circle-color": ["get", "color"], "circle-stroke-color": "#ffffff", "circle-stroke-width": 2, "circle-opacity": FADE_BY_ZOOM as never, "circle-stroke-opacity": FADE_BY_ZOOM as never } });
    rails.forEach((r) => map.addLayer(r));
    if (mode === "2d") setMode("2d", true);
    $("boot").classList.add("done");
  });
  map.on("error", (e) => console.warn("map error", e.error?.message));

  // flat train dots for 2D and zoomed-out views (cheap: four updates a second)
  setInterval(() => {
    const src = map.getSource("mr-trains") as GeoJSONSource | undefined;
    if (!src) return;
    if (mode === "3d" && map.getZoom() > 16.3) return; // dots are fully faded out here
    src.setData({ type: "FeatureCollection", features: rails.flatMap((r) => r.poses.map((p) => ({ type: "Feature" as const, properties: { color: r.data.line.color, sel: p.trip.id === r.highlight ? 1 : 0 }, geometry: { type: "Point" as const, coordinates: toLngLat(p.x, p.y) } }))) });
  }, 250);

  // ---- 3D <-> 2D
  function setMode(m: "3d" | "2d", instant = false): void {
    mode = m;
    $("v3d").setAttribute("aria-pressed", String(m === "3d"));
    $("v2d").setAttribute("aria-pressed", String(m === "2d"));
    const dur = instant || REDUCED ? 0 : 600;
    const flat = m === "2d";
    if (!flat) map.setMaxPitch(70);
    map.easeTo({ pitch: flat ? 0 : 58, duration: dur });
    if (flat) map.once("moveend", () => mode === "2d" && map.setMaxPitch(0));
    for (const id of ["mr-lines", "mr-lines-tunnel"]) map.setPaintProperty(id, "line-opacity", flat ? 1 : FADE_BY_ZOOM);
    for (const id of ["mr-stations", "mr-trains"]) for (const p of ["circle-opacity", "circle-stroke-opacity"]) map.setPaintProperty(id, p, flat ? 1 : FADE_BY_ZOOM);
    map.setPaintProperty("mr-buildings", "fill-extrusion-opacity", flat ? 0 : 0.78);
    map.setPaintProperty("mr-shadow", "fill-opacity", flat ? 0 : 1);
    if (shownRoute >= 0) showRoute(shownRoute, false);
    const from = rails[0].opacity, to = flat ? 0 : 1, ts = performance.now();
    const step = () => {
      const k = dur ? Math.min(1, (performance.now() - ts) / dur) : 1;
      rails.forEach((r) => r.setOpacity((from + (to - from) * k) * (shownRoute >= 0 && !routeLines.has(r.data) ? 0.3 : 1)));
      if (k < 1) requestAnimationFrame(step);
    };
    step();
  }
  $("v3d").addEventListener("click", () => setMode("3d"));
  $("v2d").addEventListener("click", () => setMode("2d"));

  // ---- labels: one pill per station or interchange, positioned from the 3D camera
  const labels = $("labels");
  let routeStops = new Set<Complex>(); // while a route is shown: its start, changes and end
  const pills = new Map<Complex, HTMLElement>();
  for (const c of complexes) {
    const el = document.createElement("button");
    el.className = "pill";
    el.type = "button";
    const dots = c.stations.map((x) => `<i style="background:${x.line.line.color}"></i>`).join("");
    el.innerHTML = `${dots}${esc(c.name)}${c.stations.length === 1 ? ` <small>${c.stations[0].s.code}</small>` : ""}`;
    el.tabIndex = -1; // the Stations list is the keyboard and screen-reader way in
    el.addEventListener("click", () => select(c, true));
    labels.append(el);
    pills.set(c, el);
  }
  const labelPos = new Map<Complex, { x: number; y: number; z: number }>();
  for (const c of complexes) {
    let x = 0, y = 0, z = 0;
    for (const { s, line } of c.stations) { const r = railOf.get(line)!; const L = r.stationLocal[s.id]; x += L.x; y += L.y; z = Math.max(z, r.labelZ); }
    labelPos.set(c, { x: x / c.stations.length, y: y / c.stations.length, z });
  }
  function placeLabels(highlight: Complex | null): void {
    const placed: DOMRect[] = [];
    const cw = innerWidth, ch = innerHeight;
    const lift = mode === "2d" ? 10 : 0;
    const rank = (c: Complex) => (c === highlight ? 0 : c === selected ? 1 : c.stations.length > 1 ? 2 : 3);
    for (const c of [...complexes].sort((a, b) => rank(a) - rank(b))) {
      const el = pills.get(c)!;
      if (routeStops.size && !routeStops.has(c)) { el.classList.add("hide"); continue; }
      const L = labelPos.get(c)!;
      const p = rails[0].project(L.x, L.y, mode === "2d" ? 0 : L.z);
      if (!p || p.x < -80 || p.x > cw + 80 || p.y < 0 || p.y > ch) { el.classList.add("hide"); continue; }
      const w = el.offsetWidth || 120, h = el.offsetHeight || 28;
      const r = new DOMRect(p.x - w / 2, p.y - h - lift, w, h);
      const hit = placed.some((q) => r.left < q.right && r.right > q.left && r.top < q.bottom && r.bottom > q.top);
      el.classList.toggle("hide", hit);
      if (!hit) placed.push(r);
      el.style.transform = `translate(${p.x.toFixed(1)}px, ${(p.y - lift).toFixed(1)}px) translate(-50%, -100%)`;
      el.classList.toggle("sel", c === selected || c === highlight);
    }
  }

  // ---- station card
  const card = $("card");
  type Group = { line: LineData; d: number; headsign: string; k: number; deps: ReturnType<typeof nextDepartures> };
  function departuresFor(c: Complex): Group[] {
    const t = now();
    const out: Group[] = [];
    for (const { s, line } of c.stations) {
      for (const [d, dir] of Object.entries(line.directions)) {
        const pl = s.platforms[d];
        if (!pl) continue;
        const k = dir.stops.indexOf(pl.id);
        if (k === dir.stops.length - 1) continue; // terminus: trains arrive here and return
        out.push({ line, d: +d, headsign: dir.headsign, k, deps: nextDepartures(line, +d, k, t) });
      }
    }
    return out;
  }
  const stationOn = (c: Complex, l: LineData) => c.stations.find((x) => x.line === l)?.s;
  function renderCard(): void {
    const c = selected;
    $("cName").textContent = c.name;
    const mr = [...new Set(c.stations.map((x) => x.s.mr).filter(Boolean))].join(" / ");
    $("cSub").innerHTML = `${esc(mr)}${mr ? " · " : ""}${c.stations.map((x) => `Line ${esc(x.line.line.short)}`).join(" · ")}${c.stations.length > 1 ? " · interchange" : ""}`;
    $("cCode").textContent = c.stations.map((x) => x.s.code).join(" · ");
    const dirs = $("cDirs");
    let html = "";
    for (const g of departuresFor(c)) {
      const chips = g.deps.length
        ? g.deps.map((x) => (x.atPlatform || x.inSec <= 30 ? `<span class="chip now">Now</span>` : x.inSec > 3600 ? `<span class="chip"><b>${hhmm(x.time)}</b></span>` : `<span class="chip"><b>${Math.ceil(x.inSec / 60)}</b> min</span>`)).join("")
        : `<span class="chip end">Service ended · first train ${hhmm(firstDeparture(g.line, g.d, g.k))}</span>`;
      html += `<div class="dir"><div class="dir-h">${badge(g.line)}→ ${esc(g.headsign)}</div><div class="times">${chips}</div></div>`;
    }
    if (dirs.dataset.html !== html) { dirs.innerHTML = html; dirs.dataset.html = html; } // skip the DOM work when nothing changed
    const order = orders.get(selLine)!;
    const i = order.indexOf(stationOn(c, selLine)!);
    ($("prev") as HTMLButtonElement).disabled = i <= 0;
    ($("next") as HTMLButtonElement).disabled = i >= order.length - 1;
    $("prevName").textContent = order[i - 1]?.name ?? "";
    $("nextName").textContent = order[i + 1]?.name ?? "";
    const from = c.stations.map((x) => x.line.valid[0]).sort()[0];
    $("cNote").textContent = `Approximate times: no official stop-by-stop timetables are published for these lines. Data from ${from.slice(6)}/${from.slice(4, 6)}/${from.slice(0, 4)}.`;
    card.hidden = innerWidth < 600 && (!$("route").hidden || !$("about").hidden); // phones: one sheet at a time
  }

  function bearingFor(ang: number, offsetDeg: number): number {
    let b = offsetDeg - (ang * 180) / Math.PI;
    const cur = map.getBearing();
    for (const alt of [b - 360, b - 180, b + 180, b + 360]) if (Math.abs(alt - cur) < Math.abs(b - cur)) b = alt;
    return b;
  }
  function select(c: Complex, fly: boolean, line?: LineData): void {
    if (following) stopFollow();
    selected = c;
    selLine = line ?? (stationOn(c, selLine) ? selLine : c.stations[0].line);
    setAccent(selLine.line.color);
    $("boardPick").hidden = true;
    renderCard();
    setParam("station", stationOn(c, selLine)!.code); // every station has its own link
    if (!about.hidden) renderAbout();
    if (!fly) return;
    const s = stationOn(c, selLine)!;
    const opts = { center: [c.lon, c.lat] as [number, number], bearing: bearingFor(railOf.get(selLine)!.stationLocal[s.id].ang, 30), pitch: map.getPitch() };
    if (REDUCED) map.jumpTo(opts);
    else map.flyTo({ ...opts, duration: 1200, essential: true });
  }
  const step = (dir: -1 | 1) => {
    const order = orders.get(selLine)!;
    const i = order.indexOf(stationOn(selected, selLine)!);
    const next = order[i + dir];
    if (next) select(complexOf.get(next.id)!, true, selLine);
  };
  $("prev").addEventListener("click", () => step(-1));
  $("next").addEventListener("click", () => step(1));
  $("home").addEventListener("click", () => select(complexOf.get(home.s.id)!, true, home.line));
  card.querySelector(".grip")?.addEventListener("click", () => card.classList.toggle("open"));

  // ---- "I'm on board": pick your train, then the camera rides along
  let following: { trip: Trip; line: LineData; endedAt: number | null; shared: boolean } | null = null;
  const strip = $("strip");
  $("boardBtn").addEventListener("click", () => {
    const pick = $("boardPick");
    if (!pick.hidden) { pick.hidden = true; return; }
    pick.innerHTML = `<p>Which train are you on? We'll pick the one at or next arriving at ${esc(selected.name)}.</p>`;
    for (const g of departuresFor(selected)) {
      const next = g.deps[0];
      if (!next) continue;
      const b = document.createElement("button");
      b.type = "button";
      b.innerHTML = `${badge(g.line)} → ${esc(g.headsign)} <span>· ${next.atPlatform || next.inSec <= 30 ? "at the platform now" : `arrives ${next.inSec > 3600 ? "at " + hhmm(next.time) : "in " + Math.ceil(next.inSec / 60) + " min"}`}</span>`;
      b.addEventListener("click", () => startFollow(next.trip, g.line));
      pick.append(b);
    }
    if (pick.children.length === 1) pick.innerHTML = `<p>No more trains from ${esc(selected.name)} tonight.</p>`;
    pick.hidden = false;
  });
  function startFollow(trip: Trip, line: LineData, shared = false): void {
    rails.forEach((r) => (r.highlight = null));
    following = { trip, line, endedAt: null, shared };
    railOf.get(line)!.highlight = trip.id;
    $("boardPick").hidden = true;
    strip.hidden = false;
    strip.style.borderColor = line.line.color;
    $("sLine").textContent = line.line.short;
    $("sLine").style.background = line.line.color;
    $("sLine").style.color = line.line.textColor;
    $("sTitle").textContent = `${shared ? "Shared train" : "On board"} → ${line.directions[String(trip.d)].headsign}`;
    card.classList.remove("open");
    followZoom = Math.max(map.getZoom(), 17);
    updateStrip();
  }
  function stopFollow(): void {
    following = null;
    setParam("ride", null);
    setParam("on", null);
    rails.forEach((r) => (r.highlight = null));
    strip.hidden = true;
    if (mode === "3d") map.easeTo({ pitch: 58, duration: REDUCED ? 0 : 500 });
  }
  $("sExit").addEventListener("click", stopFollow);
  map.on("dragstart", (e) => { if ((e as { originalEvent?: Event }).originalEvent && following) stopFollow(); });

  let nextStopOnBoard: Complex | null = null;
  function updateStrip(): void {
    if (!following) return;
    const { trip, line } = following;
    const t = tripClock(trip, now());
    const dir = line.directions[String(trip.d)];
    const stationOf = (pid: string) => line.stations.find((s) => s.platforms[String(trip.d)]?.id === pid)!;
    const n = dir.stops.length;
    if (t > trip.t[2 * (n - 1)]) {
      $("sNext").textContent = `Arrived at ${stationOf(dir.stops[n - 1]).name}. Thanks for riding along.`;
      nextStopOnBoard = null;
      following.endedAt ??= performance.now();
      if (performance.now() - following.endedAt > 5000) stopFollow();
      return;
    }
    if (t < trip.t[1] - 120) {
      $("sNext").textContent = `Your train leaves ${stationOf(dir.stops[0]).name} at ${hhmm(trip.t[1])}.`;
      return;
    }
    let j = trip.t.findIndex((x, i) => i % 2 === 0 && x >= t) / 2;
    if (j < 0) j = n - 1;
    const nextSt: Station = stationOf(dir.stops[j]);
    nextStopOnBoard = complexOf.get(nextSt.id) ?? null;
    const atStop = t >= trip.t[2 * j] && t <= trip.t[2 * j + 1];
    const parts = [atStop ? `At ${nextSt.name} now` : `Next: ${nextSt.name} in ${mins(trip.t[2 * j] - t)}`];
    if (j < n - 1) parts.push(`${stationOf(dir.stops[n - 1]).name} in ${mins(trip.t[2 * (n - 1)] - t)}`);
    parts.push(`${n - 1 - j + (atStop ? 0 : 1)} stops left`);
    $("sNext").textContent = parts.join(" · ");
  }
  let camC: [number, number] | null = null;
  let camB = 0;
  let followZoom: number | null = null; // eased towards once when following starts; after that the user's zoom wins
  function followCamera(): void {
    if (!following) { camC = null; return; }
    const pose = railOf.get(following.line)!.poses.find((p) => p.trip.id === following!.trip.id);
    if (!pose) return;
    const ahead = 60; // look a little ahead of the train
    const target = toLngLat(pose.x + Math.cos(pose.ang) * ahead, pose.y + Math.sin(pose.ang) * ahead);
    const want = 90 - (pose.ang * 180) / Math.PI; // train heading points up the screen
    if (!camC || REDUCED) { camC = target; camB = want; }
    else {
      camC = [camC[0] + (target[0] - camC[0]) * 0.12, camC[1] + (target[1] - camC[1]) * 0.12];
      camB += ((((want - camB + 540) % 360) + 360) % 360 - 180) * 0.08;
    }
    const pitchTo = mode === "2d" ? 0 : 65;
    const p = REDUCED ? pitchTo : map.getPitch() + (pitchTo - map.getPitch()) * 0.08;
    let zoom = map.getZoom();
    if (followZoom != null) {
      zoom = REDUCED ? followZoom : zoom + (followZoom - zoom) * 0.08;
      if (Math.abs(followZoom - zoom) < 0.01) followZoom = null;
    }
    map.jumpTo({ center: camC, bearing: camB, pitch: p, zoom });
  }

  // one layer drives the per-frame work for everyone (they share the camera)
  rails[0].onFrame = () => {
    followCamera();
    placeLabels(nextStopOnBoard);
  };

  // ---- station list and help
  const list = $("list"), help = $("help"), listBtn = $("listBtn"), helpBtn = $("helpBtn"), route = $("route"), routeBtn = $("routeBtn");
  const about = $("about"), aboutBtn = $("aboutBtn");
  function showPanel(panel: HTMLElement, btn: HTMLElement, on: boolean): void {
    panel.hidden = !on;
    btn.setAttribute("aria-expanded", String(on));
    if (on) {
      for (const [p, b] of [[list, listBtn], [help, helpBtn], [route, routeBtn], [about, aboutBtn]] as const) if (p !== panel) { p.hidden = true; b.setAttribute("aria-expanded", "false"); }
      if (panel !== about) setParam("about", null);
      if (panel === list) { renderList(); ($("q") as HTMLInputElement).focus({ preventScroll: true }); }
    } else btn.focus({ preventScroll: true });
  }
  function renderList(): void {
    const q = ($("q") as HTMLInputElement).value.trim().toLowerCase();
    const box = $("listItems");
    box.innerHTML = "";
    for (const line of lines) {
      const order = orders.get(line)!.filter((s) => !q || `${s.name} ${s.code} ${s.mr}`.toLowerCase().includes(q));
      if (!order.length) continue;
      const head = document.createElement("li");
      head.className = "line-head";
      head.innerHTML = `${badge(line)} <b>${esc(line.line.name.split(":")[0])}</b> <span>${esc(line.line.name.split(":")[1]?.trim() ?? "")}</span>`;
      box.append(head);
      for (const s of order) {
        const c = complexOf.get(s.id)!;
        const others = c.stations.filter((x) => x.line !== line).map((x) => badge(x.line)).join("");
        const text = departuresFor({ ...c, stations: [{ s, line }] }).map((g) => `→ ${g.headsign}: ${g.deps.length ? g.deps.slice(0, 2).map((x) => wait(x.inSec, x.time)).join(", ") : "service ended"}`).join(" · ");
        const li = document.createElement("li");
        li.style.setProperty("--lc", line.line.color);
        li.innerHTML = `<button type="button" class="${c === selected && line === selLine ? "cur" : ""}"><span class="stop" aria-hidden="true"></span><b>${esc(s.name)} ${others}</b><span class="cd">${s.code}</span><small>${s.mr ? esc(s.mr) + " · " : ""}${esc(text)}</small></button>`;
        li.querySelector("button")!.addEventListener("click", () => { select(c, true, line); if (innerWidth < 600) showPanel(list, listBtn, false); else renderList(); });
        box.append(li);
      }
    }
    if (!box.children.length) box.innerHTML = `<li class="panel-note">No station matches “${esc(q)}”.</li>`;
  }
  $("q").addEventListener("input", renderList);
  listBtn.addEventListener("click", () => showPanel(list, listBtn, list.hidden));
  $("listClose").addEventListener("click", () => showPanel(list, listBtn, false));
  helpBtn.addEventListener("click", () => showPanel(help, helpBtn, help.hidden));
  $("helpClose").addEventListener("click", () => showPanel(help, helpBtn, false));
  $("helpData").innerHTML = lines.map((l) => `${badge(l)} ${esc(l.status)}`).join("<br><br>");

  // ---- route planner
  const router = new Router(lines, complexes);
  const rFrom = $("rFrom") as HTMLInputElement, rTo = $("rTo") as HTMLInputElement;
  $("stationNames").innerHTML = [...complexes].sort((a, b) => a.name.localeCompare(b.name)).map((c) => `<option value="${esc(c.name)}"></option>`).join("");
  const findComplex = (v: string) => {
    const q = v.trim().toLowerCase();
    if (!q) return null;
    return complexes.find((c) => c.name.toLowerCase() === q) ?? complexes.find((c) => c.stations.some((x) => x.s.code.toLowerCase() === q || x.s.mr === v.trim() || x.s.name.toLowerCase() === q))
      ?? complexes.find((c) => c.name.toLowerCase().includes(q)) ?? null;
  };
  let journeys: Journey[] = [];
  let shownRoute = -1;
  let routeLines = new Set<LineData>();
  const nameOf = (s: Station) => complexOf.get(s.id)?.name ?? s.name;
  function legHTML(l: Leg): string {
    if (l.kind === "walk") return `<div class="j-leg j-walk">🚶 Walk ${Math.round((l.arr - l.dep) / 60)} min to ${esc(lines.find((x) => x.stations.includes(l.to))?.line.short ? "Line " + lines.find((x) => x.stations.includes(l.to))!.line.short : "")} at ${esc(nameOf(l.to))}</div>`;
    const stops = l.toIdx - l.fromIdx;
    return `<div class="j-leg">${badge(l.line)}<span>→ ${esc(l.line.directions[String(l.d)].headsign)} <small>· ${esc(l.from.name)} ${hhmm(l.dep)} → ${esc(l.to.name)} ${hhmm(l.arr)} · ${stops} stop${stops === 1 ? "" : "s"}</small></span></div>`;
  }
  function runPlan(): void {
    const a = findComplex(rFrom.value), b = findComplex(rTo.value);
    const msg = $("rMsg"), box = $("rResults");
    box.innerHTML = "";
    clearRoute();
    if (!a || !b) { msg.textContent = !a ? "Choose a starting station from the list." : "Choose a destination from the list."; return; }
    rFrom.value = a.name; rTo.value = b.name;
    if (a === b) { msg.textContent = "That's the same station."; return; }
    journeys = router.plan(a, b, now());
    if (!journeys.length) { msg.textContent = "No route found between these stations on the metro lines shown."; return; }
    msg.textContent = journeys[0].tomorrow ? "No more trains tonight. First options tomorrow morning:" : "";
    journeys.forEach((j, i) => {
      const li = document.createElement("li");
      const mins = Math.round((j.arr - j.dep) / 60);
      const ch = j.changes === 0 ? "direct" : `${j.changes} change${j.changes > 1 ? "s" : ""}`;
      const f = fareFor(j);
      const fare = f ? `<span class="fare" title="Approximate single-journey fare before discounts">≈ ${rupees(f)}</span>` : "";
      const fareNote = f && f.parts.length > 1 ? `<div class="j-fare">${f.parts.map((x) => `${esc(x.op)} ${x.min === x.max ? "₹" + x.min : `₹${x.min}–${x.max}`}`).join(" + ")}${f.tickets > 1 ? " · separate operators" : ""}</div>` : "";
      li.innerHTML = `<button type="button" aria-pressed="false"><div class="j-top"><b>${hhmm(j.dep)} → ${hhmm(j.arr)}</b><span>${mins} min · ${ch} ${fare}</span></div><div class="j-legs">${j.legs.map(legHTML).join("")}</div>${fareNote}</button>`;
      li.querySelector("button")!.addEventListener("click", () => showRoute(i, true));
      box.append(li);
    });
    showRoute(0, true);
  }
  function slice(line: LineData, d: number, a: number, b: number): [number, number][] {
    const dir = line.directions[String(d)], sh = line.shapes[dir.shape];
    const dA = dir.dist[a], dB = dir.dist[b];
    const out: [number, number][] = [];
    const at = (i: number, t: number): [number, number] => [sh.coords[i][0] + (sh.coords[i + 1][0] - sh.coords[i][0]) * t, sh.coords[i][1] + (sh.coords[i + 1][1] - sh.coords[i][1]) * t];
    for (let i = 0; i < sh.cum.length - 1; i++) {
      const c0 = sh.cum[i], c1 = sh.cum[i + 1];
      if (c1 < dA || c0 > dB) continue;
      const len = c1 - c0 || 1;
      if (!out.length) out.push(at(i, Math.max(0, (dA - c0) / len)));
      out.push(at(i, Math.min(1, (dB - c0) / len)));
    }
    return out;
  }
  function showRoute(i: number, fit: boolean): void {
    const j = journeys[i];
    if (!j) return;
    shownRoute = i;
    document.querySelectorAll("#rResults > li > button").forEach((b, k) => b.setAttribute("aria-pressed", String(k === i)));
    routeLines = new Set(j.legs.flatMap((l) => (l.kind === "ride" ? [l.line] : [])));
    routeStops = new Set(j.legs.flatMap((l) => [complexOf.get(l.from.id)!, complexOf.get(l.to.id)!]));
    const features = j.legs.map((l) => l.kind === "ride"
      ? { type: "Feature" as const, properties: { color: l.line.line.color, walk: 0 }, geometry: { type: "LineString" as const, coordinates: slice(l.line, l.d, l.fromIdx, l.toIdx) } }
      : { type: "Feature" as const, properties: { color: "#6b6f76", walk: 1 }, geometry: { type: "LineString" as const, coordinates: [[l.from.lon, l.from.lat], [l.to.lon, l.to.lat]] } });
    (map.getSource("mr-route") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features });
    for (const id of ["mr-lines", "mr-lines-tunnel"]) map.setPaintProperty(id, "line-opacity", 0.25);
    for (const id of ["mr-stations", "mr-trains"]) for (const p of ["circle-opacity", "circle-stroke-opacity"]) map.setPaintProperty(id, p, 0.3);
    if (mode === "3d") rails.forEach((r) => r.setOpacity(routeLines.has(r.data) ? 1 : 0.3));
    $("rClear").hidden = false;
    if (fit) {
      const pts = features.flatMap((f) => f.geometry.coordinates as [number, number][]);
      const b = pts.reduce((bb, p) => bb.extend(p), new maplibregl.LngLatBounds(pts[0], pts[0]));
      // keep the route clear of whatever covers the map: side panels on wide screens, the top panel on phones
      const wide = innerWidth >= 900, phone = innerWidth < 600;
      const panelBottom = route.hidden ? 110 : route.getBoundingClientRect().bottom;
      const padding = phone ? { top: Math.min(innerHeight - 160, panelBottom + 16), bottom: 24, left: 24, right: 24 } : { top: 90, bottom: wide ? 60 : innerHeight * 0.42, left: wide ? 400 : 30, right: wide ? 400 : 30 };
      map.fitBounds(b, { padding, maxZoom: 15, duration: REDUCED ? 0 : 900 });
    }
  }
  function clearRoute(): void {
    if (shownRoute < 0) return;
    shownRoute = -1;
    routeLines = new Set();
    routeStops = new Set();
    (map.getSource("mr-route") as GeoJSONSource | undefined)?.setData(empty);
    for (const id of ["mr-lines", "mr-lines-tunnel"]) map.setPaintProperty(id, "line-opacity", mode === "2d" ? 1 : FADE_BY_ZOOM);
    for (const id of ["mr-stations", "mr-trains"]) for (const p of ["circle-opacity", "circle-stroke-opacity"]) map.setPaintProperty(id, p, mode === "2d" ? 1 : FADE_BY_ZOOM);
    rails.forEach((r) => r.setOpacity(mode === "2d" ? 0 : 1));
    document.querySelectorAll("#rResults > li > button").forEach((b) => b.setAttribute("aria-pressed", "false"));
    $("rClear").hidden = true;
  }
  routeBtn.addEventListener("click", () => {
    rFrom.value = selected.name;
    showPanel(route, routeBtn, true);
    if (innerWidth < 600) card.hidden = true;
    rTo.focus({ preventScroll: true });
  });
  $("routeClose").addEventListener("click", () => { showPanel(route, routeBtn, false); card.hidden = false; });
  $("routeForm").addEventListener("submit", (e) => { e.preventDefault(); runPlan(); });
  rTo.addEventListener("change", () => { if (findComplex(rFrom.value) && findComplex(rTo.value)) runPlan(); });
  $("rSwap").addEventListener("click", () => { [rFrom.value, rTo.value] = [rTo.value, rFrom.value]; if (rFrom.value && rTo.value) runPlan(); });
  $("rClear").addEventListener("click", () => { clearRoute(); $("rResults").innerHTML = ""; $("rMsg").textContent = ""; });


  // ---- links: the URL always says which station (and panel) you're looking at, so it can be bookmarked or sent
  function setParam(k: string, v: string | null): void {
    const u = new URL(location.href);
    if (v == null) u.searchParams.delete(k);
    else u.searchParams.set(k, v);
    if (u.href !== location.href) history.replaceState(null, "", u);
  }

  // ---- short notices
  const toast = $("toast");
  let toastTimer = 0;
  function say(msg: string, ms = 6000): void {
    toast.textContent = msg;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => (toast.hidden = true), ms);
  }

  // ---- nearest station: your location is used on this device only, never sent anywhere
  let hereMarker: maplibregl.Marker | null = null;
  const metres = (a: [number, number], b: [number, number]) => {
    const k = Math.PI / 180;
    return Math.hypot((b[0] - a[0]) * k * Math.cos(((a[1] + b[1]) * k) / 2), (b[1] - a[1]) * k) * 6371000;
  };
  $("nearBtn").addEventListener("click", () => {
    if (!("geolocation" in navigator) || !isSecureContext) { say("Your location isn't available here. Use the Stations list to find a station."); return; }
    say("Finding your location…", 15000);
    navigator.geolocation.getCurrentPosition((pos) => {
      const me: [number, number] = [pos.coords.longitude, pos.coords.latitude];
      let best = complexes[0], bd = Infinity;
      for (const c of complexes) { const d = metres(me, [c.lon, c.lat]); if (d < bd) { bd = d; best = c; } }
      const el = document.createElement("div");
      el.className = "here";
      hereMarker?.remove();
      hereMarker = new maplibregl.Marker({ element: el }).setLngLat(me).addTo(map);
      select(best, bd > 15000, undefined);
      if (bd > 15000) { say(`You seem to be outside the metro area. Nearest station: ${best.name}, ${Math.round(bd / 1000)} km away.`, 9000); return; }
      const walk = bd * 1.3; // streets aren't straight lines
      const dist = walk < 1000 ? `${Math.max(50, Math.round(walk / 50) * 50)} m` : `${(walk / 1000).toFixed(1)} km`;
      say(`Nearest station: ${best.name} · about ${dist} · ${Math.max(1, Math.round(walk / 75))} min walk`, 9000);
      const phone = innerWidth < 600;
      map.fitBounds(new maplibregl.LngLatBounds(me, me).extend([best.lon, best.lat]), {
        padding: { top: 130, bottom: phone ? innerHeight * 0.45 : 80, left: 60, right: innerWidth >= 900 ? 420 : 60 },
        maxZoom: 16.5, duration: REDUCED ? 0 : 1000,
      });
    }, (err) => {
      say(err.code === err.PERMISSION_DENIED
        ? "Location is blocked for this site. Allow it in your browser's site settings, or use the Stations list."
        : "Couldn't get your location. Try again, or use the Stations list.", 8000);
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  });

  // ---- share my train: a link that opens the same scheduled train on someone else's map
  $("sShare").addEventListener("click", async () => {
    if (!following) return;
    const { trip, line } = following;
    const dir = line.directions[String(trip.d)];
    const from = line.stations.find((x) => x.platforms[String(trip.d)]?.id === dir.stops[0])!;
    const u = new URL(location.origin + location.pathname);
    u.searchParams.set("ride", trip.id);
    u.searchParams.set("on", istDate());
    const text = `I'm on the ${hhmm(trip.t[1])} Line ${line.line.short} train from ${from.name} to ${dir.headsign}. ${$("sNext").textContent} (scheduled times, approximate)`;
    try {
      if (navigator.share) { await navigator.share({ title: "My train · Mumbai Rail 3D", text, url: u.toString() }); return; }
      await navigator.clipboard.writeText(`${text}\n${u}`);
      say("Link copied. Paste it into a message.");
    } catch (e) {
      if ((e as Error).name !== "AbortError") say(`Couldn't share automatically. Link: ${u}`, 15000);
    }
  });
  function openSharedRide(id: string): void {
    const hit = lines.flatMap((l) => l.trips.filter((t) => t.id === id).map((t) => ({ t, l })))[0];
    if (!hit) { say("That shared train isn't in this timetable any more.", 8000); return; }
    const on = params.get("on");
    const head = hit.l.directions[String(hit.t.d)].headsign;
    if (tripClock(hit.t, now()) > hit.t.t[hit.t.t.length - 2]) {
      say(`The shared train (${hhmm(hit.t.t[1])} to ${head}) has finished its trip.`, 9000);
      setParam("ride", null); setParam("on", null);
      return;
    }
    startFollow(hit.t, hit.l, true);
    if (on && on !== istDate()) say(`This link was shared on ${on.split("-").reverse().join("/")}. Showing the same scheduled train today.`, 9000);
  }

  // ---- about a station: facts, photos from Wikimedia Commons, links
  type Photo = { src: string; page: string; license: string; licenseUrl: string; author: string; title: string };
  type PhotoData = { stations: Record<string, { wikidata: string; opened: string | null; article: string | null; photos: Photo[] }>; lines: Record<string, { photos: Photo[] }> };
  let photoData: Promise<PhotoData | null> | null = null;
  const loadPhotos = () => (photoData ??= fetch("/data/app/photos.json").then((r) => (r.ok ? r.json() : null)).catch(() => null));
  let slides: Photo[] = [];
  let slideAt = 0;
  const aImg = $("aImg") as HTMLImageElement;
  function showSlide(i: number): void {
    const msg = $("aImgMsg");
    if (!slides.length) {
      aImg.hidden = true;
      msg.hidden = false;
      msg.innerHTML = `No freely licensed photos of this station yet. <a href="https://commons.wikimedia.org/wiki/Special:UploadWizard" target="_blank" rel="noopener">Add one on Wikimedia Commons</a>.`;
      $("aCredit").textContent = "";
      $("aCount").textContent = "";
      ($("aPrev") as HTMLButtonElement).hidden = ($("aNext") as HTMLButtonElement).hidden = true;
      return;
    }
    slideAt = (i + slides.length) % slides.length;
    const p = slides[slideAt];
    msg.hidden = true;
    aImg.hidden = false;
    aImg.src = p.src;
    aImg.alt = p.title;
    ($("aPrev") as HTMLButtonElement).hidden = ($("aNext") as HTMLButtonElement).hidden = slides.length < 2;
    $("aCount").textContent = slides.length > 1 ? `${slideAt + 1} / ${slides.length}` : "";
    const lic = p.licenseUrl ? `<a href="${esc(p.licenseUrl)}" target="_blank" rel="noopener license">${esc(p.license)}</a>` : esc(p.license);
    $("aCredit").innerHTML = `<span>${esc(p.title)}</span><small>Photo: ${esc(p.author)} · ${lic} · <a href="${esc(p.page)}" target="_blank" rel="noopener">Wikimedia Commons</a></small>`;
    if (slides.length > 1) new Image().src = slides[(slideAt + 1) % slides.length].src; // warm the next one
  }
  aImg.addEventListener("error", () => { aImg.hidden = true; const m = $("aImgMsg"); m.hidden = false; m.textContent = navigator.onLine ? "This photo couldn't be loaded." : "Photos need an internet connection."; });
  $("aPrev").addEventListener("click", () => showSlide(slideAt - 1));
  $("aNext").addEventListener("click", () => showSlide(slideAt + 1));
  $("aSlides").addEventListener("keydown", (e) => { if (e.key === "ArrowLeft") { e.stopPropagation(); showSlide(slideAt - 1); } if (e.key === "ArrowRight") { e.stopPropagation(); showSlide(slideAt + 1); } });
  let swipeX: number | null = null;
  $("aSlides").addEventListener("pointerdown", (e) => (swipeX = e.clientX));
  $("aSlides").addEventListener("pointerup", (e) => { if (swipeX != null && Math.abs(e.clientX - swipeX) > 40) showSlide(slideAt + (e.clientX < swipeX ? 1 : -1)); swipeX = null; });

  const lastDeparture = (l: LineData, d: number, k: number) => Math.max(...l.trips.filter((t) => t.d === d).map((t) => t.t[2 * k + 1]));
  const fmtDate = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  async function renderAbout(): Promise<void> {
    const c = selected;
    $("aName").textContent = c.name;
    const names = [...new Set(c.stations.flatMap((x) => [x.s.mr, x.s.hi]).filter(Boolean))].join(" · ");
    $("aSub").innerHTML = `${c.stations.map((x) => badge(x.line)).join("")} ${esc(names)}`;
    const facts: [string, string][] = [];
    for (const { s, line } of c.stations) {
      const lineName = `${badge(line)} ${esc(line.line.name.split(":")[0])}`;
      facts.push(["Line", `${lineName}<br><small>${esc(line.line.name.split(":")[1]?.trim() ?? "")}</small>`]);
      facts.push(["Station type", line.line.form === "tunnel" ? "Underground" : "Elevated"]);
      for (const [d, dir] of Object.entries(line.directions)) {
        const k = dir.stops.indexOf(s.platforms[d]?.id ?? "");
        if (k < 0 || k === dir.stops.length - 1) continue;
        const deps = nextDepartures(line, +d, k, now(), 4);
        const gaps = deps.slice(1).map((x, i) => x.time - deps[i].time).filter((g) => g > 0);
        const every = gaps.length ? `every ~${Math.round(gaps.reduce((a, g) => a + g, 0) / gaps.length / 60)} min now · ` : "";
        facts.push([`→ ${esc(dir.headsign)}`, `${every}first ${hhmm(firstDeparture(line, +d, k))}, last ${hhmm(lastDeparture(line, +d, k))}`]);
      }
      const order = orders.get(line)!;
      const i = order.indexOf(s);
      const dist0 = line.directions["0"].dist;
      const km = (a: number, b: number) => (Math.abs(dist0[b] - dist0[a]) / 1000).toFixed(1);
      const nb = [order[i - 1] && `${esc(order[i - 1].name)} (${km(i - 1, i)} km)`, order[i + 1] && `${esc(order[i + 1].name)} (${km(i, i + 1)} km)`].filter(Boolean).join(" · ");
      if (nb) facts.push(["Next stations", nb]);
    }
    if (c.stations.length > 1) facts.push(["Interchange", `Change between ${c.stations.map((x) => `Line ${esc(x.line.line.short)}`).join(" and ")} here (walk between platforms)`]);
    const data = await loadPhotos();
    if (selected !== c) return; // another station was picked while loading
    const info = c.stations.map((x) => data?.stations[x.s.id]).filter(Boolean);
    const opened = info.map((x) => x!.opened).filter(Boolean).sort()[0];
    if (opened) facts.splice(c.stations.length > 1 ? 0 : 2, 0, ["Opened", fmtDate(opened)]);
    $("aFacts").innerHTML = facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("");
    const seen = new Set<string>();
    slides = [...info.flatMap((x) => x!.photos), ...c.stations.flatMap((x) => data?.lines[x.line.line.id]?.photos ?? [])].filter((p) => !seen.has(p.src) && seen.add(p.src)).slice(0, 8);
    showSlide(0);
    const links: string[] = [];
    const art = info.map((x) => x!.article).find(Boolean);
    if (art) links.push(`<a href="${esc(art)}" target="_blank" rel="noopener">Read more on Wikipedia</a>`);
    links.push(`<a href="https://www.openstreetmap.org/?mlat=${c.lat.toFixed(5)}&mlon=${c.lon.toFixed(5)}#map=18/${c.lat.toFixed(5)}/${c.lon.toFixed(5)}" target="_blank" rel="noopener">Open in OpenStreetMap</a>`);
    $("aLinks").innerHTML = links.join(" · ");
    if (!data) $("aImgMsg").textContent = "Photos couldn't be loaded. Check your connection.";
  }
  function openAbout(): void {
    showPanel(about, aboutBtn, true);
    if (innerWidth < 600) card.hidden = true;
    setParam("about", "1");
    renderAbout();
  }
  function closeAbout(): void {
    showPanel(about, aboutBtn, false);
    card.hidden = false;
    setParam("about", null);
  }
  aboutBtn.addEventListener("click", () => (about.hidden ? openAbout() : closeAbout()));
  $("aboutClose").addEventListener("click", closeAbout);

  // ---- offline notice (the service worker keeps the app, timetables and seen map tiles)
  const offline = $("offline");
  const oldest = lines.map((l) => l.valid[0]).sort()[0];
  const setOffline = () => {
    offline.hidden = navigator.onLine;
    offline.textContent = `Offline · times from the saved timetable (data from ${oldest.slice(6)}/${oldest.slice(4, 6)}/${oldest.slice(0, 4)}). Map areas you haven't opened before may be blank.`;
  };
  addEventListener("online", setOffline);
  addEventListener("offline", setOffline);
  setOffline();

  addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (following) stopFollow();
      else if (!list.hidden) showPanel(list, listBtn, false);
      else if (!help.hidden) showPanel(help, helpBtn, false);
      else if (!route.hidden) showPanel(route, routeBtn, false);
      else if (!about.hidden) closeAbout();
      return;
    }
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === "ArrowRight") step(1);
    if (e.key === "ArrowLeft") step(-1);
  });

  // ---- time-of-day light: sun direction and colour, sky, a colour wash over the map, moving shadows
  const tintEl = $("tint");
  let lastLightKey = "";
  function setTheme(t: Theme): void {
    if (t === theme) return;
    theme = t;
    document.documentElement.dataset.theme = theme;
    applyTheme(map, theme);
    rails.forEach((r) => r.setTheme(theme));
  }
  function applyLight(force = false): void {
    const L = currentLight();
    const sun = lightMode === "auto" ? sunAt(istDate(), now()) : null;
    const key = `${lightMode}|${sun ? Math.round(sun.elevation * 4) : ""}|${sun ? Math.round(sun.azimuth) : ""}`;
    if (!force && key === lastLightKey) return;
    lastLightKey = key;
    setTheme(L.theme);
    rails.forEach((r) => r.setLight(L.dir, L.sunColor, L.sunIntensity, L.skyColor, L.groundColor, L.hemiIntensity));
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(L.tint.slice(i, i + 2), 16));
    tintEl.style.backgroundColor = `rgba(${r},${g},${b},${L.tintAlpha.toFixed(3)})`;
    const [icon, text] = lightMode === "auto" ? [PHASE_ICON[L.phase], PHASE_LABEL[L.phase]] : lightMode === "day" ? ["☀", "Day (fixed)"] : ["☾", "Night (fixed)"];
    $("phase").innerHTML = `<span aria-hidden="true">${icon}</span><span class="ph-text"> ${esc(text)}</span>`;
    $("phase").title = sun ? `Sun ${sun.elevation >= 0 ? `${Math.round(sun.elevation)}° up` : `${Math.round(-sun.elevation)}° below the horizon`}, bearing ${Math.round(sun.azimuth)}°` : "Lighting fixed by you";
    if (!map.getLayer("mr-buildings")) return; // map still loading; applied again once it is
    map.setLight({ anchor: "map", position: [1.15, L.bldAzimuth, L.bldPolar], color: L.bldColor, intensity: L.bldIntensity });
    map.setSky({ "sky-color": L.sky, "horizon-color": L.horizon, "fog-color": L.fog, "sky-horizon-blend": 0.6, "horizon-fog-blend": 0.6, "fog-ground-blend": 0.9 });
    (map.getSource("mr-shadow") as GeoJSONSource | undefined)?.setData({ type: "Feature", properties: {}, geometry: { type: "MultiPolygon", coordinates: rails.flatMap((rl) => { const ring = rl.shadowRingFor(L.dir); return ring ? [[ring]] : []; }) } });
    map.setPaintProperty("mr-shadow", "fill-color", `rgba(30,28,24,${L.shadowAlpha.toFixed(3)})`);
  }
  // the button: the first click flips what you see (day ↔ night), the second flips back, the third returns to Auto
  let manualClicks = 0;
  const themeBtn = $("theme");
  function labelThemeBtn(): void {
    const next = lightMode === "auto" ? (theme === "day" ? "night" : "day") : manualClicks === 1 ? (lightMode === "day" ? "night" : "day") : "auto";
    themeBtn.textContent = lightMode === "auto" ? "◐" : lightMode === "day" ? "☀" : "☾";
    const now = lightMode === "auto" ? "follows the time of day" : `fixed to ${lightMode}`;
    themeBtn.setAttribute("aria-label", `Lighting ${now}. Switch to ${next === "auto" ? "automatic" : next}`);
    themeBtn.title = `Lighting: ${now}`;
  }
  themeBtn.addEventListener("click", () => {
    if (lightMode === "auto") { lightMode = theme === "day" ? "night" : "day"; manualClicks = 1; }
    else if (manualClicks === 1) { lightMode = lightMode === "day" ? "night" : "day"; manualClicks = 2; }
    else { lightMode = "auto"; manualClicks = 0; }
    setParam("theme", lightMode === "auto" ? null : lightMode);
    applyLight(true);
    labelThemeBtn();
  });
  labelThemeBtn();

  // a pinned clock (?t / ?speed, used for testing and screenshots) must never pass for live times
  const simulated = params.has("t") || params.has("speed");
  if (simulated) {
    $("simTime").hidden = false;
    $("simText").textContent = `Simulated time${speed !== 1 ? ` · ${speed}× speed` : ""} · not the live timetable`;
    $("goLive").addEventListener("click", () => { const u = new URL(location.href); u.searchParams.delete("t"); u.searchParams.delete("speed"); location.href = u.toString(); });
    $("clock").classList.add("is-sim");
  }
  // when nothing is running, say so instead of showing an empty map
  const firstTrain = Math.min(...lines.flatMap((l) => l.trips.map((t) => t.t[1])));
  const closedEl = $("closed");
  const updateClosed = () => {
    const running = rails.reduce((a, r) => a + r.activeTrains, 0);
    const t = now();
    const shut = running === 0 && (t >= 23 * 3600 || t < firstTrain);
    closedEl.hidden = !shut;
    if (shut) closedEl.textContent = `Metro closed now · first trains from ${hhmm(firstTrain)}`;
  };

  const tick = () => {
    $("clock").textContent = hhmm(now());
    applyLight();
    labelThemeBtn();
    updateClosed();
    renderCard();
    updateStrip();
    if (!list.hidden) renderList();
  };
  tick();
  setInterval(tick, 1000);

  // opened from a link: a shared train, or a station's About panel
  const ride = params.get("ride");
  if (ride) openSharedRide(ride);
  else if (params.get("about") === "1") openAbout();

  // test hooks for screenshots and acceptance tests
  (window as unknown as { __mr: unknown }).__mr = {
    map, rails, lines, complexes, now, setMode, stopFollow, router,
    plan: (a: string, b: string) => { rFrom.value = a; rTo.value = b; showPanel(route, routeBtn, true); runPlan(); return journeys; },
    select: (code: string) => { const f = findCode(code); if (f) select(complexOf.get(f.s.id)!, true, f.line); },
    follow: (id: string) => { for (const l of lines) { const t = l.trips.find((x) => x.id === id); if (t) return startFollow(t, l); } },
  };
}

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register("/sw.js").catch((e) => console.warn("offline support unavailable", e));
  Promise.all([navigator.serviceWorker.ready, dataLoaded]).then(([reg]) => {
    const own = performance.getEntriesByType("resource").map((r) => r.name).filter((u) => u.startsWith(location.origin));
    // station photos' credits and facts too, so station info works offline (the photos themselves need a connection)
    reg.active?.postMessage({ type: "cache", urls: [...new Set([...own, location.origin + "/", location.origin + "/data/app/photos.json"])] });
  });
}

boot().catch((e) => {
  $("boot").textContent = `Couldn't load the map: ${e instanceof Error ? e.message : e}. Check your connection and reload.`;
});
