import * as THREE from 'three';
import { G, bus } from '../core/ctx.js';
import { angleDelta, clamp, lerp } from '../core/util.js';
import { castRay, floorAt, queryColliders, clearLine } from '../world/colliders.js';
import { waveAt } from '../gfx/water.js';
import { heightAt } from '../world/terrain.js';
import { GUNS, gunGeo } from './guns.js';

const V = () => new THREE.Vector3(), a = V(), b = V(), d = V(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), ONE = new THREE.Vector3(1, 1, 1), near = [], S = V(), Uv = V();
const shots = (c) => !(c.see && !c.r && !c.brk); // bullets pass through railings and mesh, not posts

/** Hitscan, melee, projectiles and blast damage, for everyone. */
export class Weapons {
  constructor(scene, mat) {
    this.models = {}; for (const id of ['iron', 'pistol', 'smg', 'shotgun', 'rifle', 'launcher', 'can', 'rocket', 'phone']) { const M = new THREE.InstancedMesh(gunGeo(id), mat, id === 'can' || id === 'rocket' ? 16 : 40); M.count = 0; M.frustumCulled = false; M.castShadow = true; M.matrixAutoUpdate = false; scene.add(M); this.models[id] = M; }
    this.live = []; this.hits = []; this.pend = [];
    bus.on('explosion', (e) => this.blast(e));
  }
  everyone(fn) { fn(G.player); for (const p of G.peds?.list || []) fn(p); }

  /** Nearest person, vehicle or surface along a ray. */
  trace(ox, oy, oz, dx, dy, dz, max, skip) {
    let r = null, best = max; const w = castRay(ox, oy, oz, dx, dy, dz, max, false, shots); if (w) { best = w.t; r = { t: w.t, nx: w.nx, ny: w.ny, nz: w.nz, col: w.col, ground: w.ground }; }
    const c = G.fleet.ray(ox, oy, oz, dx, dy, dz, best, skip?.veh || null); if (c) { best = c.t; r = c; }
    this.everyone((p) => { if (p === skip || p.gone || p.dead && !p.human.rag) return; const h = this.person(p, ox, oy, oz, dx, dy, dz, best); if (h) { best = h.t; r = h; } });
    if (dy < 0 && oy + dy * best < -0.2) { const t = (0.02 - oy) / dy; if (t > 0 && t < best && heightAt(ox + dx * t, oz + dz * t) < -0.3) r = { t, nx: 0, ny: 1, nz: 0, water: true }; }
    return r;
  }
  person(p, ox, oy, oz, dx, dy, dz, max) {
    const P = p.pos, H = p.human; if (Math.abs(P.x - ox) > max + 2 && Math.abs(P.z - oz) > max + 2) return null; const orb = (c, r, head) => { const px = ox - c.x, py = oy - c.y, pz = oz - c.z, B = px * dx + py * dy + pz * dz, C = px * px + py * py + pz * pz - r * r, D = B * B - C; if (D < 0) return null; const t = -B - Math.sqrt(D); return t > 0 && t < max ? { t, actor: p, head, nx: -dx, ny: 0, nz: -dz } : null; };
    if (H.rag || p.veh) { const lx = ox - P.x, lz = oz - P.z, B = lx * dx + (oy - P.y) * dy + lz * dz; if (lx * lx + lz * lz + (oy - P.y) ** 2 - B * B > 6) return null; return orb(H.joint(3, a).setY(a.y + 0.1), 0.17, true) || orb(H.joint(2, a), 0.24, false) || orb(H.joint(0, a), 0.24, false); }
    const h2 = dx * dx + dz * dz; if (h2 < 1e-5) return null; const px = ox - P.x, pz = oz - P.z, B = (px * dx + pz * dz) / h2, C = (px * px + pz * pz - 0.0784) / h2, D = B * B - C; if (D < 0) return null; const t = -B - Math.sqrt(D); if (t < 0 || t > max) return null; const top = H.state === 'cower' ? 1.02 : 1.76 - H.crouch * 0.42, y = oy + dy * t - P.y; if (y < 0 || y > top) return null; const head = y > top - 0.27; if (head) { const off = Math.abs(px * dz - pz * dx) / Math.sqrt(h2); if (off > 0.15) return null; } return { t, actor: p, head, nx: -dx, ny: 0, nz: -dz };
  }

  /** Discharge a weapon towards a point. */
  fire(who, id, target, spread) {
    const g = GUNS[id]; who.human.gunMatrix(m); const mz = a.set(0, 0.05, g.len).applyMatrix4(m).clone(); d.copy(target).sub(mz); const L = d.length() || 1; d.divideScalar(L);
    who.chestPos ? who.chestPos(b) : who.chest(b); if (L < 0.9 || !clearLine(b.x, b.y, b.z, mz.x, mz.y, mz.z)) { mz.copy(b); d.copy(target).sub(mz).normalize(); }
    G.fx.muzzle(mz, d, id); G.audio?.shot(id, mz, who.isPlayer); bus.emit('gunshot', { x: mz.x, y: mz.y, z: mz.z, by: who, r: g.loud, id });
    if (g.rocket) { this.live.push({ kind: 'rocket', p: mz.clone(), v: d.clone().multiplyScalar(46), by: who, t: 0 }); return; }
    S.set(-d.z, 0, d.x).normalize(); Uv.crossVectors(S, d); const N = g.pellets || 1; let first = true; for (let i = 0; i < N; i++) {
      const r = spread * Math.sqrt(Math.random()), t = Math.random() * 6.283, x = d.x + S.x * Math.cos(t) * r + Uv.x * Math.sin(t) * r, y = d.y + Uv.y * Math.sin(t) * r, z = d.z + S.z * Math.cos(t) * r + Uv.z * Math.sin(t) * r, k = 1 / Math.hypot(x, y, z), h = this.trace(mz.x, mz.y, mz.z, x * k, y * k, z * k, g.range, who), len = h ? h.t : g.range; if (i < 3) G.fx.tracer(mz, x * k, y * k, z * k, len); if (h) this.land(h, mz.x + x * k * len, mz.y + y * k * len, mz.z + z * k * len, x * k, y * k, z * k, g.dmg * lerp(1, 0.55, clamp((len - g.range * 0.35) / (g.range * 0.65))), who, id, first); first = false; }
    if (!g.rocket) G.fx.shell(m, id);
  }
  land(h, x, y, z, dx, dy, dz, dmg, by, id) {
    if (h.actor) { const p = h.actor, k = h.head ? 2.4 : 1; if (p.isPlayer && by && !by.isPlayer) dmg *= 0.3; G.fx.hitCloth(x, y, z, dx, dy, dz); G.audio?.at('thud', { x, y, z }, 0.4); if (by?.isPlayer) bus.emit('hitmark', { head: h.head }); p.hurt(dmg * k, by, 'gun', dx, dz, h.head); if (id === 'shotgun' && !p.dead && Math.random() < 0.3 && !p.isPlayer) p.knock?.(dx * 3, 1.5, dz * 3, 1); return; }
    if (h.v) { const v = h.v; v.hurt(dmg * (v.driver?.isPlayer && !by?.isPlayer ? 0.75 : 1.5), by, 'gun'); v.wake(); if (h.side >= 0) v.dents[h.side] = Math.min(1, v.dents[h.side] + 0.025); v.impulse(b.set(x - v.p.x, y - v.p.y, z - v.p.z), dx * dmg * 9, 0, dz * dmg * 9, 0.4); G.fx.spark(x, y, z, h.nx, h.ny, h.nz, 5); G.audio?.at('ting', { x, y, z }, 0.35); bus.emit('carShot', { v, by, x, y, z }); if (v.npc) G.traffic?.shotAt(v, by, x, y, z, dmg); return; }
    if (h.water) { G.fx.splash(x, 0.05, z, 0.35); return; } if (h.col?.brk && !h.col.brk.broken && (h.col.brk.mass < 80)) { const it = h.col.brk; it.hp = (it.hp ?? it.mass * 0.5) - dmg; if (it.hp <= 0) bus.emit('propBreak', { it, vx: dx * 3, vy: 1, vz: dz * 3, by }); }
    G.fx.impact(x, y, z, h.nx, h.ny, h.nz, h.ground ? 'ground' : 'wall');
  }

  /** Swing that lands after a short delay. */
  melee(who, o) { this.pend.push({ who, ...o, t: o.delay }); }
  strike(o) {
    const w = o.who, P = w.pos, y = w.yaw, fx = Math.sin(y), fz = Math.cos(y); if (w.human.rag || w.dead) return; let done = false;
    this.everyone((p) => { if (done || p === w || p.dead || p.gone || p.veh || p.human.rag && !p.isPlayer) return; const dx = p.x - P.x, dz = p.z - P.z, D = Math.hypot(dx, dz); if (D > o.range || Math.abs(p.y - P.y) > 1.2 || (dx * fx + dz * fz) / (D || 1) < 0.45) return; done = true; const nx = dx / (D || 1), nz = dz / (D || 1); p.chest(a); G.fx.hitCloth(a.x - nx * 0.15, a.y + 0.12, a.z - nz * 0.15, nx, 0.2, nz, 1); G.audio?.at(o.iron ? 'clang' : 'punch', a, 0.8); if (w.isPlayer) G.cam.shake(0.12); p.v.x += nx * 2.4; p.v.z += nz * 2.4; p.stagger = 0.34; p.hurt(o.dmg, w, 'melee', nx, nz); if (o.knock && !p.dead) p.knock(nx * 3.4, 1.8, nz * 3.4, 1); });
    if (done) return; const h = G.fleet.ray(P.x, P.y + 0.9, P.z, fx, 0, fz, o.range + 0.3, w.veh); if (h) { const v = h.v; v.hurt(o.dmg * 1.1, w, 'melee'); if (h.side >= 0) v.dents[h.side] = Math.min(1, v.dents[h.side] + (o.iron ? 0.09 : 0.03)); v.wake(); G.audio?.at(o.iron ? 'clang' : 'thud', P, 0.7); G.fx.spark(P.x + fx * h.t, P.y + 0.9, P.z + fz * h.t, h.nx, 0.2, h.nz, o.iron ? 7 : 0); if (v.npc) G.traffic?.shotAt(v, w, 0, 0, 0, 0); if (!v.npc && !v.driver && v.kind === 'car') v.alarm = 9; bus.emit('carShot', { v, by: w }); return; }
    queryColliders(P.x + fx * 0.8, P.z + fz * 0.8, 0.7, near); const c = near.find((k) => k.brk && !k.brk.broken && k.brk.mass < 90 && k.y0 < P.y + 1.4); if (c) { c.brk.hp = (c.brk.hp ?? c.brk.mass * 0.6) - o.dmg; if (c.brk.hp <= 0) bus.emit('propBreak', { it: c.brk, vx: fx * 4, vy: 2, vz: fz * 4, by: w }); else G.audio?.at('thud', P, 0.6); } else { const r = castRay(P.x, P.y + 1.2, P.z, fx, 0, fz, o.range * 0.8, true, shots); if (r) { G.audio?.at(o.iron ? 'clang' : 'thud', P, 0.5); if (o.iron) G.fx.spark(P.x + fx * r.t, P.y + 1.2, P.z + fz * r.t, r.nx, r.ny, r.nz, 5); } }
  }
  throwCan(who, target) { this.pend.push({ t: 0.26, fn: () => { who.chest(a); a.y += 0.45; d.copy(target).sub(a); const L = clamp(Math.hypot(d.x, d.z), 4, 32), f = Math.atan2(d.x, d.z), v = Math.sqrt(L * 15 / 0.9) * 0.94; this.live.push({ kind: 'can', p: a.clone(), v: new THREE.Vector3(Math.sin(f) * v * 0.85, v * 0.5 + clamp(d.y * 0.35, -3, 5), Math.cos(f) * v * 0.85), by: who, t: 0, spin: Math.random() * 6 }); bus.emit('threw', { x: a.x, z: a.z, by: who }); } }); }

  /** Damage everything inside a blast. */
  explode(x, y, z, r, power, by, src) { bus.emit('explosion', { x, y, z, r, power, by, src }); }
  blast(e) {
    G.fx.explosion(e.x, e.y, e.z, e.r, e.power); G.audio?.boom(e); G.cam.shakeAt(e.x, e.y, e.z, 0.95, 85); const R = e.r;
    this.everyone((p) => { if (p.gone) return; const dx = p.x - e.x, dy = p.y + 0.8 - e.y, dz = p.z - e.z, D = Math.hypot(dx, dy, dz); if (D > R * 1.25 || p.veh === e.src && e.src) return; const k = 1 - D / (R * 1.25); if (!clearLine(e.x, e.y + 0.6, e.z, p.x, p.y + 1, p.z) && D > 2.5) return; const how = e.src === 'bomb' ? 'bomb' : 'blast', h = Math.hypot(dx, dz) || 1, dmg = 230 * e.power * Math.pow(k, 1.1) * (p.isPlayer ? 0.62 : 1); if (p.veh) { p.hurt(dmg * 0.35, e.by, how, dx / h, dz / h); return; } if (k > 0.12) p.knock((dx / h) * 9 * k + (Math.random() - 0.5), 3.5 + 6 * k, (dz / h) * 9 * k + (Math.random() - 0.5), 3); p.hurt(dmg, e.by, how, dx / h, dz / h); });
    for (const v of G.fleet.list) { if (v === e.src) continue; const dx = v.p.x - e.x, dy = v.p.y - e.y, dz = v.p.z - e.z, D = Math.max(0, Math.hypot(dx, dy, dz) - v.spec.half[2] * 0.4); if (D > R) continue; const k = 1 - D / R, h = Math.hypot(dx, dz) || 1, J = v.spec.mass * k * e.power; v.wake(); v.hurt(1150 * k * e.power, e.by, 'blast'); v.impulse(b.set(-dx / h * 0.6, -0.3, -dz / h * 0.6), (dx / h) * J * 5.5, J * 5.8, (dz / h) * J * 5.5, 0.7); for (let i = 0; i < 4; i++) v.dents[i] = Math.min(1, v.dents[i] + k * 0.45 * Math.random()); if (v.npc) G.traffic?.shotAt(v, e.by, 0, 0, 0, 0); }
    queryColliders(e.x, e.z, R * 0.75, near); for (const c of [...near]) if (c.brk && !c.brk.broken) { const dx = c.x - e.x, dz = c.z - e.z, D = Math.hypot(dx, dz) || 1; if (c.brk.type === 'barrel' && c.brk !== e.src) { const it = c.brk; if (!it.lit) { it.lit = true; this.pend.push({ t: 0.12 + Math.random() * 0.3, fn: () => bus.emit('propBreak', { it, vx: 0, vy: 0, vz: 0, by: e.by }) }); } } else bus.emit('propBreak', { it: c.brk, vx: (dx / D) * 7, vy: 5, vz: (dz / D) * 7, by: e.by }); }
  }

  /** Best target inside a cone, for stick and touch aiming. */
  assist(who, range, cone) { let best = null, bs = 1e9; const cy = G.cam.yaw; for (const p of G.peds?.list || []) { if (p.dead || p.gone || !(p.hostile || p.cop && G.police?.heat > 0) && who.isPlayer && !p.lockable) continue; const dx = p.x - who.x, dz = p.z - who.z, D = Math.hypot(dx, dz); if (D > range) continue; const da = Math.abs(angleDelta(cy, Math.atan2(dx, dz))); if (da > cone) continue; const s = D * 0.02 + da; if (s < bs && clearLine(who.x, who.y + 1.4, who.z, p.x, p.y + 1.2, p.z)) { bs = s; best = p; } } return best; }
  foeNear(who, r) { let best = null, bs = 1e9; const y = Math.hypot(who.v.x, who.v.z) > 0.6 ? Math.atan2(who.v.x, who.v.z) : who.isPlayer ? G.cam.yaw : who.yaw; this.everyone((p) => { if (p === who || p.dead || p.gone || p.veh || p.human.rag) return; const dx = p.x - who.x, dz = p.z - who.z, D = Math.hypot(dx, dz); if (D > r || Math.abs(p.y - who.y) > 1.2) return; const s = D + Math.abs(angleDelta(y, Math.atan2(dx, dz))) * 0.8 - (p.hostile ? 0.6 : 0); if (s < bs) { bs = s; best = p; } }); return best; }

  update(dt) {
    for (let i = this.pend.length - 1; i >= 0; i--) { const o = this.pend[i]; if ((o.t -= dt) <= 0) { this.pend.splice(i, 1); if (o.fn) o.fn(); else this.strike(o); } }
    for (let i = this.live.length - 1; i >= 0; i--) {
      const o = this.live[i], p = o.p, v = o.v; o.t += dt;
      if (o.kind === 'rocket') { const sp = v.length(), h = this.trace(p.x, p.y, p.z, v.x / sp, v.y / sp, v.z / sp, sp * dt + 0.3, o.by); G.fx.trail(p, v); G.fx.frameLight(p.x, p.y, p.z, 11, 5, 2.4, 0.7); if (h || o.t > 6) { if (h) p.addScaledVector(v, Math.max(0, h.t - 0.4) / sp); this.live.splice(i, 1); this.explode(p.x, p.y, p.z, 8.5, 1.15, o.by); continue; } p.addScaledVector(v, dt); v.multiplyScalar(1 + 0.5 * dt); }
      else { v.y -= 15 * dt; const sp = v.length() || 1, h = castRay(p.x, p.y, p.z, v.x / sp, v.y / sp, v.z / sp, sp * dt + 0.08, true, shots); if (h) { const vn = v.x * h.nx + v.y * h.ny + v.z * h.nz; v.x -= 1.45 * vn * h.nx; v.y -= 1.45 * vn * h.ny; v.z -= 1.45 * vn * h.nz; if (sp > 3) G.audio?.at('ting', p, 0.25); } p.addScaledVector(v, dt); const f = floorAt(p.x, p.z, p.y + 0.2, 0.1) + 0.07; if (p.y < f) { if (v.y < -2) G.audio?.at('ting', p, 0.3); p.y = f; v.y = Math.abs(v.y) * 0.32; v.x *= 0.72; v.z *= 0.72; } o.spin += sp * dt * 2; if (p.y < waveAt(p.x, p.z) - 0.2 && heightAt(p.x, p.z) < -0.4) { this.live.splice(i, 1); G.fx.splash(p.x, 0, p.z, 0.5); continue; } if (o.t > 0.3 && Math.random() < 0.5) G.fx.spark(p.x, p.y + 0.1, p.z, 0, 1, 0, 1); if (o.t > 2.1 || (o.t > 0.25 && this.touch(o))) { this.live.splice(i, 1); this.explode(p.x, p.y + 0.3, p.z, 7.5, 1, o.by); } }
    }
  }
  touch(o) { for (const v of G.fleet.list) if (v !== o.by?.veh && Math.abs(v.p.y - o.p.y) < 1.4 && Math.hypot(v.p.x - o.p.x, v.p.z - o.p.z) < v.spec.half[0] + 0.25) return true; return false; }

  /** Place every held weapon and projectile for this frame. */
  draw(cam) {
    const n = {}, put = (id, M) => { const I = this.models[id], k = n[id] || 0; if (!I || k >= I.instanceMatrix.count) return; M.toArray(I.instanceMatrix.array, k * 16); n[id] = k + 1; };
    this.everyone((p) => { const H = p.human; if (p.gone || !H.visible) return; if (H.gesture === 'phone' || H.gesture === 'text') { H.joint(9, a); if (a.distanceTo(cam.position) < 40) { H.gunMatrix(m); q.setFromRotationMatrix(p.human.bones[9].matrixWorld); put('phone', m.compose(a.add(b.set(0, -0.08, 0.03).applyQuaternion(q)), q, ONE)); } } if (!H.hold || H.rag || p.swim || p.state === 'climb' || H.state === 'climb') return; const id = p.weapon; if (!id || id === 'fists' || GUNS[id]?.thrown && p.cool > 0.3) return; if (p.veh && !(H.aimW > 0.2)) return; if (H.pos.distanceTo(cam.position) > 90) return; put(id, H.gunMatrix(m)); });
    for (const o of this.live) put(o.kind, m.compose(o.p, o.kind === 'rocket' ? q.setFromUnitVectors(b.set(0, 0, 1), a.copy(o.v).normalize()) : q.setFromAxisAngle(b.set(0.6, 0.3, 0.74).normalize(), o.spin), ONE));
    for (const id in this.models) { const I = this.models[id]; I.count = n[id] || 0; I.visible = I.count > 0; if (I.count) I.instanceMatrix.needsUpdate = true; }
  }
}
