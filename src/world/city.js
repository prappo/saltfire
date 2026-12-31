import * as THREE from 'three';
import { Geo, Rng, TAU, lerp, shade, mixc, clamp } from '../core/util.js';
import { STATIC_ATTRS } from '../gfx/materials.js';
import { CITY_Y, CURB, blocks, edges, ROAD, VOLCANO, natural, nodes } from './layout.js';
import { heightAt, slopeAt, roadDist } from './terrain.js';
import { addBox, addCollider } from './colliders.js';
import { place, lamps } from './props.js';
import { nextShop, addSign, addBillboard, signColor } from './signs.js';

/**
 * Buildings and landmarks. Geometry is poured into one buffer per 128 m chunk;
 * windows, shopfronts and rooms are drawn by the static material, not modelled.
 */
const CH = 128, BASE = CITY_Y + CURB, SW = 4.4;
const chunks = new Map();
export const footprints = []; // [x, z, w, d, yaw, height] for the map
export const poi = {};        // named places used by missions and shops
export const parking = [];    // { x, z, yaw, kind } where parked vehicles may appear
export const movers = { root: null };

let g, r = new Rng(4211);
const use = (x, z) => { const k = `${Math.floor(x / CH)}|${Math.floor(z / CH)}`; g = chunks.get(k); if (!g) chunks.set(k, (g = new Geo(STATIC_ATTRS))); return g; };
const plain = (rough = 0.85, metal = 0, glow = 0) => g.set('aS', 0, glow, rough, metal);
const glow = (k = 5) => g.set('aS', 30, k, 0, 0);
const metalSheet = () => g.set('aS', 32, r.r() * 9, 0, 0);
const glass = () => g.set('aS', 0, 0, 0.06, 0.75);

const PASTEL = ['#d9795f', '#dba54a', '#4f938e', '#e9dcc0', '#cf9a90', '#6f97ad', '#9aa56a', '#b35f46', '#efe8d8', '#c8b2c4', '#e2b98a', '#83a894'];
const CONCRETE = ['#cfc8ba', '#b9b4aa', '#d8cdb8', '#a9a7a2', '#c4b3a0', '#b7bdbd'];
const BRICK = ['#9c5540', '#8a4a3a', '#a9674c', '#7d4a40', '#b07a5c'];
const ROOFS = ['#a4523a', '#8f4634', '#4a5258', '#5b4a44', '#b5654a'];

/* ------------------------------------------------------------------ primitives */

/** Wall from a to b, left to right as seen from the street. */
function wall(ax, az, bx, bz, y0, y1, st, seed, fh, bw, col) {
  const L = Math.hypot(bx - ax, bz - az), H = y1 - y0; if (H < 0.01 || L < 0.01) return;
  if (st === 0) plain(); else g.set('aS', st, seed, fh, bw);
  g.quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], col, [{ aF: [0, 0, L, H] }, { aF: [L, 0, L, H] }, { aF: [L, H, L, H] }, { aF: [0, H, L, H] }]);
}
const rect = (x0, z0, x1, z1) => [[x0, z1], [x1, z1], [x1, z0], [x0, z0]];
const SIDES = ['s', 'e', 'n', 'w'];
/** Extrude a footprint. `st` is one style or a per-side record for rectangles. */
function prism(p, y0, y1, st, o = {}) {
  const { seed = r.r() * 50, fh = 3.4, bw = 3.2, col = '#ccc', roof = '#6b6a68', cap = true } = o;
  p.forEach((a, i) => { const b = p[(i + 1) % p.length], s = typeof st === 'object' ? st[SIDES[i]] ?? 0 : st; wall(a[0], a[1], b[0], b[1], y0, y1, s, seed + i * 3.1, s === 6 ? y1 - y0 : fh, s === 6 ? 3.6 : bw, col); });
  if (cap) { plain(0.95); const c = [0, 0]; p.forEach((q) => { c[0] += q[0] / p.length; c[1] += q[1] / p.length; }); for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; g.tri3([c[0], y1, c[1]], [a[0], y1, a[1]], [b[0], y1, b[1]], roof); } }
}
function parapet(x0, z0, x1, z1, y, h, col, t = 0.3) {
  plain(); const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  g.box(cx, y, z0 + t / 2, w, h, t, col); g.box(cx, y, z1 - t / 2, w, h, t, col); g.box(x0 + t / 2, y, cz, t, h, d - 2 * t, col); g.box(x1 - t / 2, y, cz, t, h, d - 2 * t, col);
}
function solid(x0, z0, x1, z1, y0, y1, o = {}) { if (!o.quiet) footprints.push([(x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, 0, y1 - y0]); return addBox((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, y0, y1); }

/** Work in a wall's own frame: x runs along it, +z points into the street. */
const FR = { s: (L) => [L.x0, L.z1, 0], e: (L) => [L.x1, L.z1, Math.PI / 2], n: (L) => [L.x1, L.z0, Math.PI], w: (L) => [L.x0, L.z0, -Math.PI / 2] };
const sideLen = (L, s) => (s === 's' || s === 'n' ? L.x1 - L.x0 : L.z1 - L.z0);
const sideAt = (L, s, u, out = 0) => { const [ox, oz, yaw] = FR[s](L), c = Math.cos(yaw), n = Math.sin(yaw); return [ox + c * u + n * out, oz - n * u + c * out, yaw]; };
function onSide(L, s, u, y, fn, out = 0) { const [x, z, yaw] = sideAt(L, s, u, out); g.at(x, y, z, yaw); fn(g); g.pop(); }

function awning(L, s, u, w, y, col, deep = 1.3) {
  onSide(L, s, u, y, () => { plain(0.9); const n = Math.max(2, Math.round(w / 0.5)); for (let i = 0; i < n; i++) { const a = -w / 2 + (i / n) * w, b = a + w / n, c = i % 2 ? '#f2ede2' : col; g.quad([a, -0.5, deep], [b, -0.5, deep], [b, 0.2, 0], [a, 0.2, 0], c); g.quad([a, -0.72, deep], [b, -0.72, deep], [b, -0.5, deep], [a, -0.5, deep], c); g.quad([b, -0.52, deep], [a, -0.52, deep], [a, 0.18, 0], [b, 0.18, 0], shade(c, 0.5)); } });
}
function shopSign(L, s, u, y, w, h, text, gl = 1.5) {
  const [x, z, yaw] = sideAt(L, s, u, 0.14); addSign(text, x, y, z, yaw, w, h, gl);
  onSide(L, s, u, y, () => { plain(0.6); g.box(0, -0.05, 0.05, w + 0.12, h + 0.1, 0.12, '#1b1f22', { bottom: true }); });
  const c = signColor(text), [lx, lz] = sideAt(L, s, u, 2.6); lamps.push({ x: lx, z: lz, y: CITY_Y, r: 7.5, c: [c[0] * 0.9 + 0.1, c[1] * 0.9 + 0.1, c[2] * 0.9 + 0.1], k: 0.42 });
}
/** Vertical neon blade sign. */
function blade(L, s, u, y, h, text) {
  const [x, z, yaw] = sideAt(L, s, u, 0.95), w = 1.35; for (const f of [-1, 1]) addSign(text, x + Math.cos(yaw) * 0.12 * f, y, z - Math.sin(yaw) * 0.12 * f, yaw + (f * Math.PI) / 2, w, h, 3.2, true);
  onSide(L, s, u, y, () => { plain(0.5); g.box(0, -0.1, 0.95, 0.22, h + 0.2, w + 0.12, '#14171a', { bottom: true }); g.box(0, h * 0.8, 0.2, 0.1, 0.1, 0.5, '#14171a'); g.box(0, h * 0.2, 0.2, 0.1, 0.1, 0.5, '#14171a'); });
  const c = signColor(text), [lx, lz] = sideAt(L, s, u, 4); lamps.push({ x: lx, z: lz, y: CITY_Y, r: 15, c, k: 0.75 });
}

function clutter(x0, z0, x1, z1, y, dense = 1) {
  const w = x1 - x0, d = z1 - z0; if (w < 6 || d < 6) return; plain(0.7, 0.2);
  const n = Math.round(((w * d) / 110) * dense * r.range(0.6, 1.3));
  for (let i = 0; i < n; i++) {
    const x = r.range(x0 + 1.6, x1 - 1.6), z = r.range(z0 + 1.6, z1 - 1.6), t = r.r();
    if (t < 0.45) { const a = r.range(1.2, 2.4), h = r.range(0.8, 1.4), b = r.range(1, 1.8); g.box(x, y, z, a, h, b, '#aab0b0'); addBox(x, z, a, b, y - 0.3, y + h); }
    else if (t < 0.65) { g.cyl(x, y, z, 0.28, 0.28, r.range(0.7, 1.5), 8, '#8b9294'); g.cyl(x, y + 1.2, z, 0.42, 0.2, 0.25, 8, '#8b9294'); }
    else if (t < 0.8) { addBox(x, z, 2.6, 2.6, y - 0.3, y + 2.4); g.box(x, y, z, 2.6, 2.4, 2.6, '#b8afa0'); g.box(x, y, z + 1.31, 0.9, 2.0, 0.05, '#3c4448'); }
    else if (t < 0.9) { addCollider({ x, z, r: 1.2, y0: y - 0.3, y1: y + 4.6 }); for (const a of [0.7, 2.3, 3.9, 5.5]) g.box(x + Math.cos(a) * 1.0, y, z + Math.sin(a) * 1.0, 0.14, 2.2, 0.14, '#59504a'); g.cyl(x, y + 2.2, z, 1.35, 1.35, 2.3, 12, '#8a6a4c'); g.cyl(x, y + 4.5, z, 1.5, 0.05, 1.0, 12, '#5d4a3a'); }
    else { g.cyl(x, y, z, 0.05, 0.03, r.range(3, 7), 5, '#59636a'); for (let k = 0; k < 3; k++) g.box(x, y + 2 + k * 0.5, z, 1.4 - k * 0.3, 0.04, 0.04, '#59636a'); }
  }
}
function gable(cx, cz, w, d, y, h, yaw, col, wallCol, over = 0.45) {
  g.at(cx, y, cz, yaw); plain(0.9); const a = w / 2 + over, b = d / 2 + over, dy = (h * over) / (d / 2);
  g.quad([-a, -dy, b], [a, -dy, b], [a, h, 0], [-a, h, 0], col); g.quad([a, -dy, -b], [-a, -dy, -b], [-a, h, 0], [a, h, 0], col);
  g.quad([-a, -dy - 0.02, b], [-a, h - 0.14, 0], [a, h - 0.14, 0], [a, -dy - 0.02, b], shade(col, 0.45)); g.quad([a, -dy - 0.02, -b], [a, h - 0.14, 0], [-a, h - 0.14, 0], [-a, -dy - 0.02, -b], shade(col, 0.45));
  g.tri3([w / 2, 0, d / 2], [w / 2, 0, -d / 2], [w / 2, h, 0], wallCol); g.tri3([-w / 2, 0, -d / 2], [-w / 2, 0, d / 2], [-w / 2, h, 0], wallCol); g.pop();
}
function hip(cx, cz, w, d, y, h, yaw, col, over = 0.5) {
  g.at(cx, y, cz, yaw); plain(0.9); const a = w / 2 + over, b = d / 2 + over, k = Math.max(0.2, a - b);
  g.quad([-a, 0, b], [a, 0, b], [k, h, 0], [-k, h, 0], col); g.quad([a, 0, -b], [-a, 0, -b], [-k, h, 0], [k, h, 0], shade(col, 0.9));
  g.tri3([a, 0, b], [a, 0, -b], [k, h, 0], shade(col, 0.95)); g.tri3([-a, 0, -b], [-a, 0, b], [-k, h, 0], shade(col, 0.95)); g.quad([-a, -0.01, -b], [a, -0.01, -b], [a, -0.01, b], [-a, -0.01, b], shade(col, 0.4)); g.pop();
}

/* ------------------------------------------------------------------ building kinds */

const lotOf = (b, m = SW) => ({ x0: b.x0 + m, z0: b.z0 + m, x1: b.x1 - m, z1: b.z1 - m });
const mid = (L) => [(L.x0 + L.x1) / 2, (L.z0 + L.z1) / 2];

function midrise(L, floors, street, o = {}) {
  const [cx, cz] = mid(L); use(cx, cz);
  const brick = r.chance(0.42), col = o.col ?? (brick ? r.pick(BRICK) : r.pick(r.chance(0.6) ? CONCRETE : PASTEL)), trim = brick ? '#d6c7ac' : shade(col, 1.18);
  const gf = 4.4, st = o.st ?? (brick ? 3 : r.pick([3, 3, 2])), fh = st === 2 ? 3.7 : 3.3, y1 = BASE + gf + floors * fh, seed = brick ? 0.2 + Math.floor(r.r() * 40) / 1 + 0.07 : r.r() * 50;
  const gs = {}; for (const s of SIDES) gs[s] = street.includes(s) && o.shops !== false ? 6 : 3;
  prism(rect(L.x0, L.z0, L.x1, L.z1), BASE, BASE + gf, gs, { seed, fh: 3.4, col: shade(col, 0.92), cap: false });
  prism(rect(L.x0, L.z0, L.x1, L.z1), BASE + gf, y1, st, { seed: st === 3 && brick ? 0.2 : seed, fh, bw: r.pick([2.8, 3.2, 3.6]), col });
  plain(); const w = L.x1 - L.x0, d = L.z1 - L.z0;
  g.box(cx, BASE + gf - 0.16, cz, w + 0.36, 0.32, d + 0.36, trim); g.box(cx, y1 - 0.22, cz, w + 0.7, 0.42, d + 0.7, trim, { bottom: true });
  parapet(L.x0 - 0.1, L.z0 - 0.1, L.x1 + 0.1, L.z1 + 0.1, y1 + 0.2, 0.8, trim); clutter(L.x0, L.z0, L.x1, L.z1, y1 + 0.2);
  solid(L.x0, L.z0, L.x1, L.z1, BASE - 1, y1 + 0.2);
  for (const s of street) {
    const len = sideLen(L, s);
    if (o.shops !== false) { const n = Math.max(1, Math.round(len / 11)); for (let i = 0; i < n; i++) { const u = ((i + 0.5) / n) * len, nm = o.name && i === 0 && s === street[0] ? o.name : nextShop(r); shopSign(L, s, u, BASE + gf - 1.0, Math.min(6.4, len / n - 1.2), 0.86, nm); if (r.chance(0.5)) awning(L, s, u, Math.min(5.6, len / n - 1.6), BASE + 3.1, r.pick(PASTEL)); } }
    if (st === 3 && r.chance(0.34) && len > 13) fireEscape(L, s, len * r.range(0.25, 0.75), BASE + gf, floors, fh);
    else if (r.chance(0.3)) for (let f = 0; f < floors; f++) for (let u = 2; u < len - 1.5; u += 3.3) if (r.chance(0.3)) onSide(L, s, u, BASE + gf + f * fh + 0.45, () => { plain(0.6, 0.2); g.box(0, 0, 0.26, 0.8, 0.5, 0.5, '#c4c9c6', { bottom: true }); });
  }
  if (floors > 4 && r.chance(0.25)) { const s = street[0], [bx, bz, yaw] = sideAt(L, s, sideLen(L, s) / 2, -2.2); addBillboard(r.int(0, 7), bx, y1 + 2.4, bz, yaw, 11, 5.5); g.at(bx, y1, bz, yaw); plain(0.5, 0.5); g.box(0, 2.3, -0.2, 11.3, 5.8, 0.25, '#3b4348', { bottom: true }); for (const u of [-4, 0, 4]) { g.beam([u, 0, -0.4], [u, 5, -0.4], 0.16, 0.16, '#3b4348'); g.beam([u, 0, -2.4], [u, 5, -0.4], 0.12, 0.12, '#3b4348'); } g.pop(); }
}
function fireEscape(L, s, u, y0, floors, fh) {
  onSide(L, s, u, y0, () => { plain(0.5, 0.5); const c = '#2b2f31', W = 3.4;
    for (let f = 0; f < floors; f++) { const y = f * fh + 0.35; g.box(0, y, 0.6, W, 0.07, 1.15, c, { bottom: true }); g.box(0, y + 0.95, 1.16, W, 0.05, 0.05, c); g.box(0, y + 0.5, 1.16, W, 0.04, 0.04, c); for (const x of [-W / 2, -W / 4, 0, W / 4, W / 2]) g.box(x, y, 1.16, 0.04, 1.0, 0.04, c); if (f < floors - 1) { const k = f % 2 ? 1 : -1; for (const z of [0.42, 0.86]) g.beam([k * 1.3, y, z], [-k * 1.0, y + fh, z], 0.07, 0.05, c); for (let q = 1; q < 8; q++) g.box(lerp(k * 1.3, -k * 1.0, q / 8), y + (fh * q) / 8, 0.64, 0.16, 0.03, 0.44, c); } } });
}

function rowHouse(L, face, street) {
  const [cx, cz] = mid(L); use(cx, cz); const col = r.pick(PASTEL), fl = r.int(2, 3), shop = r.chance(0.42), gf = shop ? 3.9 : 3.2, fh = 3.05, y1 = BASE + gf + (fl - 1) * fh, st = {}, seed = r.r() * 50;
  for (const s of SIDES) st[s] = shop && street.includes(s) ? 6 : 7;
  prism(rect(L.x0, L.z0, L.x1, L.z1), BASE, BASE + gf, st, { seed, fh: gf, bw: 2.7, col: shop ? shade(col, 0.85) : col, cap: false });
  prism(rect(L.x0, L.z0, L.x1, L.z1), BASE + gf, y1, 7, { seed, fh, bw: 2.7, col }); solid(L.x0, L.z0, L.x1, L.z1, BASE - 1, y1 + 0.6);
  const along = face === 'n' || face === 's', w = along ? L.x1 - L.x0 : L.z1 - L.z0, d = along ? L.z1 - L.z0 : L.x1 - L.x0, yaw = FR[face](L)[2];
  if (r.chance(0.68)) gable(cx, cz, w, d, y1, d * r.range(0.24, 0.34), yaw, r.pick(ROOFS), col, 0.35);
  else { plain(); g.box(cx, y1 - 0.2, cz, L.x1 - L.x0 + 0.4, 0.36, L.z1 - L.z0 + 0.4, '#efe6d0', { bottom: true }); parapet(L.x0, L.z0, L.x1, L.z1, y1 + 0.1, r.range(0.6, 1.3), col); clutter(L.x0, L.z0, L.x1, L.z1, y1 + 0.1, 0.7); }
  for (const s of street) { const len = sideLen(L, s); if (shop) { shopSign(L, s, len / 2, BASE + gf - 1.0, Math.min(5.2, len - 1.2), 0.74, nextShop(r), 1.2); if (r.chance(0.6)) awning(L, s, len / 2, Math.min(4.6, len - 1.4), BASE + 2.8, r.pick(PASTEL), 1.1); } else onSide(L, s, len * 0.5, BASE, () => { plain(0.7); g.box(0, 0, 0.35, 1.5, 0.16, 0.7, '#b9b4aa'); g.box(0, 0.16, 0.05, 1.05, 2.15, 0.08, r.pick(['#24464a', '#7a2f26', '#2f4a30', '#e0a526'])); g.box(0, 2.4, 0.4, 1.5, 0.1, 0.8, shade(col, 0.7), { bottom: true }); });
    // flower boxes and shutters
    for (let u = 1.35; u < len - 1; u += 2.7) for (let f = 1; f < fl; f++) if (r.chance(0.5)) onSide(L, s, u, BASE + gf + (f - 1) * fh + 0.78, () => { plain(0.9); g.box(0, 0, 0.16, 1.1, 0.16, 0.26, '#6a4a34', { bottom: true }); g.box(0, 0.14, 0.16, 1.05, 0.16, 0.24, r.pick(['#c94f5a', '#e2a63b', '#4c7a30'])); }); }
}

function tower(L, h, o = {}) {
  let { x0, z0, x1, z1 } = L; const [cx, cz] = mid(L); use(cx, cz); const w = x1 - x0, d = z1 - z0, kind = o.kind ?? r.pick(['step', 'round', 'chamfer', 'slab', 'step']);
  const glassy = r.chance(0.6), st = glassy ? 1 : 2, fh = 3.9, bw = glassy ? r.pick([1.5, 1.8, 3.0]) : 4, col = glassy ? r.pick(['#5d6d74', '#7a7a74', '#46565c', '#8a7f6c']) : r.pick(CONCRETE), seed = r.r() * 50, trim = shade(col, glassy ? 0.7 : 1.12);
  const pod = BASE + 5.2, all = { s: 6, e: 6, n: 6, w: 6 };
  prism(rect(x0, z0, x1, z1), BASE, pod, all, { seed, col: shade(r.pick(CONCRETE), 0.8), cap: false }); solid(x0, z0, x1, z1, BASE - 1, pod + 4.2);
  prism(rect(x0, z0, x1, z1), pod, pod + 4, 2, { seed, fh: 4, bw: 4, col: shade(col, 0.95) }); plain(); g.box(cx, pod - 0.2, cz, w + 0.8, 0.4, d + 0.8, trim, { bottom: true }); parapet(x0, z0, x1, z1, pod + 4, 0.9, trim);
  let y = pod + 4, top = BASE + h, R = Math.min(w, d) / 2 - r.range(2, 4), hw = w / 2 - r.range(2, 5), hd = d / 2 - r.range(2, 5);
  const seg = (y0, y1, p, i) => { prism(p, y0, y1, st, { seed, fh, bw, col, roof: '#57595a' }); if (i !== 0) return; };
  if (kind === 'round') { const n = 22, p = []; for (let i = 0; i < n; i++) { const a = -(i / n) * TAU; p.push([cx + Math.sin(a + 0.1) * -R, cz + Math.cos(a) * R]); } const q = Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU; return [cx + Math.sin(a) * R, cz + Math.cos(a) * R]; }); seg(y, top, q); addCollider({ x: cx, z: cz, r: R, y0: y, y1: top }); footprints.push([cx, cz, R * 1.7, R * 1.7, 0, h]); plain(0.4, 0.5); g.cyl(cx, top, cz, R * 0.94, R * 0.8, 3.4, 22, trim); g.cyl(cx, top + 3.4, cz, 0.5, 0.06, h * 0.14, 6, '#c9cfd0'); }
  else if (kind === 'chamfer') { const c = Math.min(hw, hd) * 0.42, p = [[cx - hw + c, cz + hd], [cx + hw - c, cz + hd], [cx + hw, cz + hd - c], [cx + hw, cz - hd + c], [cx + hw - c, cz - hd], [cx - hw + c, cz - hd], [cx - hw, cz - hd + c], [cx - hw, cz + hd - c]]; seg(y, top, p); solid(cx - hw, cz - hd, cx + hw, cz + hd, y, top); plain(0.5, 0.3); for (let i = 0; i < 4; i++) g.box(cx, top + i * 1.5, cz, (hw - 2 - i) * 1.5, 0.5, (hd - 2 - i) * 1.5, trim, { bottom: true }); clutter(cx - hw * 0.6, cz - hd * 0.6, cx + hw * 0.6, cz + hd * 0.6, top); }
  else {
    const tiers = kind === 'slab' ? 1 : r.int(2, 4); let a = hw, b = hd;
    for (let i = 0; i < tiers; i++) { const y1 = i === tiers - 1 ? top : y + (top - y) * r.range(0.42, 0.62), ox = i && r.chance(0.4) ? r.range(-1.5, 1.5) : 0; seg(y, y1, rect(cx - a + ox, cz - b, cx + a + ox, cz + b)); solid(cx - a + ox, cz - b, cx + a + ox, cz + b, y, y1); parapet(cx - a + ox, cz - b, cx + a + ox, cz + b, y1, 1.1, trim);
      if (!glassy || kind === 'slab') { plain(0.6); for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.box(cx + ox + sx * a, y, cz + sz * b, 1.0, y1 - y + 1.1, 1.0, trim); }
      y = y1; if (i < tiers - 1) { a *= r.range(0.66, 0.84); b *= r.range(0.66, 0.84); } }
    clutter(cx - a, cz - b, cx + a, cz + b, top, 0.8); plain(0.5, 0.5);
    if (o.pad) { g.cyl(cx, top, cz, 7.5, 8, 1.6, 20, '#8b9294', { capCol: '#4a5154' }); g.set('aS', 0, 0, 0.9, 0); g.box(cx - 1.6, top + 1.62, cz, 0.7, 0.02, 5, '#f2ede2'); g.box(cx + 1.6, top + 1.62, cz, 0.7, 0.02, 5, '#f2ede2'); g.box(cx, top + 1.62, cz, 3, 0.02, 0.7, '#f2ede2'); addCollider({ x: cx, z: cz, r: 8, y0: top, y1: top + 1.6 }); glow(12); for (let i = 0; i < 8; i++) { const q = (i / 8) * TAU; g.box(cx + Math.sin(q) * 7.2, top + 1.6, cz + Math.cos(q) * 7.2, 0.22, 0.12, 0.22, i % 2 ? '#ff3b30' : '#ffd9a0'); } for (const [sx, sz, sy, len] of [[cx, z1 + 0.3, 0, w], [cx, z0 - 0.3, Math.PI, w], [x1 + 0.3, cz, Math.PI / 2, d], [x0 - 0.3, cz, -Math.PI / 2, d]]) { const k = Math.min(len - 3, 26); plain(0.5, 0.3); g.at(sx, top - 6.2, sz, sy); g.box(0, 0, -0.12, k + 0.8, k / 7 + 0.7, 0.24, '#14171a', { bottom: true }); g.pop(); addSign('THORNE GEOTHERMAL', sx + Math.sin(sy) * 0.06, top - 5.85, sz + Math.cos(sy) * 0.06, sy, k, k / 7, 3); } }
    else if (h > 90) { g.cyl(cx, top, cz, 1.2, 0.8, 6, 8, trim); g.cyl(cx, top + 6, cz, 0.35, 0.05, h * 0.16, 6, '#c9cfd0'); }
  }
  if (h > 70 && !o.pad) { glow(16); g.sphere(cx, top + (kind === 'round' ? 3.6 + h * 0.14 : h > 90 && !o.pad ? 6.3 + h * 0.16 : 2.4), cz, 0.35, 0.35, 0.35, 6, 5, '#ff3b30'); }
  for (const s of ['s', 'e', 'n', 'w']) if (r.chance(0.6)) shopSign(L, s, sideLen(L, s) * r.range(0.3, 0.7), pod - 1.15, 6, 0.86, nextShop(r));
}

function hotel(L, floors, name, face = 's', col) {
  const [cx, cz] = mid(L); use(cx, cz); const gf = 5, fh = 3.3, y1 = BASE + gf + floors * fh, seed = r.r() * 50, bw = 4; col ??= r.pick(['#f3e9da', '#f0cdbb', '#cfe3dc', '#f4dfa8', '#dcd3e6', '#f7f3ea']); const w = L.x1 - L.x0, d = L.z1 - L.z0, trim = '#fffaf0', st = { s: 3, n: 3, e: 3, w: 3, [face]: 4 };
  prism(rect(L.x0, L.z0, L.x1, L.z1), BASE, BASE + gf, { s: 3, n: 3, e: 3, w: 3, [face]: 6 }, { seed, col: shade(col, 0.94), cap: false }); prism(rect(L.x0, L.z0, L.x1, L.z1), BASE + gf, y1, st, { seed, fh, bw, col }); solid(L.x0, L.z0, L.x1, L.z1, BASE - 1, y1);
  plain(); g.box(cx, y1 - 0.2, cz, w + 0.8, 0.5, d + 0.8, trim, { bottom: true }); parapet(L.x0, L.z0, L.x1, L.z1, y1 + 0.3, 0.9, col); clutter(L.x0, L.z0, L.x1, L.z1, y1 + 0.3, 0.7);
  const len = sideLen(L, face), n = Math.max(1, Math.floor(len / bw + 0.35)), b = len / n;
  for (let f = 0; f < floors; f++) for (let i = 0; i < n; i++) onSide(L, face, (i + 0.5) * b, BASE + gf + f * fh, () => { plain(0.8); g.box(0, -0.12, 0.6, b - 0.5, 0.14, 1.2, trim, { bottom: true }); if ((i + f) % 5 !== 3) { glass(); g.box(0, 0.02, 1.16, b - 0.56, 0.86, 0.03, '#7fb0ad'); plain(0.5, 0.3); g.box(0, 0.9, 1.16, b - 0.5, 0.05, 0.07, trim, { bottom: true }); } else { plain(0.5, 0.3); for (let k = -3; k <= 3; k++) g.box(k * 0.5, 0, 1.16, 0.03, 0.9, 0.03, trim); g.box(0, 0.9, 1.16, b - 0.5, 0.05, 0.07, trim); } });
  // coloured light lines and canopy
  const c = signColor(name); onSide(L, face, len / 2, BASE, () => { plain(0.6); g.box(0, 3.7, 1.9, 8.4, 0.35, 3.8, trim, { bottom: true }); for (const x of [-3.8, 3.8]) g.cyl(x, 0, 3.5, 0.14, 0.14, 3.7, 8, trim); glow(4); g.box(0, 3.66, 1.9, 7.6, 0.05, 3.2, '#ffe3b8', { bottom: true }); g.box(0, 3.8, 3.83, 8.4, 0.09, 0.05, c); g.box(0, gf - 0.1, 0.24, len, 0.1, 0.08, c); g.box(0, gf + floors * fh + 0.36, 0.44, len + 0.6, 0.12, 0.08, c); });
  { const [x, z, yaw] = sideAt(L, face, len / 2, 3.86); addSign(name, x, BASE + 4.1, z, yaw, 7.2, 1.2, 3); lamps.push({ x: x + Math.sin(yaw) * 2, z: z + Math.cos(yaw) * 2, y: CITY_Y, r: 14, c: [c[0] * 0.6 + 0.4, c[1] * 0.6 + 0.3, c[2] * 0.6 + 0.2], k: 0.8 }); }
  if (floors > 4) blade(L, face, 1.2, BASE + gf + 1.5, Math.min(12, floors * fh * 0.6), name);
}

function warehouse(L, h, o = {}) {
  const [cx, cz] = mid(L); use(cx, cz); const w = L.x1 - L.x0, d = L.z1 - L.z0, col = o.col ?? r.pick(['#7f9aa0', '#a3664f', '#8d9a7a', '#b7ab93', '#5f7f8c']), y0 = o.y ?? BASE, y1 = y0 + h; metalSheet();
  for (const [a, b] of [[[L.x0, L.z1], [L.x1, L.z1]], [[L.x1, L.z1], [L.x1, L.z0]], [[L.x1, L.z0], [L.x0, L.z0]], [[L.x0, L.z0], [L.x0, L.z1]]]) { const len = Math.hypot(b[0] - a[0], b[1] - a[1]); g.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], col, [{ aF: [0, 0, len, h] }, { aF: [len, 0, len, h] }, { aF: [len, h, len, h] }, { aF: [0, h, len, h] }]); }
  plain(0.9); g.box(cx, y0, cz, w + 0.3, 0.9, d + 0.3, '#8b8a84', { top: false });
  const longX = w > d; gable(cx, cz, longX ? w : d, longX ? d : w, y1, Math.min(w, d) * 0.14, longX ? 0 : Math.PI / 2, shade(col, 0.72), col, 0.5); solid(L.x0, L.z0, L.x1, L.z1, y0 - 1, y1 + 1);
  for (const s of o.doors ?? ['s']) { const len = sideLen(L, s), n = Math.max(1, Math.floor(len / 9)); for (let i = 0; i < n; i++) onSide(L, s, ((i + 0.5) / n) * len, y0, () => { plain(0.6, 0.3); g.box(0, 0, 0.06, 4.6, 4.3, 0.14, '#4b5558'); for (let k = 0; k < 7; k++) g.box(0, 0.2 + k * 0.58, 0.14, 4.3, 0.06, 0.03, '#69767a'); glow(5); g.box(0, 4.8, 0.3, 0.5, 0.16, 0.3, '#ffd9a0', { bottom: true }); }); }
  if (o.name) { const s = (o.doors ?? ['s'])[0]; shopSign(L, s, sideLen(L, s) / 2, y0 + h - 2.0, Math.min(16, sideLen(L, s) * 0.6), 1.6, o.name, 0.9); }
}

/* ------------------------------------------------------------------ block fillers */

/** Split the four street sides of a block into plots, corners included. */
function perimeter(b, deep, lo, hi, fn) {
  const L = lotOf(b), run = (a0, a1, make) => { let a = a0; const cuts = [a0]; while (a1 - a > hi) { a += r.range(lo, hi); if (a1 - a < lo * 0.8) a = a1 - lo; cuts.push(a); } cuts.push(a1); for (let i = 0; i < cuts.length - 1; i++) make(cuts[i], cuts[i + 1], i === 0, i === cuts.length - 2); };
  run(L.x0, L.x1, (a, c, f, l) => fn({ x0: a, x1: c, z0: L.z0, z1: L.z0 + deep }, 'n', ['n', ...(f ? ['w'] : []), ...(l ? ['e'] : [])]));
  run(L.x0, L.x1, (a, c, f, l) => fn({ x0: a, x1: c, z0: L.z1 - deep, z1: L.z1 }, 's', ['s', ...(f ? ['w'] : []), ...(l ? ['e'] : [])]));
  run(L.z0 + deep, L.z1 - deep, (a, c) => fn({ x0: L.x0, x1: L.x0 + deep, z0: a, z1: c }, 'w', ['w'])); run(L.z0 + deep, L.z1 - deep, (a, c) => fn({ x0: L.x1 - deep, x1: L.x1, z0: a, z1: c }, 'e', ['e']));
  return { x0: L.x0 + deep, x1: L.x1 - deep, z0: L.z0 + deep, z1: L.z1 - deep };
}
function ground(x0, z0, x1, z1, col, y = BASE + 0.02, rough = 0.95) { use((x0 + x1) / 2, (z0 + z1) / 2); plain(rough); g.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], col); }
function yardTrees(C, n, kinds = ['tree', 'flame']) { for (let i = 0; i < n; i++) place(r.pick(kinds), r.range(C.x0 + 3, C.x1 - 3), BASE, r.range(C.z0 + 3, C.z1 - 3), r.r() * TAU, r.range(0.8, 1.15)); }

const FILL = {
  row(b) { const C = perimeter(b, 12, 7.5, 12, rowHouse); ground(C.x0, C.z0, C.x1, C.z1, '#4c5f34'); yardTrees(C, 9); for (let i = 0; i < 8; i++) place('bush', r.range(C.x0 + 1, C.x1 - 1), BASE, r.range(C.z0 + 1, C.z1 - 1), 0, r.range(0.8, 1.3)); },
  mid(b) { const far = Math.hypot(b.cx - 90, b.cz - 130), C = perimeter(b, 20, 17, 27, (L, f, st) => midrise(L, Math.max(2, Math.round(r.range(3, 9) + clamp(5 - far / 60, 0, 5))), st)); ground(C.x0, C.z0, C.x1, C.z1, '#585a5b'); yardTrees(C, 3); for (let i = 0; i < 4; i++) place('dumpster', r.range(C.x0 + 3, C.x1 - 3), BASE, r.pick([C.z0 + 1.4, C.z1 - 1.4]), 0); },
  tower(b) {
    const L = lotOf(b, SW + 1); ground(L.x0, L.z0, L.x1, L.z1, '#a9a398', BASE + 0.015, 0.6); const w = L.x1 - L.x0, d = L.z1 - L.z0, near = 1 - clamp(Math.hypot(b.cx - 120, b.cz - 90) / 260), hh = () => r.range(58, 96) + near * r.range(20, 82), gap = 9, fx = r.range(0.44, 0.56), fz = r.range(0.44, 0.56);
    const lots = r.chance(0.5) ? [[0, 0, fx, fz], [fx, 0, 1, fz], [0, fz, fx, 1], [fx, fz, 1, 1]] : [[0, 0, 1, fz], [0, fz, fx, 1], [fx, fz, 1, 1]];
    lots.forEach(([a, c, e, f], i) => tower({ x0: L.x0 + a * w + (a ? gap / 2 : 0), z0: L.z0 + c * d + (c ? gap / 2 : 0), x1: L.x0 + e * w - (e < 1 ? gap / 2 : 0), z1: L.z0 + f * d - (f < 1 ? gap / 2 : 0) }, hh() * (i === 0 ? 1.12 : 0.9), { pad: b.i === 4 && b.j === 0 && i === 0, kind: b.i === 4 && b.j === 0 && i === 0 ? 'slab' : undefined }));
    if (b.i === 4 && b.j === 0) poi.helipad = { x: L.x0 + ((lots[0][2] * w - (lots[0][2] < 1 ? gap / 2 : 0)) / 2), z: L.z0 + (lots[0][3] * d - gap / 2) / 2 };
    for (let i = 0; i < 5; i++) place('planter', L.x0 + w * fx, BASE, L.z0 + d * (0.12 + i * 0.19), 0), place('bush', L.x0 + w * fx, BASE + 0.5, L.z0 + d * (0.12 + i * 0.19), i);
  },
  bank(b) {
    FILL.tower.call(null, { ...b, x0: b.x0 + 44 }); const L = { x0: b.x0 + SW + 6, x1: b.x0 + 44, z0: b.z0 + 20, z1: b.z1 - 20 }, [cx, cz] = mid(L); use(cx, cz); const stone = '#e3d9c3', H = 13;
    ground(b.x0 + SW, b.z0 + SW, b.x0 + 48, b.z1 - SW, '#b9b1a1', BASE + 0.015, 0.6); prism(rect(L.x0, L.z0, L.x1, L.z1), BASE, BASE + H, { w: 0, s: 3, n: 3, e: 0 }, { fh: 6.5, bw: 5, col: stone }); solid(L.x0, L.z0, L.x1, L.z1, BASE - 1, BASE + H);
    plain(0.8); g.box(cx, BASE + H, cz, L.x1 - L.x0 + 1.4, 1.1, L.z1 - L.z0 + 1.4, stone, { bottom: true }); for (let k = 0; k < 3; k++) g.box(L.x0 - 3.4 + k * 0.5, BASE + k * 0.12, cz, 6.6 - k, 0.12, L.z1 - L.z0 - 4, '#cfc4ab');
    for (let i = 0; i < 7; i++) { const z = lerp(L.z0 + 5, L.z1 - 5, i / 6); g.cyl(L.x0 - 3, BASE + 0.36, z, 0.72, 0.6, H - 2.6, 14, stone); g.box(L.x0 - 3, BASE + H - 2.3, z, 1.7, 0.5, 1.7, stone, { bottom: true }); addCollider({ x: L.x0 - 3, z, r: 0.75, y0: BASE, y1: BASE + H }); }
    g.box(L.x0 - 2, BASE + H - 1.8, cz, 5, 1.8, L.z1 - L.z0 - 3, stone, { bottom: true }); g.at(L.x0 - 2, BASE + H, cz, -Math.PI / 2); const hw = (L.z1 - L.z0) / 2 - 1.5; g.tri3([-hw, 0, 2.5], [hw, 0, 2.5], [0, 4.6, 2.5], stone); g.quad([hw, 0, 2.7], [hw, 0, -6], [0, 4.8, -6], [0, 4.8, 2.7], '#6f7f76'); g.quad([-hw, 0, -6], [-hw, 0, 2.7], [0, 4.8, 2.7], [0, 4.8, -6], '#6f7f76'); g.pop();
    plain(0.4, 0.6); g.box(L.x0 - 0.1, BASE + 0.36, cz, 0.3, 5.2, 4.6, '#6d5330'); addSign('CINDRA SAVINGS', L.x0 - 4.56, BASE + H - 1.45, cz, -Math.PI / 2, 13, 1.1, 0.8); poi.bank = { x: L.x0 - 6.2, z: cz, yaw: Math.PI / 2 }; poi.bankDoor = { x: L.x0 - 1.4, z: cz };
  },
  hospital(b) {
    const L = lotOf(b, 9); ground(b.x0 + SW, b.z0 + SW, b.x1 - SW, b.z1 - SW, '#8f9693', BASE + 0.015); const A = { x0: L.x0, x1: L.x1, z0: L.z0, z1: L.z0 + 30 }, B = { x0: L.x0 + 26, x1: L.x1 - 26, z0: L.z0 + 30, z1: L.z1 - 16 };
    for (const [Q, f] of [[A, 7], [B, 4]]) { const [cx, cz] = mid(Q); use(cx, cz); const y1 = BASE + 4.6 + f * 3.8; prism(rect(Q.x0, Q.z0, Q.x1, Q.z1), BASE, y1, 2, { fh: 3.8, bw: 4, col: '#e6ebea' }); parapet(Q.x0, Q.z0, Q.x1, Q.z1, y1, 1, '#f7faf9'); clutter(Q.x0, Q.z0, Q.x1, Q.z1, y1, 0.7); solid(Q.x0, Q.z0, Q.x1, Q.z1, BASE - 1, y1); plain(); g.box(cx, BASE + 4.3, cz, Q.x1 - Q.x0 + 0.4, 0.5, Q.z1 - Q.z0 + 0.4, '#1f7f9d'); }
    const [cx] = mid(B); shopSign(B, 's', (B.x1 - B.x0) / 2, BASE + 9.4, 16, 2.4, 'ST. ELMO HOSPITAL', 2); use(cx, B.z1); plain(0.7); g.box(cx, BASE + 3.8, B.z1 + 4, 16, 0.4, 8, '#f7faf9', { bottom: true }); for (const x of [-7, 7]) { g.cyl(cx + x, BASE, B.z1 + 7.2, 0.2, 0.2, 3.8, 8, '#f7faf9'); } glow(4); g.box(cx, BASE + 3.76, B.z1 + 4, 14, 0.05, 6.4, '#dff4ff', { bottom: true });
    poi.hospital = { x: cx, z: B.z1 + 9, yaw: 0 }; place('lampH', L.x0 + 14, BASE, B.z1 + 11, Math.PI / 2); lamps.push({ x: cx, z: B.z1 + 5, y: CITY_Y, r: 16, c: [0.8, 0.95, 1], k: 0.9 }); for (let i = 0; i < 5; i++) place('palm2', L.x0 + 8 + i * 4, BASE, L.z1 - 4, i), parking.push({ x: L.x1 - 6 - i * 3.6, z: L.z1 - 6, yaw: 0, kind: i < 2 ? 'medic' : 'any' });
  },
  police(b) {
    const L = lotOf(b, 7); ground(b.x0 + SW, b.z0 + SW, b.x1 - SW, b.z1 - SW, '#7f8588', BASE + 0.015); const Q = { x0: L.x0 + 12, x1: L.x1 - 12, z0: L.z0, z1: L.z0 + 38 }, [cx, cz] = mid(Q); use(cx, cz); const y1 = BASE + 5 + 6 * 3.8;
    prism(rect(Q.x0, Q.z0, Q.x1, Q.z1), BASE, BASE + 5, 0, { col: '#8f9ba3', cap: false }); prism(rect(Q.x0 - 2, Q.z0 - 1, Q.x1 + 2, Q.z1 + 3), BASE + 5, y1, 2, { fh: 3.8, bw: 4, col: '#d3dade' }); plain(); g.box(cx, BASE + 4.8, cz + 1, Q.x1 - Q.x0 + 4.2, 0.24, 42.2, '#1d3f8a', { bottom: true }); parapet(Q.x0 - 2, Q.z0 - 1, Q.x1 + 2, Q.z1 + 3, y1, 1.2, '#eef2f4'); clutter(Q.x0, Q.z0, Q.x1, Q.z1, y1); solid(Q.x0, Q.z0, Q.x1, Q.z1, BASE - 1, y1); solid(Q.x0 - 2, Q.z0 - 1, Q.x1 + 2, Q.z1 + 3, BASE + 5, y1, { quiet: 1 });
    glass(); g.box(cx, BASE, Q.z1 + 0.05, 12, 4.4, 0.2, '#6d8b96'); shopSign({ ...Q, z1: Q.z1 + 3 }, 's', (Q.x1 - Q.x0) / 2, BASE + 6.2, 17, 2.4, 'CONSTABULARY', 2.2); poi.police = { x: cx, z: Q.z1 + 7, yaw: 0 }; place('lampH', cx - 23, BASE, Q.z1 + 15, Math.PI / 2); place('lampH', cx + 23, BASE, Q.z1 + 15, -Math.PI / 2); lamps.push({ x: cx, z: Q.z1 + 6, y: CITY_Y, r: 19, c: [0.72, 0.85, 1], k: 1.1 });
    for (let i = 0; i < 6; i++) parking.push({ x: cx - 15 + i * 6, z: L.z1 - 7, yaw: Math.PI, kind: 'police' }); for (const x of [Q.x0 - 6, Q.x1 + 6]) { use(x, Q.z1); plain(0.5, 0.5); g.cyl(x, BASE, Q.z1, 0.1, 0.05, 11, 6, '#d8dee0'); g.box(x + 1.1, BASE + 9.4, Q.z1, 2.2, 1.3, 0.04, '#1d3f8a'); }
  },
  park(b) {
    const L = lotOf(b, SW); ground(L.x0, L.z0, L.x1, L.z1, '#4f7a32', BASE + 0.02); const [cx, cz] = mid(L), path = '#cbb68f';
    const strip = (ax, az, bx, bz, w) => { use((ax + bx) / 2, (az + bz) / 2); plain(0.95); const l = Math.hypot(bx - ax, bz - az), nx = (-(bz - az) / l) * w * 0.5, nz = ((bx - ax) / l) * w * 0.5; g.quad([ax + nx, BASE + 0.05, az + nz], [bx + nx, BASE + 0.05, bz + nz], [bx - nx, BASE + 0.05, bz - nz], [ax - nx, BASE + 0.05, az - nz], path); };
    for (const [x, z] of [[L.x0, L.z0], [L.x1, L.z0], [L.x0, L.z1], [L.x1, L.z1], [L.x0, cz], [L.x1, cz], [cx, L.z0], [cx, L.z1]]) strip(x, z, cx, cz, 4);
    use(cx, cz); plain(0.7); g.cyl(cx, BASE, cz, 15, 15, 0.06, 32, path); g.cyl(cx, BASE, cz, 7.2, 7, 0.7, 28, '#d8cfbb'); g.set('aS', 0, 0, 0.05, 0.6); g.cyl(cx, BASE + 0.71, cz, 6.4, 6.4, 0.02, 28, '#2f7f86'); plain(0.7); g.cyl(cx, BASE, cz, 1.6, 1.0, 1.7, 14, '#c9bda6'); g.cyl(cx, BASE + 1.7, cz, 2.6, 2.9, 0.3, 16, '#d8cfbb'); g.cyl(cx, BASE + 2, cz, 0.5, 0.3, 1.8, 10, '#c9bda6');
    // bronze heron on the fountain
    plain(0.35, 0.8); g.sphere(cx, BASE + 4.7, cz, 0.45, 0.4, 0.9, 10, 7, '#6f7f5c'); g.bar([cx - 0.12, BASE + 3.8, cz], [cx - 0.12, BASE + 4.5, cz], 0.04, 5, '#6f7f5c'); g.bar([cx + 0.12, BASE + 3.8, cz], [cx + 0.12, BASE + 4.5, cz], 0.04, 5, '#6f7f5c'); g.bar([cx, BASE + 4.9, cz + 0.7], [cx, BASE + 6.1, cz + 1.0], 0.09, 6, '#6f7f5c'); g.bar([cx, BASE + 6.1, cz + 1.0], [cx, BASE + 5.95, cz + 1.9], 0.07, 6, '#6f7f5c', { r1: 0.01 });
    addCollider({ x: cx, z: cz, r: 7.2, y0: BASE - 1, y1: BASE + 0.7 }); addCollider({ x: cx, z: cz, r: 2.4, y0: BASE, y1: BASE + 4 }); poi.fountain = { x: cx, z: cz };
    // bandstand
    const bx = cx + 24, bz = cz + 56; use(bx, bz); plain(0.8); g.cyl(bx, BASE, bz, 6, 6, 0.7, 8, '#d8cfbb'); for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; g.cyl(bx + Math.sin(a) * 5.4, BASE + 0.7, bz + Math.cos(a) * 5.4, 0.12, 0.12, 3.6, 8, '#fffaf0'); } g.cyl(bx, BASE + 4.3, bz, 6.4, 0.4, 2.5, 8, '#1f8a86'); for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU, R = 5.75 - 0.42 * Math.abs(Math.sin(a * 4)); g.set('aS', 30, 6, 0, 0); g.sphere(bx + Math.sin(a) * R, BASE + 4.16, bz + Math.cos(a) * R, 0.1, 0.12, 0.1, 7, 5, ['#ffd166', '#66f0e0', '#ff6f91', '#c79bff'][i % 4]); } g.sphere(bx, BASE + 4.0, bz, 0.3, 0.34, 0.3, 10, 7, '#ffc36a'); plain(0.8); lamps.push({ x: bx, z: bz, y: BASE + 0.7, r: 17, c: [1, 0.84, 0.58], k: 0.95 }); addCollider({ x: bx, z: bz, r: 6, y0: BASE - 1, y1: BASE + 0.7 }); poi.bandstand = { x: bx, z: bz };
    const lane = (x, z) => { for (const [ax, az] of [[L.x0, L.z0], [L.x1, L.z0], [L.x0, L.z1], [L.x1, L.z1], [L.x0, cz], [L.x1, cz], [cx, L.z0], [cx, L.z1]]) { const dx = cx - ax, dz = cz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)); if (Math.hypot(x - ax - dx * t, z - az - dz * t) < 3.4) return true; } return Math.hypot(x - cx, z - cz) < 17 || Math.hypot(x - bx, z - bz) < 9; };
    for (let i = 0; i < 150; i++) { const x = r.range(L.x0 + 2, L.x1 - 2), z = r.range(L.z0 + 2, L.z1 - 2); if (lane(x, z)) continue; if (i < 64) place(r.pick(['tree', 'tree', 'flame', 'palm']), x, BASE, z, r.r() * TAU, r.range(0.9, 1.3)); else place(r.pick(['bush', 'fern']), x, BASE, z, r.r() * TAU, r.range(0.8, 1.5)); }
    for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; if (i % 2) place('bench', cx + Math.sin(a) * 11.5, BASE, cz + Math.cos(a) * 11.5, a + Math.PI); else place('lampB', cx + Math.sin(a) * 13.5, BASE, cz + Math.cos(a) * 13.5, 0); } for (const z of [L.z0 + 24, L.z0 + 52, L.z1 - 24, L.z1 - 52]) for (const s of [-3.2, 3.2]) place('lampB', cx + s, BASE, z, 0);
  },
  market(b) {
    const C = perimeter(b, 17, 14, 22, (L, f, st) => midrise(L, r.int(2, 5), st)); ground(C.x0, C.z0, C.x1, C.z1, '#a58f74', BASE + 0.02); const [cx, cz] = mid(C);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) { const x = C.x0 + 9 + i * ((C.x1 - C.x0 - 18) / 3), z = C.z0 + 9 + j * ((C.z1 - C.z0 - 18) / 2), c = r.pick(PASTEL); use(x, z); plain(0.9); for (const [a, e] of [[-1.7, -1.1], [1.7, -1.1], [-1.7, 1.1], [1.7, 1.1]]) g.box(x + a, BASE, z + e, 0.08, 2.4, 0.08, '#7a6a58'); g.box(x, BASE, z, 3.2, 0.9, 1.2, '#8a673a'); for (let k = 0; k < 6; k++) g.box(x - 1.3 + k * 0.52, BASE + 0.9, z, 0.44, 0.2, 1.0, r.pick(['#d8402a', '#e2a63b', '#5f8f35', '#c94f5a', '#efe6d0'])); for (let k = 0; k < 6; k++) { const a = -2 + k * 0.67, q = k % 2 ? '#f2ede2' : c; g.quad([x + a, BASE + 2.35, z + 1.6], [x + a + 0.67, BASE + 2.35, z + 1.6], [x + a + 0.67, BASE + 2.95, z], [x + a, BASE + 2.95, z], q); g.quad([x + a + 0.67, BASE + 2.35, z - 1.6], [x + a, BASE + 2.35, z - 1.6], [x + a, BASE + 2.95, z], [x + a + 0.67, BASE + 2.95, z], q); } addBox(x, z, 3.4, 1.5, BASE - 1, BASE + 1.0); }
    const L = { x0: b.x0 + SW, x1: b.x1 - SW, z0: b.z0 + SW, z1: b.z1 - SW }, s = sideAt(L, 'n', 20, 3.4); shopSign(L, 'n', 20, BASE + 4.7, 9, 1.5, 'MAGMA NOODLE', 3); poi.food = { x: s[0], z: s[1], yaw: 0 };
  },
  paint(b) {
    const L = lotOf(b), Q = { x0: L.x0, x1: L.x0 + 40, z0: L.z0, z1: L.z0 + 20 }; const C = perimeter({ ...b, x0: b.x0 + 46 }, 17, 15, 24, (l, f, st) => midrise(l, r.int(2, 5), st.filter((s) => s !== 'w' || true)));
    ground(L.x0, L.z0, L.x0 + 44, L.z1, '#5c5f60'); ground(C.x0, C.z0, C.x1, C.z1, '#585a5b'); use(Q.x0 + 20, Q.z0 + 10); const y1 = BASE + 6.4, W = '#e9e2d0'; // workshop with one open bay facing south
    plain(0.8); const bay = Q.x0 + 12, bw = 6.4; g.box((Q.x0 + bay - bw / 2) / 2, BASE, Q.z1 - 0.2, bay - bw / 2 - Q.x0, 6.4, 0.4, W); g.box((bay + bw / 2 + Q.x1) / 2, BASE, Q.z1 - 0.2, Q.x1 - bay - bw / 2, 6.4, 0.4, W); g.box(bay, BASE + 4.6, Q.z1 - 0.2, bw, 1.8, 0.4, W, { bottom: true });
    g.box(Q.x0 + 0.2, BASE, Q.z0 + 10, 0.4, 6.4, 20, W); g.box(Q.x1 - 0.2, BASE, Q.z0 + 10, 0.4, 6.4, 20, W); g.box(Q.x0 + 20, BASE, Q.z0 + 0.2, 40, 6.4, 0.4, W); g.box(Q.x0 + 20, y1, Q.z0 + 10, 41, 0.5, 21, '#117f86', { bottom: true }); g.box(bay + bw / 2 + 2.4, BASE, Q.z0 + 10, 0.4, 6.4, 19, W); glow(5); for (const k of [4, 10, 16]) g.box(bay, BASE + 6.2, Q.z0 + k, 4, 0.12, 0.3, '#dff4ff', { bottom: true });
    addBox((Q.x0 + bay - bw / 2) / 2, Q.z1 - 0.2, bay - bw / 2 - Q.x0, 0.4, BASE - 1, y1); addBox((bay + bw / 2 + Q.x1) / 2, Q.z1 - 0.2, Q.x1 - bay - bw / 2, 0.4, BASE - 1, y1); addBox(Q.x0 + 0.2, Q.z0 + 10, 0.4, 20, BASE - 1, y1); addBox(bay + bw / 2 + 2.4, Q.z0 + 10, 0.4, 20, BASE - 1, y1); addBox(Q.x1 - 0.2, Q.z0 + 10, 0.4, 20, BASE - 1, y1); addBox(Q.x0 + 20, Q.z0 + 0.2, 40, 0.4, BASE - 1, y1); addBox(Q.x0 + 20, Q.z0 + 10, 40, 20, y1, y1 + 0.5); footprints.push([Q.x0 + 20, Q.z0 + 10, 40, 20, 0, 6.4]);
    shopSign({ ...Q, z1: Q.z1 + 0.1 }, 's', 24, BASE + 4.0, 14, 2.0, 'SECOND COAT', 2.6); lamps.push({ x: bay, z: Q.z0 + 10, y: CITY_Y, r: 13, c: [0.85, 0.95, 1], k: 1.1 }); poi.paint = { x: bay, z: Q.z0 + 10, yaw: Math.PI }; for (let i = 0; i < 4; i++) parking.push({ x: L.x0 + 8 + i * 8, z: L.z1 - 5, yaw: 0, kind: 'any' }); for (let i = 0; i < 5; i++) place('tyres', Q.x0 + 26 + i * 1.1, BASE, Q.z1 + 1, i);
  },
  guns(b) { const C = perimeter(b, 18, 17, 26, (L, f, st) => midrise(L, r.int(2, 5), st)); ground(C.x0, C.z0, C.x1, C.z1, '#585a5b'); const L = lotOf(b), s = sideAt(L, 'w', 24, 3.4); shopSign(L, 'w', 24, BASE + 4.7, 9, 1.5, 'BOOM & BAIT', 3); poi.guns = { x: s[0], z: s[1], yaw: Math.PI / 2 }; const t = sideAt(L, 'n', 30, 3.4); shopSign(L, 'n', 30, BASE + 4.7, 9, 1.5, 'THREAD COUNT', 2.6); poi.clothes = { x: t[0], z: t[1], yaw: 0 }; },
  ware(b) { const L = lotOf(b), d = (L.z1 - L.z0 - 16) / 2; ground(L.x0, L.z0, L.x1, L.z1, '#696b69'); warehouse({ x0: L.x0, x1: L.x1 - 30, z0: L.z0, z1: L.z0 + d }, 9, { doors: ['s'], name: 'GANTRY COLD STORE' }); warehouse({ x0: L.x0 + 14, x1: L.x1, z0: L.z1 - d, z1: L.z1 }, 8, { doors: ['n'], name: 'EEL & SONS' }); for (let i = 0; i < 9; i++) place(r.pick(['crate', 'pallet', 'barrel', 'crate']), r.range(L.x1 - 26, L.x1 - 3), BASE, r.range(L.z0 + 4, L.z0 + d - 3), r.r() * 3); for (let i = 0; i < 3; i++) parking.push({ x: L.x1 - 22 + i * 7, z: L.z0 + d + 4, yaw: Math.PI / 2, kind: 'work' }); },
  hotel(b) {
    const L = lotOf(b), names = [['PELICAN COURT', 'LOW TIDE INN'], ['SEA GLASS', 'CORMORANT'], ['THE TRADE WIND', 'PALM COURT'], ['HOTEL AMARANTA'], ['THE CALDERA', 'SEA GLASS']][b.i], w = L.x1 - L.x0, n = names.length; ground(L.x0, L.z0, L.x1, L.z1, '#b7a78c', BASE + 0.015);
    names.forEach((nm, i) => hotel({ x0: L.x0 + (i * w) / n + (i ? 5 : 0), x1: L.x0 + ((i + 1) * w) / n - (i < n - 1 ? 5 : 0), z0: L.z1 - 34, z1: L.z1 - 8 }, n === 1 ? 13 : r.int(5, 10), nm)); // pool court behind, small shops on the north street
    const pz = (L.z0 + L.z1) / 2 - 6; use(b.cx, pz); plain(0.6); g.box(b.cx, BASE, pz, 30, 0.12, 14, '#efe6d0'); g.set('aS', 0, 0.05, 0.05, 0.3); g.box(b.cx, BASE + 0.12, pz, 25, 0.03, 9, '#2fb6c0'); for (let i = 0; i < 6; i++) place(i % 2 ? 'palm' : 'palm2', b.cx - 20 + i * 8, BASE, pz + (i % 2 ? 9 : -9), i * 1.7); for (let i = 0; i < 4; i++) place('parasol', b.cx - 11 + i * 7.4, BASE, pz + 6.6, 0);
    let x = L.x0; while (x < L.x1 - 9) { const e = Math.min(L.x1, x + r.range(12, 18)); midrise({ x0: x, x1: L.x1 - e < 9 ? L.x1 : e, z0: L.z0, z1: L.z0 + 15 }, r.int(1, 3), ['n', ...(x === L.x0 ? ['w'] : []), ...(L.x1 - e < 9 ? ['e'] : [])]); x = L.x1 - e < 9 ? L.x1 : e; } for (let i = 0; i < 9; i++) place('palm', L.x0 + 4 + (i * (w - 8)) / 8, BASE, L.z1 - 3, i * 2.1, r.range(0.9, 1.15));
  },
  carpark(b) {
    const L = lotOf(b, 14), x0 = L.x0, x1 = L.x1, z0 = L.z0, z1 = L.z1, h = 3.3, lv = 5, rx = x0 + 9, col = '#b9b4aa', [cx, cz] = mid(L); ground(b.x0 + SW, b.z0 + SW, b.x1 - SW, b.z1 - SW, '#565859', BASE + 0.015); footprints.push([cx, cz, x1 - x0, z1 - z0, 0, 16]); const ra = z0 + 13, rb = z1 - 13;
    for (let k = 1; k < lv; k++) { const y = BASE + k * h, slab = (a, c, e, f) => { use((a + e) / 2, (c + f) / 2); plain(0.9); g.box((a + e) / 2, y - 0.3, (c + f) / 2, e - a, 0.3, f - c, col, { bottom: true, topCol: '#77797a' }); addBox((a + e) / 2, (c + f) / 2, e - a, f - c, y - 0.3, y); }; slab(rx, z0, x1, z1); slab(x0, z0, rx, ra); slab(x0, rb, rx, z1);
      use(x0, cz); plain(0.8); const T = '#e8e0cf'; for (const [px, pz, w, d] of [[cx, z0 + 0.15, x1 - x0, 0.3], [cx, z1 - 0.15, x1 - x0, 0.3], [x1 - 0.15, cz, 0.3, z1 - z0], [x0 + 0.15, cz, 0.3, z1 - z0]]) { g.box(px, y - 0.5, pz, w, 1.5, d, T, { bottom: true }); addBox(px, pz, w, d, y - 0.5, y + 1.0); } glow(3.5); for (let i = 0; i < 5; i++) g.box(rx + 8 + i * 11, y - 0.36, cz, 2.6, 0.08, 0.24, '#e6f2ff', { bottom: true }); }
    for (let k = 0; k < lv - 1; k++) { const y0 = BASE + k * h, y1 = y0 + h, xm = (x0 + rx) / 2, w = rx - x0 - 0.6; use(xm, cz); plain(0.9); g.quad([xm - w / 2, y1, rb], [xm + w / 2, y1, rb], [xm + w / 2, y0, ra], [xm - w / 2, y0, ra], '#6b6d6e'); g.quad([xm + w / 2, y1 - 0.3, rb], [xm - w / 2, y1 - 0.3, rb], [xm - w / 2, y0 - 0.3, ra], [xm + w / 2, y0 - 0.3, ra], '#4b4d4e'); addCollider({ x: xm, z: (ra + rb) / 2, hx: w / 2, hz: (rb - ra) / 2 + 0.1, y0, y1, ya: y0, yb: y1, thick: 0.3 }); }
    for (let i = 0; i <= 5; i++) for (let j = 0; j <= 4; j++) { const x = lerp(rx, x1 - 0.5, i / 5), z = lerp(z0 + 0.5, z1 - 0.5, j / 4); use(x, z); plain(0.9); g.box(x, BASE, z, 0.5, h * (lv - 1), 0.5, '#a39e94', { top: false }); addBox(x, z, 0.5, 0.5, BASE - 1, BASE + h * (lv - 1) - 0.3); }
    shopSign({ x0, x1, z0, z1 }, 's', (x1 - x0) / 2, BASE + 2 * h - 0.3, 12, 1.4, 'PARKING', 2.4); shopSign({ x0, x1, z0, z1 }, 'n', (x1 - x0) / 2, BASE + 2 * h - 0.3, 12, 1.4, 'PARKING', 2.4); poi.carpark = { x: cx + 6, z: cz, y: BASE + 4 * h };
    for (let i = 0; i < 7; i++) { parking.push({ x: rx + 7 + i * 8, z: z0 + 5, yaw: 0, kind: 'any' }); if (i % 2) parking.push({ x: rx + 7 + i * 8, z: z1 - 5, yaw: Math.PI, kind: i === 3 ? 'fast' : 'any', y: BASE + h * 2 }); } use(cx, cz); plain(0.8); // rooftop launch ramp
    const px = x1 - 16; g.quad([px - 4, BASE + 4 * h + 2.6, z1 - 3], [px + 4, BASE + 4 * h + 2.6, z1 - 3], [px + 4, BASE + 4 * h, z1 - 15], [px - 4, BASE + 4 * h, z1 - 15], '#e0a526'); g.box(px, BASE + 4 * h, z1 - 3.1, 8, 2.6, 0.2, '#3b4348'); for (const s of [-4, 4]) g.tri3(...(s > 0 ? [[px + s, BASE + 4 * h, z1 - 3], [px + s, BASE + 4 * h, z1 - 15], [px + s, BASE + 4 * h + 2.6, z1 - 3]] : [[px + s, BASE + 4 * h, z1 - 15], [px + s, BASE + 4 * h, z1 - 3], [px + s, BASE + 4 * h + 2.6, z1 - 3]]), '#3b4348'); addCollider({ x: px, z: z1 - 9, hx: 4, hz: 6, y0: BASE + 4 * h, y1: BASE + 4 * h + 2.6, ya: BASE + 4 * h, yb: BASE + 4 * h + 2.6 }); poi.roofJump = { x: px, z: z1 - 6 };
  },
  yard(b) {
    const L = lotOf(b, 2.2); ground(L.x0, L.z0, L.x1, L.z1, '#8a7c69', BASE + 0.02); const A = { x0: L.x0 + 22, x1: L.x0 + 66, z0: L.z0 + 4, z1: L.z0 + 20 }, O = { x0: A.x1, x1: A.x1 + 20, z0: L.z0 + 4, z1: L.z0 + 24 };
    use((A.x0 + A.x1) / 2, A.z0 + 8); const y1 = BASE + 6; metalSheet(); g.box((A.x0 + A.x1) / 2, BASE, A.z0 + 8, A.x1 - A.x0, 6, 16, '#d9a63a', { ex: { aF: [0, 0, 44, 6] } }); solid(A.x0, A.z0, A.x1, A.z1, BASE - 1, y1); gable((A.x0 + A.x1) / 2, A.z0 + 8, A.x1 - A.x0, 16, y1, 2.2, 0, '#3f4a4e', '#d9a63a');
    for (let i = 0; i < 3; i++) onSide(A, 's', 8 + i * 14, BASE, () => { plain(0.6, 0.2); g.box(0, 0, 0.05, 6, 4.6, 0.16, '#efe6d0'); for (let k = 0; k < 8; k++) g.box(0, 0.25 + k * 0.55, 0.15, 5.7, 0.05, 0.03, '#b9ac90'); glow(6); g.box(0, 5.1, 0.35, 0.6, 0.18, 0.35, '#ffd9a0', { bottom: true }); });
    prism(rect(O.x0, O.z0, O.x1, O.z1), BASE, BASE + 7, { s: 7, e: 7, n: 7, w: 0 }, { fh: 3.4, bw: 3.2, col: '#c9785a' }); hip((O.x0 + O.x1) / 2, (O.z0 + O.z1) / 2, 20, 20, BASE + 7, 3, 0, '#4a5258'); solid(O.x0, O.z0, O.x1, O.z1, BASE - 1, BASE + 8);
    onSide(O, 's', 6, BASE, () => { plain(0.7); g.box(0, 0, 0.05, 1.2, 2.3, 0.1, '#24464a'); g.box(0, 2.6, 0.9, 3, 0.14, 1.8, '#3f4a4e', { bottom: true }); glow(5); g.box(0, 2.5, 0.4, 0.3, 0.12, 0.3, '#ffd9a0', { bottom: true }); });
    { const [x, z, yaw] = sideAt(A, 's', 22, 0.2); addSign('QUILL & SONS', x, y1 - 0.4, z + 0.6, yaw, 17, 2.4, 2.2); addSign('TOWING', x, y1 + 2.2, z + 0.6, yaw, 9, 1.7, 2.6); g.at(x, y1, z + 0.4, yaw); plain(0.5, 0.4); g.box(0, -0.5, 0, 17.3, 2.6, 0.14, '#1a1c1e', { bottom: true }); g.box(0, 2.1, 0, 9.3, 1.9, 0.14, '#1a1c1e', { bottom: true }); g.pop(); }
    lamps.push({ x: (A.x0 + A.x1) / 2, z: A.z1 + 6, y: CITY_Y, r: 20, c: [1, 0.72, 0.4], k: 0.9 });
    // chain fence with a gate on Ferrier Street
    const fence = (ax, az, bx, bz) => { const l = Math.hypot(bx - ax, bz - az), yaw = Math.atan2(bx - ax, bz - az); use((ax + bx) / 2, (az + bz) / 2); g.at((ax + bx) / 2, BASE, (az + bz) / 2, yaw); metalSheet(); g.box(0, 0, 0, 0.08, 2.3, l, '#5f7f7c', { ex: { aF: [0, 0, l, 2.3] } }); g.quad([0.05, 0, -l / 2], [0.05, 0, l / 2], [0.05, 2.3, l / 2], [0.05, 2.3, -l / 2], '#5f7f7c', [{ aF: [0, 0, l, 2] }, { aF: [l, 0, l, 2] }, { aF: [l, 2, l, 2] }, { aF: [0, 2, l, 2] }], [1, 0, 0]); plain(0.5, 0.5); for (let k = 0; k <= l; k += 4) g.box(0, 0, -l / 2 + k, 0.14, 2.6, 0.14, '#3b4348'); g.pop(); addBox((ax + bx) / 2, (az + bz) / 2, 0.24, l, BASE - 1, BASE + 2.4, yaw, { see: false }); };
    const gz = L.z0 + 46; fence(L.x0, L.z0, L.x0, gz - 7); fence(L.x0, gz + 7, L.x0, L.z1); fence(L.x0, L.z1, L.x1, L.z1); fence(L.x1, L.z1, L.x1, L.z0); fence(L.x0, L.z0, A.x0, L.z0); fence(O.x1, L.z0, L.x1, L.z0); plain(0.5, 0.4); use(L.x0, gz); plain(0.5, 0.4); for (const s of [-7, 7]) g.box(L.x0, BASE, gz + s, 0.4, 5.4, 0.4, '#1a1c1e'); g.box(L.x0, BASE + 5.4, gz, 0.3, 0.3, 14.4, '#1a1c1e', { bottom: true }); addSign('QUILL & SONS', L.x0 - 0.2, BASE + 5.0, gz, -Math.PI / 2, 9, 1.3, 2.2);
    for (let i = 0; i < 15; i++) { const s = i < 9, x = s ? L.x0 + 16 + i * 8.6 : L.x1 - 6, z = s ? L.z1 - 5 : L.z0 + 34 + (i - 9) * 7.4, n = r.int(1, 4); use(x, z); for (let k = 0; k < n; k++) wreck(x + r.range(-0.3, 0.3), BASE + k * 1.12, z + r.range(-0.3, 0.3), (s ? Math.PI / 2 : 0) + r.range(-0.12, 0.12)); addBox(x, z, s ? 4.6 : 2.1, s ? 2.1 : 4.6, BASE - 1, BASE + n * 1.12); }
    { // the scrap crane, with somebody's car on the magnet
      const keep = r; r = new Rng(77); const x = L.x0 + 24, z = L.z0 + 74, tx = x + 13, tz = z - 5; use(x, z); plain(0.7, 0.3); for (const s of [-1.7, 1.7]) { g.box(x + s, BASE, z, 1.0, 1.1, 5.4, '#1d2022'); addBox(x + s, z, 1.0, 5.4, BASE - 1, BASE + 1.1); } plain(0.5, 0.3); g.cyl(x, BASE + 1.0, z, 1.3, 1.3, 0.5, 14, '#2b2f31'); g.box(x - 0.6, BASE + 1.5, z + 0.3, 4.6, 2.0, 3.4, '#e0a526', { bottom: true }); g.box(x + 0.9, BASE + 3.5, z - 0.7, 1.6, 1.5, 1.4, '#e0a526'); g.box(x + 1.2, BASE + 3.75, z - 0.7, 1.12, 1.0, 1.44, '#1b2a30'); addBox(x - 0.4, z, 5, 4, BASE - 1, BASE + 4.4);
      const A0 = [x + 1.6, BASE + 3.0, z - 0.6], T = [tx, BASE + 14, tz]; for (const [oy, oz] of [[0, -0.5], [0, 0.5], [0.8, 0]]) g.beam([A0[0], A0[1] + oy, A0[2] + oz], [T[0], T[1] + oy * 0.4, T[2] + oz * 0.4], 0.16, 0.16, '#e0a526'); for (let i = 0; i < 9; i++) { const a = i / 9, b = (i + 0.5) / 9, q = (t, oy, oz) => [lerp(A0[0], T[0], t), lerp(A0[1], T[1], t) + oy * lerp(1, 0.4, t), lerp(A0[2], T[2], t) + oz * lerp(1, 0.4, t)]; g.beam(q(a, 0, -0.5), q(b, 0.8, 0), 0.07, 0.07, '#c98f1c'); g.beam(q(a, 0, 0.5), q(b, 0.8, 0), 0.07, 0.07, '#c98f1c'); g.beam(q(a, 0, -0.5), q(b, 0, 0.5), 0.07, 0.07, '#c98f1c'); } g.bar([x - 1.6, BASE + 5.6, z + 0.2], [T[0], T[1] + 0.3, T[2]], 0.05, 5, '#22282b'); g.beam([x - 0.6, BASE + 3.4, z + 0.2], [x - 1.6, BASE + 5.7, z + 0.2], 0.2, 0.2, '#c98f1c');
      g.bar([tx, BASE + 14, tz], [tx, BASE + 6.6, tz], 0.05, 5, '#22282b'); g.cyl(tx, BASE + 6.1, tz, 1.1, 0.9, 0.5, 16, '#2b2f31'); wreck(tx, BASE + 5.0, tz, 0.7); for (const [dx, dz, n, q] of [[-14, 3, 3, 0.1], [-11.4, 3.4, 2, 0], [-12.6, -5, 1, 1.3], [7, 8, 2, 1.5], [13, 9, 3, 1.62], [22, 8, 1, 1.4]]) { use(x + dx, z + dz); for (let k = 0; k < n; k++) wreck(x + dx + r.range(-0.2, 0.2), BASE + k * 1.12, z + dz + r.range(-0.2, 0.2), q + r.range(-0.1, 0.1)); addBox(x + dx, z + dz, 1.9, 4.4, BASE - 1, BASE + n * 1.12, q); }
      for (let i = 0; i < 9; i++) place(r.pick(['tyres', 'barrel', 'tyres', 'crate', 'pallet']), x + r.range(-15, 26), BASE, z + r.range(10, 15), r.r() * 3); for (let i = 0; i < 6; i++) { use(A.x0 + 6, A.z1 + 1); plain(0.95); const bx = A.x0 + 4 + i * 7; g.quad([bx, BASE + 0.03, A.z1 + 7], [bx + 0.16, BASE + 0.03, A.z1 + 7], [bx + 0.16, BASE + 0.03, A.z1 + 1.4], [bx, BASE + 0.03, A.z1 + 1.4], '#cfc4ad'); } r = keep;
    }
    for (const [t, dx, dz] of [['tyres', 8, 6], ['tyres', 9.2, 6.6], ['barrel', 6, 10], ['crate', 7, 24], ['crate', 8.4, 24.4], ['pallet', 12, 25], ['tyres', 84, 8]]) place(t, L.x0 + dx, BASE, L.z0 + dz, dx);
    place('lampH', L.x0 + 3, BASE, gz - 10, Math.PI / 2); place('lampH', L.x0 + 52, BASE, L.z1 - 9, Math.PI); place('lampH', L.x1 - 10, BASE, L.z0 + 27, -Math.PI / 2); // floodlights
    lamps.push({ x: L.x0 + 36, z: L.z0 + 46, y: CITY_Y, r: 44, c: [0.86, 0.9, 1], k: 0.55 }, { x: L.x0 + 74, z: L.z0 + 48, y: CITY_Y, r: 34, c: [1, 0.86, 0.66], k: 0.5 });
    poi.yard = { x: O.x0 + 6, z: O.z1 + 3.2, yaw: 0 }; poi.yardLot = { x: L.x0 + 36, z: L.z0 + 44, yaw: -Math.PI / 2 }; poi.yardGate = { x: L.x0 - 6, z: gz }; poi.save = { x: O.x0 + 14, z: O.z1 + 3 };
  },
  docks(b) {
    const L = lotOf(b, 3); ground(L.x0, L.z0, L.x1, L.z1, '#6f716f', BASE + 0.015); const COL = ['#b5432e', '#2f7f86', '#d9a63a', '#3d5f8a', '#8a8f8c', '#5f7f4a', '#7a3b5a', '#cfc6b2'];
    warehouse({ x0: L.x0 + 2, x1: L.x0 + 26, z0: L.z0 + 6, z1: L.z0 + 62 }, 9, { doors: ['e'], name: 'KANE SHIPPING' });
    const box = (x, y, z, yaw, c) => { use(x, z); g.at(x, y, z, yaw); metalSheet(); const w = 2.44, h = 2.6, l = 12.2; for (const [a, e, len] of [[[-w / 2, l / 2], [w / 2, l / 2], w], [[w / 2, l / 2], [w / 2, -l / 2], l], [[w / 2, -l / 2], [-w / 2, -l / 2], w], [[-w / 2, -l / 2], [-w / 2, l / 2], l]]) g.quad([a[0], 0, a[1]], [e[0], 0, e[1]], [e[0], h, e[1]], [a[0], h, a[1]], c, [{ aF: [0, 0, len, h] }, { aF: [len, 0, len, h] }, { aF: [len, h, len, h] }, { aF: [0, h, len, h] }]); plain(0.6, 0.3); g.quad([-w / 2, h, l / 2], [w / 2, h, l / 2], [w / 2, h, -l / 2], [-w / 2, h, -l / 2], shade(c, 0.8)); g.pop(); };
    const stack = (x, z, yaw, n) => { for (let k = 0; k < n; k++) box(x, BASE + k * 2.6, z, yaw, r.pick(COL)); addBox(x, z, 2.44, 12.2, BASE - 1, BASE + n * 2.6, yaw); footprints.push([x, z, 2.44, 12.2, yaw, n * 2.6]); };
    for (let i = 0; i < 5; i++) for (let k = 0; k < 2; k++) for (let j = 0; j < 11; j++) { const x = L.x0 + 36 + i * 13 + k * 2.6, z = L.z0 + 12 + j * 17.4; if (x > L.x1 - 4 || (i > 0 && i < 4 && j > 3 && j < 7) || r.chance(0.2)) continue; stack(x, z, 0, r.pick([1, 1, 2, 2, 3, 4])); }
    for (let i = 0; i < 5; i++) stack(L.x0 + 10 + i * 0.01, L.z0 + 80 + i * 22, 0, r.int(1, 3)); const ax = L.x0 + 58, az = L.z0 + 108; poi.docks = { x: ax, z: az }; for (let i = 0; i < 20; i++) { const x = ax + r.range(-20, 20), z = az + r.range(-20, 20); if (Math.hypot(x - ax, z - az) > 5) place(r.pick(['crate', 'crate', 'barrel', 'pallet', 'barrier']), x, BASE, z, r.r() * 3); } for (const [x, z] of [[L.x0 + 30, L.z0 + 70], [L.x1 - 4, L.z0 + 108], [L.x0 + 30, L.z1 - 20]]) place('lampH', x, BASE, z, r.r() * 6);
    parking.push({ x: L.x0 + 31, z: L.z0 + 30, yaw: 0, kind: 'work' }, { x: L.x0 + 31, z: L.z0 + 50, yaw: 0, kind: 'work' }); for (let i = 0; i < 4; i++) stack(449.4, 397.5 + i * 2.7, Math.PI / 2, 1); // something to clear on the quay
  },
};
function wreck(x, y, z, yaw) { const c = mixc(r.pick(['#8a3a2c', '#3d5f8a', '#cfc6b2', '#5f7f4a', '#2f3437', '#b08a3a']), '#4a2f22', r.range(0.2, 0.6)); g.at(x, y, z, yaw); plain(0.8, 0.2); g.box(0, 0.15, 0, 1.72, 0.55, 4.2, c, { taperZ: 0.97, bottom: true }); g.box(0, 0.7, -0.2, 1.5, 0.38, 2.0, '#15191b', { taper: 0.86 }); g.box(0, 1.06, -0.2, 1.3, 0.05, 1.7, shade(c, 0.9)); for (const a of [-0.8, 0.8]) for (const q of [-1.3, 1.3]) g.box(a, 0, q, 0.2, 0.5, 0.56, '#121415'); g.pop(); }

/* ------------------------------------------------------------------ outside town */

/** Swimming pools behind the hill houses. */
export const pools = [];
function house(x, z, yaw, y) {
  use(x, z); const w = r.range(11, 16), d = r.range(8.5, 11), fl = r.int(1, 2), col = r.pick(['#f5efe2', '#efe0c4', '#e9c9ae', '#d7e2dc', '#f2d6c0', '#e4e4de']), rc = r.pick(ROOFS), h = 3.1 * fl + 0.3, seed = r.r() * 50; let low = 99; for (const a of [-1, 1]) for (const b of [-1, 1]) low = Math.min(low, heightAt(x + a * 9, z + b * 9)); const f0 = Math.min(low - 1.5, y - 1);
  g.at(x, 0, z, yaw); plain(0.95); g.box(0, f0, 0, w + 9, y - f0, d + 11, '#6a6360', { topCol: '#b9ab93' }); const W = (hw, hd, ox, oz, y0, y1, st) => { const p = [[-hw, hd], [hw, hd], [hw, -hd], [-hw, -hd]]; p.forEach((a, i) => { const b = p[(i + 1) % 4]; wall(a[0] + ox, a[1] + oz, b[0] + ox, b[1] + oz, y0, y1, st, seed + i, 3.1, 2.9, col); }); }; W(w / 2, d / 2, 0, 0, y, y + h, 7); const gw = 5.4, side = r.chance(0.5) ? 1 : -1; W(gw / 2, 3.2, side * (w / 2 + gw / 2 - 0.1), -0.6, y, y + 2.9, 0);
  plain(0.6, 0.1); g.box(side * (w / 2 + gw / 2), y, 2.62, 3.4, 2.3, 0.08, '#efe9dc'); plain(0.7); g.box(0, y, d / 2 + 0.05, 1.1, 2.2, 0.1, r.pick(['#7a2f26', '#24464a', '#3a5a34'])); g.box(0, y + 2.5, d / 2 + 1, 4.4, 0.16, 2, shade(rc, 0.9), { bottom: true }); for (const q of [-2, 2]) g.box(q, y, d / 2 + 1.8, 0.16, 2.5, 0.16, '#fffaf0'); g.pop();
  if (r.chance(0.5)) hip(x, z, w, d, y + h, d * 0.24, yaw, rc); else { g.at(0, 0, 0); g.pop(); gable(x, z, w, d, y + h, d * 0.3, yaw, rc, col); } const c = Math.cos(yaw), s = Math.sin(yaw), at = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c], [gx, gz] = at(side * (w / 2 + gw / 2 - 0.1), -0.6); hip(gx, gz, gw, 6.4, y + 2.9, 1.1, yaw, rc, 0.3);
  addBox(x, z, w, d, f0, y + h, yaw); addBox(gx, gz, gw, 6.4, f0, y + 2.9, yaw); addBox(x, z, w + 9, d + 11, f0, y, yaw); footprints.push([x, z, w, d, yaw, h]); // garden
  for (let i = 0; i < 4; i++) { const [px, pz] = at(-side * (w / 2 + 2.6), -3 + i * 2.4); place('bush', px, y, pz, i, 0.9); } for (const q of [-1, 1]) { const [px, pz] = at(q * (w / 2 + 3.4), d / 2 + 4.6); place(r.pick(['palm2', 'tree', 'flame']), px, y, pz, i32(px), 0.85); } const [vx, vz] = at(side * (w / 2 + gw / 2), 5.4); if (r.chance(0.55)) parking.push({ x: vx, z: vz, y, yaw, kind: r.chance(0.35) ? 'fast' : 'any' });
  if (r.chance(0.4)) { { const [px, pz] = at(0, -d / 2 - 3); pools.push({ x: px, z: pz, y, yaw }); } g.at(x, y, z, yaw); plain(0.6); g.box(0, 0, -d / 2 - 3, 7.4, 0.1, 4.2, '#efe6d0'); g.set('aS', 0, 0.05, 0.05, 0.3); g.box(0, 0.1, -d / 2 - 3, 6.2, 0.02, 3, '#2fb6c0'); g.pop(); } const [lx, lz] = at(1.4, d / 2 + 2); lamps.push({ x: lx, z: lz, y: y - 0.2, r: 8, c: [1, 0.72, 0.42], k: 0.6 });
}
const i32 = (v) => Math.abs(v * 7) % 6;
function hillHouses() {
  const spots = []; for (const e of edges) { if (!['Fern Ridge Drive', 'Cistern Lane', 'Goat Stairs'].includes(e.name)) continue; let next = 24; for (let i = 1; i < e.pts.length - 1; i++) { if (e.cum[i] < next || e.cum[i] > e.len - 24) continue; next = e.cum[i] + 15; const a = e.pts[i - 1], b = e.pts[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z), tx = (b.x - a.x) / L, tz = (b.z - a.z) / L; for (const s of [-1, 1]) { const off = 5 + 15.5, x = e.pts[i].x - tz * s * off, z = e.pts[i].z + tx * s * off; if (x > -432 || roadDist(x, z) < 11 || spots.some((q) => Math.hypot(q[0] - x, q[1] - z) < 29) || slopeAt(x, z) > 0.62 || natural(x, z) < 5) continue; spots.push([x, z]); const y = Math.max(e.pts[i].y + 0.25, heightAt(x, z) * 0.5 + e.pts[i].y * 0.5); if (Math.abs(y - e.pts[i].y) > 3.4) continue; house(x, z, Math.atan2(tz * s, -tx * s), y); if (!poi.villa && e.name === 'Cistern Lane' && spots.length > 5) poi.villa = { x: e.pts[i].x - tz * s * 9, z: e.pts[i].z + tx * s * 9, yaw: Math.atan2(tx, tz), y: e.pts[i].y }; } } }
}

function harbour() {
  const quay = (x0, z0, x1, z1) => { use((x0 + x1) / 2, (z0 + z1) / 2); plain(0.9); g.box((x0 + x1) / 2, -9, (z0 + z1) / 2, x1 - x0, 9 + BASE, z1 - z0, '#6f6d68', { topCol: '#9a968c' }); addBox((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, -10, BASE); g.box((x0 + x1) / 2, BASE, z1 - 0.4, x1 - x0, 0.24, 0.7, '#e0a526'); };
  quay(236, 529, 430.6, 566); for (let k = 0; k < 4; k++) quay(430.4, 191 + k * 93.75, 471, 191 + (k + 1) * 93.75); use(471, 380); plain(0.9); g.box(470.6, BASE, 378, 0.7, 0.24, 374, '#e0a526'); for (let i = 0; i < 12; i++) place('bollard', 469, BASE, 205 + i * 31), place('bollard', 246 + i * 18, BASE, 564.2);
  for (const z of [262, 356, 452]) crane(449, z); // ferry terminal and the ferry itself
  const T = { x0: 268, x1: 322, z0: 534, z1: 550 }; use(295, 542); prism(rect(T.x0, T.z0, T.x1, T.z1), BASE, BASE + 7, { n: 6, s: 6, e: 3, w: 3 }, { fh: 7, bw: 4, col: '#dfe5e2' }); plain(0.6); g.box(295, BASE + 7, 542, 60, 0.5, 22, '#1c4f6b', { bottom: true }); g.cyl(295, BASE + 7.5, 542, 3, 3, 9, 4, '#dfe5e2'); g.box(295, BASE + 16.5, 542, 6, 0.6, 6, '#1c4f6b', { bottom: true }); solid(T.x0, T.z0, T.x1, T.z1, BASE - 1, BASE + 7.5); shopSign(T, 'n', 27, BASE + 4.6, 16, 1.7, 'FERRY TERMINAL', 2.4); shopSign(T, 's', 27, BASE + 4.6, 16, 1.7, 'FERRY TERMINAL', 2.4); poi.ferry = { x: 338, z: 545, yaw: -Math.PI / 2 };
  ship(296, 582, Math.PI / 2, 78, 15, '#f4f1ea', true); ship(493, 352, 0, 150, 26, '#7a2620', false);
}
function crane(x, z) {
  use(x, z); plain(0.5, 0.3); const c = '#d8523a', t = '#efe6d0', H = 34; for (const a of [-13, 13]) for (const b of [-9, 9]) { g.box(x + a, BASE, z + b, 1.3, H, 1.3, c); addBox(x + a, z + b, 1.6, 1.6, BASE - 1, BASE + H); } for (const b of [-9, 9]) { g.box(x, BASE + H - 2, z + b, 27, 1.8, 1.4, c, { bottom: true }); g.box(x, BASE + 9, z + b, 27, 1.1, 1.0, c, { bottom: true }); g.beam([x - 13, BASE + 10, z + b], [x + 13, BASE + H - 2, z + b], 0.7, 0.7, c); } for (const a of [-13, 13]) g.box(x + a, BASE + 9, z, 1, 1.1, 18, c, { bottom: true });
  g.box(x + 14, BASE + H, z, 78, 1.7, 3.6, c, { bottom: true }); for (let i = 0; i < 12; i++) g.box(x - 22 + i * 6.4, BASE + H + 1.7, z, 0.3, 1.4, 3.4, t); g.beam([x + 2, BASE + H + 15, z], [x + 50, BASE + H + 1.6, z], 0.5, 0.5, t); g.beam([x + 2, BASE + H + 15, z], [x - 23, BASE + H + 1.6, z], 0.5, 0.5, t); for (const b of [-1.6, 1.6]) g.beam([x - 3, BASE + H, z + b], [x + 2, BASE + H + 15.4, z], 0.8, 0.8, c); g.box(x + 24, BASE + H - 3, z, 4, 3, 3.4, t, { bottom: true }); g.box(x - 18, BASE + H + 1.7, z, 9, 4.4, 5, t); plain(0.4, 0.4); for (const b of [-1, 1]) g.bar([x + 24 + b, BASE + H - 3, z], [x + 24 + b, BASE + 15, z], 0.05, 4, '#22282b'); g.box(x + 24, BASE + 14, z, 2.6, 1, 6, '#e0a526', { bottom: true }); glow(12); g.sphere(x + 53, BASE + H + 2.2, z, 0.3, 0.3, 0.3, 6, 5, '#ff3b30');
}
function ship(x, z, yaw, L, W, col, ferry) {
  use(x, z); g.at(x, 0, z, yaw); plain(0.6, 0.1); const hw = W / 2, hl = L / 2, st = 9, dk = ferry ? 4.2 : 8.5; const ring = (t, y) => { const s = t < 0.12 ? 0.82 + t * 1.5 : t > 0.78 ? Math.sqrt(Math.max(0, 1 - Math.pow((t - 0.78) / 0.22, 2))) : 1; return [hw * s * (y < 0 ? 0.8 : 1), -hl + t * L]; };
  for (let i = 0; i < st * 2; i++) { const a = i / (st * 2), b = (i + 1) / (st * 2); for (const [y0, y1, c] of [[-2, 0.8, ferry ? '#1f5f5a' : '#2b2f31'], [0.8, dk, col]]) { const [ax, az] = ring(a, y0), [bx, bz] = ring(b, y0), [cx, cz] = ring(b, y1), [dx, dz] = ring(a, y1); g.quad([ax, y0, az], [dx, y1, dz], [cx, y1, cz], [bx, y0, bz], c); g.quad([-ax, y0, az], [-bx, y0, bz], [-cx, y1, cz], [-dx, y1, dz], c); } const [ax, az] = ring(a, 1), [bx, bz] = ring(b, 1); g.quad([-ax, dk, az], [-bx, dk, bz], [bx, dk, bz], [ax, dk, az], '#8b8a84', undefined, [0, 1, 0]); } const [sx] = ring(0, 1); g.quad([-sx, -2, -hl], [-sx, dk, -hl], [sx, dk, -hl], [sx, -2, -hl], col);
  const block = (y, h, w, l, oz, c, s = 2) => { const p = [[-w / 2, l / 2], [w / 2, l / 2], [w / 2, -l / 2], [-w / 2, -l / 2]]; p.forEach((a, i) => { const b = p[(i + 1) % 4]; wall(a[0], a[1] + oz, b[0], b[1] + oz, y, y + h, s, 3.3, 3, 3, c); }); plain(0.8); g.box(0, y + h, oz, w + 1, 0.2, l + 1, '#d8d2c4', { bottom: true }); };
  if (ferry) { block(dk, 3.4, W * 0.86, L * 0.72, -2, '#f4f1ea'); block(dk + 3.6, 3, W * 0.74, L * 0.5, -3, '#f4f1ea'); block(dk + 6.8, 2.8, W * 0.6, 9, 12, '#f4f1ea'); plain(0.5); g.cyl(0, dk + 6.8, -10, 2, 1.7, 6, 14, '#d8402a'); g.cyl(0, dk + 11.4, -10, 1.78, 1.74, 0.9, 14, '#14171a'); }
  else { block(dk, 16, W * 0.8, 12, -hl + 14, '#efe6d0'); plain(0.5); g.cyl(0, dk + 16, -hl + 12, 2, 1.8, 7, 12, '#1f5f5a'); for (let i = 0; i < 7; i++) for (let k = 0; k < 7; k++) { const n = r.int(1, 4); metalSheet(); g.box(-hw + 3.4 + k * 3.2, dk, -hl + 32 + i * 14, 2.6, 2.6 * n, 12.2, r.pick(['#b5432e', '#2f7f86', '#d9a63a', '#3d5f8a', '#8a8f8c', '#5f7f4a']), { ex: { aF: [0, 0, 12, 2.6] } }); } }
  g.pop(); addBox(x, z, W, L * 0.92, -4, dk, yaw); addBox(x, z, W * 0.8, ferry ? L * 0.7 : 14, dk, dk + (ferry ? 6 : 16), yaw); footprints.push([x, z, W, L, yaw, 10]);
}

function pier() {
  const y = 4.34, x = -60, wood = '#9a7b58', deck = (x0, z0, x1, z1) => { use((x0 + x1) / 2, (z0 + z1) / 2); plain(0.92); g.box((x0 + x1) / 2, y - 0.4, (z0 + z1) / 2, x1 - x0, 0.4, z1 - z0, '#6d563e', { bottom: true, top: false }); const n = Math.round((z1 - z0) / 1.6); for (let i = 0; i < n; i++) { const a = z0 + (i / n) * (z1 - z0), b = a + (z1 - z0) / n - 0.06; g.quad([x0, y, b], [x1, y, b], [x1, y, a], [x0, y, a], shade(wood, 0.82 + 0.3 * r.r())); } addBox((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, y - 0.4, y); };
  for (let k = 0; k < 4; k++) deck(x - 8, 529 + k * 38, x + 8, 529 + (k + 1) * 38); deck(x - 34, 681, x + 34, 737); footprints.push([x, 605, 16, 152, 0, 4], [x, 709, 68, 56, 0, 4]);
  for (let z = 545; z < 738; z += 9) for (const a of z > 681 ? [-32, -18, 0, 18, 32] : [-7, 7]) { use(x + a, z); plain(0.95); g.cyl(x + a, -12, z, 0.38, 0.34, 12 + y - 0.4, 7, '#4a3c30', { cap: false }); addCollider({ x: x + a, z, r: 0.4, y0: -12, y1: y - 0.4 }); }
  const rail = (ax, az, bx, bz) => { use((ax + bx) / 2, (az + bz) / 2); plain(0.7); const l = Math.hypot(bx - ax, bz - az), n = Math.round(l / 2.4); for (let i = 0; i <= n; i++) g.box(lerp(ax, bx, i / n), y, lerp(az, bz, i / n), 0.1, 1.05, 0.1, '#f7f3ea'); for (const h of [0.55, 1.0]) g.beam([ax, y + h, az], [bx, y + h, bz], 0.08, 0.08, '#f7f3ea'); addBox((ax + bx) / 2, (az + bz) / 2, 0.2, l, y - 0.3, y + 1.05, Math.atan2(bx - ax, bz - az)); };
  rail(x - 8, 531, x - 8, 681); rail(x + 8, 531, x + 8, 681); rail(x - 34, 681, x - 8, 681); rail(x + 8, 681, x + 34, 681); rail(x - 34, 681, x - 34, 737); rail(x + 34, 681, x + 34, 737); rail(x - 34, 737, x + 34, 737); for (let z = 545; z < 680; z += 18) { place('lampB', x - 7.2, y, z, 0); place('lampB', x + 7.2, y, z, 0); if (z % 36 < 18) place('bench', x - 6, y, z + 9, Math.PI / 2); }
  use(x, 534); plain(0.6); for (const a of [-7.6, 7.6]) g.box(x + a, BASE, 531, 0.8, 6.6, 0.8, '#f7f3ea'); addSign('CINDER PIER', x, BASE + 5, 530.5, Math.PI, 14, 2, 3); addSign('CINDER PIER', x, BASE + 5, 531.5, 0, 14, 2, 3); g.box(x, BASE + 4.9, 531, 15.8, 2.2, 0.7, '#d8402a', { bottom: true });
  const A = { x0: x - 30, x1: x - 6, z0: 722, z1: 735 }; use(A.x0 + 12, 728); prism(rect(A.x0, A.z0, A.x1, A.z1), y, y + 5, { n: 6, e: 6, s: 7, w: 7 }, { fh: 5, bw: 3.6, col: '#cfe3dc' }); hip(x - 18, 728.5, 24, 13, y + 5, 3, 0, '#d8402a'); solid(A.x0, A.z0, A.x1, A.z1, y - 0.2, y + 5, { quiet: 1 }); { const [sx, sz, sy] = sideAt(A, 'n', 12, 0.2); addSign('LANTERNFISH ARCADE', sx, y + 3.9, sz, sy, 12, 1.1, 3); } lamps.push({ x: x - 18, z: 718, y, r: 13, c: [0.5, 0.95, 1], k: 0.9 }, { x: x + 16, z: 708, y, r: 22, c: [1, 0.6, 0.7], k: 0.9 });
  poi.pier = { x, z: 690 }; poi.wheel = { x: x + 17, y: y + 23, z: 712, r: 20 };
}

function bridge() {
  const e = edges.find((q) => q.name === 'Harp Bridge'); const p = e.pts, W = 18.6;
  for (let i = 0; i < p.length - 1; i++) { const a = p[i], b = p[i + 1]; if (!(a.br || b.br)) continue; const L = Math.hypot(b.x - a.x, b.z - a.z), cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2; use(cx, cz); plain(0.8); const t = 1.3, z0 = a.z - W / 2, z1 = a.z + W / 2, c = '#d9d4c6';
    g.quad([a.x, a.y - t, z1], [b.x, b.y - t, z1], [b.x, b.y + 0.02, z1], [a.x, a.y + 0.02, z1], c); g.quad([b.x, b.y - t, z0], [a.x, a.y - t, z0], [a.x, a.y + 0.02, z0], [b.x, b.y + 0.02, z0], c); g.quad([a.x, a.y - t, z0], [b.x, b.y - t, z0], [b.x, b.y - t, z1], [a.x, a.y - t, z1], '#77736a'); g.quad([a.x, a.y, z1], [b.x, b.y, z1], [b.x, b.y, z0], [a.x, a.y, z0], '#8d897f');
    addCollider({ x: cx, z: cz, hx: W / 2, hz: L / 2 + 0.06, yaw: Math.PI / 2, y0: Math.min(a.y, b.y) - t, y1: Math.max(a.y, b.y), ya: a.y, yb: b.y, thick: t });
    for (const s of [-1, 1]) { const z = a.z + s * (W / 2 - 0.35); g.quad([a.x, a.y, z + 0.2], [b.x, b.y, z + 0.2], [b.x, b.y + 0.75, z + 0.2], [a.x, a.y + 0.75, z + 0.2], '#efe9dc'); g.quad([b.x, b.y, z - 0.2], [a.x, a.y, z - 0.2], [a.x, a.y + 0.75, z - 0.2], [b.x, b.y + 0.75, z - 0.2], '#efe9dc'); g.quad([a.x, a.y + 0.75, z + 0.2], [b.x, b.y + 0.75, z + 0.2], [b.x, b.y + 0.75, z - 0.2], [a.x, a.y + 0.75, z - 0.2], '#efe9dc'); plain(0.4, 0.5); g.beam([a.x, a.y + 1.15, z], [b.x, b.y + 1.15, z], 0.1, 0.1, '#1f8a86'); plain(0.8); addCollider({ x: cx, z, hx: 0.25, hz: L / 2 + 0.06, yaw: Math.PI / 2, y0: Math.min(a.y, b.y), y1: Math.max(a.y, b.y) + 1.2, ya: a.y + 1.2, yb: b.y + 1.2, thick: 1.3 }); } }
  const px = 608, H = 92, yb = 16, legs = 11.5; use(px, 180); plain(0.7); // one white pylon strung like a harp
  for (const s of [-1, 1]) { g.beam([px, -14, 180 + s * legs], [px, 40, 180 + s * (legs + 0.6)], 4.4, 3.4, '#f3efe4'); g.beam([px, 39, 180 + s * (legs + 0.6)], [px, H - 16, 180 + s * 2], 3.6, 2.8, '#f3efe4'); addCollider({ x: px, z: 180 + s * legs, r: 2.4, y0: -14, y1: 60 }); } g.box(px, 34, 180, 3.2, 3, legs * 2 + 2, '#f3efe4', { bottom: true }); g.box(px, H - 19, 180, 3.6, 19, 5, '#f3efe4', { taper: 0.7 }); glow(14); g.sphere(px, H + 0.6, 180, 0.6, 0.6, 0.6, 8, 6, '#ff3b30'); plain(0.35, 0.6);
  const yAt = (x) => { for (let i = 0; i < p.length - 1; i++) if (x >= p[i].x && x <= p[i + 1].x) return lerp(p[i].y, p[i + 1].y, (x - p[i].x) / (p[i + 1].x - p[i].x)); return yb; }; for (const d of [-1, 1]) for (let i = 1; i <= 11; i++) for (const s of [-1, 1]) { const x = px + d * i * 11; if (x < 478 || x > 740) continue; use(px + d * i * 5, 180); plain(0.35, 0.6); g.bar([px, H - 22 + i * 1.75, 180 + s * 1.6], [x, yAt(x) + 0.6, 180 + s * (W / 2 - 0.35)], 0.11, 5, '#f7f3ea'); } poi.bridge = { x: px, z: 180 }; footprints.push([px, 180, 6, 26, 0, H]);
}

function airfield() {
  const y = 5.02, q = (x0, z0, x1, z1, c, yy = y, rg = 0.9) => { use((x0 + x1) / 2, (z0 + z1) / 2); plain(rg); g.quad([x0, yy, z1], [x1, yy, z1], [x1, yy, z0], [x0, yy, z0], c); };
  for (let z = -170; z < 470; z += 80) q(868, z, 912, z + 80, '#3a3c3e'); q(806, 60, 868, 330, '#5a5d5f'); for (let z = -150; z < 450; z += 26) q(889.4, z, 890.6, z + 14, '#e8e4d8', y + 0.03); for (const z of [-166, 446]) for (let i = 0; i < 8; i++) q(872 + i * 4.8, z, 874.6 + i * 4.8, z + 18, '#e8e4d8', y + 0.03); for (const x of [869.4, 910]) for (let z = -170; z < 470; z += 80) q(x, z, x + 0.5, z + 80, '#e8e4d8', y + 0.03); glow(8); for (let z = -170; z <= 470; z += 32) for (const x of [866.8, 913.2]) { use(x, z); glow(8); g.sphere(x, y + 0.2, z, 0.16, 0.16, 0.16, 6, 4, z < -160 || z > 460 ? '#ff5a3a' : '#9fd0ff'); }
  const hangar = (x, z, c) => { use(x, z); const w = 30, d = 26, n = 10; metalSheet(); let pv = null; for (let i = 0; i <= n; i++) { const a = Math.PI * (i / n), px = Math.cos(a) * (w / 2), py = Math.sin(a) * 12; if (pv) { const nx = Math.cos(a - Math.PI / n / 2), ny = Math.sin(a - Math.PI / n / 2); g.quad([x + pv[0] * 0 + d / 2, y + pv[1], z + pv[0]], [x - d / 2, y + pv[1], z + pv[0]], [x - d / 2, y + py, z + px], [x + d / 2, y + py, z + px], c, [{ aF: [0, 0, d, 2] }, { aF: [d, 0, d, 2] }, { aF: [d, 2, d, 2] }, { aF: [0, 2, d, 2] }], [0, ny, nx]); g.tri3([x - d / 2 + 0.1, y, z], [x - d / 2 + 0.1, y + pv[1], z + pv[0]], [x - d / 2 + 0.1, y + py, z + px], shade(c, 0.8)); g.tri3([x + d / 2 - 6, y, z], [x + d / 2 - 6, y + py, z + px], [x + d / 2 - 6, y + pv[1], z + pv[0]], '#2b3033'); } pv = [px, py]; } addBox(x - 3, z, d - 6, w, y - 1, y + 11); footprints.push([x, z, d, w, 0, 12]); lamps.push({ x: x + 14, z, y: 5, r: 16, c: [0.85, 0.93, 1], k: 0.8 }); };
  hangar(822, 100, '#8fa3a8'); hangar(822, 142, '#b0694f'); hangar(822, 262, '#8d9a7a'); use(826, 210); prism(rect(812, 196, 832, 224), y, y + 6, { e: 6, n: 3, s: 3, w: 3 }, { fh: 6, bw: 4, col: '#e3ddcf' }); solid(812, 196, 832, 224, 4, y + 6); addSign('GANNET FIELD', 832.2, y + 6.3, 210, Math.PI / 2, 16, 2, 2.4); plain(0.7); g.box(832, y + 6.2, 210, 0.2, 2.2, 16.4, '#14171a'); g.cyl(820, y + 6, 206, 3, 2.6, 16, 12, '#e3ddcf'); g.set('aS', 1, 3.1, 4, 2); const n = 12; for (let i = 0; i < n; i++) { const a = (i / n) * TAU, b = ((i + 1) / n) * TAU, R0 = 4, R1 = 5; g.quad([820 + Math.sin(a) * R0, y + 22, 206 + Math.cos(a) * R0], [820 + Math.sin(b) * R0, y + 22, 206 + Math.cos(b) * R0], [820 + Math.sin(b) * R1, y + 26, 206 + Math.cos(b) * R1], [820 + Math.sin(a) * R1, y + 26, 206 + Math.cos(a) * R1], '#7a8f96', [{ aF: [0, 0, 2.6, 4] }, { aF: [2.6, 0, 2.6, 4] }, { aF: [2.6, 4, 2.6, 4] }, { aF: [0, 4, 2.6, 4] }]); } plain(0.7); g.cyl(820, y + 26, 206, 5.4, 4.6, 0.8, 12, '#e3ddcf', { bottom: true }); glow(14); g.sphere(820, y + 30.3, 206, 0.4, 0.4, 0.4, 8, 6, '#ff3b30'); addCollider({ x: 820, z: 206, r: 4.6, y0: y, y1: y + 26.8 });
  for (const [x, z, a] of [[850, 92, 1.2], [850, 292, 1.9], [890, 172, 1.57]]) if (x > 880) plane(x, z, a, y); else r.pick([0, 1]); poi.heli = { x: 846, z: 205, yaw: Math.PI / 2, y }; poi.airfield = { x: 838, z: 180 }; plain(0.9); use(846, 205); g.cyl(846, y, 205, 7, 7, 0.03, 24, '#4a5154'); g.box(844.6, y + 0.05, 205, 0.6, 0.02, 4.4, '#f2ede2'); g.box(847.4, y + 0.05, 205, 0.6, 0.02, 4.4, '#f2ede2'); g.box(846, y + 0.05, 205, 2.6, 0.02, 0.6, '#f2ede2');
  for (let i = 0; i < 6; i++) place('lampH', 806.6, 5, 40 + i * 55, -Math.PI / 2); for (let i = 0; i < 3; i++) parking.push({ x: 838, z: 232 + i * 4, yaw: Math.PI / 2, kind: 'any', y: 5 });
}
function plane(x, z, yaw, y) { use(x, z); g.at(x, y, z, yaw); plain(0.35, 0.3); const c = r.pick(['#f4f1ea', '#e0a526']), s = '#d8402a'; g.sphere(0, 1.5, 0.4, 0.72, 0.78, 3.4, 12, 10, c); g.box(0, 2.25, 0.8, 11, 0.16, 1.5, c, { bottom: true }); g.box(0, 2.42, 0.8, 11, 0.02, 0.4, s); g.box(0, 1.6, -3.1, 3.8, 0.1, 0.8, c, { bottom: true }); g.box(0, 1.7, -3.2, 0.12, 1.5, 0.9, s, { taperZ: 0.6 }); g.set('aS', 0, 0, 0.05, 0.7); g.box(0, 1.95, 1.0, 1.1, 0.5, 1.7, '#4a5f66', { taper: 0.7 }); plain(0.6); g.box(0, 0.75, 3.82, 0.14, 1.7, 0.06, '#22282b'); for (const a of [-1.1, 1.1]) { g.beam([a * 0.5, 1.1, 0.8], [a, 0.35, 0.8], 0.08, 0.08, '#8b9294'); g.box(a, 0.05, 0.8, 0.16, 0.5, 0.5, '#16181a'); } g.box(0, 0.05, 2.9, 0.12, 0.4, 0.4, '#16181a'); g.pop(); addBox(x, z, 2, 7, y - 1, y + 2, yaw); addBox(x + Math.sin(yaw) * 0.8, z + Math.cos(yaw) * 0.8, 11, 1.5, y + 2.1, y + 2.5, yaw); }

function plant() {
  const cx = 372, cz = -372, y = 13.05; use(cx, cz); plain(0.9); g.cyl(cx, y - 3, cz, 68, 62, 3, 40, '#6a6762', { capCol: '#77746d' }); addCollider({ x: cx, z: cz, r: 62, y0: y - 6, y1: y }); const cool = (x, z) => { use(x, z); plain(0.9); const n = 9, H = 38, R = (t) => 13.5 - 6.6 * Math.sin(Math.min(1, t * 1.28) * Math.PI * 0.5) + (t > 0.75 ? (t - 0.75) * 5 : 0); for (let i = 0; i < n; i++) g.cyl(x, y + (i / n) * H, z, R(i / n), R((i + 1) / n), H / n, 24, shade('#c9c2b4', i % 2 ? 1 : 0.94), { cap: false }); g.disc(x, y + H - 1.2, z, R(1) - 0.1, 24, '#2b2926', 1); addCollider({ x, z, r: 12.4, y0: y - 1, y1: y + H }); footprints.push([x, z, 22, 22, 0.78, H]); };
  cool(cx - 24, cz - 18); cool(cx + 10, cz - 30); poi.steam = [[cx - 24, y + 38, cz - 18], [cx + 10, y + 38, cz - 30]]; warehouse({ x0: cx - 34, x1: cx + 6, z0: cz + 6, z1: cz + 24 }, 13, { y, doors: ['s'], col: '#5a6b70', name: 'THORNE GEOTHERMAL' });
  use(cx + 30, cz); plain(0.4, 0.6); for (let i = 0; i < 5; i++) { const z = cz - 8 + i * 5; g.bar([cx + 8, y + 2 + (i % 2) * 1.6, z], [cx + 44, y + 2 + (i % 2) * 1.6, z], 0.55, 10, i % 2 ? '#d8523a' : '#c9cfd0'); g.bar([cx + 44, y - 1, z], [cx + 44, y + 2.6 + (i % 2) * 1.6, z], 0.55, 10, '#c9cfd0'); for (const a of [16, 26, 36]) g.box(cx + a, y, z, 0.4, 2, 0.4, '#50585b'); } addBox(cx + 26, cz + 2, 36, 23, y - 1, y + 3.4); for (const [x, z, h] of [[cx + 34, cz + 24, 9], [cx + 24, cz + 30, 7]]) { g.cyl(x, y, z, 5, 5, h, 20, '#d9d4c6'); g.cyl(x, y + h, z, 5.1, 0.6, 1.6, 20, '#b9b4aa'); addCollider({ x, z, r: 5, y0: y - 1, y1: y + h + 1 }); }
  // drill derrick over the bore
  const dx = cx - 2, dz = cz - 2; use(dx, dz); plain(0.5, 0.5); for (const a of [-1, 1]) for (const b of [-1, 1]) g.beam([dx + a * 4, y, dz + b * 4], [dx + a, y + 32, dz + b], 0.5, 0.5, '#e0a526'); for (let i = 1; i < 7; i++) { const w = lerp(4, 1, i / 7), h = y + i * 4.6; for (const s of [-1, 1]) { g.box(dx, h, dz + s * w, w * 2, 0.24, 0.24, '#e0a526', { bottom: true }); g.box(dx + s * w, h, dz, 0.24, 0.24, w * 2, '#e0a526', { bottom: true }); } } glow(14); g.sphere(dx, y + 33, dz, 0.4, 0.4, 0.4, 8, 6, '#ff3b30'); addBox(dx, dz, 8, 8, y - 1, y + 8); poi.plant = { x: cx + 14, z: cz + 40, y }; poi.derrick = { x: dx, z: dz }; for (let i = 0; i < 12; i++) place(r.pick(['barrel', 'crate', 'pallet', 'cabinet']), cx + r.range(-28, 30), y, cz + r.range(30, 46), r.r() * 3); for (const a of [0.4, 1.35, 5.2]) place('lampH', cx + Math.sin(a) * 52, y, cz + Math.cos(a) * 52, a + Math.PI); parking.push({ x: cx - 6, z: cz + 34, y, yaw: 1.5, kind: 'work' });
}

function lighthouse() {
  const x = -932, z = 224, y = 11; use(x, z); plain(0.85); g.cyl(x, y - 4, z, 9, 8.4, 4.4, 20, '#8b8580'); addCollider({ x, z, r: 8.4, y0: y - 5, y1: y + 0.4 }); for (let i = 0; i < 6; i++) g.cyl(x, y + 0.4 + i * 4.6, z, 4.2 - i * 0.3, 4.2 - (i + 1) * 0.3, 4.6, 20, i % 2 ? '#1f8a86' : '#f7f3ea', { cap: false }); const t = y + 28; g.cyl(x, t - 0.6, z, 2.7, 4.9, 1.1, 24, '#22282b', { bottom: true, capCol: '#6b7274' }); g.set('aS', 30, 7, 0.1, 0.2); g.cyl(x, t + 0.5, z, 1.86, 1.86, 2.8, 12, '#fbeec6', { cap: false }); plain(0.5, 0.4); for (let i = 0; i < 12; i++) { const q = (i / 12) * TAU; g.box(x + Math.sin(q) * 1.88, t + 0.5, z + Math.cos(q) * 1.88, 0.1, 2.8, 0.1, '#22282b', { yaw: q }); } g.cyl(x, t + 0.5, z, 1.98, 1.98, 0.5, 12, '#d8402a', { cap: false }); plain(0.6); g.cyl(x, t + 3.3, z, 2.4, 0.2, 1.8, 12, '#d8402a', { bottom: true }); addCollider({ x, z, r: 4.1, y0: y - 1, y1: t - 0.5 }); addCollider({ x, z, r: 4.9, y0: t - 0.6, y1: t + 0.5, thick: 1 }); addCollider({ x, z, r: 2, y0: t + 0.3, y1: t + 5 }); footprints.push([x, z, 7, 7, 0.4, 30]); poi.lighthouse = { x: -918, z: 212, y }; poi.beam = { x, y: t + 1.9, z }; house(-905, 236, 2.4, 10.6);
}

function observatory() {
  const n = nodes.get('v1'), a = Math.atan2(n.x - VOLCANO.x, n.z - VOLCANO.z), R = Math.hypot(n.x - VOLCANO.x, n.z - VOLCANO.z), x = VOLCANO.x + Math.sin(a + 0.2) * (R + 8), z = VOLCANO.z + Math.cos(a + 0.2) * (R + 8), y = n.y + 0.4; use(x, z); plain(0.9); g.cyl(x, y - 26, z, 17, 14, 26, 24, '#57504d', { capCol: '#8b857c' }); addCollider({ x, z, r: 14, y0: y - 30, y1: y }); prism(Array.from({ length: 16 }, (_, i) => { const q = (i / 16) * TAU; return [x + Math.sin(q) * 8, z + Math.cos(q) * 8]; }), y, y + 6, 2, { fh: 6, bw: 3, col: '#e9e4d8' }); g.set('aS', 0, 0, 0.35, 0.5); g.sphere(x, y + 6, z, 7.6, 7.2, 7.6, 24, 12, '#d9dee0', { t1: Math.PI / 2 }); plain(0.6); g.box(x, y + 7, z - 5.4, 2, 6, 5, '#22282b', { taperZ: 0.2 }); addCollider({ x, z, r: 8, y0: y - 1, y1: y + 12 }); footprints.push([x, z, 14, 14, 0.4, 12]); { plain(0.5, 0.5); const R = 13.6, a0 = 0.72, a1 = 3.05, n = 13; for (let i = 0; i <= n; i++) { const q = lerp(a0, a1, i / n), px = x + Math.sin(q) * R, pz = z + Math.cos(q) * R; g.box(px, y, pz, 0.09, 1.1, 0.09, '#c9ced1'); if (!i) continue; const p = lerp(a0, a1, (i - 1) / n), ox = x + Math.sin(p) * R, oz = z + Math.cos(p) * R; for (const h of [0.55, 1.06]) g.beam([ox, y + h, oz], [px, y + h, pz], 0.07, 0.07, '#c9ced1'); addBox((ox + px) / 2, (oz + pz) / 2, 0.14, Math.hypot(px - ox, pz - oz), y - 0.3, y + 1.1, Math.atan2(px - ox, pz - oz), { see: false }); } } addSign('CINDRA OBSERVATORY', x + Math.sin(-0.39) * 8.2, y + 4.1, z + Math.cos(-0.39) * 8.2, -0.39, 9, 1.1, 2); lamps.push({ x: x - 4, z: z + 10, y, r: 12, c: [1, 0.88, 0.7], k: 1.2 }); poi.observatory = { x: n.x, z: n.z, y: n.y }; lamps.push({ x: n.x, z: n.z, y: n.y, r: 18, c: [0.8, 0.9, 1], k: 0.8 });
}

/** Launch ramps dotted about for people with fast cars and poor judgement. Travel is along +z before turning by yaw. */
export const jumps = [];
function ramp(id, name, x, z, yaw, w, l, h, need, y = floorTop(x, z), legs = false) {
  use(x, z); g.at(x, y, z, yaw); const a = w / 2, b = l / 2, top = '#e0a526', side = '#3b4348'; plain(0.7, 0.1); const N = Math.max(3, Math.round(l / 1.5)); for (let i = 0; i < N; i++) { const u = i / N, v = (i + 1) / N - 0.012; g.quad([-a, h * v + 0.02, -b + l * v], [a, h * v + 0.02, -b + l * v], [a, h * u + 0.02, -b + l * u], [-a, h * u + 0.02, -b + l * u], i % 2 ? top : '#c98f1e'); }
  if (legs) { for (const s of [-1, 1]) { g.beam([s * (a - 0.2), 0, b - 0.3], [s * (a - 0.2), h - 0.1, b - 0.3], 0.25, 0.25, side); g.beam([s * (a - 0.2), 0, -b + 0.3], [s * (a - 0.2), h - 0.1, b - 0.3], 0.2, 0.2, side); g.beam([s * (a - 0.2), 0, 0], [s * (a - 0.2), h * 0.5, 0], 0.2, 0.2, side); } g.beam([-a + 0.2, h * 0.5, b - 0.3], [a - 0.2, h * 0.5, b - 0.3], 0.18, 0.18, side); }
  else { g.quad([-a, -1.5, b], [a, -1.5, b], [a, h, b], [-a, h, b], side); for (const s of [-1, 1]) g.tri3(...(s > 0 ? [[a, 0, b], [a, 0, -b], [a, h, b]] : [[-a, 0, -b], [-a, 0, b], [-a, h, b]]), side); }
  g.pop(); addCollider({ x, z, hx: a, hz: b, yaw, y0: y - 1.5, y1: y + h, ya: y, yb: y + h, ramp: id }); jumps.push({ id, name, x, z, y, yaw, l, h, need });
}
const floorTop = (x, z) => Math.max(heightAt(x, z), x > cityRect.x0 && x < cityRect.x1 && z > cityRect.z0 && z < cityRect.z1 ? CITY_Y + 0.02 : -99);
function stunts() {
  jumps.push({ id: 'roof', name: 'Top Deck', x: poi.roofJump.x, z: poi.roofJump.z - 3, y: 17.36, yaw: 0, l: 12, h: 2.6, need: 34 });
  ramp('strand', 'Saltworks Send-off', -180, 524.4, 0, 5.4, 8.5, 2.1, 30, 4.16); ramp('coin', 'Coin Toss', -21, 180, Math.PI / 2, 4.6, 8, 2.3, 24, 4.16); ramp('quay', 'Bill of Lading', 449.4, 386, 0, 5.4, 10, 3.1, 34, 4.16); ramp('runway', 'Final Approach', 890, 132, 0, 7, 14, 3.6, 70, 5.02);
  // on the hills: a ramp hung off the shoulder, clear of both traffic lanes
  const hop = (name, s, dir, turn, out, id, title, need) => {
    const e = edges.find((q) => q.name === name); let i = 0; while (i < e.cum.length - 2 && e.cum[i + 1] < s) i++; const a = e.pts[i], b = e.pts[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z), tx = ((b.x - a.x) / L) * dir, tz = ((b.z - a.z) / L) * dir, yaw = Math.atan2(tx, tz) + turn;
    ramp(id, title, a.x - tz * out + Math.sin(yaw) * 4, a.z + tx * out + Math.cos(yaw) * 4, yaw, 4.8, 8, 1.9, need, a.y - 0.05, true);
  };
  hop('Goat Stairs', 44, 1, 0.12, 5.9, 'ridge', 'Goat Launch', 34); hop('Rim Road', 1560, -1, -0.2, 5.9, 'rim', 'Long Way Down', 38);
}

/** Lava lake in the crater. */
function lava() { use(VOLCANO.x, VOLCANO.z); g.set('aS', 31, 0, 0, 0); g.disc(VOLCANO.x, VOLCANO.floor + 11.5, VOLCANO.z, 60, 40, '#000'); }

/** Low walls on the outside of mountain bends, with gaps wide enough to regret. */
function guardRails() {
  for (const e of edges) {
    if (e.grid || e.bridge || e.name === 'Gannet Road') continue; const hw = ROAD[e.type].hw, P = e.pts, last = P.length - 2;
    /** Corners of one piece of rail, or nothing where the ground outside is gentle. */
    const piece = (i, s) => {
      if (i < 1 || i >= last || i % 14 > 10) return null; const a = P[i], b = P[i + 1]; if (e.cum[i] < 26 || e.cum[i] > e.len - 26 || jumps.some((j) => Math.hypot(j.x - a.x, j.z - a.z) < 17)) return null;
      const L = Math.hypot(b.x - a.x, b.z - a.z), tx = (b.x - a.x) / L, tz = (b.z - a.z) / L, ox = -tz * s, oz = tx * s; if ((a.y + b.y) / 2 - natural(a.x + ox * (hw + 13), a.z + oz * (hw + 13)) < 2.6) return null; const d = hw + 0.9;
      return { a, b, L, tx, tz, ox, oz, ax: a.x + ox * d, az: a.z + oz * d, bx: b.x + ox * d, bz: b.z + oz * d };
    };
    for (let i = 1; i < last; i++) for (const s of [-1, 1]) {
      const k = piece(i, s); if (!k) continue; const { a, b, L, tx, tz, ox, oz, ax, az, bx, bz } = k; use(ax, az); plain(0.45, 0.6); g.beam([ax, a.y + 0.62, az], [bx, b.y + 0.62, bz], 0.07, 0.32, '#c3c8c6'); g.box(ax, a.y - 0.6, az, 0.13, 1.35, 0.13, '#8b8a84');
      // the ends bend away from the road and dive into the ground
      if (!piece(i - 1, s)) g.beam([ax - tx * 2.4 + ox * 0.9, a.y - 0.15, az - tz * 2.4 + oz * 0.9], [ax, a.y + 0.62, az], 0.07, 0.32, '#c3c8c6'); if (!piece(i + 1, s)) { g.beam([bx, b.y + 0.62, bz], [bx + tx * 2.4 + ox * 0.9, b.y - 0.15, bz + tz * 2.4 + oz * 0.9], 0.07, 0.32, '#c3c8c6'); g.box(bx, b.y - 0.6, bz, 0.13, 1.35, 0.13, '#8b8a84'); }
      addCollider({ x: (ax + bx) / 2, z: (az + bz) / 2, hx: 0.16, hz: L / 2, yaw: Math.atan2(bx - ax, bz - az), y0: Math.min(a.y, b.y) - 1, y1: Math.max(a.y, b.y) + 0.8, noStand: true, see: true, road: s });
    }
  }
}

export function buildCity() {
  for (const b of blocks) FILL[b.kind](b);
  harbour(); pier(); bridge(); airfield(); plant(); lighthouse(); observatory(); lava(); hillHouses(); stunts(); guardRails();
}
export function buildCityMeshes(scene, mat) {
  const root = new THREE.Group(); root.name = 'city'; for (const q of chunks.values()) { if (!q.count) continue; const m = new THREE.Mesh(q.build(), mat); m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; root.add(m); } chunks.clear(); scene.add(root); return root;
}
