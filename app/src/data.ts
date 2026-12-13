export interface Platform { id: string; dist: number }
export interface Station { id: string; code: string; name: string; mr: string; hi: string; lon: number; lat: number; platforms: Record<string, Platform> }
export interface Direction { shape: string; headsign: string; stops: string[]; dist: number[] }
/** t = [arr0, dep0, arr1, dep1, ...] in seconds after midnight of the service day (may exceed 86400). */
export interface Trip { id: string; d: number; t: number[] }
export interface LineData {
  line: { id: string; short: string; name: string; color: string; textColor: string; form: "elevated" | "tunnel"; deck: number };
  status: string;
  sources: string[];
  valid: [string, string];
  version: string;
  shapes: Record<string, { coords: [number, number][]; cum: number[] }>;
  directions: Record<string, Direction>;
  stations: Station[];
  trips: Trip[];
}

export async function loadLine(file: string): Promise<LineData> {
  const r = await fetch(`/data/app/${file}`);
  if (!r.ok) throw new Error(`Could not load ${file} (${r.status})`);
  return r.json();
}

/** Every line listed in the index, in display order. */
export async function loadAllLines(): Promise<LineData[]> {
  const r = await fetch("/data/app/lines.json");
  if (!r.ok) throw new Error(`Could not load the line index (${r.status})`);
  const index: { file: string }[] = await r.json();
  return Promise.all(index.map((x) => loadLine(x.file)));
}

/** Stations on different lines within a short walk of each other: one interchange. */
export interface Complex { id: string; name: string; stations: { s: Station; line: LineData }[]; lon: number; lat: number }

export function buildComplexes(lines: LineData[], walk = 350): Complex[] {
  const all = lines.flatMap((line) => line.stations.map((s) => ({ s, line })));
  const R = 6371008.8, rad = Math.PI / 180;
  const dist = (a: Station, b: Station) => {
    const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad), y = (b.lat - a.lat) * rad;
    return Math.hypot(x, y) * R;
  };
  const parent = all.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < all.length; i++)
    for (let j = i + 1; j < all.length; j++)
      if (all[i].line !== all[j].line && dist(all[i].s, all[j].s) < walk) parent[find(j)] = find(i);
  const groups = new Map<number, typeof all>();
  all.forEach((x, i) => { const r = find(i); groups.set(r, [...(groups.get(r) ?? []), x]); });
  return [...groups.values()].map((g) => {
    const names = [...new Set(g.map((x) => x.s.name))];
    return { id: g[0].s.id, name: names.join(" / "), stations: g, lon: g.reduce((a, x) => a + x.s.lon, 0) / g.length, lat: g.reduce((a, x) => a + x.s.lat, 0) / g.length };
  });
}
