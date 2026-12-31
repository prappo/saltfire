import * as THREE from 'three';
import { G, ease } from '../core/ctx.js';
import { TAU, clamp, damp, lerp, rand } from '../core/util.js';
import { U } from '../gfx/materials.js';
import { VOLCANO as V } from '../world/layout.js';
import { floorAt } from '../world/colliders.js';
import { prop } from './setpieces.js';

const HOT = [1.9, 0.3, 0.1], ROCKS = 16, SMOKE = 0, GLOW = 1, ASH = 7, m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p1 = new THREE.Vector3(), s1 = new THREE.Vector3();

/** The mountain when it is awake: a column of smoke, fire fountains, falling rock, and ash over everything. */
export class Volcano {
  constructor(scene) {
    this.k = this.want = this.ash = this.wantAsh = 0; this.live = []; this.col = this.jet = this.flk = this.beat = 0; this.growl = 6; this.hail = null; this.lean = 0; this.next = 0; this.was = new THREE.Vector3();
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: '#17100d', emissive: '#ff4a12', emissiveIntensity: 1.7, roughness: 1, flatShading: true }), ROCKS); this.mesh.count = 0; this.mesh.frustumCulled = false; scene.add(this.mesh);
  }
  /** What the mountain does when no job has an opinion about it. */
  get rest() { const d = G.story?.done || []; return G.free ? 0 : d.includes('fire') ? 0.05 : d.includes('heli') ? 0.3 : 0; }
  /** How angry (0 to 1), how much ash, and whether rocks follow the player: { k, ash, hail: { every, miss, power }, now }. Nothing at all puts it back to normal. */
  set(o = {}) { this.want = o.k ?? this.rest; this.wantAsh = o.ash ?? 0; this.hail = o.hail || null; this.leanTo = o.lean || 0; if (o.now || !o.lean) this.lean = this.leanTo; this.next = 1.5; if (!this.leanTo && this.flow) this.river(false); if (o.now) { this.k = this.want; this.ash = this.wantAsh; U.uAsh.value = this.wantAsh; this.live.length = 0; G.world.sky.eruption = this.k; G.world.sky.dirtyEnv = true; } }

  /** Throw a rock at a spot. A ring on the ground says where, and it lands after `t` seconds. */
  drop(x, z, o = {}) {
    if (this.live.length >= ROCKS) return null; const y = o.y ?? floorAt(x, z, 400, 0), t = o.t ?? 2.7, a = Math.atan2(x - V.x, z - V.z) + rand(-0.35, 0.35), d = o.far ?? 150, x0 = x - Math.sin(a) * d, z0 = z - Math.cos(a) * d, y0 = y + (o.up ?? 130), g = 22;
    const b = { x: x0, y: y0, z: z0, vx: (x - x0) / t, vz: (z - z0) / t, vy: (y - y0) / t + 0.5 * g * t, g, t, T: t, tx: x, ty: y, tz: z, r: o.r ?? 6.5, power: o.power ?? 0.7, s: rand(0.7, 1.25), w: rand(0, 9), sung: false }; this.live.push(b); return b;
  }

  /** Nothing lands within r metres of here: rocks already on their way come down a little further off. */
  spare(x, z, r) { for (const b of this.live) { const dx = b.tx - x, dz = b.tz - z, D = Math.hypot(dx, dz) || 0.01; if (D >= r || b.t < 0.25) continue; b.tx = x + (dx / D) * r; b.tz = z + (dz / D) * r; b.ty = floorAt(b.tx, b.tz, b.ty + 30, 0); b.vx = (b.tx - b.x) / b.t; b.vz = (b.tz - b.z) / b.t; b.vy = (b.ty - b.y) / b.t + 0.5 * b.g * b.t; } }

  update(dt) {
    const S = G.world.sky, fx = G.fx, c = G.camera.position; this.k = damp(this.k, this.want, 0.4, dt); this.ash = damp(this.ash, this.wantAsh, 0.35, dt); if (this.want === 0 && this.k < 0.003) this.k = 0; if (this.wantAsh === 0 && this.ash < 0.01) this.ash = 0; S.eruption = this.k; U.uAsh.value = damp(U.uAsh.value, this.wantAsh, this.wantAsh > U.uAsh.value ? 0.07 : 0.2, dt); if (U.uAsh.value < 0.004 && !this.wantAsh) U.uAsh.value = 0;
    if (this.k > 0.02) this.summit(dt, fx, S); if (this.ash > 0.02) this.flakes(dt, fx, c); this.was.copy(c); const h = this.hail; if (h && G.started && !G.cutscene && (this.next -= dt) < 0) { this.next = h.every * ease(1.8) * rand(0.7, 1.3); this.aim(h); } this.fall(dt, fx, c);
  }
  /** Clear its throat: one great belch of smoke and sparks. */
  burst() {
    const fx = G.fx, night = U.uNight.value; G.world.sky.flash = 0.8; for (let i = 0; i < 34; i++) { const a = rand(0, TAU), r = rand(0, 40), g = rand(0.1, 0.2); fx.add({ type: SMOKE, x: V.x + Math.cos(a) * r, y: rand(126, 150), z: V.z + Math.sin(a) * r, vx: Math.cos(a) * rand(1, 7), vy: rand(24, 74), vz: Math.sin(a) * rand(1, 7), life: rand(9, 16), s0: 42, s1: rand(120, 200), r: g * lerp(1.15, 2.6, night), g: g * 1.05, b: g * 0.8, a: 0.95, drag: 0.16, in: 0.03, fadeP: 0.8, vr: rand(-0.2, 0.2) }); }
    for (let i = 0; i < 90; i++) { const a = rand(0, TAU), s = rand(2, 22); fx.add({ type: GLOW, x: V.x + rand(-12, 12), y: 136, z: V.z + rand(-12, 12), vx: Math.cos(a) * s, vy: rand(34, 78), vz: Math.sin(a) * s, life: rand(4, 7), s0: rand(5, 11), s1: 2.5, r: 8, g: 2.2, b: 0.36, grav: 13, drag: 0.02, in: 0.02, fadeP: 0.5, vr: 0 }); }
  }
  summit(dt, fx, S) {
    const k = this.k, w = clamp(k * 1.15) * U.uNight.value, n = (this.lean = damp(this.lean, this.leanTo || 0, 0.5, dt)); if ((this.col -= dt) < 0) { this.col = 0.3 - 0.13 * k; const a = rand(0, TAU), r = rand(0, 34), g = lerp(0.3, 0.13, k); if (k > 0.2) fx.add({ type: GLOW, x: V.x + Math.cos(a) * r * 0.6, y: 146, z: V.z + Math.sin(a) * r * 0.6, vx: rand(2, 6), vy: rand(20, 28) * (0.72 + 0.7 * k), vz: rand(1, 5), life: rand(4, 7) * (0.6 + k * 0.6), s0: 90, s1: 150, r: 0.75 * k, g: 0.17 * k, b: 0.03 * k, drag: 0.05, in: 0.12, fadeP: 1.3, vr: 0 }); fx.add({ type: SMOKE, x: V.x + Math.cos(a) * r, y: 136, z: V.z + Math.sin(a) * r, vx: rand(3, 8) * (1 - n), vy: rand(21, 30) * (0.72 + 0.7 * k) * (1 - 0.3 * n), vz: rand(2, 6) - n * rand(16, 30), life: rand(15, 20), s0: 48, s1: lerp(150, 270, k), r: g * lerp(1.08, 4.2, w), g: g * lerp(1, 1.25, w), b: g * lerp(0.94, 0.42, w), a: 0.5 + 0.42 * k, drag: 0.05, in: 0.06, fadeP: 0.8, vr: rand(-0.12, 0.12) }); }
    fx.glow(V.x + rand(-6, 6), 148, V.z + rand(-6, 6), 90 + 150 * k, 1.5 * k, 0.42 * k, 0.09 * k, 0.09, 0.8);
    if (k > 0.45) { this.beat += dt; const b = 0.74 + 0.18 * Math.sin(this.beat * 0.83) + 0.12 * Math.sin(this.beat * 2.3); this.jet += dt * 80 * (k - 0.35); while (this.jet > 1) { this.jet--; const a = rand(0, TAU), s = rand(0, 15); fx.add({ type: GLOW, x: V.x + rand(-9, 9), y: 138, z: V.z + rand(-9, 9) - n * 40, vx: Math.cos(a) * s, vy: rand(36, 74) * b, vz: Math.sin(a) * s * (1 - 0.5 * n) - n * rand(22, 58), life: rand(4.5, 7.5), s0: rand(6, 13), s1: 3, r: 8, g: 2.2, b: 0.36, grav: 13, drag: 0.02, in: 0.02, fadeP: 0.5, vr: 0 }); } if (k > 0.7 && Math.random() < dt * 0.22) { S.flash = 0.7; } }
    if (k > 0.15 && (this.growl -= dt) < 0) { this.growl = rand(9, 20) / (0.6 + k); G.audio.at('thunder', null, 0.12 + 0.38 * k); if (G.settings.shake) G.cam.trauma = Math.max(G.cam.trauma, 0.05 + 0.2 * k); }
  }
  /** Open the north side: a river of it, down to the sea. */
  river(on) { this.flow?.remove(); this.flow = on ? prop('river', 0, 0, 0, 0) : null; if (this.flow) { this.flow.mesh.castShadow = false; this.flow.mesh.frustumCulled = false; } }
  /** Flakes drift past the lens; at speed they have to start further ahead. */
  flakes(dt, fx, c) {
    const vx = clamp((c.x - this.was.x) / dt, -60, 60), vz = clamp((c.z - this.was.z) / dt, -60, 60); this.flk += dt * 105 * this.ash; while (this.flk > 1) { this.flk--; fx.add({ type: ASH, x: c.x + rand(-17, 17) + vx * rand(0.2, 1.6), y: c.y + rand(0, 8), z: c.z + rand(-17, 17) + vz * rand(0.2, 1.6), vx: rand(0.1, 1), vy: rand(-1.15, -0.6), vz: rand(-0.4, 0.4), life: rand(5, 8), s0: rand(0.05, 0.13), r: 0.78, g: 0.75, b: 0.71, a: 0.95, drag: 0, in: 0.1, fadeP: 0.4, vr: rand(-2, 2) }); }
  }
  /** Lead the target, then miss by a polite amount. */
  aim(h) { const P = G.player, M = P.veh || P, v = P.veh ? P.veh.v : P.v, x = P.veh ? P.veh.p.x : P.x, z = P.veh ? P.veh.p.z : P.z, t = rand(2.3, 2.9), a = rand(0, TAU), r = rand((h.miss ?? 7) * ease(1.5), (h.miss ?? 7) + 24); if (!M) return; this.drop(x + v.x * t * 0.92 + Math.cos(a) * r, z + v.z * t * 0.92 + Math.sin(a) * r, { t, power: h.power * ease(0.6) }); }
  fall(dt, fx, c) {
    let n = 0; for (let i = this.live.length - 1; i >= 0; i--) {
      const b = this.live[i]; b.t -= dt; b.vy -= b.g * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; const near = Math.hypot(b.tx - c.x, b.tz - c.z); if (!b.sung && b.t < 1.1) { b.sung = true; if (near < 140) G.audio.at('whoosh', { x: b.tx, y: b.ty, z: b.tz }, 0.9); }
      if (b.t <= 0) { this.live.splice(i, 1); G.weapons.explode(b.tx, b.ty + 0.5, b.tz, b.r, b.power, null, 'bomb'); fx.emit.push({ t: rand(5, 9), x: b.tx, y: b.ty, z: b.tz, k: 1.1, next: 0, kind: 'fire' }); continue; }
      fx.fire(b.x, b.y, b.z, 1.7 * b.s); if (Math.random() < 0.6) fx.smoke(b.x, b.y, b.z, { life: rand(1.6, 3), s0: 1.4, s1: 5, a: 0.5, g: 0.16, up: 0.3 }); if (near < 220) { fx.frameLight(b.x, b.y, b.z, 30, 6, 2.2, 0.6); fx.beacon(b.tx, b.ty + 0.06, b.tz, b.r * (0.62 + 0.5 * (b.t / b.T)), HOT, 0.55); }
      b.w += dt * 5; e.set(b.w, b.w * 0.7, 0); this.mesh.setMatrixAt(n++, m4.compose(p1.set(b.x, b.y, b.z), q.setFromEuler(e), s1.setScalar(b.s)));
    } this.mesh.count = n; if (n) this.mesh.instanceMatrix.needsUpdate = true;
  }
}
