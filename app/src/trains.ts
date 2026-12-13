import * as THREE from "three";

/**
 * Per-line rolling stock, built in code (no third-party models). Sizes follow published figures where they exist;
 * shapes and colours are simplified from public photos. No operator logos or artwork.
 *  - Line 1: CRRC Nanjing Puzhen, 4 cars, stainless silver, blue lower front. Car lengths not published (approx.).
 *  - Lines 2A/7: BEML, 6 cars (DMC 21.05 m, MC/TC 20.8 m from BEML's catalogue), 3.2 m wide, ~3.96 m tall;
 *    one shared fleet: royal blue, white band, yellow lines, yellow windscreen outline.
 *  - Line 3: Alstom Metropolis, 8 cars, 3.2 m wide, ~177-180 m per train; warm grey, aqua roof band, aqua nose.
 */
export interface Livery {
  body: number;
  roof: number;
  glass: number;
  under: number;
  /** Horizontal bands along the sides, heights above rail top (m). */
  bands: { z0: number; z1: number; color: number }[];
  /** Front below the windscreen. */
  nose: number;
  /** Front above the windscreen. */
  noseUpper: number;
  /** Outline round the windscreen, if any. */
  frame?: number;
  /** A coloured panel on the cab sides just behind the nose. */
  cabPanel?: { len: number; color: number };
}

export interface TrainSpec {
  cars: number;
  cabLen: number;
  midLen: number;
  gap: number;
  width: number;
  /** Roof height above rail top. */
  height: number;
  /** Body bottom above rail top. */
  floor: number;
  noseLen: number;
  /** How far the top of the windscreen leans back (m). */
  slope: number;
  /** How far the nose corners are rounded back in plan (m). */
  round: number;
  /** Lower front undercut (m). */
  chin: number;
  /** Windscreen: bottom/top heights and half-width as a share of the body half-width. */
  screen: { z0: number; z1: number; u: number };
  /** Side windows: bottom/top heights. */
  win: { z0: number; z1: number };
  doors: number;
  livery: Livery;
}

export const TRAIN_SPECS: Record<string, TrainSpec> = {
  L1: {
    cars: 4, cabLen: 23.0, midLen: 22.0, gap: 0.7, width: 3.2, height: 3.8, floor: 0.95,
    noseLen: 2.3, slope: 1.3, round: 0.75, chin: 0.3,
    screen: { z0: 1.8, z1: 3.45, u: 0.8 }, win: { z0: 1.95, z1: 2.95 }, doors: 4,
    livery: { body: 0xc6cacf, roof: 0xaeb3b9, glass: 0x15191e, under: 0x2b2e33, bands: [], nose: 0x1f6fdc, noseUpper: 0xc6cacf, frame: 0x1b1e22 },
  },
  L2A: {
    cars: 6, cabLen: 21.05, midLen: 20.8, gap: 0.7, width: 3.2, height: 3.9, floor: 0.95,
    noseLen: 1.5, slope: 0.7, round: 0.45, chin: 0.12,
    screen: { z0: 1.85, z1: 3.25, u: 0.78 }, win: { z0: 1.95, z1: 2.95 }, doors: 4,
    livery: {
      body: 0x23409a, roof: 0xb4b9c0, glass: 0x15191e, under: 0x2b2e33, nose: 0x23409a, noseUpper: 0x23409a, frame: 0xf2c21b,
      bands: [{ z0: 1.0, z1: 1.14, color: 0xf2c21b }, { z0: 1.14, z1: 1.8, color: 0xf4f5f7 }, { z0: 3.2, z1: 3.34, color: 0xf2c21b }],
    },
  },
  L3: {
    cars: 8, cabLen: 22.3, midLen: 21.8, gap: 0.7, width: 3.2, height: 3.9, floor: 0.95,
    noseLen: 2.8, slope: 1.6, round: 0.9, chin: 0.35,
    screen: { z0: 1.7, z1: 3.45, u: 0.84 }, win: { z0: 1.9, z1: 2.9 }, doors: 4,
    livery: {
      body: 0x8e877c, roof: 0xa3a8ad, glass: 0x15191e, under: 0x2b2e33, nose: 0x18b2b6, noseUpper: 0x18b2b6,
      bands: [{ z0: 3.0, z1: 3.9, color: 0x18b2b6 }], cabPanel: { len: 3.2, color: 0xd8c3a1 },
    },
  },
};
TRAIN_SPECS.L7 = TRAIN_SPECS.L2A;

export function trainLength(s: TrainSpec): number {
  return 2 * s.cabLen + (s.cars - 2) * s.midLen + (s.cars - 1) * s.gap;
}
/** Distance from the train's head to the centre of each car. */
export function carOffsets(s: TrainSpec): number[] {
  const out: number[] = [];
  let d = 0;
  for (let j = 0; j < s.cars; j++) {
    const len = j === 0 || j === s.cars - 1 ? s.cabLen : s.midLen;
    out.push(d + len / 2);
    d += len + s.gap;
  }
  return out;
}

type V3 = [number, number, number];
const GLOW_WINDOW = 1;
const GLOW_LAMP = 2;

/** Collects flat-shaded triangles with a colour and a glow flag per vertex. */
class Builder {
  pos: number[] = [];
  col: number[] = [];
  glow: number[] = [];
  private c = new THREE.Color();
  tri(a: V3, b: V3, c: V3, hex: number, g = 0): void {
    this.c.setHex(hex); // to linear, like material colours
    for (const v of [a, b, c]) {
      this.pos.push(v[0], v[1], v[2]);
      this.col.push(this.c.r, this.c.g, this.c.b);
      this.glow.push(g);
    }
  }
  quad(a: V3, b: V3, c: V3, d: V3, hex: number, g = 0): void {
    this.tri(a, b, c, hex, g);
    this.tri(a, c, d, hex, g);
  }
  /** A rectangle on a car side (y = const), x0..x1 by z0..z1. */
  side(y: number, x0: number, x1: number, z0: number, z1: number, hex: number, g = 0): void {
    this.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], hex, g);
  }
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, hex: number, g = 0): void {
    const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], hex, g);
    this.quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], hex, g);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], hex, g);
    this.quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], hex, g);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], hex, g);
    this.quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0], hex, g);
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute("glow", new THREE.Float32BufferAttribute(this.glow, 1));
    g.computeVertexNormals(); // non-indexed, so each triangle keeps its own flat normal
    return g;
  }
}

export interface CarGeometries { lead: THREE.BufferGeometry; trail: THREE.BufferGeometry; mid: THREE.BufferGeometry }

/** Car geometry in car-local metres: x along the car (+x = front), y across, z up from the rail top. */
export function buildCars(s: TrainSpec): CarGeometries {
  return { lead: buildCar(s, "lead"), trail: buildCar(s, "trail"), mid: buildCar(s, "mid") };
}

function buildCar(s: TrainSpec, kind: "lead" | "trail" | "mid"): THREE.BufferGeometry {
  const b = new Builder();
  const L = kind === "mid" ? s.midLen : s.cabLen;
  const W = s.width / 2;
  const H = s.height;
  const zb = s.floor;
  const lv = s.livery;
  const cab = kind !== "mid";
  const xRear = -L / 2;
  const x0 = cab ? L / 2 - s.noseLen : L / 2; // where the nose starts

  // cross-section: half-width at each height (rounded skirt and roof corners)
  const knots: [number, number][] = [[zb, W - 0.12], [zb + 0.2, W], [H - 0.45, W], [H - 0.2, W - 0.12], [H - 0.05, W - 0.4], [H, W - 0.8]];
  const hw = (z: number): number => {
    for (let i = 1; i < knots.length; i++) if (z <= knots[i][0]) { const [za, wa] = knots[i - 1], [zc, wc] = knots[i]; return wa + ((z - za) / (zc - za)) * (wc - wa); }
    return knots[knots.length - 1][1];
  };
  const fw = 0.1; // windscreen outline width
  const zs = new Set<number>([zb, zb + 0.2, H - 0.45, H - 0.2, H - 0.05, H, s.screen.z0, s.screen.z1, (s.screen.z0 + zb) / 2]);
  for (const bd of lv.bands) { zs.add(bd.z0); zs.add(bd.z1); }
  if (lv.frame) { zs.add(s.screen.z0 - fw); zs.add(s.screen.z1 + fw); }
  const rows = [...zs].filter((z) => z >= zb && z <= H).sort((a, c) => a - c);
  const uw = s.screen.u;
  const us = new Set<number>([-1, -0.9, -0.7, -0.45, -0.2, 0, 0.2, 0.45, 0.7, 0.9, 1, uw, -uw]);
  if (lv.frame) { us.add(uw + fw / W); us.add(-uw - fw / W); }
  const cols = [...us].filter((u) => u >= -1 && u <= 1).sort((a, c) => a - c);

  // ring = boundary of the (u, z) grid, so the front cap grid joins it with no cracks
  type RV = { u: number; z: number };
  const ring: RV[] = [];
  for (const u of cols) ring.push({ u, z: zb });
  for (const z of rows.slice(1)) ring.push({ u: 1, z });
  for (const u of [...cols].reverse().slice(1)) ring.push({ u, z: H });
  for (const z of [...rows].reverse().slice(1, -1)) ring.push({ u: -1, z });
  const yz = (v: RV): [number, number] => [v.u * hw(v.z), v.z];

  // nose: how far back each point of the front sits from the tip
  const setback = (u: number, z: number): number => {
    const sv = z >= s.screen.z0 ? (s.slope * (z - s.screen.z0)) / (H - s.screen.z0) : (s.chin * (s.screen.z0 - z)) / (s.screen.z0 - zb);
    return Math.min(s.noseLen * 0.97, sv + s.round * Math.abs(u) ** 2.5);
  };
  const frontColour = (u: number, z: number): { c: number; g: number } => {
    const au = Math.abs(u);
    if (z >= s.screen.z0 && z <= s.screen.z1 && au <= uw) return { c: lv.glass, g: 0 };
    if (lv.frame && z >= s.screen.z0 - fw && z <= s.screen.z1 + fw && au <= uw + fw / W) return { c: lv.frame, g: 0 };
    if (z <= zb + 0.2) return { c: lv.under, g: 0 };
    return { c: z > s.screen.z1 ? lv.noseUpper : lv.nose, g: 0 };
  };
  const sideColour = (x: number, z: number, top: boolean, bottom: boolean): number => {
    if (bottom) return lv.under;
    if (top) return lv.roof;
    for (const bd of lv.bands) if (z > bd.z0 && z < bd.z1) return bd.color;
    if (cab && lv.cabPanel && x > x0 - lv.cabPanel.len) return lv.cabPanel.color;
    return lv.body;
  };

  // body sides, roof and floor: extrude the ring from the rear to the nose start (split at the cab panel)
  const xs = [xRear];
  if (cab && lv.cabPanel) xs.push(x0 - lv.cabPanel.len);
  xs.push(x0);
  const n = ring.length;
  for (let k = 0; k < xs.length - 1; k++) {
    for (let i = 0; i < n; i++) {
      const p = ring[i], q = ring[(i + 1) % n];
      const [y1, z1] = yz(p), [y2, z2] = yz(q);
      const top = p.z === H && q.z === H, bottom = p.z === zb && q.z === zb;
      const c = sideColour((xs[k] + xs[k + 1]) / 2, (z1 + z2) / 2, top, bottom);
      b.quad([xs[k], y1, z1], [xs[k + 1], y1, z1], [xs[k + 1], y2, z2], [xs[k], y2, z2], c);
    }
  }
  // rear end: a flat dark face (covered by the gangway between cars)
  const [cy, cz] = [0, (zb + H) / 2];
  for (let i = 0; i < n; i++) {
    const [y1, z1] = yz(ring[i]), [y2, z2] = yz(ring[(i + 1) % n]);
    b.tri([xRear, cy, cz], [xRear, y2, z2], [xRear, y1, z1], 0x3d4147);
  }
  if (cab) {
    // nose: rings from the nose start to the front surface; colour follows the front livery
    const T = [0, 0.25, 0.5, 0.75, 1];
    const at = (v: RV, t: number): V3 => { const [y, z] = yz(v); return [x0 + t * (s.noseLen - setback(v.u, v.z)), y, z]; };
    for (let k = 0; k < T.length - 1; k++) {
      for (let i = 0; i < n; i++) {
        const p = ring[i], q = ring[(i + 1) % n];
        const top = p.z === H && q.z === H, bottom = p.z === zb && q.z === zb;
        const um = (p.u + q.u) / 2, zm = (p.z + q.z) / 2;
        const fc = frontColour(Math.sign(um) * Math.max(Math.abs(um), uw + 0.2), zm); // sides of the nose: no glass
        const c = bottom ? lv.under : top ? lv.noseUpper : fc.c;
        b.quad(at(p, T[k]), at(p, T[k + 1]), at(q, T[k + 1]), at(q, T[k]), c);
      }
    }
    // the front face itself: a (u, z) grid at the tip, set back per point
    const fp = (u: number, z: number): V3 => [x0 + s.noseLen - setback(u, z), u * hw(z), z];
    for (let r = 0; r < rows.length - 1; r++) {
      for (let ci = 0; ci < cols.length - 1; ci++) {
        const u0 = cols[ci], u1 = cols[ci + 1], z0 = rows[r], z1 = rows[r + 1];
        const fc = frontColour((u0 + u1) / 2, (z0 + z1) / 2);
        b.quad(fp(u0, z0), fp(u1, z0), fp(u1, z1), fp(u0, z1), fc.c, fc.g);
      }
    }
    // lamps below the windscreen: white headlights on the leading cab, red tail lights on the trailing one
    const lz = s.screen.z0 - (lv.frame ? fw : 0) - 0.42;
    for (const u of [-0.66, 0.66]) {
      const p = fp(u, lz);
      b.box(p[0] + 0.03, p[1], lz, 0.1, 0.42, 0.2, kind === "lead" ? 0xfff4dc : 0xff2a1e, GLOW_LAMP);
    }
  }

  // doors and windows on both sides
  const zFloor = zb + 0.2;
  const doorTop = Math.min(H - 0.55, s.win.z1 + 0.15);
  const a = xRear + 0.7, e = cab ? x0 - 1.4 : L / 2 - 0.7;
  const pitch = (e - a) / s.doors;
  const doorX = Array.from({ length: s.doors }, (_, i) => a + (i + 0.5) * pitch);
  const dw = 0.7; // half door width
  const edge = 0x2a2d32;
  for (const sy of [1, -1]) {
    const y = sy * (W + 0.012), y2 = sy * (W + 0.02);
    const panes: [number, number][] = [];
    let from = xRear + 0.9;
    for (const dx of doorX) {
      panes.push([from, dx - dw - 0.3]);
      from = dx + dw + 0.3;
      // door outline, centre seam and two door windows
      b.side(y, dx - dw, dx - dw + 0.05, zFloor, doorTop, edge);
      b.side(y, dx + dw - 0.05, dx + dw, zFloor, doorTop, edge);
      b.side(y, dx - dw, dx + dw, doorTop - 0.05, doorTop, edge);
      b.side(y2, dx - 0.02, dx + 0.02, zFloor, doorTop, edge);
      b.side(y2, dx - dw + 0.14, dx - 0.1, s.win.z0, s.win.z1 - 0.05, lv.glass, GLOW_WINDOW);
      b.side(y2, dx + 0.1, dx + dw - 0.14, s.win.z0, s.win.z1 - 0.05, lv.glass, GLOW_WINDOW);
    }
    panes.push([from, cab ? x0 - 0.5 : L / 2 - 0.9]);
    for (const [p0, p1] of panes) if (p1 - p0 > 0.4) b.side(y2, p0, p1, s.win.z0, s.win.z1, lv.glass, GLOW_WINDOW);
  }

  // roof units, underframe, bogies with wheels, gangway bellows
  const roofUnit = 0x9ba1a8;
  for (const f of [-0.27, 0.22]) b.box(f * L, 0, H + 0.17, 3.4, 2.0, 0.34, roofUnit);
  const uf0 = xRear + 4.6, uf1 = (cab ? x0 : L / 2) - 4.6;
  b.box((uf0 + uf1) / 2, 0, (zb + 0.42) / 2, uf1 - uf0, 2.5, zb - 0.42, lv.under);
  const bogieX = [xRear + 3.6, (cab ? L / 2 - s.noseLen * 0.4 : L / 2) - 3.6];
  for (const bx of bogieX) {
    b.box(bx, 0, 0.62, 2.7, 2.2, 0.42, 0x25272b);
    for (const wx of [-1.1, 1.1]) for (const wy of [-0.76, 0.76]) b.box(bx + wx, wy, 0.43, 0.86, 0.14, 0.86, 0x3b3e44);
  }
  const bellows = 0x2f3237;
  b.box(xRear - 0.17, 0, (zb + 3.3) / 2 + 0.05, 0.36, 2.3, 3.3 - zb, bellows);
  if (!cab) b.box(L / 2 + 0.17, 0, (zb + 3.3) / 2 + 0.05, 0.36, 2.3, 3.3 - zb, bellows);
  return b.geometry();
}

/** Train material: vertex colours; windows glow warm at night, lamps glow in their own colour. */
export function trainMaterial(): { material: THREE.MeshStandardMaterial; uniforms: { uNight: { value: number }; uLamp: { value: number } } } {
  const uniforms = { uNight: { value: 0 }, uLamp: { value: 0.6 } };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.2, side: THREE.DoubleSide });
  material.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = uniforms.uNight;
    sh.uniforms.uLamp = uniforms.uLamp;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float glow;\nvarying float vGlow;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGlow = glow;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vGlow;\nuniform float uNight;\nuniform float uLamp;")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        float isWin = step(0.5, vGlow) * step(vGlow, 1.5);
        float isLamp = step(1.5, vGlow);
        totalEmissiveRadiance += vec3(1.0, 0.86, 0.58) * 0.9 * isWin * uNight + vColor.rgb * isLamp * uLamp;`,
      );
  };
  return { material, uniforms };
}
