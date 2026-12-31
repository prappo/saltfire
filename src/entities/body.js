import * as THREE from 'three';
import { TAU, clamp, lerp, smooth, noise2 } from '../core/util.js';

/**
 * Procedural people. Rest pose: standing at the origin, facing +z, left is +x,
 * arms hanging straight down. Every limb is a lofted tube with blended skin weights.
 */
export const B = { HIPS: 0, SPINE: 1, CHEST: 2, HEAD: 3, UARM_L: 4, FARM_L: 5, HAND_L: 6, UARM_R: 7, FARM_R: 8, HAND_R: 9, THIGH_L: 10, SHIN_L: 11, FOOT_L: 12, THIGH_R: 13, SHIN_R: 14, FOOT_R: 15, TAIL: 16 };
export const PARENT = [-1, 0, 1, 2, 2, 4, 5, 2, 7, 8, 0, 10, 11, 0, 13, 14, 3];
/** Joint positions in the rest pose. */
export const JOINT = [
  [0, 0.955, 0], [0, 1.07, 0], [0, 1.23, -0.005], [0, 1.475, -0.012],
  [0.17, 1.388, -0.012], [0.17, 1.106, -0.012], [0.17, 0.856, -0.012], [-0.17, 1.388, -0.012], [-0.17, 1.106, -0.012], [-0.17, 0.856, -0.012],
  [0.093, 0.925, 0], [0.093, 0.5, 0], [0.093, 0.083, 0], [-0.093, 0.925, 0], [-0.093, 0.5, 0], [-0.093, 0.083, 0], [0, 1.665, -0.112],
];
/** Palette slots. */
export const P = { SKIN: 0, HAIR: 1, TOP: 2, LEGS: 3, SHOES: 4, ACC: 5, LIPS: 6, WHITE: 7, FACE: 8, EYE: 9, IRIS: 10, CLOTH: 11 };
/** How the front of a garment is cut; the material draws lapels, zips and buttons from this. */
export const CUT = { jacket: 1, suit: 2, coat: 3, shirt: 4, hoodie: 5, tee: 6, vest: 7, dress: 8 };

const gauss = (x, w) => Math.exp(-(x * x) / (w * w));

class Skin {
  constructor() { this.p = []; this.n = []; this.a = []; this.si = []; this.sw = []; this.i = []; }
  vert(p, n, pal, sh, w) {
    const id = this.p.length / 3; this.p.push(...p); this.n.push(...n); this.a.push(pal, sh); let s = 0; for (const q of w) s += q[1];
    for (let k = 0; k < 4; k++) { this.si.push(w[k] ? w[k][0] : 0); this.sw.push(w[k] ? w[k][1] / s : 0); } return id;
  }
  /**
   * Skin a stack of closed rings. Each ring: { q: [[x,y,z]...], w: weights | fn(p), sh: number | fn(p, a) }.
   * `pal` is a slot or fn(ring, column) so colour edges stay crisp between faces.
   */
  loft(R, pal, o = {}) {
    const n = R[0].q.length, N = R.map(() => Array.from({ length: n }, () => [0, 0, 0])), add = (r, c, v) => { const t = N[r][c]; t[0] += v[0]; t[1] += v[1]; t[2] += v[2]; };
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], sgn = o.flip ? -1 : 1;
    for (let r = 0; r < R.length - 1; r++) for (let c = 0; c < n; c++) { const d = (c + 1) % n, a = R[r].q[c], b = R[r].q[d], e = R[r + 1].q[d], f = R[r + 1].q[c], v = cross(sub(e, a), sub(f, b)).map((x) => x * sgn); add(r, c, v); add(r, d, v); add(r + 1, d, v); add(r + 1, c, v); }
    const unit = (v) => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }, seen = new Map(), slot = typeof pal === 'function' ? pal : () => pal;
    const get = (r, c, k) => { const key = r * 4096 + c * 16 + k; let id = seen.get(key); if (id === undefined) { const g = R[r], p = g.q[c], w = typeof g.w === 'function' ? g.w(p) : g.w, sh = typeof g.sh === 'function' ? g.sh(p, c / n) : g.sh ?? 1; id = this.vert(p, unit(N[r][c]), k, sh, w); seen.set(key, id); } return id; };
    for (let r = 0; r < R.length - 1; r++) for (let c = 0; c < n; c++) { const d = (c + 1) % n, k = slot(r, c); if (k < 0) continue; const A = get(r, c, k), Bq = get(r, d, k), C = get(r + 1, d, k), D = get(r + 1, c, k); if (o.flip) this.i.push(A, C, Bq, A, D, C); else this.i.push(A, Bq, C, A, C, D); }
    for (const [r, up] of [[0, o.cap0], [R.length - 1, o.cap1]]) if (up) { const g = R[r], m = [0, 0, 0]; for (const p of g.q) for (let k = 0; k < 3; k++) m[k] += p[k] / n; const nr = up === true ? unit(sub(m, R[r ? r - 1 : 1].q.reduce((s, p) => [s[0] + p[0] / n, s[1] + p[1] / n, s[2] + p[2] / n], [0, 0, 0]))) : up, k = slot(r ? r - 1 : 0, 0), w = typeof g.w === 'function' ? g.w(m) : g.w, sh = typeof g.sh === 'function' ? g.sh(m, 0) : g.sh ?? 1, c0 = this.vert(m, nr, k, sh, w), id = g.q.map((p) => this.vert(p, nr, k, sh, w)); for (let c = 0; c < n; c++) { const d = (c + 1) % n; if ((r === 0) !== !!o.flip) this.i.push(c0, id[d], id[c]); else this.i.push(c0, id[c], id[d]); } }
  }
  /** Horizontal superellipse ring, starting at the front and running towards the left. */
  ring(y, cx, cz, rx, rz, w, sh = 1, e = 2, n = 14, warp) { const q = []; for (let i = 0; i < n; i++) { const a = (i / n) * TAU, s = Math.sin(a), c = Math.cos(a), k = Math.pow(Math.pow(Math.abs(s), e) + Math.pow(Math.abs(c), e), -1 / e); let p = [cx + s * k * rx, y, cz + c * k * rz]; if (warp) p = warp(p, a); q.push(p); } return { q, w, sh }; }
  ball(x, y, z, rx, ry, rz, pal, sh, w, ws = 10, hs = 7) { const R = []; for (let j = 1; j < hs; j++) { const t = Math.PI * (1 - j / hs); R.push(this.ring(y + Math.cos(t) * ry, x, z, Math.sin(t) * rx, Math.sin(t) * rz, w, sh, 2, ws)); } this.loft(R, pal, { cap0: [0, -1, 0], cap1: [0, 1, 0] }); }
  /** Tube through 3D points with given radii. */
  tube(pts, rad, pal, sh, w, n = 8) {
    const R = pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(), u = new THREE.Vector3(0, 0, 1); if (Math.abs(d.z) > 0.9) u.set(0, 1, 0); const s = new THREE.Vector3().crossVectors(d, u).normalize(), t = new THREE.Vector3().crossVectors(s, d), q = []; const r = Array.isArray(rad[i]) ? rad[i] : [rad[i], rad[i]]; for (let k = 0; k < n; k++) { const g = (k / n) * TAU; q.push([p[0] + (s.x * Math.sin(g) * r[0] + t.x * Math.cos(g) * r[1]), p[1] + (s.y * Math.sin(g) * r[0] + t.y * Math.cos(g) * r[1]), p[2] + (s.z * Math.sin(g) * r[0] + t.z * Math.cos(g) * r[1])]); } return { q, w: typeof w === 'function' ? w(i / (pts.length - 1)) : w, sh: typeof sh === 'function' ? sh(i / (pts.length - 1)) : sh }; });
    this.loft(R, pal, { cap0: true, cap1: true });
  }
  box(x, y, z, w, h, d, pal, sh, wt, o = {}) { const hw = w / 2, hd = d / 2, t = o.taper ?? 1, r = 0.72, ring = (yy, k, s) => ({ q: [[1, r], [r, 1], [-r, 1], [-1, r], [-1, -r], [-r, -1], [r, -1], [1, -r]].map(([a, b]) => [x + a * hw * k, yy, z + b * hd * k + (o.lean || 0) * (yy - y)]).reverse(), w: wt, sh: s }); this.loft([ring(y, 0.94, sh * 0.85), ring(y + h * 0.06, 1, sh * 0.9), ring(y + h * 0.94, t, sh), ring(y + h, t * 0.94, sh)], pal, { cap0: [0, -1, 0], cap1: [0, 1, 0] }); }
  build() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('aP', new THREE.Float32BufferAttribute(this.a, 2));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4)); g.setIndex(this.i); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.6); return g;
  }
}

/* ------------------------------------------------------------------ head */

const HC = 1.622; // height of the eyes' midline
/** Skull surface: azimuth from the face, polar angle from the crown, optional offset for hair. `fem` runs from 0, a man, to 1, a woman; a boy is in between. */
function skull(az, ph, fem, off = 0) {
  const s = Math.sin(ph), c = Math.cos(ph), e = c > 0 ? Math.pow(Math.max(0, s), 0.64) : s, dx = e * Math.sin(az), dz = e * Math.cos(az), t = Math.max(0, -c), front = clamp(Math.cos(az)); // a dome rather than an egg
  let x = dx * lerp(0.077, 0.0735, fem), y = c > 0 ? c * 0.115 : c * lerp(0.126, 0.119, fem), z = dz * (dz > 0 ? 0.094 : 0.103);
  x *= 1 - lerp(0.27, 0.36, fem) * Math.pow(t, 1.6); if (z < 0) z *= 1 - 0.5 * t; else z *= 1 - 0.06 * t;
  if (!off) {
    const ax = Math.abs(x);
    z += front * (0.012 * gauss(x, 0.03) * gauss(t - 0.86, 0.16) - 0.0095 * gauss(ax - 0.031, 0.0145) * gauss(y - 0.012, 0.0125) + 0.0045 * gauss(y - 0.034, 0.0095) * gauss(ax - 0.024, 0.03) + 0.004 * gauss(ax - 0.044, 0.016) * gauss(y + 0.02, 0.016));
    const ny = y < -0.026 ? gauss(y + 0.026, 0.0085) : smooth(0.02, -0.026, y); z += front * 0.0215 * gauss(x, lerp(0.0102, 0.0088, fem)) * ny; // nose
    z += front * 0.0052 * gauss(x, 0.021) * gauss(y + 0.061, 0.0085); y -= front * 0.002 * gauss(x, 0.03) * gauss(y + 0.061, 0.004);
  }
  const l = Math.hypot(dx, c, dz) || 1; return [x + (dx / l) * off, HC + y + (c / l) * off, z + (dz / l) * off];
}
const HEADW = [[B.HEAD, 1]];

function head(g, o) {
  const fem = o.fem, n = 28, rows = 21, R = [];
  for (let j = 1; j < rows; j++) { const ph = Math.PI * (1 - j / rows) * 0.985 + 0.02, q = []; for (let i = 0; i < n; i++) { const u = (i / n) * TAU; q.push(skull(u - 0.62 * Math.sin(u), ph, fem)); } R.push({ q, w: HEADW, sh: (p) => 1 - 0.28 * smooth(-0.07, -0.13, p[1] - HC) - 0.1 * gauss(Math.abs(p[0]) - 0.031, 0.02) * gauss(p[1] - HC - 0.012, 0.012) * (p[2] > 0.05 ? 1 : 0) }); }
  g.loft(R, P.FACE, { cap0: [0, -1, 0], cap1: [0, 1, 0] }); // lips, beard and warmth are drawn by the material
  // neck
  const nw = [[B.HEAD, 0.45], [B.CHEST, 0.55]], nr = lerp(0.053, 0.043, fem); g.loft([g.ring(1.405, 0, -0.015, nr * 1.35, nr * 1.2, [[B.CHEST, 1]], 0.8), g.ring(1.455, 0, -0.012, nr * 1.05, nr, [[B.CHEST, 1]], 0.86), g.ring(1.5, 0, -0.006, nr * 0.97, nr * 0.98, nw, 0.8), g.ring(1.555, 0, 0.0, nr * 0.98, nr * 1.05, HEADW, 0.66)], P.SKIN);
  for (const s of [1, -1]) {
    g.ball(0.0775 * s, HC - 0.004, -0.008, 0.009, 0.026, 0.016, P.SKIN, 0.92, HEADW, 8, 6);
    if (o.shades) continue;
    const ex = 0.0305 * s, ey = HC + 0.012, ez = skull(Math.atan2(0.0305 * s, 0.085), 1.47, fem)[2] - 0.0016; const big = o.boy ? 1.17 : 1, lift = o.boy ? 0.0016 : 0; g.ball(ex, ey, ez, 0.0116 * big, 0.0064 * big, 0.006, P.EYE, 0.92, HEADW, 12, 8); g.ball(ex, ey, ez + 0.0032, 0.0056 * big, 0.006 * big, 0.0036, P.IRIS, 1, HEADW, 10, 6);
    g.tube([[ex - 0.0135 * s * big, ey + 0.004 + lift * 0.5, ez + 0.0042], [ex, ey + 0.0085 + lift, ez + 0.0064], [ex + 0.0135 * s * big, ey + 0.004 + lift, ez + 0.001 * (2 - big)]], [0.0016, 0.0026, 0.0014], P.HAIR, 0.25, HEADW, 5); g.tube([[ex - 0.013 * s, ey + 0.0205 + (o.boy ? 0.0012 : 0), ez + 0.0075], [ex + 0.003 * s, ey + 0.0255 + lift * 1.6, ez + 0.0072], [ex + 0.0175 * s, ey + 0.021 + lift * 2.2, ez - 0.001]], [lerp(0.0024, 0.0014, fem), lerp(0.0034, 0.0022, fem), lerp(0.0016, 0.001, fem)], P.HAIR, 0.7, HEADW, 5);
  }
  if (o.shades) { for (const s of [1, -1]) { g.box(0.031 * s, HC - 0.007, 0.0915, 0.05, 0.034, 0.012, P.HAIR, 0.12, HEADW, { taper: 1.08 }); g.tube([[0.057 * s, HC + 0.02, 0.085], [0.078 * s, HC + 0.014, 0.0], [0.077 * s, HC + 0.004, -0.02]], [0.0028, 0.0028, 0.0028], P.HAIR, 0.12, HEADW, 5); } g.tube([[-0.01, HC + 0.018, 0.103], [0.01, HC + 0.018, 0.103]], [0.003, 0.003], P.HAIR, 0.12, HEADW, 5); }
}

/** A cap of hair grown from the skull down to a hairline given as a polar angle per azimuth. */
function hairCap(g, fem, line, off, o = {}) {
  const n = 26, rows = 11, R = [], pal = o.pal ?? P.HAIR;
  for (let j = 0; j <= rows + 1; j++) {
    const q = []; for (let i = 0; i < n; i++) { const a = (i / n) * TAU, L = line(a), roll = j === 0, t = roll ? L : lerp(L, 0.06, (j - 1) / rows), k = roll ? 0.002 : (typeof off === 'function' ? off(a, t) : off) * (0.86 + 0.28 * noise2(i * (o.grain ?? 0.9) + 3, t * 5 + 7)); q.push(skull(a, t, fem, k)); }
    R.push({ q, w: HEADW, sh: (p, a) => (0.72 + 0.36 * noise2(a * 46, 2.5)) * lerp(0.78, 1.05, clamp((p[1] - HC + 0.05) / 0.15)) });
  }
  g.loft(R, pal, { cap1: [0, 1, 0] });
}
const lineOf = (front, side, back) => (a) => { const f = Math.cos(a); return f > 0 ? lerp(side, front, smooth(0.12, 0.8, f)) : lerp(side, back, smooth(0, 0.75, -f)); };

const HAIR = {
  bald() {},
  short(g, o) { hairCap(g, o.fem, lineOf(0.86, 1.52, 2.05), (a) => 0.013 + 0.009 * Math.max(0, Math.cos(a))); },
  /** Tousled: a thick cap with locks combed forwards and to one side, close enough to the head to fit under a hat. */
  mop(g, o) {
    hairCap(g, o.fem, lineOf(0.8, 1.46, 2.02), (a, t) => 0.0085 + 0.0125 * smooth(1.35, 0.6, t) + 0.004 * Math.max(0, Math.cos(a)), { grain: 1.7 });
    const lock = (a0, t0, a1, t1, up, r, sh) => g.tube([0, 0.34, 0.7, 1].map((k) => skull(lerp(a0, a1, k), lerp(t0, t1, k), o.fem, [0.008, 0.017, 0.016 + up * 0.5, 0.008 + up][k ? Math.round(k * 3) : 0])), [[r * 0.75, r * 0.5], [r, r * 0.62], [r * 0.82, r * 0.5], [r * 0.12, r * 0.12]], P.HAIR, (k) => sh * (0.8 + 0.3 * k), HEADW, 6);
    for (let i = 0; i < 9; i++) { const u = i / 8, a = lerp(-1.02, 1.12, u); lock(a * 0.62 - 0.2, 0.42 + 0.1 * Math.abs(a), a + 0.2, lerp(0.93, 1.03, noise2(i * 3.1, 4)) + 0.17 * a * a, 0.006, 0.0165, 0.86 + 0.22 * noise2(i * 5.3, 1)); } // the fringe
    for (let i = 0; i < 13; i++) { const a = 0.9 + (i / 12) * 4.5, s = noise2(i * 7.7, 2.2); lock(a - 0.55, 0.16 + 0.2 * s, a + 0.12, 0.86 + 0.32 * s, 0.009 + 0.006 * s, 0.018, 0.84 + 0.3 * s); } // round the back
    for (let i = 0; i < 6; i++) { const a = i * 1.05 + 0.4; lock(a, 0.05, a + 0.9, 0.5 + 0.1 * noise2(i * 9.1, 6), 0.013, 0.017, 0.95 + 0.2 * noise2(i, 9)); } // and the crown, which never lies flat
  },
  crop(g, o) { hairCap(g, o.fem, lineOf(0.92, 1.45, 1.95), 0.0065); },
  quiff(g, o) { hairCap(g, o.fem, lineOf(0.8, 1.42, 1.98), (a, t) => 0.01 + 0.03 * Math.max(0, Math.cos(a)) ** 2 * smooth(0.1, 0.8, t)); },
  bob(g, o) { hairCap(g, o.fem, lineOf(0.9, 2.3, 2.45), (a, t) => 0.017 + 0.016 * smooth(1.2, 2.3, t)); },
  bun(g, o) { hairCap(g, o.fem, lineOf(0.82, 1.5, 2.1), 0.009, { grain: 0.4 }); g.ball(0, HC + 0.075, -0.1, 0.042, 0.04, 0.038, P.HAIR, 0.85, HEADW, 10, 7); },
  afro(g, o) { hairCap(g, o.fem, lineOf(0.96, 1.75, 2.2), (a, t) => 0.056 - 0.012 * smooth(1.2, 2, t), { grain: 3 }); },
  long(g, o) { hairCap(g, o.fem, lineOf(0.88, 1.9, 2.3), 0.015); const R = []; for (let j = 0; j <= 6; j++) { const t = j / 6, y = lerp(1.32, 1.6, t); R.push(g.ring(y, 0, lerp(-0.105, -0.05, t), lerp(0.082, 0.098, Math.sin(t * 2.2)), lerp(0.028, 0.072, t), [[B.HEAD, smooth(0, 0.6, t)], [B.CHEST, 1 - smooth(0, 0.6, t) + 0.001]], (p, a) => 0.7 + 0.4 * noise2(a * 40, 1.2), 2.2, 16)); } g.loft(R, P.HAIR, { cap0: [0, -1, 0] }); },
  pony(g, o) {
    hairCap(g, o.fem, lineOf(0.84, 1.5, 2.08), (a) => 0.0095 + 0.007 * Math.max(0, Math.cos(a)), { grain: 0.5 }); g.tube([[0, 1.668, -0.1], [0, 1.67, -0.122]], [0.019, 0.02], P.ACC, 0.9, HEADW, 9);
    g.tube([[0, 1.669, -0.112], [0, 1.678, -0.142], [0, 1.655, -0.168], [0.004, 1.6, -0.18], [0.006, 1.53, -0.178], [0.002, 1.46, -0.17], [0, 1.4, -0.158]], [0.017, 0.026, 0.031, 0.031, 0.027, 0.02, 0.007], P.HAIR, (t) => 0.95 - 0.25 * t, (t) => [[B.HEAD, 1 - smooth(0, 0.35, t) + 0.001], [B.TAIL, smooth(0, 0.35, t)]], 9);
    for (const s of [1, -1]) g.tube([[0.022 * s, 1.722, 0.088], [0.05 * s, 1.702, 0.088], [0.069 * s, 1.668, 0.075], [0.0785 * s, 1.63, 0.056], [0.081 * s, 1.585, 0.042]], [0.004, 0.0068, 0.0066, 0.0048, 0.0012], P.HAIR, 0.9, HEADW, 6);
  },
  cap(g, o) { hairCap(g, o.fem, lineOf(1.16, 1.5, 2.0), 0.006); hairCap(g, o.fem, lineOf(1.08, 1.22, 1.42), 0.019, { pal: P.ACC, grain: 0 }); const R = []; for (let j = 0; j <= 3; j++) { const t = j / 3; R.push({ q: [[-1, 0], [-0.7, 0.62], [0, 0.88], [0.7, 0.62], [1, 0], [0.7, 0.6], [0, 0.85], [-0.7, 0.6]].map(([x, z], i) => [x * 0.078 * (1 - t * 0.02), HC + 0.063 - z * 0.022 - (i > 4 ? 0.006 : 0), 0.055 + z * 0.1 * (0.15 + t * 0.85)]), w: HEADW, sh: 0.85 }); } g.box(0, HC + 0.045, 0.135, 0.13, 0.009, 0.1, P.ACC, 0.85, HEADW, { lean: 0 }); },
  beanie(g, o) { hairCap(g, o.fem, lineOf(1.17, 1.55, 1.95), 0.007); hairCap(g, o.fem, lineOf(1.0, 1.3, 1.62), (a, t) => 0.02 + 0.012 * smooth(0.8, 0.1, t), { pal: P.ACC, grain: 1.5 }); },
  officer(g, o) { hairCap(g, o.fem, lineOf(1.3, 1.5, 1.95), 0.006); g.loft([g.ring(HC + 0.046, 0, -0.004, 0.093, 0.108, HEADW, 0.4, 2, 18), g.ring(HC + 0.078, 0, -0.002, 0.093, 0.108, HEADW, 0.4, 2, 18), g.ring(HC + 0.108, 0, 0.002, 0.121, 0.134, HEADW, 1, 2, 18), g.ring(HC + 0.128, 0, 0, 0.112, 0.124, HEADW, 1.1, 2, 18)], P.TOP, { cap1: [0, 1, 0] }); g.box(0, HC + 0.044, 0.118, 0.12, 0.008, 0.07, P.HAIR, 0.1, HEADW); g.box(0, HC + 0.076, 0.118, 0.026, 0.028, 0.012, P.WHITE, 1, HEADW); },
  helmet(g, o) { hairCap(g, o.fem, lineOf(1.12, 1.95, 2.1), 0.032, { pal: P.ACC, grain: 0 }); g.box(0, HC - 0.012, 0.104, 0.135, 0.062, 0.03, P.HAIR, 0.1, HEADW); },
  hard(g, o) { hairCap(g, o.fem, lineOf(1.3, 1.5, 1.95), 0.006); hairCap(g, o.fem, lineOf(1.1, 1.2, 1.35), 0.03, { pal: P.ACC, grain: 0 }); g.loft([g.ring(HC + 0.05, 0, 0.012, 0.118, 0.142, HEADW, 0.8, 2, 18), g.ring(HC + 0.06, 0, 0.012, 0.115, 0.138, HEADW, 1, 2, 18)], P.ACC, { cap0: [0, -1, 0], cap1: [0, 1, 0] }); },
};

/* ------------------------------------------------------------------ body */

/**
 * o: { fem, boy, top, legs, hair, beard, shades, bag, build }
 * top: jacket | tee | shirt | hoodie | suit | vest | coat | dress ; legs: trousers | shorts | skirt
 */
export function buildBody(o = {}) {
  const g = new Skin(), fem = !!o.fem, by = (f, b) => (fem ? f : o.boy ? b : 1), k = o.build ?? 1, top = o.top || 'tee', dress = top === 'dress', puff = { jacket: 0.017, hoodie: 0.015, coat: 0.02, suit: 0.012, vest: 0.007, shirt: 0.007, tee: 0.006, dress: 0.003 }[top];
  const soft = { ...o, fem: fem ? 1 : o.boy ? 0.6 : 0 }; head(g, soft); HAIR[o.hair || 'short'](g, soft);

  /* torso */
  const tw = (p) => { const y = p[1]; if (y < 0.98) return [[B.HIPS, 1]]; if (y < 1.13) { const t = smooth(0.98, 1.13, y); return [[B.HIPS, 1 - t + 0.001], [B.SPINE, t]]; } if (y < 1.3) { const t = smooth(1.13, 1.3, y); return [[B.SPINE, 1 - t + 0.001], [B.CHEST, t]]; } const s = smooth(0.105, 0.175, Math.abs(p[0])) * 0.45; return [[B.CHEST, 1 - s], [p[0] > 0 ? B.UARM_L : B.UARM_R, s + 0.0001]]; };
  const bust = (p, a) => { if (fem) { const f = Math.max(0, Math.cos(a)); p[2] += 0.031 * gauss(p[1] - 1.292, 0.052) * gauss(Math.abs(p[0]) - 0.066, 0.058) * f; } return p; };
  const M = fem
    ? [[0.87, 0.15, 0.108], [0.92, 0.17, 0.122], [0.975, 0.172, 0.122], [1.03, 0.146, 0.104], [1.09, 0.124, 0.09], [1.15, 0.127, 0.09], [1.22, 0.142, 0.097], [1.3, 0.155, 0.102], [1.35, 0.156, 0.096], [1.392, 0.142, 0.085], [1.424, 0.112, 0.071], [1.45, 0.076, 0.06], [1.47, 0.05, 0.053]]
    : [[0.87, 0.142, 0.108], [0.92, 0.158, 0.118], [0.975, 0.16, 0.118], [1.03, 0.152, 0.108], [1.09, 0.148, 0.104], [1.15, 0.153, 0.106], [1.22, 0.167, 0.113], [1.3, 0.181, 0.118], [1.35, 0.182, 0.112], [1.392, 0.168, 0.099], [1.424, 0.134, 0.082], [1.45, 0.092, 0.068], [1.472, 0.06, 0.059]].map(([y, x, z]) => (o.boy ? [y, x * 0.915, z * 0.925] : [y, x, z]));
  const ao = (p) => 0.86 + 0.14 * smooth(0.95, 1.2, p[1]) - 0.16 * smooth(0.12, 0.17, Math.abs(p[0])) * gauss(p[1] - 1.24, 0.1), n = 20;
  const long = { jacket: 0.975, hoodie: 0.945, coat: 0.62, suit: 0.885, shirt: 0.925, tee: 0.92, vest: 0.94, dress: 0.52 }[top], waistY = Math.max(long, 0.975);
  // pelvis in trouser colour, then the upper garment over it
  const pel = M.filter((m) => m[0] <= 1.04).map(([y, x, z]) => g.ring(y, 0, -0.004, x * k + (y > 1 ? -0.008 : 0.006), z * k + (y > 1 ? -0.008 : 0.007), [[B.HIPS, 1]], 0.8 + 0.2 * smooth(0.86, 1, y), 2.3, n)); g.loft(pel, dress ? P.TOP : P.LEGS, { cap0: [0, -1, 0] });
  const at = (y) => { let i = 0; while (i < M.length - 2 && y > M[i + 1][0]) i++; const a = M[i], b = M[i + 1], t = clamp((y - a[0]) / (b[0] - a[0])); return [lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; };
  const ys = [waistY, ...(top === 'jacket' ? [waistY + 0.035, waistY + 0.045] : []), 1.03, 1.09, 1.15, 1.22, 1.3, 1.35, 1.392, 1.424, 1.45, 1.47].filter((y, i, a) => !i || y > a[i - 1] + 0.008), hem = top === 'jacket' ? 2 : 0;
  const rings = ys.map((y, i) => { const [x, z] = at(Math.max(y, 0.975)), rib = i < hem ? -0.008 : 0, blouse = top === 'jacket' && i >= hem ? 0.012 * gauss(y - 1.06, 0.06) : 0, f = puff * (y > 1.42 ? 0.55 : 1) + rib + blouse; return g.ring(y, 0, -0.004, x * k + f, z * k + f, tw, (p) => ao(p) * (i < hem ? 0.72 : 1), y > 1.4 ? 2.1 : 2.5, n, bust); });
  g.loft(rings, (r) => { if (top === 'vest') return ys[r] > 1.0 && ys[r] < 1.4 ? P.ACC : P.TOP; return dress || top === 'tee' ? P.TOP : P.CLOTH; }, { cap0: [0, -1, 0] });
  if (top === 'vest') { for (const s of [1, -1]) g.box(0.07 * s, 1.1, 0.128 * k, 0.06, 0.09, 0.035, P.ACC, 0.7, (p) => tw(p)); g.box(0, 1.3, -0.118 * k, 0.2, 0.05, 0.012, P.WHITE, 0.9, [[B.CHEST, 1]]); }
  // collars, hoods and lapels
  const cn = 26, nk = [[B.CHEST, 1]], collar = (rows, gap, dip, pal) => g.loft(rows.map(([y, x, z, sh, d = 1]) => g.ring(y, 0, -0.01, x, z, nk, sh, 2, cn, (p, a) => { const f = Math.max(0, Math.cos(a)); p[1] -= dip * d * f * f; p[2] += 0.012 * d * f * f * f; return p; })), (r, c) => (c < gap || c >= cn - gap ? -1 : pal));
  if (top === 'jacket' || top === 'coat') collar([[1.428, 0.094, 0.083, 0.72, 0.4], [1.458, 0.082, 0.077, 0.8, 0.7], [1.482, 0.077, 0.075, 0.9], [1.488, 0.0735, 0.0715, 0.86], [1.483, 0.069, 0.067, 0.55], [1.44, 0.066, 0.064, 0.4]], 2, 0.03, P.TOP);
  if (top === 'hoodie') { g.ball(0, 1.445, -0.1, 0.105, 0.05, 0.05, P.TOP, 0.82, [[B.CHEST, 1]], 12, 7); g.loft([g.ring(1.43, 0, -0.012, 0.092, 0.08, [[B.CHEST, 1]], 0.75, 2, 14), g.ring(1.482, 0, -0.012, 0.074, 0.072, [[B.CHEST, 1]], 0.8, 2, 14)], P.TOP); }
  if (top === 'suit') { collar([[1.445, 0.078, 0.072, 0.8, 0.8], [1.474, 0.066, 0.065, 0.95], [1.479, 0.063, 0.062, 0.9], [1.474, 0.0595, 0.0585, 0.5]], 1, 0.026, P.WHITE); collar([[1.424, 0.098, 0.084, 0.8, 0.2], [1.45, 0.083, 0.077, 0.86, 0.5], [1.462, 0.077, 0.0735, 0.95, 0.7], [1.458, 0.071, 0.068, 0.6, 0.7]], 5, 0.03, P.TOP); }
  if (top === 'shirt') collar([[1.438, 0.087, 0.08, 0.72, 1.25], [1.452, 0.082, 0.077, 0.86, 1.1], [1.474, 0.071, 0.07, 1, 1], [1.479, 0.067, 0.0665, 0.95, 1], [1.474, 0.0625, 0.062, 0.5, 1]], 2, 0.034, P.TOP);
  // skirts and long coats swing with the thighs
  if (long < 0.94 || o.legs === 'skirt') {
    const y1 = 1.03, y0 = dress ? long : o.legs === 'skirt' ? 0.55 : long, fl = dress ? 0.055 : o.legs === 'skirt' ? 0.03 : top === 'coat' ? 0.05 : 0.014, own = o.legs === 'skirt' && !dress, R = [];
    for (let j = 0; j <= 7; j++) { const y = lerp(y0, y1, j / 7), [x, z] = at(Math.max(y, 0.94)), d = 1 - (y - y0) / (y1 - y0), e = own ? puff * smooth(1, 0.6, d) * 0.3 + 0.009 + fl * d : puff - 0.004 + 0.009 * smooth(0, 0.3, d) + fl * d; R.push(g.ring(y, 0, -0.004, x * k + e, z * k + e + 0.01 * d, (p) => { const t = smooth(0.94, 0.7, p[1]) * 0.62; const s = clamp(0.5 + p[0] / 0.14); return [[B.HIPS, 1 - t + 0.001], [B.THIGH_L, t * s], [B.THIGH_R, t * (1 - s)]]; }, (p, a) => (1 - (dress || own ? 0.13 : 0.03) * d * (1 - Math.cos(a * TAU * 7))) * ao(p) * (1 - 0.1 * d), lerp(2.5, 2.2, smooth(0.2, 1, d)), dress || own ? 24 : n, bust)); }
    g.loft(R, own ? P.LEGS : dress || top === 'tee' || top === 'vest' ? P.TOP : P.CLOTH); g.loft(R.map((r) => ({ q: r.q.map((p) => [p[0] * 0.98, p[1], p[2] * 0.98]), w: r.w, sh: 0.4 })), o.legs === 'skirt' && !dress ? P.LEGS : P.TOP, { flip: true });
  }

  /* the slope from neck to shoulder, so sleeves grow out of the body instead of sitting on it */
  for (const s of [1, -1]) { const X = JOINT[B.UARM_L][0] * by(0.93, 0.945) + (k - 1) * 0.08, U = s > 0 ? B.UARM_L : B.UARM_R, z0 = -0.012, r = puff * 0.75, q = by(0.92, 0.93), bareArm = dress || o.sleeves === 'none'; if (bareArm) continue; g.tube([[0.05 * s, 1.43, z0], [0.1 * s, 1.403, z0], [(X - 0.022) * s, 1.376, z0], [(X + 0.006) * s, 1.35, z0], [(X + 0.012) * s, 1.318, z0]], [[0.028 * q + r, 0.03 + r], [0.036 * q + r, 0.042 * q + r], [0.042 * q + r, 0.05 * q + r], [0.045 * q + r, 0.055 * q + r], [0.03 * q + r, 0.044 * q + r]], P.TOP, (t) => 0.9 + 0.1 * smooth(0, 0.5, t), (t) => { const u = smooth(0.25, 0.95, t) * 0.66; return [[B.CHEST, 1 - u], [U, u + 0.0001]]; }, 14); }

  /* arms and hands */
  for (const s of [1, -1]) {
    const [sx, sy, sz] = JOINT[B.UARM_L], X = (sx * by(0.93, 0.945) + (k - 1) * 0.08) * s, U = s > 0 ? B.UARM_L : B.UARM_R, F = U + 1, H = U + 2, ar = by(0.84, 0.88);
    const wt = (d) => (d > -0.02 ? [[B.CHEST, smooth(-0.02, 0.05, d) * 0.6], [U, 1]] : d > -0.225 ? [[U, 1]] : d > -0.345 ? [[U, 1 - smooth(-0.225, -0.345, d) + 0.001], [F, smooth(-0.225, -0.345, d)]] : d > -0.5 ? [[F, 1]] : [[F, 1 - smooth(-0.5, -0.56, d) + 0.001], [H, smooth(-0.5, -0.56, d)]]);
    const A = [[0.011, 0.011], [0.006, 0.027], [-0.005, 0.0405], [-0.025, 0.0515], [-0.06, 0.0565], [-0.1, 0.0545], [-0.17, 0.049], [-0.24, 0.045], [-0.282, 0.0435], [-0.32, 0.0445], [-0.38, 0.042], [-0.45, 0.035], [-0.51, 0.0285], [-0.545, 0.027]], shorts = top === 'tee' || dress ? -0.15 : o.sleeves === 'none' ? 0.2 : -9;
    const mk = (list, pal, add, sh = 1) => g.loft(list.map(([d, r]) => g.ring(sy + d, X, sz + (d < -0.28 ? 0.004 : 0), r * ar * (0.6 + 0.4 * k) + add(d), r * ar * (0.6 + 0.4 * k) + add(d), wt(d), (p) => sh * (0.84 + 0.16 * clamp((p[0] * s - Math.abs(X) + 0.05) / 0.08)), 2, 11)).reverse(), pal, { cap0: [0, -1, 0], cap1: [0, 1, 0] });
    if (shorts > -1) { mk(A.filter((a) => a[0] <= shorts + 0.06), P.SKIN, () => 0); if (shorts < 0.1) mk([...A.filter((a) => a[0] > shorts), [shorts, 0.0505]], P.TOP, (d) => 0.007 + 0.006 * smooth(-0.05, -0.15, d)); }
    else { const cuff = top === 'jacket' || top === 'hoodie'; mk(A.filter((a) => a[0] > -0.52), P.TOP, (d) => puff * 0.75 + (cuff ? 0.006 * gauss(d + 0.45, 0.05) : 0)); mk([[-0.5, 0.029], [-0.535, 0.028]], top === 'suit' ? P.WHITE : P.TOP, () => (cuff ? 0.006 : 0.004), 0.7); if (cuff && o.band) mk([[-0.09, 0.0585], [-0.125, 0.0555]], P.ACC, () => puff * 0.8 + 0.003); }
    // hand: palm turned to the thigh, fingers softly curled
    const hw = [[H, 1]], hy = sy - 0.532, gl = o.gloves ? P.ACC : P.SKIN; g.loft([[0.0, 0.0165, 0.023, 0], [-0.022, 0.0175, 0.032, 0.002], [-0.05, 0.0175, 0.0385, 0.004], [-0.078, 0.0165, 0.039, 0.007], [-0.102, 0.0165, 0.037, 0.011], [-0.126, 0.0155, 0.034, 0.017], [-0.146, 0.0135, 0.029, 0.024], [-0.158, 0.009, 0.02, 0.028]].map(([d, rx, rz, cz]) => g.ring(hy + d, X - s * cz * 0.75, sz + 0.004 + cz * 0.35, rx * by(0.88, 0.93), rz * by(0.86, 0.93), hw, 0.94, 2.4, 10)).reverse(), gl, { cap0: [0, -1, 0], cap1: [0, 1, 0] });
    g.tube([[X - s * 0.004, hy - 0.022, sz + 0.028], [X - s * 0.016, hy - 0.052, sz + 0.05], [X - s * 0.024, hy - 0.082, sz + 0.052]], [0.0125, 0.0115, 0.008], gl, 0.94, hw, 7); for (let f = 0; f < 3; f++) g.tube([[X - s * 0.021, hy - 0.098, sz - 0.0145 + f * 0.0185], [X - s * 0.034, hy - 0.142, sz - 0.01 + f * 0.0175]], [0.0025, 0.0025], gl, 0.55, hw, 4);
  }

  /* legs and shoes */
  const bare = o.legs === 'shorts' ? 0.52 : o.legs === 'skirt' || dress ? 0.98 : 0;
  for (const s of [1, -1]) {
    const X = JOINT[B.THIGH_L][0] * s, T = s > 0 ? B.THIGH_L : B.THIGH_R, S = T + 1, Ft = T + 2, lr = by(0.96, 0.93) * (0.55 + 0.45 * k);
    const wt = (y) => (y > 0.86 ? [[B.HIPS, smooth(0.86, 0.96, y) * 0.7], [T, 1]] : y > 0.56 ? [[T, 1]] : y > 0.44 ? [[T, 1 - smooth(0.56, 0.44, y) + 0.001], [S, smooth(0.56, 0.44, y)]] : y > 0.13 ? [[S, 1]] : [[S, 0.6], [Ft, 0.4]]);
    const L = [[0.95, 0.082, 0.096, 0], [0.88, 0.084, 0.096, -0.002], [0.8, 0.079, 0.088, 0.002], [0.7, 0.072, 0.079, 0.004], [0.6, 0.061, 0.067, 0.003], [0.53, 0.054, 0.058, 0.004], [0.49, 0.053, 0.057, 0.003], [0.42, 0.053, 0.058, -0.008], [0.35, 0.052, 0.057, -0.014], [0.26, 0.043, 0.047, -0.01], [0.16, 0.035, 0.038, -0.004], [0.095, 0.034, 0.038, -0.002]];
    const leg = (list, pal, add, sh = 1) => g.loft(list.map(([y, rx, rz, cz]) => g.ring(y, X * (y > 0.8 ? 0.97 : 1), cz - 0.002, rx * lr + add(y), rz * lr + add(y), wt(y), (p) => sh * (0.72 + 0.28 * clamp((p[0] * s - 0.03) / 0.07)), 2.1, 12)).reverse(), pal, { cap0: [0, -1, 0] });
    if (bare) leg(L.filter((l) => l[0] < bare + 0.09), P.SKIN, () => 0);
    if (!bare || o.legs === 'shorts') { const cut = o.legs === 'shorts' ? 0.5 : 0, slim = o.slim ? 0.006 : 0.012; leg(L.filter((l) => l[0] > cut), P.LEGS, (y) => 0.006 + slim * smooth(0.62, cut || 0.12, y) + (cut ? 0.012 : 0)); if (!cut) leg([[0.13, 0.036, 0.04, -0.002], [0.078, 0.038, 0.043, 0.002]], P.LEGS, () => 0.006 + slim, 0.8); }
    // shoe: rings run heel to toe
    const boot = o.boots, sh = (z, w, h, y0) => { const q = []; for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU, c = Math.cos(a), sn = Math.sin(a), e = 2.6, kk = Math.pow(Math.pow(Math.abs(sn), e) + Math.pow(Math.abs(c), e), -1 / e); q.push([X + s * 0.004 + sn * kk * w, y0 + (h - y0) * (0.5 + 0.5 * c * kk), z]); } return { q: q.reverse(), w: [[Ft, 1]], sh: 1 }; };
    const Z = [[-0.083, 0.018, 0.06, 0.018], [-0.076, 0.032, 0.082, 0.014], [-0.045, 0.039, boot ? 0.13 : 0.098, 0.012], [0.0, 0.04, boot ? 0.125 : 0.096, 0.012], [0.045, 0.042, 0.082, 0.012], [0.09, 0.047, 0.064, 0.012], [0.13, 0.046, 0.054, 0.014], [0.16, 0.036, 0.046, 0.016], [0.178, 0.018, 0.034, 0.02]].map((z) => z.map((v, i) => (i ? v * by(0.93, 0.98) : v)));
    g.loft(Z.map((z) => sh(...z)), P.SHOES, { cap0: true, cap1: true, flip: false }); g.loft(Z.map(([z, w]) => { const r = sh(z * 1.03, w * 1.07, 0.021, 0); return r; }), o.soles ?? P.WHITE, { cap0: true, cap1: true });
  }

  if (o.bag === 'pack') { g.box(0, 1.08, -0.17 * k, 0.25, 0.32, 0.13, P.ACC, 0.95, [[B.CHEST, 0.8], [B.SPINE, 0.2]], { taper: 0.88 }); g.box(0, 1.11, -0.25 * k, 0.18, 0.14, 0.05, P.ACC, 0.75, [[B.CHEST, 0.8], [B.SPINE, 0.2]]); for (const s of [1, -1]) g.tube([[0.09 * s, 1.42, -0.09], [0.1 * s, 1.44, 0.0], [0.1 * s, 1.36, 0.115], [0.115 * s, 1.18, 0.1], [0.12 * s, 1.1, -0.06]], [0.016, 0.018, 0.018, 0.014, 0.012], P.ACC, 0.65, [[B.CHEST, 1]], 6); }
  if (o.bag === 'tote') { g.box(0.24, 0.72, 0.0, 0.07, 0.26, 0.28, P.ACC, 0.95, [[B.HIPS, 1]]); g.tube([[0.23, 0.98, 0.07], [0.17, 1.44, 0.04], [0.17, 1.44, -0.05], [0.23, 0.98, -0.07]], [0.008, 0.01, 0.01, 0.008], P.ACC, 0.7, [[B.CHEST, 0.7], [B.HIPS, 0.3]], 5); }
  if (o.badge) g.box(0.075, 1.29, top === 'coat' ? 0.133 : 0.125, 0.032, 0.04, 0.012, P.WHITE, 1.1, [[B.CHEST, 1]]); if (o.belt) for (const s of [1, -1]) g.box(0.165 * s, 0.93, 0.0, 0.045, 0.12, 0.08, P.SHOES, 0.4, [[B.HIPS, 1]]);
  return g.build();
}
