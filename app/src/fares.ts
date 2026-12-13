import type { LineData } from "./data";
import type { Journey } from "./router";

/**
 * Approximate single-journey fares (before passes, card discounts and concessions). Researched 14 Dec 2026:
 * - Lines 2A/7/9 (MMMOCL) and Line 3 (MMRC) charge by distance in the same bands: MMMOCL FAQ (mmmocl.co.in/faq,
 *   marked "proposed", undated); Free Press Journal 18 Sep 2025 (Line 3 Aarey–Cuffe Parade ₹60).
 * - Within MMMOCL, 2A + 7 are charged as one fare on total distance (launch maximum ₹60 = Andheri W–Gundavali via
 *   Dahisar, FPJ 18 Jan 2023), but the newer Line 9 section is charged on its own (Gundavali–Kashigaon ₹50, FPJ
 *   7 Apr 2026). Inferred, not a published rule.
 * - Line 1 (MMOPL) sets fares per station pair (₹10–₹40); no official table is published, so short trips are
 *   shown as a range. ₹40 above 8 km: FPJ 7 Nov 2025.
 * - Different operators = separate fares, added together.
 */
const BANDS: [number, number][] = [[3, 10], [12, 20], [18, 30], [24, 40], [30, 50], [36, 60], [42, 70], [Infinity, 80]];
const band = (km: number) => BANDS.find(([max]) => km <= max)![1];

type Operator = "MMOPL" | "MMMOCL" | "MMRC";
const OPERATOR: Record<string, Operator> = { L1: "MMOPL", L2A: "MMMOCL", L7: "MMMOCL", L3: "MMRC" };
export const OPERATOR_NAME: Record<Operator, string> = { MMOPL: "Line 1", MMMOCL: "Lines 2A/7", MMRC: "Line 3" };
/** Line 7's data runs on through Line 9 from Dahisar East; that part is fared separately. */
const LINE9_FROM = { line: "L7", code: "DAE" };

export interface Fare { min: number; max: number; /** how many different operators */ tickets: number; parts: { op: string; min: number; max: number }[] }

function line9Start(line: LineData, d: number): number | null {
  if (line.line.id !== LINE9_FROM.line) return null;
  const dir = line.directions[String(d)];
  const st = line.stations.find((s) => s.code === LINE9_FROM.code);
  const k = st ? dir.stops.indexOf(st.platforms[String(d)]?.id ?? "") : -1;
  return k >= 0 ? dir.dist[k] : null;
}

/** Fare for a planned journey, or null if it has no train legs. */
export function fareFor(j: Journey): Fare | null {
  // one fare per unbroken stretch on one operator (legs joined by an interchange walk count as one stretch);
  // Line 9 is fared on its own. Distances in metres.
  const groups: { key: string; m: number }[] = [];
  for (const l of j.legs) {
    if (l.kind !== "ride") continue;
    const op = OPERATOR[l.line.line.id];
    if (!op) continue;
    const dir = l.line.directions[String(l.d)];
    const a = dir.dist[l.fromIdx], b = dir.dist[l.toIdx];
    const lo = Math.min(a, b), hi = Math.max(a, b);
    const s9 = line9Start(l.line, l.d);
    const parts: [string, number][] = [];
    if (s9 == null) parts.push([op, hi - lo]);
    else {
      // Line 9 is the part of the line on the far side of Dahisar East from Gundavali: after it when this direction
      // starts at Gundavali, before it when it starts at Kashigaon
      const first = l.line.stations.find((s) => s.platforms[String(l.d)]?.id === dir.stops[0]);
      const dirToward9 = first?.code === "GUN";
      const in9 = dirToward9 ? Math.max(0, hi - Math.max(lo, s9)) : Math.max(0, Math.min(hi, s9) - lo);
      parts.push([op, hi - lo - in9]);
      if (in9 > 0) parts.push(["L9", in9]);
    }
    for (const [k, m] of parts) {
      if (m <= 0) continue;
      const last = groups[groups.length - 1];
      if (last && last.key === k) last.m += m;
      else groups.push({ key: k, m });
    }
  }
  if (!groups.length) return null;
  const out: Fare = { min: 0, max: 0, tickets: new Set(groups.map((g) => (g.key === "L9" ? "MMMOCL" : g.key))).size, parts: [] };
  for (const { key: k, m } of groups) {
    const d = m / 1000;
    let min: number, max: number;
    if (k === "MMOPL") [min, max] = d > 8 ? [40, 40] : [10, 30];
    else min = max = band(d);
    out.min += min;
    out.max += max;
    out.parts.push({ op: k === "L9" ? "Line 9" : OPERATOR_NAME[k as Operator], min, max });
  }
  return out;
}

export const rupees = (f: Fare) => (f.min === f.max ? `₹${f.min}` : `₹${f.min}–${f.max}`);
