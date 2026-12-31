import * as THREE from 'three';
import { G, bus, ease } from '../core/ctx.js';
import { angleDelta, clamp, damp, lerp, smooth } from '../core/util.js';
import { castRay, floorAt, pushCircle, topAt, queryColliders } from '../world/colliders.js';
import { waveAt } from '../gfx/water.js';
import { Actor, RADIUS, carTop } from './actor.js';
import { GUNS } from '../game/guns.js';
import { Glider } from './glider.js';

const V = () => new THREE.Vector3(), a = V(), b = V(), c = V(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), near = [];
const BOY = { scale: 0.955 }, SKIN = '#b57d56', MOP = '#6a3f25', LIPS = '#a8664e';
export const KAI = [{ boy: true, top: 'jacket', legs: 'trousers', hair: 'mop' }, [SKIN, MOP, '#c8922a', '#2a3442', '#e9e5da', '#e8e4d8', LIPS, '#efece2']];
export const OUTFITS = {
  jacket: { name: 'Mustard bomber', price: 0, look: KAI },
  work: { name: 'Yard overalls', price: 120, look: [{ boy: true, top: 'tee', legs: 'trousers', hair: 'mop', belt: 1, boots: 1, gloves: 1 }, [SKIN, MOP, '#5d7f95', '#33475a', '#2b2320', '#d8a62e', LIPS, '#efece2']] },
  kit: { name: 'Number nine', price: 90, look: [{ boy: true, top: 'tee', legs: 'shorts', hair: 'mop' }, [SKIN, MOP, '#1f8f86', '#f1ede2', '#d9502c', '#e8e4d8', LIPS, '#efece2']] },
  hoodie: { name: 'Harbour red', price: 340, look: [{ boy: true, top: 'hoodie', legs: 'shorts', hair: 'cap' }, [SKIN, MOP, '#b8322c', '#33475a', '#e9e5da', '#1f6f8f', LIPS, '#efece2']] },
  suit: { name: 'Charcoal suit', price: 780, look: [{ boy: true, top: 'suit', legs: 'trousers', hair: 'quiff' }, [SKIN, MOP, '#2b3038', '#2b3038', '#15110f', '#12857f', LIPS, '#efece2']] },
  storm: { name: 'Storm coat', price: 520, look: [{ boy: true, top: 'coat', legs: 'trousers', hair: 'beanie', boots: 1 }, [SKIN, MOP, '#12857f', '#22272d', '#2b2320', '#e8662e', LIPS, '#efece2']] },
};
const DRIVEBY = new Set(['pistol', 'smg']);

/** Kai Quill: movement, vehicles, fighting and everything that can happen to him. */
export class Player extends Actor {
  constructor() {
    super(...KAI, { hp: 100, ...BOY }); this.isPlayer = true; this.state = 'foot'; this.st = 0; this.inv = { fists: { clip: 0, ammo: 0 } }; this.weapon = 'fists'; this.lastWeapon = 'fists'; this.aiming = false; this.hip = 0; this.cool = 0; this.reloadT = 0; this.bloom = 0; this.target = V(); this.regen = 0; this.tag = { isPlayer: true, actor: this }; this.combo = 0; this.outfit = 'jacket'; this.quiet = 0; this.owned = new Set(['jacket']); this.lastVeh = null; this.human.ik = true; this.lock = null; this.enterCd = 0; this.wing = new Glider(this); this.out = 0; this.trip = null; this.feather = false; this.flip = null; this.sq = new THREE.Quaternion();
    bus.on('crash', (e) => { if (e.v === this.veh && e.v.kind === 'bike' && e.dv > ease(13, 8.5) && this.state === 'drive') this.eject(); if (e.v === this.veh && this.state === 'drive' && e.dv > 7) { this.hurt(Math.pow(e.dv - 7, 1.2) * 0.8 * (e.v.kind === 'bike' ? 1.6 : 1), null, 'crash'); } });
    bus.on('explosion', (e) => { if (!e.src || e.src !== this.veh) return; this.hurt(400, e.by, 'boom'); if (!this.dead && this.veh) { if (this.veh.above > 7) this.bail(); else this.eject(); } });
  }
  /** Change clothes. `trying` puts something on without owning it. */
  wear(id, trying = false) { const o = OUTFITS[id]; if (!o) return; const old = this.human, { x, y, z } = this.pos, yaw = old.yaw; this.outfit = id; if (!trying) this.owned.add(id); const keep = { state: old.state, hold: old.hold, sit: old.sit }; const H = new (old.constructor)(...o.look, BOY); G.scene.add(H.mesh); old.dispose(); this.human = H; this.pos = H.pos; H.pos.set(x, y, z); H.yaw = yaw; H.ik = true; H.state = keep.state; H.hold = keep.hold; H.sit = keep.sit; H.update(0.016); }

  get gun() { return GUNS[this.weapon]; }
  /** A firearm in hand where officers can see it. */
  get armedVisible() { return !!this.gun.hold && !this.gun.melee && !this.veh; }
  give(id, ammo = 0) { const g = GUNS[id], s = this.inv[id]; if (!s) this.inv[id] = { clip: g.clip || 0, ammo: Math.max(0, ammo - (g.clip || 0)) }; else s.ammo = Math.min(g.max || 0, s.ammo + ammo); bus.emit('gotWeapon', id); }
  has(id) { return !!this.inv[id]; }
  equip(id) { if (!this.inv[id] || id === this.weapon) return; if (this.veh && !DRIVEBY.has(id) && id !== 'fists') return; this.lastWeapon = this.weapon; this.weapon = id; this.reloadT = 0; this.cool = Math.max(this.cool, 0.22); this.human.hold = GUNS[id].hold || null; this.aiming = false; G.audio?.ui('equip'); }
  cycle(d) { const ids = Object.keys(GUNS).filter((k) => this.inv[k] && (!this.veh || DRIVEBY.has(k) || k === 'fists')), i = ids.indexOf(this.weapon); this.equip(ids[(i + d + ids.length) % ids.length]); }

  setState(s) { this.state = s; this.st = 0; }
  update(dt) {
    this.st += dt; this.cool -= dt; this.enterCd -= dt; this.bloom = damp(this.bloom, 0, 7, dt); this.quiet += dt; const H = this.human, I = G.input; if (this.st > 0.7 && this.state === 'foot') this.ghostCar = null;
    const full = ease(100, 50); if (!this.dead && this.hp < full && this.quiet > ease(3.5, 6)) this.hp = Math.min(full, this.hp + ease(16, 4) * dt);
    if (this.reloadT > 0 && (this.reloadT -= dt) <= 0) { const s = this.inv[this.weapon], g = this.gun, n = Math.min(g.clip - s.clip, s.ammo); s.clip += n; s.ammo -= n; }
    switch (this.state) {
      case 'foot': this.foot(dt, I); break; case 'enter': this.entering(dt, I); break; case 'drive': this.driving(dt, I); break; case 'exit': this.exiting(dt); break;
      case 'climb': this.climbing(dt); break; case 'glide': this.wing.step(dt, I); break; case 'ride': if (this.trip) this.trip.step(dt, I); else this.setState('foot'); break; case 'rag': this.lying(dt); break; case 'scene': this.scene(dt); break; case 'busted': H.play('handsup'); this.wx = this.wz = 0; this.motor(dt); break; case 'dead': if (this.veh) this.seat(this.veh); G.fx.dizzy(this); break;
    }
    H.lookYaw = damp(H.lookYaw, this.gaze != null && this.state === 'foot' ? clamp(angleDelta(H.yaw, this.gaze), -1.2, 1.2) : this.aiming || this.state !== 'foot' && this.state !== 'drive' ? 0 : clamp(angleDelta(H.yaw, G.cam.yaw), -1.05, 1.05) * (this.state === 'drive' ? 0.7 : smooth(3.2, 1.5, H.sp) * 0.65), 6, dt);
    I.sail = this.state === 'glide' || (this.state === 'ride' && !!this.trip?.steers); H.update(dt); if (this.seated || this.state === 'glide' || this.state === 'ride') { H.mesh.quaternion.copy(this.sq); H.mesh.updateMatrixWorld(true); } if (this.flip) this.tumble(dt);
  }

  /** Re-seat after the car has moved this frame, so driver and body never drift apart. */
  late() { this.wing.late(); if (this.state === 'ride') { this.trip?.late?.(); return; } if (!this.seated || !this.veh || this.state === 'exit') return; const H = this.human; this.seatPos(this.veh, this.pos, this.sq); H.mesh.quaternion.copy(this.sq); H.mesh.updateMatrixWorld(true); }

  /* ---------------------------------------------------------------- on foot */

  foot(dt, I) {
    const H = this.human, go = G.control !== false; let mx = go ? I.moveX : 0, my = go ? I.moveY : 0; const mag = Math.min(1, Math.hypot(mx, my)); if (mag > 1e-3) { const k = mag / Math.hypot(mx, my); mx *= k; my *= k; } const cy = G.cam.yaw, fx = Math.sin(cy), fz = Math.cos(cy);
    if (go && I.take('crouch') && this.grounded) this.sneak = !this.sneak; if (this.sneak && (I.down('sprint') || this.swim)) this.sneak = false; H.crouch = damp(H.crouch, this.sneak ? 1 : 0, 10, dt); H.squat = damp(H.squat, this.low ? 1 : 0, 10, dt);
    const armed = this.gun.hold && !this.gun.melee, canAim = armed && !this.swim && go && this.grounded; this.aiming = canAim && (I.down('aim') || this.hip > 0) && !(this.reloadT > 0 && this.hip > 0 && !I.down('aim')); this.zoomed = canAim && I.down('aim'); this.hip -= dt;
    const run = I.down('sprint') && !this.zoomed && mag > 0.2, top = this.swim ? (run ? 2.7 : 1.7) : this.zoomed ? (this.sneak ? 1.2 : 2.1) : this.sneak ? 1.7 : run ? 6.9 : G.slowWalk ? 1.6 : 3.9; this.accel = this.swim ? 5 : run ? 22 : 26; this.wx = (fx * my - fz * mx) * top; this.wz = (fz * my + fx * mx) * top;
    if (this.aiming) { this.face = cy; this.turnK = 16; } else if (this.fight > 0) { this.fight -= dt; this.turnK = 14; } else { this.face = null; this.turnK = this.swim ? 4 : run ? 8.5 : 12; }
    if (go && I.pressed('jump')) this.jump(); if (this.state !== 'foot') return;
    this.motor(dt); if (this.state !== 'foot') return; if (go && ease(true, false) && !this.grounded && !this.swim && this.vy < -8.5 && G.time - (this.shut || -9) > 0.9 && this.wing.above > 6.5 && !G.play?.springy(this) && this.wing.open()) return; this.aimAt(dt); this.fighting(dt, I, go);
    if (go && this.enterCd < 0 && I.take('enter')) this.tryEnter(); H.aim = this.aiming; H.hold = H.gesture === 'turn' ? null : this.gun.hold || null;
  }
  jump() {
    if (G.play?.springy(this)) return; if (this.tryClimb()) return; if (!this.grounded && !this.swim) { if (this.airT > 0.1 && this.wing.above > 3) this.wing.open(); return; } if (this.swim) return; const sp = Math.hypot(this.v.x, this.v.z); this.vy = 5.2; this.grounded = false; this.pos.y += 0.05; if (sp > 2) { this.v.x *= 1.06; this.v.z *= 1.06; } this.sneak = false; G.audio?.at('jump', this.pos, 0.4);
  }
  /** Pull up onto ledges, over fences, and out of the harbour. */
  tryClimb() {
    const P = this.pos, H = this.human, moving = Math.hypot(this.wx, this.wz) > 0.4, yw = moving ? Math.atan2(this.wx, this.wz) : H.yaw, dx = Math.sin(yw), dz = Math.cos(yw), max = this.swim ? 5.4 : 2.45, base = this.swim ? waveAt(P.x, P.z) - 1 : P.y; let bestTop = null, bc = null, bd = 9;
    queryColliders(P.x, P.z, 1.6, near); for (const o of near) {
      if (o.ghost || o.brk) continue; const lx0 = (P.x - o.x) * (o.cs ?? 1) - (P.z - o.z) * (o.sn ?? 0), lz0 = (P.x - o.x) * (o.sn ?? 0) + (P.z - o.z) * (o.cs ?? 1); let t; if (o.r) { const R = o.r, bq = (P.x - o.x) * dx + (P.z - o.z) * dz, cc = (P.x - o.x) ** 2 + (P.z - o.z) ** 2 - R * R, D = bq * bq - cc; if (D < 0) continue; t = -bq - Math.sqrt(D); } else { const vx = dx * o.cs - dz * o.sn, vz = dx * o.sn + dz * o.cs; let t0 = -9, t1 = 9; for (const [s, d, h] of [[lx0, vx, o.hx], [lz0, vz, o.hz]]) { if (Math.abs(d) < 1e-5) { if (Math.abs(s) > h) { t0 = 1; t1 = 0; } continue; } const u = (-h - s) / d, w = (h - s) / d; t0 = Math.max(t0, Math.min(u, w)); t1 = Math.min(t1, Math.max(u, w)); } if (t0 > t1) continue; t = t0; }
      if (t < -0.1 || t > 1.05 + Math.hypot(this.v.x, this.v.z) * 0.07) continue; const top = o.ya !== undefined ? topAt(o, 0) : o.y1; if (top - base < 0.5) continue; if (t < bd - 0.05 || (Math.abs(t - bd) < 0.05 && top > bestTop)) { bd = t; bestTop = top; bc = o; } }
    for (const o of G.fleet.list) { if (o.kind === 'heli' || Math.hypot(o.p.x - P.x, o.p.z - P.z) > o.spec.half[2] + 1.2) continue; const h = G.fleet.ray(P.x, P.y + 0.5, P.z, dx, 0, dz, 1.1); if (h && h.v === o && !bc) { const lz = (P.x + dx * h.t - o.p.x) * o.Z.x + (P.z + dz * h.t - o.p.z) * o.Z.z, lz2 = clamp(lz, -o.spec.half[2], o.spec.half[2]); bestTop = o.y + Math.max(carTop(o.spec, lz2 + 0.1), carTop(o.spec, lz2 - 0.1)); bd = h.t; bc = o; } }
    if (!bc || bestTop - base > max) return false; // ledge must have room to stand, or be thin enough to hop over
    let far = bd + 0.42, y = bestTop; const lx = P.x + dx * far, lz = P.z + dz * far, room = pushCircle(lx, lz, 0.26, y + 0.1, y + 1.5, 0.3); if (room.hit && Math.hypot(room.x - lx, room.z - lz) > 0.12) return false; const f = floorAt(lx, lz, y + 0.2, 0.2); if (bc.noStand || f < y - 0.3) { far = bd + 0.95; }
    this.cl = { x0: P.x, y0: P.y, z0: P.z, x1: P.x + dx * Math.max(0, bd - 0.3), z1: P.z + dz * Math.max(0, bd - 0.3), x2: P.x + dx * far, z2: P.z + dz * far, y1: y, dur: clamp(0.34 + (y - base) * 0.2, 0.42, 1.25), t: 0, yw }; this.setState('climb'); H.setState('climb', 0.12); H.climb = 0; this.v.set(0, 0, 0); this.vy = 0; this.swim = false; this.aiming = false; H.aim = false; G.audio?.at('grab', P, 0.5); return true;
  }
  climbing(dt) {
    const k = this.cl, H = this.human, P = this.pos; k.t += dt / k.dur; const t = clamp(k.t), up = smooth(0, 0.72, t), fw = smooth(0.55, 1, t); P.x = lerp(lerp(k.x0, k.x1, smooth(0, 0.3, t)), k.x2, fw); P.z = lerp(lerp(k.z0, k.z1, smooth(0, 0.3, t)), k.z2, fw); P.y = lerp(k.y0, k.y1 + 0.02, up); H.yaw += angleDelta(H.yaw, k.yw) * Math.min(1, 14 * dt); H.climb = t;
    if (t >= 1) { this.setState('foot'); H.setState('move', 0.18); this.grounded = true; this.v.set(Math.sin(k.yw) * 2, 0, Math.cos(k.yw) * 2); }
  }
  landed(v, water) { if (G.play?.bounce(this, v, water)) return; const down = this.feather; this.feather = false; if (water) return; if (down) v = Math.min(v, 9); if (v > 4) G.audio?.at('land', this.pos, clamp(v / 14)); const soft = ease(3, 0); if (v > 11 + soft) { this.hurt(Math.pow(v - 10 - soft, 1.75) * 2.1, null, 'fall'); if (!this.dead) { G.cam.shake(0.4); this.knock(this.v.x * 0.8, 0.5, this.v.z * 0.8, 1); } } }
  footstep(sp) { G.audio?.step(this.pos, sp, this.wetT > 0); }

  /** Where the crosshair lands, and how the arms and body follow it. */
  aimAt(dt) {
    const H = this.human; if (!this.aiming) { H.aimYaw = damp(H.aimYaw, 0, 8, dt); H.aimPitch = damp(H.aimPitch, 0, 8, dt); return; } if (this.zoomed) this.magnet(dt); this.findTarget(); this.chestPos(a); b.copy(this.target).sub(a); const L = b.length() || 1, want = Math.atan2(b.x, b.z);
    H.aimYaw = clamp(angleDelta(H.yaw, want), -0.9, 0.9); H.aimPitch = clamp(Math.asin(clamp(b.y / L, -1, 1)), -1.1, 1.1);
  }
  chestPos(o) { return this.veh ? this.human.joint(2, o).setY(this.human.joint(2, c).y + 0.12) : o.set(this.pos.x, this.pos.y + 1.42 - this.human.crouch * 0.3, this.pos.z); }
  findTarget() {
    const C = G.cam.cam.position, d = G.cam.dir; this.chestPos(a); const back = Math.max(0, b.copy(a).sub(C).dot(d) - 0.1), h = G.weapons.trace(C.x + d.x * back, C.y + d.y * back, C.z + d.z * back, d.x, d.y, d.z, 220, this); this.hover = h?.actor || null; this.target.copy(C).addScaledVector(d, back + (h ? h.t : 220));
  }
  /** On Easy the crosshair leans towards whoever is nearest to it. */
  magnet(dt) { if (!ease(true, false)) return; const f = G.weapons.assist(this, 70, 0.24); if (!f) return; const C = G.cam.cam.position; f.chest(a); a.sub(C); const k = 1 - Math.exp(-6 * dt); G.cam.yaw += angleDelta(G.cam.yaw, Math.atan2(a.x, a.z)) * k; G.cam.pitch += (Math.asin(clamp(a.y / (a.length() || 1), -1, 1)) - G.cam.pitch) * k; }
  /** Pull the camera onto the nearest threat. */
  snapAim() { const f = G.weapons.assist(this, 60, ease(1, 0.5)); if (f) { f.chest(a); this.chestPos(b); a.sub(b); G.cam.yaw = Math.atan2(a.x, a.z); G.cam.pitch = Math.asin(clamp(a.y / a.length(), -1, 1)); } }

  fighting(dt, I, go) {
    if (!go) return; const g = this.gun, H = this.human; for (let i = 1; i <= 8; i++) if (I.pressed('w' + i)) { const id = Object.keys(GUNS)[i - 1]; this.equip(id); } if (I.scroll && !G.wheelOpen) this.cycle(Math.sign(I.scroll)); if (I.pressed('aim') && (I.usingPad || I.usingTouch || ease(true, false))) this.snapAim();
    if (I.pressed('melee') || (g.melee && I.pressed('fire')) || (g.melee && I.down('fire') && this.cool < -0.05)) return this.punch(); if (g.melee) return; if (I.pressed('reload')) this.reload();
    const s = this.inv[this.weapon]; if (g.thrown) { if (I.pressed('fire') && this.cool <= 0 && s.clip > 0) { this.hip = 0.9; this.aiming = true; this.face = G.cam.yaw; this.findTarget(); H.punch = { t: 0, dur: 0.55, side: 1, kind: 'swing' }; this.cool = 0.8; G.weapons.throwCan(this, this.target); s.clip--; if (s.ammo > 0) { s.clip++; s.ammo--; } if (!s.clip) this.cycle(-1); } return; }
    const trig = g.auto ? I.down('fire') : I.pressed('fire'); if (I.down('fire') && !this.swim && this.grounded) this.hip = Math.max(this.hip, 0.75); if (!trig || this.cool > 0 || this.swim || !this.grounded) return;
    if (this.reloadT > 0) return; if (s.clip <= 0) { if (I.pressed('fire') || s.ammo > 0) this.reload(true); return; } if (!this.zoomed && Math.abs(angleDelta(H.yaw, G.cam.yaw)) > 0.7 && this.st > 0.1) { this.aiming = true; return; } this.shoot(g, s);
  }
  shoot(g, s) {
    this.aiming = true; this.findTarget(); this.aimAt(0.016); if (ease(true, false) && !this.hover) { const f = G.weapons.assist(this, 90, this.veh ? 0.3 : 0.16); if (f) f.chest(this.target); } const H = this.human; this.cool = g.rate; s.clip--; const mv = clamp(Math.hypot(this.v.x, this.v.z) / 6), sp = ease(0.6) * g.spread * (this.zoomed ? 1 : 1.9) * (1 + mv + (this.sneak ? -0.3 : 0)) + this.bloom * 0.03; G.weapons.fire(this, this.weapon, this.target, sp); H.recoil = 1; this.bloom = Math.min(1, this.bloom + g.kick * 9); G.cam.kick(g.kick, (Math.random() - 0.5) * g.kick * 0.8); G.cam.pitch += g.kick * 0.32; G.cam.shake(g.kick * 2.2); if (s.clip <= 0 && s.ammo > 0) this.reload();
  }
  reload(force) { const g = this.gun, s = this.inv[this.weapon]; if (!g.clip || g.thrown || this.reloadT > 0 || s.clip >= g.clip) return; if (s.ammo <= 0) { if (force) G.audio?.at('dry', this.pos, 0.5); return; } this.reloadT = g.reload; G.audio?.at('reload', this.pos, 0.6, g.reload); }
  punch() {
    if (this.cool > 0 || this.swim || !this.grounded) return; const H = this.human, iron = this.weapon === 'iron', foe = G.weapons.foeNear(this, iron ? 2.6 : 2.3); if (foe) { this.face = Math.atan2(foe.x - this.x, foe.z - this.z); this.fight = 0.5; const d = Math.hypot(foe.x - this.x, foe.z - this.z); if (d > 1) { this.v.x += (foe.x - this.x) / d * 2.4; this.v.z += (foe.z - this.z) / d * 2.4; } } this.combo = this.cool > -0.5 ? (this.combo + 1) % 3 : 0; const kick = !iron && this.combo === 2, dur = iron ? 0.55 : kick ? 0.6 : 0.38;
    H.aim = false; this.aiming = false; this.hip = 0; H.punch = { t: 0, dur, side: this.combo % 2 ? 0 : 1, kind: iron ? 'swing' : kick ? 'kick' : 'jab' }; this.cool = dur * 0.88; G.audio?.at('swing', this.pos, 0.35); G.weapons.melee(this, { dmg: iron ? 34 : kick ? 26 : 15, range: iron ? 1.75 : 1.45, delay: dur * (iron ? 0.48 : 0.36), knock: kick || iron ? 1 : 0, iron });
  }

  /* ---------------------------------------------------------------- vehicles */

  nearCar() { return this.veh ? null : G.fleet.nearest(this.x, this.z, 4.4, (o) => !o.dead && !o.noEnter && !o.towed && Math.abs(o.y - this.y) < (this.swim ? 2.5 : 2) && o.Y.y > 0.25); }
  /** On Easy, getting in also works from further off: he runs over to the vehicle the job is about, or to the nearest empty one in front of him, if the way there is clear and level. */
  farCar() {
    if (!G.settings.gentle || this.veh || this.swim) return null; const s = Math.sin(G.cam.yaw), c = Math.cos(G.cam.yaw), goals = new Set(); for (const m of G.story.job?.marks?.values() || []) if (m.ref) goals.add(m.ref);
    const way = (o) => { const dx = o.p.x - this.x, dz = o.p.z - this.z, D = Math.hypot(dx, dz), ux = dx / D, uz = dz / D, end = D - (o.kind === 'boat' || o.afloat ? 4 : o.spec.half[0] + 0.5); if (castRay(this.x, this.y + 0.45, this.z, ux, (o.y - this.y) / D, uz, end, true)) return false; let y = this.y; for (let t = 0.6; t < end; t += 0.6) { const f = floorAt(this.x + ux * t, this.z + uz * t, y + 0.6, 0.55); if (Math.abs(f - y) > 0.6) return false; y = f; } return true; };
    const seek = (max, fn) => G.fleet.nearest(this.x, this.z, max, (o) => !o.dead && !o.noEnter && !o.towed && !o.npc && !o.driver && o.speed < 0.6 && o.Y.y > 0.6 && Math.abs(o.y - this.y) < 2 && fn(o) && way(o)); return (goals.size && seek(26, (o) => goals.has(o))) || seek(14, (o) => { const dx = o.p.x - this.x, dz = o.p.z - this.z; return dx * s + dz * c > Math.hypot(dx, dz) * 0.5; });
  }
  tryEnter(car) {
    const v = car || this.nearCar() || this.farCar(); if (!v) return false; const w = v.spec, L = v.doorAt(1, a), R = v.doorAt(-1, b), dl = Math.hypot(L.x - this.x, L.z - this.z), dr = Math.hypot(R.x - this.x, R.z - this.z), blocked = (p) => { const k = pushCircle(p.x, p.z, 0.25, v.y, v.y + 1.5, 0.4); return k.hit && Math.hypot(k.x - p.x, k.z - p.z) > 0.25; }; let side = dl < dr ? 1 : -1; if (blocked(side > 0 ? L : R) && !blocked(side > 0 ? R : L)) side = -side; void w;
    this.goal = v; this.side = side; this.far = Math.max(0, Math.min(dl, dr) - 4) / 4; this.phase = 'go'; this.setState('enter'); this.sneak = false; this.aiming = false; this.human.aim = false; this.human.crouch = 0; this.ghostCar = null; v.wake(); return true;
  }
  entering(dt, I) {
    const v = this.goal, H = this.human, P = this.pos; if (!v || v.dead || v.gone) { this.leaveCar(); return; }
    if (this.phase === 'go') {
      v.doorAt(this.side, a); const dx = a.x - P.x, dz = a.z - P.z, d = Math.hypot(dx, dz), fast = v.speed > 3.5 && v.npc; this.wx = (dx / (d || 1)) * Math.min(5.4, d * 9 + 1); this.wz = (dz / (d || 1)) * Math.min(5.4, d * 9 + 1); this.face = null; if (this.swim) { this.wx *= 0.5; this.wz *= 0.5; } this.motor(dt); if (this.state !== 'enter') return;
      const wet = v.kind === 'boat' || v.afloat, near = d < 0.42 || (wet && d < (this.swim ? 2.2 : 0.9)) || (wet && !this.swim && d < 4 && floorAt(P.x + (dx / d) * 0.55, P.z + (dz / d) * 0.55, P.y + 0.3, 0.5) < P.y - 0.9) || (this.st > 1.1 && d < 1.1); if (near && !fast) { this.phase = 'in'; this.st = 0; const smash = !v.npc && v.locked && v.kind === 'car'; this.smash = smash ? 0.42 : 0; if (smash) { H.punch = { t: 0, dur: 0.5, side: this.side > 0 ? 1 : 0, kind: 'jab' }; } if (v.npc) { G.traffic?.eject(v, this.side, this); this.smash = 0.34; } this.from = P.clone(); this.hop = Math.max(0, Math.hypot(v.p.x - P.x, v.p.z - P.z) - v.spec.half[0] - 0.9); this.fromYaw = H.yaw; v.hand = true; v.throttle = 0; }
      else if (this.st > 2.6 + this.far || (this.st > 0.3 && Math.hypot(I.moveX, I.moveY) > 0.6) || (this.st > 0.2 && I.pressed('enter'))) this.setState('foot'); return;
    }
    if (this.smash > 0) { this.smash -= dt; H.yaw += angleDelta(H.yaw, v.yaw - this.side * Math.PI / 2) * Math.min(1, 16 * dt); this.wx = this.wz = 0; H.vx = H.vz = 0; if (this.smash <= 0 && v.locked && !v.npc) { v.locked = false; G.audio?.at('glass', P, 0.7); bus.emit('carBreakIn', v); } this.st = 0; return; }
    if (this.st < dt * 1.5) { H.setState('sit', 0.32); G.audio?.at('door', P, 0.5); } const k = clamp(this.st / ((v.kind === 'bike' ? 0.36 : 0.52) + this.hop * 0.07)), e = k * k * (3 - 2 * k); this.sitPose(v, dt); this.seatPos(v, b, q); H.vx = H.vz = 0; P.copy(this.from).lerp(b, e); P.y += Math.sin(e * Math.PI) * ((v.kind === 'bike' ? 0.22 : 0.05) + this.hop * 0.22); this.seated = true; this.sq ||= new THREE.Quaternion(); q.copy(this.sq.setFromAxisAngle(a.set(0, 1, 0), H.yaw)); this.seatPos(v, b, this.sq2 ||= new THREE.Quaternion()); this.sq.slerp(this.sq2, e);
    if (k >= 1) this.board(v);
  }
  /** Take the wheel. */
  board(v) {
    if (v.npc) G.traffic?.eject(v, this.side || 1, this); this.veh = v; v.driver = this.tag; v.npc = null; v.engineOn = true; v.hand = false; v.wake(); v.lightsOff = false; this.setState('drive'); this.human.setState('sit', 0.1); this.swim = false; this.hip = 0; this.lastVeh = v; this.sneak = false; this.human.crouch = 0; G.input.driving = true; if (!DRIVEBY.has(this.weapon)) { this.stow = this.weapon; if (this.inv.smg) this.weapon = 'smg'; else if (this.inv.pistol) this.weapon = 'pistol'; else this.weapon = 'fists'; this.human.hold = GUNS[this.weapon].hold || null; }
    if (!v.owned && !v.claimed) { v.claimed = true; if (v.role !== 'mission') G.stats.carsStolen++; bus.emit('stole', v); } bus.emit('entered', v); G.cam.free = 9; G.audio?.at('ignite', v.p, 0.7, v.spec.engine); this.seat(v);
  }
  seatPos(v, o, r) { const s = v.spec, w = s.wheelAt, M = G.fleet.matrixOf(v, m); if (v.kind === 'bike') o.set(0, 0.95 - 0.955, -0.24); else if (s.ski) o.set(0, -0.03, -0.3); else if (v.kind === 'heli') o.set(0.36, 0.4, 0.45); else o.set(w[0], w[1] - 0.36 - 0.955, w[2] - 0.5); o.applyMatrix4(M); r?.setFromRotationMatrix(M); return o; }
  sitPose(v, dt) { const H = this.human, ski = v.spec.ski, bike = v.kind === 'bike' || !!ski, p = v.spec.pose, s = (H.sit ||= {}); s.bike = bike; s.lean = p ? p.lean : ski ? 0.5 : bike ? 0.62 : -0.24; s.wheel = p ? p.wheel : ski ? [0, 0.1, 0.54] : bike ? [0, 0.05, 0.58] : v.kind === 'heli' ? [0, 0.16, 0.42] : [0, 0.33, 0.47]; s.steer = damp(s.steer || 0, bike ? v.sa * 0.9 : v.kind === 'plane' ? v.steer * 0.5 : v.kind === 'balloon' ? 0 : clamp(v.sa * 1.4, -1, 1), 12, dt || 0.016); s.feet = p ? p.feet : ski ? [-0.57, 0.12, 0.3] : bike ? [-0.57, 0.14, 0.17] : v.kind === 'boat' ? [-0.42, 0.42] : [-0.33, 0.56]; }
  seat(v, dt = 0.016) { const H = this.human; this.sitPose(v, dt); this.seated = true; this.seatPos(v, this.pos, this.sq ||= new THREE.Quaternion()); H.yaw = v.yaw; H.vx = H.vz = 0; }
  driving(dt, I) {
    const v = this.veh, go = G.control !== false; if (v.gone) { this.leaveCar(); return; }
    const st = go ? -I.moveX : 0, pad = go && I.usingPad, trig = pad ? I.pad.rt - I.pad.lt : 0, rise = go ? (I.down('jump') ? 1 : 0) - (I.down('sprint') || I.down('crouch') ? 1 : 0) : 0, th = !go ? 0 : pad && v.kind !== 'balloon' ? clamp(trig, -1, 1) : I.moveY;
    if (v.kind === 'heli') { v.pitchIn = go ? I.moveY : 0; v.steer = st; v.lift = clamp(rise + trig, -1, 1); v.throttle = 0; }
    else if (v.kind === 'balloon') { v.throttle = th; v.steer = st; v.lift = clamp(rise + trig, -1, 1); }
    else if (v.kind === 'plane') { v.throttle = th; v.steer = st; v.lift = clamp(rise + (pad ? I.pad.ly * (G.settings.invertY ? 1 : -1) : 0), -1, 1); v.hand = !go && v.onGround > 0; }
    else { v.throttle = th; v.steer = st; const sp = go && I.down('jump'); if (!sp) this.spun = false; else if (v.airT > 0.2) this.spun = true; v.trick = sp && v.airT > 0.08; v.hand = sp && !this.spun; v.airPitch = go ? (pad ? -I.pad.ly : I.moveY) : 0; if (!go) v.hand = true; } if (v.auto) v.auto(dt);
    const far = Math.max(Math.abs(v.p.x), Math.abs(v.p.z)); if (far > 1320) { const d = angleDelta(v.yaw, Math.atan2(-v.p.x, -v.p.z)); if (Math.abs(d) > 0.3) v.steer = clamp(d * 1.6, -1, 1); if (!this.edged) { this.edged = true; G.ui.toast('Nothing but sea out here. Turning you round.'); } } else if (far < 1240) this.edged = false;
    if (this.out > 0) { // on Easy the car stops before he gets out
      this.out -= dt; if (I.moveY > 0.3 || this.out <= 0) this.out = 0; else { v.throttle = v.fwd > 1 ? -1 : v.fwd < -1 ? 1 : 0; v.hand = v.speed < 9; if (v.speed < 5) { this.out = 0; this.leave(); return; } } }
    if (go) {
      if (v.spec.jingle) { if (I.pressed('use')) G.audio?.jingle(v); } else if (I.down('use')) { v.horn = 0.12; } if (I.pressed('lights')) { if (v.spec.siren) { v.siren = !v.siren; } else if (v.kind === 'plane') v.smoke = !v.smoke; else v.lightsOff = !v.lightsOff; G.audio?.ui('click'); } if (I.pressed('radio')) G.radio?.next(); if (I.pressed('camera')) { G.cam.vmode = (G.cam.vmode + 1) % 4; G.cam.cineT = 0; G.ui?.toast(['Camera: close', 'Camera: wide', v.flies ? 'Camera: cockpit' : 'Camera: bonnet', v.flies || !v.spec.wr ? 'Camera: bystander' : 'Camera: roadside'][G.cam.vmode]); } if (I.pressed('grab') && v.type === 'tow') { const had = v.tow, c2 = G.fleet.hook(v); G.audio?.at('hook', v.p, 0.8); if (!had && !c2) G.ui?.toast('Back up to a car to hitch it'); }
      if (this.enterCd < 0 && I.take('enter')) { this.leave(); return; }
    }
    const g = this.gun, can = DRIVEBY.has(this.weapon) && go && G.cam.vmode !== 2; this.zoomed = this.aiming = can && (I.down('aim') || this.hip > 0); this.hip -= dt; if (go) { for (let i = 1; i <= 8; i++) if (I.pressed('w' + i)) this.equip(Object.keys(GUNS)[i - 1]); if (I.scroll && !G.wheelOpen) this.cycle(Math.sign(I.scroll)); if (I.pressed('reload')) this.reload(); }
    const H = this.human; H.hold = g.hold || null; H.aim = this.aiming; if (this.aiming) { this.findTarget(); this.chestPos(a); b.copy(this.target).sub(a); H.aimYaw = clamp(angleDelta(v.yaw, Math.atan2(b.x, b.z)), -2.7, 2.7); H.aimPitch = clamp(Math.asin(clamp(b.y / (b.length() || 1), -1, 1)), -0.6, 0.9); }
    const s = this.inv[this.weapon]; if (can && I.down('fire')) { this.hip = 0.8; if ((g.auto || I.pressed('fire')) && this.cool <= 0 && !(this.reloadT > 0) && this.aiming) { if (s.clip > 0) this.shoot(g, s); else this.reload(true); } }
    this.seat(v, dt); const sp = v.speed; G.stats.distance += sp * dt; if (v.onGround) G.stats.topSpeed = Math.max(G.stats.topSpeed, sp); this.fallCheck(v);
    if (v.drowned > 2.4 && v.kind !== 'boat') this.leave(true); if (v.Y.y < -0.2 && v.speed < 2 && v.fire > 2) this.leave(true);
  }
  fallCheck(v) { if (v.kind === 'bike' && v.Y.y < 0.2 && v.age > 1) this.eject(); }
  leave(force) {
    const v = this.veh, sp = v.speed; if (v.above > 5 && !v.drowned) return this.bail(); if (sp > 6.5) { if (!force && v.onGround && ease(true, false)) { this.out = 4; return; } return this.eject(1); }
    let side = 1; const free = (s) => { v.doorAt(s, a); const k = pushCircle(a.x, a.z, 0.28, v.y + 0.2, v.y + 1.6, 0.4); return !(k.hit && Math.hypot(k.x - a.x, k.z - a.z) > 0.3); }; if (!free(1) && free(-1)) side = -1; v.doorAt(side, a); const k = pushCircle(a.x, a.z, 0.3, v.y + 0.2, v.y + 1.6, 0.4), wl = waveAt(k.x, k.z); let y = floorAt(k.x, k.z, v.y + 0.6, 0.6); if (y < wl - 1.2) y = wl - 1.1;
    this.from = this.pos.clone(); this.to = new THREE.Vector3(k.x, Math.max(y, v.y - 1.5), k.z); this.side = side; this.sq0 = this.sq.clone(); this.setState('exit'); v.hand = true; v.throttle = 0; v.steer = 0; v.lift = 0; v.pitchIn = 0; this.aiming = false; this.human.aim = false; G.audio?.at('door', v.p, 0.5); this.human.setState('move', 0.4); bus.emit('exiting', v);
  }
  exiting(dt) {
    const v = this.veh, k = clamp(this.st / 0.46), e = k * k * (3 - 2 * k), H = this.human; this.pos.copy(this.from).lerp(this.to, e); this.pos.y += Math.sin(e * Math.PI) * 0.06; const y = v.yaw - this.side * 0.9; q.setFromAxisAngle(a.set(0, 1, 0), y); this.sq.copy(this.sq0).slerp(q, e); H.vx = H.vz = 0;
    if (k >= 1) { H.yaw = y; this.leaveCar(); this.grounded = true; this.vy = 0; this.v.set(0, 0, 0); }
  }
  /** Let go of the vehicle without any animation. */
  leaveCar() { const v = this.veh; if (v) { v.driver = null; v.engineOn = v.kind === 'heli' ? false : false; v.throttle = v.steer = v.lift = v.pitchIn = 0; v.hand = v.kind !== 'boat' && !v.afloat; v.horn = 0; this.out = 0; v.parkT = G.time; this.ghostCar = v; bus.emit('exited', v); } this.veh = null; this.goal = null; this.seated = false; this.enterCd = 0.35; this.human.mesh.rotation.set(0, this.human.yaw, 0); this.setState('foot'); G.input.driving = false; this.human.setState('move', 0.2); this.human.sit = null; if (this.stow) { this.weapon = this.stow; this.stow = null; this.human.hold = this.gun.hold || null; } G.cam.first = false; }
  /** Step out in mid-air and let the glider do the rest. */
  bail() { const v = this.veh, { x, y, z } = v.v; v.doorAt(1, a); this.leaveCar(); this.pos.set(a.x, v.y + 0.2, a.z); this.human.update(0.001); this.v.set(x, 0, z); this.vy = Math.max(-3, y); this.grounded = false; this.airT = 0.3; this.wing.open(); this.wing.sp = clamp(Math.hypot(x, z), 5, 30); bus.emit('bailed', v); }
  /** Thrown or diving out at speed. */
  eject(dive) { const v = this.veh; if (!v) return; const vx = v.v.x, vy = v.v.y, vz = v.v.z, L = v.X, s = dive ? 1 : 0; if (dive) { v.doorAt(1, a); const k = pushCircle(a.x, a.z, 0.3, v.y + 0.2, v.y + 1.6, 0.4); this.leaveCar(); this.pos.set(k.x, v.y + 0.3, k.z); } else { this.leaveCar(); this.pos.y += 0.5; } this.human.update(0.001); this.knock(vx * 0.92 + L.x * 2.5 * s, Math.max(1.5, vy * 0.5 + 2), vz * 0.92 + L.z * 2.5 * s, 2); this.hurt(clamp((Math.hypot(vx, vz) - 7) * 1.5, 0, 70), null, 'fall'); if (!dive) G.cam.shake(0.6); bus.emit('bailed', v); }

  /* ---------------------------------------------------------------- rides and tricks */

  /** Get on something that carries him along: { pose, sit, steers, cam, heading, eye(out), step(dt, I), late(), off() }. */
  mount(t) {
    const H = this.human; if (this.state !== 'foot' || this.dead || H.rag) return false; this.trip = t; this.setState('ride'); this.aiming = false; this.sneak = false; this.hip = 0; this.flip = null; this.stagger = 0; this.swim = false; this.grounded = false; this.v.set(0, 0, 0); this.vy = 0; H.aim = false; H.gesture = null; H.punch = null; H.hold = null; H.crouch = 0; H.tuck = 0; H.vx = H.vz = 0; H.sit = t.sit || null; H.setState(t.pose || 'sit', 0.3); (this.sq ||= new THREE.Quaternion()).setFromAxisAngle(a.set(0, 1, 0), H.yaw); G.cam.free = 9; return true;
  }
  /** Let go of a ride and keep whatever speed it had. He always lands softly after one. */
  unmount(vx = 0, vy = 0, vz = 0, yaw = this.human.yaw) { const t = this.trip; if (!this.dismount()) return; const H = this.human; H.yaw = yaw; H.mesh.rotation.set(0, yaw, 0); this.v.set(vx, 0, vz); this.vy = vy; this.grounded = false; this.airT = 0.05; this.feather = true; H.setState('air', 0.2); t.done?.(); }
  dismount() { const t = this.trip; if (!t) return false; this.trip = null; this.human.sit = null; if (this.state === 'ride') this.setState('foot'); this.human.mesh.rotation.set(0, this.human.yaw, 0); this.human.setState('move', 0.2); t.off?.(); return true; }
  /** Turn head over heels `n` times in `dur` seconds, on top of whatever pose he is in. */
  somersault(n, dur) { this.flip = { t: 0, n, dur }; }
  tumble(dt) { const f = this.flip, H = this.human; f.t += dt / f.dur; if (f.t >= 1 || this.grounded || this.swim || H.rag || this.state !== 'foot') { this.flip = null; H.tuck = 0; return; } H.tuck = smooth(0, 0.2, f.t) * smooth(1, 0.8, f.t); H.bones[0].rotateX(f.n * Math.PI * 2 * smooth(0, 1, f.t)); H.mesh.updateMatrixWorld(true); }

  /* ---------------------------------------------------------------- harm */

  knocked() { this.dismount(); if (this.state === 'glide') this.wing.fold(true); this.aiming = false; this.human.aim = false; if (this.state === 'drive' || this.state === 'exit') this.leaveCar(); if (this.state !== 'dead') this.setState('rag'); this.sneak = false; this.seated = false; }
  lying(dt) { const H = this.human; if (H.settled && this.st > 0.9 && G.control !== false) { H.recover(0.95); this.place(this.pos.x, floorAt(this.pos.x, this.pos.z, this.pos.y + 0.4, 0.6), this.pos.z); this.swim = false; this.setState('foot'); this.stagger = 0.7; } else if (this.st > 1 && waveAt(this.pos.x, this.pos.z) > this.pos.y + 0.6 && floorAt(this.pos.x, this.pos.z, this.pos.y, 0) < waveAt(this.pos.x, this.pos.z) - 1.3) { H.recover(0.5); this.setState('foot'); this.swim = true; this.grounded = false; } void dt; }
  hurt(d, by, how, dx = 0, dz = 0) {
    if (this.dead || this.god || G.cutscene || d <= 0) return; d = ease(Math.min(55, d * 0.35), d); const soak = how === 'fall' ? 0 : Math.min(this.armour, d * 0.7); this.armour -= soak; this.hp -= d - soak; this.quiet = 0; bus.emit('playerHurt', { d, by, how, dx, dz }); if (this.state === 'foot' && how !== 'fall') this.human.hurt(clamp(d / 25, 0.3, 1)); if (this.hp <= 0) this.die(by, how, dx, dz);
  }
  die(by, how, dx, dz) { this.dismount(); this.hp = 0; this.dead = true; this.human.shut = true; this.human.speak = 0; this.state = 'dead'; this.st = 0; const v = this.veh; if (v && how === 'boom') { v.driver = null; this.leaveCar(); this.state = 'dead'; this.human.update(0.001); this.knock(v.v.x + (Math.random() - 0.5) * 5, 7, v.v.z + (Math.random() - 0.5) * 5, 3); } else if (!v) this.knock(this.v.x * 0.5 + dx * 3, 1.6, this.v.z * 0.5 + dz * 3, 1.2); else { v.throttle = 0; v.horn = 2.5; } this.state = 'dead'; bus.emit('playerDead', { by, how }); }
  revive(x, y, z, yaw) { this.dismount(); this.flip = null; this.feather = false; this.starT = undefined; if (this.veh) this.leaveCar(); const H = this.human; H.rag = null; H.gesture = null; H.state = 'x'; H.setState('move', 0.01); this.dead = false; H.shut = false; this.hp = 100; this.swim = false; this.seated = false; this.reloadT = 0; this.place(x, y, z, yaw); H.crouch = 0; H.mesh.rotation.set(0, yaw, 0); this.setState('foot'); this.stagger = 0; this.human.visible = true; H.update(0.016); }
  /** Back on his feet at once, whatever was happening to him: scenes start from here. */
  stand() { const H = this.human; this.dismount(); if (H.rag) { H.rag = null; H.state = 'x'; H.setState('move', 0.01); H.mesh.rotation.set(0, H.yaw, 0); this.v.set(0, 0, 0); this.vy = 0; } else if (this.state === 'climb' || this.state === 'enter') H.setState('move', 0.2); else if (this.state === 'glide') { this.wing.fold(true); H.setState('air', 0.2); } this.goal = null; this.seated = false; this.stagger = 0; H.gesture = null; H.punch = null; }
  arrest() { if (this.dead || this.state === 'busted') return; this.dismount(); if (this.veh) this.leaveCar(); if (this.state === 'glide') this.wing.fold(true); this.setState('busted'); this.aiming = false; this.human.aim = false; this.human.hold = null; bus.emit('busted'); }
  /** Scripted movement during cutscenes: walk to `mark`, otherwise stand. */
  scene(dt) { const k = this.mark; this.aiming = false; this.human.aim = false; if (k) { const dx = k[0] - this.x, dz = k[1] - this.z, d = Math.hypot(dx, dz); if (d > 0.25) { const s = Math.min(k[2] || 1.5, d * 3 + 0.3); this.wx = (dx / d) * s; this.wz = (dz / d) * s; this.face = null; } else { this.wx = this.wz = 0; this.mark = null; } } else this.wx = this.wz = 0; this.motor(dt); }
}
void RADIUS; void castRay;
