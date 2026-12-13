import type { LineData, Trip } from "./data";

const DAY = 86400;
/** How long a train is shown waiting at its first stop before departing. */
const PRE_DEPART = 120;
/** How long it stays at the terminus after arriving. */
const POST_ARRIVE = 45;

/** Seconds since midnight in India Standard Time. */
export function istSeconds(date = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return (get("hour") % 24) * 3600 + get("minute") * 60 + get("second") + date.getMilliseconds() / 1000;
}

/** Accelerate, cruise, brake: maps time fraction u to distance fraction. */
function profile(u: number, a = 0.22): number {
  const v = 1 / (1 - a); // peak speed so the area under the curve is 1
  if (u <= a) return (v * u * u) / (2 * a);
  if (u >= 1 - a) {
    const w = 1 - u;
    return 1 - (v * w * w) / (2 * a);
  }
  return v * (a / 2 + (u - a));
}

export interface TrainState { trip: Trip; dist: number; dwelling: boolean; stopIndex: number }

/** Every train that should be on the line at time `now` (IST seconds), with its distance along its direction's shape. */
export function trainsAt(data: LineData, now: number): TrainState[] {
  const out: TrainState[] = [];
  for (const trip of data.trips) {
    const t = trip.t;
    const dist = data.directions[String(trip.d)].dist;
    // a trip timed after midnight belongs to the previous service day
    for (const clock of [now, now + DAY]) {
      if (clock < t[1] - PRE_DEPART || clock > t[t.length - 2] + POST_ARRIVE) continue;
      const n = dist.length;
      if (clock <= t[1]) { out.push({ trip, dist: dist[0], dwelling: true, stopIndex: 0 }); break; }
      if (clock >= t[2 * (n - 1)]) { out.push({ trip, dist: dist[n - 1], dwelling: true, stopIndex: n - 1 }); break; }
      for (let i = 0; i < n - 1; i++) {
        const dep = t[2 * i + 1];
        const arr = t[2 * (i + 1)];
        if (clock >= t[2 * i] && clock <= dep) { out.push({ trip, dist: dist[i], dwelling: true, stopIndex: i }); break; }
        if (clock > dep && clock < arr) {
          const f = profile((clock - dep) / (arr - dep));
          out.push({ trip, dist: dist[i] + f * (dist[i + 1] - dist[i]), dwelling: false, stopIndex: i });
          break;
        }
      }
      break;
    }
  }
  return out;
}

export interface Departure { inSec: number; atPlatform: boolean; time: number; trip: Trip }

/** Next departures from one platform (direction d, stop index k). */
export function nextDepartures(data: LineData, d: number, k: number, now: number, count = 3): Departure[] {
  const res: Departure[] = [];
  for (const shift of [0, DAY]) {
    for (const trip of data.trips) {
      if (trip.d !== d) continue;
      const dep = trip.t[2 * k + 1] - shift; // shift: trips timed 24:xx belong to "yesterday"
      const arr = trip.t[2 * k] - shift;
      const inSec = dep - now;
      if (inSec < -5) continue;
      if (inSec > 6 * 3600) continue;
      res.push({ inSec, atPlatform: now >= arr && now <= dep, time: dep, trip });
    }
  }
  res.sort((a, b) => a.inSec - b.inSec);
  return res.slice(0, count);
}

/** First departure of the next day, for when service has ended. */
export function firstDeparture(data: LineData, d: number, k: number): number {
  return Math.min(...data.trips.filter((t) => t.d === d).map((t) => t.t[2 * k + 1]));
}

/** The trip's own clock for "now": trips timed after midnight (24:xx) belong to the previous service day. */
export function tripClock(trip: Trip, now: number): number {
  return now < trip.t[1] - 43200 ? now + 86400 : now;
}
