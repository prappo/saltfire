import { Geo, TAU, clamp, lerp, rgb } from '../core/util.js';
import { ATTR, BUILD, Body, M, curve, surface } from './carmodels.js';

/**
 * The toys: planes, boats, a hovercraft, a balloon and the sillier things on wheels.
 * Same conventions as carmodels.js: +z forward, +y up, +x to the driver's left, y = 0
 * where the wheels (or the keel, at rest) meet the ground.
 */
const BLACK = '#15181a', DARK = '#0c0e0f', CREAM = '#f4efe2', ORANGE = '#f08a24', YELLOW = '#f6c531', STEEL = '#8c9498', CHROME = '#cfd6da', WHITE = [1, 1, 1];
const kit = () => { const g = new Geo(ATTR), G = new Geo(ATTR); return { g, G, m: (c, p = 0.5) => g.set('aM', c, p) }; };
const done = (k, wheelAt) => ({ body: k.g.build(), glass: k.G.count ? k.G.build() : null, wheelAt });

/** Rounded hull between a top and a bottom line; W, T and B are curves of z. v runs from keel to spine. */
const hull = (W, T, B, z0, z1, px = 0.8, py = 0.85) => (sd) => (u, v) => {
  const z = lerp(z0, z1, u), a = v * Math.PI, s = Math.max(0, Math.sin(a)), c = Math.cos(a);
  return [Math.pow(s, px) * W(z) * sd, lerp(B(z), T(z), 0.5 - 0.5 * Math.sign(c) * Math.pow(Math.abs(c), py)), z];
};
/** Skin both flanks of a hull in bands of colour, leaving glazed openings. Bands: [v0, v1, code, colour]; windows: [z0, z1, v0, v1]. */
function clad(k, P, z0, z1, bands, wins, nu, nv) {
  const { g, G, m } = k, at = (z) => (z - z0) / (z1 - z0), W = wins.map(([a, b, c, d]) => [at(a), at(b), c, d]), cuts = [...new Set([0, 1, ...W.flatMap((w) => [w[0], w[1]])])].sort((a, b) => a - b);
  for (const sd of [1, -1]) {
    const S = P(sd), o = { flip: sd > 0 }, n = (a, b, N) => Math.max(1, Math.round((b - a) * N));
    for (let i = 0; i < cuts.length - 1; i++) {
      const a = cuts[i], b = cuts[i + 1], w = W.find((q) => q[0] <= a + 1e-6 && q[1] >= b - 1e-6);
      for (const [v0, v1, code, col] of bands) for (const [c, d] of w ? [[v0, Math.min(v1, w[2])], [Math.max(v0, w[3]), v1]] : [[v0, v1]]) if (d > c + 1e-4) { m(code, 0); surface(g, S, a, b, n(a, b, nu), c, d, n(c, d, nv), col, o); }
      if (!w) continue; const e = 0.05 / (z1 - z0); surface(G, S, a, b, n(a, b, nu), w[2], w[3], n(w[2], w[3], nv), WHITE, { ...o, off: -0.004 }); m(M.TRIM, 0.55);
      for (const [x0, x1] of [[a - e, a + e], [b - e, b + e]]) surface(g, S, clamp(x0), clamp(x1), 1, w[2], w[3], n(w[2], w[3], nv), BLACK, { ...o, off: 0.007 }); surface(g, S, a, b, n(a, b, nu), w[2] - 0.014, w[2] + 0.014, 1, BLACK, { ...o, off: 0.007 }); if (w[3] < 0.99) surface(g, S, a, b, n(a, b, nu), w[3] - 0.014, w[3] + 0.014, 1, BLACK, { ...o, off: 0.007 });
    }
  }
}
/** A stripe laid on a hull between two stations and two heights. */
const stripe = (k, P, z0, z1, a, b, v0, v1, col, nu = 20, code = M.LIVERY) => { k.m(code, 0); for (const sd of [1, -1]) surface(k.g, P(sd), (a - z0) / (z1 - z0), (b - z0) / (z1 - z0), nu, v0, v1, 1, col, { flip: sd > 0, off: 0.006 }); };
/**
 * Wing panel with a real aerofoil section. `a` and `b` are root and tip: { x, y, z, c, t } with z at
 * the leading edge, c the chord and t the thickness. `fin` stands it upright.
 */
function foil(g, a, b, col, o = {}) {
  const N = o.n || 7, M2 = o.m || 1, th = (e) => 5 * (0.2969 * Math.sqrt(e) - 0.126 * e - 0.3516 * e * e + 0.2843 * e ** 3 - 0.1015 * e ** 4), q = (u, v, s) => {
    const e = 0.5 - 0.5 * Math.cos(Math.PI * clamp(u)), c = lerp(a.c, b.c, v), h = lerp(a.t, b.t, v) * th(e) * s + (o.camber || 0) * 4 * e * (1 - e), x = lerp(a.x, b.x, v), y = lerp(a.y, b.y, v), z = lerp(a.z, b.z, v) - e * c; return o.fin ? [x + h, y, z] : [x, y + h, z]; };
  const left = o.fin ? b.y < a.y : b.x > a.x; surface(g, (u, v) => q(u, v, 1), 0, 1, N, 0, 1, M2, col, { flip: left }); surface(g, (u, v) => q(u, v, -1), 0, 1, N, 0, 1, M2, o.under || col, { flip: !left });
  if (o.cap !== false) surface(g, (u, v) => { const lo = q(u, 1, -1), hi = q(u, 1, 1); return [lerp(lo[0], hi[0], v), lerp(lo[1], hi[1], v), lo[2]]; }, 0, 1, N, 0, 1, 1, col, { flip: !left });
}
/** Both wings at once. */
const pair = (g, a, b, col, o) => { for (const s of [1, -1]) foil(g, { ...a, x: a.x * s }, { ...b, x: b.x * s }, col, o); };
/** Surface of revolution about a line parallel to z. pts are [radius, z] with z rising. */
const lathe = (g, pts, cx, cy, seg, col, o = {}) => surface(g, (u, v) => { const f = v * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f)), t = f - i, r = lerp(pts[i][0], pts[i + 1][0], t), a = u * TAU; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r, lerp(pts[i][1], pts[i + 1][1], t)]; }, 0, 1, seg, 0, 1, (pts.length - 1) * (o.sub || 1), col, o);
/** Flat disc facing +z or -z. */
const plate = (g, x, y, z, r, seg, col, dir = 1) => { col = rgb(col); const c = g.vert(x, y, z, 0, 0, dir, col), id = []; for (let i = 0; i <= seg; i++) { const a = (i / seg) * TAU; id.push(g.vert(x + Math.cos(a) * r, y + Math.sin(a) * r, z, 0, 0, dir, col)); } for (let i = 0; i < seg; i++) dir > 0 ? g.i.push(c, id[i], id[i + 1]) : g.i.push(c, id[i + 1], id[i]); };
/** Friendly eyes. `f` turns them towards the front. */
function eyes(k, x, y, z, r, f = 0.35) {
  const { g, m } = k; for (const s of [1, -1]) { g.at(x * s, y, z, s * (Math.PI / 2 - f)); m(M.TRIM, 0.3); g.sphere(0, 0, 0, r, r * 1.12, r * 0.34, 14, 9, '#fbfaf4'); g.sphere(-s * r * 0.12, -r * 0.05, r * 0.17, r * 0.6, r * 0.7, r * 0.26, 12, 8, '#14181b'); g.sphere(-s * r * 0.3 + r * 0.1, r * 0.28, r * 0.36, r * 0.17, r * 0.17, r * 0.1, 7, 5, '#ffffff'); g.pop(); }
}
const wheelRim = (k, x, y, z, tilt = 0.35) => { const { g, m } = k; m(M.TRIM, 0.6); for (let i = 0; i < 12; i++) { const q = (t) => [x + Math.cos(t) * 0.17, y + Math.sin(t) * 0.16, z + Math.sin(t) * 0.16 * tilt]; g.bar(q((i / 12) * TAU), q(((i + 1) / 12) * TAU), 0.014, 5, BLACK, { cap: false, bottom: false }); } g.bar([x - 0.16, y, z], [x + 0.16, y, z], 0.013, 4, BLACK); g.bar([x, y, z], [x, y - 0.12, z + 0.28], 0.026, 5, BLACK); };
const seat = (k, x, y, z, w, col, back = 0.5) => { const { g, m } = k; m(M.TRIM, 0.8); g.box(x, y, z, w, 0.14, 0.48, col, { taper: 0.94 }); g.box(x, y + 0.12, z - 0.25, w * 0.96, back, 0.13, col, { shiftZ: -0.09, taperX: 0.86 }); };

/* ------------------------------------------------------------------ aeroplanes */

/** The fuselage, wing and round engine shared by the two propeller planes. */
function prop(lod, sea) {
  const k = kit(), { g, m } = k, up = sea ? 0.62 : 0, z0 = -3.4, z1 = 2.3, nose = rgb(sea ? '#f07c1e' : ORANGE), cream = rgb(CREAM), nu = lod ? 9 : 26, nv = lod ? 6 : 14;
  g.at(0, up, 0); k.G.at(0, up, 0);
  const W = curve([[-3.4, 0.07], [-2.4, 0.22], [-1.2, 0.44], [-0.3, 0.6], [0.9, 0.62], [1.7, 0.56], [2.3, 0.47]]), T = curve([[-3.4, 1.66], [-2.2, 1.7], [-1.3, 1.8], [-0.6, 2.18], [0.1, 2.32], [0.75, 2.28], [1.2, 1.94], [1.62, 1.66], [2.3, 1.6]]), B = curve([[-3.4, 1.46], [-2.2, 1.14], [-1.0, 0.86], [0.2, 0.75], [1.4, 0.74], [2.3, 0.78]]), P = hull(W, T, B, z0, z1);
  clad(k, P, z0, z1, [[0, 0.4, M.LIVERY, cream], [0.4, 1, M.PAINT, WHITE]], [[-0.62, -0.06, 0.6, 0.9], [0.02, 0.7, 0.57, 0.92], [0.78, 1.5, 0.52, 1]], nu, nv); stripe(k, P, z0, z1, -3.3, 2.28, 0.385, 0.425, nose); if (!lod) stripe(k, P, z0, z1, -3.2, 0.0, 0.3, 0.325, rgb('#2a7f86'), 14);
  // round engine: cowl, cylinders, spinner
  m(M.LIVERY, 0); lathe(g, [[0.44, 1.98], [0.53, 2.16], [0.555, 2.42], [0.53, 2.68], [0.47, 2.8], [0.415, 2.79], [0.39, 2.7]], 0, 1.19, lod ? 10 : 24, nose); lathe(g, [[0.562, 2.3], [0.562, 2.4]], 0, 1.19, lod ? 10 : 24, rgb(YELLOW)); m(M.TRIM, 0.9); plate(g, 0, 1.19, 2.66, 0.42, lod ? 8 : 18, DARK);
  if (!lod) { for (let i = 0; i < 7; i++) { const a = (i / 7) * TAU + 0.2; m(M.METAL, 0.45); g.bar([Math.cos(a) * 0.12, 1.19 + Math.sin(a) * 0.12, 2.7], [Math.cos(a) * 0.36, 1.19 + Math.sin(a) * 0.36, 2.7], 0.062, 7, '#7d868a'); } m(M.METAL, 0.3); g.bar([0.36, 0.86, 2.2], [0.44, 0.78, 1.7], 0.05, 8, '#6d767a'); g.bar([-0.36, 0.86, 2.2], [-0.44, 0.78, 1.7], 0.05, 8, '#6d767a'); }
  m(M.LIVERY, 0); lathe(g, [[0.17, 2.72], [0.165, 2.86], [0.1, 3.04], [0.02, 3.12]], 0, 1.19, lod ? 8 : 14, rgb(YELLOW));
  // a high wing with coloured tips, struts and lamps
  const wy = 2.33; m(M.LIVERY, 0); pair(g, { x: 0, y: wy, z: 1.02, c: 1.5, t: 0.19 }, { x: 3.7, y: wy + 0.1, z: 0.98, c: 1.36, t: 0.16 }, cream, { camber: 0.05, cap: false, n: lod ? 4 : 8 }); m(M.PAINT, 0); pair(g, { x: 3.7, y: wy + 0.1, z: 0.98, c: 1.36, t: 0.16 }, { x: 4.9, y: wy + 0.15, z: 0.84, c: 1.05, t: 0.11 }, WHITE, { camber: 0.05, n: lod ? 4 : 8 });
  m(M.LIVERY, 0); pair(g, { x: 3.62, y: wy + 0.099, z: 0.985, c: 1.375, t: 0.172 }, { x: 3.76, y: wy + 0.103, z: 0.98, c: 1.365, t: 0.17 }, nose, { camber: 0.05, cap: false, n: lod ? 4 : 8 }); m(M.METAL, 0.4); for (const s of [1, -1]) { g.beam([0.56 * s, 0.98, 0.55], [2.5 * s, wy + 0.03, 0.62], 0.09, 0.035, STEEL); g.beam([0.52 * s, 0.98, -0.25], [2.5 * s, wy + 0.03, 0.0], 0.07, 0.03, STEEL); } if (!lod) { m(M.TRIM, 0.9); for (const s of [1, -1]) g.box(2.6 * s, wy + 0.035, -0.32, 2.0, 0.012, 0.02, DARK); }
  m(M.IND_L, 0); g.sphere(-4.92, wy + 0.16, 0.5, 0.05, 0.05, 0.1, 6, 4, '#4bd07c'); m(M.TAIL, 0); g.sphere(4.92, wy + 0.16, 0.5, 0.05, 0.05, 0.1, 6, 4, '#c8321e');
  // tail
  m(M.LIVERY, 0); pair(g, { x: 0, y: 1.62, z: -2.5, c: 0.95, t: 0.1 }, { x: 1.7, y: 1.66, z: -2.72, c: 0.68, t: 0.07 }, cream, { n: lod ? 3 : 6 }); m(M.PAINT, 0); foil(g, { x: 0, y: 1.6, z: -2.05, c: 1.4, t: 0.12 }, { x: 0, y: 2.86, z: -2.86, c: 0.74, t: 0.08 }, WHITE, { fin: true, n: lod ? 3 : 7 }); m(M.LIVERY, 0); foil(g, { x: 0, y: 2.32, z: -2.51, c: 1.03, t: 0.112 }, { x: 0, y: 2.5, z: -2.63, c: 0.94, t: 0.106 }, nose, { fin: true, n: lod ? 3 : 7, cap: false });
  if (!lod) { m(M.TRIM, 0.85); g.box(0, 0.8, 0.35, 1.02, 0.04, 1.9, '#2a2d30'); for (const x of [0.29, -0.29]) seat(k, x, 0.94, 0.4, 0.44, '#7a4a2c', 0.55); m(M.TRIM, 0.7); g.box(0, 1.28, 1.24, 0.98, 0.34, 0.26, '#1c1f21', { shiftZ: 0.06 }); wheelRim(k, 0.29, 1.5, 0.92); m(M.TRIM, 0.4); for (let i = 0; i < 5; i++) plate(g, -0.34 + i * 0.17, 1.5, 1.1, 0.055, 8, i % 2 ? '#e8e4d8' : '#9fd0d4', -1); }
  eyes(k, 0.515, 1.4, 1.86, lod ? 0.13 : 0.15, 0.55);
  g.pop(); k.G.pop();
  if (!sea) { // three legs with teardrop covers
    m(M.METAL, 0.4); for (const s of [1, -1]) g.beam([0.5 * s, 0.92, -0.3], [1.02 * s, 0.32, -0.45], 0.1, 0.045, STEEL); g.beam([0, 0.8, 1.95], [0, 0.34, 2.02], 0.07, 0.07, STEEL); m(M.PAINT, 0); for (const s of [1, -1]) g.sphere(1.05 * s, 0.33, -0.5, 0.135, 0.2, 0.48, lod ? 6 : 12, lod ? 4 : 8, WHITE); g.sphere(0, 0.33, 1.98, 0.115, 0.18, 0.4, lod ? 6 : 12, lod ? 4 : 8, WHITE);
  } else { // floats, like very large shoes
    const fw = curve([[-3.0, 0.12], [-1.4, 0.34], [0.6, 0.42], [2.0, 0.34], [2.9, 0.05]]), ft = curve([[-3.0, 0.62], [0, 0.66], [2.0, 0.66], [2.9, 0.6]]), fb = curve([[-3.0, 0.5], [-0.4, 0.06], [-0.3, -0.06], [1.4, -0.08], [2.4, 0.16], [2.9, 0.52]]), F = hull(fw, ft, fb, -3.0, 2.9, 0.7, 0.7);
    for (const x of [1.25, -1.25]) { g.at(x, 0, 0); clad(k, F, -3.0, 2.9, [[0, 0.5, M.LIVERY, rgb('#f07c1e')], [0.5, 1, M.LIVERY, rgb(YELLOW)]], [], lod ? 7 : 18, lod ? 4 : 8); g.pop(); m(M.METAL, 0.4); for (const z of [1.2, -0.75]) { g.beam([x, 0.62, z], [0.5 * Math.sign(x), 1.5, z * 0.85], 0.08, 0.035, STEEL); g.beam([x, 0.62, z], [0.3 * Math.sign(-x) * 0, 1.42, z * 0.85], 0.05, 0.03, STEEL); } } g.beam([1.25, 0.62, 1.2], [-1.25, 0.62, 1.2], 0.06, 0.04, STEEL); g.beam([1.25, 0.62, -0.75], [-1.25, 0.62, -0.75], 0.06, 0.04, STEEL);
  }
  return done(k, [0.29, 1.58 + up, 0.94]);
}

function jet(lod) {
  const k = kit(), { g, m } = k, z0 = -3.9, z1 = 4.4, nu = lod ? 10 : 30, nv = lod ? 6 : 14, white = rgb('#f4f1ea'), orange = rgb('#f26a1b');
  const W = curve([[-3.9, 0.42], [-3, 0.55], [-1.5, 0.64], [0.2, 0.62], [1.6, 0.54], [2.8, 0.36], [3.8, 0.15], [4.4, 0.02]]), T = curve([[-3.9, 1.66], [-2.5, 1.76], [-0.8, 1.82], [0.8, 1.72], [2.2, 1.5], [3.4, 1.28], [4.4, 1.1]]), B = curve([[-3.9, 0.86], [-2, 0.7], [0, 0.66], [2, 0.74], [3.4, 0.9], [4.4, 1.06]]), P = hull(W, T, B, z0, z1, 0.75, 0.9);
  clad(k, P, z0, z1, [[0, 0.36, M.LIVERY, white], [0.36, 1, M.PAINT, WHITE]], [], nu, nv); stripe(k, P, z0, z1, -3.8, 4.2, 0.35, 0.4, orange, 26); stripe(k, P, z0, z1, 3.1, 4.38, 0, 1, orange, 6); if (!lod) stripe(k, P, z0, z1, -3.6, 0.8, 0.46, 0.5, white, 16);
  // bubble canopy
  const cw = curve([[-1.0, 0.12], [-0.4, 0.36], [0.6, 0.45], [1.6, 0.36], [2.35, 0.06]]), ct = curve([[-1.0, 1.84], [-0.3, 2.3], [0.5, 2.5], [1.3, 2.32], [2.35, 1.5]]), cb = curve([[-1.0, 1.72], [1, 1.6], [2.35, 1.42]]), C = hull(cw, ct, cb, -1.0, 2.35, 0.7, 0.9); for (const sd of [1, -1]) { surface(k.G, C(sd), 0, 1, lod ? 6 : 16, 0.32, 1, lod ? 4 : 8, WHITE, { flip: sd > 0 }); m(M.TRIM, 0.5); surface(g, C(sd), 0, 1, lod ? 6 : 16, 0.28, 0.36, 1, BLACK, { flip: sd > 0, off: 0.008 }); for (const u of [0.3, 0.68]) surface(g, C(sd), u - 0.012, u + 0.012, 1, 0.32, 1, lod ? 3 : 8, BLACK, { flip: sd > 0, off: 0.008 }); }
  if (!lod) { seat(k, 0, 1.1, 0.72, 0.46, '#2d3a44', 0.75); m(M.TRIM, 0.7); g.box(0, 1.42, 1.62, 0.62, 0.3, 0.3, '#1c1f21', { shiftZ: 0.08 }); wheelRim(k, 0, 1.68, 1.3); }
  // cheeks for the engine to breathe through
  for (const s of [1, -1]) { m(M.PAINT, 0); g.bar([0.6 * s, 1.22, 0.75], [0.52 * s, 1.24, -2.6], 0.3, lod ? 8 : 16, WHITE, { r1: 0.2, cap: false, bottom: false }); m(M.LIVERY, 0); g.bar([0.6 * s, 1.22, 0.78], [0.6 * s, 1.22, 0.62], 0.31, lod ? 8 : 16, orange, { r1: 0.31, cap: false, bottom: false }); m(M.TRIM, 0.9); plate(g, 0.6 * s, 1.22, 0.7, 0.29, lod ? 8 : 16, DARK); }
  m(M.PAINT, 0); pair(g, { x: 0.45, y: 1.0, z: 0.7, c: 2.6, t: 0.2 }, { x: 3.2, y: 1.06, z: -1.05, c: 1.2, t: 0.1 }, WHITE, { cap: false, n: lod ? 4 : 8 }); m(M.LIVERY, 0); pair(g, { x: 3.2, y: 1.06, z: -1.05, c: 1.2, t: 0.1 }, { x: 3.72, y: 1.08, z: -1.4, c: 0.92, t: 0.08 }, white, { n: lod ? 4 : 8 }); for (const s of [1, -1]) lathe(g, [[0.03, -2.6], [0.12, -2.2], [0.14, -1.6], [0.12, -0.9], [0.02, -0.5]], 3.76 * s, 1.08, lod ? 6 : 12, orange);
  m(M.PAINT, 0); for (const s of [1, -1]) { foil(g, { x: 0.42 * s, y: 1.55, z: -2.05, c: 1.6, t: 0.11 }, { x: 0.84 * s, y: 2.5, z: -2.95, c: 0.98, t: 0.08 }, WHITE, { fin: true, cap: false, n: lod ? 3 : 7 }); } m(M.LIVERY, 0); for (const s of [1, -1]) foil(g, { x: 0.84 * s, y: 2.5, z: -2.95, c: 0.98, t: 0.08 }, { x: 0.94 * s, y: 2.76, z: -3.2, c: 0.8, t: 0.06 }, orange, { fin: true, n: lod ? 3 : 7 }); m(M.PAINT, 0); pair(g, { x: 0.38, y: 1.28, z: -2.7, c: 1.25, t: 0.09 }, { x: 1.85, y: 1.3, z: -3.4, c: 0.7, t: 0.06 }, WHITE, { n: lod ? 3 : 6 });
  m(M.METAL, 0.35); lathe(g, [[0.31, -4.3], [0.38, -4.1], [0.44, -3.85]], 0, 1.26, lod ? 10 : 20, '#6d757a'); m(M.TRIM, 0.9); lathe(g, [[0.3, -3.92], [0.3, -4.29]].reverse(), 0, 1.26, lod ? 8 : 16, '#1a1412', { flip: true }); m(M.SIGN, 0); plate(g, 0, 1.26, -4.0, 0.3, lod ? 8 : 16, '#ff8a2a', -1);
  m(M.METAL, 0.4); g.beam([0, 0.8, 2.5], [0, 0.3, 2.56], 0.08, 0.08, STEEL); for (const s of [1, -1]) g.beam([0.55 * s, 0.95, -0.75], [0.98 * s, 0.3, -0.8], 0.1, 0.06, STEEL); m(M.IND_L, 0); g.sphere(-3.9, 1.08, -1.3, 0.05, 0.05, 0.09, 6, 4, '#4bd07c'); m(M.TAIL, 0); g.sphere(3.9, 1.08, -1.3, 0.05, 0.05, 0.09, 6, 4, '#c8321e'); m(M.HEAD, 0); g.sphere(0, 0.84, 2.85, 0.1, 0.08, 0.1, 8, 5, '#e6edf0');
  return done(k, [0, 1.76, 1.34]);
}

/* ------------------------------------------------------------------ on the water */

/** V-shaped hull: planing bottom, then sides up to the deck. */
const vee = (W, K, D, L) => (sd) => (u, v) => { const z = lerp(-L, L, u), w = W(z), a = K(z), d = D(z), c = lerp(a, d, 0.42); return v < 0.45 ? [w * 0.86 * (v / 0.45) * sd, lerp(a, c, (v / 0.45) ** 1.1), z] : [lerp(w * 0.86, w, (v - 0.45) / 0.55) * sd, lerp(c, d, (v - 0.45) / 0.55), z]; };

function speedboat(lod) {
  const k = kit(), { g, G, m } = k, L = 4.2, white = rgb('#f6f2e8'), flash = rgb(YELLOW), nu = lod ? 9 : 26;
  const W = curve([[-4.2, 1.06], [-1.6, 1.2], [0.8, 1.12], [2.6, 0.72], [3.75, 0.2], [4.2, 0.015]]), K = curve([[-4.2, -0.28], [0, -0.42], [2.2, -0.32], [3.5, 0.16], [4.2, 0.72]]), D = curve([[-4.2, 0.72], [0, 0.78], [2.5, 0.92], [4.2, 1.0]]), P = vee(W, K, D, L);
  for (const sd of [1, -1]) { const o = { flip: sd > 0 }; m(M.PAINT, 0); surface(g, P(sd), 0, 1, nu, 0.45, 1, 4, WHITE, o); m(M.LIVERY, 0); surface(g, P(sd), 0, 1, nu, 0, 0.45, 3, white, o); surface(g, P(sd), 0.02, 0.98, nu, 0.92, 0.985, 1, white, { ...o, off: 0.006 }); surface(g, P(sd), 0.02, 0.98, nu, 0.46, 0.5, 1, white, { ...o, off: 0.006 });
    for (const [a, b, c, d] of [[0.3, 0.62, 0.72, 0.6], [0.52, 0.82, 0.84, 0.72]]) surface(g, (u, v) => P(sd)(lerp(a, b, u) + (v - 0.5) * 0.05, lerp(c, d, u) + (v - 0.5) * 0.1 * (1 - u * 0.75)), 0, 1, lod ? 3 : 8, 0, 1, 1, flash, { ...o, off: 0.008 }); } // a lightning flash in two strokes
  const deck = (u, v) => { const z = lerp(-L, L, v), w = W(z); return [(1 - 2 * u) * w, D(z) + 0.12 * (1 - (2 * u - 1) ** 2) * clamp((z + 1) / 3), z]; }, v0 = (0.95 + L) / (2 * L), v1 = (-1.95 + L) / (2 * L); m(M.LIVERY, 0); surface(g, deck, 0, 1, lod ? 4 : 10, v0, 1, lod ? 4 : 12, white); m(M.PAINT, 0); surface(g, deck, 0.36, 0.64, 4, v0, 0.985, lod ? 3 : 10, WHITE, { off: 0.006 }); m(M.LIVERY, 0); for (const [a, b] of [[0.33, 0.352], [0.648, 0.67]]) surface(g, deck, a, b, 1, v0, 0.975, lod ? 3 : 10, flash, { off: 0.007 }); for (const [a, b] of [[0, 0.12], [0.88, 1]]) surface(g, deck, a, b, 1, v1, v0, 5, white); surface(g, deck, 0, 1, 4, 0, v1, 4, white);
  // cockpit
  m(M.TRIM, 0.85); g.quad([-0.94, 0.16, 0.95], [0.94, 0.16, 0.95], [0.94, 0.16, -1.95], [-0.94, 0.16, -1.95], '#2f3436'); m(M.LIVERY, 0); const wall = rgb('#e2ddcf'); for (const sd of [1, -1]) { const q = [[0.94 * sd, 0.16, 0.95], [0.94 * sd, 0.16, -1.95], [0.94 * sd, 0.79, -1.95], [0.94 * sd, 0.82, 0.95]]; g.quad(...(sd > 0 ? q : q.reverse()), wall); } g.quad([-0.94, 0.16, -1.95], [0.94, 0.16, -1.95], [0.94, 0.79, -1.95], [-0.94, 0.79, -1.95], wall); g.quad([0.94, 0.16, 0.95], [-0.94, 0.16, 0.95], [-0.94, 0.86, 0.95], [0.94, 0.86, 0.95], wall); g.quad([-1.06, -0.02, -4.2], [-1.06, 0.73, -4.2], [1.06, 0.73, -4.2], [1.06, -0.02, -4.2], white);
  for (const x of [0.46, -0.46]) seat(k, x, 0.36, -0.42, 0.54, '#f3efe6', 0.62); seat(k, 0, 0.32, -1.5, 1.6, '#f3efe6', 0.46); m(M.TRIM, 0.6); g.box(0.46, 0.55, 0.62, 0.74, 0.34, 0.5, BLACK, { shiftZ: 0.12 }); if (!lod) { wheelRim(k, 0.46, 1.0, 0.16); m(M.TRIM, 0.4); for (let i = 0; i < 3; i++) plate(g, 0.3 + i * 0.16, 0.8, 0.368, 0.06, 8, '#d9e6e6', -1); }
  const shield = (u, v) => { const c = 1 - 2 * u; return [c * lerp(0.98, 0.8, v), 0.84 + v * 0.42, 1.0 + 0.55 * (1 - c * c) - v * 0.55]; }; surface(G, shield, 0, 1, lod ? 5 : 12, 0, 1, 2, WHITE); m(M.METAL, 0.25); if (!lod) for (let i = 0; i < 10; i++) g.bar(shield(i / 10, 1), shield((i + 1) / 10, 1), 0.016, 5, CHROME, { cap: false, bottom: false });
  // engines you can see, and a wing nobody needs
  m(M.METAL, 0.3); g.box(0, 0.8, -2.75, 0.95, 0.22, 1.1, '#5a6266', { taper: 0.9 }); for (const s of [1, -1]) for (let i = 0; i < 4; i++) g.bar([0.3 * s, 0.94, -2.4 - i * 0.24], [0.62 * s, 1.2, -2.5 - i * 0.24], 0.055, lod ? 5 : 8, CHROME, { r1: 0.07 }); m(M.LIVERY, 0); g.box(0, 1.02, -2.75, 0.5, 0.16, 0.8, flash, { taper: 0.8 });
  m(M.PAINT, 0); pair(g, { x: 0, y: 1.72, z: -3.0, c: 0.7, t: 0.1 }, { x: 1.18, y: 1.72, z: -3.06, c: 0.6, t: 0.08 }, WHITE, { n: lod ? 3 : 7 }); m(M.LIVERY, 0); for (const s of [1, -1]) { foil(g, { x: 0.86 * s, y: 0.72, z: -2.7, c: 0.75, t: 0.08 }, { x: 0.86 * s, y: 1.72, z: -3.05, c: 0.5, t: 0.07 }, white, { fin: true, cap: false, n: lod ? 3 : 6 }); g.box(1.2 * s, 1.52, -3.35, 0.04, 0.42, 0.72, flash, { taperZ: 0.8, shiftZ: -0.05 }); }
  for (const x of [0.42, -0.42]) { m(M.METAL, 0.35); g.box(x, -0.36, -4.4, 0.12, 0.62, 0.36, '#50585b'); g.bar([x, -0.28, -4.5], [x, -0.28, -4.72], 0.12, 8, CHROME, { r1: 0.05 }); } m(M.HEAD, 0); g.sphere(0, 1.06, 3.7, 0.06, 0.05, 0.1, 7, 5, '#e6edf0'); m(M.TAIL, 0); g.box(0.8, 0.62, -4.21, 0.3, 0.07, 0.03, '#a3140f'); g.box(-0.8, 0.62, -4.21, 0.3, 0.07, 0.03, '#a3140f');
  return done(k, [0.46, 1.0, 0.16]);
}

function jetski(lod) {
  const k = kit(), { g, m } = k, L = 1.5, cream = rgb('#f6f2e8'), nu = lod ? 7 : 20; const W = curve([[-1.5, 0.46], [-0.6, 0.54], [0.3, 0.5], [1.0, 0.32], [1.5, 0.03]]), K = curve([[-1.5, -0.2], [0, -0.28], [0.9, -0.1], [1.5, 0.34]]), D = curve([[-1.5, 0.34], [0, 0.38], [1.0, 0.48], [1.5, 0.54]]), P = vee(W, K, D, L);
  for (const sd of [1, -1]) { const o = { flip: sd > 0 }; m(M.PAINT, 0); surface(g, P(sd), 0, 1, nu, 0.45, 1, 3, WHITE, o); m(M.LIVERY, 0); surface(g, P(sd), 0, 1, nu, 0, 0.45, 3, cream, o); surface(g, P(sd), 0.03, 0.96, nu, 0.62, 0.7, 1, cream, { ...o, off: 0.006 }); m(M.TRIM, 0.85); surface(g, P(sd), 0, 0.99, nu, 0.94, 1.0, 1, BLACK, { ...o, off: 0.012 }); }
  m(M.TRIM, 0.9); surface(g, (u, v) => { const z = lerp(-L, L, v), w = W(z); return [(1 - 2 * u) * w, D(z), z]; }, 0, 1, 4, 0, 1, lod ? 6 : 12, '#2a2f31'); g.quad([-0.46, 0.0, -1.5], [-0.46, 0.35, -1.5], [0.46, 0.35, -1.5], [0.46, 0.0, -1.5], BLACK);
  // saddle, then the head of the tadpole
  const sw = curve([[-1.25, 0.16], [-0.8, 0.22], [0.0, 0.17], [0.35, 0.14]]), st = curve([[-1.25, 0.7], [-0.9, 0.82], [-0.3, 0.84], [0.1, 0.8], [0.35, 0.78]]), S = hull(sw, st, () => 0.3, -1.25, 0.35, 0.45, 0.6); m(M.TRIM, 0.75); for (const sd of [1, -1]) { surface(g, S(sd), 0, 1, lod ? 5 : 12, 0.55, 1, 5, '#22282b', { flip: sd > 0 }); } m(M.PAINT, 0); for (const sd of [1, -1]) surface(g, S(sd), 0, 1, lod ? 5 : 12, 0, 0.55, 3, WHITE, { flip: sd > 0 });
  const hw = curve([[0.2, 0.18], [0.55, 0.32], [0.95, 0.3], [1.32, 0.04]]), ht = curve([[0.2, 0.86], [0.55, 1.0], [0.95, 0.86], [1.32, 0.52]]), H = hull(hw, ht, (z) => D(z) - 0.02, 0.2, 1.32, 0.7, 0.8); m(M.PAINT, 0); for (const sd of [1, -1]) surface(g, H(sd), 0, 1, lod ? 5 : 12, 0, 1, lod ? 5 : 9, WHITE, { flip: sd > 0 }); m(M.LIVERY, 0); for (const sd of [1, -1]) surface(g, H(sd), 0.5, 0.96, 6, 0.16, 0.24, 1, rgb('#22282b'), { flip: sd > 0, off: 0.006 }); eyes(k, 0.25, 0.84, 0.9, lod ? 0.1 : 0.12, 0.95);
  m(M.TRIM, 0.6); g.bar([0, 0.94, 0.5], [0, 1.03, 0.34], 0.045, 7, BLACK); g.bar([0.36, 1.04, 0.24], [-0.36, 1.04, 0.24], 0.02, 6, BLACK); for (const s of [1, -1]) g.bar([0.24 * s, 1.04, 0.245], [0.38 * s, 1.035, 0.23], 0.028, 7, '#f26a1b'); m(M.TRIM, 0.3); g.box(0, 0.98, 0.52, 0.22, 0.05, 0.16, '#2c6e74'); m(M.METAL, 0.35); g.bar([0, 0.04, -1.48], [0, 0.04, -1.66], 0.1, 10, STEEL, { r1: 0.075 }); m(M.TAIL, 0); g.box(0, 0.62, -1.28, 0.2, 0.05, 0.05, '#a3140f');
  return done(k, [0, 1.0, 0.28]);
}

function hover(lod) {
  const k = kit(), { g, G, m } = k, sg = (c) => Math.sign(c), ring = (rx, rz, a) => { const c = Math.cos(a), s = Math.sin(a), e = 0.58; return [sg(c) * Math.abs(c) ** e * rx, sg(s) * Math.abs(s) ** e * rz]; }, nu = lod ? 20 : 56, cream = rgb('#f6f2e8');
  // rubber skirt, gathered like a duvet
  m(M.TRIM, 0.88); surface(g, (u, v) => { const a = u * TAU, b = lerp(-1.45, 1.35, v), puff = 0.3 * (1 + (lod ? 0 : 0.09 * Math.cos(a * 22))) , [x, z] = ring(1.08 + Math.cos(b) * puff, 2.35 + Math.cos(b) * puff, a); return [x, 0.31 + Math.sin(b) * 0.3, z]; }, 0, 1, nu, 0, 1, lod ? 4 : 8, '#262b2e', { flip: true });
  m(M.PAINT, 0); surface(g, (u, v) => { const a = u * TAU, [x, z] = ring(lerp(1.26, 1.12, v), lerp(2.5, 2.36, v), a); return [x, lerp(0.56, 0.74, v), z]; }, 0, 1, nu, 0, 1, 2, WHITE, { flip: true }); m(M.LIVERY, 0); surface(g, (u, v) => { const a = u * TAU, [x, z] = ring(lerp(1.275, 1.24, v), lerp(2.515, 2.48, v), a); return [x, lerp(0.555, 0.61, v), z]; }, 0, 1, nu, 0, 1, 1, rgb(YELLOW), { flip: true });
  m(M.TRIM, 0.85); surface(g, (u, v) => { const [x, z] = ring(1.12 * v, 2.36 * v, u * TAU); return [x, 0.735, z]; }, 0, 1, lod ? 20 : 40, 0.02, 1, 3, '#7a8083');
  // nose, windscreen and seats
  const nw = curve([[0.55, 0.92], [1.4, 0.86], [2.2, 0.4], [2.36, 0.1]]), nt = curve([[0.55, 1.16], [1.2, 1.12], [2.0, 0.88], [2.36, 0.74]]), N = hull(nw, nt, () => 0.7, 0.55, 2.36, 0.5, 0.6); m(M.PAINT, 0); for (const sd of [1, -1]) surface(g, N(sd), 0, 1, lod ? 5 : 12, 0.3, 1, lod ? 4 : 8, WHITE, { flip: sd > 0 }); m(M.LIVERY, 0); for (const sd of [1, -1]) surface(g, N(sd), 0.05, 0.92, 8, 0.5, 0.57, 1, cream, { flip: sd > 0, off: 0.006 }); eyes(k, 0.46, 1.0, 1.86, 0.15, 0.95);
  const shield = (u, v) => { const c = 1 - 2 * u; return [c * lerp(0.88, 0.74, v), 1.12 + v * 0.5, 0.72 + 0.34 * (1 - c * c) - v * 0.4]; }; surface(G, shield, 0, 1, lod ? 4 : 10, 0, 1, 2, WHITE); m(M.METAL, 0.3); if (!lod) for (let i = 0; i < 8; i++) g.bar(shield(i / 8, 1), shield((i + 1) / 8, 1), 0.016, 5, CHROME, { cap: false, bottom: false });
  for (const x of [0.38, -0.38]) seat(k, x, 0.82, 0.08, 0.5, '#f26a1b', 0.56); m(M.TRIM, 0.7); g.box(0.38, 0.86, 0.6, 0.6, 0.34, 0.3, BLACK, { shiftZ: 0.06 }); if (!lod) wheelRim(k, 0.38, 1.36, 0.5); m(M.PAINT, 0); for (const s of [1, -1]) g.box(0.98 * s, 0.74, -0.35, 0.14, 0.34, 1.7, WHITE, { taperX: 0.6 });
  // the fan, its duct and two rudders
  const fy = 1.72, fz = -1.72; m(M.LIVERY, 0); lathe(g, [[0.9, -2.0], [0.98, -1.9], [1.0, -1.66], [0.96, -1.46], [0.88, -1.42]], 0, fy, lod ? 14 : 30, cream); lathe(g, [[0.9, -2.0], [0.86, -1.7], [0.88, -1.42]], 0, fy, lod ? 14 : 30, rgb('#d9d2c0'), { flip: true }); lathe(g, [[1.003, -1.72], [1.003, -1.6]], 0, fy, lod ? 14 : 30, rgb(YELLOW)); m(M.METAL, 0.4); for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU + Math.PI / 2; g.bar([0, fy, fz + 0.24], [Math.cos(a) * 0.9, fy + Math.sin(a) * 0.9, fz + 0.24], 0.022, 5, STEEL); } g.box(0, 0.74, -1.62, 0.5, 0.42, 0.7, '#50585b', { taper: 0.8 }); for (const s of [1, -1]) g.beam([0.62 * s, 0.74, -1.7], [0.66 * s, 1.06, -1.7], 0.08, 0.2, STEEL); m(M.PAINT, 0); for (const s of [1, -1]) foil(g, { x: 0.34 * s, y: 0.95, z: -2.02, c: 0.5, t: 0.07 }, { x: 0.34 * s, y: 2.48, z: -2.02, c: 0.5, t: 0.07 }, WHITE, { fin: true, n: lod ? 3 : 5 });
  m(M.HEAD, 0); for (const s of [1, -1]) g.sphere(0.78 * s, 0.98, 1.4, 0.09, 0.09, 0.1, 8, 6, '#e6edf0'); m(M.TAIL, 0); for (const s of [1, -1]) g.sphere(0.85 * s, 0.82, -2.18, 0.06, 0.06, 0.05, 7, 5, '#a3140f');
  return done(k, [0.38, 1.36, 0.5]);
}

function balloon(lod) {
  const k = kit(), { g, m } = k, R = curve([[0, 0.85], [0.1, 1.55], [0.28, 3.3], [0.5, 4.55], [0.68, 4.8], [0.84, 4.0], [0.95, 2.2], [1, 0.02]]), y0 = 4.1, H = 10.4, cols = ['#f08a24', '#f4efe2', '#e2543a', '#f6c531'].map(rgb), n = 16;
  m(M.LIVERY, 0); for (let i = 0; i < n; i++) surface(g, (u, v) => { const a = u * TAU, puff = 1 + 0.035 * Math.sin(((u * n) % 1) * Math.PI), r = R(v) * puff; return [Math.cos(a) * r, y0 + v * H, Math.sin(a) * r]; }, i / n, (i + 1) / n - 1e-4, lod ? 1 : 3, 0, 1, lod ? 8 : 18, cols[i % 4], { flip: true }); m(M.LIVERY, 0); surface(g, (u, v) => { const a = u * TAU, t = lerp(0.42, 0.5, v), r = R(t) * 1.045; return [Math.cos(a) * r, y0 + t * H, Math.sin(a) * r]; }, 0, 1, lod ? 16 : 48, 0, 1, 1, rgb('#1d7f86'), { flip: true });
  m(M.TRIM, 0.9); surface(g, (u, v) => { const a = u * TAU, r = R(v * 0.5) * 0.985; return [Math.cos(a) * r, y0 + v * 0.5 * H, Math.sin(a) * r]; }, 0, 1, lod ? 10 : 24, 0, 1, lod ? 3 : 8, '#8a4a22'); // the inside, seen from the basket
  const wick = '#a8743c', w = 0.78, h = 1.05; m(M.TRIM, 0.9); for (const s of [1, -1]) { g.box(w * s, 0.08, 0, 0.1, h, w * 2 + 0.1, wick); g.box(0, 0.08, w * s, w * 2, h, 0.1, wick); if (!lod) for (let i = 0; i < 4; i++) { g.box((w + 0.055) * s, 0.2 + i * 0.24, 0, 0.012, 0.05, w * 2 + 0.12, '#7d5228'); g.box(0, 0.2 + i * 0.24, (w + 0.055) * s, w * 2 + 0.12, 0.05, 0.012, '#7d5228'); } } g.box(0, 0.04, 0, w * 2, 0.08, w * 2, '#6b4522', { bottom: true }); g.box(0.02, 0.08, -0.46, 0.8, 0.47, 0.42, '#c99a5b'); g.box(0.02, 0.55, -0.46, 0.84, 0.07, 0.46, '#b5813f'); for (const x of [-0.22, 0.26]) g.box(x, 0.1, -0.46, 0.06, 0.53, 0.475, '#5a3418'); m(M.TRIM, 0.6); for (const s of [1, -1]) { g.bar([w * s, h + 0.1, -w], [w * s, h + 0.1, w], 0.07, 8, '#c4402c'); g.bar([-w, h + 0.1, w * s], [w, h + 0.1, w * s], 0.07, 8, '#c4402c'); }
  m(M.METAL, 0.35); for (const a of [1, -1]) for (const b of [1, -1]) { g.bar([w * a, h + 0.1, w * b], [0.42 * a, 2.62, 0.42 * b], 0.025, 6, STEEL); g.bar([0.42 * a, 2.62, 0.42 * b], [0.62 * a, y0 + 0.05, 0.62 * b], 0.012, 4, '#2a2d30'); g.bar([w * a, h + 0.1, w * b], [0.8 * a, y0 + 0.4, 0.8 * b], 0.01, 4, '#2a2d30'); } g.bar([0.42, 2.62, 0.42], [-0.42, 2.62, 0.42], 0.025, 6, STEEL); g.bar([0.42, 2.62, -0.42], [-0.42, 2.62, -0.42], 0.025, 6, STEEL); g.bar([0.42, 2.62, 0], [-0.42, 2.62, 0], 0.03, 6, STEEL); g.cyl(0.18, 2.5, 0, 0.11, 0.14, 0.42, 10, CHROME); g.cyl(-0.18, 2.5, 0, 0.11, 0.14, 0.42, 10, CHROME); m(M.TRIM, 0.7); for (const s of [1, -1]) for (let i = 0; i < 3; i++) g.sphere((w + 0.16) * s, 0.62, -0.5 + i * 0.5, 0.13, 0.2, 0.13, 8, 6, i % 2 ? '#e8dfc6' : '#c9b78e');
  return done(k, [0, 1.3, 0.3]);
}

/* ------------------------------------------------------------------ on wheels */

function monster(lod) {
  const up = 0.84, L = 4.8, shift = (c) => c.map(([z, y]) => [z, y + up]);
  const b = new Body({
    L, W: 1.96, wr: 0.8, ww: 0.6, archGap: 0.12, zf: 1.52, zr: -1.46, tx: 1.14, prof: [[0, 0.95], [0.1, 0.978], [0.5, 1], [0.8, 0.998], [0.94, 0.985], [1, 0.955]], crown: 4.2,
    top: shift([[-2.4, 0.99], [-0.5, 1.03], [0.4, 1.18], [1.0, 1.18], [2.1, 1.08], [2.4, 0.98]]), sh: shift([[-2.4, 0.98], [-0.5, 1.02], [0.4, 1.08], [1.4, 1.06], [2.4, 0.9]]), plan: [[-2.4, 0.92], [-1, 0.97], [1.5, 0.97], [2.4, 0.88]], bot: shift([[-2.4, 0.5], [-2.0, 0.36], [2.0, 0.32], [2.4, 0.44]]), nose: [0.3, 0.18, 0.1, 0.06], tail: [0.1, 0.05, 0.03, 0.03], flare: 0.05,
    cab: { zf0: 0.92, zf1: 0.3, zr1: -0.62, zr0: -0.84, roof: [[-1, 1.74 + up], [0, 1.78 + up], [1, 1.75 + up]], wr: 0.68, side: [[0.08, 0.34], [0.4, 0.93]], crown: 0.05, bulgeF: 0.1, bulgeR: 0.02, bulgeRT: 0.01, trim: '#7a2f1f', seats: [[0.02, 0.4]], seatY: 0.6 + up, floor: 0.52 + up },
  }, lod); b.wells = () => {}; b.shell(); b.cabin(); const { g, zf, zr } = b;
  // chassis, axles and springs you could sit on
  b.mat(M.TRIM, 0.8); g.box(0, 0.98, 0, 1.36, 0.62, 4.0, '#17191b'); b.mat(M.METAL, 0.4); for (const z of [1.52, -1.46]) { g.bar([1.0, 0.8, z], [-1.0, 0.8, z], 0.12, lod ? 6 : 10, '#c8a13e'); g.sphere(0, 0.8, z, 0.24, 0.22, 0.26, 10, 7, '#c8a13e'); for (const s of [1, -1]) { g.bar([0.74 * s, 0.86, z + 0.2], [0.6 * s, 1.5, z + 0.05], 0.07, 8, '#f6c531'); g.bar([0.74 * s, 0.86, z - 0.2], [0.6 * s, 1.5, z - 0.05], 0.07, 8, '#f6c531'); g.beam([0.62 * s, 0.78, z], [0.5 * s, 0.92, 0], 0.08, 0.08, '#e2543a'); } }
  // flames down both sides
  const low = (z) => Math.max(b.frame(z).yb + 0.05, b.arch(z) + 0.012), lick = (w) => (z) => low(z) + 0.03 + w * Math.abs(Math.sin((z - 0.2) * 4.6)) ** 0.7 * clamp((z + 2.2) / 3.2, 0.12, 1); b.flank(-2.0, 2.25, low, lick(0.34), M.LIVERY, 0, rgb('#f26a1b'), { nu: lod ? 12 : 64, nv: 1 }); b.flank(-1.7, 2.25, low, lick(0.2), M.LIVERY, 0, rgb(YELLOW), { nu: lod ? 12 : 64, nv: 1, off: 0.009 });
  const GW = 0.42, lipT = (x) => 0.825 + up - 0.05 * (1 - (x / GW) ** 2), lipB = (x) => lipT(x) - 0.2 * Math.sqrt(Math.max(0, 1 - (x / GW) ** 4)), tooth = rgb('#f6f2e8'); b.mat(M.TRIM, 0.6); for (let i = 0; i < 14; i++) { const p = ((i / 14) * 2 - 1) * GW, q = (((i + 1) / 14) * 2 - 1) * GW; g.quad([p, lipB(p), zf + 0.008], [q, lipB(q), zf + 0.008], [q, lipT(q), zf + 0.008], [p, lipT(p), zf + 0.008], DARK); }
  b.mat(M.LIVERY, 0); for (let i = 0; i < 6; i++) { const x = -0.3 + i * 0.12; g.tri3([x - 0.056, lipT(x - 0.056), zf + 0.014], [x, lipT(x) - 0.105, zf + 0.022], [x + 0.056, lipT(x + 0.056), zf + 0.014], tooth); if (i < 5) { const y = x + 0.06; g.tri3([y - 0.045, lipB(y - 0.045), zf + 0.014], [y + 0.045, lipB(y + 0.045), zf + 0.014], [y, lipB(y) + 0.07, zf + 0.022], tooth); } } // a toothy grin
  b.face(1, 0.47, 0.655, 0.62 + up, 0.775 + up, M.HEAD, 0, '#e6edf0'); b.flank(zf - 0.2, zf - 0.002, 0.63 + up, 0.77 + up, M.HEAD, 0, '#e6edf0'); b.mat(M.METAL, 0.3); g.bar([0.78, 0.42 + up, zf + 0.1], [-0.78, 0.42 + up, zf + 0.1], 0.065, 10, CHROME); for (const s of [1, -1]) g.bar([0.5 * s, 0.42 + up, zf + 0.08], [0.5 * s, 0.52 + up, zf - 0.2], 0.05, 7, CHROME);
  b.face(-1, 0.7, 0.86, 0.66 + up, 0.9 + up, M.TAIL, 0, '#a3140f', { off: 0.012 }); b.face(-1, 0.7, 0.86, 0.58 + up, 0.64 + up, M.IND_L, 0, '#d07a22', { single: true, off: 0.012 }); b.face(-1, -0.86, -0.7, 0.58 + up, 0.64 + up, M.IND_R, 0, '#d07a22', { single: true, off: 0.012 }); b.doors([0.98, -0.62], { handles: [-0.4], dy: 0.12 });
  // load bed, roll hoop with lamps, twin stacks
  const z0 = zr + 0.05, z1 = b.s.cab.zr0 - 0.08, len = z1 - z0, mid = (z0 + z1) / 2; b.mat(M.TRIM, 0.85); g.box(0, 1.0 + up, mid, 1.6, 0.02, len - 0.08, '#24272a'); b.paint(); for (const s of [1, -1]) g.box(0.87 * s, 0.98 + up, mid, 0.12, 0.22, len, WHITE); g.box(0, 0.98 + up, z0 + 0.03, 1.64, 0.22, 0.08, WHITE); b.mat(M.METAL, 0.3); for (const s of [1, -1]) { g.bar([0.74 * s, 1.0 + up, z1 - 0.15], [0.68 * s, 1.9 + up, z1 - 0.1], 0.05, 8, CHROME); g.bar([0.68 * s, 1.88 + up, z1 - 0.1], [0.74 * s, 1.1 + up, z0 + 0.35], 0.05, 8, CHROME); g.bar([0.86 * s, 1.1 + up, z1 + 0.02], [0.86 * s, 1.96 + up, z1 + 0.02], 0.065, 9, '#aeb6ba', { r1: 0.075 }); } g.bar([0.68, 1.9 + up, z1 - 0.1], [-0.68, 1.9 + up, z1 - 0.1], 0.05, 8, CHROME); for (const x of [0.48, 0.16, -0.16, -0.48]) { b.mat(M.TRIM, 0.5); g.bar([x, 2.0 + up, z1 - 0.16], [x, 2.0 + up, z1 - 0.02], 0.12, 10, BLACK); b.mat(M.HEAD, 0); plate(g, x, 2.0 + up, z1 - 0.012, 0.105, 10, '#fff2cf'); }
  return b.done();
}

function kart(lod) {
  const k = kit(), { g, m } = k, n = lod ? 7 : 14; m(M.TRIM, 0.7); g.box(0, 0.09, 0.05, 0.74, 0.035, 1.75, '#2a2f32', { bottom: true }); m(M.METAL, 0.35); for (const s of [1, -1]) { g.bar([0.38 * s, 0.11, 0.95], [0.38 * s, 0.11, -0.85], 0.022, 6, '#e2543a'); g.bar([0.6 * s, 0.17, 0.4], [0.6 * s, 0.17, -0.34], 0.024, 6, '#e2543a'); } g.bar([0.5, 0.17, -0.94], [-0.5, 0.17, -0.94], 0.028, 7, '#e2543a'); g.bar([0.46, 0.27, -0.92], [-0.46, 0.27, -0.92], 0.022, 7, '#e2543a'); g.bar([0.52, 0.165, -0.62], [-0.52, 0.165, -0.62], 0.022, 6, STEEL); g.bar([0.52, 0.165, 0.68], [-0.52, 0.165, 0.68], 0.018, 6, STEEL);
  // a bean of a nose, side pods and a bucket seat
  m(M.PAINT, 0); g.sphere(0, 0.21, 0.86, 0.33, 0.13, 0.3, n, 8, WHITE); g.box(0, 0.12, 0.99, 0.98, 0.09, 0.14, WHITE, { taper: 0.9 }); for (const s of [1, -1]) g.sphere(0.55 * s, 0.2, 0.03, 0.13, 0.115, 0.44, n, 7, WHITE); m(M.LIVERY, 0); for (const s of [1, -1]) g.sphere(0.6 * s, 0.215, 0.03, 0.09, 0.05, 0.38, n, 6, rgb('#f6f2e8')); g.box(0, 0.33, 0.56, 0.36, 0.26, 0.03, rgb('#f6f2e8'), { shiftZ: -0.12, taperX: 0.9 }); m(M.TRIM, 0.6); g.box(0, 0.385, 0.572, 0.07, 0.15, 0.03, BLACK, { shiftZ: -0.07 }); eyes(k, 0.17, 0.27, 1.02, 0.075, 1.1);
  m(M.TRIM, 0.7); g.box(0, 0.11, -0.24, 0.46, 0.09, 0.46, '#1c1f21'); g.box(0, 0.14, -0.5, 0.48, 0.52, 0.09, '#1c1f21', { shiftZ: -0.15, taperX: 0.82 }); for (const s of [1, -1]) g.box(0.235 * s, 0.13, -0.3, 0.05, 0.22, 0.46, '#1c1f21', { shiftZ: -0.06 }); m(M.METAL, 0.4); g.box(-0.42, 0.13, -0.42, 0.24, 0.26, 0.34, '#7d868a'); for (let i = 0; i < 4; i++) g.box(-0.42, 0.18 + i * 0.05, -0.42, 0.27, 0.018, 0.37, '#aeb6ba'); g.bar([-0.42, 0.3, -0.6], [-0.3, 0.32, -0.98], 0.045, 8, CHROME, { r1: 0.055 }); g.bar([0, 0.13, 0.62], [0, 0.55, 0.26], 0.018, 6, BLACK); m(M.TRIM, 0.6); for (let i = 0; i < 12; i++) { const q = (t) => [Math.cos(t) * 0.15, 0.56 + Math.sin(t) * 0.11, 0.25 + Math.sin(t) * 0.1]; g.bar(q((i / 12) * TAU), q(((i + 1) / 12) * TAU), 0.014, 5, '#1c1f21', { cap: false, bottom: false }); }
  m(M.METAL, 0.4); g.bar([0.4, 0.2, -0.86], [0.42, 1.3, -1.0], 0.007, 4, STEEL); m(M.TRIM, 0.7); for (const s of [1, -1]) { const q = [[0.42, 1.3, -1.0], [0.42, 1.06, -0.98], [0.42, 1.17, -1.36]]; g.tri3(...(s > 0 ? q : q.reverse()), '#f26a1b'); } m(M.TAIL, 0); g.box(0, 0.3, -0.95, 0.24, 0.05, 0.02, '#a3140f'); return done(k, [0, 0.56, 0.25]);
}

function buggy(lod) {
  const k = kit(), { g, m } = k, cream = rgb('#f6f2e8'), z0 = -1.05, z1 = 1.62; const W = curve([[-1.05, 0.5], [-0.6, 0.64], [0.3, 0.66], [1.0, 0.46], [1.62, 0.2]]), T = curve([[-1.05, 0.78], [0, 0.82], [0.8, 0.86], [1.62, 0.66]]), B = curve([[-1.05, 0.42], [-0.6, 0.32], [0.8, 0.3], [1.62, 0.42]]), P = hull(W, T, B, z0, z1, 0.5, 0.6);
  for (const sd of [1, -1]) { const S = P(sd), o = { flip: sd > 0 }, at = (z) => (z - z0) / (z1 - z0); m(M.PAINT, 0); surface(g, S, 0, 1, lod ? 7 : 20, 0, 0.7, lod ? 4 : 8, WHITE, o); surface(g, S, at(0.72), 1, lod ? 4 : 9, 0.7, 1, 4, WHITE, o); m(M.LIVERY, 0); surface(g, S, 0.03, 0.97, lod ? 6 : 18, 0.42, 0.5, 1, cream, { ...o, off: 0.007 }); m(M.TRIM, 0.9); surface(g, S, 0, at(0.72), lod ? 4 : 10, 0.04, 0.7, lod ? 3 : 6, '#1c1f21', { flip: sd < 0, off: 0.02 }); }
  m(M.TRIM, 0.9); g.box(0, 0.36, -0.15, 1.1, 0.03, 1.7, '#24282a'); for (const x of [0.32, -0.32]) seat(k, x, 0.44, -0.14, 0.44, '#f26a1b', 0.62); m(M.TRIM, 0.7); g.box(0, 0.66, 0.68, 1.02, 0.2, 0.2, '#1c1f21'); if (!lod) wheelRim(k, 0.32, 0.98, 0.38); eyes(k, 0.27, 0.78, 1.3, 0.12, 1.0);
  // roll cage
  m(M.METAL, 0.35); const c = '#e9e4d6', r = 0.032, n = lod ? 5 : 8, bar = (a, b, q = r) => g.bar(a, b, q, n, c); for (const s of [1, -1]) { bar([0.56 * s, 0.76, 0.86], [0.5 * s, 1.56, 0.26]); bar([0.5 * s, 1.56, 0.26], [0.5 * s, 1.6, -0.62]); bar([0.5 * s, 1.6, -0.62], [0.52 * s, 0.74, -1.34]); bar([0.62 * s, 0.7, -0.52], [0.5 * s, 1.6, -0.6]); bar([0.6 * s, 0.98, 0.6], [0.6 * s, 0.98, -0.55], 0.026); } for (const [y, z] of [[1.56, 0.26], [1.6, -0.62], [0.74, -1.34]]) bar([0.5, y, z], [-0.5, y, z]); bar([0.5, 1.6, -0.62], [-0.52, 0.74, -1.34], 0.024); m(M.PAINT, 0); g.box(0, 1.6, -0.18, 0.96, 0.03, 0.82, WHITE, { bottom: true });
  // engine, pipes, arms and lamps
  m(M.METAL, 0.4); g.box(0, 0.5, -1.2, 0.62, 0.4, 0.5, '#6d767a', { taper: 0.85 }); g.bar([0, 0.92, -1.2], [0, 1.1, -1.2], 0.14, 10, CHROME); for (const s of [1, -1]) { g.bar([0.3 * s, 0.66, -1.35], [0.34 * s, 0.62, -1.72], 0.05, 8, CHROME, { r1: 0.06 }); for (const [z, x] of [[1.22, 0.3], [-1.12, 0.42]]) { g.bar([x * s, 0.42, z + 0.16], [0.78 * s, 0.4, z], 0.024, 5, '#2a2f32'); g.bar([x * s, 0.42, z - 0.16], [0.78 * s, 0.4, z], 0.024, 5, '#2a2f32'); g.bar([0.62 * s, 0.44, z], [(x + 0.06) * s, 0.86, z - 0.06 * Math.sign(z)], 0.045, 7, YELLOW); } } g.bar([0.42, 0.44, 1.78], [-0.42, 0.44, 1.78], 0.034, 8, c); for (const s of [1, -1]) g.bar([0.36 * s, 0.44, 1.78], [0.2 * s, 0.5, 1.5], 0.028, 7, c); for (const x of [0.33, 0.11, -0.11, -0.33]) { m(M.TRIM, 0.5); g.bar([x, 1.7, 0.18], [x, 1.7, 0.3], 0.085, 9, BLACK); m(M.HEAD, 0); plate(g, x, 1.7, 0.306, 0.074, 9, '#fff2cf'); } m(M.HEAD, 0); for (const s of [1, -1]) g.sphere(0.47 * s, 0.66, 1.2, 0.09, 0.09, 0.07, 9, 6, '#e6edf0'); m(M.TAIL, 0); for (const s of [1, -1]) g.box(0.4 * s, 0.72, -1.38, 0.14, 0.07, 0.03, '#a3140f');
  return done(k, [0.32, 0.98, 0.38]);
}

/** An ice cream van: the ordinary van in party clothes, with somebody's enormous cone on the roof. */
function icecream(lod) {
  const b = BUILD.van(lod, 'ice', (b, flat) => {
    const { g } = b; flat(0, 0.76, 0.0, 0.1, '#f39ab5'); b.flank(-2.56, 1.9, (z) => b.frame(z).yb + 0.02, 0.74, M.LIVERY, 0, rgb('#f39ab5'), { nu: 24 }); if (!lod) for (let i = 0; i < 24; i++) { const z = -2.5 + i * 0.19; b.flank(z, z + 0.19, (q) => 0.74 - 0.075 * Math.sin(((q - z) / 0.19) * Math.PI), 0.745, M.LIVERY, 0, rgb('#fff6e6'), { nu: 5, nv: 1, off: 0.01 }); }
    const tint = ['#7fd1c4', '#f6c531', '#f26a1b', '#7ea7e8', '#e2543a']; if (!lod) for (let i = 0; i < 30; i++) { const s = i % 2 ? 1 : -1, u = 0.04 + ((i * 0.377) % 1) * 0.68, v = 0.72 + ((i * 0.713) % 1) * 0.2, p = b.sideP(s)(u, v); b.mat(M.LIVERY, 0); g.at(p[0] + 0.008 * s, p[1], p[2], 0); g.beam([0, -0.045 * Math.cos(i), -0.045 * Math.sin(i)], [0, 0.045 * Math.cos(i), 0.045 * Math.sin(i)], 0.014, 0.026, tint[i % 5]); g.pop(); }
    // serving hatch with a striped awning, on the kerb side
    const s = -1, A = b.sideP(s)(0.24, 0.16), C = b.sideP(s)(0.6, 0.6), x = Math.min(A[0], C[0]); b.mat(M.TRIM, 0.5); g.box(x - 0.004, A[1], (A[2] + C[2]) / 2, 0.03, C[1] - A[1], C[2] - A[2], '#2a211d'); b.mat(M.SIGN, 0); g.box(x - 0.012, C[1] - 0.14, (A[2] + C[2]) / 2, 0.03, 0.08, C[2] - A[2] - 0.12, '#ffdf9a'); b.mat(M.LIVERY, 0); g.box(x - 0.13, A[1] - 0.05, (A[2] + C[2]) / 2, 0.3, 0.05, C[2] - A[2] + 0.1, rgb('#fff6e6')); const n = 8, len = C[2] - A[2] + 0.16; for (let i = 0; i < n; i++) { const a = A[2] - 0.08 + (len * i) / n, c = A[2] - 0.08 + (len * (i + 1)) / n, col = rgb(i % 2 ? '#fff6e6' : '#e2543a'), q = [[x + 0.02, C[1] + 0.12, a], [x + 0.02, C[1] + 0.12, c], [x - 0.5, C[1] - 0.12, c], [x - 0.5, C[1] - 0.12, a]]; g.quad(...q, col); g.quad(...[...q].reverse(), col); g.quad([x - 0.5, C[1] - 0.12, a], [x - 0.5, C[1] - 0.12, c], [x - 0.5, C[1] - 0.22, c], [x - 0.5, C[1] - 0.22, a], col); g.quad([x - 0.5, C[1] - 0.22, a], [x - 0.5, C[1] - 0.22, c], [x - 0.5, C[1] - 0.12, c], [x - 0.5, C[1] - 0.12, a], col); }
    // the cone
    const seg = lod ? 8 : 18; g.at(0, 2.36, -0.4, 0); b.mat(M.LIVERY, 0); g.bar([0, 0.02, -1.5], [0, 0.42, 0.1], 0.05, seg, rgb('#d99a4e'), { r1: 0.46, cap: false }); if (!lod) for (let i = 0; i < 6; i++) { const t = 0.2 + i * 0.14; g.bar([0, lerp(0.02, 0.42, t), lerp(-1.5, 0.1, t)], [0, lerp(0.02, 0.42, t + 0.02), lerp(-1.5, 0.1, t + 0.02)], lerp(0.05, 0.46, t) + 0.012, seg, rgb('#b87732'), { r1: lerp(0.05, 0.46, t + 0.02) + 0.012, cap: false, bottom: false }); } g.sphere(0, 0.5, 0.42, 0.55, 0.52, 0.5, seg, 9, rgb('#f7a8c0'), { wobble: 0.12, seed: 3 }); g.sphere(0, 0.66, 0.98, 0.46, 0.43, 0.42, seg, 9, rgb('#fff3dc'), { wobble: 0.12, seed: 8 }); g.sphere(0, 0.78, 1.42, 0.34, 0.32, 0.3, seg, 8, rgb('#9fe0cf'), { wobble: 0.12, seed: 5 }); g.sphere(0, 0.98, 1.68, 0.14, 0.14, 0.14, 10, 7, rgb('#d2202e')); g.pop(); b.mat(M.TRIM, 0.6); g.box(0, 2.26, -1.5, 0.3, 0.16, 0.3, BLACK); g.box(0, 2.28, -0.3, 0.44, 0.3, 0.3, BLACK);
  }); return b;
}

Object.assign(BUILD, { plane: (l) => prop(l, false), seaplane: (l) => prop(l, true), jet, speedboat, jetski, hover, balloon, monster, kart, buggy, icecream });

/* ------------------------------------------------------------------ propellers */

/** Three paddle blades of radius 1 turning about z. */
export function bladeGeo() {
  const g = new Geo(ATTR); g.set('aM', M.TRIM, 0.5); for (let i = 0; i < 3; i++) for (const s of [1, -1]) { const a = (i / 3) * TAU, c = Math.cos(a), k = Math.sin(a), p = (r, t, z) => [c * t - k * r, k * t + c * r, z], f = (q, col) => g.quad(...(s > 0 ? q : q.reverse()), col); f([p(0.08, -0.05, 0.03), p(0.08, 0.05, -0.03), p(0.5, 0.085, -0.02), p(0.5, -0.085, 0.03)], '#23282b'); f([p(0.5, -0.085, 0.03), p(0.5, 0.085, -0.02), p(0.86, 0.07, -0.01), p(0.86, -0.07, 0.015)], '#23282b'); f([p(0.86, -0.07, 0.015), p(0.86, 0.07, -0.01), p(1.0, 0.035, 0), p(1.0, -0.035, 0.005)], YELLOW); }
  return g.build();
}
