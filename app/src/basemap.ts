import type { Map as MLMap, StyleSpecification, LayerSpecification } from "maplibre-gl";

export type Theme = "day" | "night";

const PALETTE = {
  day: { land: "#F4F4F1", land2: "#EEEDE8", water: "#CFE3F2", park: "#E3EEDC", road: "#FFFFFF", casing: "#E2E2DE", rail: "#CFCCC4", label: "#8A8A85", halo: "#F4F4F1", bld: "#EEEDE9", shadow: "rgba(40,40,35,0.22)" },
  night: { land: "#0E1116", land2: "#12161C", water: "#0B1A2A", park: "#111A15", road: "#1C222B", casing: "#161B22", rail: "#2A303A", label: "#6B7480", halo: "#0E1116", bld: "#161B22", shadow: "rgba(0,0,0,0.35)" },
};

export const STYLE_URL = "https://tiles.openfreemap.org/styles/positron";

type Role = "background" | "water" | "park" | "land2" | "road" | "casing" | "rail" | "label" | "hide" | "keep";

function role(l: LayerSpecification): Role {
  const id = l.id.toLowerCase();
  const src = (l as { "source-layer"?: string })["source-layer"] ?? "";
  if (l.type === "background") return "background";
  if (src === "building") return "hide"; // replaced by our 3D buildings
  if (src === "boundary" || src === "poi" || src === "aerodrome_label" || src === "mountain_peak" || src === "housenumber") return "hide";
  if (l.type === "symbol") {
    if (/rail|station|transit|subway/.test(id)) return "hide"; // our station pills only
    return "label";
  }
  if (src === "water" || src === "waterway") return "water";
  if (src === "park" || (src === "landcover" && /wood|grass|park|forest/.test(id))) return "park";
  if (src === "landuse" || src === "landcover" || src === "aeroway") return "land2";
  if (src === "transportation") {
    if (/rail|transit|subway/.test(id)) return "rail";
    if (/casing/.test(id)) return "casing";
    return "road";
  }
  return "keep";
}

function paintFor(l: LayerSpecification, theme: Theme): Record<string, unknown> | null {
  const c = PALETTE[theme];
  switch (role(l)) {
    case "background": return { "background-color": c.land };
    case "water": return l.type === "fill" ? { "fill-color": c.water } : l.type === "line" ? { "line-color": c.water } : null;
    case "park": return l.type === "fill" ? { "fill-color": c.park, "fill-opacity": 1 } : null;
    case "land2": return l.type === "fill" ? { "fill-color": c.land2 } : l.type === "line" ? { "line-color": c.land2 } : null;
    case "road": return l.type === "line" ? { "line-color": c.road } : l.type === "fill" ? { "fill-color": c.road } : null;
    case "casing": return l.type === "line" ? { "line-color": c.casing } : null;
    case "rail": return l.type === "line" ? { "line-color": c.rail } : null;
    case "label": return { "text-color": c.label, "text-halo-color": c.halo, "text-halo-width": 1.2 };
    default: return null;
  }
}

/** Recolour the downloaded style for a theme and hide what competes with our own layers. */
export function themedStyle(style: StyleSpecification, theme: Theme): StyleSpecification {
  const s = structuredClone(style);
  s.layers = s.layers.map((l) => {
    const r = role(l);
    if (r === "hide") return { ...l, layout: { ...(l.layout ?? {}), visibility: "none" } } as LayerSpecification;
    const p = paintFor(l, theme);
    return p ? ({ ...l, paint: { ...(l.paint ?? {}), ...p } } as LayerSpecification) : l;
  });
  return s;
}

/** Switch theme on a live map without reloading the style (keeps our custom layers). */
export function applyTheme(map: MLMap, theme: Theme): void {
  for (const l of map.getStyle().layers) {
    if (l.id.startsWith("mr-")) continue;
    const p = paintFor(l, theme);
    if (p) for (const [k, v] of Object.entries(p)) map.setPaintProperty(l.id, k, v);
  }
  if (map.getLayer("mr-buildings")) map.setPaintProperty("mr-buildings", "fill-extrusion-color", PALETTE[theme].bld);
  if (map.getLayer("mr-shadow")) map.setPaintProperty("mr-shadow", "fill-color", PALETTE[theme].shadow);
}

export function addBuildings(map: MLMap, theme: Theme): void {
  const firstSymbol = map.getStyle().layers.find((l) => l.type === "symbol")?.id;
  const source = Object.keys(map.getStyle().sources).find((k) => k === "openmaptiles") ?? Object.keys(map.getStyle().sources)[0];
  map.addLayer({
    id: "mr-buildings",
    type: "fill-extrusion",
    source,
    "source-layer": "building",
    minzoom: 13.5,
    paint: {
      "fill-extrusion-color": PALETTE[theme].bld,
      "fill-extrusion-height": ["coalesce", ["get", "render_height"], 12],
      "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
      "fill-extrusion-opacity": 0.78,
      "fill-extrusion-vertical-gradient": true,
    },
  }, firstSymbol);
}

/** Ground shadows of every elevated line, as one layer. */
export function addShadow(map: MLMap, theme: Theme, rings: [number, number][][]): void {
  map.addSource("mr-shadow", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "MultiPolygon", coordinates: rings.map((r) => [r]) } } });
  const below = map.getLayer("mr-buildings") ? "mr-buildings" : undefined;
  map.addLayer({ id: "mr-shadow", type: "fill", source: "mr-shadow", paint: { "fill-color": PALETTE[theme].shadow, "fill-antialias": true } }, below);
}
