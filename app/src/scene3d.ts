import * as THREE from "three";
import type { CustomLayerInterface, Map as MLMap } from "maplibre-gl";
import { MPU, origin, Path, toLngLat, toLocal, type P2 } from "./geo";
import type { LineData } from "./data";
import { trainsAt, type TrainState } from "./sim";
import type { Theme } from "./basemap";
import { TRAIN_SPECS, buildCars, carOffsets, trainLength, trainMaterial, type TrainSpec } from "./trains";

// Train sizes, shapes and liveries per line: see trains.ts.
const DECK_DEPTH = 1.8;
/** Direction the sun comes from (x east, y north, z up). Shadows fall the other way. */
export const SUN = new THREE.Vector3(-0.35, -0.45, 1).normalize();

const COLORS = {
  day: { concrete: 0xe6e4df, pier: 0xd9d6cf, rail: 0x4a4e55, bed: 0xbdb8ae, roof: 0xfbfbf9, glass: 0xa9bfd6, tube: 0xbfe9e6, hemi: 1.1, sun: 1.8 },
  night: { concrete: 0x2a2f36, pier: 0x22262d, rail: 0x3a3f47, bed: 0x242830, roof: 0x39414c, glass: 0x27415f, tube: 0x0f3b3a, hemi: 0.4, sun: 0.35 },
};

/** Sweep a rectangular cross-section (offsets a..b from the centreline, heights zb..zt) along a path. */
function sweep(path: Path, step: number, a: number, b: number, zb: number, zt: number, from = 0, to = path.total): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const ds: number[] = [];
  for (let d = Math.max(0, from); d < Math.min(path.total, to); d += step) ds.push(d);
  ds.push(Math.min(path.total, to));
  for (const d of ds) {
    const p = path.at(d);
    const ax = p.x + p.nx * a, ay = p.y + p.ny * a, bx = p.x + p.nx * b, by = p.y + p.ny * b;
    pos.push(ax, ay, zb, bx, by, zb, bx, by, zt, ax, ay, zt);
  }
  for (let i = 0; i < ds.length - 1; i++) {
    const o = i * 4, n = o + 4;
    for (const [p, q] of [[0, 1], [1, 2], [2, 3], [3, 0]]) idx.push(o + p, n + p, n + q, o + p, n + q, o + q);
  }
  const last = (ds.length - 1) * 4;
  idx.push(0, 1, 2, 0, 2, 3, last, last + 2, last + 1, last, last + 3, last + 2); // end caps
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

function lineLocal(coords: [number, number][]): Path {
  return new Path(coords.map(([lon, lat]) => toLocal(lon, lat)));
}

/** One line's 3D layer: an elevated viaduct or an underground tunnel, its stations, and its trains. */
export class Rail3D implements CustomLayerInterface {
  id: string;
  type = "custom" as const;
  renderingMode = "3d" as const;

  private camera = new THREE.Camera();
  private scene = new THREE.Scene();
  private renderer!: THREE.WebGLRenderer;
  private map!: MLMap;
  private model: THREE.Matrix4;
  private mvp = new THREE.Matrix4();
  private mats: Record<string, THREE.MeshStandardMaterial | THREE.MeshBasicMaterial> = {};
  private hemi = new THREE.HemisphereLight(0xffffff, 0xbfc3c8, 1);
  private sunLight = new THREE.DirectionalLight(0xffffff, 1.5);
  private paths: Record<string, { path: Path; k: number }> = {};
  private theme: Theme;
  private spec: TrainSpec;
  private offsets: number[];
  private trainLen: number;
  /** One instanced mesh per car type (leading cab, trailing cab, middle car) for all of this line's trains. */
  private carMesh: { lead: THREE.InstancedMesh; trail: THREE.InstancedMesh; mid: THREE.InstancedMesh } | null = null;
  private carGeo: ReturnType<typeof buildCars> | null = null;
  private trainUniforms: ReturnType<typeof trainMaterial>["uniforms"] | null = null;
  private capacity = 0;
  private m4 = new THREE.Matrix4();
  private halo = new THREE.Group();
  private fade = 1;

  readonly top: number; // rail level: deck top for a viaduct, tunnel floor underground
  readonly tunnel: boolean;
  readonly centre: Path;
  readonly halfWidth: number;
  readonly trackOffset: number;
  readonly stationLocal: Record<string, { x: number; y: number; d: number; ang: number }> = {};
  private stopLocal: Record<string, number[]> = {}; // per direction: distance along its track of each platform centre
  readonly shadowRing: [number, number][] | null;
  private coarse!: Path;
  private lightSet = false;
  /** Where labels sit above this line's stations. */
  readonly labelZ: number;

  now: () => number = () => 0;
  onFrame: (() => void) | null = null;
  activeTrains = 0;
  /** Where every train is right now (train centre, heading). Updated each frame. */
  poses: (TrainState & { x: number; y: number; ang: number; line: string })[] = [];
  /** Trip id of the train to highlight (the one you are riding), or null. */
  highlight: string | null = null;

  constructor(readonly data: LineData, theme: Theme) {
    this.id = `mr-rail3d-${data.line.id}`;
    this.theme = theme;
    this.tunnel = data.line.form === "tunnel";
    this.top = data.line.deck;
    this.labelZ = this.tunnel ? 8 : this.top + 13;
    this.spec = TRAIN_SPECS[data.line.id] ?? TRAIN_SPECS.L2A;
    this.offsets = carOffsets(this.spec);
    this.trainLen = trainLength(this.spec);
    this.model = new THREE.Matrix4().makeTranslation(origin.x, origin.y, origin.z).scale(new THREE.Vector3(MPU, -MPU, MPU));

    for (const [d, dir] of Object.entries(data.directions)) {
      const sh = data.shapes[dir.shape];
      const path = lineLocal(sh.coords);
      this.paths[d] = { path, k: path.total / sh.cum[sh.cum.length - 1] };
    }
    const e = this.paths["0"];
    const w = this.paths["1"];
    const stopsE = data.directions["0"].dist.map((x) => x * e.k);
    const span = e.path.resample(5, stopsE[0] - 70, stopsE[stopsE.length - 1] + 70);
    const wFine = w.path.resample(5);
    // structure centreline = midway between the two tracks
    const gaps: number[] = [];
    const mid: P2[] = span.pts.map(([x, y]) => {
      const n = wFine.nearest(x, y);
      const q = wFine.at(n.d);
      gaps.push(n.off);
      return [(x + q.x) / 2, (y + q.y) / 2];
    });
    this.centre = new Path(mid).resample(4);
    gaps.sort((a, b) => a - b);
    this.trackOffset = Math.min(3, gaps[Math.floor(gaps.length / 2)] / 2);
    this.halfWidth = Math.max(4.6, this.trackOffset + 3.2);

    // build each station where its trains actually stop (the platforms' stop positions), not at
    // the centre of the mapped station area, which can be 50-90 m away along the line
    for (const s of data.stations) {
      const pts = Object.entries(s.platforms).map(([d, pl]) => { const { path, k } = this.paths[d]; return path.at(pl.dist * k); });
      const [x, y] = pts.length ? [pts.reduce((a, q) => a + q.x, 0) / pts.length, pts.reduce((a, q) => a + q.y, 0) / pts.length] : toLocal(s.lon, s.lat);
      const n = this.centre.nearest(x, y);
      const p = this.centre.at(n.d);
      this.stationLocal[s.id] = { x: p.x, y: p.y, d: n.d, ang: p.ang };
    }
    // OSM marks each direction's stop where the FRONT of the train halts, at opposite ends of the platform.
    // Trains are centred on the platform instead: for every stop, the point on each track beside the platform centre.
    const stationOfPlatform = new Map<string, string>();
    for (const st of data.stations) for (const pl of Object.values(st.platforms)) stationOfPlatform.set(pl.id, st.id);
    for (const [d, dir] of Object.entries(data.directions)) {
      const { path } = this.paths[d];
      this.stopLocal[d] = dir.stops.map((pid) => { const L = this.stationLocal[stationOfPlatform.get(pid)!]; return path.nearest(L.x, L.y).d; });
    }

    this.coarse = this.centre.resample(12);
    this.shadowRing = this.shadowRingFor([SUN.x, SUN.y, SUN.z]);
  }

  /** Ground shadow of an elevated deck for a sun direction (towards the sun), or null underground. */
  shadowRingFor(sun: [number, number, number]): [number, number][] | null {
    if (this.tunnel) return null;
    // a low sun throws long shadows; cap the length at what a 12° sun gives so they don't streak across the city
    const z = Math.max(sun[2], Math.sin(12 * Math.PI / 180) * Math.hypot(sun[0], sun[1], sun[2]));
    const sx = (-sun[0] / z) * this.top;
    const sy = (-sun[1] / z) * this.top;
    const left: [number, number][] = [];
    const right: [number, number][] = [];
    const coarse = this.coarse;
    for (let i = 0; i < coarse.pts.length; i++) {
      const p = coarse.at(coarse.cum[i]);
      left.push(toLngLat(p.x + p.nx * this.halfWidth + sx, p.y + p.ny * this.halfWidth + sy));
      right.push(toLngLat(p.x - p.nx * this.halfWidth + sx, p.y - p.ny * this.halfWidth + sy));
    }
    return [...left, ...right.reverse(), left[0]];
  }

  /** Time-of-day light: sun direction, colour and strength, and the sky/ground fill light. */
  setLight(dir: [number, number, number], sunColor: string, sunIntensity: number, sky: string, ground: string, hemi: number): void {
    this.sunLight.position.set(dir[0], dir[1], dir[2]);
    this.sunLight.color.set(sunColor);
    this.sunLight.intensity = sunIntensity;
    this.hemi.color.set(sky);
    this.hemi.groundColor.set(ground);
    this.hemi.intensity = hemi;
    this.lightSet = true;
    this.map?.triggerRepaint();
  }

  onAdd(map: MLMap, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    this.map = map;
    this.renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
    this.renderer.autoClear = false;
    this.build();
    this.setTheme(this.theme);
    if (this.fade < 1) this.setOpacity(this.fade);
  }

  private mat(name: string, color: number, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.02, side: THREE.DoubleSide, ...extra });
    this.mats[name] = m;
    return m;
  }

  private build(): void {
    const c = COLORS.day;
    const line = new THREE.Color(this.data.line.color).getHex();
    const concrete = this.mat("concrete", c.concrete);
    const pier = this.mat("pier", c.pier);
    const rail = this.mat("rail", c.rail, { roughness: 0.5, metalness: 0.4 });
    const bed = this.mat("bed", c.bed);
    const stripe = this.mat("stripe", line, { roughness: 0.6 });
    const roof = this.mat("roof", c.roof, { transparent: true, opacity: 0.42, depthWrite: false }); // see-through so trains under it stay visible
    roof.userData.noDepth = true;
    const glass = this.mat("glass", c.glass, { roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.92 });
    const tube = this.mat("tube", c.tube, { transparent: true, opacity: 0.28, depthWrite: false, roughness: 0.3 });
    tube.userData.noDepth = true;
    const tm = trainMaterial();
    this.mats.train = tm.material;
    this.trainUniforms = tm.uniforms;
    this.carGeo = buildCars(this.spec);

    const T = this.top;
    const hw = this.halfWidth;
    const C = this.centre;
    const add = (g: THREE.BufferGeometry, m: THREE.Material) => this.scene.add(new THREE.Mesh(g, m));

    if (this.tunnel) {
      // tunnel floor, a see-through tube, and a line-coloured strip along the crown
      add(sweep(C, 4, -hw, hw, T - 0.8, T), concrete);
      add(sweep(C, 4, -hw - 0.5, hw + 0.5, T - 0.8, T + 7), tube);
      add(sweep(C, 4, -0.6, 0.6, T + 7, T + 7.15), stripe);
    } else {
      // deck, parapets and the line-coloured edge stripes
      add(sweep(C, 4, -hw, hw, T - DECK_DEPTH, T), concrete);
      add(sweep(C, 4, hw - 0.3, hw, T, T + 1.1), concrete);
      add(sweep(C, 4, -hw, -hw + 0.3, T, T + 1.1), concrete);
      add(sweep(C, 4, hw + 0.01, hw + 0.05, T - 1.0, T - 0.2), stripe);
      add(sweep(C, 4, -hw - 0.05, -hw - 0.01, T - 1.0, T - 0.2), stripe);
    }

    // track beds and rails on each direction's real track
    for (const { path } of Object.values(this.paths)) {
      const from = path.nearest(C.pts[0][0], C.pts[0][1]).d;
      const to = path.nearest(C.pts[C.pts.length - 1][0], C.pts[C.pts.length - 1][1]).d;
      const [a, b] = from < to ? [from, to] : [to, from];
      add(sweep(path, 3, -1.4, 1.4, T, T + 0.08, a, b), bed);
      add(sweep(path, 3, -0.8, -0.68, T + 0.08, T + 0.26, a, b), rail);
      add(sweep(path, 3, 0.68, 0.8, T + 0.08, T + 0.26, a, b), rail);
    }

    const m4 = new THREE.Matrix4();
    if (!this.tunnel) {
      // piers every 30 m: a round column and a cap beam
      const col = new THREE.CylinderGeometry(1.0, 1.1, T - DECK_DEPTH, 16).rotateX(Math.PI / 2).translate(0, 0, (T - DECK_DEPTH) / 2);
      const cap = new THREE.BoxGeometry(2.2, hw * 1.7, 1.0).translate(0, 0, T - DECK_DEPTH - 0.5);
      const n = Math.floor(C.total / 30);
      const cols = new THREE.InstancedMesh(col, pier, n);
      const caps = new THREE.InstancedMesh(cap, pier, n);
      for (let i = 0; i < n; i++) {
        const p = C.at(15 + i * 30);
        m4.makeRotationZ(p.ang).setPosition(p.x, p.y, 0);
        cols.setMatrixAt(i, m4);
        caps.setMatrixAt(i, m4);
      }
      this.scene.add(cols, caps);
    }

    // stations
    const to = this.trackOffset;
    const half = this.trainLen / 2 + 6;
    const roofCols: THREE.Matrix4[] = [];
    const entrances: THREE.Matrix4[] = [];
    for (const s of Object.values(this.stationLocal)) {
      const a = s.d - half, b = s.d + half;
      add(sweep(C, 4, to + 1.75, to + 6, T - 0.6, T + 1.05, a, b), concrete);
      add(sweep(C, 4, -to - 6, -to - 1.75, T - 0.6, T + 1.05, a, b), concrete);
      if (this.tunnel) {
        // station box underground, and two entrances on the street
        add(sweep(C, 4, -to - 8, to + 8, T - 0.8, T + 9, a - 5, b + 5), tube);
        for (const [dd, side] of [[a + 10, 1], [b - 10, -1]] as const) {
          const p = C.at(dd);
          entrances.push(new THREE.Matrix4().makeRotationZ(p.ang).setPosition(p.x + p.nx * side * (to + 14), p.y + p.ny * side * (to + 14), 0));
        }
      } else {
        add(sweep(C, 4, -to - 7, to + 7, T + 8.4, T + 9.0, a - 3, b + 3), roof);
        add(sweep(C, 4, -to - 7.2, to + 7.2, Math.min(5.4, T - 6), T - DECK_DEPTH - 0.6, s.d - 32, s.d + 32), glass);
        for (let d = a + 4; d <= b - 4; d += 12) {
          const p = C.at(d);
          for (const side of [1, -1]) {
            const off = side * (to + 5.6);
            roofCols.push(new THREE.Matrix4().makeTranslation(p.x + p.nx * off, p.y + p.ny * off, T + 1.05));
          }
        }
      }
    }
    if (roofCols.length) {
      const rc = new THREE.InstancedMesh(new THREE.BoxGeometry(0.35, 0.35, 7.4).translate(0, 0, 3.7), pier, roofCols.length);
      roofCols.forEach((m, i) => rc.setMatrixAt(i, m));
      this.scene.add(rc);
    }
    if (entrances.length) {
      const ent = new THREE.InstancedMesh(new THREE.BoxGeometry(9, 4, 3.2).translate(0, 0, 1.6), stripe, entrances.length);
      entrances.forEach((m, i) => ent.setMatrixAt(i, m));
      this.scene.add(ent);
    }

    if (!this.lightSet) this.sunLight.position.copy(SUN);
    this.scene.add(this.hemi, this.sunLight);

    const glow = new THREE.MeshBasicMaterial({ color: line, transparent: true, opacity: 0.3, depthWrite: false });
    this.mats.glow = glow;
    const sp = this.spec;
    for (let j = 0; j < sp.cars; j++) {
      const len = j === 0 || j === sp.cars - 1 ? sp.cabLen : sp.midLen;
      this.halo.add(new THREE.Mesh(new THREE.BoxGeometry(len + 1.6, sp.width + 1.6, sp.height + 1.6).translate(0, 0, sp.height / 2), glow));
    }
    this.halo.visible = false;
    this.scene.add(this.halo);
  }

  /** Make sure the instanced car meshes can hold n trains (they grow, never shrink). */
  private ensureCapacity(n: number): void {
    if (n <= this.capacity && this.carMesh) return;
    const cap = Math.max(8, Math.ceil(n * 1.5));
    const g = this.carGeo!, m = this.mats.train;
    if (this.carMesh) for (const k of ["lead", "trail", "mid"] as const) { this.scene.remove(this.carMesh[k]); this.carMesh[k].dispose(); }
    const make = (geo: THREE.BufferGeometry, count: number) => {
      const im = new THREE.InstancedMesh(geo, m, count);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false; // instances move every frame; bounding volumes aren't kept up to date
      im.count = 0;
      this.scene.add(im);
      return im;
    };
    this.carMesh = { lead: make(g.lead, cap), trail: make(g.trail, cap), mid: make(g.mid, cap * Math.max(1, this.spec.cars - 2)) };
    this.capacity = cap;
  }

  private updateTrains(): void {
    const states = trainsAt(this.data, this.now());
    this.ensureCapacity(states.length);
    const L = this.trainLen;
    const cm = this.carMesh!, m4 = this.m4, z = this.top + 0.35, last = this.spec.cars - 1;
    let nMid = 0;
    const idx = this.highlight ? states.findIndex((s) => s.trip.id === this.highlight) : -1;
    this.poses = states.map((s, i) => {
      const d = String(s.trip.d);
      const { path } = this.paths[d];
      const dd = this.data.directions[d].dist, sl = this.stopLocal[d], k = s.stopIndex;
      // timetable distance -> position between this line's platform centres, so standing trains sit on the platform
      const centre = s.dwelling || k >= sl.length - 1 ? sl[k] : sl[k] + ((s.dist - dd[k]) / (dd[k + 1] - dd[k] || 1)) * (sl[k + 1] - sl[k]);
      const head = centre + L / 2;
      this.offsets.forEach((off, j) => {
        const p = path.at(head - off);
        // the trailing cab is the same car turned round, so its nose faces backwards
        m4.makeRotationZ(j === last ? p.ang + Math.PI : p.ang).setPosition(p.x, p.y, z);
        if (j === 0) cm.lead.setMatrixAt(i, m4);
        else if (j === last) cm.trail.setMatrixAt(i, m4);
        else cm.mid.setMatrixAt(nMid++, m4);
        if (i === idx) { const h = this.halo.children[j]; h.position.set(p.x, p.y, z); h.rotation.set(0, 0, p.ang); }
      });
      const mid = path.at(head - L / 2);
      return { ...s, x: mid.x, y: mid.y, ang: mid.ang, line: this.data.line.id };
    });
    this.halo.visible = idx >= 0;
    cm.lead.count = cm.trail.count = states.length;
    cm.mid.count = nMid;
    for (const im of [cm.lead, cm.trail, cm.mid]) im.instanceMatrix.needsUpdate = true;
    this.activeTrains = states.length;
  }

  /** Fade the whole layer (1 = solid, 0 = hidden) for the 2D view. */
  setOpacity(o: number): void {
    this.fade = o;
    for (const m of Object.values(this.mats)) {
      const base = (m.userData.base as number | undefined) ?? (m.userData.base = m.opacity);
      const solid = !(m.userData.wasTransparent ?? (m.userData.wasTransparent = m.transparent));
      m.transparent = !solid || o < 1;
      m.opacity = base * o;
      m.depthWrite = solid && o >= 1 && m.userData.noDepth !== true;
      m.needsUpdate = true;
    }
    this.scene.visible = o > 0.01;
    this.map?.triggerRepaint();
  }
  get opacity(): number { return this.fade; }

  setTheme(theme: Theme): void {
    this.theme = theme;
    if (!this.renderer) return;
    const c = COLORS[theme];
    const m = this.mats as Record<string, THREE.MeshStandardMaterial>;
    m.concrete.color.setHex(c.concrete);
    m.pier.color.setHex(c.pier);
    m.rail.color.setHex(c.rail);
    m.bed.color.setHex(c.bed);
    m.roof.color.setHex(c.roof);
    m.glass.color.setHex(c.glass);
    m.glass.emissive.setHex(theme === "night" ? 0x1d3550 : 0x000000);
    m.tube.color.setHex(c.tube);
    m.tube.emissive.setHex(theme === "night" ? 0x0c4a48 : 0x000000);
    // trains: same paint, darker under night light; lit windows and brighter lamps
    m.train.color.setHex(theme === "night" ? 0xb4b9c2 : 0xffffff);
    this.trainUniforms!.uNight.value = theme === "night" ? 1 : 0;
    this.trainUniforms!.uLamp.value = theme === "night" ? 2.5 : 0.6;
    m.stripe.emissive.setHex(theme === "night" ? new THREE.Color(this.data.line.color).getHex() : 0x000000);
    m.stripe.emissiveIntensity = theme === "night" ? 0.6 : 0;
    if (!this.lightSet) { // once the time-of-day light is driving, it owns the lights
      this.hemi.intensity = c.hemi;
      this.hemi.groundColor.setHex(theme === "night" ? 0x0e1116 : 0xbfc3c8);
      this.sunLight.intensity = c.sun;
    }
    this.map?.triggerRepaint();
  }

  render(_gl: WebGLRenderingContext | WebGL2RenderingContext, matrix: ArrayLike<number>): void {
    this.mvp.fromArray(Array.from(matrix)).multiply(this.model);
    this.camera.projectionMatrix.copy(this.mvp);
    this.updateTrains();
    this.renderer.resetState();
    this.renderer.render(this.scene, this.camera);
    this.onFrame?.();
    this.map.triggerRepaint();
  }

  /** Screen position (CSS px) of a local point, or null if behind the camera. */
  project(x: number, y: number, z: number): { x: number; y: number } | null {
    const v = new THREE.Vector4(x, y, z, 1).applyMatrix4(this.mvp);
    if (v.w <= 0) return null;
    const c = this.map.getCanvas();
    return { x: ((v.x / v.w + 1) / 2) * c.clientWidth, y: ((1 - v.y / v.w) / 2) * c.clientHeight };
  }
}
