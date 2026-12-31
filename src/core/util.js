import * as THREE from 'three';

export const TAU = Math.PI * 2;
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const inv = (a, b, x) => clamp((x - a) / (b - a));
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Frame-rate independent exponential approach. */
export const damp = (a, b, k, dt) => b + (a - b) * Math.exp(-k * dt);
export const wrapAngle = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
export const angleDelta = (from, to) => wrapAngle(to - from);
export const dampAngle = (a, b, k, dt) => a + angleDelta(a, b) * (1 - Math.exp(-k * dt));
export const dist2 = (ax, az, bx, bz) => { const dx = ax - bx, dz = az - bz; return dx * dx + dz * dz; };
export const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
export const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
export const pick = (arr) => arr[(Math.random() * arr.length) | 0];
export const money = (n) => '$' + Math.round(n).toLocaleString('en-US');

/** Small seeded RNG so the island is identical on every load. */
export class Rng {
  constructor(seed = 1) { this.s = seed >>> 0; }
  r() {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a, b) { return a + this.r() * (b - a); }
  int(a, b) { return Math.floor(this.range(a, b + 1)); }
  pick(a) { return a[Math.floor(this.r() * a.length)]; }
  chance(p) { return this.r() < p; }
}

const hash = (x, y) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export function noise2(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return lerp(lerp(hash(xi, yi), hash(xi + 1, yi), u), lerp(hash(xi, yi + 1), hash(xi + 1, yi + 1), u), v);
}
export function fbm(x, y, oct = 4) {
  let a = 0.5, s = 0, n = 0;
  for (let i = 0; i < oct; i++) { s += a * noise2(x, y); n += a; a *= 0.5; x = x * 2.03 + 17.1; y = y * 2.03 - 9.7; }
  return s / n;
}

const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _col = new THREE.Color();
const colorCache = new Map();
/** Hex (sRGB) to a cached linear [r,g,b]. Arrays pass straight through. */
export function rgb(c) {
  if (Array.isArray(c)) return c;
  let v = colorCache.get(c);
  if (!v) { _col.set(c); v = [_col.r, _col.g, _col.b]; colorCache.set(c, v); }
  return v;
}
export const shade = (c, k) => { const v = rgb(c); return [v[0] * k, v[1] * k, v[2] * k]; };
export const mixc = (a, b, t) => { const x = rgb(a), y = rgb(b); return [lerp(x[0], y[0], t), lerp(x[1], y[1], t), lerp(x[2], y[2], t)]; };

/**
 * Accumulates triangles for one merged mesh. Everything static in the world is
 * poured through here so that a whole city chunk ends up as a single draw call.
 * `attrs` maps extra attribute names to item sizes; `cur` holds their default value.
 */
export class Geo {
  constructor(attrs = {}) {
    this.p = []; this.n = []; this.c = []; this.i = [];
    this.attrs = attrs; this.a = {}; this.cur = {};
    for (const k in attrs) { this.a[k] = []; this.cur[k] = new Array(attrs[k]).fill(0); }
    this.stack = []; this.m = null; this.nm = new THREE.Matrix3();
  }
  get count() { return this.p.length / 3; }
  push(m) { this.stack.push(this.m); this.m = this.m ? this.m.clone().multiply(m) : m.clone(); this.nm.getNormalMatrix(this.m); return this; }
  pop() { this.m = this.stack.pop() || null; if (this.m) this.nm.getNormalMatrix(this.m); return this; }
  at(x, y, z, yaw = 0, s = 1) {
    return this.push(new THREE.Matrix4().makeRotationY(yaw).scale(new THREE.Vector3(s, s, s)).setPosition(x, y, z));
  }
  set(name, ...v) { this.cur[name] = v; return this; }
  vert(x, y, z, nx, ny, nz, col, ex) {
    if (this.m) {
      _v.set(x, y, z).applyMatrix4(this.m); x = _v.x; y = _v.y; z = _v.z;
      _n.set(nx, ny, nz).applyMatrix3(this.nm).normalize(); nx = _n.x; ny = _n.y; nz = _n.z;
    }
    if (typeof col === 'string') col = rgb(col);
    const id = this.p.length / 3;
    this.p.push(x, y, z); this.n.push(nx, ny, nz); this.c.push(col[0], col[1], col[2]);
    for (const k in this.attrs) { const v = (ex && ex[k]) || this.cur[k]; for (let q = 0; q < this.attrs[k]; q++) this.a[k].push(v[q]); }
    return id;
  }
  tri(a, b, c) { this.i.push(a, b, c); }
  /** Four corners, counter-clockwise seen from outside. `ex` may be one record or one per corner. */
  quad(a, b, c, d, col, ex, nrm) {
    col = rgb(col);
    let nx, ny, nz;
    if (nrm) [nx, ny, nz] = nrm; else {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
      nx = uy * vz - uz * vy; ny = uz * vx - ux * vz; nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    }
    const e = Array.isArray(ex) ? ex : [ex, ex, ex, ex];
    const i0 = this.vert(...a, nx, ny, nz, col, e[0]), i1 = this.vert(...b, nx, ny, nz, col, e[1]);
    const i2 = this.vert(...c, nx, ny, nz, col, e[2]), i3 = this.vert(...d, nx, ny, nz, col, e[3]);
    this.i.push(i0, i1, i2, i0, i2, i3);
    return this;
  }
  tri3(a, b, c, col, ex) {
    col = rgb(col);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    this.i.push(this.vert(...a, nx, ny, nz, col, ex), this.vert(...b, nx, ny, nz, col, ex), this.vert(...c, nx, ny, nz, col, ex));
    return this;
  }
  /** Box centred on x,z and standing on y. `top` scales the top face for tapered shapes. */
  box(x, y, z, w, h, d, col, o = {}) {
    if (o.yaw) { this.at(x, y, z, o.yaw); const { yaw, ...r } = o; this.box(0, 0, 0, w, h, d, col, r); return this.pop(); }
    const hw = w / 2, hd = d / 2, t = o.taper ?? 1, tw = hw * (o.taperX ?? t), td = hd * (o.taperZ ?? t), y1 = y + h;
    const sx = o.shiftX || 0, sz = o.shiftZ || 0;
    const A = [x - hw, y, z + hd], B = [x + hw, y, z + hd], C = [x + hw, y, z - hd], D = [x - hw, y, z - hd];
    const E = [x - tw + sx, y1, z + td + sz], F = [x + tw + sx, y1, z + td + sz], Gx = [x + tw + sx, y1, z - td + sz], H = [x - tw + sx, y1, z - td + sz];
    if (o.sides !== false) {
      this.quad(A, B, F, E, col, o.ex); this.quad(B, C, Gx, F, col, o.ex);
      this.quad(C, D, H, Gx, col, o.ex); this.quad(D, A, E, H, col, o.ex);
    }
    if (o.top !== false) this.quad(E, F, Gx, H, o.topCol ?? col, o.ex);
    if (o.bottom) this.quad(D, C, B, A, col, o.ex);
    return this;
  }
  /** Upright cylinder / cone frustum with smooth sides. */
  cyl(x, y, z, r0, r1, h, seg, col, o = {}) {
    col = rgb(col);
    const base = this.count, slope = (r0 - r1) / (h || 1);
    for (let s = 0; s <= seg; s++) {
      const a = (s / seg) * TAU, cx = Math.sin(a), cz = Math.cos(a), l = Math.hypot(1, slope);
      this.vert(x + cx * r0, y, z + cz * r0, cx / l, slope / l, cz / l, col, o.ex);
      this.vert(x + cx * r1, y + h, z + cz * r1, cx / l, slope / l, cz / l, col, o.ex);
    }
    for (let s = 0; s < seg; s++) { const q = base + s * 2; this.i.push(q, q + 2, q + 3, q, q + 3, q + 1); }
    if (o.cap !== false && r1 > 0.001) this.disc(x, y + h, z, r1, seg, o.capCol ? rgb(o.capCol) : col, 1, o.ex);
    if (o.bottom) this.disc(x, y, z, r0, seg, col, -1, o.ex);
    return this;
  }
  disc(x, y, z, r, seg, col, up = 1, ex) {
    col = rgb(col);
    const c = this.vert(x, y, z, 0, up, 0, col, ex);
    for (let s = 0; s <= seg; s++) { const a = (s / seg) * TAU; this.vert(x + Math.sin(a) * r, y, z + Math.cos(a) * r, 0, up, 0, col, ex); }
    for (let s = 0; s < seg; s++) up > 0 ? this.i.push(c, c + 1 + s, c + 2 + s) : this.i.push(c, c + 2 + s, c + 1 + s);
    return this;
  }
  sphere(x, y, z, rx, ry, rz, ws, hs, col, o = {}) {
    col = rgb(col);
    const base = this.count, t0 = o.t0 ?? 0, t1 = o.t1 ?? Math.PI;
    for (let j = 0; j <= hs; j++) for (let i = 0; i <= ws; i++) {
      const t = lerp(t0, t1, j / hs), a = (i / ws) * TAU, st = Math.sin(t), ct = Math.cos(t);
      const k = o.wobble ? 1 + (noise2(i % ws * 1.7 + (o.seed || 0), j * 1.7) - 0.5) * o.wobble : 1;
      const nx = st * Math.sin(a) / rx, ny = ct / ry, nz = st * Math.cos(a) / rz, l = Math.hypot(nx, ny, nz) || 1;
      this.vert(x + st * Math.sin(a) * rx * k, y + ct * ry * k, z + st * Math.cos(a) * rz * k, nx / l, ny / l, nz / l, o.colf ? o.colf(ct) : col, o.ex);
    }
    for (let j = 0; j < hs; j++) for (let i = 0; i < ws; i++) {
      const q = base + j * (ws + 1) + i; this.i.push(q, q + ws + 1, q + ws + 2, q, q + ws + 2, q + 1);
    }
    return this;
  }
  /** Round bar between two points, used for cables, rails, pipes, limbs. */
  bar(a, b, r, seg, col, o = {}) {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), L = d.length(); if (L < 1e-5) return this;
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.divideScalar(L));
    this.push(new THREE.Matrix4().compose(new THREE.Vector3(...a), q, new THREE.Vector3(1, 1, 1)));
    this.cyl(0, 0, 0, r, o.r1 ?? r, L, seg, col, { bottom: true, ...o });
    return this.pop();
  }
  /** Square-section beam between two points. */
  beam(a, b, w, h, col, o = {}) {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), L = d.length(); if (L < 1e-5) return this;
    const m = new THREE.Matrix4().lookAt(new THREE.Vector3(...b), new THREE.Vector3(...a), new THREE.Vector3(0, 1, 0)).setPosition(a[0], a[1], a[2]);
    this.push(m); this.box(0, -h / 2, L / 2, w, h, L, col, { bottom: true, ...o });
    return this.pop();
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    for (const k in this.attrs) g.setAttribute(k, new THREE.Float32BufferAttribute(this.a[k], this.attrs[k]));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

/** Re-usable temporaries for hot paths. */
export const T = { v1: new THREE.Vector3(), v2: new THREE.Vector3(), v3: new THREE.Vector3(), v4: new THREE.Vector3(), q1: new THREE.Quaternion(), q2: new THREE.Quaternion(), m1: new THREE.Matrix4(), m2: new THREE.Matrix4(), e1: new THREE.Euler() };
