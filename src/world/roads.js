import * as THREE from 'three';
import { Geo, Rng, TAU, lerp, clamp } from '../core/util.js';
import { patch } from '../gfx/materials.js';
import { CITY_Y, CURB, ROAD, XS, ZS, blocks, strips, edges, nodes, districtAt } from './layout.js';
import { place } from './props.js';
import { poi } from './city.js';
import { clearLine } from './colliders.js';

const right = (dx, dz) => [-dz, dx]; // forward is ( sin yaw, cos yaw ), traffic keeps right
const hwOf = (e) => ROAD[e.type].hw;

/* ------------------------------------------------------------------ surfaces */

const ROAD_FRAG = /* glsl */`
vec2 p = vWP.xz; float x = vR.x, s = vR.y, hw = vR.z, L = vR.w, ax = abs( x ), ty = vQ.x;
vec2 fw = max( fwidth( vR.xy ), vec2( 0.002 ) );
float n1 = texture2D( uNoise, p * 0.027 ).r, n2 = texture2D( uNoise, p * 0.19 ).a, n3 = texture2D( uNoise, p * 1.3 ).g, ck = texture2D( uNoise, p * 0.043 + 0.2 ).b;
float near = 1.0 - smoothstep( 12.0, 60.0, distance( cameraPosition, vWP ) );
vec3 c = mix( vec3( 0.05, 0.051, 0.056 ), vec3( 0.105, 0.102, 0.1 ), n1 * 0.6 + n2 * 0.4 );
c *= mix( 1.0, 0.72 + 0.56 * n3, near * 0.8 );
c = mix( c, vec3( 0.036 ), step( 0.72, texture2D( uNoise, floor( p / vec2( 5.0, 3.0 ) ) * 0.137 ).g ) * 0.45 * step( 0.5, n1 ) ); // tar patches
c *= 1.0 - 0.55 * ( 1.0 - smoothstep( 0.0, 0.09, ck ) ) * smoothstep( 0.45, 0.7, n1 ) * near;
float mk = 0.0; vec3 mc = vec3( 0.62, 0.61, 0.56 );
#define LINE( c0, w ) ( ( 1.0 - smoothstep( w * 0.5, w * 0.5 + fw.x * 1.2, abs( ax - c0 ) ) ) * min( 1.0, w / ( fw.x * 1.3 ) ) )
#define DASH( on, per ) smoothstep( 0.0, fw.y, mod( s, per ) ) * ( 1.0 - smoothstep( on, on + fw.y, mod( s, per ) ) )
if ( ty < 8.5 ) {
  float a = vQ.y > 0.5 ? s : 99.0, b = vQ.z > 0.5 ? L - s : 99.0, d = min( a, b );
  float open = step( 5.8, d );
  bool two = vQ.w > 1.5;
  float lane = two ? 3.8 : 1.8, wheel = min( abs( abs( ax - ( two ? 2.05 : 1.9 ) ) - 0.75 ), two ? abs( abs( ax - 5.55 ) - 0.75 ) : 9.0 );
  c *= 1.0 - 0.17 * ( 1.0 - smoothstep( 0.1, 0.55, wheel ) );
  if ( two ) { float y = LINE( 0.16, 0.12 ) * open; mk = max( y, max( LINE( 3.8, 0.13 ) * DASH( 3.0, 9.0 ), LINE( ( hw - 0.75 ), 0.13 ) ) * open ); if ( y > 0.01 ) mc = vec3( 0.78, 0.42, 0.06 ); }
  else if ( ty > 1.5 ) { float y = LINE( 0.0, 0.13 ) * open; mk = max( y, LINE( ( hw - 0.6 ), 0.12 ) * open ); if ( y > 0.01 ) mc = vec3( 0.78, 0.42, 0.06 ); }
  else mk = max( LINE( 0.0, 0.13 ) * DASH( 2.6, 7.0 ), LINE( 3.85, 0.09 ) * 0.7 ) * open;
  float zeb = smoothstep( 0.7, 0.7 + fw.y, d ) * ( 1.0 - smoothstep( 3.7, 3.7 + fw.y, d ) ) * smoothstep( 0.5 - fw.x, 0.5 + fw.x, abs( fract( x / 1.25 ) - 0.5 ) * 2.0 ) * step( ax, hw - 0.5 );
  float stopL = smoothstep( 4.9, 4.9 + fw.y, d ) * ( 1.0 - smoothstep( 5.35, 5.35 + fw.y, d ) ) * step( 0.25, a < b ? -x : x ) * step( ax, hw - 0.4 );
  if ( max( zeb, stopL ) > mk ) { mk = max( zeb, stopL ); mc = vec3( 0.62, 0.61, 0.56 ); }
  mk *= 0.5 + 0.5 * smoothstep( 0.18, 0.52, n2 + n3 * 0.2 );
  if ( ty > 1.5 && ty < 3.5 ) { float g = smoothstep( hw - 0.15, hw + 0.5, ax + ( n2 - 0.5 ) * 1.1 ); c = mix( c, mix( vec3( 0.07, 0.06, 0.05 ), vec3( 0.15, 0.13, 0.11 ), n3 ), g ); mk *= 1.0 - g; }
  else c *= 1.0 - 0.35 * smoothstep( hw - 0.9, hw, ax ); // gutter grime
}
diffuseColor.rgb = mix( c, mc, mk * 0.9 ); sfR = mix( 0.93, 0.7, mk ); sfM = 0.0;
`;
const PAVE_FRAG = /* glsl */`
vec2 p = vWP.xz; float n1 = texture2D( uNoise, p * 0.04 ).r, n2 = texture2D( uNoise, p * 0.23 ).a, n3 = texture2D( uNoise, p * 1.1 ).g;
vec2 q = p / 1.5, f = abs( fract( q ) - 0.5 ), fw = fwidth( q ); float j = max( smoothstep( 0.5 - 0.02 - fw.x, 0.5, f.x ), smoothstep( 0.5 - 0.02 - fw.y, 0.5, f.y ) ) * ( 1.0 - smoothstep( 0.12, 0.45, max( fw.x, fw.y ) ) );
float tile = texture2D( uNoise, floor( q ) * 0.173 ).g;
diffuseColor.rgb *= ( 0.76 + 0.22 * n1 + 0.14 * n2 ) * ( 0.94 + 0.12 * tile ) * ( 0.96 + 0.08 * n3 ) * ( 1.0 - 0.45 * j );
diffuseColor.rgb *= 1.0 - 0.3 * smoothstep( 0.62, 0.8, texture2D( uNoise, p * 0.31 ).r ) * n3; sfR = 0.88;
`;

export function buildRoadMeshes(scene) {
  const root = new THREE.Group(), cells = new Map();
  const cell = (x, z) => { const k = `${Math.floor(x / 256)}|${Math.floor(z / 256)}`; if (!cells.has(k)) cells.set(k, new Geo({ aR: 4, aQ: 4 })); return cells.get(k); };
  const UPN = [0, 1, 0], W = [1, 1, 1];
  // crossings first: plain asphalt, wide enough to sit under the rounded kerbs
  for (const n of nodes.values()) if (n.grid) {
    const hx = hwX(n.i) + 6, hz = hwZ(n.j) + 6, g = cell(n.x, n.z); g.set('aR', 0, 0, 9, 9).set('aQ', 9, 0, 0, 0);
    g.quad([n.x - hx, CITY_Y, n.z + hz], [n.x + hx, CITY_Y, n.z + hz], [n.x + hx, CITY_Y, n.z - hz], [n.x - hx, CITY_Y, n.z - hz], W, undefined, UPN);
  }
  const type = { st: 1, ave: 1.2, hwy: 2, hill: 3 }; let lift = 0;
  for (const e of edges) {
    const R = ROAD[e.type], A = nodes.get(e.a), B = nodes.get(e.b), t0 = trim(A, e), t1 = trim(B, e), cut = slice(e, t0, e.len - t1), L = cut.len, sk = e.grid ? 0 : 0.7, y0 = e.grid ? 0.012 : 0.05 - ((lift += 0.0011) % 0.02), ex = [];
    const q = [type[e.type], A.grid && A.edges.length > 1 ? 1 : 0, B.grid && B.edges.length > 1 ? 1 : 0, R.lanes]; let prev = null, g;
    cut.pts.forEach((p, i) => {
      const a = cut.pts[Math.max(0, i - 1)], b = cut.pts[Math.min(cut.pts.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z), [rx, rz] = right((b.x - a.x) / l, (b.z - a.z) / l), w = R.hw + sk;
      const g2 = cell(p.x, p.z), row = (gg) => [-w, 0, w].map((o) => gg.vert(p.x + rx * o, p.y + y0, p.z + rz * o, 0, 1, 0, W, { aR: [o, cut.cum[i], R.hw, L], aQ: q }));
      if (prev) { const r2 = row(g); for (let k = 0; k < 2; k++) g.i.push(prev[k], prev[k + 1], r2[k], prev[k + 1], r2[k + 1], r2[k]); prev = r2; if (g2 !== g) { g = g2; prev = row(g); } } else { g = g2; prev = row(g); }
    }); void ex;
  }
  const mat = patch(new THREE.MeshStandardMaterial({ roughness: 0.92, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), { key: 'road', wet: 1, vPars: 'attribute vec4 aR, aQ; varying vec4 vR, vQ;', vMain: 'vR = aR; vQ = aQ;', fPars: 'varying vec4 vR, vQ;', fColor: ROAD_FRAG, fNormal: 'normal = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz ); sfWN = vec3( 0.0, 1.0, 0.0 );' });
  for (const g of cells.values()) { const m = new THREE.Mesh(g.build(), mat); m.receiveShadow = true; m.matrixAutoUpdate = false; root.add(m); }

  // pavements and lots: kerbed slabs with rounded corners
  const g = new Geo(), slab = (b, col) => {
    const ring = (ins) => { const p = [], R = Math.max(0.3, b.R - ins); for (const [cx, cz, a0] of [[b.x1 - b.R, b.z1 - b.R, 0], [b.x1 - b.R, b.z0 + b.R, 1], [b.x0 + b.R, b.z0 + b.R, 2], [b.x0 + b.R, b.z1 - b.R, 3]]) for (let k = 0; k <= 6; k++) { const a = ((a0 + k / 6) * Math.PI) / 2; p.push([cx + Math.sin(a) * R, cz + Math.cos(a) * R]); } return p; };
    const o = ring(0), i = ring(0.34), y = CITY_Y + CURB, kerb = [0.42, 0.41, 0.39], n = o.length;
    for (let k = 0; k < n; k++) { const a = o[k], c = o[(k + 1) % n], d = i[k], e = i[(k + 1) % n]; g.quad([a[0], CITY_Y - 0.1, a[1]], [c[0], CITY_Y - 0.1, c[1]], [c[0], y, c[1]], [a[0], y, a[1]], kerb); g.quad([a[0], y, a[1]], [c[0], y, c[1]], [e[0], y, e[1]], [d[0], y, d[1]], kerb, undefined, UPN); }
    const mx = (b.x0 + b.x1) / 2, mz = (b.z0 + b.z1) / 2; for (let k = 0; k < n; k++) { const a = i[k], c = i[(k + 1) % n]; g.tri3([mx, y, mz], [a[0], y, a[1]], [c[0], y, c[1]], col); }
  };
  for (const b of blocks) slab(b, districtAt(b.cx, b.cz) === 'Lanternside' ? [0.33, 0.27, 0.22] : [0.32, 0.31, 0.295]);
  for (const s of strips) slab(s, s.z0 > 515 && s.x1 < 240 ? [0.42, 0.34, 0.26] : [0.31, 0.3, 0.29]);
  const pm = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), { key: 'pave', wet: 0.85, fColor: PAVE_FRAG });
  const m = new THREE.Mesh(g.build(), pm); m.receiveShadow = true; m.matrixAutoUpdate = false; root.add(m); scene.add(root);
}
const hwX = (i) => ROAD[[2, 4, 6].includes(i) ? 'ave' : 'st'].hw, hwZ = (j) => ROAD[[2, 5].includes(j) ? 'ave' : 'st'].hw;
/** How far a road stops short of a junction's centre. */
function trim(n, e) { if (!n.grid) return 0; const o = e.pts[0], p = e.a === n.id ? e.pts[1] : e.pts[e.pts.length - 2], c = e.a === n.id ? o : e.pts[e.pts.length - 1]; return Math.abs(p.x - c.x) > Math.abs(p.z - c.z) ? hwX(n.i) : hwZ(n.j); }

/* ------------------------------------------------------------------ polylines */

export function measure(pts) { const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z)); return { pts, cum, len: cum[cum.length - 1] }; }
export function sampleLine(l, s, o) {
  const { pts, cum } = l; s = clamp(s, 0, l.len); let a = 0, b = cum.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (cum[m] <= s) a = m; else b = m; }
  const p = pts[a], q = pts[b], d = cum[b] - cum[a] || 1, t = (s - cum[a]) / d; o.x = p.x + (q.x - p.x) * t; o.y = p.y + (q.y - p.y) * t; o.z = p.z + (q.z - p.z) * t; o.tx = (q.x - p.x) / d; o.tz = (q.z - p.z) / d; return o;
}
function slice(l, s0, s1) { const a = sampleLine(l, s0, {}), b = sampleLine(l, s1, {}), pts = [{ x: a.x, y: a.y, z: a.z }]; l.pts.forEach((p, i) => { if (l.cum[i] > s0 + 0.4 && l.cum[i] < s1 - 0.4) pts.push(p); }); pts.push({ x: b.x, y: b.y, z: b.z }); return measure(pts); }
/** Closest point on a polyline: { s, d, side }. */
export function project(l, x, z, hint = -1, span = 1e9) {
  let best = 1e18, bs = 0, side = 0; const { pts, cum } = l;
  for (let i = 0; i < pts.length - 1; i++) { if (hint >= 0 && (cum[i + 1] < hint - span || cum[i] > hint + span)) continue; const a = pts[i], b = pts[i + 1], dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz || 1, t = clamp(((x - a.x) * dx + (z - a.z) * dz) / L2), ex = x - a.x - dx * t, ez = z - a.z - dz * t, d = ex * ex + ez * ez; if (d < best) { best = d; bs = cum[i] + Math.sqrt(L2) * t; side = dx * ez - dz * ex; } }
  return { s: bs, d: Math.sqrt(best), side: Math.sign(side) };
}

/* ------------------------------------------------------------------ lane graph */

export const lanes = [], links = [], signals = [], parked = [];
export function buildLanes() {
  const rng = new Rng(99);
  for (const e of edges) {
    const R = ROAD[e.type], A = nodes.get(e.a), B = nodes.get(e.b); e.lanes = { 1: [], [-1]: [] };
    const cutIn = (n) => (n.grid && n.edges.length > 1 ? trim(n, e) + 5.9 : n.edges.length > 2 ? 11 : n.edges.length === 1 ? 7 : 0.01), cutOut = (n) => (n.grid && n.edges.length > 1 ? trim(n, e) + 1 : n.edges.length > 2 ? 9 : n.edges.length === 1 ? 7 : 0.01);
    for (const dir of [1, -1]) for (let k = 0; k < R.lanes; k++) {
      const off = R.off + (k + 0.5) * R.lw, src = dir > 0 ? e.pts : [...e.pts].reverse(), P = src.map((p, i) => { const a = src[Math.max(0, i - 1)], b = src[Math.min(src.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z), [rx, rz] = right((b.x - a.x) / l, (b.z - a.z) / l); return { x: p.x + rx * off, y: p.y, z: p.z + rz * off }; });
      const from = dir > 0 ? A : B, to = dir > 0 ? B : A, full = measure(P), l = { ...slice(full, cutOut(from), full.len - cutIn(to)), id: lanes.length, edge: e, dir, k, from: from.id, to: to.id, next: [], prev: [], speed: R.speed * (k ? 0.94 : 1.03), cars: [] }; lanes.push(l); e.lanes[dir].push(l);
    }
    if (R.park && e.grid) for (const s of [1, -1]) for (let u = 20; u < e.len - 18; u += 7.4) if (rng.chance(0.5)) { const p = sampleLine(e, u, {}), [rx, rz] = right(p.tx, p.tz); parked.push({ x: p.x + rx * R.park * s, z: p.z + rz * R.park * s, yaw: Math.atan2(p.tx * s, p.tz * s), kind: 'any' }); }
  }
  for (const n of nodes.values()) {
    const inn = lanes.filter((l) => l.to === n.id), outs = lanes.filter((l) => l.from === n.id); n.links = [];
    const end = (l, first) => { const P = l.pts, a = first ? P[0] : P[P.length - 2], b = first ? P[1] : P[P.length - 1], d = Math.hypot(b.x - a.x, b.z - a.z); return [first ? P[0] : P[P.length - 1], (b.x - a.x) / d, (b.z - a.z) / d]; };
    const join = (a, b, turn) => { const [p, dx, dz] = end(a, false), [q, ex, ez] = end(b, true), D = Math.hypot(q.x - p.x, q.z - p.z), h = turn === 'U' ? Math.max(9, D) : D * (turn === 'S' ? 0.35 : 0.5), pts = [], N = turn === 'S' ? 6 : 10; for (let i = 0; i <= N; i++) { const t = i / N, u = 1 - t, c0 = u * u * u, c1 = 3 * u * u * t, c2 = 3 * u * t * t, c3 = t * t * t; pts.push({ x: p.x * c0 + (p.x + dx * h) * c1 + (q.x - ex * h) * c2 + q.x * c3, y: lerp(p.y, q.y, t), z: p.z * c0 + (p.z + dz * h) * c1 + (q.z - ez * h) * c2 + q.z * c3 }); } const k = { ...measure(pts), id: links.length, node: n, from: a, to: b, turn, conf: new Set(), link: true, speed: turn === 'S' ? Math.min(a.speed, b.speed) : turn === 'R' ? 5.6 : turn === 'U' ? 4 : 6.8, axis: Math.abs(dx) > Math.abs(dz) ? 'x' : 'z' }; links.push(k); n.links.push(k); a.next.push(k); b.prev.push(k); return k; };
    for (const a of inn) {
      const [, dx, dz] = end(a, false), n0 = ROAD[a.edge.type].lanes, opts = [];
      for (const b of outs) { if (b.edge === a.edge) continue; const [, ex, ez] = end(b, true), dot = dx * ex + dz * ez, cr = dx * ez - dz * ex; opts.push([b, dot > 0.78 ? 'S' : cr > 0 ? 'R' : 'L', ROAD[b.edge.type].lanes]); }
      const allow = ([b, t, m], loose) => (t === 'S' ? b.k === Math.min(a.k, m - 1) : t === 'R' ? (loose || a.k === n0 - 1) && b.k === m - 1 : (loose || a.k === 0) && b.k === 0);
      let use = opts.filter((o) => allow(o, false)); if (!use.length) use = opts.filter((o) => allow(o, true)); for (const o of use) join(a, o[0], o[1]);
      if (!use.length) { const b = outs.find((q) => q.edge === a.edge && q.k === a.k); if (b) join(a, b, 'U'); }
    }
    for (const a of n.links) for (const b of n.links) if (a.id < b.id && a.from !== b.from) { let hitIt = false; for (const p of a.pts) for (const q of b.pts) if (Math.hypot(p.x - q.x, p.z - q.z) < 2.5) { hitIt = true; break; } if (hitIt) { a.conf.add(b); b.conf.add(a); } }
    n.busy = [];
    if (n.grid && n.edges.length > 2 && ([2, 4, 6].includes(n.i) || [2, 5].includes(n.j) || n.edges.length > 3)) { n.signal = { t: (n.i * 7 + n.j * 13) % 30, x: 0, z: 0 }; signals.push(n); }
  }
}

/* ------------------------------------------------------------------ signals */

const GREEN = 11, AMBER = 2.6, CLEAR = 1.3, CYC = 2 * (GREEN + AMBER + CLEAR);
let bulbs = null; const heads = [], RED = [6, 0.35, 0.2], AMB = [5.5, 2.4, 0.15], GRN = [0.25, 4.6, 1.7], OFF = [0.03, 0.03, 0.035], _c = new THREE.Color();
export function buildSignals(scene) {
  const g = new THREE.CircleGeometry(0.115, 12); g.rotateY(Math.PI / 2);
  for (const n of signals) for (const e of n.edges) {
    const o = e.a === n.id ? e.pts[1] : e.pts[e.pts.length - 2], L = Math.hypot(n.x - o.x, n.z - o.z), ux = Math.round((n.x - o.x) / L), uz = Math.round((n.z - o.z) / L); if (Math.abs(ux) + Math.abs(uz) !== 1) continue; const [rx, rz] = right(ux, uz), axis = ux ? 'x' : 'z', across = ux ? hwX(n.i) : hwZ(n.j), own = ux ? hwZ(n.j) : hwX(n.i);
    const x = n.x + ux * (across + 1.3) + rx * (own + 1.0), z = n.z + uz * (across + 1.3) + rz * (own + 1.0), it = place('signal', x, CITY_Y + CURB, z, Math.atan2(-rx, -rz)); it.head = heads.length; heads.push({ n, axis, it, i: heads.length * 6, last: -1 });
  }
  bulbs = new THREE.InstancedMesh(g, patch(new THREE.MeshBasicMaterial(), { key: 'bulb' }), heads.length * 6); bulbs.frustumCulled = false; const m = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();
  for (const h of heads) { q.setFromAxisAngle(Y, h.it.yaw); let k = h.i; for (const [y, z] of [[5.0, 4.9], [2.7, 0.24]]) for (let b = 0; b < 3; b++) { v.set(0.225, y + 0.84 - b * 0.32, z).applyQuaternion(q); v.x += h.it.x; v.y += h.it.y; v.z += h.it.z; bulbs.setMatrixAt(k++, m.compose(v, q, one)); } }
  for (let i = 0; i < heads.length * 6; i++) bulbs.setColorAt(i, _c.setRGB(...OFF)); scene.add(bulbs);
}
/** 0 red, 1 amber, 2 green for traffic moving along the given axis. */
export function signalFor(n, axis) { return n.signal ? n.signal[axis] : 2; }
export function updateSignals(dt) {
  for (const n of signals) { const s = n.signal; s.t = (s.t + dt) % CYC; const f = (t) => (t < GREEN ? 2 : t < GREEN + AMBER ? 1 : 0); s.z = f(s.t); s.x = f((s.t + CYC / 2) % CYC); }
  let ch = false; for (const h of heads) { const st = h.it.broken ? 3 : h.n.signal[h.axis]; if (st === h.last) continue; h.last = st; ch = true; for (let k = 0; k < 6; k++) { const b = k % 3; bulbs.setColorAt(h.i + k, _c.setRGB(...(b === 0 && st === 0 ? RED : b === 1 && st === 1 ? AMB : b === 2 && st === 2 ? GRN : OFF))); if (st === 3) bulbs.setMatrixAt(h.i + k, new THREE.Matrix4().makeScale(0, 0, 0)); } if (st === 3) bulbs.instanceMatrix.needsUpdate = true; }
  if (ch) bulbs.instanceColor.needsUpdate = true;
}

/* ------------------------------------------------------------------ routing */

export function nearestEdge(x, z, filter) { let b = null, bd = 1e9, pr = null; for (const e of edges) { if (filter && !filter(e)) continue; const q = project(e, x, z); if (q.d < bd) { bd = q.d; b = e; pr = q; } } return { edge: b, ...pr }; }
/** Closest lane, preferring ones that already point the way you face. */
export function nearestLane(x, z, fx = 0, fz = 0) { let b = null, bd = 1e9, bs = 0; for (const l of lanes) { const p = l.pts[0], q = l.pts[l.pts.length - 1]; if (Math.min(p.x, q.x) - 160 > x || Math.max(p.x, q.x) + 160 < x || Math.min(p.z, q.z) - 160 > z || Math.max(p.z, q.z) + 160 < z) continue; const r = project(l, x, z), t = sampleLine(l, r.s, {}); const d = r.d + (fx || fz ? (1 - (t.tx * fx + t.tz * fz)) * 5 : 0); if (d < bd) { bd = d; b = l; bs = r.s; } } return b && { lane: b, s: bs, d: bd }; }

/** Shortest drive between two points as a polyline, for GPS and pursuit. */
export function route(ax, az, bx, bz) {
  const A = nearestEdge(ax, az), B = nearestEdge(bx, bz); if (!A.edge || !B.edge) return [{ x: ax, z: az }, { x: bx, z: bz }];
  const seg = (e, s0, s1) => { const r = []; const p = sampleLine(e, s0, {}); r.push({ x: p.x, y: p.y, z: p.z }); const f = s1 >= s0, idx = e.pts.map((_, i) => i).filter((i) => (f ? e.cum[i] > s0 && e.cum[i] < s1 : e.cum[i] < s0 && e.cum[i] > s1)); if (!f) idx.reverse(); for (const i of idx) r.push(e.pts[i]); const q = sampleLine(e, s1, {}); r.push({ x: q.x, y: q.y, z: q.z }); return r; };
  if (A.edge === B.edge) return seg(A.edge, A.s, B.s);
  const D = new Map(), P = new Map(), open = new Set(), w = (e) => e.len / (ROAD[e.type].speed / 14); const put = (id, d, via) => { if (d < (D.get(id) ?? 1e9)) { D.set(id, d); P.set(id, via); open.add(id); } }; const k = w(A.edge) / A.edge.len; put(A.edge.a, A.s * k, null); put(A.edge.b, (A.edge.len - A.s) * k, null);
  while (open.size) { let u = null, d = 1e9; for (const id of open) if (D.get(id) < d) { d = D.get(id); u = id; } open.delete(u); for (const e of nodes.get(u).edges) put(e.a === u ? e.b : e.a, d + w(e), { e, from: u }); }
  const kb = w(B.edge) / B.edge.len, da = (D.get(B.edge.a) ?? 1e9) + B.s * kb, db = (D.get(B.edge.b) ?? 1e9) + (B.edge.len - B.s) * kb; let at = da < db ? B.edge.a : B.edge.b; const tail = seg(B.edge, at === B.edge.a ? 0 : B.edge.len, B.s), mid = []; let first = at;
  for (let v = P.get(at); v; v = P.get(first)) { mid.unshift(...(v.e.a === v.from ? v.e.pts : [...v.e.pts].reverse()).slice(0, -1)); first = v.from; }
  return [...seg(A.edge, A.s, first === A.edge.a ? 0 : A.edge.len), ...mid, ...tail];
}

/* ------------------------------------------------------------------ pavement graph */

export const walk = []; // { x, z, y, links: [{ to, cross }] }
export function buildWalks() {
  const add = (x, z, y = CITY_Y + CURB) => { walk.push({ id: walk.length, x, z, y, links: [] }); return walk[walk.length - 1]; }, tie = (a, b, cross = null) => { a.links.push({ to: b, cross }); b.links.push({ to: a, cross }); }, m = 2.2, C = new Map();
  for (const b of blocks) { const c = { nw: add(b.x0 + m, b.z0 + m), ne: add(b.x1 - m, b.z0 + m), sw: add(b.x0 + m, b.z1 - m), se: add(b.x1 - m, b.z1 - m) }; C.set(b, c); const side = (p, q) => { let a = p; const L = Math.hypot(q.x - p.x, q.z - p.z), n = Math.round(L / 34); for (let i = 1; i < n; i++) { const w = add(lerp(p.x, q.x, i / n), lerp(p.z, q.z, i / n)); tie(a, w); a = w; } tie(a, q); }; side(c.nw, c.ne); side(c.ne, c.se); side(c.se, c.sw); side(c.sw, c.nw);
    if (b.kind === 'park') { const f = add(b.cx, b.cz + 12.4); for (const [x, z] of [[b.x0 + 6, b.z0 + 6], [b.x1 - 6, b.z0 + 6], [b.x0 + 6, b.z1 - 6], [b.x1 - 6, b.z1 - 6]]) { const e = add(x, z), h = add(b.cx + Math.sign(x - b.cx) * 11, b.cz + Math.sign(z - b.cz) * 11); tie(e, h); tie(h, f); tie(e, [c.nw, c.ne, c.sw, c.se].reduce((p, q) => (Math.hypot(p.x - x, p.z - z) < Math.hypot(q.x - x, q.z - z) ? p : q))); } } }
  const at = (n, axis) => ({ n, axis }), corners = [...C.values()].flatMap((c) => Object.values(c));
  for (const n of nodes.values()) if (n.grid) { const near = corners.filter((c) => Math.abs(c.x - n.x) < 14 && Math.abs(c.z - n.z) < 14); for (const a of near) for (const b of near) if (a.id < b.id) { const dx = Math.abs(a.x - b.x), dz = Math.abs(a.z - b.z); if (dx < 5.5 && dz > 6) tie(a, b, at(n, 'z')); else if (dz < 5.5 && dx > 6) tie(a, b, at(n, 'x')); } }
  // promenade, linked over Strand Boulevard, then the pier
  let p = null; for (let x = -396; x <= 420; x += 34) { const w = add(x, 525); if (p) tie(p, w); p = w; } const prom = walk.filter((w) => w.z === 525); for (const c of corners.filter((q) => q.z > 495 && q.z < 504)) { const q = prom.reduce((a, b) => (Math.abs(a.x - c.x) < Math.abs(b.x - c.x) ? a : b)); const n = [...nodes.values()].find((k) => k.grid && k.j === 5 && Math.abs(k.x - c.x) < 14); if (n && Math.abs(q.x - c.x) < 20) tie(c, q, at(n, 'z')); }
  let q = prom.reduce((a, b) => (Math.abs(a.x + 60) < Math.abs(b.x + 60) ? a : b)); for (const [x, z] of [[-60, 536], [-60, 575], [-62, 620], [-58, 665], [-60, 692], [-82, 700], [-40, 702], [-60, 730]]) { const w = add(x, z, 4.34); tie(q, w); q = w; }
}

/** The way on foot between two points, along the pavements. Null if either end is far from any. */
export function stroll(ax, ay, az, bx, by, bz, far = 45) {
  const near = (x, y, z) => { const c = walk.map((w) => [Math.hypot(w.x - x, w.z - z) + Math.max(0, Math.abs(w.y - y) - 1) * 14, w]).filter((k) => k[0] < far).sort((p, q) => p[0] - q[0]).slice(0, 8); return (c.find(([, w]) => clearLine(x, y + 0.8, z, w.x, w.y + 0.8, w.z)) ?? c[0])?.[1]; }, A = near(ax, ay, az), B = near(bx, by, bz); if (!A || !B) return null;
  const D = new Map([[A, 0]]), P = new Map(), open = new Set([A]); while (open.size) { let u = null, d = 1e9; for (const o of open) if (D.get(o) < d) { d = D.get(o); u = o; } open.delete(u); if (u === B) break; for (const l of u.links) { const n = d + Math.hypot(l.to.x - u.x, l.to.z - u.z); if (n < (D.get(l.to) ?? 1e9)) { D.set(l.to, n); P.set(l.to, u); open.add(l.to); } } }
  const r = [B]; while (P.has(r[0])) r.unshift(P.get(r[0])); return r.map((o) => ({ x: o.x, y: o.y, z: o.z }));
}

/* ------------------------------------------------------------------ street furniture */

export function dressStreets() {
  const r = new Rng(808), Y = CITY_Y + CURB, sides = (b) => [[b.x0, b.z1, 1, 0, 0, b.x1 - b.x0], [b.x1, b.z1, 0, -1, Math.PI / 2, b.z1 - b.z0], [b.x1, b.z0, -1, 0, Math.PI, b.x1 - b.x0], [b.x0, b.z0, 0, 1, -Math.PI / 2, b.z1 - b.z0]];
  const clear = (x, z) => !Object.entries(poi).some(([k, p]) => (k === 'yardGate' ? Math.hypot(p.x - x, p.z - z) < 13 : ['food', 'guns', 'clothes', 'paint', 'bank'].includes(k) && Math.hypot(p.x - x, p.z - z) < (k === 'paint' ? 16 : 4.5)));
  for (const b of blocks) sides(b).forEach(([ox, oz, dx, dz, yaw, L], si) => {
    const out = [Math.sin(yaw), Math.cos(yaw)], at = (u, inn) => [ox + dx * u - out[0] * inn, oz + dz * u - out[1] * inn], put = (t, u, inn, a = 0, s = 1) => { const [x, z] = at(u, inn); if (clear(x, z)) place(t, x, Y, z, yaw + a, s); };
    const strand = b.j === 4 && si === 0, old = b.i < 2, n = Math.max(2, Math.round(L / 27)); for (let i = 0; i < n; i++) put('lamp', ((i + 0.5) / n) * L, 0.75); const tree = strand ? 'palm' : old ? 'flame' : r.pick(['tree', 'palm2', 'tree']);
    if (b.kind !== 'yard' && b.kind !== 'docks' && b.kind !== 'ware') for (let i = 0; i < n * 2; i++) { const u = ((i + 0.25) / (n * 2)) * L + 2.5; if (u > 9 && u < L - 9 && r.chance(strand ? 1 : 0.62)) put(tree, u, 1.25, r.r() * TAU, r.range(0.72, 0.95) * (tree === 'flame' ? 0.8 : 1)); }
    const bits = [['hydrant', 0.8, 0.9], ['bin', 1.0, 1.6], ['bench', 1.5, 1], ['news', 1.1, 0.6], ['post', 1.0, 0.6], ['cabinet', 3.9, 0.7], ['sign', 0.7, 1.4], ['meter', 0.6, b.kind === 'row' || b.kind === 'mid' ? 4 : 1]]; for (const [t, inn, c] of bits) for (let k = 0; k < c; k++) if (r.r() < Math.min(1, c)) put(t, r.range(10, L - 10), inn, t === 'bench' ? Math.PI : 0); if (r.chance(0.22) && L > 80) put('shelter', L * 0.36, 2.0); if (r.chance(0.35)) for (let k = 0; k < 3; k++) put('table', L * 0.6 + k * 3.4, 3.1); if (r.chance(0.12)) for (let k = 0; k < 5; k++) put('cone', L * 0.45 + k * 1.6, 0.3);
  });
  for (let x = -392; x < 236; x += 15) { place('palm', x, Y, 526.4, x, r.range(0.95, 1.2)); if (Math.abs(x + 60) > 12) { place('lampB', x + 7.5, Y, 527.6, 0); if (r.chance(0.6)) place('bench', x + 4, Y, 526.6, 0); } if (r.chance(0.3)) place('bin', x + 10, Y, 526.8, 0); }
  for (const e of edges) if (!e.grid) { const R = ROAD[e.type], st = e.type === 'hwy' ? 46 : 58; for (let u = 30, k = 0; u < e.len - 20; u += st, k++) { const p = sampleLine(e, u, {}), s = k % 2 ? 1 : -1, [rx, rz] = right(p.tx, p.tz), o = (R.hw + (e.bridge ? 0.2 : 2.0)) * s, x = p.x + rx * o, z = p.z + rz * o; if (e.name === 'Rim Road' && k % 2) continue; if (e.name === 'Gannet Road' && s > 0) continue; place(e.type === 'hwy' ? 'lampH' : 'lamp', x, p.y - (e.bridge ? 0 : 0.2), z, Math.atan2(-rx * s, -rz * s)); } }
}
