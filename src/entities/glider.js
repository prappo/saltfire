import * as THREE from 'three';
import { G, bus } from '../core/ctx.js';
import { Geo, angleDelta, clamp, damp, rgb } from '../core/util.js';
import { STATIC_ATTRS } from '../gfx/materials.js';
import { floorAt, pushCircle } from '../world/colliders.js';
import { waveAt } from '../gfx/water.js';

/**
 * The folding wing in Kai's rucksack. It opens with the jump key whenever there is
 * enough air underneath, steers like the aeroplanes, and always lands him on his feet.
 */
const BAR = 1.93, REACH = 0.16; // where his hands are, above and ahead of his feet
const q1 = new THREE.Quaternion(), e1 = new THREE.Euler(0, 0, 0, 'YXZ'), off = new THREE.Vector3();

function wingGeo() {
  const g = new Geo(STATIC_ATTRS), cols = ['#e2543a', '#f6efe0', '#1d8f94', '#f6c531', '#1d8f94', '#f6efe0', '#e2543a', '#e2543a'].map(rgb), N = 8, K = 3;
  const P = (s, u, v) => { const L = [2.7 * u, 0.62 - 0.12 * u, 1.3 - 2.05 * u ** 1.15], R = [2.7 * u, 0.5 - 0.0 * u, -1.0 + 0.25 * u + 0.42 * Math.sin(u * Math.PI)]; return [s * (L[0] + (R[0] - L[0]) * v), L[1] + (R[1] - L[1]) * v + 0.26 * Math.sin(Math.min(1, u * 1.05) * Math.PI) * Math.sin(Math.min(1, v * 0.9 + 0.08) * Math.PI), L[2] + (R[2] - L[2]) * v]; };
  const face = (a, b, c, d, col, up) => { const ux = b[0] - a[0], uz = b[2] - a[2], wx = c[0] - a[0], wz = c[2] - a[2], ny = uz * wx - ux * wz; if (ny > 0 === up) g.quad(a, b, c, d, col); else g.quad(d, c, b, a, col); };
  g.set('aS', 0, 0.1, 0.85, 0); for (const s of [1, -1]) for (let i = 0; i < N; i++) for (let j = 0; j < K; j++) { const a = P(s, i / N, j / K), b = P(s, (i + 1) / N, j / K), c = P(s, (i + 1) / N, (j + 1) / K), d = P(s, i / N, (j + 1) / K), lo = (p) => [p[0], p[1] - 0.012, p[2]]; face(a, b, c, d, cols[i], true); face(lo(a), lo(b), lo(c), lo(d), cols[i].map((v) => v * 0.8), false); }
  g.set('aS', 0, 0.02, 0.35, 0.6); const t = '#cfd6da'; g.bar([0, 0.6, 1.34], [0, 0.5, -1.04], 0.022, 6, t); for (const s of [1, -1]) { g.bar([0, 0.62, 1.32], P(s, 1, 0), 0.02, 6, t); g.bar([0.44 * s, 0, 0], [0, 0.6, 0.1], 0.016, 6, t); g.bar([0.44 * s, 0, 0], P(s, 0.55, 0.2), 0.005, 4, '#22282b'); }
  g.bar([0.46, 0, 0], [-0.46, 0, 0], 0.02, 8, '#22282b'); g.bar([0.42, 0, 0], [0.2, 0, 0], 0.028, 8, '#e2543a'); g.bar([-0.42, 0, 0], [-0.2, 0, 0], 0.028, 8, '#e2543a'); return g.build();
}

export class Glider {
  constructor(P) { this.P = P; this.yaw = 0; this.sp = 0; this.roll = 0; this.nose = 0; this.size = 0; this.used = 0; }
  get on() { return this.P.state === 'glide'; }
  /** Height of his feet above whatever is below, sea included. */
  get above() { const p = this.P.pos; return p.y - Math.max(floorAt(p.x, p.z, p.y, 0.1), waveAt(p.x, p.z)); }
  open() {
    const P = this.P, H = P.human; if (P.state !== 'foot' || P.swim || P.dead || H.rag) return false; const sp = Math.hypot(P.v.x, P.v.z);
    P.setState('glide'); H.setState('glide', 0.28); H.gesture = null; H.punch = null; H.aim = false; H.hold = null; H.crouch = 0; P.aiming = false; P.sneak = false; P.hip = 0; this.yaw = sp > 3 ? Math.atan2(P.v.x, P.v.z) : H.yaw; this.sp = clamp(sp, 5, 26); this.roll = this.nose = 0; this.size = 0.05; this.used++; P.sq.setFromEuler(e1.set(0.1, this.yaw, 0));
    if (!this.mesh) { this.mesh = new THREE.Mesh(wingGeo(), G.world.staticMat); this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; G.scene.add(this.mesh); } G.audio?.at('whoosh', P.pos, 0.7); G.audio?.at('grab', P.pos, 0.5); bus.emit('glide', this); return true;
  }
  /** Put the wing away and hand him back to his feet. */
  fold(air) { const P = this.P, H = P.human; P.setState('foot'); H.mesh.rotation.set(0, (H.yaw = this.yaw), 0); P.grounded = !air; P.airT = 0; if (this.mesh) this.mesh.visible = false; }
  step(dt, I) {
    const P = this.P, H = P.human, p = P.pos, v = P.v, go = G.control !== false, mx = go ? I.moveX : 0, my = go ? I.moveY : 0;
    // the turn keys steer; with the mouse in use the wing follows the view instead
    let turn = -mx * 1.75; if (go && Math.abs(mx) < 0.1 && I.lastLook < 0.9) turn = clamp(angleDelta(this.yaw, G.cam.yaw) * 1.7, -1.6, 1.6);
    const far = Math.max(Math.abs(p.x), Math.abs(p.z)); if (far > 1320) turn = clamp(angleDelta(this.yaw, Math.atan2(-p.x, -p.z)) * 2, -1.8, 1.8);
    this.yaw += turn * dt; this.roll = damp(this.roll, turn * 0.36, 4, dt); this.nose = damp(this.nose, my, 3, dt); this.size = damp(this.size, 1, 11, dt); const fast = Math.max(0, my), slow = Math.max(0, -my), want = 10.5 + 6 * fast - 4.5 * slow; this.sp = damp(this.sp, want, this.sp > want ? 0.8 : 1.7, dt);
    const up = G.rise ? G.rise(p.x, p.y, p.z) : 0; P.vy = damp(P.vy, up || -(1.9 + 2.2 * fast - 0.5 * slow), up ? 2.6 : 2.4, dt); v.x = Math.sin(this.yaw) * this.sp; v.z = Math.cos(this.yaw) * this.sp;
    const c = pushCircle(p.x + v.x * dt, p.z + v.z * dt, 0.5, p.y + 0.25, p.y + 2.1, 0.2); if (c.hit) { // slide along walls and swing away from them
      const vn = v.x * c.nx + v.z * c.nz; if (vn < 0) { const tx = v.x - vn * c.nx, tz = v.z - vn * c.nz; this.yaw += Math.hypot(tx, tz) > 0.6 ? angleDelta(this.yaw, Math.atan2(tx + c.nx * 1.5, tz + c.nz * 1.5)) * Math.min(1, 7 * dt) : 3 * dt; this.sp = Math.max(4, this.sp * (1 - Math.min(1, 1.6 * dt))); } }
    p.x = c.x; p.z = c.z; p.y += P.vy * dt; H.yaw = this.yaw; H.vx = 0; H.vz = this.sp; H.fallV = P.vy; H.airT = 0.5; H.glide = this.nose; H.bank = turn; P.grounded = false; P.airT = 0;
    const f = floorAt(p.x, p.z, p.y - P.vy * dt, 0.4), wl = waveAt(p.x, p.z); if (p.y <= f + 0.02 && P.vy <= 0.6) { p.y = f; this.fold(false); P.vy = 0; v.multiplyScalar(0.62); H.setState('move', 0.22); H.landT = 0.5; G.audio?.at('land', p, 0.45); bus.emit('glided', this); return; }
    if (wl > f + 1.2 && p.y < wl - 0.6) { this.fold(true); P.vy = -1; v.multiplyScalar(0.35); bus.emit('splash', { x: p.x, y: wl, z: p.z, k: 0.5 }); return; }
    if (go && P.st > 0.4 && (I.pressed('jump') || I.take('enter'))) { this.fold(true); H.setState('air', 0.15); P.shut = G.time; return; }
    q1.setFromEuler(e1.set(0.1 + 0.26 * this.nose, this.yaw, -this.roll)); (P.sq ||= new THREE.Quaternion()).copy(q1);
  }
  /** Draw it in his hands. */
  late() { const m = this.mesh; if (!m) return; m.visible = this.on; if (!m.visible) return; m.quaternion.copy(this.P.sq); m.position.copy(off.set(0, BAR, REACH).applyQuaternion(m.quaternion).add(this.P.pos)); m.scale.setScalar(this.size); }
}
