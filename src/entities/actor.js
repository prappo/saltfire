import * as THREE from 'three';
import { G, bus } from '../core/ctx.js';
import { clamp, damp, dampAngle, lerp, smooth } from '../core/util.js';
import { floorAt, hit, pushCircle, boxCircle, sat } from '../world/colliders.js';
import { groundNormal } from '../world/terrain.js';
import { waveAt } from '../gfx/water.js';
import { Human } from './human.js';

export const FOOT_GRAV = 15, RADIUS = 0.32;
const n = new THREE.Vector3(), rc = new THREE.Vector3(), vc = new THREE.Vector3(), box = {};

/** Height of a car's surface above its wheels at local z, so bonnets and roofs can be stood on. */
export function carTop(s, lz) { if (s.deck !== undefined || s.kind === 'boat') return s.deck ?? 0.62; const T = s.tops; if (!T) return s.half[1] * 1.9; const f = Math.max(0, Math.min(0.999, (lz / s.half[2] + 1) / 2)) * (T.length - 1), i = Math.floor(f); return T[i] + (T[i + 1] - T[i]) * (f - i); }

/**
 * Anyone on foot: a character plus a small physics motor. The player and every
 * non-player character share it, so they obey the same walls, water and cars.
 */
export class Actor {
  constructor(outfit, colors, o = {}) {
    this.human = new Human(outfit, colors, o); G.scene.add(this.human.mesh); this.pos = this.human.pos; this.v = new THREE.Vector3(); this.wx = 0; this.wz = 0; this.accel = 24;
    this.hp = this.maxHp = o.hp ?? 100; this.armour = 0; this.dead = false; this.grounded = true; this.airT = 0; this.vy = 0; this.swim = false; this.veh = null; this.face = null; this.turnK = 11; this.stepT = 0; this.wall = null; this.ride = null; this.stagger = 0; this.wetT = 0; this.struckT = -9; this.down = 0;
  }
  get yaw() { return this.human.yaw; } set yaw(v) { this.human.yaw = v; }
  get x() { return this.pos.x; } get y() { return this.pos.y; } get z() { return this.pos.z; }
  /** Chest height, where people aim. */
  chest(o = new THREE.Vector3()) { return this.human.rag || this.veh ? this.human.joint(2, o) : o.set(this.pos.x, this.pos.y + (this.human.state === 'cower' ? 0.6 : 1.25 - this.human.crouch * 0.38), this.pos.z); }
  place(x, y, z, yaw) { this.pos.set(x, y, z); this.v.set(0, 0, 0); this.vy = 0; this.grounded = true; if (yaw !== undefined) this.human.yaw = yaw; }

  /** Move towards the wanted velocity ( wx, wz ), colliding with the world. */
  motor(dt) {
    const P = this.pos, v = this.v, H = this.human;
    if (this.stagger > 0) { this.stagger -= dt; this.wx *= 0.2; this.wz *= 0.2; }
    const k = Math.min(1, (this.grounded ? this.accel : 3.2) * dt / Math.max(1.5, Math.hypot(this.wx - v.x, this.wz - v.z))); v.x += (this.wx - v.x) * k; v.z += (this.wz - v.z) * k;
    if (this.ride) { const rv = this.ride.velAt(rc.set(P.x - this.ride.p.x, 0, P.z - this.ride.p.z), vc); P.x += rv.x * dt; P.z += rv.z * dt; }
    const c = pushCircle(P.x + v.x * dt, P.z + v.z * dt, RADIUS, P.y, P.y + 1.7 - H.crouch * 0.5, this.grounded ? 0.45 : 0.2); this.wall = null;
    if (c.hit) { const vn = v.x * c.nx + v.z * c.nz; if (vn < 0) { v.x -= vn * c.nx; v.z -= vn * c.nz; } this.wall = c.hit; this.wallX = c.nx; this.wallZ = c.nz; } P.x = c.x; P.z = c.z;
    this.cars(dt);
    let f = floorAt(P.x, P.z, P.y, this.grounded ? 0.45 : 0.1); const onCol = hit.col; this.ride = null;
    for (const o of G.fleet.list) { const s = o.spec, dx = P.x - o.p.x, dz = P.z - o.p.z; if (dx * dx + dz * dz > s.half[2] * s.half[2] + 2 || o.Y.y < 0.7) continue; const lx = dx * o.X.x + dz * o.X.z, lz = dx * o.Z.x + dz * o.Z.z; if (Math.abs(lx) > s.half[0] || Math.abs(lz) > s.half[2]) continue; const t = o.y + carTop(s, lz) + o.Z.y * lz + o.X.y * lx; if (t > f && t <= P.y + (this.grounded ? 0.4 : 0.15)) { f = t; this.ride = o; } }
    const wl = waveAt(P.x, P.z), deep = wl - f; if (deep > 1.25 && P.y < wl - (this.swim ? 0.4 : 1.12)) { if (!this.swim) { this.swim = true; if (this.vy < -3) bus.emit('splash', { x: P.x, y: wl, z: P.z, k: clamp(-this.vy / 12, 0.3, 1) }); this.landed?.(0, true); } const m = smooth(0.2, 1.4, H.sp); P.y = damp(P.y, wl - lerp(1.12, 0.96, m), this.vy < -2 ? 3 : 9, dt); this.vy = damp(this.vy, 0, 5, dt); this.grounded = false; this.airT = 0; this.wetT = 20; }
    else {
      if (this.swim) { this.swim = false; this.grounded = true; P.y = Math.max(P.y, f); }
      if (this.grounded) {
        if (f < P.y - 0.5) { this.grounded = false; this.vy = 0; } else { P.y = Math.abs(f - P.y) < 0.004 ? f : damp(P.y, f, f > P.y ? 20 : 26, dt); this.vy = 0; }
        if (!onCol && !this.ride) { groundNormal(P.x, P.z, n); if (n.y < 0.66) { const s = (0.66 - n.y) * 60 * dt; v.x += n.x * s * 2.2; v.z += n.z * s * 2.2; } }
      } else { this.vy -= FOOT_GRAV * dt; P.y += this.vy * dt; if (P.y <= f && this.vy <= 0) { const hitV = -this.vy; P.y = f; this.grounded = true; this.vy = 0; H.landT = clamp(hitV / 11, 0, 1); this.landed?.(hitV, false); } }
    }
    this.airT = this.grounded || this.swim ? 0 : this.airT + dt;
    // animation inputs
    const cs = Math.cos(H.yaw), sn = Math.sin(H.yaw); H.vz = v.x * sn + v.z * cs; H.vx = v.x * cs - v.z * sn; H.fallV = this.vy; H.airT = this.airT;
    if (H.state !== 'cower' && H.state !== 'sit' && H.state !== 'climb') H.setState(this.swim ? 'swim' : this.airT > 0.14 || (!this.grounded && this.vy > 1) ? 'air' : 'move', this.swim ? 0.35 : 0.16);
    // turning: face the way we move unless told otherwise
    const sp = Math.hypot(v.x, v.z), want = this.face ?? (sp > 0.35 && Math.hypot(this.wx, this.wz) > 0.1 ? Math.atan2(v.x, v.z) : null), was = H.yaw; if (want !== null) H.yaw = dampAngle(H.yaw, want, this.turnK, dt); H.turn = damp(H.turn, clamp((H.yaw - was) / Math.max(dt, 0.004), -4, 4) * clamp(sp / 5), 8, dt);
    if (this.grounded && sp > 0.8) { this.stepT -= sp * dt; if (this.stepT <= 0) { this.stepT = sp > 3 ? 1.25 : 0.74; this.footstep?.(sp); } }
    this.wetT = Math.max(0, this.wetT - dt);
  }
  /** Cars push people aside, or knock them flying. */
  cars() {
    const P = this.pos; if (this.human.rag) return;
    for (const o of G.fleet.list) {
      const s = o.spec, dx = P.x - o.p.x, dz = P.z - o.p.z, R = s.half[2] + 0.5; if (dx * dx + dz * dz > R * R || o === this.ghostCar) continue; const h = carTop(s, dx * o.Z.x + dz * o.Z.z); if (P.y > o.y + h - 0.42 || P.y + 1.7 < o.y + 0.1) continue;
      if (!boxCircle(o.planBox(box), P.x, P.z, RADIUS)) continue; const mx = -sat.nx, mz = -sat.nz; P.x += mx * sat.depth; P.z += mz * sat.depth;
      o.velAt(rc.set(sat.px - o.p.x, 0, sat.pz - o.p.z), vc); const close = (vc.x - this.v.x) * mx + (vc.z - this.v.z) * mz; if (close > 3.6 && vc.x * mx + vc.z * mz > 1.6 && G.time - this.struckT > 0.6) { this.struckT = G.time; this.struck(o, close, mx, mz, vc); return; } const vn = this.v.x * mx + this.v.z * mz; if (vn < 0) { this.v.x -= vn * mx; this.v.z -= vn * mz; } if (close > 0.5) { this.v.x += mx * close * 0.5; this.v.z += mz * close * 0.5; } if (o.asleep && s.mass < 300) o.wake();
    }
  }
  struck(o, close, mx, mz, vel) {
    const by = o.driver?.actor || o.npc?.actor || null, d = Math.pow(close - 2.6, 1.32) * (this.isPlayer ? 1.05 : 2.1); bus.emit('struck', { who: this, car: o, v: close, by }); o.v.multiplyScalar(1 - clamp(75 / o.spec.mass) * 0.7); if (o.kind === 'bike') o.v.multiplyScalar(0.8);
    this.knock(vel.x * 0.9 + mx * 1.4, 1.6 + close * 0.16, vel.z * 0.9 + mz * 1.4, 2.5); this.hurt(d, by, 'car', mx, mz);
  }
  /** Fall over. Dying or being hit hard both end up here. */
  knock(vx, vy, vz, spin = 1) { this.human.ragdoll(vx, vy, vz, spin * (Math.random() - 0.5) * 2); this.down = 0; this.human.mesh.rotation.set(0, this.human.yaw, 0); this.knocked?.(); }
  hurt() {}
  dispose() { this.gone = true; this.human.dispose(); }
}
