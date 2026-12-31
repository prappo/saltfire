import * as THREE from 'three';
import { G, ease } from '../core/ctx.js';
import { angleDelta, clamp, damp, lerp, smooth } from '../core/util.js';
import { floorAt } from '../world/colliders.js';
import { waveAt } from '../gfx/water.js';
import { poi } from '../world/city.js';
import { swingGeo, trolleyGeo } from '../world/wonders.js';

/**
 * Things that carry Kai along: a slide, a swing, the big wheel and the zip lines.
 * Each one is a "trip" for Player.mount(): it moves him, poses him and tells the camera where to look.
 */
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), GRAV = 15, SEAT = 0.855, UP = V(0, 1, 0), ONE = V(1, 1, 1);
const p = V(), t = V(), s = V(), u = V(), d = V(), e = new THREE.Euler(0, 0, 0, 'YXZ'), m = new THREE.Matrix4(), q = new THREE.Quaternion();
const stick = (I) => (G.control === false ? [0, 0] : [I.moveX, I.moveY]);
/** Sit him on a point, with `up` as his up. */
const sit = (P, x, y, z, up) => P.pos.set(x - up.x * SEAT, y - up.y * SEAT, z - up.z * SEAT);

/* ------------------------------------------------------------------- the slide */

/** Down the chute on the seat of his trousers. The walls are round, so bends throw him up the side. */
export class Slide {
  constructor(path, done) {
    const n = path.length; this.P = path.map((a) => V(...a)); this.S = [0]; for (let i = 1; i < n; i++) this.S.push(this.S[i - 1] + this.P[i].distanceTo(this.P[i - 1])); this.len = this.S[n - 1]; this.T = this.P.map((_, i) => V().subVectors(this.P[Math.min(n - 1, i + 1)], this.P[Math.max(0, i - 1)]).normalize());
    const bend = this.T.map((a, i) => { const b = this.T[Math.max(0, i - 2)], c = this.T[Math.min(n - 1, i + 2)], L = this.S[Math.min(n - 1, i + 2)] - this.S[Math.max(0, i - 2)]; return angleDelta(Math.atan2(b.x, b.z), Math.atan2(c.x, c.z)) / Math.max(0.5, L); }); this.K = bend.map((_, i) => { let k = 0, c = 0; for (let j = Math.max(0, i - 3); j <= Math.min(n - 1, i + 3); j++) { k += bend[j]; c++; } return k / c; });
    this.touch = ['', 'Hop off']; this.pose = 'sit'; this.sit = { lean: -0.4, hands: [0.42, 0.98, 0.14], feet: [-0.05, 0.8, 0.11] }; this.steers = true; this.cam = { dist: 5.2, pitch: -0.36, k: 4.5, fov: 68 }; this.done = done;
  }
  start(P) { this.who = P; this.s = 1.2; this.sp = 4; this.a = this.av = 0; this.t = 0; this.i = 0; this.won = 0; this.lean = 0; this.fresh = true; this.at(this.s); this.heading = Math.atan2(t.x, t.z); this.seat = V().copy(p); return P.mount(this); }
  /** Where the chute is at distance s: point, direction and how sharply it bends to the left. */
  at(s0) { const { P, S, T, K } = this; let i = this.i; while (i < P.length - 2 && S[i + 1] < s0) i++; while (i > 0 && S[i] > s0) i--; this.i = i; const k = clamp((s0 - S[i]) / (S[i + 1] - S[i])); p.lerpVectors(P[i], P[i + 1], k); t.lerpVectors(T[i], T[i + 1], k).normalize(); s.set(t.z, 0, -t.x).normalize(); u.crossVectors(t, s); return lerp(K[i], K[i + 1], k); }
  step(dt, I) {
    const P = this.who, [mx, my] = stick(I), H = P.human; this.t += dt; const k = this.at(this.s), drag = my > 0.3 ? 0.0086 : my < -0.3 ? 0.055 : 0.0152; this.sp = clamp(this.sp + (GRAV * -t.y - 0.2 - drag * this.sp * this.sp) * dt, 4, 26); this.s += this.sp * dt; if (this.s >= this.len - 0.3) return this.finish();
    const R = 1.15, bend = this.at(this.s); void k; this.av += ((-GRAV * Math.sin(this.a) - this.sp * this.sp * bend * Math.cos(this.a)) / R - mx * 15 - this.av * 2.6) * dt; this.a += this.av * dt; if (Math.abs(this.a) > 1.28) { this.a = Math.sign(this.a) * 1.28; this.av *= 0.2; }
    d.copy(s).multiplyScalar(Math.sin(this.a)).addScaledVector(u, -Math.cos(this.a)); p.addScaledVector(u, 0.35).addScaledVector(d, R); d.negate(); sit(P, p.x, p.y, p.z, d); this.seat.copy(p); P.sq.setFromRotationMatrix(m.makeBasis(s.crossVectors(d, t).normalize(), d, t)); H.yaw = this.heading = Math.atan2(t.x, t.z);
    const w = this.sit, tuck = my > 0.3; w.lean = damp(w.lean, tuck ? -0.92 : my < -0.3 ? 0.05 : -0.4 + Math.sin(this.t * 5) * 0.04, 7, dt); w.hands[0] = damp(w.hands[0], tuck ? 0.1 : 0.42 + Math.sin(this.t * 9) * 0.05, 9, dt); w.hands[1] = damp(w.hands[1], tuck ? 0.3 : 0.98, 9, dt); w.hands[2] = damp(w.hands[2], tuck ? 0.2 : 0.14, 9, dt); w.feet[0] = damp(w.feet[0], my < -0.3 ? -0.24 : -0.05, 9, dt); this.lean = clamp(this.a * 0.16, -0.16, 0.16);
    G.audio?.rush(P.pos, smooth(3, 18, this.sp)); const n = this.sp > 8 ? 2 : 1; for (let i = 0; i < n; i++) G.fx.add({ x: p.x - t.x * 0.4, y: p.y + 0.06, z: p.z - t.z * 0.4, vx: t.x * this.sp * 0.55 + (Math.random() - 0.5) * 2.4, vy: 0.6 + Math.random() * 2.2, vz: t.z * this.sp * 0.55 + (Math.random() - 0.5) * 2.4, life: 0.3 + Math.random() * 0.35, s0: 0.08, s1: 0.4, type: 4, a: 0.4, grav: 10, drag: 0.6 });
    if (G.control !== false && this.t > 0.6 && I.take('enter')) P.unmount(t.x * 3, 3, t.z * 3, H.yaw);
  }
  eye(o) { return o.copy(this.seat).addScaledVector(UP, 1.15); }
  finish() { const P = this.who; this.at(this.len - 0.3); this.won = this.t; P.unmount(t.x * this.sp, Math.max(3.2, t.y * this.sp + 2.2), t.z * this.sp, Math.atan2(t.x, t.z)); G.audio?.at('whoosh', P.pos, 0.8); P.human.play('cheer', 0.9); }
}

/* ------------------------------------------------------------------- the swing */

/** Eleven metres of rope. Push with W, let go with Space at the top. */
export class Swing {
  constructor(S, fly) {
    this.S = S; this.L = S.len; this.g = 20; this.a = 0.05; this.w = 0; this.mesh = new THREE.Mesh(swingGeo(S.len), G.world.staticMat); this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.position.set(S.x, S.y + S.h, S.z); this.mesh.rotation.order = 'YXZ'; G.scene.add(this.mesh); this.fly = fly; this.who = null;
    this.touch = ['Let go', 'Get off']; this.pose = 'sit'; this.sit = { lean: -0.1, hands: [0.63, 0.56, 0.04], feet: [-0.5, 0.4, 0.11] }; this.cam = { dist: 7.2, pitch: -0.1, k: 2.4, fov: 64 }; this.heading = S.yaw; this.lean = 0;
  }
  /** How high it is swinging, in radians. */
  get amp() { return Math.acos(clamp(Math.cos(this.a) - (this.w * this.w * this.L) / (2 * this.g), -1, 1)); }
  swing(dt, push, brake) { const n = Math.max(1, Math.ceil(dt / 0.012)), h = dt / n; for (let i = 0; i < n; i++) { this.w += (-(this.g / this.L) * Math.sin(this.a) - this.w * (0.02 + brake) + push * Math.sign(this.w || 1)) * h; this.a = clamp(this.a + this.w * h, -1.5, 1.5); } this.mesh.rotation.set(-this.a, this.S.yaw, 0); this.mesh.updateMatrixWorld(true); }
  idle(dt) { if (!this.who) this.swing(dt, 0.02 * Math.sin(G.time * 0.31), this.amp > 0.12 ? 0.5 : 0.02); }
  start(P) { this.who = P; this.fresh = true; if (!P.mount(this)) { this.who = null; return false; } if (this.amp < 0.3) this.w = 0.42; this.t = 0; this.seatHer(0.016); return true; }
  step(dt, I) {
    const P = this.who, [mx, my] = stick(I), A = this.amp, want = my > 0.3 ? 1.36 : my < -0.3 ? 0 : ease(0.72, 0.3); void mx; this.t += dt; this.swing(dt, A < want ? (my > 0.3 ? 1.3 : 0.5) : 0, my < -0.3 ? 0.9 : A > want + 0.1 && my <= 0.3 ? 0.08 : 0); this.seatHer(dt); const v = Math.abs(this.w * this.L); if (v > 5) G.audio?.rush(P.pos, smooth(4, 19, v) * 0.6);
    if (G.control === false) return; if (I.pressed('jump')) { const k = ease(1.18, 1), v2 = this.w * this.L * k; const sn = Math.sin(this.S.yaw), cs = Math.cos(this.S.yaw), h = v2 * Math.cos(this.a), up = v2 * Math.sin(this.a); P.unmount(sn * h, up + 2, cs * h, v2 >= 0 ? this.S.yaw : this.S.yaw + Math.PI); P.human.play('cheer', 0.8); G.audio?.at('jump', P.pos, 0.6); this.fly(P); } else if (this.t > 0.5 && I.take('enter')) this.getOff();
  }
  seatHer(dt) {
    const P = this.who, w = this.sit, k = smooth(-1.4, 1.4, this.w); P.sq.setFromEuler(e.set(-this.a, this.S.yaw, 0)); d.set(0, 1, 0).applyQuaternion(P.sq); p.set(0, -this.L + 0.01, -0.06).applyQuaternion(P.sq).add(this.mesh.position); sit(P, p.x, p.y, p.z, d); P.human.yaw = this.S.yaw; const big = smooth(0.1, 0.8, this.amp);
    w.feet[0] = damp(w.feet[0], lerp(-0.5, lerp(-0.72, -0.06, k), big), 9, dt); w.feet[1] = damp(w.feet[1], lerp(0.4, lerp(0.02, 0.8, k), big), 9, dt); w.lean = damp(w.lean, lerp(-0.08, lerp(0.34, -0.62, k), big), 6, dt); w.hands[1] = damp(w.hands[1], lerp(0.5, 0.62, k), 6, dt);
  }
  getOff() { const P = this.who, S = this.S, sn = Math.sin(S.yaw), cs = Math.cos(S.yaw); G.ui.blink(0.35); P.dismount(); const x = S.x + cs * 1.9 - sn * 1.6, z = S.z - sn * 1.9 - cs * 1.6; P.place(x, floorAt(x, z, S.y + 2, 1), z, S.yaw); G.cam.snap(S.yaw, -0.12); }
  off() { this.who = null; }
  /** Half way between the seat and where it hangs still, so the view sways instead of lurching. */
  eye(o) { const S = this.S; return o.set(S.x, S.y + S.h - this.L + 1.5, S.z).lerp(p.copy(this.who.pos).addScaledVector(UP, 1.3), 0.62); }
}

/* ------------------------------------------------------------------- the big wheel */

/** A seat in a gondola with the whole city underneath. */
export class Wheel {
  constructor(done) { this.W = poi.wheel; this.touch = ['Jump', 'Get off']; this.pose = 'sit'; this.sit = { lean: -0.16, feet: [-0.37, 0.4, 0.13] }; this.cam = { dist: 5.6, pitch: -0.16, k: 2, wait: 99, fov: 64 }; this.heading = Math.PI; this.done = done; this.lean = 0; }
  get at() { return { x: this.W.x, y: 4.3, z: this.W.z - 6.4 }; }
  start(P) { const L = G.world.landmarks; this.who = P; if (!P.mount(this)) return false; G.ui.blink(0.35); this.i = L.rider = L.lowest; this.turned = 0; this.was = L.a; this.t = 0; this.fresh = true; this.late(); G.cam.snap(Math.PI, -0.14); return true; }
  step(dt, I) {
    const P = this.who, L = G.world.landmarks; this.t += dt; this.turned += Math.abs(angleDelta(this.was, L.a)); this.was = L.a; this.late(); if (G.control === false) return; const high = P.pos.y - 4.3; if (this.t < 0.5) return;
    if (I.take('enter') || I.take('use')) return this.getOff(); if (I.pressed('jump') && high > 9) { const { x, y, z } = P.pos; P.unmount(0, 2.5, -5, Math.PI); P.pos.set(x, y + 0.6, z - 1.6); P.airT = 0.3; P.wing.open(); return; }
    G.ui.prompt(high > 9 ? `${G.ui.key('jump')} Jump out and glide &nbsp; ${G.ui.key('use')} Get off` : `${G.ui.key('use')} Get off`);
  }
  late() { const P = this.who; G.world.landmarks.seat(this.i, m); m.decompose(p, q, s); P.sq.copy(q).multiply(Wheel.turn); d.set(0, 1, 0).applyQuaternion(q); p.set(0, -1.54, 0.5).applyMatrix4(m); sit(P, p.x, p.y, p.z, d); P.human.yaw = Math.PI; }
  getOff() { const P = this.who, a = this.at; G.ui.blink(0.4); P.dismount(); P.place(a.x, floorAt(a.x, a.z, 5.5, 1), a.z, Math.PI); G.cam.snap(Math.PI, -0.12); this.done?.(this.turned); }
  off() { G.world.landmarks.rider = -1; }
  eye(o) { return o.copy(this.who.pos).addScaledVector(UP, 1.45); }
}
Wheel.turn = new THREE.Quaternion().setFromAxisAngle(UP, Math.PI);

/* ------------------------------------------------------------------- zip lines */

const HANDS = 1.93, REACH = 0.16;
export class Zip {
  constructor(z, done) { this.z = z; this.A = V(...z.a); this.B = V(...z.b); this.len = z.len; this.touch = ['Let go', '']; this.pose = 'glide'; this.steers = true; this.heading = z.yaw; this.cam = { dist: 6, pitch: -0.3, k: 3, fov: 68 }; this.done = done; this.lean = 0; this.s = 0; this.who = null; this.swayA = this.swayV = 0; }
  /** Where the hands are, a little under the wire. */
  on(k, o) { return o.lerpVectors(this.A, this.B, k).setY(lerp(this.A.y, this.B.y, k) - 4 * this.z.sag * k * (1 - k) - 0.2); }
  start(P) { this.who = P; this.from = P.pos.clone(); this.t = 0; this.s = 0.4; this.sp = 0; this.won = false; this.fresh = true; this.swayA = this.swayV = 0; if (!P.mount(this)) { this.who = null; return false; } G.audio?.at('grab', P.pos, 0.6); return true; }
  step(dt, I) {
    const P = this.who, H = P.human, [mx] = stick(I); this.t += dt; const lift = smooth(0, 0.55, this.t), k = this.s / this.len, slope = (this.A.y - this.B.y) / this.len + (4 * this.z.sag * (1 - 2 * k)) / this.len, left = this.len - this.s;
    if (lift >= 1) { this.sp += (GRAV * slope * 0.9 - 0.0052 * this.sp * this.sp) * dt; this.sp = clamp(this.sp, 3, Math.max(3.4, Math.min(31, left * 1.15))); } this.s = Math.min(this.len, this.s + this.sp * dt); this.on(this.s / this.len, p); this.top = (this.top || V()).copy(p);
    this.swayV += (-9 * this.swayA - mx * 5 - this.swayV * 1.3) * dt; this.swayA = clamp(this.swayA + this.swayV * dt, -0.7, 0.7); const tilt = lerp(0, 0.22, smooth(4, 20, this.sp)); P.sq.setFromEuler(e.set(tilt, this.z.yaw, -this.swayA)); H.yaw = this.z.yaw; H.glide = damp(H.glide || 0, smooth(6, 24, this.sp), 3, dt); H.bank = -mx * 0.6; this.lean = -this.swayA * 0.2;
    d.set(0, HANDS, REACH).applyQuaternion(P.sq); p.sub(d); if (lift < 1) p.lerpVectors(this.from, p, lift); P.pos.copy(p); G.audio?.rush(P.pos, smooth(3, 24, this.sp)); if (this.sp > 6 && Math.random() < 0.25) G.fx.spark(this.top.x, this.top.y + 0.25, this.top.z, 0, -0.4, 0, 1);
    if (this.s >= this.len - 0.05) { this.won = true; const sn = Math.sin(this.z.yaw), cs = Math.cos(this.z.yaw); P.unmount(sn * 2, 0, cs * 2, this.z.yaw); return; } if (G.control === false || this.t < 0.8) return; if (I.pressed('jump') || I.take('enter')) { this.won = false; P.unmount(Math.sin(this.z.yaw) * this.sp * 0.9, 1.5, Math.cos(this.z.yaw) * this.sp * 0.9, this.z.yaw); }
  }
  off() { this.who = null; }
  eye(o) { return o.copy(this.who.pos).addScaledVector(UP, 1.5); }
}
/** The handles, waiting at the top or running along with somebody. */
export class Trolleys {
  constructor(zips) { this.zips = zips; this.I = new THREE.InstancedMesh(trolleyGeo(), G.world.staticMat, Math.max(1, zips.length)); this.I.castShadow = true; this.I.frustumCulled = false; G.scene.add(this.I); this.draw(); }
  draw() { this.zips.forEach((z, i) => { if (z.who && z.top) p.copy(z.top); else z.on(0.4 / z.len, p); q.setFromAxisAngle(UP, z.z.yaw); if (z.who) q.copy(z.who.sq); this.I.setMatrixAt(i, m.compose(p, q, ONE)); }); this.I.instanceMatrix.needsUpdate = true; }
}
/** Is there room for the wing under him? */
export const over = (x, y, z) => y - Math.max(floorAt(x, z, y, 0.1), waveAt(x, z));
