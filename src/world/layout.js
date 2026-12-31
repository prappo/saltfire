import { smooth, clamp, fbm, lerp } from '../core/util.js';

/**
 * The plan of Isla Cindra: coast, volcano, road graph and city blocks.
 * Pure data and maths, no rendering. +x is east, +z is south, sea level is y = 0.
 */
export const HALF = 1024, CITY_Y = 4, CURB = 0.16;
export const XS = [-400, -290, -180, -60, 60, 180, 300, 420];
export const ZS = [-40, 70, 180, 290, 400, 510];
const AVX = new Set([2, 4, 6]), AVZ = new Set([2, 5]);
export const NAMES_X = ['Tern Street', 'Lantern Street', 'Saltworks Avenue', 'Heron Street', 'Caldera Avenue', 'Ferrier Street', 'Gantry Avenue', 'Quayside'];
export const NAMES_Z = ['Upper Row', 'Vesper Street', 'Meridian Avenue', 'Kiln Street', 'Ropewalk', 'Strand Boulevard'];

/** hw half width, lanes per direction, lw lane width, off centre offset, speed in m/s. */
export const ROAD = {
  ave: { hw: 8.5, lanes: 2, lw: 3.5, off: 0.3, speed: 14.5 },
  st: { hw: 6.5, lanes: 1, lw: 3.4, off: 0.1, speed: 11, park: 5.25 },
  hwy: { hw: 8, lanes: 2, lw: 3.5, off: 0.3, speed: 22 },
  hill: { hw: 5, lanes: 1, lw: 3.8, off: 0.15, speed: 11.5 },
};
export const VOLCANO = { x: -40, z: -520, R: 440, H: 228, rim: 88, floor: 120 };

/* ------------------------------------------------------------------ land shape */

const box = (x, z, cx, cz, hx, hz, r) => {
  const dx = Math.abs(x - cx) - hx + r, dz = Math.abs(z - cz) - hz + r;
  return Math.min(Math.max(dx, dz), 0) + Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) - r;
};
const ell = (x, z, cx, cz, rx, rz) => (Math.hypot((x - cx) / rx, (z - cz) / rz) - 1) * Math.min(rx, rz);
const smin = (a, b, k) => { const h = clamp(0.5 + (0.5 * (b - a)) / k); return lerp(b, a, h) - k * h * (1 - h); };

/** Signed distance to the shoreline, negative on land. */
export function coast(x, z) {
  let n = smin(ell(x, z, -40, -520, 505, 480), ell(x, z, -620, 50, 325, 400), 90);
  n = smin(n, ell(x, z, 420, -260, 135, 300), 70);
  n = smin(n, ell(x, z, -925, 215, 62, 60), 50);
  n += (fbm(x * 0.009 + 5, z * 0.009 + 2, 4) - 0.5) * 60;
  n = smin(n, box(x, z, -115, 330, 375, 300, 80), 55); // town and the southern strand
  n = Math.min(n, box(x, z, 200, 240, 270, 325, 6)); // harbour, dead straight quays
  const isl = box(x, z, 850, 150, 115, 345, 60) + (fbm(x * 0.02, z * 0.02 + 40, 3) - 0.5) * 16;
  return Math.min(n, isl);
}

export const coneAt = (r) => VOLCANO.H * Math.pow(Math.max(0, 1 - r / VOLCANO.R), 1.45);
const inCity = (x, z) => box(x, z, 12.5, 232, 432.5, 294, 0);

/** Terrain height before any road is cut into it. */
export function natural(x, z) {
  const s = -coast(x, z);
  const main = x < 640;
  const strand = main ? smooth(500, 530, z) * (1 - smooth(228, 236, x)) : 0;
  const quay = main ? smooth(226, 234, x) * smooth(205, 225, z) * (1 - smooth(500, 620, x)) : 0;
  const deep = Math.max(-24, s * 0.2), off = smooth(25, 130, -s); // every profile meets the same sea bed offshore
  let h = s < 0 ? deep : 4.4 * (1 - Math.exp(-s / 18));
  if (strand) h = lerp(h, s < 0 ? lerp(Math.max(-20, s * 0.07), deep, off) : Math.min(4, s * 0.043), strand);
  if (quay) h = lerp(h, s < -2 ? lerp(-9, deep, off) : s > 2 ? 3.9 : lerp(-9, 3.9, (s + 2) / 4), quay);
  if (!main) return s > 26 ? 5 : s > 0 ? Math.min(5, h * 1.14) : h;

  const cd = inCity(x, z), away = smooth(4, 70, cd);
  if (s > 0) {
    const land = smooth(0, 60, s);
    h += (fbm(x * 0.011 + 9, z * 0.011, 4) - 0.42) * 14 * away * land * (1 - strand) * (1 - quay);
    // western ridges
    const e = Math.hypot((x + 650) / 285, (z - 10) / 340), m = smooth(1.05, 0.2, e) * smooth(-430, -720, x);
    if (m > 0) h += m * (14 + 92 * Math.pow(fbm(x * 0.0062 + 31, z * 0.0062, 4), 1.5)) * land;
    // the volcano
    const r = Math.hypot(x - VOLCANO.x, z - VOLCANO.z);
    if (r < VOLCANO.R) {
      const a = Math.atan2(x - VOLCANO.x, z - VOLCANO.z);
      const gul = (fbm(Math.cos(a) * 5 + 20, Math.sin(a) * 5 + r * 0.006, 4) - 0.5) * 34 * smooth(VOLCANO.R, 240, r) * smooth(70, 130, r);
      let c = coneAt(r) + gul * away;
      if (r < VOLCANO.rim + 12) {
        const rim = coneAt(VOLCANO.rim) + (fbm(a * 2.2 + 50, 3.3, 3) - 0.5) * 9;
        c = lerp(c, r < VOLCANO.rim ? lerp(VOLCANO.floor, rim, smooth(42, VOLCANO.rim, r)) : rim, smooth(VOLCANO.rim + 12, VOLCANO.rim, r));
      }
      h += c * land;
    }
    // level pads
    const pad = (px, pz, r0, r1, y) => { const t = 1 - smooth(r0, r1, Math.hypot(x - px, z - pz)); if (t > 0) h = lerp(h, y, t); };
    pad(372, -372, 66, 118, 13);
    pad(-930, 222, 20, 44, 11);
  }
  if (cd < 70 && z < 526) h = lerp(CITY_Y - 0.12, h, away);
  return h;
}

/* ------------------------------------------------------------------ road graph */

export const nodes = new Map(), edges = [];
const node = (id, x, z, y = null, extra = {}) => { const n = { id, x, z, y, edges: [], ...extra }; nodes.set(id, n); return n; };

function finishEdge(e) {
  e.cum = [0];
  for (let i = 1; i < e.pts.length; i++) e.cum.push(e.cum[i - 1] + Math.hypot(e.pts[i].x - e.pts[i - 1].x, e.pts[i].z - e.pts[i - 1].z));
  e.len = e.cum[e.cum.length - 1];
  e.id = edges.length; edges.push(e);
  nodes.get(e.a).edges.push(e); nodes.get(e.b).edges.push(e);
  return e;
}

function gridRoads() {
  const cut = new Set(['h3_2', 'h6_4']); // through the park, through the container yard
  for (let i = 0; i < XS.length; i++) for (let j = 0; j < ZS.length; j++) node(`g${i}_${j}`, XS[i], ZS[j], CITY_Y, { grid: true, i, j });
  for (let i = 0; i < XS.length; i++) for (let j = 0; j < ZS.length; j++) {
    const a = nodes.get(`g${i}_${j}`);
    const link = (b, type, name) => finishEdge({ a: a.id, b: b.id, type, name, grid: true, pts: [{ x: a.x, y: CITY_Y, z: a.z }, { x: b.x, y: CITY_Y, z: b.z }] });
    if (j + 1 < ZS.length) link(nodes.get(`g${i}_${j + 1}`), AVX.has(i) ? 'ave' : 'st', NAMES_X[i]);
    if (i + 1 < XS.length && !cut.has(`h${i}_${j}`)) link(nodes.get(`g${i + 1}_${j}`), AVZ.has(j) ? 'ave' : 'st', NAMES_Z[j]);
  }
}

/** Catmull-Rom through control points; a third item names a junction node there. */
function spline(type, name, ctrl, o = {}) {
  const P = ctrl.map((c) => (typeof c === 'string' ? { x: nodes.get(c).x, z: nodes.get(c).z, id: c } : { x: c[0], z: c[1], id: c[2] }));
  const pts = [], marks = [];
  for (let k = 0; k < P.length - 1; k++) {
    const p1 = P[k], p2 = P[k + 1], p0 = P[k - 1] || { x: 2 * p1.x - p2.x, z: 2 * p1.z - p2.z }, p3 = P[k + 2] || { x: 2 * p2.x - p1.x, z: 2 * p2.z - p1.z };
    // centripetal parameterisation keeps tight corners from looping
    const d = (a, b) => Math.max(1e-3, Math.sqrt(Math.hypot(a.x - b.x, a.z - b.z)));
    const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
    const n = Math.max(2, Math.round(Math.hypot(p2.x - p1.x, p2.z - p1.z) / 6));
    if (k === 0) { marks.push([0, p1.id]); }
    for (let q = k === 0 ? 0 : 1; q <= n; q++) {
      const t = lerp(t1, t2, q / n);
      const f = (ax) => {
        const A1 = ((t1 - t) * p0[ax] + (t - t0) * p1[ax]) / (t1 - t0), A2 = ((t2 - t) * p1[ax] + (t - t1) * p2[ax]) / (t2 - t1), A3 = ((t3 - t) * p2[ax] + (t - t2) * p3[ax]) / (t3 - t2);
        const B1 = ((t2 - t) * A1 + (t - t0) * A2) / (t2 - t0), B2 = ((t3 - t) * A2 + (t - t1) * A3) / (t3 - t1);
        return ((t2 - t) * B1 + (t - t1) * B2) / (t2 - t1);
      };
      pts.push({ x: f('x'), z: f('z'), y: 0 });
    }
    if (p2.id) marks.push([pts.length - 1, p2.id]);
  }
  // elevation: follow the land, then smooth out what a car could not climb
  const minY = o.minY ?? 4.3, N = pts.length;
  if (o.height) pts.forEach((p, i) => { p.y = o.height(p.x, p.z, i / (N - 1)); });
  else {
    let y = pts.map((p) => Math.max(minY, natural(p.x, p.z)));
    const pin = new Map(); for (const [i, id] of marks) { const nd = nodes.get(id); if (nd && nd.y !== null) pin.set(i, nd.y); }
    // town is level right up to its edge, and some places stand on a slab of their own
    pts.forEach((p, i) => { const C = cityRect, h = p.x > C.x0 - 1.5 && p.x < C.x1 + 1.5 && p.z > C.z0 - 1.5 && p.z < C.z1 + 1.5 ? CITY_Y : o.pin?.(p.x, p.z); if (h !== undefined && !pin.has(i)) pin.set(i, h); });
    for (let pass = 0; pass < (o.passes ?? 26); pass++) {
      const s = y.slice();
      for (let i = 1; i < N - 1; i++) s[i] = (y[i - 1] + 2 * y[i] + y[i + 1]) / 4;
      for (const [i, v] of pin) s[i] = v;
      y = s;
    }
    const maxG = o.grade ?? 0.12;
    for (let pass = 0; pass < 700; pass++) for (let q = 1; q < N; q++) { // alternate directions so long climbs converge
      const i = pass & 1 ? N - q : q, L = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z), g = y[i] - y[i - 1], over = Math.abs(g) - maxG * L;
      if (over > 0) { const c = Math.sign(g) * over * 0.5; if (!pin.has(i)) y[i] -= c; if (!pin.has(i - 1)) y[i - 1] += c; }
    }
    // limiting the grade leaves creases that would launch a fast car, so round those off too
    for (let pass = 0; pass < (o.after ?? 26); pass++) { const s = y.slice(); for (let i = 1; i < N - 1; i++) if (!pin.has(i)) s[i] = (y[i - 1] + 2 * y[i] + y[i + 1]) / 4; y = s; }
    pts.forEach((p, i) => { p.y = Math.max(minY - 0.4, y[i]); });
  }
  if (o.bridge) pts.forEach((p) => { p.br = o.bridge(p.x, p.z); });
  for (const [i, id] of marks) if (!nodes.has(id)) node(id, pts[i].x, pts[i].z, pts[i].y);
  if (!nodes.has(P[0].id)) node(P[0].id, pts[0].x, pts[0].z, pts[0].y);
  const cuts = marks.filter((m) => m[1]);
  for (let k = 0; k < cuts.length - 1; k++) finishEdge({ a: cuts[k][1], b: cuts[k + 1][1], type, name, pts: pts.slice(cuts[k][0], cuts[k + 1][0] + 1), bridge: !!o.bridge });
}

function outerRoads() {
  spline('hwy', 'Cindra Ring', ['g0_3', [-448, 290], [-505, 293], [-570, 304, 'r1'], [-680, 312], [-790, 268], [-856, 160, 'r2'], [-852, 0], [-786, -165], [-690, -296, 'r3'], [-610, -440], [-530, -610], [-412, -775], [-240, -900], [-40, -945], [150, -922], [298, -842], [412, -716], [474, -560], [487, -430, 'r4'], [494, -280], [476, -160], [428, -92], 'g7_0'], { passes: 40, grade: 0.075 });
  spline('hill', 'Fern Ridge Drive', ['g0_1', [-440, 70], [-512, 60], [-586, 22, 'h1'], [-640, -48], [-622, -128], [-548, -170, 'h2'], [-486, -132], [-452, -64], [-424, -41], 'g0_0'], { grade: 0.15 });
  spline('hill', 'Cistern Lane', ['h1', [-640, 62], [-716, 104], [-706, 184], [-642, 238], [-582, 268], 'r1'], { grade: 0.14 });
  spline('hill', 'Goat Stairs', ['h2', [-596, -208], [-640, -250], 'r3'], { grade: 0.16 });
  spline('hill', "Widow's Walk", ['r2', [-890, 172], [-916, 196, 'w1']], { grade: 0.12 });
  spline('hill', 'Borehole Road', ['r4', [446, -414], [410, -396], [386, -384, 'p1']], { grade: 0.14, pin: (x, z) => (Math.hypot(x - 372, z + 372) < 67 ? 13.07 : undefined) });
  // Rim Road winds up the cone one and a quarter turns.
  const rim = ['g4_0', [60, -84]], a0 = 0.27, turns = 7.62, n = 26;
  for (let i = 0; i <= n; i++) {
    const a = a0 + (i / n) * turns, r = lerp(392, 101, Math.pow(i / n, 0.93));
    const p = [VOLCANO.x + Math.sin(a) * r, VOLCANO.z + Math.cos(a) * r]; if (i === n) p.push('v1'); rim.push(p);
  }
  spline('hill', 'Rim Road', rim, { passes: 34, grade: 0.13 });
  // Harp Bridge climbs over the strait to Gannet Field.
  const by = (x) => { const t = clamp((x - 432) / 356); return lerp(CITY_Y, 5, t) + 13.5 * Math.pow(Math.sin(Math.PI * t), 2); };
  spline('hwy', 'Harp Bridge', ['g7_2', [470, 180], [540, 180], [610, 180], [680, 180], [745, 180], [800, 180, 'a0']], { height: by, bridge: (x) => x > 474 && x < 742 });
  spline('hill', 'Gannet Road', [[800, -70, 'aN'], [800, 60], 'a0', [800, 290], [800, 400, 'aS']], { height: () => 5 });
}

/* ------------------------------------------------------------------ city blocks */

const KIND = [
  ['row', 'row', 'police', 'tower', 'tower', 'hospital', 'mid'],
  ['row', 'row', 'mid', 'park', 'bank', 'tower', 'mid'],
  ['row', 'mid', 'mid', null, 'tower', 'tower', 'ware'],
  ['row', 'paint', 'market', 'mid', 'carpark', 'guns', 'docks'],
  ['hotel', 'hotel', 'hotel', 'hotel', 'hotel', 'yard', null],
];
export const blocks = [], strips = [];
const blockGrid = [];
const hwX = (i) => ROAD[AVX.has(i) ? 'ave' : 'st'].hw, hwZ = (j) => ROAD[AVZ.has(j) ? 'ave' : 'st'].hw;

function makeBlocks() {
  for (let j = 0; j < 5; j++) { blockGrid.push([]); for (let i = 0; i < 7; i++) {
    const kind = KIND[j][i];
    if (!kind) { blockGrid[j][i] = blockGrid[j - 1][i]; continue; }
    const j2 = kind === 'park' || kind === 'docks' ? j + 2 : j + 1;
    const b = { id: blocks.length, i, j, kind, x0: XS[i] + hwX(i), x1: XS[i + 1] - hwX(i + 1), z0: ZS[j] + hwZ(j), z1: ZS[j2] - hwZ(j2), R: 5 };
    b.cx = (b.x0 + b.x1) / 2; b.cz = (b.z0 + b.z1) / 2; blocks.push(b); blockGrid[j][i] = b;
  } }
  // pavements along the outside of the outermost streets, broken where roads leave town
  const W = 4, L = XS[0] - hwX(0), Rr = XS[7] + hwX(7), Tp = ZS[0] - hwZ(0), B = ZS[5] + hwZ(5);
  const strip = (x0, z0, x1, z1) => strips.push({ x0, z0, x1, z1, R: 1.5 });
  strip(L - W, -31, L, 62); strip(L - W, 78, L, 279); strip(L - W, 301, L, B);
  strip(L, Tp - W, 52, Tp); strip(68, Tp - W, 409, Tp);
  strip(Rr, Tp + 2, Rr + W, 169); strip(Rr, 191, Rr + W, B);
  strip(L - W, B, 236, 529); strip(236, B, Rr + W, 529); // promenade, then the south quay
}

/** Height of paving above the road surface: 0 on asphalt, CURB on pavements and lots. */
export function curbAt(x, z) {
  const rise = (b) => {
    const dx = Math.min(x - b.x0, b.x1 - x), dz = Math.min(z - b.z0, b.z1 - z);
    if (dx <= 0 || dz <= 0) return 0;
    const d = dx < b.R && dz < b.R ? b.R - Math.hypot(b.R - dx, b.R - dz) : Math.min(dx, dz);
    return CURB * clamp(d / 0.22);
  };
  let i = -1, j = -1;
  for (let k = 0; k < 7; k++) if (x >= XS[k] && x < XS[k + 1]) { i = k; break; }
  for (let k = 0; k < 5; k++) if (z >= ZS[k] && z < ZS[k + 1]) { j = k; break; }
  if (i >= 0 && j >= 0) return rise(blockGrid[j][i]);
  for (const s of strips) { const r = rise(s); if (r) return r; }
  return 0;
}
export const blockAt = (x, z) => { for (const b of blocks) if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1) return b; return null; };
/** The paved rectangle where road and pavement heights replace the terrain mesh. */
export const cityRect = { x0: XS[0] - 10.5, x1: XS[7] + 10.5, z0: ZS[0] - 10.5, z1: 529 };

export function buildLayout() { gridRoads(); makeBlocks(); outerRoads(); }

/* ------------------------------------------------------------------ place names */

export function districtAt(x, z) {
  if (x > 640) return 'Gannet Field';
  if (x > 478 && x < 745 && Math.abs(z - 180) < 30) return 'Harp Bridge';
  const r = Math.hypot(x - VOLCANO.x, z - VOLCANO.z);
  if (r < 130) return 'Cindra Crater';
  if (z > 520 && x < 236) return 'The Strand';
  if ((x > 290 && z > 180 && x < 520) || (z > 520 && x < 520)) return 'Gantry Docks';
  if (x > -406 && x < 432 && z > -52 && z < 520) {
    if (z > 400) return x > 180 ? 'Netmakers Row' : 'Strand Boulevard';
    if (x < -180) return 'Lanternside';
    if (x > -60 && x < 60 && z > 70 && z < 290) return 'Tamarind Gardens';
    if (x > -60 && z < 290) return 'Highwater';
    return 'Kiln Market';
  }
  if (Math.hypot(x - 372, z + 372) < 130) return 'Thorne Geothermal';
  if (r < 430) return 'Mount Cindra';
  if (x < -870 && z > 150) return "Widow's Point";
  if (x < -420 && z > -260) return 'Fern Ridge';
  return 'The Shear Coast';
}
