import * as THREE from 'three';
import { Geo, Rng, TAU, clamp, lerp, shade, mixc, rgb } from '../core/util.js';
import { STATIC_ATTRS, makeFoliageMaterial, U, drawnOnce } from '../gfx/materials.js';
import { addCollider, removeCollider } from './colliders.js';

/** Street furniture and plants: instanced per 128 m chunk, hidden beyond each type's range. */
const CH = 128;
const defs = {}, groups = new Map(), breakables = [];
export const lamps = []; // { x, y, z, r, c, k } feeding the lamp light map

const steel = '#3b4348', dark = '#22282b', GLOW = 30;
const plain = (g, rough = 0.8, metal = 0, glow = 0) => g.set('aS', 0, glow, rough, metal);
const glow = (g, k = 5) => g.set('aS', GLOW, k, 0, 0);

function def(name, build, o = {}) {
  const g = new Geo(STATIC_ATTRS); plain(g); build(g);
  defs[name] = { geo: g.build(), range: 230, shadow: true, ...o };
}

/* ------------------------------------------------------------------ foliage */

const FOL = { uv: 2, aW: 1 };
/** Leaf atlas: broadleaf spray, palm frond, pine spray, solid patch for bark. */
function leafTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 1024; const x = c.getContext('2d'), r = new Rng(5);
  const leaf = (px, py, a, L, w, col) => { x.save(); x.translate(px, py); x.rotate(a); x.fillStyle = col; x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(L * 0.4, -w, L, 0); x.quadraticCurveTo(L * 0.4, w, 0, 0); x.fill(); x.strokeStyle = 'rgba(255,255,255,.16)'; x.lineWidth = 1.4; x.beginPath(); x.moveTo(0, 0); x.lineTo(L * 0.9, 0); x.stroke(); x.restore(); };
  const g = (l) => { const v = Math.round(l * 255); return `rgb(${v},${v},${v})`; };
  for (let i = 0; i < 330; i++) { const a = r.r() * TAU, d = Math.sqrt(r.r()) * 188; leaf(256 + Math.cos(a) * d, 256 + Math.sin(a) * d, a + r.range(-0.9, 0.9), r.range(34, 58), r.range(11, 18), g(lerp(0.42, 1, i / 330) * r.range(0.85, 1))); }
  // frond, stem along +x
  x.strokeStyle = g(0.75); x.lineWidth = 9; x.beginPath(); x.moveTo(516, 256); x.lineTo(1016, 256); x.stroke();
  for (let i = 0; i < 30; i++) { const t = i / 30, px = 524 + t * 462, L = 214 * Math.sin(Math.min(1, t * 1.5 + 0.26) * Math.PI * 0.62) * (1 - t * 0.5); for (const s of [-1, 1]) leaf(px, 256, s * lerp(1.12, 0.42, t), L, 9, g(r.range(0.6, 1))); }
  // pine skirt: trunk side on the left, ragged needle tips on the right, dense enough to survive mip-mapping
  for (let k = 0; k < 9; k++) {
    const y0 = 512 + (k + 0.5) * 57, L = r.range(400, 500);
    for (let i = 0; i < 120; i++) { const t = r.r(), w = 40 * (1 - t * 0.55); leaf(t * L * 0.94, clamp(y0 + r.range(-w, w), 516, 1020), r.range(-0.55, 0.55), r.range(26, 56), 5.5, g(r.range(0.42, 1) * lerp(0.7, 1, t))); }
  }
  x.fillStyle = '#fff'; x.fillRect(512, 512, 512, 512);
  // bleed colour under transparent texels so mip levels do not pick up dark fringes
  const im = x.getImageData(0, 0, 1024, 1024), d = im.data; for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 8) { d[i] = d[i + 1] = d[i + 2] = 150; } x.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4; t.generateMipmaps = true; return drawnOnce(t);
}
const BARK = [0.75, 0.25];
const bark = (g) => { g.set('uv', ...BARK); g.set('aW', 0); };

/** Leaf card facing outward; normals bend towards the crown centre for soft, full shading. */
function card(g, cx, cy, cz, ox, oy, oz, size, col, roll, w, tile = [0, 0.5]) {
  const n = new THREE.Vector3(cx - ox, (cy - oy) * 0.8 + 0.25, cz - oz).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), roll));
  const id = [];
  for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
    const p = new THREE.Vector3((u - 0.5) * size, (v - 0.5) * size, 0).applyQuaternion(q); p.x += cx; p.y += cy; p.z += cz;
    const m = new THREE.Vector3(p.x - ox, p.y - oy + size * 0.2, p.z - oz).normalize();
    id.push(g.vert(p.x, p.y, p.z, m.x, m.y, m.z, col, { uv: [tile[0] + u * 0.5, tile[1] + v * 0.5], aW: [w] }));
  }
  g.i.push(id[0], id[1], id[2], id[0], id[2], id[3]);
}
function crown(g, r, x, y, z, rx, ry, n, size, cols, w, tile) {
  for (let i = 0; i < n; i++) {
    const t = Math.acos(1 - 1.75 * ((i + 0.5) / n)), a = i * 2.39996 + r.r() * 0.4, k = r.range(0.72, 1.0);
    const px = x + Math.sin(t) * Math.sin(a) * rx * k, py = y + Math.cos(t) * ry * k, pz = z + Math.sin(t) * Math.cos(a) * rx * k;
    const sh = lerp(0.5, 1.08, (Math.cos(t) + 1) / 2); card(g, px, py, pz, x, y - ry * 0.3, z, size * r.range(0.8, 1.2), shade(r.pick(cols), sh), r.r() * TAU, w, tile);
  }
}
function trunk(g, pts, r0, r1, col) { for (let i = 0; i < pts.length - 1; i++) { const t0 = i / (pts.length - 1), t1 = (i + 1) / (pts.length - 1); g.bar(pts[i], pts[i + 1], lerp(r0, r1, t0), 7, i % 2 ? col : shade(col, 0.86), { r1: lerp(r0, r1, t1), cap: false }); } }

function defFoliage(name, build, o = {}) {
  const make = (fn) => { const g = new Geo(FOL); bark(g); fn(g, new Rng(name.length * 31 + name.charCodeAt(0))); return g.build(); };
  defs[name] = { geo: make(build), far: o.far && make(o.far), range: o.far ? 210 : 520, shadow: true, foliage: true, ...o, ...(o.far && { far: make(o.far) }) };
}

function buildFoliage() {
  const palm = (H, bend, seed) => (g) => {
    const r = new Rng(seed), pts = []; for (let i = 0; i <= 9; i++) { const t = i / 9; pts.push([bend * t * t, H * t, bend * 0.3 * Math.sin(t * 3)]); }
    trunk(g, pts, 0.24, 0.13, '#8d7a62'); const [tx, ty, tz] = pts[9];
    g.sphere(tx, ty - 0.1, tz, 0.3, 0.34, 0.3, 7, 5, '#6d5a35');
    for (let f = 0; f < 15; f++) {
      const a = (f / 15) * TAU + r.range(-0.15, 0.15), L = r.range(3.1, 3.9), up = f % 3 === 0 ? 0.95 : f % 3 === 1 ? 0.5 : 0.08, sg = 6; let prev = null;
      const dir = [Math.sin(a), Math.cos(a)], col = mixc('#6f9a3a', '#3f6b2a', r.r());
      for (let s = 0; s <= sg; s++) {
        const t = s / sg, out = L * t * (1 - 0.12 * t), y = ty + up * L * t * 0.75 - L * 0.62 * t * t, w = 0.95 * (0.35 + 0.65 * Math.sin(Math.min(1, t * 1.2 + 0.1) * Math.PI)), px = tx + dir[0] * out, pz = tz + dir[1] * out, sx = dir[1] * w, sz = -dir[0] * w;
        const row = [[-1, -0.2], [0, 0.02], [1, -0.2]].map(([k, dy]) => g.vert(px + sx * k, y + dy, pz + sz * k, dir[0] * 0.25 * k, 0.9, dir[1] * 0.25, shade(col, 0.75 + 0.4 * t), { uv: [0.5 + t * 0.495, 0.75 + k * 0.24], aW: [0.7 + t * 2.4] }));
        if (prev) for (let k = 0; k < 2; k++) g.i.push(prev[k], prev[k + 1], row[k + 1], prev[k], row[k + 1], row[k]); prev = row;
      }
    }
  };
  const farPalm = (H, bend) => (g) => { g.bar([0, 0, 0], [bend, H, 0], 0.24, 4, '#8d7a62', { r1: 0.15, cap: false }); for (let f = 0; f < 7; f++) { const a = f * 0.9, dx = Math.sin(a), dz = Math.cos(a), c = f % 2 ? '#557f30' : '#486f2b', w = 0.6; const q = [[0, 0, 0], [dx * 1.9 + dz * w, 0.65, dz * 1.9 - dx * w], [dx * 3.4, -0.7, dz * 3.4], [dx * 1.9 - dz * w, 0.65, dz * 1.9 + dx * w]].map((p) => g.vert(bend + p[0], H + p[1], p[2], dx * 0.2, 0.95, dz * 0.2, c, { uv: [0.9, 0.1], aW: [0.8] })); g.i.push(q[0], q[1], q[2], q[0], q[2], q[3]); } };
  defFoliage('palm', palm(8.6, 1.3, 11), { r: 0.3, h: 8, far: farPalm(8.6, 1.3) }); defFoliage('palm2', palm(6.6, -0.7, 23), { r: 0.3, h: 6, far: farPalm(6.6, -0.7) });
  defFoliage('tree', (g, r) => {
    trunk(g, [[0, 0, 0], [0.08, 1.3, 0.03], [-0.05, 2.7, 0.05]], 0.27, 0.19, '#6a5444');
    for (const [a, l] of [[0.4, 1.8], [2.5, 1.7], [4.4, 1.9]]) g.bar([-0.05, 2.5, 0.05], [Math.sin(a) * l, 4.3, Math.cos(a) * l], 0.13, 6, '#604c3e', { r1: 0.06 });
    const cols = ['#4f7d2e', '#5f8f35', '#416c2b', '#7a9c3f']; crown(g, r, 0, 5.1, 0, 2.5, 1.9, 44, 2.1, cols, 0.9); crown(g, r, 1.1, 4.3, 0.7, 1.6, 1.1, 16, 1.7, cols, 0.8); crown(g, r, -1.2, 4.4, -0.5, 1.6, 1.2, 16, 1.7, cols, 0.8);
  }, { r: 0.32, h: 3.4, far: (g, r) => { g.bar([0, 0, 0], [0, 3, 0], 0.26, 4, '#6a5444', { cap: false }); crown(g, r, 0, 4.7, 0, 2.3, 1.7, 13, 3.5, ['#4f7d2e', '#5f8f35', '#416c2b'], 0.8); } });
  defFoliage('flame', (g, r) => { // flat-topped flamboyant in bloom
    trunk(g, [[0, 0, 0], [0.2, 1.5, 0], [0.1, 2.5, 0.2]], 0.25, 0.2, '#74604e');
    for (let i = 0; i < 5; i++) { const a = i * 1.26; g.bar([0.1, 2.3, 0.2], [Math.sin(a) * 2.6, 4.2, Math.cos(a) * 2.6], 0.12, 5, '#6b5746', { r1: 0.05 }); }
    crown(g, r, 0, 4.4, 0, 3.8, 0.95, 40, 2.1, ['#d8482b', '#e8662e', '#c63a2a', '#5f8f35'], 0.9); crown(g, r, 0, 4.0, 0, 3.2, 0.7, 14, 1.9, ['#4f7d2e', '#5f8f35'], 0.8);
  }, { r: 0.32, h: 3.2, far: (g, r) => { g.bar([0, 0, 0], [0, 3, 0], 0.25, 4, '#74604e', { cap: false }); crown(g, r, 0, 4.3, 0, 3.3, 0.9, 12, 3.4, ['#d8482b', '#e8662e', '#c63a2a', '#5f8f35'], 0.8); } });
  defFoliage('pine', (g, r) => {
    trunk(g, [[0, 0, 0], [0.05, 4, 0], [0, 9, 0]], 0.26, 0.06, '#5a4738');
    for (let l = 0; l < 10; l++) {
      const y = 1.9 + l * 0.78, R = 2.5 * (1 - l / 11), n = 9, tw = l * 0.7; let prev = null;
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * TAU + tw, k = 1 + 0.16 * Math.sin(i * 2.4 + l), c = shade(l % 2 ? '#3a6342' : '#2f5239', 0.8 + l * 0.05), sn = Math.sin(a), cs = Math.cos(a);
        const row = [[0.12, 0.62, 0.05], [R * k, -R * 0.42, 0.94]].map(([d, dy, u]) => g.vert(sn * d, y + dy, cs * d, sn * 0.75, 0.62, cs * 0.75, shade(c, u > 0.5 ? 1.15 : 0.6), { uv: [0.01 + u * 0.48, 0.01 + (i % 2) * 0.48], aW: [u * 0.7] }));
        if (prev) g.i.push(prev[0], prev[1], row[1], prev[0], row[1], row[0]); prev = row;
      }
    }
  }, { r: 0.3, h: 7, far: (g) => { for (let l = 0; l < 3; l++) g.cyl(0, 1.5 + l * 2.4, 0, 2.3 - l * 0.55, 0.05, 3.3, 6, shade('#35593b', 0.8 + l * 0.12), { cap: false }); } });
  defFoliage('bush', (g, r) => { crown(g, r, 0, 0.55, 0, 0.85, 0.65, 15, 1.15, ['#4c7a30', '#5d8a35', '#3e692b'], 0.35); }, { range: 170, shadow: false });
  defFoliage('hedge', (g, r) => { for (let i = 0; i < 4; i++) crown(g, r, (i - 1.5) * 0.8, 0.6, 0, 0.62, 0.62, 9, 0.98, ['#3f6b2c', '#4c7a30'], 0.15); }, { range: 190, shadow: false });
  defFoliage('fern', (g, r) => { // a low ring of arching fronds round a taller heart
    for (let i = 0; i < 17; i++) {
      const low = i < 10, a = (low ? i / 10 : (i - 9.6) / 7) * TAU + r.range(-0.17, 0.17), L = low ? r.range(0.95, 1.2) : r.range(0.72, 0.92), c = r.pick(['#6f9f3c', '#5f9138', '#83b048']), dx = Math.sin(a), dz = Math.cos(a), sg = 5; let pr = null;
      for (let s = 0; s <= sg; s++) {
        const t = s / sg, out = L * t * (low ? 1 - 0.1 * t : 0.62), y = 0.03 + L * (low ? 1.12 * t - 0.98 * t * t : 1.32 * t - 0.62 * t * t), w = L * 0.215 * (0.34 + 0.66 * Math.sin(Math.min(1, t * 1.05 + 0.1) * Math.PI));
        const row = [[-1, -0.2], [0, 0], [1, -0.2]].map(([k, d]) => g.vert(dx * out + dz * w * k, y + d * w, dz * out - dx * w * k, dx * 0.3 + dz * 0.25 * k, 0.88, dz * 0.3 - dx * 0.25 * k, shade(c, 0.5 + 0.62 * t), { uv: [0.51 + t * 0.4, 0.75 + k * 0.085], aW: [t * 0.4] }));
        if (pr) for (let k = 0; k < 2; k++) g.i.push(pr[k], row[k], row[k + 1], pr[k], row[k + 1], pr[k + 1]); pr = row;
      }
    }
  }, { range: 120, shadow: false });
  defFoliage('snag', (g) => { trunk(g, [[0, 0, 0], [0.2, 1.6, 0.1], [0, 3.4, 0.2], [0.4, 4.6, 0]], 0.2, 0.04, '#3b3432'); for (const [y, a, l] of [[1.9, 1, 1.5], [2.7, 3.3, 1.3], [3.3, 5, 1]]) g.bar([0.1, y, 0.1], [Math.sin(a) * l, y + 0.9, Math.cos(a) * l], 0.07, 5, '#35302e', { r1: 0.02 }); }, { r: 0.22, h: 4 });
}

/* ------------------------------------------------------------------ furniture */

function buildFurniture() {
  def('lamp', (g) => { plain(g, 0.5, 0.6); g.cyl(0, 0, 0, 0.16, 0.13, 0.7, 8, dark); g.cyl(0, 0.7, 0, 0.085, 0.06, 6.6, 8, steel); g.bar([0, 7.2, 0], [0, 7.62, 1.9], 0.05, 6, steel); g.box(0, 7.52, 2.1, 0.26, 0.12, 0.72, dark); glow(g, 9); g.box(0, 7.47, 2.12, 0.2, 0.05, 0.6, '#ffd9a0', { bottom: true }); }, { r: 0.16, h: 7.4, brk: 6.5, mass: 160, light: { dz: 2.0, r: 17, c: [1.0, 0.7, 0.4], k: 1.0 } });
  def('lampB', (g) => { plain(g, 0.5, 0.6); g.cyl(0, 0, 0, 0.13, 0.1, 0.5, 8, '#1d3a3c'); g.cyl(0, 0.5, 0, 0.06, 0.05, 3.1, 8, '#1d3a3c'); glow(g, 6); g.sphere(0, 3.82, 0, 0.24, 0.26, 0.24, 10, 8, '#ffe3b8'); plain(g, 0.5, 0.6); g.cyl(0, 4.04, 0, 0.2, 0.05, 0.12, 8, '#1d3a3c'); }, { r: 0.14, h: 3.9, brk: 4.5, mass: 70, light: { dz: 0, r: 11, c: [1.0, 0.78, 0.5], k: 0.8 } });
  def('lampH', (g) => { plain(g, 0.5, 0.6); g.cyl(0, 0, 0, 0.14, 0.08, 9.4, 8, '#59636a'); g.bar([0, 9.3, 0], [0, 9.6, 2.6], 0.06, 6, '#59636a'); g.box(0, 9.5, 2.8, 0.3, 0.12, 0.8, dark); glow(g, 10); g.box(0, 9.45, 2.8, 0.24, 0.05, 0.7, '#dfeaff', { bottom: true }); }, { r: 0.18, h: 9, brk: 8, mass: 220, light: { dz: 2.8, r: 24, c: [0.72, 0.84, 1.0], k: 0.85 } });
  def('signal', (g) => { plain(g, 0.5, 0.5); g.cyl(0, 0, 0, 0.13, 0.09, 5.9, 8, dark); g.bar([0, 5.7, 0], [0, 5.9, 5.2], 0.07, 6, dark); const head = (y, z) => { g.box(0, y, z, 0.36, 1.05, 0.3, '#15191b', { bottom: true }); g.box(0.19, y - 0.06, z, 0.03, 1.17, 0.5, '#101415'); }; head(5.0, 4.9); head(2.7, 0.24); }, { r: 0.2, h: 5.7, brk: 8.5, mass: 260 });
  def('hydrant', (g) => { plain(g, 0.45, 0.2); g.cyl(0, 0, 0, 0.17, 0.17, 0.1, 10, '#1d6f73'); g.cyl(0, 0.1, 0, 0.115, 0.115, 0.5, 10, '#2aa198'); g.sphere(0, 0.62, 0, 0.13, 0.12, 0.13, 10, 6, '#2aa198'); g.bar([-0.2, 0.42, 0], [0.2, 0.42, 0], 0.055, 8, '#e8e2d2'); }, { r: 0.2, h: 0.75, brk: 4, mass: 60, range: 130, fx: 'geyser' });
  def('bin', (g) => { plain(g, 0.7, 0.2); g.cyl(0, 0, 0, 0.27, 0.31, 0.92, 10, '#31555a'); g.cyl(0, 0.92, 0, 0.33, 0.28, 0.12, 10, '#26383b'); }, { r: 0.3, h: 1, brk: 2.4, mass: 18, range: 150, fx: 'litter' });
  def('bench', (g) => { plain(g, 0.8); for (let i = 0; i < 4; i++) g.box(0, 0.44, -0.18 + i * 0.13, 1.8, 0.05, 0.1, '#9a6a3f'); for (let i = 0; i < 3; i++) g.box(0, 0.6 + i * 0.15, -0.27 - i * 0.03, 1.8, 0.1, 0.05, '#9a6a3f'); plain(g, 0.5, 0.5); for (const s of [-0.75, 0.75]) { g.box(s, 0, 0, 0.07, 0.44, 0.46, dark); g.box(s, 0.44, -0.28, 0.07, 0.6, 0.06, dark); } }, { box: [1.8, 0.6], h: 0.95, brk: 3.6, mass: 60, range: 150 });
  def('post', (g) => { plain(g, 0.5, 0.1); g.box(0, 0.1, 0, 0.56, 0.95, 0.5, '#e0a526'); g.cyl(0, 1.05, 0, 0.28, 0.25, 0.14, 12, '#e0a526'); g.box(0, 0.78, 0.26, 0.4, 0.06, 0.03, dark); g.box(0, 0, 0, 0.6, 0.1, 0.54, dark); }, { r: 0.32, h: 1.2, brk: 3.6, mass: 70, range: 150 });
  def('news', (g) => { plain(g, 0.6, 0.1); for (const [x, c] of [[-0.5, '#c94f3a'], [0, '#3d7fa6'], [0.5, '#e8e2d2']]) { g.box(x, 0.32, 0, 0.44, 0.72, 0.4, c); g.box(x, 0.62, 0.205, 0.34, 0.3, 0.02, '#1b2023'); g.box(x, 0, 0, 0.08, 0.32, 0.3, dark); } }, { box: [1.5, 0.45], h: 1.05, brk: 2.6, mass: 34, range: 140, fx: 'paper' });
  def('meter', (g) => { plain(g, 0.45, 0.6); g.cyl(0, 0, 0, 0.035, 0.035, 1.05, 6, steel); g.box(0, 1.05, 0, 0.15, 0.3, 0.12, '#6c7a80'); g.cyl(0, 1.35, 0, 0.075, 0.04, 0.05, 8, '#6c7a80'); }, { r: 0.08, h: 1.4, brk: 2, mass: 14, range: 110 });
  def('cone', (g) => { plain(g, 0.7); g.box(0, 0, 0, 0.4, 0.05, 0.4, '#d9592c'); g.cyl(0, 0.05, 0, 0.15, 0.09, 0.28, 10, '#e8662e', { cap: false }); g.cyl(0, 0.33, 0, 0.09, 0.066, 0.13, 10, '#f2ede2', { cap: false }); g.cyl(0, 0.46, 0, 0.066, 0.025, 0.2, 10, '#e8662e'); }, { r: 0.2, h: 0.65, brk: 0.6, mass: 3, range: 120 });
  def('barrier', (g) => { plain(g, 0.8); g.box(0, 0.62, 0, 2.2, 0.3, 0.06, '#f2ede2'); for (let i = 0; i < 4; i++) g.box(-0.84 + i * 0.56, 0.62, 0, 0.26, 0.302, 0.064, '#e8662e'); for (const s of [-0.9, 0.9]) { g.beam([s, 0, 0.32], [s, 1, 0], 0.07, 0.07, '#b9b2a2'); g.beam([s, 0, -0.32], [s, 1, 0], 0.07, 0.07, '#b9b2a2'); } }, { box: [2.2, 0.5], h: 1, brk: 1.4, mass: 20, range: 160 });
  def('dumpster', (g) => { plain(g, 0.6, 0.3); g.box(0, 0.15, 0, 1.9, 1.05, 1.1, '#2f6b52', { taperZ: 1.12 }); g.box(0, 1.2, 0, 1.96, 0.08, 1.26, '#1f3a30'); for (const s of [-0.8, 0.8]) g.box(s, 0, 0.3, 0.12, 0.15, 0.12, dark); }, { box: [1.95, 1.2], h: 1.3, mass: 400 });
  def('planter', (g) => { plain(g, 0.9); g.box(0, 0, 0, 1.7, 0.55, 1.7, '#c9bda6', { taper: 1.06 }); g.box(0, 0.5, 0, 1.6, 0.08, 1.6, '#3a2f26'); }, { box: [1.8, 1.8], h: 0.6 });
  def('table', (g) => { plain(g, 0.6); g.cyl(0, 0, 0, 0.24, 0.24, 0.03, 10, dark); g.cyl(0, 0, 0, 0.03, 0.03, 2.35, 6, '#d8d0c0'); g.cyl(0, 0.72, 0, 0.44, 0.44, 0.04, 14, '#f2ede2'); for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, b = ((i + 1) / 8) * TAU, c = i % 2 ? '#f2ede2' : '#d8523a'; g.tri3([0, 2.55, 0], [Math.sin(a) * 1.35, 2.12, Math.cos(a) * 1.35], [Math.sin(b) * 1.35, 2.12, Math.cos(b) * 1.35], c); g.tri3([0, 2.53, 0], [Math.sin(b) * 1.35, 2.1, Math.cos(b) * 1.35], [Math.sin(a) * 1.35, 2.1, Math.cos(a) * 1.35], shade(c, 0.6)); } for (const a of [0.5, 2.6, 4.7]) { const x = Math.sin(a) * 0.8, z = Math.cos(a) * 0.8; g.box(x, 0.42, z, 0.38, 0.04, 0.38, '#5b8fb0', { yaw: a }); g.box(x + Math.sin(a) * 0.19, 0.42, z + Math.cos(a) * 0.19, 0.38, 0.42, 0.03, '#5b8fb0', { yaw: a }); g.cyl(x, 0, z, 0.03, 0.03, 0.42, 5, dark); } }, { r: 0.8, h: 1, brk: 2, mass: 26, range: 150 });
  def('shelter', (g) => { plain(g, 0.4, 0.5); for (const x of [-1.9, 1.9]) for (const z of [-0.6, 0.6]) g.box(x, 0, z, 0.08, 2.5, 0.08, dark); g.box(0, 2.5, 0, 4.2, 0.12, 1.6, '#1f8a86'); g.set('aS', 0, 0, 0.06, 0.5); g.box(0, 0.4, -0.62, 3.7, 1.9, 0.04, '#5b7a80'); plain(g, 0.8); g.box(0, 0.45, -0.3, 2.6, 0.07, 0.4, '#9a6a3f'); glow(g, 1.6); g.box(1.93, 0.5, 0, 0.06, 1.7, 1.0, '#ffe3b8'); }, { box: [4.2, 1.5], h: 2.6 });
  def('bollard', (g) => { plain(g, 0.6, 0.3); g.cyl(0, 0, 0, 0.13, 0.13, 0.85, 8, '#efe6d0'); g.cyl(0, 0.62, 0, 0.135, 0.135, 0.12, 8, '#d8523a'); }, { r: 0.15, h: 0.9, range: 120 });
  def('crate', (g) => { plain(g, 0.9); g.box(0, 0, 0, 1.1, 1.1, 1.1, '#a9834f'); for (const y of [0, 0.96]) { g.box(0, y, 0, 1.16, 0.14, 1.16, '#8a673a'); } for (const x of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) g.box(x, 0, z, 0.16, 1.1, 0.16, '#8a673a'); }, { box: [1.15, 1.15], h: 1.1, brk: 3.4, mass: 40, range: 170, fx: 'wood' });
  def('barrel', (g) => { plain(g, 0.5, 0.35); g.cyl(0, 0, 0, 0.31, 0.31, 0.9, 12, '#c4402c'); g.cyl(0, 0.28, 0, 0.325, 0.325, 0.05, 12, '#8f2c1e'); g.cyl(0, 0.6, 0, 0.325, 0.325, 0.05, 12, '#8f2c1e'); g.cyl(0, 0.38, 0, 0.314, 0.314, 0.16, 12, '#efe6d0', { cap: false }); }, { r: 0.33, h: 0.95, brk: 3, mass: 40, range: 170, fx: 'explode' });
  def('pallet', (g) => { plain(g, 0.95); for (let i = 0; i < 5; i++) g.box(-0.5 + i * 0.25, 0.1, 0, 0.18, 0.03, 1.1, '#b08a58'); for (const z of [-0.45, 0, 0.45]) g.box(0, 0, z, 1.15, 0.1, 0.1, '#8a673a'); }, { r: 0.5, h: 0.15, range: 110, ghost: true });
  def('tyres', (g) => { plain(g, 0.95); for (let i = 0; i < 4; i++) { g.cyl((i % 2) * 0.05, i * 0.24, 0, 0.36, 0.36, 0.23, 12, '#1a1c1e', { cap: false }); g.cyl((i % 2) * 0.05, i * 0.24 + 0.23, 0, 0.36, 0.2, 0.001, 12, '#232628', { cap: false }); } }, { r: 0.38, h: 0.95, brk: 2.4, mass: 30, range: 140 });
  def('parasol', (g) => { plain(g, 0.8); g.cyl(0, 0, 0, 0.03, 0.03, 2.3, 6, '#f2ede2'); for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU, b = ((i + 1) / 10) * TAU, c = i % 2 ? '#f2ede2' : '#1f9d94'; g.tri3([0, 2.55, 0], [Math.sin(a) * 1.5, 2.0, Math.cos(a) * 1.5], [Math.sin(b) * 1.5, 2.0, Math.cos(b) * 1.5], c); g.tri3([0, 2.53, 0], [Math.sin(b) * 1.5, 1.98, Math.cos(b) * 1.5], [Math.sin(a) * 1.5, 1.98, Math.cos(a) * 1.5], shade(c, 0.55)); } for (const s of [-0.9, 0.9]) { g.box(s, 0.28, 0.3, 0.62, 0.06, 1.3, '#efe0c0'); g.beam([s, 0.3, -0.3], [s, 0.75, -0.8], 0.62, 0.05, '#efe0c0'); for (const z of [0, 0.8]) g.box(s, 0, z, 0.5, 0.28, 0.05, '#c9b48a'); } }, { r: 0.9, h: 1, brk: 1.4, mass: 14, range: 230 });
  def('rock', (g) => { plain(g, 0.95); g.sphere(0, 0.35, 0, 1.2, 0.85, 1.0, 8, 6, '#3d3a3c', { wobble: 0.55, seed: 3 }); g.sphere(0.8, 0.15, 0.5, 0.6, 0.45, 0.6, 7, 5, '#454143', { wobble: 0.5, seed: 9 }); }, { r: 1, h: 0.9, range: 380 });
  def('vent', (g) => { plain(g, 0.5, 0.4); g.box(0, 0, 0, 1.5, 1.0, 1.2, '#b9bfc0'); g.cyl(0, 1.0, 0, 0.45, 0.45, 0.1, 12, '#50585b'); g.box(0, 0.2, 0.61, 1.2, 0.6, 0.02, '#7c8587'); }, { range: 300 });
  def('cabinet', (g) => { plain(g, 0.6, 0.2); g.box(0, 0, 0, 0.9, 1.3, 0.45, '#8fa39a'); g.box(0, 0.1, 0.23, 0.02, 1.1, 0.01, dark); }, { box: [0.9, 0.45], h: 1.3, brk: 6, mass: 90, range: 130 });
  def('sign', (g) => { plain(g, 0.5, 0.4); g.cyl(0, 0, 0, 0.035, 0.035, 2.6, 6, steel); g.box(0, 1.95, 0.05, 0.62, 0.62, 0.03, '#f2ede2'); g.box(0, 2.02, 0.068, 0.46, 0.46, 0.012, '#1f7f9d'); g.box(0, 2.18, 0.077, 0.3, 0.08, 0.01, '#f2ede2'); }, { r: 0.08, h: 2.4, brk: 2, mass: 14, range: 140 });
}

/* ------------------------------------------------------------------ placement */

export function initProps() { buildFoliage(); buildFurniture(); }

/** Queue one prop. Colliders, breakage and lamp light follow from its definition. */
export function place(type, x, y, z, yaw = 0, s = 1) {
  const d = defs[type], key = `${type}|${Math.floor(x / CH)}|${Math.floor(z / CH)}`;
  let g = groups.get(key); if (!g) groups.set(key, (g = { type, list: [], cx: 0, cz: 0 }));
  const it = { type, x, y, z, yaw, s, g, i: g.list.length, broken: false }; g.list.push(it);
  if (!d.ghost && (d.r || d.box)) {
    const c = { x, z, y0: y - 0.5, y1: y + d.h * s, yaw, see: d.foliage || d.h < 1.4 || !!d.r };
    if (d.box) { c.hx = (d.box[0] / 2) * s; c.hz = (d.box[1] / 2) * s; } else c.r = d.r * s;
    if (d.brk) { c.brk = it; it.v = d.brk; it.mass = d.mass; c.noStand = d.h < 1; } if (d.foliage || !d.box) c.noStand = true;
    it.col = addCollider(c); if (d.brk) breakables.push(it);
  }
  if (d.light) { const L = d.light; it.lamp = { x: x + Math.sin(yaw) * L.dz, z: z + Math.cos(yaw) * L.dz, y, r: L.r, c: L.c, k: L.k }; lamps.push(it.lamp); }
  return it;
}

/** Pull up everything planted inside a circle, before the instances are built. */
export function uproot(x, z, r) {
  for (const [key, g] of groups) { const keep = []; for (const it of g.list) { if (Math.hypot(it.x - x, it.z - z) > r) { it.i = keep.length; keep.push(it); continue; } if (it.col) removeCollider(it.col); if (it.lamp) lamps.splice(lamps.indexOf(it.lamp), 1); const b = breakables.indexOf(it); if (b >= 0) breakables.splice(b, 1); } g.list = keep; if (!keep.length) groups.delete(key); }
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
export const props = { list: [], root: null, material: null, foliage: null };

export function buildProps(scene, staticMat) {
  const tex = leafTexture(), fol = makeFoliageMaterial(); fol.map = tex; fol.alphaTest = 0.42; fol.alphaToCoverage = true;
  props.material = staticMat; props.foliage = fol; props.root = new THREE.Group(); scene.add(props.root);
  for (const g of groups.values()) {
    const d = defs[g.type], m = new THREE.InstancedMesh(d.geo, d.foliage ? fol : staticMat, g.list.length);
    g.list.forEach((it, i) => { m.setMatrixAt(i, _m.compose(_p.set(it.x, it.y, it.z), _q.setFromAxisAngle(Y, it.yaw), _s.setScalar(it.s))); g.cx += it.x; g.cz += it.z; });
    g.cx /= g.list.length; g.cz /= g.list.length; m.computeBoundingSphere(); m.castShadow = d.shadow; m.receiveShadow = true; m.matrixAutoUpdate = false;
    g.mesh = m; g.range = d.range; g.shadow = d.shadow; props.root.add(m); props.list.push(g);
    if (d.far) { const f = (g.farMesh = new THREE.InstancedMesh(d.far, fol, g.list.length)); f.instanceMatrix = m.instanceMatrix; f.computeBoundingSphere(); f.receiveShadow = true; f.castShadow = true; f.matrixAutoUpdate = false; props.root.add(f); }
  }
  return props;
}

/** Distance culling, a slice per frame. */
let cursor = 0; const seen = { x: 1e6, z: 0 };
export function updateProps(cam, scale = 1, all = false, shade = 1) {
  const L = props.list, jump = Math.hypot(cam.x - seen.x, cam.z - seen.z) > 22; seen.x = cam.x; seen.z = cam.z; const n = all || jump ? L.length : Math.ceil(L.length / 12);
  for (let k = 0; k < n; k++) {
    const g = L[cursor = (cursor + 1) % L.length], d = Math.hypot(g.cx - cam.x, g.cz - cam.z) - 70 + Math.max(0, cam.y - 40) * 0.3;
    g.mesh.visible = d < g.range * scale; g.mesh.castShadow = g.shadow && d < (defs[g.type].foliage ? 260 : 90) * scale * shade;
    if (g.farMesh) { g.farMesh.visible = !g.mesh.visible && d < 1700; g.farMesh.castShadow = d < 420 * scale * shade; }
  }
}

/** Remove an instance from the street; the caller sends a loose copy flying. */
export function breakProp(it) {
  if (it.broken) return null; it.broken = true;
  if (it.col) removeCollider(it.col);
  it.g.mesh.setMatrixAt(it.i, ZERO); it.g.mesh.instanceMatrix.needsUpdate = true;
  if (it.lamp) { stampLamp(it.lamp, -1); }
  return defs[it.type];
}
export function mendProps(px, pz, far = 260) {
  for (const it of breakables) if (it.broken && Math.hypot(it.x - px, it.z - pz) > far) {
    it.broken = false; it.g.mesh.setMatrixAt(it.i, _m.compose(_p.set(it.x, it.y, it.z), _q.setFromAxisAngle(Y, it.yaw), _s.setScalar(it.s))); it.g.mesh.instanceMatrix.needsUpdate = true;
    if (it.col) addCollider(it.col); if (it.lamp) stampLamp(it.lamp, 1);
  }
}
export const propGeo = (t) => defs[t].geo;

/* ------------------------------------------------------------------ lamp light map */

const LM = 1024, lampH = new Uint16Array(LM * LM * 4), HF = THREE.DataUtils; let lampF = null, lampTex = null, lampDirty = false; // lampF: exact values, only while all of them are being added up
function stampLamp(l, sign) {
  const px = (l.x + 1024) / 2, pz = (l.z + 1024) / 2, R = l.r / 2, k = (l.k ?? 1) * sign;
  for (let j = Math.max(0, Math.floor(pz - R)); j <= Math.min(LM - 1, pz + R); j++) for (let i = Math.max(0, Math.floor(px - R)); i <= Math.min(LM - 1, px + R); i++) {
    const d = Math.hypot(i + 0.5 - px, j + 0.5 - pz) / R; if (d >= 1) continue;
    const f = k * (1 - d * d) * (1 - d * d) / (1 + 2.2 * d * d), q = (j * LM + i) * 4;
    if (lampF) { lampF[q] += l.c[0] * f; lampF[q + 1] += l.c[1] * f; lampF[q + 2] += l.c[2] * f; lampF[q + 3] = Math.max(lampF[q + 3], l.y); continue; }
    for (let c = 0; c < 3; c++) lampH[q + c] = HF.toHalfFloat(Math.max(0, HF.fromHalfFloat(lampH[q + c]) + l.c[c] * f)); if (sign > 0) lampH[q + 3] = HF.toHalfFloat(Math.max(HF.fromHalfFloat(lampH[q + 3]), l.y));
  }
  lampDirty = true;
}
export function buildLampMap() {
  lampF = new Float32Array(LM * LM * 4); for (const l of lamps) stampLamp(l, 1);
  // carry ground height one texel outward so filtering at a pool's edge stays level
  if (globalThis.Float16Array) new Float16Array(lampH.buffer).set(lampF); else for (let i = 0; i < LM * LM * 4; i++) lampH[i] = HF.toHalfFloat(lampF[i]); lampF = null;
  lampTex = new THREE.DataTexture(lampH, LM, LM, THREE.RGBAFormat, THREE.HalfFloatType); lampTex.magFilter = lampTex.minFilter = THREE.LinearFilter; lampTex.needsUpdate = true;
  U.uLamp.value = lampTex; lampDirty = false;
}
export function flushLampMap() { if (lampDirty && lampTex) { lampTex.needsUpdate = true; lampDirty = false; } }
export { rgb };
