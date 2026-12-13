import type { Complex, LineData, Station, Trip } from "./data";

/**
 * Journey planner using the Connection Scan Algorithm: every timetabled hop between two
 * consecutive stops is a "connection", sorted by departure time, and one forward scan finds the
 * earliest arrival. Changing lines at an interchange costs a walk based on the distance between
 * the two stations.
 */

const DAY = 86400;

export interface RideLeg { kind: "ride"; line: LineData; trip: Trip; d: number; from: Station; to: Station; fromIdx: number; toIdx: number; dep: number; arr: number }
export interface WalkLeg { kind: "walk"; from: Station; to: Station; dep: number; arr: number }
export type Leg = RideLeg | WalkLeg;
export interface Journey { legs: Leg[]; dep: number; arr: number; changes: number; tomorrow: boolean }

interface Conn { dep: number; arr: number; from: string; to: string; key: string; trip: Trip; line: LineData; i: number }
type Ptr = { kind: "ride"; board: Conn; alight: Conn } | { kind: "walk"; from: string; dur: number; at: number };

/** Walking time between two stations of an interchange: distance at 1.1 m/s plus 2 minutes for stairs and gates. */
export function walkSeconds(a: Station, b: Station): number {
  const rad = Math.PI / 180;
  const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  const metres = Math.hypot(x, y) * 6371008.8;
  return Math.max(180, Math.round((metres / 1.1 + 120) / 30) * 30);
}

export class Router {
  private conns: Conn[] = [];
  private transfers = new Map<string, { to: string; dur: number }[]>();
  private byId = new Map<string, { s: Station; line: LineData }>();

  constructor(lines: LineData[], complexes: Complex[]) {
    for (const line of lines) {
      for (const s of line.stations) this.byId.set(s.id, { s, line });
      const stationOfPlatform = new Map<string, string>();
      for (const s of line.stations) for (const p of Object.values(s.platforms)) stationOfPlatform.set(p.id, s.id);
      for (const trip of line.trips) {
        const stops = line.directions[String(trip.d)].stops;
        for (let i = 0; i < stops.length - 1; i++) {
          const c = { dep: trip.t[2 * i + 1], arr: trip.t[2 * (i + 1)], from: stationOfPlatform.get(stops[i])!, to: stationOfPlatform.get(stops[i + 1])!, key: trip.id, trip, line, i };
          this.conns.push(c);
          // trips timed after midnight (24:xx) also run in the small hours of "today"
          if (c.dep >= DAY) this.conns.push({ ...c, dep: c.dep - DAY, arr: c.arr - DAY, key: trip.id + "~" });
        }
      }
    }
    this.conns.sort((a, b) => a.dep - b.dep);
    for (const c of complexes) {
      for (const a of c.stations) for (const b of c.stations) {
        if (a === b) continue;
        const list = this.transfers.get(a.s.id) ?? [];
        list.push({ to: b.s.id, dur: walkSeconds(a.s, b.s) });
        this.transfers.set(a.s.id, list);
      }
    }
  }

  get connectionCount(): number { return this.conns.length; }

  /** Earliest arrival from any station of `from` to any station of `to`, leaving at or after `t`. */
  earliest(from: Complex, to: Complex, t: number): Journey | null {
    const best = new Map<string, number>();
    const ptr = new Map<string, Ptr>();
    const boarded = new Map<string, Conn>();
    const targets = new Set(to.stations.map((x) => x.s.id));
    for (const { s } of from.stations) best.set(s.id, t); // you can start from any line at the interchange
    const bestTarget = () => Math.min(...[...targets].map((id) => best.get(id) ?? Infinity));
    let lo = 0, hi = this.conns.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.conns[m].dep < t) lo = m + 1; else hi = m; }
    let target = Infinity;
    for (let i = lo; i < this.conns.length; i++) {
      const c = this.conns[i];
      if (c.dep > target) break; // nothing later can arrive sooner
      const on = boarded.get(c.key);
      if (!on && (best.get(c.from) ?? Infinity) > c.dep) continue;
      const board = on ?? c;
      if (!on) boarded.set(c.key, c);
      if (c.arr < (best.get(c.to) ?? Infinity)) {
        best.set(c.to, c.arr);
        ptr.set(c.to, { kind: "ride", board, alight: c });
        for (const tr of this.transfers.get(c.to) ?? []) {
          if (c.arr + tr.dur < (best.get(tr.to) ?? Infinity)) { best.set(tr.to, c.arr + tr.dur); ptr.set(tr.to, { kind: "walk", from: c.to, dur: tr.dur, at: c.arr }); }
        }
        if (targets.has(c.to)) target = bestTarget();
      }
    }
    if (target === Infinity) return null;
    const end = [...targets].sort((a, b) => (best.get(a) ?? Infinity) - (best.get(b) ?? Infinity))[0];
    return this.rebuild(from, end, ptr);
  }

  private rebuild(from: Complex, end: string, ptr: Map<string, Ptr>): Journey | null {
    void from;
    const legs: Leg[] = [];
    let at = end;
    for (let guard = 0; ptr.has(at); guard++) {
      if (guard > 50) return null;
      const p = ptr.get(at)!;
      if (p.kind === "ride") {
        const line = p.board.line;
        legs.unshift({ kind: "ride", line, trip: p.board.trip, d: p.board.trip.d, from: this.byId.get(p.board.from)!.s, to: this.byId.get(p.alight.to)!.s, fromIdx: p.board.i, toIdx: p.alight.i + 1, dep: p.board.dep, arr: p.alight.arr });
        at = p.board.from;
      } else {
        legs.unshift({ kind: "walk", from: this.byId.get(p.from)!.s, to: this.byId.get(at)!.s, dep: p.at, arr: p.at + p.dur });
        at = p.from;
      }
    }
    // a walk at the very start or end isn't part of the trip (you're already at the interchange)
    while (legs[0]?.kind === "walk") legs.shift();
    while (legs[legs.length - 1]?.kind === "walk") legs.pop();
    const rides = legs.filter((l): l is RideLeg => l.kind === "ride");
    if (!rides.length) return null;
    return { legs, dep: rides[0].dep, arr: rides[rides.length - 1].arr, changes: rides.length - 1, tomorrow: false };
  }

  /** Up to `count` options: the earliest arrival now, then the next departures after it. */
  plan(from: Complex, to: Complex, t: number, count = 3): Journey[] {
    if (from === to) return [];
    const out: Journey[] = [];
    let when = t;
    let tomorrow = false;
    for (let guard = 0; out.length < count && guard < count * 4; guard++) {
      let j = this.earliest(from, to, when);
      if (!j && !out.length && !tomorrow) {
        // after the last train: first options tomorrow morning
        tomorrow = true;
        when = 4 * 3600;
        j = this.earliest(from, to, when);
      }
      if (!j) break;
      j.tomorrow = tomorrow;
      const first = j.legs.find((l): l is RideLeg => l.kind === "ride")!;
      // leaving later but arriving at the same time is strictly better: replace, don't add
      const last = out[out.length - 1];
      if (last && last.arr === j.arr) out[out.length - 1] = j;
      else if (!out.some((o) => o.dep === j!.dep && o.arr === j!.arr)) out.push(j);
      when = first.dep + 1;
    }
    return out;
  }
}
