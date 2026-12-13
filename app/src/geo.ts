import maplibregl from "maplibre-gl";

/** Local metric frame: x = east, y = north, z = up, in metres from ORIGIN. */
export const ORIGIN: [number, number] = [72.865, 19.11];
export const origin = maplibregl.MercatorCoordinate.fromLngLat(ORIGIN, 0);
export const MPU = origin.meterInMercatorCoordinateUnits(); // mercator units per metre

export type P2 = [number, number];

export function toLocal(lon: number, lat: number): P2 {
  const m = maplibregl.MercatorCoordinate.fromLngLat([lon, lat], 0);
  return [(m.x - origin.x) / MPU, -(m.y - origin.y) / MPU];
}

export function toLngLat(x: number, y: number): P2 {
  const ll = new maplibregl.MercatorCoordinate(origin.x + x * MPU, origin.y - y * MPU, 0).toLngLat();
  return [ll.lng, ll.lat];
}

/** A polyline with arc-length lookup. */
export class Path {
  readonly pts: P2[];
  readonly cum: number[];
  readonly total: number;

  constructor(pts: P2[]) {
    this.pts = pts;
    this.cum = [0];
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    this.total = this.cum[this.cum.length - 1];
  }

  /** Point, heading (radians, from +x) and left normal at distance d. */
  at(d: number): { x: number; y: number; ang: number; nx: number; ny: number } {
    const c = this.cum;
    d = Math.max(0, Math.min(this.total, d));
    let lo = 0;
    let hi = c.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (c[mid] <= d) lo = mid;
      else hi = mid;
    }
    const a = this.pts[lo];
    const b = this.pts[hi];
    const seg = c[hi] - c[lo] || 1e-9;
    const t = (d - c[lo]) / seg;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1e-9;
    return { x: a[0] + dx * t, y: a[1] + dy * t, ang: Math.atan2(dy, dx), nx: -dy / len, ny: dx / len };
  }

  resample(step: number, from = 0, to = this.total): Path {
    const out: P2[] = [];
    for (let d = from; d < to; d += step) {
      const p = this.at(d);
      out.push([p.x, p.y]);
    }
    const e = this.at(to);
    out.push([e.x, e.y]);
    return new Path(out);
  }

  /** Distance along the path of the point nearest (x, y). */
  nearest(x: number, y: number): { d: number; off: number } {
    let best = { d: 0, off: Infinity };
    for (let i = 0; i < this.pts.length - 1; i++) {
      const a = this.pts[i];
      const b = this.pts[i + 1];
      const vx = b[0] - a[0];
      const vy = b[1] - a[1];
      const l2 = vx * vx + vy * vy || 1e-9;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (y - a[1]) * vy) / l2));
      const off = Math.hypot(x - (a[0] + vx * t), y - (a[1] + vy * t));
      if (off < best.off) best = { d: this.cum[i] + t * (this.cum[i + 1] - this.cum[i]), off };
    }
    return best;
  }
}
