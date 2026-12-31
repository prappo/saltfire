import * as THREE from 'three';
import { G } from '../core/ctx.js';
import { angleDelta, clamp, damp, dampAngle, lerp, noise2, smooth, wrapAngle } from '../core/util.js';
import { castRay, floorAt } from '../world/colliders.js';
import { groundAt } from '../world/terrain.js';
import { waveAt } from '../gfx/water.js';

const V = () => new THREE.Vector3(), piv = V(), dir = V(), rt = V(), want = V(), tmp = V(), UP = new THREE.Vector3(0, 1, 0), qq = new THREE.Quaternion();
const solid = (c) => !c.see;
export const VIEWS = ['Close', 'Wide', 'Bonnet', 'Cinematic'];

/** Third-person camera with walking, aiming, driving, cutscene and aftermath behaviour. */
export class Cam {
  constructor(camera) {
    this.cam = camera; this.yaw = 0; this.pitch = -0.1; this.dist = 3.6; this.fov = 60; this.trauma = 0; this.vmode = 0; this.pivY = 0; this.free = 9; this.first = true; this.shot = null; this.side = 0.36; this.kickP = 0; this.kickY = 0; this.roll = 0; this.pull = 0; this.dir = V(); this.t = 0; this.cineT = 0; this.cinePos = V(); this.aimW = 0; this.scoped = 1;
  }
  snap(yaw, pitch) { this.first = true; if (yaw !== undefined) this.yaw = yaw; if (pitch !== undefined) this.pitch = pitch; this.free = 9; }
  shake(k) { if (G.settings.shake) this.trauma = Math.min(1, this.trauma + k); }
  /** Impact felt from a distance. */
  shakeAt(x, y, z, k, r = 60) { const d = this.cam.position.distanceTo(tmp.set(x, y, z)); if (d < r) this.shake(k * (1 - d / r) ** 2); }
  kick(p, y = 0) { this.kickP += p; this.kickY += y; }
  /** Play one authored shot: { from, to, look, lookTo, dur, fov, fovTo, follow }. Points are arrays or functions returning arrays. */
  play(shot) { this.shot = shot ? { t: 0, ...shot } : null; if (!shot) this.first = true; }

  /** Distance the camera may keep from its pivot before something solid gets in the way. */
  clear(p, d, L) {
    const h = castRay(p.x, p.y, p.z, d.x, d.y, d.z, L + 0.35, false, solid); let t = h ? h.t - 0.28 : L; t = Math.min(t, L);
    rt.crossVectors(d, UP).normalize().multiplyScalar(0.26); for (const s of [1, -1]) { const g = castRay(p.x + rt.x * s, p.y + 0.05, p.z + rt.z * s, d.x, d.y, d.z, Math.max(0.3, t), true, solid); if (g) t = Math.min(t, g.t - 0.12); }
    return Math.max(0.35, t);
  }
  update(dt) {
    this.t += dt; const c = this.cam, P = G.player, I = G.input; this.trauma = Math.max(0, this.trauma - dt * 1.5); this.kickP = damp(this.kickP, 0, 9, dt); this.kickY = damp(this.kickY, 0, 9, dt);
    const busy = G.wheelOpen || G.cutscene || G.menu, lk = I && !busy ? I.look(dt) : { x: 0, y: 0 }; if (busy) I?.look(0);
    if (this.shot) this.cine(dt); else if (P.state === 'dead') this.after(dt); else if (P.veh && P.state !== 'exit') this.drive(dt, lk); else if (P.state === 'glide') this.sail(dt, lk); else if (P.state === 'ride' && P.trip) this.outing(dt, lk, P.trip); else this.walk(dt, lk);
    if (!this.shot) { c.position.y = Math.max(c.position.y, groundAt(c.position.x, c.position.z) + 0.25, waveAt(c.position.x, c.position.z) + 0.25); }
    const k = this.trauma * this.trauma; if (k > 0.0005) { const t = this.t * 17, nz = (s) => noise2(t, s) - 0.5; c.rotateX(nz(3) * 0.09 * k); c.rotateY(nz(17) * 0.09 * k); c.rotateZ(nz(31) * 0.13 * k); c.position.x += nz(47) * 0.35 * k; c.position.y += nz(59) * 0.35 * k; }
    const f = clamp(this.fov * (c.aspect < 1 ? lerp(1, 1.28, clamp(1 / c.aspect - 1)) : 1), 14, 96); if (Math.abs(c.fov - f) > 0.02) { c.fov = f; c.updateProjectionMatrix(); } c.updateMatrixWorld(true); c.getWorldDirection(this.dir); this.first = false;
  }
  aimVec(o) { const p = this.pitch + this.kickP, y = this.yaw + this.kickY, cp = Math.cos(p); return o.set(Math.sin(y) * cp, Math.sin(p), Math.cos(y) * cp); }

  walk(dt, lk) {
    const P = G.player, H = P.human, aim = P.aiming ? 1 : 0; this.aimW = damp(this.aimW, aim, 12, dt); const z = lerp(1, 0.55 * this.scoped, this.aimW); this.yaw = wrapAngle(this.yaw - lk.x * z); this.pitch = clamp(this.pitch - lk.y * z, -1.2, 1.15);
    const rag = !!H.rag; if (rag) H.joint(1, piv); else piv.set(P.x, P.y + lerp(1.5, 0.92, P.swim ? 1 : 0) - H.crouch * 0.42, P.z); if (rag) piv.y += 0.35;
    if (this.first) this.pivY = piv.y; this.pivY = damp(this.pivY, piv.y, P.grounded ? 13 : 30, dt); piv.y = this.pivY; const far = lerp(3.5 + smooth(4.5, 7, H.sp) * 0.45, 1.55, this.aimW), side = lerp(0.34, 0.56, this.aimW) * (this.lefty ? -1 : 1);
    this.aimVec(dir); rt.set(-Math.cos(this.yaw), 0, Math.sin(this.yaw)); const sh = castRay(piv.x, piv.y, piv.z, rt.x * Math.sign(side), 0, rt.z * Math.sign(side), Math.abs(side) + 0.2, true, solid), sd = sh ? Math.max(0, sh.t - 0.2) * Math.sign(side) : side; this.side = this.first ? sd : damp(this.side, sd, 10, dt); piv.addScaledVector(rt, this.side);
    tmp.copy(dir).negate(); let max = this.clear(piv, tmp, far + 0.2); max = Math.min(max, this.carClear(piv, tmp, max)); const d = Math.min(far, max); this.dist = this.first || d < this.dist ? damp(this.dist, d, this.first ? 999 : 26, dt) : damp(this.dist, d, 6, dt); if (this.dist > max) this.dist = max;
    this.cam.position.copy(piv).addScaledVector(tmp, this.dist); this.cam.up.copy(UP); this.cam.lookAt(tmp.copy(this.cam.position).add(dir)); this.fov = damp(this.fov, lerp(60 + smooth(5, 7, H.sp) * 5, 46 * this.scoped, this.aimW), 11, dt); H.visible = this.dist > 0.7; this.roll = 0;
  }
  carClear(p, d, L, own = G.player.ghostCar) { const h = G.fleet.ray(p.x, p.y, p.z, d.x, d.y, d.z, L + 0.3, own); return h ? Math.max(0.4, h.t - 0.3) : L; }

  drive(dt, lk) {
    const P = G.player, v = P.veh, s = v.spec, I = G.input, L = s.half[2], H = s.half[1] * 2, sp = Math.hypot(v.v.x, v.v.z), aim = P.aiming ? 1 : 0, heli = v.kind === 'heli', plane = v.kind === 'plane', bal = v.kind === 'balloon', fly = v.flies, bike = v.kind === 'bike'; this.aimW = damp(this.aimW, aim, 11, dt);
    const back = I?.down('behind') || (I?.down('crouch') && !I.usingPad && !fly); let mode = this.vmode; if (mode === 3 && (aim || back)) mode = 0; P.human.visible = true;
    if (mode === 3) return this.roadside(dt, v);
    this.yaw = wrapAngle(this.yaw - lk.x * lerp(1, 0.62, this.aimW)); this.pitch = clamp(this.pitch - lk.y * lerp(1, 0.62, this.aimW), -1.1, 0.9);
    // drift back behind the car when the mouse is left alone, favouring where it is actually going
    const vy = Math.atan2(v.v.x, v.v.z), slip = sp > 4 && v.fwd > 0 ? clamp(angleDelta(v.yaw, vy), -0.7, 0.7) * smooth(4, 14, sp) * 0.6 : 0, rest = v.yaw + slip, idle = I ? I.lastLook : 9, base = heli ? -0.2 : bal ? -0.14 : plane ? -0.17 + clamp(v.Z.y, -0.6, 0.6) * 0.62 : lerp(-0.17, -0.12, smooth(5, 40, sp)) - (v.onGround ? clamp(v.Z.y, -0.35, 0.35) * -0.75 : 0);
    if (!aim && (idle > (I?.usingPad ? 0.45 : 1.15) || this.first) && (sp > 1.6 || this.first)) { const k = this.first ? 999 : lerp(1.2, 3.6, smooth(1.5, 14, sp)) * smooth(0, 0.7, idle - 0.4); this.yaw = dampAngle(this.yaw, rest, k, dt); this.pitch = damp(this.pitch, base, k * 0.75, dt); }
    if (mode === 2 && !aim) { // bonnet: rides with the body
      const eye = s.eye; if (eye) v.toWorld(eye[0], eye[1], eye[2], this.cam.position); else v.toWorld(0, bike ? 1.42 : heli ? 0.85 : H * 0.7, bike ? 0.05 : heli ? 2.1 : L * 0.42, this.cam.position); const oy = back ? Math.PI : idle < 1.6 ? angleDelta(v.yaw, this.yaw) : 0; qq.setFromAxisAngle(UP, oy); dir.set(0, idle < 1.6 ? this.pitch + 0.12 : -0.04, 1).applyQuaternion(qq).applyQuaternion(v.q); this.cam.up.copy(v.Y).lerp(UP, 0.35).normalize(); this.cam.lookAt(tmp.copy(this.cam.position).add(dir)); this.cam.up.copy(UP); this.fov = damp(this.fov, 66 + 14 * smooth(10, 62, sp), 5, dt); P.human.visible = !bike && !eye && Math.abs(oy) > 1.2; return;
    }
    const acc = clamp(((v.fwd - (this.lastF ?? v.fwd)) / Math.max(dt, 0.004)) * 0.02, -0.35, 0.35); this.lastF = v.fwd; this.pull = damp(this.pull, acc, 3, dt);
    const far = lerp((heli ? 9.5 : bal ? 19 : plane ? L * 1.1 + 6.6 : bike ? 4.4 : s.ski ? 5.6 : v.kind === 'boat' ? L * 1.3 + 5.4 : L * 1.12 + 3.1 + Math.max(0, H - 2) * 1.5) + (mode === 1 ? L * 0.5 + 3 : 0) + (this.tow = damp(this.tow || 0, v.tow ? 3.4 : 0, 2.5, dt)) + smooth(8, 60, sp) * 0.9 + this.pull * 1.6, bike ? 2.6 : L * 0.6 + 2.3, this.aimW), hgt = heli ? 1.6 : bal ? 7 : plane ? H * 0.5 + 1.5 : bike ? 1.15 : s.ski ? 1.35 : v.kind === 'boat' ? H * 0.62 + 1.5 : H * 0.62 + 0.52 + (mode === 1 ? 0.35 : 0) + this.tow * 0.2;
    piv.set(v.p.x, v.y + hgt, v.p.z); if (this.first) this.pivY = piv.y; this.pivY = damp(this.pivY, piv.y, 16, dt); this.pivY = clamp(this.pivY, piv.y - 0.5, piv.y + 0.5); piv.y = this.pivY; const oy = back ? Math.PI : 0; this.yaw += oy; this.aimVec(dir); rt.set(-Math.cos(this.yaw), 0, Math.sin(this.yaw)); this.yaw -= oy; piv.addScaledVector(rt, this.aimW * 0.85); piv.y += this.aimW * 0.25;
    tmp.copy(dir).negate(); const d = this.clear(piv, tmp, far); this.dist = this.first ? d : d < this.dist ? damp(this.dist, d, 18, dt) : damp(this.dist, d, 4, dt); this.dist = Math.min(this.dist, d + 0.4); this.cam.position.copy(piv).addScaledVector(tmp, this.dist); this.cam.up.copy(UP); this.cam.lookAt(tmp.copy(this.cam.position).add(dir));
    this.roll = damp(this.roll, plane && !v.onGround ? clamp(-v.X.y * 0.3, -0.3, 0.3) : clamp(-v.w.y * sp * 0.0011, -0.05, 0.05), 4, dt); this.cam.rotateZ(this.roll); this.fov = damp(this.fov, lerp(57 + 15 * smooth(9, 62, sp), 44, this.aimW), 5, dt);
    if (sp > 34 && v.onGround) this.trauma = Math.max(this.trauma, smooth(34, 72, sp) * 0.2);
  }
  /** Behind the glider, looking a little down at the view. */
  sail(dt, lk) {
    const P = G.player, I = G.input, idle = I ? I.lastLook : 9; this.aimW = damp(this.aimW, 0, 11, dt); this.yaw = wrapAngle(this.yaw - lk.x); this.pitch = clamp(this.pitch - lk.y, -1.2, 0.9); if (idle > 0.9 || this.first) { const k = this.first ? 999 : 2.8 * smooth(0.9, 1.6, idle); this.yaw = dampAngle(this.yaw, P.wing.yaw, k, dt); this.pitch = damp(this.pitch, -0.27, k * 0.6, dt); }
    piv.set(P.x, P.y + 1.9, P.z); if (this.first) this.pivY = piv.y; this.pivY = damp(this.pivY, piv.y, 14, dt); this.pivY = clamp(this.pivY, piv.y - 0.8, piv.y + 0.8); piv.y = this.pivY; this.aimVec(dir); tmp.copy(dir).negate(); const d = this.clear(piv, tmp, 6.8); this.dist = this.first || d < this.dist ? damp(this.dist, d, this.first ? 999 : 18, dt) : damp(this.dist, d, 2.4, dt); this.dist = Math.min(this.dist, d + 0.3);
    this.cam.position.copy(piv).addScaledVector(tmp, this.dist); this.cam.up.copy(UP); this.cam.lookAt(tmp.copy(this.cam.position).add(dir)); this.roll = damp(this.roll, P.wing.roll * 0.24, 4, dt); this.cam.rotateZ(this.roll); this.fov = damp(this.fov, 62 + 10 * smooth(9, 22, P.wing.sp), 4, dt); P.human.visible = true;
  }
  /** On a slide, a swing, a zip line or the big wheel: the ride says where to look until the mouse disagrees. */
  outing(dt, lk, t) {
    const P = G.player, c = t.cam, I = G.input, idle = I ? I.lastLook : 9, wait = c.wait ?? 0.9; this.aimW = damp(this.aimW, 0, 11, dt); this.yaw = wrapAngle(this.yaw - lk.x); this.pitch = clamp(this.pitch - lk.y, -1.2, 0.9); if (t.fresh) { t.fresh = false; this.turnT = 1.2; } this.turnT = Math.max(0, (this.turnT || 0) - dt);
    if (this.first || this.turnT > 0 || idle > wait) { const k = this.first ? 999 : (c.k ?? 3) * (this.turnT > 0 ? 1 : smooth(wait, wait + 0.8, idle)); this.yaw = dampAngle(this.yaw, t.heading, k, dt); this.pitch = damp(this.pitch, c.pitch ?? -0.2, k * 0.7, dt); }
    t.eye(piv); this.pivY = piv.y; this.aimVec(dir); tmp.copy(dir).negate(); const d = this.clear(piv, tmp, c.dist); this.dist = this.first || d < this.dist ? damp(this.dist, d, this.first ? 999 : 18, dt) : damp(this.dist, d, 2.4, dt); this.dist = Math.min(this.dist, d + 0.3);
    this.cam.position.copy(piv).addScaledVector(tmp, this.dist); this.cam.up.copy(UP); this.cam.lookAt(tmp.copy(this.cam.position).add(dir)); this.roll = damp(this.roll, t.lean || 0, 4, dt); this.cam.rotateZ(this.roll); this.fov = damp(this.fov, c.fov ?? 62, 4, dt); P.human.visible = true;
  }
  /** Trackside camera that lets the car go by, then moves up the road. */
  roadside(dt, v) {
    this.cineT -= dt; const d = this.cinePos.distanceTo(v.p); if (this.first || this.cineT <= 0 || d > Math.max(70, 48 + v.speed * 1.6)) {
      this.cineT = 5 + Math.random() * 3; const sp = Math.hypot(v.v.x, v.v.z), y = Math.atan2(v.v.x, v.v.z) || v.yaw, k = Math.random() < 0.5 ? 1 : -1, a = Math.min(14 + sp * 1.4, 100), o = 4 + Math.random() * 5, h = v.flies ? v.p.y + 2 : 0; let best = null; for (const [q, w] of [[a, o * k], [a, -o * k], [a * 0.5, o * k], [-6, 3 * k]]) { const x = v.p.x + Math.sin(y) * q + Math.cos(y) * w, z = v.p.z + Math.cos(y) * q - Math.sin(y) * w, gy = Math.max(floorAt(x, z, v.p.y + 1, 2), waveAt(x, z)) + 0.6 + Math.random() * 2.2; if (clearView(x, gy, z, v.p)) { best = [x, Math.max(gy, h), z]; break; } best ||= [x, gy + 6, z]; } this.cinePos.set(...best); }
    this.cam.position.copy(this.cinePos); this.cam.up.copy(UP); this.cam.lookAt(tmp.copy(v.p).addScaledVector(v.v, 0.12).setY(v.p.y + 0.4)); this.fov = clamp(1500 / Math.max(14, d + 6), 20, 62); this.yaw = v.yaw; this.pitch = -0.15; if (!clearView(this.cinePos.x, this.cinePos.y, this.cinePos.z, v.p)) this.cineT -= dt * 6;
  }
  /** Slow pull-away after a knockout, up and over any car that stands in the way. */
  after(dt) { const P = G.player; P.human.joint(1, piv); if (P.veh) piv.copy(P.veh.p); this.yaw += dt * 0.12; this.over = P.st < 0.1 ? 0 : Math.max(0, (this.over || 0) - dt); this.pitch = damp(this.pitch, this.over ? -1.34 : -0.62, this.over ? 6 : 1, dt); this.aimVec(dir); tmp.copy(dir).negate(); piv.y += 0.4; const k = this.carClear(piv, tmp, 6.5, P.veh || P.ghostCar), d = Math.min(this.clear(piv, tmp, 6.5), k); if (k < 6.4) this.over = 2; this.dist = damp(this.dist, d, 1.4, dt); this.dist = Math.min(this.dist, d); this.cam.position.copy(piv).addScaledVector(tmp, this.dist); this.cam.lookAt(piv); this.fov = damp(this.fov, 48, 1.2, dt); P.human.visible = true; }
  cine(dt) {
    const s = this.shot; s.t += dt; const u = clamp(s.t / s.dur), e = s.linear ? u : u * u * (3 - 2 * u), g = (p) => (typeof p === 'function' ? p(s.t) : p), a = g(s.from), b = s.to ? g(s.to) : a, l = g(s.look), m = s.lookTo ? g(s.lookTo) : l;
    this.cam.position.set(lerp(a[0], b[0], e), lerp(a[1], b[1], e), lerp(a[2], b[2], e)); this.cam.up.copy(UP); this.cam.lookAt(lerp(l[0], m[0], e), lerp(l[1], m[1], e), lerp(l[2], m[2], e)); this.fov = lerp(s.fov || 42, s.fovTo || s.fov || 42, e); if (s.hand !== 0) { const k = (s.hand ?? 1) * 0.006; this.cam.rotateX((noise2(this.t * 0.7, 2) - 0.5) * k * 2); this.cam.rotateY((noise2(this.t * 0.6, 9) - 0.5) * k * 2); } G.player.human.visible = true; want.set(0, 0, 0);
  }
}
function clearView(x, y, z, p) { const dx = p.x - x, dy = p.y + 0.6 - y, dz = p.z - z, L = Math.hypot(dx, dy, dz); return !castRay(x, y, z, dx / L, dy / L, dz / L, L - 1.5, false, solid); }
