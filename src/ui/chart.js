import { HALF, VOLCANO, blocks, edges } from '../world/layout.js';
import { heightAt, slopeAt, isTown } from '../world/terrain.js';
import { footprints } from '../world/city.js';
import { clamp, lerp } from '../core/util.js';

/** The sea chart of Isla Cindra. One painter draws both the radar and the full map. */
const N = 512, mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const INK = { road: '#a9b8b2', casing: '#0d181b', hwy: '#e2ad4e', build: '#2f474c', park: '#24463a', coast: 'rgba(143,227,210,.55)' };

export class Chart {
  /** Heavy lifting happens once, while the game loads. */
  constructor() {
    const c = (this.base = document.createElement('canvas')); c.width = c.height = N; const x = c.getContext('2d'), im = x.createImageData(N, N), k = (HALF * 2) / N, H = new Float32Array((N + 1) * (N + 1)); for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) H[j * (N + 1) + i] = heightAt(-HALF + i * k, -HALF + j * k);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const h = H[j * (N + 1) + i], X = -HALF + i * k, Z = -HALF + j * k, hx = H[j * (N + 1) + i + 1] - h, hz = H[(j + 1) * (N + 1) + i] - h, sh = clamp(0.5 + (hx + hz) * 0.06, 0.12, 1); let q; if (h < 0) q = mix([19, 52, 63], [8, 22, 30], clamp(-h / 14)); else { const r = Math.hypot(X - VOLCANO.x, Z - VOLCANO.z), sl = Math.hypot(hx, hz) / k; q = h < 2.4 || (Z > 522 && X < 250 && X > -560) ? mix([54, 52, 54], [128, 111, 74], clamp((r - 540) / 220)) : isTown(X, Z) ? [30, 43, 47] : mix([44, 66, 54], [70, 66, 60], clamp(sl * 1.2 + (h - 60) / 160)); if (r < VOLCANO.R * 0.7) q = mix(q, [58, 50, 50], clamp(1.3 - r / (VOLCANO.R * 0.6))); if (r < VOLCANO.rim * 0.9) q = mix([170, 62, 28], [74, 44, 38], clamp(r / VOLCANO.rim)); q = isTown(X, Z) ? q : q.map((v) => v * (0.62 + sh * 0.76)); } const o = (j * N + i) * 4; im.data[o] = q[0]; im.data[o + 1] = q[1]; im.data[o + 2] = q[2]; im.data[o + 3] = 255; } x.putImageData(im, 0, 0);
    // shoreline by marching squares, so it stays crisp at any zoom
    const P = (this.coast = new Path2D()), g = (i, j) => H[j * (N + 1) + i]; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = g(i, j), b = g(i + 1, j), d = g(i, j + 1), e = g(i + 1, j + 1), p = []; const at = (u, v, X0, Z0, X1, Z1) => { if (u > 0 === v > 0) return; const t = u / (u - v); p.push([-HALF + lerp(X0, X1, t) * k, -HALF + lerp(Z0, Z1, t) * k]); }; at(a, b, i, j, i + 1, j); at(b, e, i + 1, j, i + 1, j + 1); at(d, e, i, j + 1, i + 1, j + 1); at(a, d, i, j, i, j + 1); for (let q = 0; q + 1 < p.length; q += 2) { P.moveTo(...p[q]); P.lineTo(...p[q + 1]); } }
    this.roads = {}; for (const e of edges) { const r = (this.roads[e.type] ||= new Path2D()); e.pts.forEach((p, i) => (i ? r.lineTo(p.x, p.z) : r.moveTo(p.x, p.z))); }
    this.builds = new Path2D(); for (const [X, Z, w, d, yaw] of footprints) { const cs = Math.cos(yaw || 0), sn = Math.sin(yaw || 0); [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b], i) => { const lx = (a * w) / 2, lz = (b * d) / 2, px = X + lx * cs + lz * sn, pz = Z - lx * sn + lz * cs; if (i) this.builds.lineTo(px, pz); else this.builds.moveTo(px, pz); }); this.builds.closePath(); }
    this.parks = new Path2D(); for (const b of blocks) if (b.kind === 'park') this.parks.rect(b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0); void slopeAt;
  }
  /** o: { w, h, cx, cz, s: pixels per metre, rot, detail } */
  paint(c, o) {
    const { w, h, cx, cz, s, rot = 0 } = o; c.save(); c.translate(w / 2, o.cy ?? h / 2); c.rotate(rot); c.scale(s, s); c.translate(-cx, -cz); c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'; c.drawImage(this.base, -HALF, -HALF, HALF * 2, HALF * 2); c.lineCap = c.lineJoin = 'round'; c.strokeStyle = INK.coast; c.lineWidth = Math.max(1.2 / s, 0.8); c.stroke(this.coast); c.fillStyle = INK.park; c.fill(this.parks);
    if (o.detail !== false && s > 0.35) { c.fillStyle = INK.build; c.fill(this.builds); } const W = { ave: 15, st: 11, hwy: 14, hill: 8.5 }, min = 2.1 / s; c.strokeStyle = INK.casing; for (const k in this.roads) { c.lineWidth = Math.max(W[k], min) + 2.4 / s; c.stroke(this.roads[k]); } for (const k of ['hill', 'st', 'ave', 'hwy']) { if (!this.roads[k]) continue; c.strokeStyle = k === 'hwy' ? INK.hwy : k === 'hill' ? '#8d978c' : INK.road; c.lineWidth = Math.max(W[k] * 0.86, min); c.stroke(this.roads[k]); } if (o.route?.length > 1) { c.strokeStyle = 'rgba(7,16,19,.8)'; c.lineWidth = Math.max(9, 5.5 / s); c.beginPath(); o.route.forEach((p, i) => (i ? c.lineTo(p.x, p.z) : c.moveTo(p.x, p.z))); c.stroke(); c.strokeStyle = o.routeCol || '#ffc24a'; c.lineWidth = Math.max(6, 3.6 / s); c.stroke(); } o.over?.(c, s); c.restore();
  }
}

/** Small symbols, drawn upright in screen space. */
export function glyph(c, kind, x, y, r, col, a = 0) {
  c.save(); c.translate(x, y); c.lineJoin = 'round'; const edge = 'rgba(7,16,19,.92)', poly = (p) => { c.beginPath(); p.forEach(([u, v], i) => (i ? c.lineTo(u * r, v * r) : c.moveTo(u * r, v * r))); c.closePath(); }, badge = () => { c.beginPath(); c.arc(0, 0, r * 1.12, 0, 7); c.fillStyle = edge; c.fill(); c.lineWidth = r * 0.2; c.strokeStyle = col; c.stroke(); c.fillStyle = c.strokeStyle = col; };
  switch (kind) {
    case 'me': c.rotate(a); poly([[0, -1.25], [0.88, 0.95], [0, 0.45], [-0.88, 0.95]]); c.fillStyle = '#f4eddc'; c.strokeStyle = edge; c.lineWidth = r * 0.42; c.stroke(); c.fill(); break;
    case 'goal': poly([[0, -1.2], [1.2, 0], [0, 1.2], [-1.2, 0]]); c.fillStyle = col; c.strokeStyle = edge; c.lineWidth = r * 0.5; c.stroke(); c.fill(); break;
    case 'dot': c.beginPath(); c.arc(0, 0, r * 0.62, 0, 7); c.fillStyle = col; c.strokeStyle = edge; c.lineWidth = r * 0.4; c.stroke(); c.fill(); break;
    case 'up': poly([[0, -0.8], [0.8, 0.6], [-0.8, 0.6]]); c.fillStyle = col; c.strokeStyle = edge; c.lineWidth = r * 0.4; c.stroke(); c.fill(); break; case 'down': poly([[0, 0.8], [0.8, -0.6], [-0.8, -0.6]]); c.fillStyle = col; c.strokeStyle = edge; c.lineWidth = r * 0.4; c.stroke(); c.fill(); break;
    case 'pin': c.beginPath(); c.arc(0, -r * 0.75, r * 0.85, Math.PI * 0.83, Math.PI * 0.17); c.lineTo(0, r * 1.05); c.closePath(); c.fillStyle = col; c.strokeStyle = edge; c.lineWidth = r * 0.4; c.stroke(); c.fill(); c.beginPath(); c.arc(0, -r * 0.75, r * 0.32, 0, 7); c.fillStyle = edge; c.fill(); break;
    case 'letter': badge(); c.lineWidth = r * 0.15; c.strokeRect(-0.62 * r, -0.42 * r, 1.24 * r, 0.86 * r); c.beginPath(); c.moveTo(-0.62 * r, -0.4 * r); c.lineTo(0, 0.12 * r); c.lineTo(0.62 * r, -0.4 * r); c.stroke(); break;
    case 'home': badge(); poly([[0, -0.68], [0.68, -0.05], [0.45, -0.05], [0.45, 0.58], [-0.45, 0.58], [-0.45, -0.05], [-0.68, -0.05]]); c.fill(); break; case 'gun': badge(); poly([[-0.65, -0.35], [0.7, -0.35], [0.7, 0.05], [-0.05, 0.05], [-0.2, 0.55], [-0.6, 0.55], [-0.45, 0.05], [-0.65, 0.05]]); c.fill(); break;
    case 'shirt': badge(); poly([[-0.25, -0.55], [0.25, -0.55], [0.72, -0.25], [0.52, 0.1], [0.38, 0], [0.38, 0.6], [-0.38, 0.6], [-0.38, 0], [-0.52, 0.1], [-0.72, -0.25]]); c.fill(); break; case 'spray': badge(); c.fillRect(-0.32 * r, -0.2 * r, 0.64 * r, 0.8 * r); c.fillRect(-0.15 * r, -0.5 * r, 0.3 * r, 0.24 * r); for (const [u, v] of [[0.45, -0.55], [0.65, -0.35], [0.65, -0.7]]) { c.beginPath(); c.arc(u * r, v * r, 0.09 * r, 0, 7); c.fill(); } break;
    case 'food': badge(); c.beginPath(); c.arc(0, 0.02 * r, 0.6 * r, 0, Math.PI); c.fill(); c.lineWidth = 0.13 * r; c.beginPath(); c.moveTo(-0.1 * r, -0.05 * r); c.lineTo(0.35 * r, -0.72 * r); c.moveTo(0.18 * r, -0.05 * r); c.lineTo(0.62 * r, -0.6 * r); c.stroke(); break; case 'flag': badge(); c.fillRect(-0.45 * r, -0.65 * r, 0.14 * r, 1.3 * r); poly([[-0.31, -0.65], [0.62, -0.35], [-0.31, 0]]); c.fill(); break;
    case 'cross': badge(); c.fillRect(-0.18 * r, -0.6 * r, 0.36 * r, 1.2 * r); c.fillRect(-0.6 * r, -0.18 * r, 1.2 * r, 0.36 * r); break; case 'star': badge(); poly([[0, -0.72], [0.62, -0.42], [0.5, 0.32], [0, 0.72], [-0.5, 0.32], [-0.62, -0.42]]); c.fill(); break; case 'taxi': badge(); c.fillRect(-0.62 * r, -0.02 * r, 1.24 * r, 0.42 * r); poly([[-0.38, 0], [-0.22, -0.4], [0.22, -0.4], [0.38, 0]]); c.fill(); break; case 'heli': badge(); c.lineWidth = r * 0.16; c.beginPath(); c.moveTo(-0.6 * r, -0.4 * r); c.lineTo(0.6 * r, -0.4 * r); c.stroke(); c.beginPath(); c.ellipse(0, 0.12 * r, 0.42 * r, 0.32 * r, 0, 0, 7); c.fill(); break; case 'ramp': badge(); poly([[-0.65, 0.45], [0.62, 0.45], [0.62, -0.45]]); c.fill(); break;
    case 'plane': badge(); poly([[0, -0.76], [0.12, -0.5], [0.13, -0.2], [0.74, 0.16], [0.74, 0.34], [0.12, 0.16], [0.09, 0.46], [0.3, 0.6], [0.3, 0.72], [-0.3, 0.72], [-0.3, 0.6], [-0.09, 0.46], [-0.12, 0.16], [-0.74, 0.34], [-0.74, 0.16], [-0.13, -0.2], [-0.12, -0.5]]); c.fill(); break;
    case 'boat': badge(); poly([[-0.7, 0.14], [0.74, 0.14], [0.42, 0.56], [-0.5, 0.56]]); c.fill(); poly([[-0.02, -0.7], [-0.02, 0.02], [0.52, 0.02]]); c.fill(); poly([[-0.16, -0.5], [-0.16, 0.02], [-0.54, 0.02]]); c.fill(); break;
    case 'balloon': badge(); c.beginPath(); c.arc(0, -0.2 * r, 0.48 * r, 0, 7); c.fill(); poly([[-0.34, 0.1], [0.34, 0.1], [0.13, 0.42], [-0.13, 0.42]]); c.fill(); c.fillRect(-0.14 * r, 0.48 * r, 0.28 * r, 0.2 * r); break;
    case 'wheel': badge(); c.lineWidth = r * 0.27; c.beginPath(); c.arc(0, 0, 0.5 * r, 0, 7); c.stroke(); c.beginPath(); c.arc(0, 0, 0.15 * r, 0, 7); c.fill(); break;
    case 'cone': badge(); poly([[-0.33, 0], [0.33, 0], [0, 0.74]]); c.fill(); c.beginPath(); c.arc(0, -0.27 * r, 0.38 * r, 0, 7); c.fill(); break;
    case 'chest': badge(); c.fillRect(-0.62 * r, -0.02 * r, 1.24 * r, 0.52 * r); c.beginPath(); c.moveTo(-0.62 * r, -0.12 * r); c.quadraticCurveTo(-0.6 * r, -0.58 * r, -0.2 * r, -0.58 * r); c.lineTo(0.2 * r, -0.58 * r); c.quadraticCurveTo(0.6 * r, -0.58 * r, 0.62 * r, -0.12 * r); c.closePath(); c.fill(); c.fillStyle = edge; c.fillRect(-0.12 * r, -0.16 * r, 0.24 * r, 0.32 * r); break;
    case 'cat': badge(); poly([[-0.56, -0.66], [-0.14, -0.36], [0.14, -0.36], [0.56, -0.66], [0.58, 0.1], [0.3, 0.5], [-0.3, 0.5], [-0.58, 0.1]]); c.fill(); c.fillStyle = edge; for (const u of [-0.24, 0.24]) { c.beginPath(); c.arc(u * r, 0, 0.1 * r, 0, 7); c.fill(); } break;
    case 'paw': badge(); c.beginPath(); c.ellipse(0, 0.26 * r, 0.36 * r, 0.3 * r, 0, 0, 7); c.fill(); for (const [u, v] of [[-0.5, -0.06], [-0.2, -0.42], [0.2, -0.42], [0.5, -0.06]]) { c.beginPath(); c.arc(u * r, v * r, 0.16 * r, 0, 7); c.fill(); } break;
    case 'what': badge(); c.font = `900 ${r * 1.55}px "Big Shoulders"`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('?', 0, r * 0.08); break;
    case 'sight': badge(); c.beginPath(); for (let i = 0; i < 10; i++) { const u = (i / 10) * Math.PI * 2 - Math.PI / 2, k = i % 2 ? 0.32 : 0.76; c[i ? 'lineTo' : 'moveTo'](Math.cos(u) * k * r, Math.sin(u) * k * r); } c.closePath(); c.fill(); break;
    case 'lift': badge(); poly([[0, -0.7], [0.5, -0.12], [0.18, -0.12], [0.18, 0.6], [-0.18, 0.6], [-0.18, -0.12], [-0.5, -0.12]]); c.fill(); break;
    case 'cop': c.rotate(a); poly([[0, -1.3], [0.75, 0.8], [-0.75, 0.8]]); c.fillStyle = col; c.strokeStyle = edge; c.lineWidth = r * 0.35; c.stroke(); c.fill(); break;
  } c.restore();
}
