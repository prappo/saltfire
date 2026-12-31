import * as THREE from 'three';
import { G, bus, ease } from '../core/ctx.js';
import { clamp, damp, rgb, smooth } from '../core/util.js';
import { U, FOG_GLSL, makeCarMaterial, makeCarGlass } from '../gfx/materials.js';
import { boxOverlap, sat } from '../world/colliders.js';
import { BUILD, wheelGeo, rotorGeo } from './carmodels.js';
import { bladeGeo } from './crafts.js';
import { Vehicle, SPEC } from './vehicle.js';

/**
 * Draws every vehicle with one instanced mesh per body type, keeps the list of
 * live vehicles, steps their physics and resolves car-to-car collisions.
 */
const m4 = new THREE.Matrix4(), m5 = new THREE.Matrix4(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), SQ = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);
const AX = new THREE.Vector3(1, 0, 0), AY = new THREE.Vector3(0, 1, 0), AZ = new THREE.Vector3(0, 0, 1);
const LAYOUT = { iC: 3, iL: 4, iD: 4, iE: 2 };

/** A growable set of instances sharing per-instance attributes. */
class Batch {
  constructor(scene, parts, cap) {
    this.cap = cap; this.n = 0; this.attr = {};
    for (const k in LAYOUT) { const a = (this.attr[k] = new THREE.InstancedBufferAttribute(new Float32Array(cap * LAYOUT[k]), LAYOUT[k])); a.setUsage(THREE.DynamicDrawUsage); }
    this.meshes = parts.map(([geo, mat, o = {}]) => {
      for (const k in LAYOUT) geo.setAttribute(k, this.attr[k]);
      const m = new THREE.InstancedMesh(geo, mat, cap); m.frustumCulled = false; m.castShadow = !o.glass; m.receiveShadow = !o.glass; m.renderOrder = o.glass ? 5 : 0; m.count = 0; m.matrixAutoUpdate = false; scene.add(m); return m;
    });
    for (const m of this.meshes) m.instanceMatrix = this.meshes[0].instanceMatrix; this.meshes[0].instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }
  push(mat, c, l, d, e) {
    if (this.n >= this.cap) return; const i = this.n++, a = this.attr; mat.toArray(this.meshes[0].instanceMatrix.array, i * 16);
    a.iC.array.set(c, i * 3); a.iL.array.set(l, i * 4); a.iD.array.set(d, i * 4); a.iE.array.set(e, i * 2);
  }
  flush() {
    for (const m of this.meshes) { m.count = this.n; m.visible = this.n > 0; }
    if (this.n) { const up = (a, k) => { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * k); a.needsUpdate = true; }; up(this.meshes[0].instanceMatrix, 16); for (const k in LAYOUT) up(this.attr[k], LAYOUT[k]); } this.n = 0;
  }
}

const NOD = [0, 0, 0, 0], NOL = [0, 0, 0, 0], ca = {}, cb = {}, ra = new THREE.Vector3(), rb = new THREE.Vector3(), va = new THREE.Vector3(), vb = new THREE.Vector3(), nn = new THREE.Vector3(), tt = new THREE.Vector3();

export class Fleet {
  constructor(scene) {
    this.scene = scene; this.list = []; this.types = {}; this.wheels = {}; this.frustum = new THREE.Frustum(); this.lit = []; this.flats = [];
    const mat = (this.wheelMat = makeCarMaterial(new THREE.Vector3(9, 9, 9), false));
    for (const style of ['alloy', 'steel', 'multi', 'dark', 'lug', 'moto']) this.wheels[style] = new Batch(scene, [[wheelGeo(style), mat]], 160);
    this.wheelFar = new Batch(scene, [[wheelGeo('alloy', 1), mat]], 420); this.rotor = new Batch(scene, [[rotorGeo(), mat]], 8); this.blades = new Batch(scene, [[bladeGeo(), mat]], 24); this.airL = { value: new THREE.Color(1, 1, 1) }; this.discs = new Batch(scene, [[new THREE.CircleGeometry(1, 44), blurMaterial(this.airL), { glass: true }]], 24);
  }
  /** Meshes for a type are built the first time one appears. */
  type(name) {
    let t = this.types[name]; if (t) return t;
    const s = SPEC[name], h = s.half, half = new THREE.Vector3(h[0], h[1] * 2, h[2]), near = BUILD[name](0), far = BUILD[name](1), mat = makeCarMaterial(half), parts = [[near.body, mat]];
    if (near.glass) parts.push([near.glass, makeCarGlass(half), { glass: true }]);
    if (far.glass) { // distant cars: opaque dark glass folded into the body
      const g = far.glass, n = g.attributes.position.count, col = g.attributes.color, am = g.attributes.aM; for (let i = 0; i < n; i++) { col.setXYZ(i, 0.02, 0.03, 0.035); am.setXY(i, 2, 0.08); } far.body = join(far.body, g);
    }
    s.wheelAt = near.wheelAt; s.tops = profile([near.body, near.glass], h[2]); t = this.types[name] = { near: new Batch(this.scene, parts, 40), far: new Batch(this.scene, [[far.body, mat]], 70), geo: near };
    return t;
  }
  preload(names = Object.keys(SPEC)) { for (const n of names) this.type(n); }

  spawn(type, x, y, z, yaw, o) { this.type(type); const v = new Vehicle(type, x, y, z, yaw, o); this.list.push(v); return v; }
  remove(v) { const i = this.list.indexOf(v); if (i >= 0) this.list.splice(i, 1); if (v.flat) this.flats.splice(this.flats.indexOf(v), 1); v.gone = true; bus.emit('carGone', v); }

  update(dt, focus) {
    for (const v of this.flats) v.squash = damp(v.squash || 0, 1, 10, dt);
    for (const v of this.list) { const near = v === focus || v.driver?.isPlayer; if (v.spec.stomp) v.lump = this.flats.length ? (x, z, y) => this.lump(x, z, y) : null; v.update(dt, near ? Math.max(2, Math.ceil(dt / 0.0085)) : Math.max(1, Math.ceil(dt / 0.02))); }
    for (const v of this.list) if (v.tow) this.joint(v, dt); this.collide();
    for (let i = this.list.length - 1; i >= 0; i--) if (this.list[i].lost && !this.list[i].keep) this.remove(this.list[i]);
  }

  /** Impulses between overlapping vehicles, in plan, with damage to both. */
  /** A monster truck rolls over empty parked cars instead of bouncing off them. */
  stomp(big, o) {
    if (o.flat) return true; if (!big.driver || big.speed < 1.5 || o.driver || o.npc || o.towed || o.tow || o.owned || (o.keep && !o.junk) || o.shotgun || o.spec.stomp || o.kind !== 'car' || o.spec.mass > 3600) return false;
    o.flat = true; o.noEnter = true; o.locked = true; o.alarm = 0; o.lightsOff = true; big.v.multiplyScalar(0.93); big.v.y += 1.2; this.flats.push(o); bus.emit('crushed', { v: o, by: big }); return true;
  }
  /** How high the ground is for the stomper's wheels, squashed cars included. */
  lump(x, z, y) { for (const o of this.flats) { const dx = x - o.p.x, dz = z - o.p.z, s = Math.sin(o.yaw), c = Math.cos(o.yaw), lx = Math.abs(dx * c - dz * s), lz = Math.abs(dx * s + dz * c), [hx, hy, hz] = o.spec.half, k = Math.min(hx - lx, hz - lz); if (k > 0) y = Math.max(y, o.y + hy * (2 - o.squash) * 0.86 * smooth(0, 0.8, k)); } return y; }
  collide() {
    const L = this.list, me = G.player?.veh, pal = me?.tow, push = me ? ease(5, 1) + (me.shove || 0) : 1;
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      const a = L[i], b = L[j]; if (a.asleep && b.asleep) continue; if (a.towed === b || b.towed === a) continue;
      const dx = a.p.x - b.p.x, dz = a.p.z - b.p.z, R = a.spec.half[2] + b.spec.half[2] + 0.6; if (dx * dx + dz * dz > R * R) continue;
      const ay = a.y, by = b.y, ah = a.spec.half[1] * 2, bh = b.spec.half[1] * 2; if (ay + ah * 0.92 < by || by + bh * 0.92 < ay) continue;
      if (!boxOverlap(a.planBox(ca), b.planBox(cb))) continue; const mine = me && (a === me || a === pal) ? 1 : me && (b === me || b === pal) ? 2 : 0, qa = mine === 2 ? push : 1, qb = mine === 1 ? push : 1; // Easy: cars in his way are light
      const { nx, nz, depth, px, pz } = sat, ia = qa / a.spec.mass, ib = qb / b.spec.mass, k = ia + ib;
      if ((a.spec.stomp && this.stomp(a, b)) || (b.spec.stomp && this.stomp(b, a))) continue; a.wake(); b.wake(); a.p.x += (nx * depth * ia) / k; a.p.z += (nz * depth * ia) / k; b.p.x -= (nx * depth * ib) / k; b.p.z -= (nz * depth * ib) / k;
      ra.set(px - a.p.x, 0, pz - a.p.z); rb.set(px - b.p.x, 0, pz - b.p.z); a.velAt(ra, va); b.velAt(rb, vb); nn.set(nx, 0, nz); const vn = (va.x - vb.x) * nx + (va.z - vb.z) * nz; if (vn >= 0) continue;
      const J = (-vn * 1.18) / (a.invMass(ra, nn) * qa + b.invMass(rb, nn) * qb); tt.set(-nz, 0, nx); const vt = (va.x - vb.x) * tt.x + (va.z - vb.z) * tt.z, jt = clamp(-vt / (a.invMass(ra, tt) * qa + b.invMass(rb, tt) * qb), -0.3 * J, 0.3 * J), jx = nx * J + tt.x * jt, jz = nz * J + tt.z * jt;
      a.impulse(ra, jx * qa, 0, jz * qa, 0.8); b.impulse(rb, -jx * qb, 0, -jz * qb, 0.8); const J0 = push > 1 && mine ? (-vn * 1.18) / (a.invMass(ra, nn) + b.invMass(rb, nn)) : J, da = (mine === 1 ? J : J0) / a.spec.mass, db = (mine === 2 ? J : J0) / b.spec.mass; // shoved cars roll away, they do not break sooner
      a.crash(ra, Math.min(da * 1.1, -vn), 'car', b); b.crash(rb, Math.min(db * 1.1, -vn), 'car', a); if (-vn > 2.2) bus.emit('carHit', { a, b, dv: -vn, x: px, z: pz });
    }
  }

  matrixOf(v, o = m4) {
    q1.copy(v.q); if (v.lean) q1.multiply(q2.setFromAxisAngle(AZ, -v.lean)); const c = v.spec.cg, k = v.squash || 0, S = k ? SQ.set(1 + k * 0.09, 1 - k * 0.5, 1 + k * 0.04) : ONE; v1.set(0, -c, 0).applyQuaternion(q1); if (v.lean) { v2.set(0, -c, 0).applyQuaternion(v.q); return o.compose(v1.set(v.p.x + v2.x, v.p.y + v2.y, v.p.z + v2.z), q1, S); } return o.compose(v1.add(v.p), q1, S);
  }

  /** Fill the instance buffers for this frame. */
  render(cam) {
    this.frustum.setFromProjectionMatrix(m5.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); const cp = cam.position, night = U.uNight.value > 0.3 || U.uRain.value > 0.4, lit = this.lit; lit.length = 0; const sp = this.sphere || (this.sphere = new THREE.Sphere());
    for (const v of this.list) {
      const s = v.spec, d = v.p.distanceTo(cp), R = s.half[2] + 1; v.camD = d; sp.center.copy(v.p); sp.radius = R + (d < 60 ? 22 : 6); v.seen = this.frustum.intersectsSphere(sp); if (!v.seen || d > 900) continue;
      const M = this.matrixOf(v, v.mat || (v.mat = new THREE.Matrix4())), near = d < 62 * (G.world?.detail ?? 1), t = this.type(v.type), on = !v.dead && (v.engineOn || v.npc) && !v.asleep, head = on && night && !v.lightsOff && !s.dim ? 1 : 0, bl = v.ind && v.blink % 0.76 < 0.38 ? v.ind : 0, L = v.L4 || (v.L4 = [0, 0, 0, 0]);
      L[0] = head; L[1] = (head ? 0.22 : 0) + (v.braking && on ? 1 : 0); L[2] = bl + (v.reversing && on ? 4 : 0); L[3] = v.siren && !v.dead ? v.sirenT + 0.01 : 0; const E = v.E2 || (v.E2 = [0, 0]); E[0] = v.dirt; E[1] = v.burnt;
      (near ? t.near : t.far).push(M, rgb(v.color), L, v.dents, E); if (head) lit.push(v);
      if (s.wr) {
        const B = near ? this.wheels[s.rim] : this.wheelFar, bike = v.kind === 'bike', tri = v.kind === 'plane';
        for (let i = 0; i < 4; i++) {
          if ((bike && i % 2) || (tri && i === 1) || s.floats) continue; const w = v.wheels[i], y = s.wr + clamp(w.comp - v.c0, -0.12, s.travel); m5.compose(v1.set(bike || (tri && !i) ? 0 : w.x, bike ? s.wr : y, w.z), q1.setFromAxisAngle(AY, w.front ? v.sa : 0).multiply(q2.setFromAxisAngle(AX, w.rot)), v2.set(s.ww * (bike && w.front ? 0.8 : 1), s.wr, s.wr)); B.push(m5.premultiply(M), [1, 1, 1], NOL, NOD, [v.dirt * 0.5, v.burnt]);
        }
      }
      if (s.props) for (const [x, y, z, r] of s.props) { // blades you can count until they turn too fast, then a shimmer
        const k = v.pw || 0, B = k < 0.5 ? this.blades : this.discs; m5.compose(v1.set(x, y, z), q1.setFromAxisAngle(AZ, k < 0.5 ? v.spin : v.spin * 0.11), v2.set(r, r, r)).premultiply(M); B.push(m5, [1, 1, 1], NOL, NOD, [k < 0.5 ? 0 : smooth(0.45, 0.8, k), v.burnt]);
      }
      if (v.kind === 'heli') { this.rotor.push(m5.compose(v1.set(0, 2.94, -0.3), q1.setFromAxisAngle(AY, v.spin), ONE).premultiply(M), [1, 1, 1], NOL, NOD, [0, v.burnt]); this.rotor.push(m5.compose(v1.set(0.16, 2.16, -5.62), q1.setFromAxisAngle(AZ, Math.PI / 2).multiply(q2.setFromAxisAngle(AY, v.spin * 2.4)), v2.set(0.2, 0.6, 0.2)).premultiply(M), [1, 1, 1], NOL, NOD, [0, v.burnt]); }
    }
    for (const k in this.types) { this.types[k].near.flush(); this.types[k].far.flush(); } for (const k in this.wheels) this.wheels[k].flush(); this.wheelFar.flush(); this.rotor.flush(); this.blades.flush(); this.discs.flush(); const k = G.world?.sky; if (k) { const c = this.airL.value.copy(k.hemi.color).multiplyScalar(k.hemi.intensity * 0.5); c.r += k.sun.color.r * k.sun.intensity * 0.2; c.g += k.sun.color.g * k.sun.intensity * 0.2; c.b += k.sun.color.b * k.sun.intensity * 0.2; }
    this.headlights(cp);
  }
  /** The nearest few cars throw real light on the road. */
  headlights(cp) {
    const L = this.lit.filter((v) => v.camD < 95).sort((a, b) => (b.driver?.isPlayer ? 1e4 : -b.camD) - (a.driver?.isPlayer ? 1e4 : -a.camD)), n = Math.min(this.beams ?? 6, L.length); void cp;
    for (let i = 0; i < n; i++) { const v = L[i], h = v.kind === 'heli'; v.toWorld(0, h ? 0.7 : 0.72, v.spec.half[2] - 0.2, v1); U.uBmP.value[i].set(v1.x, v1.y, v1.z, h ? 70 : 46); U.uBmD.value[i].set(v.Z.x - v.Y.x * (h ? 0.5 : 0.07), v.Z.y - v.Y.y * (h ? 0.5 : 0.07), v.Z.z - v.Y.z * (h ? 0.5 : 0.07), h ? 0.9 : 0.8); } U.uBmN.value = n; for (let i = 0; i < n; i++) if (L[i].aimLight) { const d = L[i].aimLight; U.uBmD.value[i].set(d.x, d.y, d.z, 0.93); }
  }
  /** Nearest vehicle along a ray, using a body box and a smaller cabin box. */
  ray(ox, oy, oz, dx, dy, dz, max, skip) {
    let best = max, hv = null, ax = 0, sg = 1;
    for (const v of this.list) {
      if (v === skip || v.gone) continue; const s = v.spec, R = s.half[2] + (s.kind === 'heli' ? 4 : 0.7), px = ox - v.p.x, py = oy - v.p.y, pz = oz - v.p.z, b = px * dx + py * dy + pz * dz, c = px * px + py * py + pz * pz - R * R; if ((c > 0 && b > 0) || b * b < c || -b - R > best) continue;
      const { X, Y, Z } = v, lx = px * X.x + py * X.y + pz * X.z, ly = px * Y.x + py * Y.y + pz * Y.z, lz = px * Z.x + py * Z.y + pz * Z.z, vx = dx * X.x + dy * X.y + dz * X.z, vy = dx * Y.x + dy * Y.y + dz * Y.z, vz = dx * Z.x + dy * Z.y + dz * Z.z;
      for (const [hx, y0, y1, z0, z1] of (s.hits ||= hitBoxes(s))) {
        let t0 = 0, t1 = best, a = -1, g = 1, ok = true; for (const [o, d, lo, hi, k] of [[lx, vx, -hx, hx, 0], [ly, vy, y0, y1, 1], [lz, vz, z0, z1, 2]]) { if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) { ok = false; break; } continue; } let u = (lo - o) / d, w = (hi - o) / d, q = -1; if (u > w) { const t = u; u = w; w = t; q = 1; } if (u > t0) { t0 = u; a = k; g = q; } if (w < t1) t1 = w; if (t0 > t1) { ok = false; break; } }
        if (ok && a >= 0 && t0 < best) { best = t0; hv = v; ax = a; sg = g; }
      }
    }
    if (!hv) return null; const N = ax === 0 ? hv.X : ax === 1 ? hv.Y : hv.Z; return { t: best, v: hv, nx: N.x * sg, ny: N.y * sg, nz: N.z * sg, side: ax === 2 ? (sg > 0 ? 0 : 1) : ax === 0 ? (sg > 0 ? 2 : 3) : -1 };
  }

  /* ---------------------------------------------------------------- towing */

  /** Hitch the nearest car behind a tow truck, or let the current one go. */
  hook(t) {
    if (t.tow) { this.unhook(t); return null; } t.toWorld(0, 0.7, -t.spec.half[2] - 0.45, v1); let best = null, bd = 3.1, end = 1;
    for (const o of this.list) { if (o === t || o.kind !== 'car' || o.spec.mass > 4200 || o.towed || o.driver) continue; for (const e of [1, -1]) { o.toWorld(0, 0.7, o.spec.half[2] * e, v2); const d = v1.distanceTo(v2); if (d < bd) { bd = d; best = o; end = e; } } }
    if (!best) return null; best.towed = t; best.towEnd = end; best.wake(); t.tow = best; t.towT = 0; best.asleep = false; bus.emit('hooked', { truck: t, car: best }); return best;
  }
  unhook(t) { const o = t.tow; if (!o) return; o.towed = null; t.tow = null; bus.emit('unhooked', { truck: t, car: o }); }
  /** Ball joint between the boom and the raised end of the towed car. */
  joint(t, dt) {
    const o = t.tow; if (o.gone || t.gone || o.dead || t.dead) return this.unhook(t); t.towT += dt; const lift = 0.45 + 0.5 * Math.min(1, t.towT / 0.8), it = 5; for (let k = 0; k < it; k++) {
      t.toWorld(0, lift, -t.spec.half[2] - 0.5, v1); o.toWorld(0, 0.42, (o.spec.half[2] - 0.1) * o.towEnd, v2); const ex = v1.x - v2.x, ey = v1.y - v2.y, ez = v1.z - v2.z; if (ex * ex + ey * ey + ez * ez > 26) return this.unhook(t); ra.copy(v1).sub(t.p); rb.copy(v2).sub(o.p); t.velAt(ra, va); o.velAt(rb, vb);
      const bias = Math.min(9, 0.22 / Math.max(dt, 0.004)); for (const [n, e] of [[AX, ex], [AY, ey], [AZ, ez]]) { const rel = (vb.x - va.x) * n.x + (vb.y - va.y) * n.y + (vb.z - va.z) * n.z, j = clamp((e * bias - rel) / (t.invMass(ra, n) + o.invMass(rb, n)) / it * 1.6, -o.spec.mass * 1.6, o.spec.mass * 1.6); o.impulse(rb, n.x * j, n.y * j, n.z * j); t.impulse(ra, -n.x * j, -n.y * j * 0.5, -n.z * j, 0.35); }
    }
    o.w.multiplyScalar(1 - Math.min(1, 1.2 * dt)); o.asleep = false; if (o.speed > 0.4 || t.speed > 0.4) o.hand = false;
  }

  /** Closest vehicle to a point, optionally filtered. */
  nearest(x, z, r, fn) { let b = null, bd = r; for (const v of this.list) { const d = Math.hypot(v.p.x - x, v.p.z - z) - v.spec.half[2] * 0.4; if (d < bd && (!fn || fn(v))) { bd = d; b = v; } } return b; }
}

/** Height of the bodywork along the centre line, front to back, so people can stand and roll on it. */
function profile(geos, hz, N = 25) {
  const top = new Float32Array(N); for (const g of geos) { if (!g) continue; const p = g.attributes.position.array, I = g.index.array; for (let k = 0; k < I.length; k += 3) {
    const a = I[k] * 3, b = I[k + 1] * 3, c = I[k + 2] * 3, z0 = Math.min(p[a + 2], p[b + 2], p[c + 2]), z1 = Math.max(p[a + 2], p[b + 2], p[c + 2]); for (let i = Math.max(0, Math.ceil(((z0 / hz + 1) / 2) * (N - 1))); i <= Math.min(N - 1, ((z1 / hz + 1) / 2) * (N - 1)); i++) {
      const z = ((i / (N - 1)) * 2 - 1) * hz, cut = []; for (const [u, v] of [[a, b], [b, c], [c, a]]) { const d = p[v + 2] - p[u + 2]; if (Math.abs(d) < 1e-6) continue; const t = (z - p[u + 2]) / d; if (t >= 0 && t <= 1) cut.push([p[u] + (p[v] - p[u]) * t, p[u + 1] + (p[v + 1] - p[u + 1]) * t]); } if (cut.length < 2) continue;
      const [q, r] = cut, lo = Math.max(-0.32, Math.min(q[0], r[0])), hi = Math.min(0.32, Math.max(q[0], r[0])); if (lo > hi) continue; const at = (x) => (Math.abs(r[0] - q[0]) < 1e-6 ? Math.max(q[1], r[1]) : q[1] + ((x - q[0]) / (r[0] - q[0])) * (r[1] - q[1])); top[i] = Math.max(top[i], at(lo), at(hi)); } } }
  for (let i = 1; i < N; i++) if (!top[i]) top[i] = top[i - 1]; for (let i = N - 2; i >= 0; i--) if (!top[i]) top[i] = top[i + 1]; return top;
}
/** [half width, y0, y1, z0, z1] around the centre of mass. */
function hitBoxes(s) {
  const [hx, hy, hz] = s.half, H = hy * 2, c = s.cg; if (s.kind === 'heli') return [[hx * 0.95, 0.2 - c, H - c, -1.6, hz], [0.3, 1.2 - c, 2.3 - c, -6, -1.6]]; if (s.kind === 'boat') return [[hx, -0.1 - c, 0.8 - c, -hz, hz]]; if (s.kind === 'plane') return [[hx * 0.95, (s.floats ? 0 : s.belly) - c, H * 0.96 - c, -hz, hz]]; if (s.kind === 'hover') return [[hx, 0.02 - c, 1.1 - c, -hz, hz], [0.95, 0.74 - c, 2.7 - c, -2.1, -1.4]]; if (s.kind === 'balloon') return [[hx, -c, 1.2 - c, -hz, hz]]; if (s.kind === 'bike') return [[0.3, 0.1 - c, 1.02 - c, -hz, hz]];
  return H > 2 ? [[hx, 0.25 - c, H - c, -hz, hz]] : [[hx, 0.18 - c, H * 0.62 - c, -hz, hz], [hx * 0.8, H * 0.62 - c, H * 0.98 - c, -hz * 0.6, hz * 0.32]];
}

/** What a propeller looks like at speed: a ghost of three blades and a ring of painted tips. */
const blurMaterial = (light) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...U, uL: light },
  vertexShader: 'attribute vec2 iE; varying vec2 vQ; varying vec3 vWP; varying float vA; void main() { vQ = position.xy; vA = iE.x; vec4 w = modelMatrix * instanceMatrix * vec4( position, 1.0 ); vWP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
  fragmentShader: `varying vec2 vQ; varying vec3 vWP; varying float vA; uniform vec3 uL; ${FOG_GLSL} void main() { float r = length( vQ ), a = atan( vQ.y, vQ.x ), s = 0.5 + 0.5 * cos( a * 3.0 ), tip = smoothstep( 0.84, 0.88, r ); float k = vA * smoothstep( 0.1, 0.24, r ) * ( 1.0 - smoothstep( 0.985, 1.0, r ) ) * ( 0.1 + 0.2 * s * s * s + tip * 0.12 ); vec3 c = mix( vec3( 0.05, 0.055, 0.06 ), vec3( 0.95, 0.62, 0.06 ), tip ) * uL; gl_FragColor = vec4( mix( c, sfFogCol( vWP ), sfFogAmt( vWP ) ), k ); }` });

/** Concatenate two geometries that share attributes. */
function join(a, b) {
  const g = new THREE.BufferGeometry(), n = a.attributes.position.count; for (const k in a.attributes) { const A = a.attributes[k], B = b.attributes[k], o = new Float32Array(A.array.length + B.array.length); o.set(A.array); o.set(B.array, A.array.length); g.setAttribute(k, new THREE.BufferAttribute(o, A.itemSize)); }
  const I = [...a.index.array]; for (const i of b.index.array) I.push(i + n); g.setIndex(I); return g;
}
