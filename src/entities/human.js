import * as THREE from 'three';
import { G } from '../core/ctx.js';
import { TAU, clamp, damp, dampAngle, lerp, smooth, rgb } from '../core/util.js';
import { makeHumanMaterial } from '../gfx/materials.js';
import { floorAt, pushCircle } from '../world/colliders.js';
import { waveAt } from '../gfx/water.js';
import { heightAt } from '../world/terrain.js';
import { B, JOINT, PARENT, buildBody, CUT } from './body.js';

/**
 * A skinned character. All motion is computed: legs come from an analytic gait
 * solved with two-bone IK, arms are swung or reached with IK, and changes of
 * state crossfade from whatever pose the body was in, including a ragdoll.
 */
const N = PARENT.length, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion();
const J = JOINT.map((j) => V(...j)), OFF = J.map((j, i) => (PARENT[i] < 0 ? j.clone() : j.clone().sub(J[PARENT[i]])));
const UP = V(0, 1, 0), FWD = V(0, 0, 1), L_THIGH = 0.425, L_SHIN = 0.417, L_UARM = 0.282, L_FARM = 0.25;

const _e = new THREE.Euler(), _q = Q(), _q2 = Q(), _m = new THREE.Matrix4(), a1 = V(), a2 = V(), a3 = V(), a4 = V(), a5 = V(), a6 = V(), bx = V(), by = V(), bz = V();
const bodies = new Map();
/** Geometry is shared between everyone wearing the same outfit. */
export function bodyFor(o) { const k = JSON.stringify(o); if (!bodies.has(k)) bodies.set(k, buildBody(o)); return bodies.get(k); }

/** Orientation whose -y runs along `dir` and whose +z leans towards `fwd`. */
function aimBone(dir, fwd, out) { by.copy(dir).negate(); bz.copy(fwd).addScaledVector(dir, -fwd.dot(dir)); if (bz.lengthSq() < 1e-6) bz.set(0, 0, 1).addScaledVector(dir, -dir.z); bz.normalize(); bx.crossVectors(by, bz).normalize(); return out.setFromRotationMatrix(_m.makeBasis(bx, by, bz)); }

export class Human {
  constructor(outfit, colors, o = {}) {
    this.geo = bodyFor(outfit); this.outfit = outfit; const pal = colors.map((c) => new THREE.Vector3(...rgb(c))); while (pal.length < 8) pal.push(new THREE.Vector3(0.8, 0.8, 0.8));
    this.mat = makeHumanMaterial(pal); this.colors = colors; this.scale = o.scale || 1; this.face = this.mat.userData.uFace.value; this.face.x = outfit.beard ? 0.97 : outfit.boy ? -1 : outfit.fem ? 0 : Math.random() * 0.26; this.face.w = (CUT[outfit.top] || 6) + (outfit.fem ? 0.2 : 0); this.blinkT = 1 + Math.random() * 4; this.speak = 0; this.shut = false; // eyes closed for good
    this.mesh = new THREE.SkinnedMesh(this.geo, this.mat); this.bones = J.map((j, i) => { const b = new THREE.Bone(); b.position.copy(OFF[i]); return b; }); this.bones.forEach((b, i) => { if (PARENT[i] >= 0) this.bones[PARENT[i]].add(b); }); this.mesh.add(this.bones[0]); this.mesh.updateMatrixWorld(true);
    this.mesh.bind(new THREE.Skeleton(this.bones)); this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.boundingSphere = new THREE.Sphere(V(0, 1, 0), 1.7); this.mesh.scale.setScalar(this.scale); if (outfit.boy) { this.bones[B.HEAD].scale.setScalar(1.085); this.bones[B.HEAD].position.y -= 0.014; } // he has not grown into it yet
    this.pos = this.mesh.position; this.yaw = 0;
    // pose under construction: local rotations plus hip position, with model-space copies for IK
    this.lq = J.map(Q); this.wq = J.map(Q); this.wp = J.map(() => V()); this.hip = V(); this.cur = J.map(Q); this.curHip = V().copy(J[0]); this.src = J.map(Q); this.srcHip = V(); this.blend = 1; this.blendDur = 0.2;
    // animation inputs, written by whoever controls the character
    this.state = 'move'; this.vx = 0; this.vz = 0; this.sp = 0; this.phase = Math.random(); this.lean = 0; this.turn = 0; this.crouch = 0; this.squat = 0; this.patY = 0.8; this.patZ = 0.55; this.aimW = 0; this.aim = false; this.aimYaw = 0; this.aimPitch = 0; this.hold = null; this.gesture = null; this.gT = 0; this.recoil = 0; this.t = Math.random() * 20; this.lookYaw = 0; this.lookPitch = 0; this.hurtT = 0; this.punch = null; this.sit = null; this.fallV = 0; this.airT = 0; this.landT = 0; this.tail = V(); this.tailV = V(); this.lastHead = V(); this.foot = [0, 0]; this.ik = false; this.rag = null; this.hands = [V(), V()]; this.gun = new THREE.Matrix4();
  }
  set visible(v) { this.mesh.visible = v; } get visible() { return this.mesh.visible; }
  setState(s, dur = 0.2) { if (this.state === s) return; this.state = s; this.crossfade(dur); }
  crossfade(dur) { for (let i = 0; i < N; i++) this.src[i].copy(this.cur[i]); this.srcHip.copy(this.curHip); this.blend = 0; this.blendDur = Math.max(0.001, dur); }
  /** Lips move for as long as `speak` lasts, and everybody blinks. */
  features(dt) {
    const f = this.face; let open = 0; if (this.speak > 0) { this.speak -= dt; const t = this.t; open = clamp(this.speak * 7) * (0.18 + 0.82 * (0.5 + 0.5 * Math.sin(t * 19.3)) * (0.45 + 0.55 * Math.sin(t * 7.1 + 1) ** 2)); } f.y = damp(f.y, open, 30, dt);
    if (this.shut) { f.z = 1; return; } this.blinkT -= dt; if (this.blinkT < 0) this.blinkT = Math.random() < 0.15 ? 0.34 : 1.6 + Math.random() * 4; f.z = this.blinkT < 0.17 ? Math.sin((this.blinkT / 0.17) * Math.PI) : 0;
  }
  play(name, dur = 0) { this.gesture = name; this.gT = 0; this.gDur = dur; }

  /* ---------------------------------------------------------------- pose helpers */

  rot(i, x, y = 0, z = 0) { this.lq[i].setFromEuler(_e.set(x, y, z, 'YXZ')); }
  /** Forward kinematics for one bone; parents must be done first. */
  fk(i) { const p = PARENT[i]; if (p < 0) { this.wq[i].copy(this.lq[i]); this.wp[i].copy(this.hip); } else { this.wq[i].multiplyQuaternions(this.wq[p], this.lq[i]); this.wp[i].copy(OFF[i]).applyQuaternion(this.wq[p]).add(this.wp[p]); } }
  /** Set a bone from a model-space orientation. */
  world(i, q) { this.wq[i].copy(q); this.lq[i].copy(this.wq[PARENT[i]]).invert().multiply(q); }
  /** Two-bone reach. `pole` is where the joint should point; `front` says which way the limb faces. */
  reach(i, target, l1, l2, pole, front) {
    this.wp[i].copy(OFF[i]).applyQuaternion(this.wq[PARENT[i]]).add(this.wp[PARENT[i]]); const o = this.wp[i], d = a1.copy(target).sub(o), L = clamp(d.length(), 0.06, (l1 + l2) * 0.999); d.normalize();
    const p = a2.copy(pole).addScaledVector(d, -pole.dot(d)); if (p.lengthSq() < 1e-6) p.set(0, 0, 1); p.normalize(); const c = clamp((l1 * l1 + L * L - l2 * l2) / (2 * l1 * L), -1, 1), s = Math.sqrt(1 - c * c), dir = a3.copy(d).multiplyScalar(c).addScaledVector(p, s), f = a4.copy(p).multiplyScalar(front);
    this.world(i, aimBone(dir, f, _q)); const k = a5.copy(o).addScaledVector(dir, l1); this.wp[i + 1].copy(k); a6.copy(o).addScaledVector(d, L).sub(k).normalize(); this.world(i + 1, aimBone(a6, f, _q)); this.wp[i + 2].copy(k).addScaledVector(a6, l2);
  }
  leg(s, x, y, z, pitch, yaw = 0, knee = null) { const i = s ? B.THIGH_R : B.THIGH_L; this.reach(i, a1.set(x, y, z).clone(), L_THIGH, L_SHIN, knee || a6.set((s ? -1 : 1) * (0.12 + yaw * 0.6), 0, 1).clone(), 1); _q.setFromEuler(_e.set(pitch, (s ? -1 : 1) * yaw, 0, 'YXZ')); this.world(i + 2, _q); }
  arm(s, target, pole, w = 1) { const i = s ? B.UARM_R : B.UARM_L; if (w < 1) { _qa.copy(this.lq[i]); _qb.copy(this.lq[i + 1]); _qc.copy(this.lq[i + 2]); } this.reach(i, target, L_UARM, L_FARM, pole || a6.set(s ? -0.55 : 0.55, -1, -0.35).clone(), -1); this.lq[i + 2].identity(); if (w < 1) { this.lq[i].slerp(_qa, 1 - w); this.lq[i + 1].slerp(_qb, 1 - w); this.lq[i + 2].slerp(_qc, 1 - w); } }

  /* ---------------------------------------------------------------- states */

  /** Idle, walk, run and sprint in any direction, all from one cycle. */
  poseMove(dt) {
    const sp = this.sp, run = smooth(2.3, 4.4, sp), mv = smooth(0.05, 0.7, sp), cyc = lerp(0.72 + 0.46 * sp, 1.25 + 0.34 * sp, run); this.phase = (this.phase + (sp / cyc) * dt) % 1; const ph = this.phase, c1 = Math.cos(TAU * ph), s1 = Math.sin(TAU * ph), t = this.t;
    const duty = lerp(0.62, 0.36, run), stride = cyc * duty * 0.94 * mv, dirL = Math.hypot(this.vx, this.vz) || 1, dx = this.vx / dirL, dz = this.vz / dirL, cr = this.crouch, back = dz < -0.2 ? 1 : 0, sq = this.squat;
    const bob = lerp(0.017, -0.034, run) * Math.cos(2 * TAU * (ph - duty / 2)) * mv, breathe = Math.sin(t * 1.7) * 0.004 * (1 - mv), sway = 0.02 * Math.cos(TAU * (ph - duty / 2)) * mv * (1 - run * 0.4) + Math.sin(t * 0.55) * 0.009 * (1 - mv);
    const low = Math.min(this.foot[0], this.foot[1], 0) * (1 - mv) ; this.hip.set(sway, J[0].y - 0.013 - 0.05 * run * mv - 0.3 * cr - 0.26 * sq + bob + breathe + low - this.landT * 0.22, 0.0 - 0.05 * cr - 0.06 * sq);
    const lean = 0.03 * mv + run * 0.15 * dz + this.lean * 0.5 + cr * 0.42 + sq * 0.1, aim = this.aimW;
    this.rot(0, lean * 0.45, -0.1 * c1 * mv * (1 - aim * 0.7), 0.035 * s1 * mv - this.turn * 0.06 * run); this.fk(0);
    this.rot(1, lean * 0.35 + 0.01, 0.07 * c1 * mv * (1 - aim) + this.aimYaw * 0.3 * aim, 0); this.fk(1); this.rot(2, lean * 0.2 + Math.sin(t * 1.7) * 0.012 - this.aimPitch * 0.35 * aim, 0.13 * c1 * mv * (1 - aim) + this.aimYaw * 0.4 * aim + (this.hold === 'long' ? -0.42 * aim : 0), 0); this.fk(2);
    this.rot(3, -lean * 0.85 - this.lookPitch * 0.8 - this.aimPitch * 0.55 * aim, this.lookYaw * (1 - aim) - 0.08 * c1 * mv * (1 - aim) + (this.hold === 'long' ? 0.42 * aim : 0) + this.aimYaw * 0.3 * aim, 0); this.fk(3);
    // arms swing against the legs
    const amp = lerp(0.34, 0.78, run) * mv, flex = lerp(0.2, 1.5, run) * (0.35 + 0.65 * mv) + 0.12, out = lerp(0.1, 0.17, run);
    for (const s of [0, 1]) { const k = s ? -c1 : c1, i = s ? B.UARM_R : B.UARM_L, g = s ? -1 : 1; this.rot(i, k * amp - 0.05 * run + 0.04 + cr * -0.25, -0.12 * g * run, (out + 0.02 * Math.sin(t * 1.3 + s)) * g); this.rot(i + 1, -flex - Math.max(0, -k) * 0.45 * mv, 0.22 * g * run, 0); this.rot(i + 2, 0, 0, -0.06 * g); this.fk(i); this.fk(i + 1); this.fk(i + 2); }
    // feet: planted while they pass under the body, then carried forward
    for (const s of [0, 1]) {
      const p = (ph + (s ? 0.5 : 0)) % 1; let u, y = 0, pt; const lift = lerp(0.05 + 0.02 * sp, 0.13 + 0.024 * sp, run);
      if (p < duty) { const k = p / duty; u = 0.5 - k; pt = k < 0.16 ? lerp(-0.32, 0, k / 0.16) * (1 - run * 0.7) : k > 0.6 ? smooth(0.6, 1, k) * lerp(0.62, 0.85, run) : 0; } else { const k = (p - duty) / (1 - duty), e = k * k * (3 - 2 * k); u = -0.5 + e; y = lift * Math.sin(Math.PI * Math.pow(k, 0.72)); pt = lerp(lerp(0.62, 1.15, run), -0.32 * (1 - run * 0.7), smooth(0, 0.85, k)); }
      pt *= mv * (back ? 0.45 : 1) * (Math.abs(dx) > 0.7 ? 0.45 : 1); const wide = lerp(0.105, 0.06, run) + 0.03 * cr + (1 - mv) * 0.018, heel = pt > 0 ? Math.sin(pt) * 0.115 : 0, X = (s ? -1 : 1) * wide + dx * u * stride, Z = dz * u * stride - (pt > 0 ? (1 - Math.cos(pt)) * 0.05 : 0) + (1 - mv) * (s ? -0.045 : 0.035) + 0.01 * run;
      this.leg(s, X, 0.083 + y * mv + heel + this.foot[s], Z, pt, lerp(0.2, 0.03, mv));
    }
  }
  /** Weapon and gesture arms, layered on the chest. */
  overlay(dt) {
    const g = this.gesture, aw = this.aimW, cw = this.wp[2], h = this.hold; void dt;
    if (g) {
      const T = (this.gT += dt), end = this.gDur && T > this.gDur, w = Math.min(1, T * 5) * (this.gDur ? clamp((this.gDur - T) * 5) : 1); if (end) this.gesture = null;
      if (g === 'phone') { this.arm(1, a5.set(-0.1, 1.585 + this.hip.y - J[0].y, 0.05).clone(), V(-1, -0.5, -0.1), w); this.lq[3].multiply(_q.setFromEuler(_e.set(0.1, 0, 0.12))); }
      else if (g === 'text') { this.arm(1, a5.set(-0.06, 1.2 + this.hip.y - J[0].y, 0.27).clone(), null, w); this.arm(0, a5.set(0.03, 1.2 + this.hip.y - J[0].y, 0.27).clone(), null, w); this.lq[3].multiply(_q.setFromEuler(_e.set(0.5 * w, 0, 0))); }
      else if (g === 'handsup') { for (const s of [0, 1]) this.arm(s, a5.set((s ? -1 : 1) * 0.27, 1.78 + this.hip.y - J[0].y + Math.sin(this.t * 7 + s) * 0.008, 0.08).clone(), V(s ? -1 : 1, -0.4, -0.2), w); }
      else if (g === 'wave') this.arm(1, a5.set(-0.3 + Math.sin(T * 11) * 0.09, 1.8, 0.12).clone(), V(-1, -0.3, 0), w);
      else if (g === 'talk') { const k = Math.sin(T * 3.1), m = Math.sin(T * 4.7 + 1); this.arm(1, a5.set(-0.2 + k * 0.04, 1.18 + m * 0.07, 0.3).clone(), null, w * 0.9); this.arm(0, a5.set(0.2 - m * 0.05, 1.14 + k * 0.05, 0.27).clone(), null, w * 0.8); }
      else if (g === 'cross') { this.arm(1, a5.set(0.11, 1.225, 0.17).clone(), V(-1, -0.7, -0.1), w); this.arm(0, a5.set(-0.12, 1.2, 0.2).clone(), V(1, -0.7, -0.1), w); }
      else if (g === 'turn') for (const s of [0, 1]) { const u = Math.sin(T * 5.2 + s * Math.PI) * 0.95, v = s ? -1 : 1; this.arm(s, a5.set(v * 0.36 * Math.cos(u), 1.36 + 0.36 * Math.sin(u), 0.5).clone(), V(v, -0.6, -0.1), w); }
      else if (g === 'cheer') { const u = Math.abs(Math.sin(T * 7)) * 0.1; for (const s of [0, 1]) this.arm(s, a5.set((s ? -1 : 1) * (0.36 + u * 0.4), 1.84 + this.hip.y - J[0].y + u, 0.08).clone(), V(s ? -1 : 1, -0.5, -0.1), w); this.lq[3].multiply(_q.setFromEuler(_e.set(-0.12 * w, 0, 0))); }
      else if (g === 'point') this.arm(1, a5.set(-0.12, 1.44, 0.55).clone(), null, w);
      else if (g === 'pat') { const u = Math.sin(T * 6.4), y = this.hip.y; this.lq[1].multiply(_q.setFromEuler(_e.set(0.2 * w, 0.16 * w, 0))); this.fk(1); this.fk(2); this.lq[3].multiply(_q.setFromEuler(_e.set(0.08 * w, 0, 0))); this.arm(1, V(-0.07, this.patY + u * 0.018, this.patZ + u * 0.06), V(-1, -0.2, -0.3), w); this.arm(0, V(0.17, y + 0.14, 0.3), V(1, -0.3, -0.4), w * 0.85); }
    }
    if (this.punch) this.posePunch(dt, cw);
    // guns: hands meet the weapon, which always points exactly along the aim
    if (h && h !== 'melee' && !this.punch) {
      const ap = this.aimPitch, ay = this.aimYaw, dir = a5.set(Math.sin(ay) * Math.cos(ap), Math.sin(ap), Math.cos(ay) * Math.cos(ap)).clone(), side = V(dir.z, 0, -dir.x).normalize(), up = V().crossVectors(dir, side).normalize(), rc = this.recoil, base = V(0, 1.405 + this.hip.y - J[0].y, 0.0), long = h === 'long', tube = h === 'tube';
      const R = long ? V().copy(base).addScaledVector(side, -0.115).addScaledVector(dir, 0.2 - rc * 0.06).addScaledVector(up, -0.045) : tube ? V().copy(base).addScaledVector(side, -0.15).addScaledVector(dir, 0.2 - rc * 0.12).addScaledVector(up, -0.01) : V().copy(base).addScaledVector(side, -0.035).addScaledVector(dir, 0.53 - rc * 0.05).addScaledVector(up, 0.02 + rc * 0.05);
      const Lh = long ? V().copy(base).addScaledVector(side, -0.03).addScaledVector(dir, 0.52 - rc * 0.05).addScaledVector(up, -0.055) : tube ? V().copy(base).addScaledVector(side, -0.05).addScaledVector(dir, 0.42).addScaledVector(up, -0.03) : V().copy(R).addScaledVector(side, 0.035).addScaledVector(up, -0.035).addScaledVector(dir, -0.015);
      if (aw > 0.001 && this.state !== 'sit') { this.arm(1, R, V(-0.8, -1, -0.2), aw); this.arm(0, Lh, V(0.6, -1, 0), aw); }
      if (aw < 0.999 && this.state === 'move') { const lw = 1 - aw, sw = Math.cos(TAU * this.phase) * 0.05 * smooth(0.2, 2, this.sp), y = this.hip.y - J[0].y; if (long || tube) { this.arm(1, V(-0.17, 1.06 + y, 0.2 + sw), V(-1, -0.6, -0.4), lw); this.arm(0, V(0.09, 1.2 + y, 0.37 + sw), V(0.8, -1, 0), lw); } else this.arm(1, V(-0.215, 0.93 + y, 0.1 - sw * 3), V(-0.3, -0.4, -1), lw * 0.75); }
    }
    this.fkArms();
    if (h) this.placeGun(aw);
    if (this.hurtT > 0) { this.hurtT -= dt; this.lq[2].multiply(_q.setFromEuler(_e.set(-0.35 * this.hurtT * 3 * this.hurtK, 0.4 * this.hurtT * 3 * this.hurtS, 0))); }
  }
  fkArms() { for (const i of [4, 5, 6, 7, 8, 9]) this.fk(i); }
  placeGun(aw) {
    // held low it follows the hand; aimed it follows the line of fire
    const ap = this.aimPitch, ay = this.aimYaw, dir = V(Math.sin(ay) * Math.cos(ap), Math.sin(ap), Math.cos(ay) * Math.cos(ap)), palm = V(0, -0.075, 0.012).applyQuaternion(this.wq[9]).add(this.wp[9]), rest = this.hold === 'pistol' ? V(0, -1, 0.35).applyQuaternion(this.wq[9]).normalize() : this.hold === 'melee' ? V(0, -0.35, 1).applyQuaternion(this.wq[9]).normalize() : V(0.55, 0.28, 0.75).normalize();
    if (this.punch && this.hold === 'melee') aw = 0; dir.lerp(rest, 1 - aw).normalize(); const up = Math.abs(dir.y) > 0.95 ? V(0, 0, 1) : UP, x = V().crossVectors(up, dir).normalize(), y = V().crossVectors(dir, x); this.gun.makeBasis(x, y, dir).setPosition(palm);
  }
  posePunch(dt) {
    const p = this.punch, T = (p.t += dt), D = p.dur, k = T / D; if (k >= 1) { this.punch = null; return; } const y = this.hip.y - J[0].y, s = p.side, g = s ? -1 : 1;
    if (p.kind === 'swing') { // tyre iron: over the shoulder and across
      const a = smooth(0, 0.34, k), b = smooth(0.34, 0.6, k), c = smooth(0.7, 1, k), from = V(-0.34, 1.62 + y, -0.12), to = V(0.22, 1.12 + y, 0.46), rest = V(-0.22, 1.0 + y, 0.2), t = V().copy(rest).lerp(from, a).lerp(to, b).lerp(rest, c); this.lq[1].multiply(_q.setFromEuler(_e.set(0.12 * b * (1 - c), lerp(-0.5 * a, 0.55, b) * (1 - c), 0))); this.fk(1); this.fk(2); this.arm(1, t, V(-1, -0.5, -0.4)); this.fkArms(); return;
    }
    if (p.kind === 'kick') { const e = Math.sin(Math.PI * clamp(k * 1.15)); this.lq[0].multiply(_q.setFromEuler(_e.set(-0.3 * e, 0.3 * e, 0))); this.fk(0); this.fk(1); this.fk(2); this.leg(1, -0.09, 0.1 + e * 0.95, 0.15 + e * 0.62, -0.5 * e, 0); this.leg(0, 0.1, 0.083, -0.03, 0, 0.2); return; }
    const e = k < 0.38 ? smooth(0, 0.38, k) : 1 - smooth(0.46, 1, k), w = k < 0.2 ? -k * 0.8 : 0; this.lq[1].multiply(_q.setFromEuler(_e.set(0.06 * e, g * -0.42 * e, 0))); this.fk(1); this.fk(2); this.arm(s, V(g * lerp(0.13, 0.01, e), lerp(1.33, 1.5, e) + y, lerp(0.24, 0.6, e) + w * 0.3), V(g * 0.7, -1, -0.2)); this.arm(1 - s, V(-g * 0.11, 1.4 + y, 0.24), V(-g * 0.6, -1, -0.1));
  }
  poseAir() {
    const up = this.fallV > 0, t = this.airT, f = smooth(0.35, 1.2, t) * (up ? 0 : 1), fl = Math.sin(this.t * 9) * 0.25 * f; this.hip.set(0, J[0].y + 0.02, 0); this.rot(0, 0.1, 0, 0); this.fk(0); this.rot(1, 0.1, 0, 0); this.fk(1); this.rot(2, 0.05, 0, 0); this.fk(2); this.rot(3, 0.1, 0, 0); this.fk(3);
    for (const s of [0, 1]) { const g = s ? -1 : 1, i = s ? B.UARM_R : B.UARM_L; this.rot(i, lerp(s ? 0.5 : -0.7, -0.5, f) + fl * g, 0, g * lerp(0.35, 1.5 + fl, f)); this.rot(i + 1, -lerp(0.9, 0.4, f), 0, 0); this.rot(i + 2, 0, 0, 0); this.fk(i); this.fk(i + 1); this.fk(i + 2); }
    const k = smooth(0, 0.18, t), tk = this.tuck || 0; if (tk > 0) for (const s of [0, 1]) { const g = s ? -1 : 1, i = s ? B.UARM_R : B.UARM_L; this.arm(s, V(g * 0.15, 0.86, 0.4), V(g, -0.4, -0.3), tk); this.fk(i); this.fk(i + 1); this.fk(i + 2); } this.leg(0, 0.09, lerp(0.083 + lerp(0, 0.32, k) * (1 - f * 0.6), 0.6, tk), lerp(lerp(0, 0.24, k) + fl * 0.4, 0.2, tk), 0.3); this.leg(1, -0.09, lerp(0.083 + lerp(0, 0.12, k), 0.6, tk), lerp(-lerp(0, 0.2, k) - fl * 0.4, 0.2, tk), 0.75 - 0.4 * tk);
  }
  poseSwim(dt) {
    const m = smooth(0.2, 1.4, this.sp), t = this.t, c = (this.phase = (this.phase + dt * lerp(0.55, 0.95, m)) % 1) * TAU; const pitch = lerp(0.12, 1.36, m); this.hip.set(0, lerp(0.52, 0.92, m) + Math.sin(t * 2) * 0.02, 0); this.rot(0, pitch, 0, Math.sin(c) * 0.22 * m); this.fk(0); this.rot(1, 0.0, 0, 0); this.fk(1); this.rot(2, -0.12 * m, Math.sin(c) * 0.3 * m, 0); this.fk(2); this.rot(3, -pitch * 0.62, -Math.sin(c) * 0.25 * m, 0); this.fk(3);
    for (const s of [0, 1]) { const g = s ? -1 : 1, i = s ? B.UARM_R : B.UARM_L, a = c + (s ? Math.PI : 0); this.rot(i, lerp(-0.7 + Math.sin(c * 1.0 + s) * 0.2, -Math.PI * 0.5 - a, m), 0, g * lerp(1.0 + Math.sin(c) * 0.25, 0.22, m)); this.rot(i + 1, -lerp(0.5, 0.35 + 0.5 * Math.max(0, Math.sin(a)), m), 0, 0); this.rot(i + 2, 0, 0, 0); this.fk(i); this.fk(i + 1); this.fk(i + 2); const L = s ? B.THIGH_R : B.THIGH_L, kk = Math.sin(t * lerp(3.4, 9, m) + (s ? Math.PI : 0)); this.rot(L, lerp(-0.35, 0.03, m) + kk * lerp(0.32, 0.2, m), 0, g * 0.07); this.rot(L + 1, lerp(0.7, 0.16, m) - kk * lerp(0.3, 0.13, m), 0, 0); this.rot(L + 2, 0.7, 0, 0); this.fk(L); this.fk(L + 1); this.fk(L + 2); }
  }
  /** Seated: `sit` = { lean, wheel:[x,y,z]|null, steer, feet:[y,z], bike } relative to the hips. */
  poseSit() {
    const s = this.sit || {}, y0 = 0.955, lean = s.lean ?? -0.3, br = Math.sin(this.t * 1.7) * 0.01; this.hip.set(0, y0, 0); this.rot(0, lean * 0.6, 0, 0); this.fk(0); this.rot(1, lean * 0.25, this.aimYaw * 0.3 * this.aimW, 0); this.fk(1); this.rot(2, lean * 0.15 + br + (s.bike ? 0.12 : 0), this.aimYaw * 0.3 * this.aimW - (s.steer || 0) * 0.06, 0); this.fk(2); this.rot(3, -lean * (s.bike ? 1.05 : 0.8), clamp(this.lookYaw, -1.2, 1.2) + (s.steer || 0) * 0.25, 0); this.fk(3);
    for (const k of [0, 1]) { const g = k ? -1 : 1, i = k ? B.UARM_R : B.UARM_L; if (s.wheel) { const [wx, wy, wz] = s.wheel, a = (s.steer || 0) * 1.9, r = s.bike ? 0.32 : 0.165, c = Math.cos(a + 0.25 * g) * g * r, d = Math.sin(a + 0.25 * g) * g * r * (s.bike ? 0 : 1); this.arm(k, V(wx + c, y0 + wy + d + (s.bike ? 0.03 : 0), wz + d * 0.35 - 0.035 - (s.bike ? (s.steer || 0) * 0.05 * g : 0)), V(g * 0.9, -1, -0.1)); } else if (s.hands) this.arm(k, V(g * s.hands[0], y0 + s.hands[1], s.hands[2]), V(g, -0.7, -0.4)); else { this.rot(i, -0.55, 0, g * 0.12); this.rot(i + 1, -0.75, 0, 0); this.rot(i + 2, 0, 0, 0); } this.fk(i); this.fk(i + 1); this.fk(i + 2); const [fy, fz, fx] = s.feet || [-0.36, 0.56]; this.leg(k, g * (fx || 0.13), y0 + fy, fz + (k ? 0.03 : 0), s.bike ? 0.15 : -0.5, 0.1, V(g * (s.bike ? 0.5 : 0.35), 1, 0.35)); }
    if (this.aimW > 0.01 && this.hold) { // firing out of the window, one-handed
      const ap = this.aimPitch, ay = this.aimYaw, k = Math.sin(ay) > -0.15 ? 0 : 1, dir = V(Math.sin(ay) * Math.cos(ap), Math.sin(ap), Math.cos(ay) * Math.cos(ap)), sh = this.wp[k ? B.UARM_R : B.UARM_L]; this.arm(k, V().copy(sh).addScaledVector(dir, 0.49), V(k ? -0.4 : 0.4, -1, 0), this.aimW); for (const i of k ? [7, 8, 9] : [4, 5, 6]) this.fk(i); const hnd = k ? 9 : 6, palm = V(0, -0.07, 0.01).applyQuaternion(this.wq[hnd]).add(this.wp[hnd]), x = V().crossVectors(UP, dir).normalize(); this.gun.makeBasis(x, V().crossVectors(dir, x), dir).setPosition(palm);
    }
  }
  poseCower() { const t = this.t; this.hip.set(0, 0.42 + Math.sin(t * 9) * 0.004, -0.06); this.rot(0, 0.55, 0, 0); this.fk(0); this.rot(1, 0.5, 0, 0); this.fk(1); this.rot(2, 0.35, 0, 0); this.fk(2); this.rot(3, 0.35, 0, 0); this.fk(3); for (const s of [0, 1]) { const g = s ? -1 : 1; this.arm(s, V(g * 0.1, 0.99 + Math.sin(t * 11 + s) * 0.004, 0.33), V(g, -0.4, 0.4)); const i = s ? 7 : 4; this.fk(i); this.fk(i + 1); this.fk(i + 2); this.leg(s, g * 0.12, 0.09, s ? -0.12 : 0.1, s ? 0.55 : 0, 0.15); } }
  poseClimb() { const k = clamp(this.climb || 0), a = smooth(0, 0.5, k), b = smooth(0.45, 1, k); this.hip.set(0, lerp(0.95, 0.72, a) + b * 0.23, 0); this.rot(0, 0.2 + 0.5 * a * (1 - b), 0, 0); this.fk(0); this.rot(1, 0.15, 0, 0); this.fk(1); this.rot(2, 0.1, 0, 0); this.fk(2); this.rot(3, -0.3, 0, 0); this.fk(3); for (const s of [0, 1]) { const g = s ? -1 : 1, i = s ? 7 : 4; this.arm(s, V(g * 0.2, lerp(1.75, 0.95, k), 0.32), V(g, -0.6, -0.5)); this.fk(i); this.fk(i + 1); this.fk(i + 2); } this.leg(0, 0.1, lerp(0.083, 0.55, a) * (1 - b) + 0.083 * b, lerp(0, 0.3, a) * (1 - b), 0.2); this.leg(1, -0.1, 0.083 + 0.2 * a * (1 - b), -0.15 * (1 - b), 0.6 * (1 - b)); }

  /** Hanging from the bar of a glider: `glide` is how hard he leans on it, `bank` the turn. */
  poseGlide() {
    const t = this.t, f = this.glide || 0, b = this.bank || 0, sw = Math.sin(t * 1.4) * 0.05; this.hip.set(b * 0.05, J[0].y - 0.02, -0.12 - 0.12 * f); this.rot(0, 0.22 + 0.3 * f, -b * 0.08, b * 0.1); this.fk(0); this.rot(1, 0.06, 0, 0); this.fk(1); this.rot(2, 0.02, 0, 0); this.fk(2); this.rot(3, -0.2 - 0.25 * f, clamp(this.lookYaw, -0.9, 0.9), 0); this.fk(3);
    for (const s of [0, 1]) { const g = s ? -1 : 1, i = s ? B.UARM_R : B.UARM_L; this.arm(s, V(g * 0.3, 1.93, 0.16), V(g, -0.5, -0.5)); this.fk(i); this.fk(i + 1); this.fk(i + 2); this.leg(s, g * 0.09 + b * 0.1, 0.17 + 0.16 * f + (s ? 0.05 : 0), -0.34 - 0.34 * f + sw * g, 1.0, 0.06); }
  }

  /* ---------------------------------------------------------------- frame */

  update(dt) {
    this.features(dt); const tint = this.mat.userData.uHurt; if (tint.value > 0) tint.value = Math.max(0, tint.value - dt * 1.4); this.t += dt; this.recoil = damp(this.recoil, 0, 13, dt); this.aimW = damp(this.aimW, this.aim ? 1 : 0, this.aim ? 15 : 9, dt); if (this.aimW < 0.003) this.aimW = 0; this.landT = damp(this.landT, 0, 7, dt);
    const sp = Math.hypot(this.vx, this.vz), acc = (sp - this.sp) / Math.max(dt, 0.004); this.sp = damp(this.sp, sp, 13, dt); this.lean = damp(this.lean, clamp(acc * 0.02, -0.22, 0.2), 6, dt); const m = this.mesh;
    if (this.rag) { this.stepRag(dt); m.rotation.y = this.yaw; } else {
      m.rotation.y = this.yaw; if (this.ik && this.state === 'move' && this.sp < 0.5) this.plant(dt); else { this.foot[0] = damp(this.foot[0], 0, 12, dt); this.foot[1] = damp(this.foot[1], 0, 12, dt); }
      switch (this.state) { case 'air': this.poseAir(); break; case 'swim': this.poseSwim(dt); break; case 'sit': this.poseSit(); break; case 'cower': this.poseCower(); break; case 'climb': this.poseClimb(); break; case 'glide': this.poseGlide(); break; default: this.poseMove(dt); }
      if (this.state === 'move' || this.state === 'air') this.overlay(dt); else if (this.hold && this.state !== 'sit') this.placeGun(0);
      if (this.blend < 1) { this.blend = Math.min(1, this.blend + dt / this.blendDur); const k = this.blend * this.blend * (3 - 2 * this.blend); for (let i = 0; i < N; i++) this.cur[i].copy(this.src[i]).slerp(this.lq[i], k); this.curHip.copy(this.srcHip).lerp(this.hip, k); } else { for (let i = 0; i < N; i++) this.cur[i].copy(this.lq[i]); this.curHip.copy(this.hip); }
    }
    for (let i = 0; i < N; i++) if (i !== B.TAIL) this.bones[i].quaternion.copy(this.cur[i]); this.bones[0].position.copy(this.curHip); if (this.outfit.hair === 'pony') this.swingTail(dt); m.updateMatrixWorld(true);
  }
  /** Feet find kerbs and slopes while standing. */
  plant(dt) { const c = Math.cos(this.yaw), s = Math.sin(this.yaw); for (const k of [0, 1]) { const lx = k ? -0.12 : 0.12, lz = k ? -0.045 : 0.035, h = floorAt(this.pos.x + lx * c + lz * s, this.pos.z - lx * s + lz * c, this.pos.y + 0.2, 0.25) - this.pos.y; this.foot[k] = damp(this.foot[k], clamp(h, -0.32, 0.32), 12, dt); } }
  /** The ponytail is a damped pendulum driven by the head. */
  swingTail(dt) {
    const b = this.bones[B.TAIL], h = this.bones[B.HEAD]; h.updateWorldMatrix(true, false); a1.set(0, 0.19, -0.1).applyMatrix4(h.matrixWorld); if (this.lastHead.lengthSq() === 0) this.lastHead.copy(a1); a2.copy(a1).sub(this.lastHead).divideScalar(Math.max(dt, 0.004)); this.lastHead.copy(a1); if (a2.length() > 30) a2.set(0, 0, 0);
    h.getWorldQuaternion(_q).invert(); a3.copy(a2).applyQuaternion(_q); const k = this.tail, v = this.tailV; v.x += (-k.x * 60 - v.x * 5 - a3.z * 3.4) * dt; v.z += (-k.z * 60 - v.z * 5 + a3.x * 3) * dt; v.x -= a3.y * 5 * dt; k.addScaledVector(v, dt); k.x = clamp(k.x, -1.3, 0.35); k.z = clamp(k.z, -0.8, 0.8); b.quaternion.setFromEuler(_e.set(-k.x * -1 * -1, 0, k.z)); b.quaternion.setFromEuler(_e.set(-k.x, 0, k.z));
  }
  hurt(k = 1) { this.hurtT = 0.33; this.hurtK = k; this.hurtS = Math.random() < 0.5 ? -1 : 1; this.mat.userData.uHurt.value = 0.25; }
  /** World position of a joint. */
  joint(i, o = V()) { return this.bones[i].getWorldPosition(o); }
  gunMatrix(o) { return o.multiplyMatrices(this.mesh.matrixWorld, this.gun); }
  dispose() { this.mesh.parent?.remove(this.mesh); this.mat.dispose(); this.mesh.skeleton.dispose(); }

  /* ---------------------------------------------------------------- ragdoll */

  /** Hand the body to physics, keeping its pose and momentum. */
  ragdoll(vx = 0, vy = 0, vz = 0, spin = 0) {
    if (this.rag) { for (const p of this.rag.P) { p.ox -= vx * 0.016; p.oy -= vy * 0.016; p.oz -= vz * 0.016; } this.rag.still = 0; return; } this.mesh.updateMatrixWorld(true); const s = this.scale, at = (i, o = null) => { const v = this.joint(i); if (o) v.add(V(...o).applyQuaternion(this.bones[i].getWorldQuaternion(_q2)).multiplyScalar(s)); return v; };
    const pts = [at(3, [0, 0.16, 0.01]), at(3), at(4), at(7), at(10), at(13), at(5), at(8), at(6, [0, -0.06, 0]), at(9, [0, -0.06, 0]), at(11), at(14), at(12), at(15)], c = V().copy(pts[4]).add(pts[5]).multiplyScalar(0.5);
    const P = pts.map((p) => { const rx = p.x - c.x, ry = p.y - c.y, rz = p.z - c.z, wx = vx + rz * spin * 0.6 + (Math.random() - 0.5) * 0.7, wy = vy + ry * 0.4, wz = vz - rx * spin * 0.6 + (Math.random() - 0.5) * 0.7; return { x: p.x, y: p.y, z: p.z, ox: p.x - wx * 0.0166, oy: p.y - wy * 0.0166, oz: p.z - wz * 0.0166 }; });
    const link = [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3], [4, 5], [2, 4], [3, 5], [2, 5], [3, 4], [1, 4], [1, 5], [2, 6], [6, 8], [3, 7], [7, 9], [4, 10], [10, 12], [5, 11], [11, 13]].map(([a, b]) => [a, b, Math.hypot(P[a].x - P[b].x, P[a].y - P[b].y, P[a].z - P[b].z)]);
    this.rag = { P, link, min: [[12, 4, 0.36 * s], [13, 5, 0.36 * s], [12, 13, 0.12], [10, 11, 0.13], [8, 2, 0.2], [9, 3, 0.2], [0, 4, 0.5 * s], [0, 5, 0.5 * s], [10, 2, 0.3], [11, 3, 0.3]], t: 0, still: 0, fwd: V(Math.sin(this.yaw), 0, Math.cos(this.yaw)), dt: 0.0166, wall: 0 }; this.aim = false; this.gesture = null; this.punch = null;
  }
  stepRag(dt) {
    const R = this.rag, P = R.P; R.t += dt; if (R.still < 1.4) {
      const n = dt > 0.02 ? 2 : 1, h = Math.min(0.03, dt / n);
      for (let q = 0; q < n; q++) {
        let mv = 0; const k = h / R.dt; R.dt = h; for (const p of P) { const wl = heightAt(p.x, p.z) < 0 ? waveAt(p.x, p.z) - 0.12 : -99, sub = p.y < wl, dr = sub ? 0.93 : 0.996, dx = (p.x - p.ox) * k * dr, dy = (p.y - p.oy) * k * dr, dz = (p.z - p.oz) * k * dr; p.ox = p.x; p.oy = p.y; p.oz = p.z; p.x += dx; p.y += dy + (sub ? 3 : -15) * h * h; p.z += dz; mv += dx * dx + dy * dy + dz * dz; }
        for (let it = 0; it < 7; it++) { for (const [a, b, L] of R.link) pull(P[a], P[b], L, 1); for (const [a, b, L] of R.min) pull(P[a], P[b], L, 1, true); }
        this.ragCars(R, P, h); R.wall = (R.wall + 1) % 2; for (let i = 0; i < P.length; i++) { const p = P[i], r = i === 0 ? 0.11 : i < 6 ? 0.1 : 0.055; if (R.wall === (i & 1)) { const c = pushCircle(p.x, p.z, r, p.y - 0.12, p.y + 0.12, 0.05); p.x = c.x; p.z = c.z; } const f = floorAt(p.x, p.z, Math.max(p.y, p.oy) + 0.12, 0.35) + r; if (p.y < f) { const vy = p.y - p.oy; p.y = f; p.oy = p.y + Math.max(0, vy) * 0.2; const fr = 0.62; p.ox = lerp(p.ox, p.x, fr); p.oz = lerp(p.oz, p.z, fr); } }
        R.still = mv / P.length < 2.2e-5 ? R.still + h : 0;
      }
    }
    this.fromRag();
  }
  /** Bodies roll over bonnets and roofs instead of passing through them. */
  ragCars(R, P, h) {
    const c = P[4]; for (const v of G.fleet?.list || []) {
      const s = v.spec, dx = c.x - v.p.x, dz = c.z - v.p.z, r = s.half[2] + 1.6; if (dx * dx + dz * dz > r * r || v.asleep && R.still > 0.3) continue; const [hx, , hz] = s.half; if (!s.tops) continue;
      for (const p of P) { a1.set(p.x - v.p.x, p.y - v.p.y, p.z - v.p.z); const lx = a1.dot(v.X), ly = a1.dot(v.Y) + s.cg, lz = a1.dot(v.Z), T = s.tops, ti = Math.round(clamp((lz / hz + 1) / 2) * (T.length - 1)), top = T[ti] + 0.07; if (Math.abs(lx) > hx + 0.06 || Math.abs(lz) > hz + 0.06 || ly < 0.12 || ly > top) continue;
        const up = top - ly, sx = hx + 0.06 - Math.abs(lx), sz = hz + 0.06 - Math.abs(lz); let n = v.Y, d = up, g = 1; if (sx < up * 0.8 && sx < sz) { n = v.X; d = sx; g = Math.sign(lx) || 1; } else if (sz < up * 0.6) { n = v.Z; d = sz; g = Math.sign(lz) || 1; } p.x += n.x * d * g; p.y += n.y * d * g; p.z += n.z * d * g; const f = n === v.Y ? 0.12 : 0.5; p.ox = lerp(p.ox, p.x - v.v.x * h, f); p.oz = lerp(p.oz, p.z - v.v.z * h, f); if (n === v.Y) p.oy = Math.max(p.oy, p.y - 1.2 * h); }
    }
  }
  /** Rebuild bone rotations from the particle cloud. */
  fromRag() {
    const R = this.rag, P = R.P, at = (i, o) => o.set(P[i].x, P[i].y, P[i].z), hipC = at(4, V()).add(at(5, a1)).multiplyScalar(0.5), shC = at(2, V()).add(at(3, a1)).multiplyScalar(0.5), upv = V().copy(shC).sub(hipC).normalize(), left = at(4, V()).sub(at(5, a1)).normalize().add(at(2, V()).sub(at(3, a1)).normalize()).normalize(), fw = V().crossVectors(left, upv).normalize(); left.crossVectors(upv, fw); R.fwd.copy(fw);
    this.pos.set(hipC.x, Math.min(hipC.y, floorAt(hipC.x, hipC.z, hipC.y + 0.3, 0.3)), hipC.z); const yaw = this.yaw, inv = _q2.setFromAxisAngle(UP, -yaw), s = 1 / this.scale, loc = (v) => v.applyQuaternion(inv);
    [upv, left, fw].forEach(loc); const tq = Q().setFromRotationMatrix(_m.makeBasis(left, upv, fw)); this.hip.copy(hipC).sub(this.pos).applyQuaternion(inv).multiplyScalar(s).addScaledVector(upv, 0.03); this.wq[0].copy(tq); this.lq[0].copy(tq); this.wp[0].copy(this.hip);
    const sl = at(2, V()).sub(at(3, a1)).normalize(); loc(sl); const cf = V().crossVectors(sl, upv).normalize(), cq = Q().setFromRotationMatrix(_m.makeBasis(V().crossVectors(upv, cf), upv, cf)); this.lq[1].identity(); this.fk(1); this.world(2, cq); this.fk(2);
    const hd = at(0, V()).sub(at(1, a1)).normalize(); loc(hd); const hf = V().copy(cf).addScaledVector(hd, -cf.dot(hd)).normalize(); this.world(3, Q().setFromRotationMatrix(_m.makeBasis(V().crossVectors(hd, hf), hd, hf)));
    const seg = (b, a, c, f) => { const d = at(c, V()).sub(at(a, a1)).normalize(); loc(d); this.world(b, aimBone(d, f, _q)); return d; };
    for (const [u, a, b, c] of [[4, 2, 6, 8], [7, 3, 7, 9]]) { const e = at(b, V()).multiplyScalar(2).sub(at(a, a1)).sub(at(c, a1)); loc(e); const f = e.lengthSq() > 1e-4 ? e.normalize().negate() : cf; seg(u, a, b, f); seg(u + 1, b, c, f); this.lq[u + 2].identity(); this.wq[u + 2].copy(this.wq[u + 1]); }
    for (const [u, a, b, c] of [[10, 4, 10, 12], [13, 5, 11, 13]]) { const e = at(b, V()).multiplyScalar(2).sub(at(a, a1)).sub(at(c, a1)); loc(e); const f = e.lengthSq() > 3e-4 && e.dot(fw) > -0.02 ? e.normalize() : fw; seg(u, a, b, f); seg(u + 1, b, c, f); this.lq[u + 2].setFromEuler(_e.set(0.5, 0, 0)); }
    for (let i = 0; i < N; i++) this.cur[i].copy(this.lq[i]); this.curHip.copy(this.hip);
  }
  get settled() { return this.rag && (this.rag.still > 0.35 || this.rag.t > 6); }
  /** Stand back up from wherever the ragdoll came to rest. */
  recover(dur = 0.95) { const f = this.rag?.fwd, h = this.rag?.P[0], c = this.pos; if (!f) return; this.rag = null; const old = this.yaw, ny = Math.atan2(h.x - c.x, h.z - c.z) + (f.y > 0 ? Math.PI : 0); this.yaw = ny; _q.setFromAxisAngle(UP, old - ny); this.cur[0].premultiply(_q); this.curHip.applyQuaternion(_q); this.sp = 0; this.vx = this.vz = 0; this.state = ''; this.setState('move', dur); }
}
const _qa = Q(), _qb = Q(), _qc = Q(); void FWD; void dampAngle;
function pull(a, b, L, k, min) { const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.hypot(dx, dy, dz) || 1e-4; if (min && d >= L) return; const f = ((d - L) / d) * 0.5 * k; a.x += dx * f; a.y += dy * f; a.z += dz * f; b.x -= dx * f; b.y -= dy * f; b.z -= dz * f; }
