import { Geo, TAU, clamp, lerp, rgb, shade } from '../core/util.js';

/**
 * Procedural vehicle bodies. Local axes: +z forward, +y up, +x to the driver's left.
 * y = 0 is the road at rest. A car is a lofted lower shell plus a glazed cabin;
 * both are smooth functions, so lamps, seams and trim can be laid onto the surface.
 */

/** Surface codes read by the vehicle shader through the aM attribute ( code, parameter ). */
export const M = { PAINT: 0, LIVERY: 1, TRIM: 2, METAL: 3, HEAD: 4, TAIL: 5, IND_L: 6, IND_R: 7, REV: 8, SIREN_A: 9, SIREN_B: 10, SIGN: 11, TYRE: 12 };
export const ATTR = { aM: 2 };
const BLACK = '#15181a', DARK = '#0c0e0f', RUBBER = '#141516', CHROME = '#cfd6da', WHITE = [1, 1, 1];

/** Monotone cubic through [x, y] keys: smooth, never overshoots. */
export function curve(k) {
  if (typeof k === 'number') return () => k;
  const n = k.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((k[i + 1][1] - k[i][1]) / (k[i + 1][0] - k[i][0]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]));
  return (x) => {
    if (x <= k[0][0]) return k[0][1]; if (x >= k[n - 1][0]) return k[n - 1][1];
    let i = 0; while (x > k[i + 1][0]) i++;
    const h = k[i + 1][0] - k[i][0], t = (x - k[i][0]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * k[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * k[i + 1][1] + (t3 - t2) * h * m[i + 1];
  };
}
const norm = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** Tessellates P(u, v). `flip` turns it inside out; normals come from the surface itself. */
export function surface(g, P, u0, u1, nu, v0, v1, nv, col, o = {}) {
  const e = 0.004, id = [], off = o.off || 0;
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = lerp(u0, u1, i / nu), v = lerp(v0, v1, j / nv), p = P(u, v);
    let c = [0, 0, 0]; // where the patch pinches to a line, borrow the slope from further in
    for (const [a, b] of [[u, v], [lerp(u, 0.5, 0.12), lerp(v, 0.5, 0.12)], [lerp(u, 0.5, 0.4), lerp(v, 0.5, 0.4)]]) {
      c = cross(sub(P(Math.min(1, a + e), b), P(Math.max(0, a - e), b)), sub(P(a, Math.min(1, b + e)), P(a, Math.max(0, b - e)))); if (Math.hypot(...c) > 1e-9) break;
    }
    let n = Math.hypot(...c) > 1e-9 ? norm(...c) : [Math.sign(p[0]) * (o.flip ? -1 : 1) || 1, 0, 0]; if (o.flip) n = n.map((q) => -q);
    id.push(g.vert(p[0] + n[0] * off, p[1] + n[1] * off, p[2] + n[2] * off, n[0], n[1], n[2], col));
  }
  const w = nu + 1;
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = id[j * w + i], b = id[j * w + i + 1], c = id[(j + 1) * w + i + 1], d = id[(j + 1) * w + i];
    if (o.flip) g.i.push(a, c, b, a, d, c); else g.i.push(a, b, c, a, c, d);
  }
}

/* ------------------------------------------------------------------ lower shell */

export class Body {
  constructor(s, lod) {
    this.s = s; this.lod = lod; this.g = new Geo(ATTR); this.glass = new Geo(ATTR);
    this.zf = s.L / 2; this.zr = -s.L / 2;
    for (const k of ['top', 'sh', 'plan', 'bot', 'prof']) this[k] = curve(s[k]);
    this.p = s.crown || 2.6; this.Ra = s.wr + (s.archGap ?? 0.055);
  }
  mat(code, param = 0.5) { this.g.set('aM', code, param); return this.g; }
  paint() { return this.mat(this.s.livery ? M.LIVERY : M.PAINT, 0); }
  get col() { return this.s.livery || WHITE; }

  /** Nose and tail pull in along a quarter ellipse, so the ends are rounded in plan and profile. */
  end(z) {
    const f = this.s.nose, r = this.s.tail || f;
    const k = (d, e) => { const t = clamp(d / e[0]), c = 1 - Math.sqrt(Math.max(0, 1 - t * t)); return [c * e[1], c * e[2], c * e[3]]; };
    return z > 0 ? k(z - (this.zf - f[0]), f) : k(this.zr + r[0] - z, r);
  }
  frame(z) {
    const [inset, drop, lift] = this.end(z), w = this.plan(z) - inset, yb = this.bot(z) + lift, ys = this.sh(z) - drop, yt = this.top(z) - drop * 0.8;
    return { w, yb, ys, yt };
  }
  bulge(z, v) { const s = this.s; if (!s.flare) return 0; let b = 0; for (const zw of [s.zf, s.zr]) b += Math.exp(-(((z - zw) / 0.5) ** 2)); return s.flare * b * Math.sin(Math.PI * clamp(v * 0.95)) ** 1.5; }
  /** Side surface at height fraction v, top surface at x fraction u. */
  side(z, v, f = this.frame(z)) { return [f.w * this.prof(v) + this.bulge(z, v), lerp(f.yb, f.ys, v), z]; }
  deck(z, u, f = this.frame(z)) { const x = f.w * this.prof(1); return [x * u, f.ys + (f.yt - f.ys) * (1 - Math.pow(Math.abs(u), this.p)), z]; }
  at(z, q) { return q <= 1 ? this.side(z, q) : this.deck(z, 2 - q); }
  /** Side point at an absolute height. */
  sideY(z, y) { const f = this.frame(z); return this.side(z, clamp((y - f.yb) / (f.ys - f.yb)), f); }
  arch(z) { const s = this.s; let y = -1; for (const zw of s.arches || [s.zf, s.zr]) { const d = Math.abs(z - zw); if (d < this.Ra) y = Math.max(y, s.wr + Math.sqrt(this.Ra * this.Ra - d * d)); } return y; }
  normal(z, q) {
    const e = 0.012, a = this.at(Math.min(this.zf, z + e), q), b = this.at(Math.max(this.zr, z - e), q), c = this.at(z, Math.min(2, q + e)), d = this.at(z, Math.max(0, q - e));
    if (q > 0.985 && q < 1.015) { const l = this.at(z, 1.03), k = this.at(z, 0.97); return norm(...cross(sub(l, k), sub(a, b))).map((n) => n); }
    return norm(...cross(sub(c, d), sub(a, b)));
  }

  shell() {
    const s = this.s, { zf, zr, Ra, lod } = this, zs = [], step = lod ? 0.5 : 0.17;
    for (let z = zr; z < zf; z += step) zs.push(z); zs.push(zf);
    for (const [d, e] of [[1, s.nose], [-1, s.tail || s.nose]]) for (let i = 0; i < (lod ? 3 : 6); i++) { const a = ((i + 0.0) / (lod ? 3 : 6)) * Math.PI * 0.5; zs.push(d * (s.L / 2 - e[0] + e[0] * Math.sin(a))); }
    for (const zw of s.arches || [s.zf, s.zr]) { const n = lod ? 4 : 14; for (let i = 0; i <= n; i++) zs.push(zw - Math.cos((i / n) * Math.PI) * (Ra - 0.0004)); zs.push(zw - Ra - 0.0025, zw + Ra + 0.0025); }
    const c = s.cab, tub = c && !s.noTub; if (tub) zs.push(c.zr0 + 0.06, c.zf0 - 0.04);
    zs.forEach((z, i) => { zs[i] = clamp(z, zr, zf); }); zs.sort((a, b) => a - b); const Z = zs.filter((z, i) => !i || z - zs[i - 1] > 0.0018);
    const qs = lod ? [0, 0.35, 0.66, 0.9, 1, 1.14, 1.6, 2] : [0, 0.1, 0.24, 0.42, 0.58, 0.68, 0.78, 0.87, 0.94, 1, 1.05, 1.14, 1.3, 1.6, 2], TUB = lod ? 5 : 11;
    const g = this.paint(), col = this.col;
    const rows = Z.map((z) => {
      const f = this.frame(z), ar = this.arch(z);
      return { z, f, R: qs.map((q) => {
        let p = q <= 1 ? this.side(z, q, f) : this.deck(z, 2 - q, f);
        if (q < 1 && p[1] < ar) p = this.side(z, clamp((ar - f.yb) / (f.ys - f.yb)), f);
        return { p, n: this.normal(z, q) };
      }) };
    });
    for (const sd of [1, -1]) {
      let prev = null;
      for (const r of rows) {
        const id = r.R.map(({ p, n }) => g.vert(p[0] * sd, p[1], p[2], n[0] * sd, n[1], n[2], col));
        if (prev) for (let k = 0; k < id.length - 1; k++) {
          if (tub && k >= TUB && prev.z > c.zr0 && r.z < c.zf0) continue; // open above the seats
          const a = prev.id[k], b = id[k], e = id[k + 1], d = prev.id[k + 1];
          if (sd > 0) g.i.push(a, e, b, a, d, e); else g.i.push(a, b, e, a, e, d);
        }
        prev = { id, z: r.z };
      }
    }
    // flat ends
    for (const r of [rows[0], rows[rows.length - 1]]) {
      const nz = r === rows[0] ? -1 : 1, L = [], Rr = [];
      for (const { p } of r.R) { L.push(g.vert(p[0], p[1], p[2], 0, 0, nz, col)); Rr.push(g.vert(-p[0], p[1], p[2], 0, 0, nz, col)); }
      for (let k = 0; k < L.length - 1; k++) if (nz > 0) g.i.push(L[k], L[k + 1], Rr[k + 1], L[k], Rr[k + 1], Rr[k]); else g.i.push(L[k], Rr[k + 1], L[k + 1], L[k], Rr[k], Rr[k + 1]);
    }
    // underside
    this.mat(M.TRIM, 0.95);
    for (let i = 0; i < rows.length - 1; i++) { const a = rows[i], b = rows[i + 1], x0 = a.f.w * 0.94, x1 = b.f.w * 0.94; g.quad([x0, a.f.yb + 0.01, a.z], [-x0, a.f.yb + 0.01, a.z], [-x1, b.f.yb + 0.01, b.z], [x1, b.f.yb + 0.01, b.z], DARK, undefined, [0, -1, 0]); }
    this.wells(); if (tub) this.tub(TUB, qs);
  }

  /** Dark tubs behind the wheels, so you never see through the car. */
  wells() {
    const s = this.s, g = this.mat(M.TRIM, 0.95), n = this.lod ? 5 : 10, R = this.Ra + 0.004;
    for (const zw of s.arches || [s.zf, s.zr]) for (const sd of [1, -1]) {
      const X = this.sideY(zw, s.wr + R)[0] - 0.012, xi = X - Math.min(0.44, s.ww + 0.16), pt = (a, x) => [x * sd, s.wr + Math.sin(a) * R, zw + Math.cos(a) * R];
      for (let i = 0; i < n; i++) {
        const a = lerp(-0.5, Math.PI + 0.5, i / n), b = lerp(-0.5, Math.PI + 0.5, (i + 1) / n), q = [pt(a, xi), pt(a, X), pt(b, X), pt(b, xi)], m = (a + b) / 2;
        g.quad(...(sd > 0 ? q : q.reverse()), DARK, undefined, [0, -Math.sin(m), -Math.cos(m)]);
        const c = [xi * sd, s.wr, zw], w = [c, pt(a, xi), pt(b, xi)]; g.tri3(...(sd > 0 ? [w[0], w[2], w[1]] : w), DARK);
      }
    }
  }
  tub(TUB, qs) {
    const s = this.s, c = s.cab, g = this.mat(M.TRIM, 0.9), inner = '#1b1d20', u = 2 - qs[TUB], z0 = c.zr0 + 0.06, z1 = c.zf0 - 0.04, fy = c.floor ?? Math.min(this.sh(0) - 0.42, 0.5), n = 6;
    const E = (z, sd) => { const p = this.deck(z, u); return [p[0] * sd, p[1] + 0.004, z]; };
    for (const sd of [1, -1]) for (let i = 0; i < n; i++) { const a = E(lerp(z0, z1, i / n), sd), b = E(lerp(z0, z1, (i + 1) / n), sd), q = [[a[0], fy, a[2]], [b[0], fy, b[2]], b, a]; g.quad(...(sd < 0 ? q : q.reverse()), inner); }
    const A = E(z0, 1), B = E(z1, 1); g.quad([-A[0], fy, z0], [A[0], fy, z0], [A[0], A[1], z0], [-A[0], A[1], z0], inner); g.quad([B[0], fy, z1], [-B[0], fy, z1], [-B[0], B[1], z1], [B[0], B[1], z1], inner);
    const w = Math.max(A[0], B[0]); g.quad([-w, fy, z1], [w, fy, z1], [w, fy, z0], [-w, fy, z0], DARK, undefined, [0, 1, 0]);
    if (!this.lod) this.seats(fy);
  }
  seats(fy) {
    const c = this.s.cab, g = this.g, col = c.trim || '#2b2422', rows = c.seats || [[0.02, 0.37], [-0.86, 0.37]];
    for (const [z, x] of rows) for (const sd of [1, -1]) {
      this.mat(M.TRIM, 0.8); const y = c.seatY ?? fy + 0.12;
      g.box(x * sd, y, z, 0.5, 0.16, 0.5, col); g.box(x * sd, y + 0.14, z - 0.26, 0.48, 0.52, 0.14, col, { shiftZ: -0.09, taperX: 0.86 }); g.box(x * sd, y + 0.68, z - 0.35, 0.24, 0.16, 0.09, col);
    }
    // dash, wheel and binnacle in front of the driver
    const zd = c.zf0 - 0.1, yd = this.deck(c.zf0, 0.5)[1] - 0.06, w = this.deck(c.zf0, 0.86)[0]; this.mat(M.TRIM, 0.85); g.box(0, yd - 0.3, zd - 0.12, w * 1.94, 0.34, 0.36, '#191b1d', { shiftZ: 0.1 });
    const [wx, wy, wz] = this.wheelAt(); this.mat(M.TRIM, 0.6);
    for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU, b = ((i + 1) / 12) * TAU, q = (t) => [wx + Math.cos(t) * 0.18, wy + Math.sin(t) * 0.17, wz + Math.sin(t) * 0.07]; g.bar(q(a), q(b), 0.014, 5, BLACK, { cap: false, bottom: false }); }
    g.bar([wx - 0.17, wy, wz], [wx + 0.17, wy, wz], 0.014, 4, BLACK); g.bar([wx, wy, wz], [wx, wy - 0.08, wz + 0.25], 0.03, 5, BLACK);
  }
  /** Steering-wheel centre; the driver's hands reach for it. */
  wheelAt() { const c = this.s.cab; return c.wheel || [c.seats?.[0]?.[1] ?? 0.37, (c.seatY ?? 0.5) + 0.46, (c.seats?.[0]?.[0] ?? 0.02) + 0.5]; }

  /* ---------------------------------------------------------------- cabin */

  cabin() {
    const s = this.s, c = s.cab, g = this.g, G = this.glass, roof = curve(c.roof), wr = curve(c.wr), bow = c.bow ?? 0.03, lod = this.lod, crown = c.crown ?? 0.045;
    const top = c.zf1 - c.zr1, col = c.col || this.col, body = () => (c.trimRoof ? this.mat(M.TRIM, 0.6) : c.liveryRoof ? this.mat(M.LIVERY, 0) : this.paint()), roofCol = c.trimRoof ? BLACK : col;
    const base = (z, u) => this.deck(z, u);
    // side glass, from rear (u = 0) to front (u = 1)
    const side = (sd) => (u, v) => { const zb = lerp(c.zr0, c.zf0, u), zt = lerp(c.zr1, c.zf1, u), b = base(zb, 0.965); return [(lerp(b[0], wr(zt), v) + bow * Math.sin(Math.PI * v)) * sd, lerp(b[1], roof(zt), v), lerp(zb, zt, v)]; };
    const nB = c.bulgeF ?? 0.13, nT = c.bulgeFT ?? 0.05, rB = c.bulgeR ?? 0.1, rT = c.bulgeRT ?? 0.04, bend = (u) => 1 - (2 * u - 1) ** 2;
    const front = (u, v) => { const k = 1 - 2 * u, zb = c.zf0 + nB * bend(u), b = base(Math.min(zb, this.zf - 0.02), k * 0.965); const b0 = base(c.zf0, 0.965); return [lerp(b0[0], wr(c.zf1), v) * k, lerp(b[1], roof(c.zf1) + crown * 0.55 * bend(u), v), lerp(zb, c.zf1 + nT * bend(u), v)]; };
    const back = (u, v) => { const k = 2 * u - 1, zb = c.zr0 - rB * bend(u), b = base(Math.max(zb, this.zr + 0.02), k * 0.965); const b0 = base(c.zr0, 0.965); return [lerp(b0[0], wr(c.zr1), v) * k, lerp(b[1], roof(c.zr1) + crown * 0.55 * bend(u), v), lerp(zb, c.zr1 - rT * bend(u), v)]; };
    const NU = lod ? 2 : 1, wrap = (P, wins, vs, nuG, flip) => {
      // horizontal bands: sill trim, window band, header
      const U = []; let x = 0; for (const [a, b] of wins) { if (a > x + 1e-4) U.push([x, a, 'p']); U.push([a, b, 'g']); x = b; } if (x < 1 - 1e-4) U.push([x, 1, 'p']);
      for (const [a, b, k] of U) {
        const nu = Math.max(1, Math.round((b - a) * nuG)), t = c.border ?? 0.011;
        if (k === 'p') { body(); surface(g, P, a, b, nu, 0, 1, lod ? 1 : 4, roofCol, { flip }); continue; }
        this.mat(M.TRIM, 0.6); surface(g, P, a, b, nu, 0, vs[0], 1, BLACK, { flip }); surface(g, P, a, b, nu, vs[1], vs[1] + (1 - vs[1]) * 0.35, 1, BLACK, { flip });
        surface(g, P, a, a + t, 1, vs[0], vs[1], lod ? 1 : 3, BLACK, { flip }); surface(g, P, b - t, b, 1, vs[0], vs[1], lod ? 1 : 3, BLACK, { flip });
        body(); surface(g, P, a, b, nu, vs[1] + (1 - vs[1]) * 0.35, 1, 1, roofCol, { flip });
        surface(G, P, a + t, b - t, Math.max(1, Math.round((b - a) * nuG * 0.8)), vs[0], vs[1], lod ? 1 : 3, WHITE, { flip, off: -0.006 });
      }
    };
    void NU; const vs = c.band || [0.05, 0.92];
    if (!c.open) { wrap(side(1), c.side, vs, lod ? 2 : 6, true); wrap(side(-1), c.side, vs, lod ? 2 : 6, false); wrap(back, c.back || [[0.07, 0.93]], c.bandR || vs, lod ? 3 : 10, true); }
    wrap(front, [[c.pillar ?? 0.045, 1 - (c.pillar ?? 0.045)]], c.bandF || [0.03, 0.95], lod ? 3 : 10, true);
    if (!c.open) {
      const lid = (u, w) => { const k = 2 * u - 1, z = lerp(c.zr1 - rT * bend(u), c.zf1 + nT * bend(u), w), h = Math.pow(Math.sin(Math.PI * clamp(w)), 0.6); return [k * wr(lerp(c.zr1, c.zf1, w)), roof(lerp(c.zr1, c.zf1, w)) + crown * (1 - Math.abs(k) ** 2.6) * lerp(0.55, 1, h), z]; };
      body(); surface(g, lid, 0, 1, lod ? 4 : 10, 0, 1, lod ? 2 : 8, roofCol, { flip: true });
      this.mat(M.TRIM, 0.9); surface(g, lid, 0.03, 0.97, 4, 0.03, 0.97, 3, '#6b665e', { off: -0.045 }); // headlining
    }
    this.lid = { wr, roof, top }; this.sideP = side; this.frontP = front; this.backP = back;
  }

  /* ---------------------------------------------------------------- detailing */

  /** Patch laid on both flanks between two stations and two heights. */
  flank(z0, z1, y0, y1, code, param, col, o = {}) {
    const g = this.mat(code, param), P = (sd) => (u, v) => { const z = lerp(z0, z1, u), p = this.sideY(z, lerp(y0(z), y1(z), v)); return [p[0] * sd, p[1], p[2]]; }, f = (y) => (typeof y === 'function' ? y : () => y); y0 = f(y0); y1 = f(y1);
    for (const sd of o.only ? [o.only] : [1, -1]) surface(g, P(sd), 0, 1, o.nu || (this.lod ? 2 : 6), 0, 1, o.nv || 2, col, { off: o.off ?? 0.006, flip: sd > 0 });
  }
  /** Rectangle on the flat nose (+1) or tail (-1); x may be mirrored. */
  face(dir, x0, x1, y0, y1, code, param, col, o = {}) {
    const g = this.mat(code, param), z = (dir > 0 ? this.zf : this.zr) + dir * (o.off ?? 0.006);
    for (const sd of o.single ? [1] : [1, -1]) { const a = Math.min(x0 * sd, x1 * sd), b = Math.max(x0 * sd, x1 * sd), d = o.slant || 0, sa = sd > 0 ? 0 : d, sb = sd > 0 ? d : 0; const q = dir > 0 ? [[a, y0 + sa, z], [b, y0 + sb, z], [b, y1 + sb, z], [a, y1 + sa, z]] : [[b, y0 + sb, z], [a, y0 + sa, z], [a, y1 + sa, z], [b, y1 + sb, z]]; g.quad(...q, col); if (x0 === -x1) break; }
  }
  /** Thin dark line following the bodywork: panel gaps. */
  seamZ(z, y0, y1) { this.flank(z - 0.006, z + 0.006, y0, y1, M.TRIM, 0.9, DARK, { nu: 1, nv: 6, off: 0.004 }); }
  seamY(z0, z1, y) { this.flank(z0, z1, (z) => (typeof y === 'function' ? y(z) : y) - 0.005, (z) => (typeof y === 'function' ? y(z) : y) + 0.005, M.TRIM, 0.9, DARK, { nu: 14, nv: 1, off: 0.004 }); }
  seamTop(z, k = 0.93) { const g = this.mat(M.TRIM, 0.9); surface(g, (u, v) => this.deck(z - 0.006 + 0.012 * v, lerp(k, -k, u)), 0, 1, 10, 0, 1, 1, DARK, { off: 0.004, flip: false }); }
  /** Stripe or panel laid on the bonnet, roof deck or boot. */
  deckPatch(z0, z1, u0, u1, code, param, col, o = {}) { const g = this.mat(code, param); surface(g, (a, b) => this.deck(lerp(z0, z1, b), lerp(u1, u0, a)), 0, 1, o.nu || 4, 0, 1, o.nv || 10, col, { off: o.off ?? 0.005, flip: false }); }

  mirrors(col = this.col) {
    const c = this.s.cab, z = c.zf0 - 0.26, p = this.deck(z, 0.99), g = this.g;
    for (const sd of [1, -1]) { this.mat(M.TRIM, 0.6); g.beam([p[0] * sd, p[1] + 0.03, z], [(p[0] + 0.1) * sd, p[1] + 0.1, z], 0.05, 0.03, BLACK); this.mat(this.s.livery ? M.LIVERY : M.PAINT); g.sphere((p[0] + 0.15) * sd, p[1] + 0.13, z, 0.105, 0.072, 0.075, 8, 6, col); this.mat(M.METAL, 0.05); g.quad([(p[0] + 0.15) * sd + 0.085, p[1] + 0.075, z - 0.066], [(p[0] + 0.15) * sd - 0.085, p[1] + 0.075, z - 0.066], [(p[0] + 0.15) * sd - 0.085, p[1] + 0.185, z - 0.066], [(p[0] + 0.15) * sd + 0.085, p[1] + 0.185, z - 0.066], '#8fa3ad'); }
  }
  handles(zs, dy = 0.13) { for (const z of zs) { const p = this.sideY(z, this.sh(z) - dy); this.mat(this.s.chrome ? M.METAL : M.TRIM, 0.3); for (const sd of [1, -1]) this.g.box((p[0] + 0.012) * sd, p[1] - 0.014, z, 0.026, 0.03, 0.17, this.s.chrome ? CHROME : BLACK); } }
  plate(dir, y, col = '#e9e4d2') { this.face(dir, -0.26, 0.26, y, y + 0.115, M.TRIM, 0.6, col, { off: 0.016 }); this.face(dir, -0.2, 0.2, y + 0.035, y + 0.08, M.TRIM, 0.6, '#1f4f63', { off: 0.018 }); }
  exhaust(xs, y, r = 0.045) { this.mat(M.METAL, 0.25); for (const x of xs) { this.g.bar([x, y, this.zr + 0.2], [x, y, this.zr - 0.03], r, 10, '#8d9396', { cap: false }); this.mat(M.TRIM, 0.9); this.g.disc(0, 0, 0, 0, 3, DARK); this.g.bar([x, y, this.zr + 0.1], [x, y, this.zr - 0.02], r * 0.82, 10, DARK); this.mat(M.METAL, 0.25); } }
  /** Panel gaps, handles and mirrors common to every closed car. */
  doors(zs, o = {}) {
    if (this.lod) return; const lo = (z) => this.frame(z).yb + 0.1, hi = (z) => this.sh(z) - 0.012;
    for (const z of zs) this.seamZ(z, lo(z), hi(z)); this.seamY(zs[zs.length - 1], zs[0], (z) => this.frame(z).yb + 0.1); this.handles(o.handles || zs.slice(1).map((z) => z + 0.17), o.dy);
    if (o.hood) this.seamTop(o.hood); if (o.boot) this.seamTop(o.boot);
  }
  done() { const c = this.s.cab; return { body: this.g.build(), glass: this.glass.count ? this.glass.build() : null, wheelAt: c ? this.wheelAt() : null }; }
}

/* ------------------------------------------------------------------ the garage */

const PROF = [[0, 0.93], [0.12, 0.965], [0.42, 0.99], [0.66, 1], [0.8, 0.988], [0.92, 0.962], [1, 0.92]];
const BOXY = [[0, 0.95], [0.1, 0.978], [0.5, 1], [0.8, 0.998], [0.94, 0.985], [1, 0.955]];

const sedanSpec = {
  L: 4.84, W: 1.88, wr: 0.345, ww: 0.225, zf: 1.44, zr: -1.42, tx: 0.79, prof: PROF, chrome: true,
  top: [[-2.42, 0.93], [-2.2, 0.99], [-1.6, 1.02], [0.75, 1.0], [1.2, 0.93], [2.05, 0.82], [2.42, 0.75]], sh: [[-2.42, 0.88], [-1.9, 0.935], [-1.4, 0.95], [0, 0.915], [0.8, 0.895], [1.5, 0.835], [2.1, 0.75], [2.42, 0.69]],
  plan: [[-2.42, 0.87], [-1.9, 0.915], [-1.0, 0.94], [0.2, 0.94], [1.4, 0.93], [2.0, 0.9], [2.42, 0.85]], bot: [[-2.42, 0.36], [-2.05, 0.26], [-1.7, 0.21], [1.7, 0.2], [2.1, 0.22], [2.42, 0.27]],
  nose: [0.34, 0.2, 0.07, 0.03], tail: [0.24, 0.13, 0.05, 0.05], flare: 0.018,
  cab: { zf0: 0.86, zf1: 0.05, zr1: -1.02, zr0: -1.72, roof: [[-1.1, 1.385], [-0.4, 1.415], [0.1, 1.39]], wr: [[-1.1, 0.575], [-0.4, 0.61], [0.1, 0.59]], side: [[0.17, 0.5], [0.535, 0.945]], trim: '#3a3029', seats: [[-0.1, 0.38], [-0.92, 0.38]], seatY: 0.42 },
};
function sedanTrim(b, o = {}) {
  const s = b.s, { zf, zr } = b;
  b.face(1, 0, 0.46, 0.55, 0.685, M.TRIM, 0.5, DARK, { off: 0.004 }); b.mat(M.METAL, 0.2); if (!b.lod) for (let i = 0; i < 4; i++) b.g.box(0, 0.565 + i * 0.032, zf + 0.01, 0.9, 0.009, 0.02, CHROME); b.g.box(0, 0.69, zf + 0.008, 0.96, 0.016, 0.022, CHROME);
  b.face(1, 0.48, 0.665, 0.565, 0.68, M.HEAD, 0, '#dfe9ee'); b.flank(zf - 0.33, zf - 0.002, (z) => lerp(0.6, 0.57, (z - zf + 0.33) / 0.33), 0.685, M.HEAD, 0, '#dfe9ee'); b.face(1, 0.5, 0.64, 0.53, 0.558, M.IND_L, 0, '#e08a2c', { single: true }); b.face(1, -0.64, -0.5, 0.53, 0.558, M.IND_R, 0, '#e08a2c', { single: true });
  b.face(1, -0.42, 0.42, 0.31, 0.44, M.TRIM, 0.7, DARK, { off: 0.004 }); b.face(1, 0.47, 0.6, 0.33, 0.42, M.TRIM, 0.7, DARK, { off: 0.004 }); b.plate(1, 0.44);
  b.face(-1, 0.42, 0.72, 0.68, 0.83, M.TAIL, 0, '#a3140f'); b.flank(zr + 0.002, zr + 0.26, 0.7, 0.835, M.TAIL, 0, '#a3140f'); b.face(-1, 0.3, 0.415, 0.7, 0.8, M.REV, 0, '#d9dcda'); b.face(-1, -0.72, -0.44, 0.645, 0.673, M.IND_R, 0, '#d07a22', { single: true }); b.face(-1, 0.44, 0.72, 0.645, 0.673, M.IND_L, 0, '#d07a22', { single: true });
  b.plate(-1, 0.66); b.mat(M.METAL, 0.2); b.g.box(0, 0.815, zr - 0.006, 0.56, 0.018, 0.02, CHROME); b.face(-1, -0.6, 0.6, 0.37, 0.47, M.TRIM, 0.8, BLACK, { off: 0.004 }); b.exhaust([0.52], 0.33);
  b.doors([1.0, -0.17, -1.12], { hood: 0.98, boot: -1.86, ...o.doors }); if (!b.lod) { b.mirrors(o.mirror); b.seamY(-1.95, 1.95, (z) => b.frame(z).yb + 0.16); b.mat(M.METAL, 0.22); for (const sd of [1, -1]) surface(b.g, (u, v) => { const p = b.sideP(sd)(u, 0.02 + 0.02 * v); return p; }, 0.16, 0.95, 8, 0, 1, 1, CHROME, { off: 0.008, flip: sd > 0 }); }
  if (!b.lod) { const z = b.s.cab.zf0; b.mat(M.TRIM, 0.7); for (const x of [0.12, -0.48]) { const p = b.frontP(0.5 - x / 1.6, 0.03), q = b.frontP(0.5 - (x + 0.42) / 1.6, 0.1); b.g.bar([p[0], p[1] + 0.02, p[2] + 0.02], [q[0], q[1] + 0.02, q[2] + 0.015], 0.008, 4, DARK); } void z; }
  void s;
}

const lightbar = (b, y, z, w = 0.62) => { const g = b.mat(M.TRIM, 0.5); g.box(0, y, z, w * 2, 0.045, 0.26, BLACK); b.mat(M.SIREN_A, 0); g.box(w * 0.55, y + 0.045, z, w * 0.82, 0.085, 0.24, '#20508f', { taper: 0.92 }); b.mat(M.SIREN_B, 0); g.box(-w * 0.55, y + 0.045, z, w * 0.82, 0.085, 0.24, '#c22a20', { taper: 0.92 }); b.mat(M.LIVERY); g.box(0, y + 0.045, z, w * 0.2, 0.08, 0.24, '#e8ecee'); };

export const BUILD = {
  sedan(lod) { const b = new Body(sedanSpec, lod); b.shell(); b.cabin(); sedanTrim(b); return b.done(); },

  taxi(lod) {
    const b = new Body({ ...sedanSpec, livery: rgb('#f0ead8') }, lod); b.shell(); b.cabin(); sedanTrim(b);
    b.flank(-2.05, 2.05, 0.5, 0.63, M.LIVERY, 0, rgb('#10837c'), { nu: 26, off: 0.0045 }); if (!lod) for (let i = 0; i < 26; i++) { const z = -1.98 + i * 0.156; if (Math.abs(Math.abs(z) - 1.43) < 0.46) continue; b.flank(z, z + 0.078, 0.635, 0.665, M.LIVERY, 0, rgb('#10837c'), { nu: 1, nv: 1 }); b.flank(z + 0.078, z + 0.156, 0.665, 0.695, M.LIVERY, 0, rgb('#10837c'), { nu: 1, nv: 1 }); }
    b.mat(M.TRIM, 0.6); b.g.box(0, 1.44, -0.42, 0.5, 0.03, 0.2, BLACK); b.mat(M.SIGN, 0); b.g.box(0, 1.47, -0.42, 0.46, 0.13, 0.15, '#ffd98a', { taper: 0.9 }); return b.done();
  },

  police(lod) {
    const b = new Body({ ...sedanSpec, livery: rgb('#e9edef'), chrome: false }, lod); b.shell(); b.cabin(); sedanTrim(b);
    b.flank(-1.0, 1.0, (z) => b.frame(z).yb + 0.12, (z) => b.sh(z) - 0.02, M.LIVERY, 0, rgb('#14222f'), { nu: 16, off: 0.0036 }); b.deckPatch(1.0, 2.05, -0.93, 0.93, M.LIVERY, 0, rgb('#14222f'), { nu: 8 });
    b.flank(-2.0, -1.0, 0.62, 0.7, M.LIVERY, 0, rgb('#1aa39a'), { nu: 14 }); b.flank(1.0, 2.0, 0.6, 0.68, M.LIVERY, 0, rgb('#1aa39a'), { nu: 14 }); b.flank(-0.98, 0.98, 0.6, 0.69, M.LIVERY, 0, rgb('#1aa39a'), { nu: 14, off: 0.0065 });
    lightbar(b, 1.445, -0.35); if (!lod) { const g = b.mat(M.TRIM, 0.6), z = b.zf; for (const x of [-0.34, 0.34]) g.box(x, 0.32, z + 0.05, 0.07, 0.42, 0.09, BLACK); for (const y of [0.42, 0.62]) g.bar([-0.46, y, z + 0.09], [0.46, y, z + 0.09], 0.025, 6, BLACK); } return b.done();
  },

  compact(lod) {
    const b = new Body({
      L: 3.9, W: 1.74, wr: 0.31, ww: 0.19, zf: 1.24, zr: -1.22, tx: 0.74, prof: PROF, crown: 2.2,
      top: [[-1.95, 0.92], [-1.5, 0.98], [0.9, 1.0], [1.35, 0.93], [1.75, 0.83], [1.95, 0.75]], sh: [[-1.95, 0.9], [-1.2, 0.94], [0, 0.9], [0.9, 0.88], [1.4, 0.82], [1.95, 0.68]], plan: [[-1.95, 0.8], [-1.3, 0.85], [0, 0.87], [1.2, 0.86], [1.95, 0.76]], bot: [[-1.95, 0.34], [-1.5, 0.22], [1.5, 0.21], [1.95, 0.27]],
      nose: [0.42, 0.27, 0.1, 0.05], tail: [0.26, 0.15, 0.05, 0.05], flare: 0.03,
      cab: { zf0: 0.98, zf1: 0.26, zr1: -1.42, zr0: -1.78, roof: [[-1.45, 1.42], [-0.5, 1.5], [0.3, 1.47]], wr: [[-1.45, 0.54], [-0.4, 0.59], [0.3, 0.57]], side: [[0.13, 0.47], [0.505, 0.93]], crown: 0.05, bulgeF: 0.16, trim: '#c9b184', seats: [[0.12, 0.36], [-0.72, 0.34]], seatY: 0.46 },
    }, lod); b.shell(); b.cabin(); const { zf, zr } = b;
    b.face(1, 0.27, 0.485, 0.5, 0.68, M.HEAD, 0, '#e6edf0'); b.flank(zf - 0.36, zf - 0.002, (z) => lerp(0.6, 0.5, (z - zf + 0.36) / 0.36), (z) => lerp(0.76, 0.68, (z - zf + 0.36) / 0.36), M.HEAD, 0, '#e6edf0'); b.face(1, -0.25, 0.25, 0.57, 0.64, M.TRIM, 0.5, BLACK); b.face(1, -0.44, 0.44, 0.33, 0.44, M.TRIM, 0.7, DARK); b.plate(1, 0.45);
    b.face(1, 0.32, 0.46, 0.455, 0.485, M.IND_L, 0, '#e08a2c', { single: true }); b.face(1, -0.46, -0.32, 0.455, 0.485, M.IND_R, 0, '#e08a2c', { single: true });
    b.face(-1, 0.46, 0.6, 0.66, 0.88, M.TAIL, 0, '#a3140f'); b.flank(zr + 0.002, zr + 0.2, 0.68, 0.88, M.TAIL, 0, '#a3140f'); b.face(-1, 0.46, 0.6, 0.6, 0.652, M.IND_L, 0, '#d07a22', { single: true }); b.face(-1, -0.6, -0.46, 0.6, 0.652, M.IND_R, 0, '#d07a22', { single: true }); b.face(-1, 0.33, 0.44, 0.52, 0.56, M.REV, 0, '#d9dcda'); b.plate(-1, 0.67); b.face(-1, -0.55, 0.55, 0.38, 0.5, M.TRIM, 0.8, BLACK); b.exhaust([-0.42], 0.31, 0.032);
    b.doors([0.98, -0.18], { hood: 1.05, handles: [-0.02] }); if (!lod) { b.mirrors(); b.seamY(-1.45, 1.45, (z) => b.frame(z).yb + 0.16); } return b.done();
  },

  coupe(lod) {
    const b = new Body({
      L: 4.32, W: 1.88, wr: 0.345, ww: 0.25, zf: 1.32, zr: -1.28, tx: 0.79, prof: [[0, 0.9], [0.14, 0.945], [0.4, 0.985], [0.64, 1], [0.8, 0.985], [0.92, 0.95], [1, 0.9]], crown: 2.2,
      top: [[-2.16, 0.9], [-1.9, 0.945], [-1.2, 0.93], [0.6, 0.93], [1.1, 0.86], [1.8, 0.72], [2.16, 0.6]], sh: [[-2.16, 0.84], [-1.75, 0.9], [-1.28, 0.925], [-0.5, 0.83], [0.4, 0.8], [1.3, 0.8], [1.8, 0.69], [2.16, 0.56]], plan: [[-2.16, 0.86], [-1.3, 0.94], [-0.4, 0.9], [0.5, 0.89], [1.3, 0.92], [2.16, 0.82]], bot: [[-2.16, 0.36], [-1.8, 0.2], [1.7, 0.15], [2.16, 0.2]],
      nose: [0.55, 0.34, 0.09, 0.03], tail: [0.3, 0.2, 0.05, 0.06], flare: 0.035,
      cab: { zf0: 0.62, zf1: -0.16, zr1: -0.9, zr0: -1.68, roof: [[-1.0, 1.2], [-0.5, 1.235], [-0.1, 1.215]], wr: [[-1.0, 0.5], [-0.4, 0.55], [-0.1, 0.54]], side: [[0.2, 0.5], [0.535, 0.94]], crown: 0.03, bulgeF: 0.2, trim: '#5a221c', seats: [[-0.42, 0.36]], seatY: 0.28 },
    }, lod); b.shell(); b.cabin(); const { zf, zr } = b;
    b.flank(zf - 0.52, zf - 0.02, (z) => lerp(0.66, 0.44, (z - zf + 0.52) / 0.5), (z) => lerp(0.73, 0.5, (z - zf + 0.52) / 0.5), M.HEAD, 0, '#dfe9ee', { nu: 10 }); b.face(1, 0.3, 0.47, 0.43, 0.495, M.HEAD, 0, '#dfe9ee'); b.face(1, -0.44, 0.44, 0.2, 0.36, M.TRIM, 0.7, DARK); b.face(1, 0.3, 0.46, 0.385, 0.408, M.IND_L, 0, '#e08a2c', { single: true }); b.face(1, -0.46, -0.3, 0.385, 0.408, M.IND_R, 0, '#e08a2c', { single: true });
    b.face(-1, -0.66, 0.66, 0.7, 0.76, M.TAIL, 0, '#b3150f'); b.flank(zr + 0.002, zr + 0.3, 0.7, 0.765, M.TAIL, 0, '#b3150f'); b.face(-1, 0.44, 0.62, 0.65, 0.685, M.IND_L, 0, '#d07a22', { single: true }); b.face(-1, -0.62, -0.44, 0.65, 0.685, M.IND_R, 0, '#d07a22', { single: true }); b.face(-1, 0.28, 0.4, 0.65, 0.685, M.REV, 0, '#d9dcda'); b.plate(-1, 0.5); b.face(-1, -0.62, 0.62, 0.36, 0.47, M.TRIM, 0.8, DARK); b.exhaust([0.44, 0.33, -0.33, -0.44], 0.4, 0.04);
    b.doors([0.66, -0.62], { hood: 0.78, handles: [-0.46], dy: 0.1 }); if (!lod) { b.mirrors(); const g = b.paint(); g.box(0, 0.955, zr + 0.2, 1.34, 0.022, 0.2, b.col, { yaw: 0 }); for (const x of [-0.56, 0.56]) g.box(x, 0.88, zr + 0.22, 0.04, 0.08, 0.12, b.col); b.flank(-0.98, -0.72, 0.42, 0.62, M.TRIM, 0.8, DARK); }
    return b.done();
  },

  super(lod) {
    const b = new Body({
      L: 4.52, W: 2.02, wr: 0.35, ww: 0.3, zf: 1.4, zr: -1.3, tx: 0.84, prof: [[0, 0.86], [0.12, 0.93], [0.34, 0.965], [0.56, 1], [0.74, 0.97], [0.9, 0.93], [1, 0.87]], crown: 3,
      top: [[-2.26, 0.86], [-1.9, 0.93], [-1.3, 0.95], [-0.6, 0.86], [0.9, 0.78], [1.5, 0.68], [2.0, 0.54], [2.26, 0.46]], sh: [[-2.26, 0.8], [-1.8, 0.87], [-1.3, 0.92], [-0.5, 0.74], [0.4, 0.7], [1.4, 0.765], [1.9, 0.6], [2.26, 0.43]], plan: [[-2.26, 0.93], [-1.3, 1.01], [-0.3, 0.93], [0.6, 0.92], [1.4, 0.98], [2.26, 0.84]], bot: [[-2.26, 0.34], [-1.8, 0.17], [1.8, 0.11], [2.26, 0.15]],
      nose: [0.6, 0.36, 0.06, 0.02], tail: [0.2, 0.12, 0.04, 0.05], flare: 0.02,
      cab: { zf0: 1.02, zf1: 0.02, zr1: -0.6, zr0: -1.5, roof: [[-0.7, 1.09], [-0.3, 1.13], [0.1, 1.11]], wr: [[-0.7, 0.44], [-0.2, 0.5], [0.1, 0.5]], side: [[0.42, 0.93]], back: [[0.16, 0.84]], crown: 0.025, bulgeF: 0.26, trim: '#26282b', seats: [[-0.16, 0.36]], seatY: 0.2, trimRoof: true },
    }, lod); b.shell(); b.cabin(); const { zf, zr } = b;
    b.flank(zf - 0.7, zf - 0.12, (z) => lerp(0.63, 0.36, (z - zf + 0.7) / 0.58), (z) => lerp(0.655, 0.4, (z - zf + 0.7) / 0.58), M.HEAD, 0, '#e6f2f5', { nu: 12 }); b.face(1, -0.44, 0.44, 0.15, 0.3, M.TRIM, 0.7, DARK); b.flank(zf - 0.5, zf - 0.03, 0.17, 0.31, M.TRIM, 0.7, DARK, { nu: 8 });
    b.face(-1, -0.76, 0.76, 0.665, 0.7, M.TAIL, 0, '#c4160f'); b.face(-1, 0.56, 0.76, 0.62, 0.65, M.IND_L, 0, '#d07a22', { single: true }); b.face(-1, -0.76, -0.56, 0.62, 0.65, M.IND_R, 0, '#d07a22', { single: true }); b.face(-1, -0.72, 0.72, 0.42, 0.6, M.TRIM, 0.8, DARK); b.face(-1, 0.6, 0.7, 0.55, 0.58, M.REV, 0, '#d9dcda'); b.plate(-1, 0.46); b.exhaust([0.14, -0.14], 0.5, 0.06);
    b.flank(-1.0, -0.42, (z) => lerp(0.36, 0.46, (z + 1) / 0.58), (z) => lerp(0.7, 0.6, (z + 1) / 0.58), M.TRIM, 0.8, DARK, { nu: 6 }); b.flank(-1.8, 1.7, 0.115, 0.2, M.TRIM, 0.5, BLACK, { nu: 24 }); b.doors([0.86, -0.36], { handles: [], hood: 1.06 });
    if (!lod) { b.mirrors(BLACK); const g = b.mat(M.TRIM, 0.45); g.box(0, 1.03, zr + 0.16, 1.72, 0.025, 0.28, BLACK); for (const x of [-0.6, 0.6]) g.box(x, 0.84, zr + 0.2, 0.03, 0.2, 0.16, BLACK); for (const sd of [1, -1]) g.box(0.86 * sd, 0.98, zr + 0.16, 0.025, 0.13, 0.32, BLACK); for (let i = 0; i < 5; i++) b.deckPatch(-1.6 - i * 0.1, -1.55 - i * 0.1, -0.42, 0.42, M.TRIM, 0.8, DARK, { nv: 1 }); }
    return b.done();
  },

  muscle(lod) {
    const b = new Body({
      L: 4.88, W: 1.94, wr: 0.36, ww: 0.27, zf: 1.48, zr: -1.36, tx: 0.8, prof: [[0, 0.93], [0.12, 0.96], [0.45, 0.985], [0.7, 1], [0.82, 0.99], [0.93, 0.96], [1, 0.92]], crown: 3.4, chrome: true,
      top: [[-2.44, 0.94], [-2.1, 1.0], [-1.3, 1.0], [0.5, 0.99], [1.2, 0.97], [2.1, 0.88], [2.44, 0.83]], sh: [[-2.44, 0.88], [-1.9, 0.94], [-1.36, 0.985], [-0.6, 0.89], [0.4, 0.875], [1.48, 0.9], [2.1, 0.82], [2.44, 0.77]], plan: [[-2.44, 0.88], [-1.36, 0.965], [-0.3, 0.92], [0.6, 0.92], [1.48, 0.95], [2.44, 0.89]], bot: [[-2.44, 0.38], [-2.0, 0.25], [1.9, 0.2], [2.44, 0.25]],
      nose: [0.2, 0.1, 0.05, 0.03], tail: [0.18, 0.09, 0.05, 0.05], flare: 0.02,
      cab: { zf0: 0.52, zf1: -0.14, zr1: -1.0, zr0: -1.82, roof: [[-1.1, 1.3], [-0.6, 1.34], [-0.1, 1.325]], wr: [[-1.1, 0.55], [-0.5, 0.6], [-0.1, 0.59]], side: [[0.24, 0.5], [0.535, 0.94]], crown: 0.035, bulgeF: 0.08, trim: '#1f1f21', seats: [[-0.46, 0.38]], seatY: 0.36 },
    }, lod); b.shell(); b.cabin(); const { zf, zr } = b;
    b.face(1, -0.76, 0.76, 0.53, 0.72, M.TRIM, 0.6, DARK); b.mat(M.HEAD, 0); for (const x of [0.62, 0.44]) for (const sd of [1, -1]) b.g.bar([x * sd, 0.63, zf - 0.02], [x * sd, 0.63, zf + 0.012], 0.078, 14, '#e6edf0'); b.mat(M.METAL, 0.2); b.g.box(0, 0.45, zf + 0.02, 1.66, 0.07, 0.07, CHROME); b.g.box(0, 0.73, zf + 0.006, 1.56, 0.014, 0.02, CHROME); b.face(1, 0.5, 0.68, 0.385, 0.42, M.IND_L, 0, '#e08a2c', { single: true }); b.face(1, -0.68, -0.5, 0.385, 0.42, M.IND_R, 0, '#e08a2c', { single: true }); b.face(1, -0.46, 0.46, 0.28, 0.37, M.TRIM, 0.7, DARK);
    for (let i = 0; i < 3; i++) b.face(-1, 0.32 + i * 0.135, 0.44 + i * 0.135, 0.68, 0.81, M.TAIL, 0, '#a3140f'); b.face(-1, -0.72, -0.32, 0.645, 0.668, M.IND_R, 0, '#d07a22', { single: true }); b.face(-1, 0.32, 0.72, 0.645, 0.668, M.IND_L, 0, '#d07a22', { single: true }); b.face(-1, -0.28, 0.28, 0.655, 0.68, M.REV, 0, '#d9dcda', { off: 0.004 }); b.plate(-1, 0.69); b.mat(M.METAL, 0.2); b.g.box(0, 0.52, zr - 0.02, 1.62, 0.08, 0.07, CHROME); b.exhaust([0.56, 0.45, -0.45, -0.56], 0.34, 0.045);
    b.deckPatch(0.72, zf - 0.21, 0.14, 0.4, M.LIVERY, 0, rgb('#f2ede2')); b.deckPatch(0.72, zf - 0.21, -0.4, -0.14, M.LIVERY, 0, rgb('#f2ede2')); b.deckPatch(zr + 0.2, -1.94, 0.14, 0.4, M.LIVERY, 0, rgb('#f2ede2')); b.deckPatch(zr + 0.2, -1.94, -0.4, -0.14, M.LIVERY, 0, rgb('#f2ede2'));
    b.paint(); b.g.box(0, 0.97, 1.28, 0.62, 0.085, 0.78, b.col, { taperX: 0.86, taperZ: 0.86, shiftZ: -0.03 }); b.mat(M.TRIM, 0.8); b.g.box(0, 0.985, 1.66, 0.46, 0.045, 0.02, DARK);
    b.doors([0.6, -0.72], { hood: 0.66, boot: -1.95, handles: [-0.55], dy: 0.11 }); if (!lod) { b.mirrors(); const g = b.paint(); g.box(0, 1.0, zr + 0.14, 1.5, 0.05, 0.16, b.col, { shiftZ: -0.05 }); } return b.done();
  },

  suv(lod) {
    const b = new Body({
      L: 4.86, W: 2.0, wr: 0.405, ww: 0.26, zf: 1.46, zr: -1.4, tx: 0.84, prof: BOXY, crown: 4.5,
      top: [[-2.43, 1.12], [-1.6, 1.16], [0.9, 1.15], [1.5, 1.1], [2.2, 1.04], [2.43, 0.99]], sh: [[-2.43, 1.08], [-1.4, 1.11], [0.8, 1.08], [1.6, 1.03], [2.43, 0.93]], plan: [[-2.43, 0.94], [-1.4, 1.0], [1.4, 0.99], [2.43, 0.93]], bot: [[-2.43, 0.46], [-1.95, 0.36], [1.95, 0.34], [2.43, 0.42]],
      nose: [0.22, 0.13, 0.06, 0.04], tail: [0.16, 0.09, 0.04, 0.04], flare: 0.02,
      cab: { zf0: 0.98, zf1: 0.34, zr1: -2.02, zr0: -2.24, roof: [[-2.05, 1.76], [-0.8, 1.81], [0.4, 1.78]], wr: [[-2.05, 0.66], [-0.8, 0.7], [0.4, 0.68]], side: [[0.05, 0.27], [0.3, 0.58], [0.61, 0.945]], crown: 0.04, bulgeF: 0.1, trim: '#4a3f36', seats: [[0.08, 0.42], [-0.82, 0.42]], seatY: 0.62, floor: 0.55 },
    }, lod); b.shell(); b.cabin(); const { zf, zr } = b;
    b.face(1, -0.5, 0.5, 0.72, 0.94, M.TRIM, 0.6, DARK); b.mat(M.METAL, 0.25); if (!lod) for (let i = 0; i < 7; i++) b.g.box(-0.42 + i * 0.14, 0.73, zf + 0.01, 0.03, 0.2, 0.02, '#a8b0b4'); b.face(1, 0.54, 0.78, 0.76, 0.91, M.HEAD, 0, '#e6edf0'); b.flank(zf - 0.2, zf - 0.002, 0.77, 0.91, M.HEAD, 0, '#e6edf0'); b.face(1, 0.56, 0.76, 0.7, 0.735, M.IND_L, 0, '#e08a2c', { single: true }); b.face(1, -0.76, -0.56, 0.7, 0.735, M.IND_R, 0, '#e08a2c', { single: true }); b.mat(M.TRIM, 0.75); b.g.box(0, 0.44, zf - 0.02, 1.7, 0.2, 0.14, BLACK); b.plate(1, 0.56);
    b.face(-1, 0.66, 0.82, 0.78, 1.06, M.TAIL, 0, '#a3140f'); b.flank(zr + 0.002, zr + 0.13, 0.78, 1.06, M.TAIL, 0, '#a3140f'); b.face(-1, 0.66, 0.82, 0.71, 0.77, M.IND_L, 0, '#d07a22', { single: true }); b.face(-1, -0.82, -0.66, 0.71, 0.77, M.IND_R, 0, '#d07a22', { single: true }); b.face(-1, 0.5, 0.62, 0.71, 0.77, M.REV, 0, '#d9dcda'); b.mat(M.TRIM, 0.75); b.g.box(0, 0.46, zr + 0.02, 1.76, 0.2, 0.14, BLACK); b.plate(-1, 0.8); b.exhaust([0.6], 0.42);
    b.flank(-1.95, 1.95, 0.4, 0.5, M.TRIM, 0.8, BLACK, { nu: 26 }); b.doors([1.04, 0.0, -0.98], { hood: 1.08, dy: 0.14 }); if (!lod) { b.mirrors(BLACK); const g = b.mat(M.METAL, 0.3); for (const sd of [1, -1]) { g.bar([0.6 * sd, 1.87, 0.2], [0.6 * sd, 1.87, -1.8], 0.018, 6, '#9aa2a6'); for (const z of [0.15, -0.8, -1.75]) g.box(0.6 * sd, 1.79, z, 0.03, 0.08, 0.06, '#9aa2a6'); } } return b.done();
  },

  pickup(lod, tow = false) {
    const livery = tow ? rgb('#e2a72c') : null, L = tow ? 5.7 : 5.3;
    const b = new Body({
      L, W: 2.0, wr: 0.41, ww: 0.26, zf: L / 2 - 0.98, zr: -L / 2 + 1.2, tx: 0.84, prof: BOXY, crown: 4.5, livery, noTub: false,
      top: [[-L / 2, 0.99], [-0.5, 1.02], [0.5, 1.16], [L / 2 - 1.4, 1.16], [L / 2 - 0.3, 1.08], [L / 2, 1.02]], sh: [[-L / 2, 0.98], [-0.5, 1.01], [0.4, 1.06], [L / 2 - 1.2, 1.06], [L / 2, 0.95]], plan: [[-L / 2, 0.94], [-1, 0.98], [1.5, 0.98], [L / 2, 0.93]], bot: [[-L / 2, 0.52], [-L / 2 + 0.5, 0.42], [L / 2 - 0.5, 0.36], [L / 2, 0.42]],
      nose: [0.2, 0.12, 0.06, 0.04], tail: [0.08, 0.04, 0.02, 0.02], flare: 0.02,
      cab: { zf0: L / 2 - 1.44, zf1: L / 2 - 2.02, zr1: L / 2 - 2.98, zr0: L / 2 - 3.2, roof: [[-1, 1.76], [0, 1.79], [1, 1.77]], wr: 0.7, side: [[0.08, 0.32], [0.38, 0.93]], crown: 0.04, bulgeF: 0.09, bulgeR: 0.02, bulgeRT: 0.01, trim: '#4a3f36', seats: [[L / 2 - 2.32, 0.42]], seatY: 0.62, floor: 0.55 },
    }, lod); b.shell(); b.cabin(); const { zf, zr } = b, g = b.g, cz = b.s.cab.zr0 - 0.08;
    b.face(1, -0.56, 0.56, 0.72, 0.95, M.TRIM, 0.6, DARK); b.mat(M.METAL, 0.25); g.box(0, 0.82, zf + 0.012, 1.1, 0.05, 0.03, '#a8b0b4'); b.face(1, 0.6, 0.79, 0.73, 0.94, M.HEAD, 0, '#e6edf0'); b.flank(zf - 0.18, zf - 0.002, 0.75, 0.93, M.HEAD, 0, '#e6edf0'); b.face(1, 0.6, 0.79, 0.67, 0.71, M.IND_L, 0, '#e08a2c', { single: true }); b.face(1, -0.79, -0.6, 0.67, 0.71, M.IND_R, 0, '#e08a2c', { single: true }); b.mat(M.METAL, 0.3); g.box(0, 0.45, zf + 0.0, 1.76, 0.2, 0.16, '#8c9498'); b.plate(1, 0.5);
    b.face(-1, 0.76, 0.9, 0.66, 0.92, M.TAIL, 0, '#a3140f', { off: 0.012 }); b.face(-1, 0.76, 0.9, 0.6, 0.65, M.IND_L, 0, '#d07a22', { single: true, off: 0.012 }); b.face(-1, -0.9, -0.76, 0.6, 0.65, M.IND_R, 0, '#d07a22', { single: true, off: 0.012 }); b.face(-1, 0.62, 0.74, 0.66, 0.72, M.REV, 0, '#d9dcda', { off: 0.012 }); b.plate(-1, 0.6); b.mat(M.METAL, 0.3); g.box(0, 0.42, zr - 0.02, 1.7, 0.14, 0.16, '#8c9498');
    b.doors([b.s.cab.zf0 + 0.06, b.s.cab.zr0 + 0.22], { hood: b.s.cab.zf0 + 0.12, handles: [b.s.cab.zr0 + 0.4], dy: 0.12 }); if (!lod) b.mirrors(BLACK);
    if (!tow) { // open load bed
      const z0 = zr + 0.05, z1 = cz, len = z1 - z0, mid = (z0 + z1) / 2; b.mat(M.TRIM, 0.85); g.box(0, 1.0, mid, 1.62, 0.02, len - 0.08, '#24272a'); b.paint(); for (const sd of [1, -1]) g.box(0.88 * sd, 0.98, mid, 0.12, 0.24, len, b.col); g.box(0, 0.98, z0 + 0.03, 1.66, 0.24, 0.08, b.col); g.box(0, 0.98, z1 - 0.03, 1.66, 0.26, 0.06, b.col); b.mat(M.TRIM, 0.8); for (const sd of [1, -1]) g.box(0.88 * sd, 1.22, mid, 0.13, 0.025, len, BLACK);
    } else { // flat deck, boom and winch: the family business
      const z0 = zr, z1 = cz; b.mat(M.TRIM, 0.7); g.box(0, 1.0, (z0 + z1) / 2, 1.98, 0.07, z1 - z0, '#50585b'); b.mat(M.LIVERY); g.box(0, 1.07, z1 - 0.25, 1.8, 0.75, 0.34, livery); for (const sd of [1, -1]) g.box(0.82 * sd, 1.07, (z0 + z1) / 2 + 0.1, 0.3, 0.42, 1.5, rgb('#efe6d0'));
      b.mat(M.METAL, 0.45); g.beam([0.3, 1.15, z1 - 0.5], [0.09, 2.15, z0 - 0.15], 0.11, 0.13, '#39444a'); g.beam([-0.3, 1.15, z1 - 0.5], [-0.09, 2.15, z0 - 0.15], 0.11, 0.13, '#39444a'); g.box(0, 2.06, z0 - 0.16, 0.36, 0.16, 0.16, '#39444a'); g.bar([-0.2, 1.2, z1 - 0.6], [0.2, 1.2, z1 - 0.6], 0.13, 12, '#8c9498'); g.bar([0, 2.1, z0 - 0.2], [0, 1.2, z0 - 0.24], 0.013, 5, '#20262a'); g.bar([0, 1.25, z0 - 0.24], [0.02, 1.08, z0 - 0.2], 0.03, 6, '#c4402c'); g.box(0, 0.62, z0 - 0.18, 1.3, 0.1, 0.12, '#39444a');
      const r = b.s.cab, y = 1.83, z = (r.zf1 + r.zr1) / 2; b.mat(M.TRIM, 0.5); g.box(0, y, z, 1.1, 0.04, 0.2, BLACK); b.mat(M.IND_L, 0); g.box(0.38, y + 0.04, z, 0.28, 0.09, 0.18, '#e08a2c'); b.mat(M.IND_R, 0); g.box(-0.38, y + 0.04, z, 0.28, 0.09, 0.18, '#e08a2c'); b.flank(b.s.cab.zr0 + 0.24, b.s.cab.zf0 + 0.04, 0.62, 0.86, M.LIVERY, 0, rgb('#efe6d0'), { nu: 8 }); b.flank(b.s.cab.zr0 + 0.34, b.s.cab.zf0 - 0.1, 0.7, 0.78, M.LIVERY, 0, rgb('#8a2f1f'), { nu: 8, off: 0.008 });
    }
    return b.done();
  },
  tow(lod) { return BUILD.pickup(lod, true); },

  van(lod, kind = 'van', extra = null) {
    const livery = kind === 'medic' ? rgb('#eef1f0') : kind === 'cash' ? rgb('#3f4a44') : kind === 'ice' ? rgb('#fff0d8') : null;
    const b = new Body({
      L: 5.2, W: 2.02, wr: 0.36, ww: 0.24, zf: 1.68, zr: -1.52, tx: 0.84, prof: BOXY, crown: 5, livery,
      top: [[-2.6, 1.1], [1.5, 1.12], [2.0, 1.1], [2.45, 0.98], [2.6, 0.9]], sh: [[-2.6, 1.08], [1.4, 1.08], [2.1, 1.02], [2.6, 0.82]], plan: [[-2.6, 0.97], [-1.5, 1.0], [1.6, 1.0], [2.6, 0.9]], bot: [[-2.6, 0.42], [-2.1, 0.3], [2.1, 0.27], [2.6, 0.34]],
      nose: [0.26, 0.17, 0.08, 0.04], tail: [0.08, 0.04, 0.02, 0.02],
      cab: { zf0: 2.02, zf1: 1.16, zr1: -2.5, zr0: -2.54, roof: [[-2.5, 2.24], [0, 2.3], [1.2, 2.22]], wr: [[-2.5, 0.86], [0, 0.88], [1.2, 0.8]], side: kind === 'medic' ? [[0.5, 0.62], [0.77, 0.955]] : [[0.77, 0.955]], back: [[0.09, 0.47], [0.53, 0.91]], band: [0.05, 0.66], bandR: [0.12, 0.62], crown: 0.05, bow: 0.02, bulgeF: 0.1, bulgeR: 0.01, bulgeRT: 0.01, trim: '#34373a', seats: [[1.02, 0.46]], seatY: 0.66, floor: 0.55 },
    }, lod); b.shell(); b.cabin(); const { zf, zr } = b, g = b.g;
    b.face(1, -0.4, 0.4, 0.6, 0.72, M.TRIM, 0.6, DARK); b.face(1, 0.44, 0.66, 0.58, 0.76, M.HEAD, 0, '#e6edf0'); b.flank(zf - 0.25, zf - 0.002, 0.6, 0.77, M.HEAD, 0, '#e6edf0'); b.mat(M.TRIM, 0.75); g.box(0, 0.35, zf - 0.03, 1.5, 0.2, 0.12, BLACK); b.plate(1, 0.4); b.face(1, 0.46, 0.64, 0.53, 0.565, M.IND_L, 0, '#e08a2c', { single: true }); b.face(1, -0.64, -0.46, 0.53, 0.565, M.IND_R, 0, '#e08a2c', { single: true });
    b.face(-1, 0.76, 0.9, 0.74, 1.04, M.TAIL, 0, '#a3140f', { off: 0.012 }); b.face(-1, 0.76, 0.9, 0.67, 0.73, M.IND_L, 0, '#d07a22', { single: true, off: 0.012 }); b.face(-1, -0.9, -0.76, 0.67, 0.73, M.IND_R, 0, '#d07a22', { single: true, off: 0.012 }); b.face(-1, 0.62, 0.73, 0.67, 0.73, M.REV, 0, '#d9dcda', { off: 0.012 }); b.plate(-1, 0.6); b.mat(M.TRIM, 0.75); g.box(0, 0.4, zr - 0.02, 1.8, 0.16, 0.12, BLACK); b.face(-1, -0.006, 0.006, 0.5, 2.1, M.TRIM, 0.9, DARK, { off: 0.014, single: true });
    b.doors([1.62, 0.66], { handles: [0.84], dy: 0.16 }); if (!lod) { b.mirrors(BLACK); b.seamY(-2.4, 0.6, 0.78); b.seamZ(-0.55, 0.45, 1.06); }
    const flat = (z0, z1, v0, v1, col, only) => { for (const sd of only ? [only] : [1, -1]) surface(b.mat(M.LIVERY, 0), (u, v) => b.sideP(sd)(lerp(z0, z1, u), lerp(v0, v1, v)), 0, 1, 6, 0, 1, 2, rgb(col), { off: 0.006, flip: sd > 0 }); };
    if (kind === 'van') { // the fish man's van
      const paint = (pts, col, off) => { b.mat(M.LIVERY, 0); for (const sd of [1, -1]) { const P = pts.map(([u, v]) => { const q = b.sideP(sd)(u, v); return [q[0] + sd * off, q[1], q[2]]; }); for (let i = 1; i < P.length - 1; i++) g.tri3(...(sd < 0 ? [P[0], P[i], P[i + 1]] : [P[0], P[i + 1], P[i]]), rgb(col)); } }, oval = (u, v, a, c, n) => Array.from({ length: n }, (_, i) => [u + Math.cos((i / n) * TAU) * a, v + Math.sin((i / n) * TAU) * c]);
      flat(0.05, 0.71, 0.1, 0.9, '#f3ecd9'); if (!lod) { for (let i = 0; i < 12; i++) { const u = 0.05 + i * 0.055, w = u + 0.055; paint([[u, 0.1], [w, 0.1], [w, 0.24 + (i % 2 ? 0 : 0.07)], [u, 0.24 + (i % 2 ? 0.07 : 0)]], '#1a8f88', 0.011); } paint(oval(0.41, 0.56, 0.135, 0.2, 18), '#f08a3c', 0.012); paint([[0.3, 0.56], [0.2, 0.76], [0.225, 0.56], [0.2, 0.36]], '#f08a3c', 0.013); paint([[0.38, 0.72], [0.46, 0.71], [0.4, 0.83], [0.35, 0.82]], '#e0672a', 0.014); paint(oval(0.475, 0.61, 0.02, 0.062, 12), '#ffffff', 0.016); paint(oval(0.481, 0.61, 0.01, 0.034, 10), '#15181a', 0.019); for (let i = 0; i < 5; i++) paint(oval(0.6 + (i % 2) * 0.028, 0.42 + i * 0.09, 0.009 + (i % 3) * 0.003, 0.028 + (i % 3) * 0.009, 10), '#7fd3cb', 0.013); }
    }
    if (kind === 'medic') { flat(0, 0.76, 0.02, 0.14, '#d8402e'); b.flank(-2.5, 1.5, 0.92, 1.06, M.LIVERY, 0, rgb('#d8402e'), { nu: 20 }); b.flank(-2.5, 1.5, 0.8, 0.86, M.LIVERY, 0, rgb('#1aa39a'), { nu: 20 }); flat(0.2, 0.26, 0.24, 0.62, '#1aa39a'); flat(0.15, 0.31, 0.37, 0.49, '#1aa39a'); lightbar(b, 2.27, 1.0, 0.72); lightbar(b, 2.3, -2.2, 0.6); }
    if (kind === 'cash') { flat(0.05, 0.72, 0.24, 0.34, '#d9b23c'); b.flank(-2.5, 1.5, 0.92, 1.0, M.LIVERY, 0, rgb('#d9b23c'), { nu: 20 }); b.mat(M.METAL, 0.5); for (const sd of [1, -1]) for (let i = 0; i < 6; i++) { const p = b.sideP(sd)(0.1 + i * 0.12, 0.5); g.sphere(p[0], p[1], p[2], 0.03, 0.03, 0.03, 6, 4, '#8c9498'); } g.box(0, 0.34, zf + 0.06, 1.8, 0.3, 0.14, '#59636a'); }
    extra?.(b, flat); return b.done();
  },
  ambulance(lod) { return BUILD.van(lod, 'medic'); },
  cashvan(lod) { return BUILD.van(lod, 'cash'); },

  bus(lod) {
    const b = new Body({
      L: 11.2, W: 2.55, wr: 0.48, ww: 0.3, zf: 3.9, zr: -3.2, tx: 1.06, prof: BOXY, crown: 6, livery: rgb('#efe6d0'),
      top: 1.2, sh: 1.18, plan: [[-5.6, 1.2], [-5, 1.27], [5, 1.27], [5.6, 1.18]], bot: [[-5.6, 0.45], [-5, 0.34], [5, 0.32], [5.6, 0.38]], nose: [0.24, 0.16, 0.02, 0.04], tail: [0.12, 0.08, 0.02, 0.02],
      cab: { zf0: 5.32, zf1: 5.16, zr1: -5.42, zr0: -5.44, roof: 3.02, wr: 1.14, side: [[0.03, 0.15], [0.165, 0.295], [0.31, 0.44], [0.455, 0.585], [0.6, 0.73], [0.745, 0.875], [0.89, 0.985]], back: [[0.12, 0.88]], bandR: [0.3, 0.8], band: [0.06, 0.74], bandF: [0.0, 0.84], pillar: 0.03, border: 0.004, crown: 0.09, bow: 0.02, bulgeF: 0.16, bulgeFT: 0.1, trim: '#1d6f78', seats: [[4.5, 0.72], [3.0, 0.8], [1.9, 0.8], [0.8, 0.8], [-0.3, 0.8], [-1.4, 0.8], [-2.5, 0.8], [-3.6, 0.8]], seatY: 0.9, floor: 0.8, liveryRoof: true, wheel: [0.72, 1.45, 4.98] },
    }, lod); b.shell(); b.cabin(); const { zf, zr } = b, g = b.g;
    b.flank(-5.5, 5.5, 0.72, 1.02, M.LIVERY, 0, rgb('#1a8f88'), { nu: 40 }); b.flank(-5.5, 5.5, 0.62, 0.68, M.LIVERY, 0, rgb('#e8662e'), { nu: 40 }); b.face(1, -0.98, 0.98, 0.72, 1.02, M.LIVERY, 0, rgb('#1a8f88'), { off: 0.004 }); b.face(1, 0.66, 0.94, 0.56, 0.7, M.HEAD, 0, '#e6edf0'); b.face(1, -0.5, 0.5, 0.5, 0.62, M.TRIM, 0.6, DARK); b.face(1, 0.7, 0.92, 0.48, 0.53, M.IND_L, 0, '#e08a2c', { single: true }); b.face(1, -0.92, -0.7, 0.48, 0.53, M.IND_R, 0, '#e08a2c', { single: true }); b.plate(1, 0.42);
    b.face(-1, 0.9, 1.06, 0.7, 1.1, M.TAIL, 0, '#a3140f'); b.face(-1, 0.9, 1.06, 0.58, 0.68, M.IND_L, 0, '#d07a22', { single: true }); b.face(-1, -1.06, -0.9, 0.58, 0.68, M.IND_R, 0, '#d07a22', { single: true }); b.face(-1, -0.8, 0.8, 0.6, 1.14, M.TRIM, 0.8, '#23282a'); b.plate(-1, 0.46);
    const f = b.frontP(0.5, 0.92); b.mat(M.TRIM, 0.6); g.box(0, f[1] - 0.17, f[2] + 0.02, 1.7, 0.3, 0.06, BLACK); b.mat(M.SIGN, 0); g.box(0, f[1] - 0.12, f[2] + 0.055, 1.4, 0.19, 0.01, '#ffb84a'); if (!lod) { b.mat(M.TRIM, 0.6); for (const sd of [1, -1]) { g.beam([1.2 * sd, 2.5, 5.3], [1.42 * sd, 2.45, 5.55], 0.04, 0.04, BLACK); g.box(1.42 * sd, 2.02, 5.56, 0.2, 0.42, 0.1, BLACK); } for (const z of [4.35, 0.2]) { const x = -b.sideY(z, 0.8)[0] - 0.008; b.mat(M.TRIM, 0.5); g.box(x, 0.4, z, 0.02, 2.02, 1.12, '#20282b'); for (const k of [-1, 1]) { b.mat(M.TRIM, 0.07); g.box(x - 0.012, 0.52, z + k * 0.265, 0.012, 1.78, 0.42, '#7d9aa3'); b.mat(M.METAL, 0.35); g.box(x - 0.034, 1.12, z + k * 0.265, 0.02, 0.035, 0.36, '#f6c531', { bottom: true }); g.box(x - 0.034, 1.0, z + k * 0.09, 0.02, 0.5, 0.028, '#f6c531', { bottom: true }); } } b.mat(M.LIVERY); g.box(0, 3.08, -2.4, 1.5, 0.2, 2.4, rgb('#e4dcc6')); }
    return b.done();
  },

  truck(lod) {
    const b = new Body({
      L: 6.9, W: 2.2, wr: 0.44, ww: 0.28, zf: 2.42, zr: -2.05, tx: 0.93, prof: BOXY, crown: 6, top: [[-3.45, 0.86], [1.3, 0.86], [1.62, 1.3], [3.45, 1.3]], sh: [[-3.45, 0.85], [1.3, 0.85], [1.62, 1.28], [3.45, 1.24]], plan: [[-3.45, 0.86], [1.3, 0.9], [1.7, 1.06], [3.45, 1.02]], bot: [[-3.45, 0.6], [1.3, 0.55], [1.7, 0.42], [3.45, 0.44]], nose: [0.2, 0.14, 0.04, 0.04], tail: [0.05, 0.02, 0.01, 0.01],
      cab: { zf0: 3.22, zf1: 2.86, zr1: 1.72, zr0: 1.7, roof: 2.36, wr: 0.92, side: [[0.12, 0.93]], back: [[0.2, 0.8]], band: [0.05, 0.86], crown: 0.05, bulgeF: 0.1, bulgeR: 0.005, bulgeRT: 0.005, seats: [[2.26, 0.5]], seatY: 0.92, floor: 0.8 },
    }, lod); b.shell(); b.cabin(); const { zf, zr } = b, g = b.g;
    b.face(1, -0.52, 0.52, 0.72, 1.08, M.TRIM, 0.6, DARK); b.mat(M.METAL, 0.3); if (!lod) for (let i = 0; i < 4; i++) g.box(0, 0.76 + i * 0.08, zf + 0.01, 1.0, 0.018, 0.02, '#a8b0b4'); b.face(1, 0.6, 0.84, 0.68, 0.84, M.HEAD, 0, '#e6edf0'); b.face(1, 0.6, 0.84, 0.61, 0.66, M.IND_L, 0, '#e08a2c', { single: true }); b.face(1, -0.84, -0.6, 0.61, 0.66, M.IND_R, 0, '#e08a2c', { single: true }); b.mat(M.TRIM, 0.7); g.box(0, 0.42, zf - 0.02, 1.9, 0.2, 0.16, BLACK); b.plate(1, 0.47);
    b.mat(M.LIVERY); g.box(0, 0.92, (zr + 1.52) / 2, 2.24, 2.12, 1.52 - zr, rgb('#e6e1d3')); b.mat(M.PAINT); for (const sd of [1, -1]) g.box(1.124 * sd, 1.5, (zr + 1.52) / 2, 0.006, 0.5, 4.6, WHITE); b.mat(M.TRIM, 0.7); for (const x of [-1.1, 1.1]) for (const z of [zr + 0.02, 1.5]) g.box(x, 0.92, z, 0.06, 2.14, 0.06, '#7c8587'); b.face(-1, -0.98, 0.98, 1.0, 2.94, M.TRIM, 0.6, '#c3beb1', { off: 0.01 }); if (!lod) for (let i = 1; i < 6; i++) b.face(-1, -0.98, 0.98, 1.0 + i * 0.32, 1.012 + i * 0.32, M.TRIM, 0.9, '#5a5e60', { off: 0.014 });
    b.face(-1, 0.6, 0.82, 0.68, 0.82, M.TAIL, 0, '#a3140f', { off: 0.03 }); b.face(-1, 0.42, 0.58, 0.68, 0.82, M.IND_L, 0, '#d07a22', { single: true, off: 0.03 }); b.face(-1, -0.58, -0.42, 0.68, 0.82, M.IND_R, 0, '#d07a22', { single: true, off: 0.03 }); b.face(-1, 0.28, 0.4, 0.7, 0.8, M.REV, 0, '#d9dcda', { off: 0.03 }); b.mat(M.METAL, 0.4); g.box(0, 0.48, zr + 0.02, 1.9, 0.12, 0.1, '#59636a'); b.doors([3.02, 1.86], { handles: [2.02], dy: 0.2 }); if (!lod) b.mirrors(BLACK);
    return b.done();
  },

  bike(lod) {
    const g = new Geo(ATTR), G = new Geo(ATTR), m = (c, p = 0.5) => g.set('aM', c, p), n = lod ? 4 : 14, q = lod ? 4 : 10, two = [1, -1];
    // a closed shape drawn along z: half width, lower edge, upper edge
    const hull = (z0, z1, W, L, T, e = 0.75) => { const w = curve(W), l = curve(L), t = curve(T); return (sd) => (u, v) => { const z = lerp(z0, z1, u), a = v * Math.PI, c = Math.cos(a); return [sd * w(z) * Math.pow(Math.max(0, Math.sin(a)), e), lerp(l(z), t(z), 0.5 - 0.5 * Math.sign(c) * Math.pow(Math.abs(c), e)), z]; }; };
    const skin = (P, col = WHITE, [u0, u1, v0, v1] = [0, 1, 0, 1], off = 0) => { for (const sd of two) surface(g, P(sd), u0, u1, Math.max(2, Math.round(n * (u1 - u0))), v0, v1, Math.max(1, Math.round(q * (v1 - v0))), col, { flip: sd > 0, off }); };
    // engine, frame, swinging arm, fork
    m(M.TRIM, 0.6); g.box(0, 0.24, -0.06, 0.23, 0.42, 0.5, '#23272a', { taperX: 0.8 }); g.bar([0, 0.8, 0.34], [0, 0.72, -0.3], 0.06, 7, '#1b1e20'); m(M.METAL, 0.35); g.bar([-0.16, 0.37, -0.14], [0.16, 0.37, -0.14], 0.085, lod ? 7 : 14, '#7b8488'); for (const s of two) { g.beam([0.085 * s, 0.86, 0.38], [0.135 * s, 0.46, -0.27], 0.03, 0.085, '#8d969a'); g.beam([0.112 * s, 0.38, -0.2], [0.112 * s, 0.31, -0.72], 0.028, 0.07, '#8d969a'); g.bar([0.1 * s, 0.31, 0.74], [0.1 * s, 0.64, 0.593], 0.034, 8, '#c8a13e'); g.bar([0.1 * s, 0.62, 0.602], [0.1 * s, 0.97, 0.446], 0.023, 7, '#cfd6da'); } for (const z of [0.74, -0.68]) g.bar([-0.135, 0.31, z], [0.135, 0.31, z], 0.022, 7, '#59636a');
    // exhaust along the right side
    m(M.METAL, 0.2); g.bar([-0.09, 0.24, 0.1], [-0.13, 0.27, -0.34], 0.03, 7, '#aeb6ba'); g.bar([-0.13, 0.27, -0.32], [-0.165, 0.38, -0.46], 0.03, 7, '#aeb6ba'); g.bar([-0.165, 0.37, -0.44], [-0.185, 0.55, -0.84], 0.046, lod ? 7 : 12, '#aeb6ba', { r1: 0.056 }); m(M.TRIM, 0.4); g.bar([-0.185, 0.546, -0.83], [-0.187, 0.565, -0.875], 0.058, lod ? 7 : 12, DARK, { r1: 0.05 });
    // tank, seat, tail
    m(M.PAINT); const tail = hull(-0.99, -0.26, [[-0.99, 0.025], [-0.82, 0.085], [-0.5, 0.12], [-0.26, 0.1]], [[-0.99, 0.905], [-0.7, 0.8], [-0.26, 0.68]], [[-0.99, 0.945], [-0.8, 0.93], [-0.56, 0.872], [-0.4, 0.835], [-0.26, 0.8]]); skin(hull(-0.16, 0.44, [[-0.16, 0.07], [0, 0.13], [0.22, 0.178], [0.44, 0.13]], [[-0.16, 0.74], [0.1, 0.68], [0.44, 0.72]], [[-0.16, 0.83], [0, 0.925], [0.2, 1.018], [0.44, 0.985]], 0.7)); skin(tail);
    m(M.TRIM, 0.75); skin(hull(-0.52, -0.06, [[-0.52, 0.09], [-0.3, 0.132], [-0.06, 0.075]], [[-0.52, 0.8], [-0.06, 0.76]], [[-0.52, 0.888], [-0.3, 0.852], [-0.06, 0.872]]), BLACK); skin(tail, BLACK, [0.3, 0.62, 0.74, 1], 0.008);
    // nose and side panels: colour above, dark below, and dark inside
    const nose = hull(0.4, 0.95, [[0.4, 0.17], [0.6, 0.18], [0.78, 0.135], [0.95, 0.02]], [[0.4, 0.66], [0.62, 0.655], [0.8, 0.7], [0.95, 0.775]], [[0.4, 1.0], [0.6, 0.985], [0.78, 0.9], [0.95, 0.8]]), Fz = curve([[0, 0.24], [0.25, 0.35], [0.6, 0.45], [1, 0.62]]), Bz = curve([[0, -0.36], [0.35, -0.2], [0.7, -0.02], [1, 0.2]]), Bx = curve([[0, 0], [0.12, 0.1], [0.3, 0.165], [0.7, 0.2], [1, 0.168]]);
    const panel = (sd) => (u, v) => [sd * Bx(v) * (1 - 0.14 * u), lerp(lerp(0.19, 0.84, v), lerp(0.21, 0.76, v), u), lerp(Fz(v), Bz(v), u)], side = (col, v0, v1, off, turn, u0 = 0, u1 = 1) => { for (const sd of two) surface(g, panel(sd), u0, u1, lod ? 3 : 10, v0, v1, Math.max(1, Math.round(q * (v1 - v0))), col, { flip: (sd < 0) !== turn, off }); };
    m(M.PAINT); skin(nose); side(WHITE, 0.36, 1, 0, false); m(M.TRIM, 0.5); side('#1d2124', 0, 0.36, 0, false); if (!lod) { side(DARK, 0, 1, 0.006, true); side(DARK, 0.5, 0.62, 0.004, false, 0.4, 0.78); skin(nose, DARK, [0.42, 0.8, 0.2, 0.32], 0.004); } m(M.LIVERY); side(rgb('#f2ede2'), 0.68, 0.74, 0.003, false, 0.02, 0.9); m(M.HEAD); skin(nose, '#e6edf0', [0.52, 0.9, 0.46, 0.62], 0.006);
    // mudguards hug the tyres
    const guard = (z, r, w, a0, a1) => (u, v) => { const a = lerp(a0, a1, u), k = 2 * v - 1, R = r - 0.035 * k * k; return [w * k, 0.31 + Math.cos(a) * R, z + Math.sin(a) * R]; }; for (const [z, r, w, a0, a1, c] of [[0.74, 0.352, 0.082, -1.15, 0.62, 0], [-0.68, 0.358, 0.1, -0.25, 1.25, 1]]) { c ? m(M.TRIM, 0.6) : m(M.PAINT); surface(g, guard(z, r, w, a0, a1), 0, 1, lod ? 4 : 12, 0, 1, lod ? 1 : 4, c ? BLACK : WHITE, { flip: false }); m(M.TRIM, 0.7); surface(g, guard(z, r - 0.006, w, a0, a1), 0, 1, lod ? 4 : 12, 0, 1, lod ? 1 : 4, DARK, { flip: true }); }
    // bars and grips
    m(M.TRIM, 0.6); for (const s of two) { g.bar([0.05 * s, 0.965, 0.43], [0.33 * s, 0.995, 0.31], 0.016, 6, BLACK); g.bar([0.22 * s, 0.985, 0.355], [0.35 * s, 0.997, 0.3], 0.022, 7, DARK); } g.box(0, 0.955, 0.52, 0.17, 0.07, 0.07, BLACK, { shiftZ: -0.04 });
    m(M.TAIL); g.box(0, 0.898, -0.985, 0.11, 0.036, 0.03, '#a3140f'); for (const s of two) { m(s > 0 ? M.IND_L : M.IND_R); g.sphere(0.172 * s, 0.87, 0.63, 0.026, 0.02, 0.045, 7, 5, '#e08a2c'); g.sphere(0.135 * s, 0.84, -0.86, 0.022, 0.022, 0.026, 6, 4, '#e08a2c'); }
    if (!lod) {
      m(M.TRIM, 0.6); for (const s of two) { g.bar([0.04 * s, 0.85, -0.84], [0.13 * s, 0.84, -0.86], 0.009, 5, BLACK); g.bar([0.15 * s, 0.93, 0.58], [0.27 * s, 1.06, 0.54], 0.009, 5, BLACK); g.bar([0.11 * s, 0.35, -0.08], [0.235 * s, 0.35, -0.08], 0.014, 6, BLACK); } g.beam([0, 0.85, -0.78], [0, 0.64, -0.97], 0.03, 0.02, BLACK); m(M.LIVERY); g.box(0, 0.55, -0.985, 0.15, 0.1, 0.012, rgb('#e8e4d8')); m(M.PAINT); for (const s of two) g.sphere(0.3 * s, 1.075, 0.545, 0.066, 0.036, 0.028, 10, 6, WHITE);
      m(M.METAL, 0.1); for (const s of two) { g.sphere(0.3 * s, 1.075, 0.536, 0.056, 0.028, 0.026, 9, 6, '#c5ccd0'); g.bar([0.19 * s, 0.975, 0.41], [0.335 * s, 0.98, 0.35], 0.006, 5, '#c5ccd0'); g.box(0.1 * s, 0.33, 0.6, 0.045, 0.09, 0.06, '#59636a'); } g.cyl(0, 1.014, 0.2, 0.034, 0.03, 0.01, 12, '#cfd6da');
    }
    const shield = (u, v) => { const k = 1 - 2 * u; return [k * lerp(0.15, 0.1, v), 0.955 + v * 0.215, 0.6 + 0.075 * (1 - k * k) - v * (0.21 + 0.03 * v)]; }; surface(G, shield, 0, 1, lod ? 3 : 10, 0, 1, lod ? 1 : 4, WHITE); return { body: g.build(), glass: G.build(), wheelAt: null };
  },

  boat(lod) {
    const g = new Geo(ATTR), G = new Geo(ATTR), m = (c, p = 0.5) => g.set('aM', c, p), L = 6.8, W = curve([[-3.4, 1.02], [-1, 1.12], [1, 1.02], [2.4, 0.62], [3.3, 0.12], [3.4, 0.02]]), K = curve([[-3.4, -0.3], [0, -0.42], [2, -0.3], [3.1, 0.25], [3.4, 0.62]]), D = curve([[-3.4, 0.62], [0, 0.66], [3.4, 0.92]]);
    const hull = (sd) => (u, v) => { const z = lerp(-L / 2, L / 2, u), w = W(z), k = K(z), d = D(z), x = v < 0.45 ? w * 0.86 * (v / 0.45) : lerp(w * 0.86, w, (v - 0.45) / 0.55), y = v < 0.45 ? lerp(k, lerp(k, d, 0.42), (v / 0.45) ** 1.1) : lerp(lerp(k, d, 0.42), d, (v - 0.45) / 0.55); return [x * sd, y, z]; };
    m(M.PAINT); for (const sd of [1, -1]) surface(g, hull(sd), 0, 1, lod ? 8 : 22, 0.45, 1, 3, WHITE, { flip: sd > 0 }); m(M.LIVERY); for (const sd of [1, -1]) { surface(g, hull(sd), 0, 1, lod ? 8 : 22, 0, 0.45, 3, rgb('#f2ede2'), { flip: sd > 0 }); surface(g, hull(sd), 0.02, 0.97, lod ? 6 : 18, 0.86, 0.94, 1, rgb('#e8662e'), { flip: sd > 0, off: 0.006 }); }
    const deck = (u, v) => { const z = lerp(-L / 2, L / 2, v), w = W(z); return [(1 - 2 * u) * w, D(z) + 0.03 * (1 - (2 * u - 1) ** 2), z]; }; m(M.LIVERY); surface(g, deck, 0, 1, 6, 0.56, 1, 10, rgb('#f2ede2')); for (const [a, b] of [[0, 0.12], [0.88, 1]]) surface(g, deck, a, b, 1, 0, 0.56, 6, rgb('#f2ede2')); surface(g, deck, 0.12, 0.88, 4, 0, 0.05, 1, rgb('#f2ede2')); m(M.TRIM, 0.8); g.box(0, 0.1, -1.4, 1.66, 0.02, 3.5, '#a77b4c'); m(M.LIVERY); for (const sd of [1, -1]) g.quad(...((q) => (sd > 0 ? q : q.reverse()))([[0.82 * sd, 0.1, 0.4], [0.82 * sd, 0.1, -3.1], [0.82 * sd, 0.66, -3.1], [0.82 * sd, 0.68, 0.4]]), rgb('#dcd5c4')); g.quad([-0.82, 0.1, 0.4], [-0.82, 0.68, 0.4], [0.82, 0.68, 0.4], [0.82, 0.1, 0.4], rgb('#dcd5c4')); g.quad([-1.0, 0.0, -3.4], [-1.0, 0.63, -3.4], [1.0, 0.63, -3.4], [1.0, 0.0, -3.4], rgb('#f2ede2'));
    m(M.TRIM, 0.8); for (const x of [0.4, -0.4]) { g.box(x, 0.12, -0.75, 0.5, 0.36, 0.5, '#e6dcc4'); g.box(x, 0.46, -0.98, 0.5, 0.42, 0.12, '#1d8f88'); } g.box(0, 0.12, -2.6, 1.5, 0.36, 0.55, '#e6dcc4'); g.box(0, 0.46, -2.84, 1.5, 0.3, 0.1, '#1d8f88'); g.box(0.4, 0.4, 0.14, 0.6, 0.42, 0.4, BLACK, { shiftZ: 0.1 }); m(M.METAL, 0.3); g.bar([0.24, 0.84, -0.14], [0.56, 0.84, -0.14], 0.016, 5, '#c5ccd0'); for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU, b = ((i + 1) / 10) * TAU, q = (t) => [0.4 + Math.cos(t) * 0.17, 0.84 + Math.sin(t) * 0.16, -0.14 + Math.sin(t) * 0.06]; g.bar(q(a), q(b), 0.014, 5, DARK, { cap: false, bottom: false }); }
    const shield = (u, v) => { const k = 1 - 2 * u; return [k * lerp(0.86, 0.68, v), 0.7 + v * 0.42, 0.75 + 0.35 * (1 - k * k) - v * 0.42]; }; surface(G, shield, 0, 1, 8, 0, 1, 2, WHITE); for (const sd of [1, -1]) g.bar([0.86 * sd, 0.7, 0.75], [0.68 * sd, 1.12, 0.33], 0.018, 5, '#c5ccd0'); g.bar([0.68, 1.12, 0.33], [-0.68, 1.12, 0.33], 0.016, 5, '#c5ccd0');
    for (const x of [0.38, -0.38]) { m(M.TRIM, 0.4); g.box(x, 0.5, -3.62, 0.36, 0.52, 0.5, '#1b2023', { taper: 0.8 }); m(M.LIVERY); g.box(x, 0.78, -3.62, 0.37, 0.05, 0.48, rgb('#e8662e'), { taper: 0.95 }); m(M.METAL, 0.4); g.box(x, -0.42, -3.62, 0.1, 0.95, 0.24, '#50585b'); } m(M.METAL, 0.25); for (const sd of [1, -1]) { g.bar([0.92 * sd, 0.72, 0.7], [0.55 * sd, 1.0, 2.5], 0.016, 5, '#c5ccd0'); g.bar([0.55 * sd, 1.0, 2.5], [0, 1.08, 3.2], 0.016, 5, '#c5ccd0'); } m(M.TAIL); g.sphere(0.9, 0.72, 2.0, 0.04, 0.04, 0.04, 6, 4, '#a3140f'); m(M.HEAD); g.sphere(0, 0.98, 3.0, 0.05, 0.05, 0.05, 6, 4, '#e6edf0'); return { body: g.build(), glass: G.build(), wheelAt: [0.4, 0.84, -0.14] };
  },

  heli(lod, police = false) {
    const g = new Geo(ATTR), G = new Geo(ATTR), m = (c, p = 0.5) => g.set('aM', c, p), n = lod ? 8 : 18, W = curve([[-2.4, 0.12], [-1.8, 0.4], [-0.8, 0.78], [0.4, 0.86], [1.4, 0.72], [2.1, 0.36], [2.3, 0.06]]), Hi = curve([[-2.4, 2.05], [-1.6, 2.2], [-0.6, 2.42], [0.5, 2.4], [1.4, 1.98], [2.1, 1.42], [2.3, 1.18]]), Lo = curve([[-2.4, 1.72], [-1.4, 1.05], [-0.4, 0.72], [1.2, 0.72], [2.0, 0.92], [2.3, 1.1]]);
    const skin = (sd) => (u, v) => { const z = lerp(-2.4, 2.3, u), a = v * Math.PI, w = W(z), h = Hi(z), l = Lo(z), s = Math.sin(a), c = Math.cos(a); return [Math.sign(s) * Math.pow(Math.abs(s), 0.8) * w * sd, lerp(l, h, 0.5 - 0.5 * Math.sign(c) * Math.pow(Math.abs(c), 0.85)), z]; }, win = [[0.58, 0.93, 0.5, 0.86]], col = police ? rgb('#e9edef') : WHITE;
    for (const sd of [1, -1]) { const P = skin(sd), [u0, u1, v0, v1] = win[0], o = { flip: sd > 0 }; m(police ? M.LIVERY : M.PAINT); surface(g, P, 0, u0, n, 0, 1, 10, col, o); surface(g, P, u0, u1, n / 2, 0, v0, 5, col, o); surface(g, P, u0, u1, n / 2, v1, 1, 3, col, o); surface(g, P, u1, 1, 4, 0, 1, 10, col, o); surface(G, P, u0, u1, n / 2, v0, v1, 5, WHITE, { ...o, off: -0.004 }); m(M.TRIM, 0.6); surface(g, P, u0 - 0.008, u0 + 0.008, 1, v0, v1, 5, BLACK, { ...o, off: 0.006 }); surface(g, P, 0.75, 0.765, 1, v0, v1, 5, BLACK, { ...o, off: 0.006 }); m(M.LIVERY); surface(g, P, 0.05, u1, n, 0.36, 0.42, 1, rgb(police ? '#1aa39a' : '#f2ede2'), { ...o, off: 0.005 }); }
    m(M.TRIM, 0.85); g.box(0, 0.86, 0.6, 1.2, 0.06, 1.9, '#26292c'); for (const x of [0.36, -0.36]) { g.box(x, 0.92, 0.45, 0.46, 0.34, 0.46, '#2b2f33'); g.box(x, 1.24, 0.2, 0.44, 0.56, 0.1, '#2b2f33'); } g.box(0, 0.92, 1.42, 1.0, 0.5, 0.24, '#191b1d', { shiftZ: -0.06 }); g.bar([0.36, 0.95, 0.92], [0.36, 1.36, 0.86], 0.016, 5, DARK);
    m(police ? M.LIVERY : M.PAINT); g.bar([0, 1.9, -2.0], [0, 2.12, -5.6], 0.22, 12, col, { r1: 0.1 }); g.box(0, 2.0, -5.45, 0.07, 1.25, 0.6, col, { taperZ: 0.55, shiftZ: -0.3 }); g.box(0, 1.95, -4.9, 1.5, 0.05, 0.36, col); m(M.TRIM, 0.6); g.cyl(0, 2.4, -0.3, 0.26, 0.12, 0.3, 10, BLACK); g.box(0, 2.28, -0.95, 0.7, 0.3, 1.1, '#23272a', { taper: 0.8 }); g.cyl(0, 2.66, -0.3, 0.06, 0.06, 0.26, 8, '#7b8488'); m(M.METAL, 0.4); for (const sd of [1, -1]) { g.bar([1.02 * sd, 0.05, 1.7], [1.02 * sd, 0.05, -1.3], 0.045, 8, '#50585b'); g.bar([1.02 * sd, 0.05, 1.7], [1.02 * sd, 0.22, 2.0], 0.045, 8, '#50585b'); for (const z of [0.95, -0.65]) g.bar([1.02 * sd, 0.05, z], [0.5 * sd, 0.82, z], 0.035, 7, '#50585b'); } m(M.HEAD); g.sphere(0, 0.72, 1.55, 0.13, 0.1, 0.13, 9, 6, '#e6edf0'); m(M.TAIL); g.sphere(0, 2.2, -5.86, 0.05, 0.05, 0.05, 6, 4, '#a3140f'); m(M.SIREN_B); g.sphere(0, 0.68, -0.6, 0.06, 0.05, 0.06, 6, 4, '#c22a20'); return { body: g.build(), glass: G.build(), wheelAt: [0.36, 1.36, 0.86] };
  },
  heliP(lod) { return BUILD.heli(lod, true); },
};

/* ------------------------------------------------------------------ wheels and rotor */

/** Unit wheel: radius 1, width 1 along x. Tyre plus one of several rims; `lod` keeps only the silhouette. */
export function wheelGeo(style, lod = 0) {
  const g = new Geo(ATTR), seg = lod ? 10 : 26;
  const ring = (pts, col, code, param) => {
    g.set('aM', code, param);
    for (let k = 0; k < pts.length - 1; k++) {
      const [x0, r0] = pts[k], [x1, r1] = pts[k + 1], base = g.count, l = Math.hypot(r1 - r0, x1 - x0) || 1, nx = -(r1 - r0) / l, nr = (x1 - x0) / l;
      for (let i = 0; i <= seg; i++) { const a = (i / seg) * TAU, c = Math.cos(a), k2 = Math.sin(a); g.vert(x0, k2 * r0, c * r0, nx, k2 * nr, c * nr, col); g.vert(x1, k2 * r1, c * r1, nx, k2 * nr, c * nr, col); }
      for (let i = 0; i < seg; i++) { const q = base + i * 2; g.i.push(q, q + 1, q + 3, q, q + 3, q + 2); }
    }
  };
  if (style === 'lug') { // a chunky tread: staggered blocks standing on the carcass
    g.set('aM', M.TYRE, 0.9); const N = 20; for (let i = 0; i < N * 2; i++) {
      const a = ((i + 0.5) / (N * 2)) * TAU, c = Math.cos(a), k = Math.sin(a), sd = i % 2 ? 1 : -1, P = (x, t, r) => [x, k * r + c * t, c * r - k * t], t0 = -0.075, t1 = 0.075, r0 = 0.9, r1 = 1, x0 = sd > 0 ? -0.06 : -0.52, x1 = sd > 0 ? 0.52 : 0.06, col = shade(RUBBER, 1.12);
      g.quad(P(x0, t0, r1), P(x1, t0, r1), P(x1, t1, r1), P(x0, t1, r1), col); g.quad(P(x1, t0, r0 - 0.12), P(x1, t1, r0 - 0.12), P(x1, t1, r1), P(x1, t0, r1), col); g.quad(P(x0, t0, r1), P(x0, t1, r1), P(x0, t1, r0 - 0.12), P(x0, t0, r0 - 0.12), col); g.quad(P(x0, t1, r0), P(x0, t1, r1), P(x1, t1, r1), P(x1, t1, r0), col); g.quad(P(x1, t0, r0), P(x1, t0, r1), P(x0, t0, r1), P(x0, t0, r0), col);
    }
  }
  const body = style === 'lug' ? 0.93 : 1, moto = style === 'moto'; ring(moto ? [[-0.5, 0.74], [-0.5, 0.83], [-0.4, 0.91], [-0.22, 0.977], [0, 1], [0.22, 0.977], [0.4, 0.91], [0.5, 0.83], [0.5, 0.74]] : lod ? [[-0.5, 0.72], [-0.45, 0.98], [0.45, 0.98], [0.5, 0.72]] : [[-0.5, 0.72], [-0.5, 0.9], [-0.42, 0.985], [-0.3, 1], [0.3, 1], [0.42, 0.985], [0.5, 0.9], [0.5, 0.72]].map(([x, r]) => [x, r > 0.8 ? r * body : r]), RUBBER, M.TYRE, 0.9);
  const steel = style === 'steel' ? '#6f777b' : style === 'dark' ? '#2a2e31' : '#b9c0c4', rough = style === 'steel' ? 0.5 : 0.28;
  const disc = (x, r, col, sd) => {
    const c = g.vert(x, 0, 0, sd, 0, 0, col), n = 20, id = [];
    for (let i = 0; i <= n; i++) { const a = (i / n) * TAU; id.push(g.vert(x, Math.sin(a) * r, Math.cos(a) * r, sd, 0, 0, col)); }
    for (let i = 0; i < n; i++) sd > 0 ? g.i.push(c, id[i + 1], id[i]) : g.i.push(c, id[i], id[i + 1]);
  };
  if (lod) { g.set('aM', M.METAL, rough); for (const sd of [1, -1]) disc(0.42 * sd, 0.72, steel, sd); return g.build(); }
  if (moto) { // five slim spokes you can see through, a disc on either side
    for (const sd of [1, -1]) {
      const way = (q) => (sd > 0 ? q : [...q].reverse()); ring(way([[0.5 * sd, 0.76], [0.42 * sd, 0.72], [0.3 * sd, 0.69], [0, 0.68]]), '#c8a13e', M.METAL, 0.55); ring(way([[0.46 * sd, 0.5], [0.46 * sd, 0.31]]), '#8d969a', M.METAL, 0.25); ring(way([[0.43 * sd, 0.31], [0.43 * sd, 0.5]]), '#59636a', M.METAL, 0.4); ring(sd > 0 ? [[0, 0.15], [0.46 * sd, 0.13]] : [[0.46 * sd, 0.13], [0, 0.15]], '#2a2e31', M.METAL, 0.4); g.set('aM', M.METAL, 0.55); disc(0.46 * sd, 0.13, '#59636a', sd);
      for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU, c = Math.cos(a), k = Math.sin(a), P = (r, t, x) => [x * sd, k * r + c * t, c * r - k * t], Q = [P(0.12, -0.09, 0.2), P(0.12, 0.09, 0.2), P(0.7, 0.05, 0.16), P(0.7, -0.05, 0.16)], D = [P(0.12, -0.1, 0), P(0.12, 0.1, 0), P(0.7, 0.06, 0), P(0.7, -0.06, 0)], f = (A, B, C, E) => g.quad(...(sd > 0 ? [A, E, C, B] : [A, B, C, E]), '#c8a13e'); f(...Q); f(D[1], D[2], Q[2], Q[1]); f(D[3], D[0], Q[0], Q[3]); }
    }
    return g.build();
  }
  const n = style === 'multi' ? 10 : style === 'steel' ? 0 : style === 'dark' ? 6 : 5, w = style === 'multi' ? 0.055 : style === 'dark' ? 0.13 : 0.12;
  for (const sd of [1, -1]) {
    const rim = [[0.5 * sd, 0.73], [0.44 * sd, 0.7], [0.18 * sd, 0.64]]; ring(sd > 0 ? rim : [...rim].reverse(), steel, M.METAL, rough);
    g.set('aM', M.TRIM, 0.9); disc(0.16 * sd, 0.66, DARK, sd);
    g.set('aM', M.METAL, 0.4); disc(0.19 * sd, 0.46, '#5d6568', sd); // brake disc
    g.set('aM', M.METAL, rough);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU, c = Math.cos(a), k = Math.sin(a), P = (r, t, x) => [x * sd, k * r + c * t, c * r - k * t];
      const q = [P(0.1, -w * 1.3, 0.4), P(0.1, w * 1.3, 0.4), P(0.69, w * 0.75, 0.46), P(0.69, -w * 0.75, 0.46)], d = [P(0.1, -w * 1.5, 0.24), P(0.1, w * 1.5, 0.24), P(0.69, w, 0.3), P(0.69, -w, 0.3)];
      const f = (A, B, C, D) => g.quad(...(sd > 0 ? [A, D, C, B] : [A, B, C, D]), steel); f(...q); f(d[1], d[2], q[2], q[1]); f(d[3], d[0], q[0], q[3]);
    }
    if (style === 'steel') {
      disc(0.32 * sd, 0.63, steel, sd); g.set('aM', M.TRIM, 0.9);
      for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, c = Math.cos(a) * 0.45, k = Math.sin(a) * 0.45, x = 0.33 * sd, q = [[x, k - 0.05, c - 0.05], [x, k + 0.05, c - 0.05], [x, k + 0.05, c + 0.05], [x, k - 0.05, c + 0.05]]; g.quad(...(sd > 0 ? q : q.reverse()), DARK); }
    }
    g.set('aM', M.METAL, 0.2); disc(0.425 * sd, 0.15, style === 'dark' ? '#d8a63a' : '#d5dbde', sd);
  }
  return g.build();
}
export function rotorGeo() {
  const g = new Geo(ATTR); g.set('aM', M.TRIM, 0.6);
  for (let i = 0; i < 4; i++) { g.at(0, 0, 0, (i * Math.PI) / 2); g.box(0, 0, 2.5, 0.22, 0.035, 4.6, shade(BLACK, 1.2)); g.pop(); }
  g.cyl(0, -0.05, 0, 0.16, 0.12, 0.16, 8, '#7b8488'); return g.build();
}
