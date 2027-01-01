import * as THREE from 'three';
import { G, bus, ease } from '../core/ctx.js';
import { angleDelta, clamp, damp, pick, rand, smooth } from '../core/util.js';
import { U, Lite } from '../gfx/materials.js';
import { walk, signalFor } from '../world/roads.js';
import { clearLine, floorAt, pushCircle } from '../world/colliders.js';
import { waveAt } from '../gfx/water.js';
import { Actor } from '../entities/actor.js';
import { GUNS } from './guns.js';
import { civilian, COP, WORKER } from './looks.js';
import { BARKS } from './barks.js';

const a = new THREE.Vector3(), b = new THREE.Vector3(), m = new THREE.Matrix4(), sph = new THREE.Sphere(), ZERO = new THREE.Vector3();
const TOUGH = { civ: 55, worker: 75, gang: 95, cop: 115, riot: 210, guard: 120, friend: 260, story: 300 };

export class Ped extends Actor {
  constructor(look, x, y, z, yaw, o = {}) {
    super(look[0], look[1], { hp: o.hp ?? TOUGH[o.role] ?? 60, scale: o.scale ?? rand(0.96, 1.04) }); this.look = look; this.role = o.role || 'civ'; this.cop = !!o.cop; this.keep = !!o.keep; this.hostile = !!o.hostile; this.name = o.name || null; this.weapon = o.weapon || 'fists'; this.human.hold = GUNS[this.weapon].hold || null; this.skill = o.skill ?? 1; this.place(x, y, z, yaw); this.mode = o.mode || 'idle'; this.mt = 0; this.pace = rand(1.15, 1.65); this.side = rand(-1.1, 1.1); this.node = null; this.to = null; this.cool = 0; this.t = Math.random() * 9; this.lod = 0; this.see = false; this.seeT = 0; this.lastX = x; this.lastZ = z; this.burst = 0; this.strafe = 0; this.strafeT = 0; this.stuckT = 0; this.detour = 0; this.accel = 14; this.cash = Math.round(rand(8, 65)); this.foe = null; this.wander = o.wander; this.home = [x, z]; this.speechT = 0; this.alertT = 0; this.path = null; this.chest0 = new THREE.Vector3();
  }
  set(mode) { if (this.mode === mode) return; const H = this.human; if (this.mode === 'cower') H.setState('move', 0.3); if (this.mode === 'hands') H.gesture = null; this.mode = mode; this.mt = 0; if (mode === 'cower') H.setState('cower', 0.25); if (mode !== 'fight') { H.aim = false; } if (mode === 'hands') H.play('handsup'); if (mode === 'flee' || mode === 'fight') H.gesture = null; }
  get armed() { return !!GUNS[this.weapon].hold && !GUNS[this.weapon].melee; }

  /* ---------------------------------------------------------------- reactions */

  scare(x, z, secs = 9) { if (this.dead || this.brave || this.human.rag && (this.after = 'flee', this.fx = x, this.fz = z, true)) return; this.fx = x; this.fz = z; this.fleeT = secs; if (this.mode !== 'cower' || Math.random() < 0.3) this.set(Math.random() < 0.13 && Math.hypot(this.x - x, this.z - z) > 6 ? 'cower' : 'flee'); }
  aggro(foe) { if (this.dead) return; this.foe = foe; this.hostile = foe?.isPlayer; if (this.human.rag) this.after = 'fight'; else this.set('fight'); }
  hurt(d, by, how, dx = 0, dz = 0) {
    if (this.dead || this.god || (this.role === 'friend' && by?.isPlayer)) return; if (this.role === 'riot' && how === 'gun') d *= 0.6; if (by?.isPlayer && this.role !== 'civ' && this.role !== 'worker') d *= ease(1.7); this.hp -= d; this.human.hurt(clamp(d / 30, 0.4, 1)); this.alertT = 6; if (by && by !== this) this.lastBy = by; bus.emit('pedHurt', { p: this, by, how, d }); if (this.hp <= 0) return this.die(by, how, dx, dz);
    if (this.role === 'civ' || this.role === 'worker') { if (how === 'melee' && by && (this.foe === by || Math.random() < 0.35)) { this.aggro(by); this.say('fight'); } else if (by || how === 'car') { this.scare(by?.x ?? this.x - dx, by?.z ?? this.z - dz, 12); if (how === 'melee') this.say('hit'); } } else if (by && !this.foe && this.role !== 'friend' && this.role !== 'story') this.aggro(by);
  }
  die(by, how, dx = 0, dz = 0) {
    this.dead = true; this.hp = 0; this.deadT = 0; this.human.aim = false; this.human.shut = true; this.human.speak = 0; if (this.veh) this.unride(); if (!this.human.rag) this.knock(this.v.x * 0.6 + dx * (how === 'gun' ? 2.4 : 3.2), how === 'gun' ? 0.9 : 1.6, this.v.z * 0.6 + dz * (how === 'gun' ? 2.4 : 3.2), 1.4); if (by?.isPlayer) G.stats.kills++; bus.emit('pedDead', { p: this, by, how });
    if (this.armed) G.pickups?.drop('gun', this.x, this.y, this.z, { id: this.weapon, ammo: Math.ceil((GUNS[this.weapon].clip || 6) * rand(0.6, 1.4)) }); else if (Math.random() < 0.65) G.pickups?.drop('cash', this.x, this.y, this.z, { n: this.cash });
  }
  /** Patrol cars shove their own officers aside instead of flattening them. */
  struck(o, close, mx, mz, vel) { if (this.cop && o.type === 'police' && !o.driver?.isPlayer) { this.v.x += mx * 3; this.v.z += mz * 3; o.v.multiplyScalar(0.8); return; } super.struck(o, close, mx, mz, vel); }
  knocked() { this.human.aim = false; this.human.gesture = null; if (this.mode === 'cower') this.mode = 'idle'; this.down = 0; }
  say(k) { if (this.speechT > G.time || this.dead) return; this.speechT = G.time + 3; G.peds.shout(this, k); }

  /* ---------------------------------------------------------------- frame */

  update(dt) {
    const H = this.human, cam = G.camera.position, d = Math.hypot(this.x - cam.x, this.z - cam.z); this.camD = d; this.t += dt; this.mt += dt; this.cool -= dt; sph.center.set(this.x, this.y + 1, this.z); sph.radius = 1.6; this.seen = d < 160 && (d < 12 || G.fleet.frustum.intersectsSphere(sph)); H.visible = Lite.on ? d < 100 && (this.seen || d < 26) : d < 135; H.mesh.castShadow = !Lite.on || d < 26;
    if (this.veh) { this.riding(dt); return; }
    if (H.rag) { this.down += dt; if (this.dead) { this.deadT += dt; if (d < 42) G.fx.dizzy(this); if (this.deadT > 7 && H.settled && !this.keep && !(this.cop && G.police.heat)) this.comeRound(); } else if (H.settled && this.down > 1.5) this.rise(); else if (this.down > 1.2 && waveAt(this.x, this.z) > this.y + 0.7) this.rise(); if (d < 90) H.update(dt); return; }
    this.think(dt); const calm = (this.mode === 'walk' || this.mode === 'idle') && !this.foe; this.far = calm && d > 48;
    if (this.far) { // cheap motion for distant strollers
      const P = this.pos, v = this.v; v.x += (this.wx - v.x) * Math.min(1, 8 * dt); v.z += (this.wz - v.z) * Math.min(1, 8 * dt); P.x += v.x * dt; P.z += v.z * dt; if ((this.lod++ & 7) === 0) P.y = floorAt(P.x, P.z, P.y + 0.3, 0.5); const sp = Math.hypot(v.x, v.z); if (sp > 0.2) H.yaw += angleDelta(H.yaw, Math.atan2(v.x, v.z)) * Math.min(1, 8 * dt); else if (this.face !== null) H.yaw += angleDelta(H.yaw, this.face) * Math.min(1, 6 * dt); H.vx = 0; H.vz = sp; this.grounded = true;
    } else this.motor(dt);
    this.acc = (this.acc || 0) + dt; const every = d < 32 ? 1 : d < 62 ? 2 : 4; if (!this.seen ? (G.frame + this.idn) % 12 === 0 : (G.frame + this.idn) % every === 0) { H.ik = d < 14; H.update(Math.min(0.1, this.acc)); this.acc = 0; }
  }
  /** Nobody in Port Cinder stays down. They see stars for a while, then get up and go home. */
  comeRound() { this.dead = false; this.starT = undefined; this.hp = this.maxHp; this.deadT = 0; this.human.shut = false; this.hostile = false; this.foe = null; this.weapon = 'fists'; this.human.hold = null; this.robbed = true; this.cash = 0; this.fx = G.player.x; this.fz = G.player.z; this.after = 'flee'; this.rise(); }
  rise() { const H = this.human; H.recover(rand(0.9, 1.3)); const f = floorAt(this.x, this.z, this.y + 0.5, 0.7), wl = waveAt(this.x, this.z); this.place(this.x, Math.max(f, wl - 1.1), this.z); this.stagger = 0.8; const k = this.after; this.after = null; if (k === 'fight' && this.foe) this.set('fight'); else if (k === 'flee' || this.role === 'civ' || this.role === 'worker') { this.fx = this.fx ?? this.foe?.x ?? this.x; this.fz = this.fz ?? this.foe?.z ?? this.z + 1; this.fleeT = 11; this.set('flee'); } }

  go(x, z, sp) {
    const dx = x - this.x, dz = z - this.z, D = Math.hypot(dx, dz) || 1; let ux = dx / D, uz = dz / D; // slip round corners when pressed against a wall
    if (this.detour > 0) { this.detour -= G.dt; const c = this.dc, s = this.ds; [ux, uz] = [ux * c - uz * s, ux * s + uz * c]; } else if (D > 1 && Math.hypot(this.v.x, this.v.z) < sp * 0.3) { this.stuckT += G.dt; if (this.stuckT > 0.45) { this.stuckT = 0; this.detour = rand(0.5, 1.3); this.flipS = -(this.flipS || (Math.random() < 0.5 ? 1 : -1)); const an = this.flipS * rand(1.1, 1.9); this.dc = Math.cos(an); this.ds = Math.sin(an); } } else this.stuckT = 0;
    const k = Math.min(1, D / 0.6) * sp; this.wx = ux * k; this.wz = uz * k; return D;
  }
  stop() { this.wx = this.wz = 0; }
  look0(x, z) { this.face = Math.atan2(x - this.x, z - this.z); }

  think(dt) {
    const P = G.player; if (this.mode !== 'fight' && this.mode !== 'arrest') this.face = null; this.turnK = 9;
    switch (this.mode) {
      case 'walk': this.stroll(dt); break;
      case 'idle': this.stop(); if (this.pal && !this.pal.gone && this.pal.mode === 'idle') { this.look0(this.pal.x, this.pal.z); if (!this.human.gesture && Math.random() < dt * 0.5) this.human.play('talk', rand(1.5, 3.5)); if (Math.random() < dt * 0.05 && this.camD < 13) this.say('idle'); } if (this.role === 'civ' && !this.keep && this.mt > (this.idleT ?? 8)) { this.pal = null; this.human.gesture = null; this.set('walk'); } if (this.facing !== undefined) this.face = this.facing; if (this.wander && this.mt > 6) { this.mt = rand(0, 3); const an = Math.random() * 6.28, r = Math.random() * this.wander; this.path = [[this.home[0] + Math.cos(an) * r, this.home[1] + Math.sin(an) * r, 1.4]]; this.set('path'); } if (this.watch) { const D = Math.hypot(P.x - this.x, P.z - this.z); if (D < this.watch) this.look0(P.x, P.z); } break;
      case 'path': { const q = this.path?.[0]; if (!q) { this.path = null; this.set('idle'); this.onArrive?.(this); break; } const D = this.go(q[0], q[1], q[2] || 1.5); if (D < 0.5) this.path.shift(); break; }
      case 'flee': { this.fleeT -= dt; const dx = this.x - this.fx, dz = this.z - this.fz, D = Math.hypot(dx, dz) || 1; if (this.fleeT < 0 || D > 75) { this.set(this.keep ? 'idle' : 'walk'); this.node = null; break; } if (this.to2 && Math.hypot(this.to2[0] - this.x, this.to2[1] - this.z) < 1.4) this.to2 = null; if (!this.to2) { let best = null, bs = -1e9; for (let i = 0; i < 6; i++) { const an = Math.atan2(dx, dz) + rand(-1, 1), L = rand(9, 17), x = this.x + Math.sin(an) * L, z = this.z + Math.cos(an) * L, s = (clearLine(this.x, this.y + 0.9, this.z, x, this.y + 0.9, z) ? 12 : 0) + Math.hypot(x - this.fx, z - this.fz) - (heightBad(x, z) ? 30 : 0); if (s > bs) { bs = s; best = [x, z]; } } this.to2 = best; } this.accel = 18; this.go(this.to2[0], this.to2[1], 5.2 + this.pace * 0.5); if (this.wall) { this.wt = (this.wt || 0) + dt; if (this.wt > 0.5) { this.to2 = null; this.wt = 0; } } break; }
      case 'cower': this.stop(); if (this.mt > (this.cowT ||= rand(5, 9))) { this.cowT = 0; this.fleeT = 6; this.fx ??= P.x; this.fz ??= P.z; this.set('flee'); } break;
      case 'hands': this.stop(); this.look0(P.x, P.z); if (this.mt > 1 && !this.robbed && this.role === 'civ') { this.robbed = true; this.say('surrender'); G.pickups?.drop('cash', this.x + Math.sin(this.yaw) * 0.8, this.y, this.z + Math.cos(this.yaw) * 0.8, { n: this.cash }); this.cash = 0; bus.emit('crime', { kind: 'mug', x: this.x, z: this.z, sev: 1 }); } if (P.hover !== this && this.mt > 2.2) this.scare(P.x, P.z, 10); break;
      case 'fight': this.fight(dt); break; case 'arrest': this.arrest(dt); break; case 'follow': this.follow(dt); break; case 'board': this.boarding(dt); break;
      case 'dodge': this.wx = this.dx * 4.6; this.wz = this.dz * 4.6; this.accel = 40; if (this.mt > 0.42) { this.accel = 14; this.set('walk'); } break;
      case 'dummy': this.stop(); break;
    }
    if (this.role === 'civ' && (this.mode === 'walk' || this.mode === 'idle') && this.camD < 40) this.notice(dt);
  }
  /** Bystanders watch for speeding cars and drawn guns. */
  notice(dt) {
    const P = G.player; if (P.aiming && P.hover === this && !P.dead && Math.hypot(P.x - this.x, P.z - this.z) < 13) { if (Math.random() < 0.72) { this.set('hands'); return; } this.scare(P.x, P.z, 11); this.say('gun'); return; }
    if ((this.nt = (this.nt || 0) - dt) > 0) return; this.nt = 0.1; for (const v of G.fleet.list) { if (v.asleep || v.speed < 6) continue; const dx = this.x - v.p.x, dz = this.z - v.p.z, D2 = dx * dx + dz * dz; if (D2 > 400) continue; const sp = v.speed, ux = v.v.x / sp, uz = v.v.z / sp, al = dx * ux + dz * uz; if (al < 0 || al > sp * 0.85 + 2) continue; const lat = dx * uz - dz * ux; if (Math.abs(lat) > v.spec.half[0] + 0.75) continue; const s = Math.sign(lat) || 1; this.dx = uz * s; this.dz = -ux * s; this.set('dodge'); if (v.driver?.isPlayer) this.say('near'); return; }
  }
  stroll(dt) {
    if (!this.to) { let n = this.node, bd = 1e9; if (!n) for (const w of walk) { const D = Math.hypot(w.x - this.x, w.z - this.z); if (D < bd) { bd = D; n = w; } } if (!n || bd > 60 && bd < 1e9) { this.stop(); return; } this.to = n; this.crossing = null; }
    const t = this.to, f = this.from, dx = f ? t.x - f.x : 0, dz = f ? t.z - f.z : 0, L = Math.hypot(dx, dz) || 1, ox = (-dz / L) * this.side, oz = (dx / L) * this.side, tx = t.x + ox, tz = t.z + oz; let sp = this.pace * (U.uRain.value > 0.4 ? 1.7 : 1);
    if (this.crossing && !this.onRoad) { const { n, axis } = this.crossing, ok = n.signal ? signalFor(n, axis) === 2 && signalFor(n, axis === 'x' ? 'z' : 'x') === 0 : !G.fleet.list.some((v) => v.speed > 2 && Math.hypot(v.p.x - (this.x + tx) / 2, v.p.z - (this.z + tz) / 2) < 16); if (!ok) { this.stop(); this.look0(tx, tz); this.waitT = (this.waitT || 0) + dt; if (this.waitT > 24) { this.crossing = null; this.pickNext(f || t); } return; } this.onRoad = true; this.waitT = 0; } if (this.onRoad) sp *= 1.35;
    let D = this.go(tx, tz, sp); if (this.camD < 45) for (const p of G.peds.near(this.x, this.z, 1.5)) { if (p === this || p.dead) continue; const ex = this.x - p.x, ez = this.z - p.z, e = Math.hypot(ex, ez) || 0.1; if (e < 1.15) { const k = (1.15 - e) * 1.6; this.wx += (ex / e) * k + (-ez / e) * k * 0.7; this.wz += (ez / e) * k + (ex / e) * k * 0.7; if (p.isPlayer && e < 0.68 && p.v.lengthSq() > 4) { this.say('bump'); } } }
    if (D < 0.9) { this.from = t; this.onRoad = false; if (this.camD > 12 && Math.random() < 0.1 && !this.crossing) { this.idleT = rand(4, 12); this.set('idle'); const r = Math.random(); if (r < 0.4) this.human.play('phone', this.idleT); else if (r < 0.7) this.human.play('text', this.idleT); this.to = null; this.node = t; this.pickNext(t); return; } this.pickNext(t); }
  }
  pickNext(t) { const o = t.links.filter((l) => l.to !== this.prev); const l = o.length ? pick(o) : t.links[0]; if (!l) { this.to = null; return; } this.prev = t; this.from = t; this.to = l.to; this.crossing = l.cross; this.onRoad = false; }

  /* ---------------------------------------------------------------- fighting */

  look1(f, dt) { this.seeT -= dt; if (this.seeT <= 0) { this.seeT = 0.18 + Math.random() * 0.14; f.chest(a); this.see = Math.hypot(a.x - this.x, a.z - this.z) < 95 && clearLine(this.x, this.y + 1.45 - this.human.crouch * 0.4, this.z, a.x, a.y + 0.1, a.z); if (this.see) { this.lastX = f.x; this.lastZ = f.z; this.blind = 0; } } if (!this.see) this.blind = (this.blind || 0) + dt; return this.see; }
  fight(dt) {
    const f = this.foe, H = this.human, g = GUNS[this.weapon]; if (!f || f.dead || f.gone) { this.foe = null; this.hostile = false; H.aim = false; H.crouch = 0; this.set(this.cop || this.keep ? 'idle' : 'walk'); return; } const see = this.look1(f, dt), dx = f.x - this.x, dz = f.z - this.z, D = Math.hypot(dx, dz); this.turnK = 12; this.accel = 20;
    if (this.armed) {
      const [lo, hi] = this.weapon === 'shotgun' ? [4, 10] : this.weapon === 'rifle' ? [10, 30] : [6, 19]; this.strafeT -= dt; if (this.strafeT < 0) { this.strafeT = rand(0.9, 2.6); const r = Math.random(); this.strafe = r < 0.3 ? 0 : r < 0.65 ? 1 : -1; this.duck = this.strafe === 0 && Math.random() < 0.55; } H.crouch = damp(H.crouch, this.duck && see ? 1 : 0, 9, dt);
      if (!see) { H.aim = this.blind < 1.6; this.face = this.blind < 1.6 ? Math.atan2(this.lastX - this.x, this.lastZ - this.z) : null; if (this.blind > 0.7 && !this.holdPos) { const q = this.blind > 7 ? [f.x, f.z] : [this.lastX, this.lastZ]; if (this.go(q[0], q[1], 4.7) < 1.5) this.blind = 8; } else this.stop(); }
      else { const ux = dx / D, uz = dz / D; let fx = 0, fz = 0; if (!this.holdPos) { if (D > hi) { fx = ux * 4.6; fz = uz * 4.6; } else if (D < lo) { fx = -ux * 2.4; fz = -uz * 2.4; } else { fx = -uz * this.strafe * 1.9; fz = ux * this.strafe * 1.9; } } this.wx = fx; this.wz = fz; const run = D > hi + 8; H.aim = !run; this.face = run ? null : Math.atan2(dx, dz); if (!run) this.shootAt(f, g, D, dt); }
    } else {
      H.crouch = 0; if (f.veh) { if (D > 3) this.go(f.x, f.z, 5.4); else { this.stop(); this.look0(f.x, f.z); if (this.cool < 0 && f.veh.speed < 3) { this.cool = 1.4; H.punch = { t: 0, dur: 0.5, side: 1, kind: this.weapon === 'iron' ? 'swing' : 'kick' }; f.veh.hurt(14, this, 'melee'); G.audio?.at('thud', this.pos, 0.6); } } return; }
      if (D > 1.2) { this.go(f.x, f.z, 5.3); this.face = Math.atan2(dx, dz); } else { this.stop(); this.face = Math.atan2(dx, dz); if (this.cool < 0 && !f.human.rag && this.stagger <= 0) { const iron = this.weapon === 'iron', dur = iron ? 0.6 : 0.42; this.cool = rand(0.7, 1.5); H.punch = { t: 0, dur, side: Math.random() < 0.5 ? 0 : 1, kind: iron ? 'swing' : Math.random() < 0.2 ? 'kick' : 'jab' }; G.weapons.melee(this, { dmg: iron ? 17 : 8, range: 1.5, delay: dur * 0.4, knock: iron && Math.random() < 0.3, iron }); } }
      if (this.role === 'civ' && (D > 28 || this.mt > 24)) { this.foe = null; this.hostile = false; this.set('walk'); }
    }
  }
  /** Bursts with human error: worse at range, against movement, and on the first shot. */
  shootAt(f, g, D, dt) {
    const H = this.human; f.chest(a); this.chestPos(b); a.sub(b); const w = Math.atan2(a.x, a.z); H.aimYaw = clamp(angleDelta(H.yaw, w), -0.9, 0.9); H.aimPitch = clamp(Math.asin(clamp(a.y / (a.length() || 1), -1, 1)), -1, 1); if (this.hold2 > 0) { this.hold2 -= dt; return; } if (H.aimW < 0.85 || this.cool > 0 || Math.abs(angleDelta(H.yaw, w)) > 0.5 || G.noFire) return;
    if (this.burst <= 0) { this.burst = g.auto ? Math.ceil(rand(3, 8)) : Math.ceil(rand(1, 4)); this.hold2 = rand(0.35, 1.2) / this.skill; return; } this.burst--; this.cool = g.rate * (g.auto ? 1.35 : rand(1.7, 2.6)); if (this.burst <= 0) this.hold2 = rand(0.7, 1.9) / this.skill; const sp = (0.028 + 0.0012 * D + 0.0052 * Math.min(14, Math.hypot(f.v.x, f.v.z) + (f.veh ? f.veh.speed * 0.6 : 0))) / this.skill; f.chest(this.chest0); G.weapons.fire(this, this.weapon, this.chest0, sp); H.recoil = 1;
  }
  chestPos(o) { return o.set(this.pos.x, this.pos.y + 1.42 - this.human.crouch * 0.3, this.pos.z); }
  /** Officers close in and cuff rather than shoot. */
  arrest(dt) {
    const f = this.foe, H = this.human; if (!f || f.dead) { this.set('idle'); return; } const see = this.look1(f, dt), dx = f.x - this.x, dz = f.z - this.z, D = Math.hypot(dx, dz); this.accel = 22; H.crouch = 0; H.aim = see && D < 12 && this.armed; if (H.aim) { this.chestPos(b); f.chest(a).sub(b); H.aimPitch = clamp(a.y / (a.length() || 1), -0.8, 0.8); H.aimYaw = 0; } const near = f.veh ? 2.7 : 1.5; if (D > near) { this.go(f.x, f.z, D > 7 ? 6.2 : 5); this.face = D < 12 ? Math.atan2(dx, dz) : null; } else { this.stop(); this.face = Math.atan2(dx, dz); } if (D < 14 && Math.random() < dt * 0.3) this.say('cop'); this.close = D < near + 0.5 && see;
  }

  /* ---------------------------------------------------------------- companions and passengers */

  follow(dt) {
    const P = G.player, D = Math.hypot(P.x - this.x, P.z - this.z); if (P.veh && P.state === 'drive' && P.veh.spec.seats > 1 && !P.veh.shotgun) { this.set('board'); this.bv = P.veh; P.veh.shotgun = this; return; } const foe = G.peds.list.find((p) => p.hostile && !p.dead && Math.hypot(p.x - this.x, p.z - this.z) < 28); if (foe && this.armed) { if (this.look1(foe, dt)) { this.face = Math.atan2(foe.x - this.x, foe.z - this.z); this.human.aim = true; this.stop(); this.shootAt(foe, GUNS[this.weapon], Math.hypot(foe.x - this.x, foe.z - this.z), dt); if (D < 16) return; } } else this.human.aim = false;
    if (D > 3.4) this.go(P.x, P.z, D > 9 ? 6.8 : clamp(Math.hypot(P.v.x, P.v.z) + 0.8, 1.6, 6.4)); else { this.stop(); if (D < 3) this.look0(P.x, P.z); } if (D > 60 && !this.seen) { const an = G.cam.yaw; this.place(P.x - Math.sin(an) * 4, floorAt(P.x - Math.sin(an) * 4, P.z - Math.cos(an) * 4, P.y + 0.5, 0.6), P.z - Math.cos(an) * 4); }
  }
  boarding(dt) { const v = this.bv; if (!v || v.gone || v.dead || v.driver !== G.player.tag) { if (v?.shotgun === this) v.shotgun = null; this.set('follow'); return; } v.doorAt(-1, a); const D = this.go(a.x, a.z, 5.5); if (D < 0.7 || this.mt > 3.5) { this.rideIn(v, -1); } void dt; }
  /** Sit in a vehicle. seat -1 is the front passenger, 1 the driver, 2 and 3 the back. */
  rideIn(v, seat = -1) { this.veh = v; this.seat = seat; this.sf = this.pos.clone(); this.st = 0; this.human.aim = false; this.human.setState('sit', 0.3); this.human.sit = { lean: -0.22, feet: [-0.33, 0.56] }; this.sq = new THREE.Quaternion(); if (seat === -1) v.shotgun = this; if (seat === 1) v.npc = { actor: this }; bus.emit('rides', { p: this, v }); }
  unride(side) { const v = this.veh; if (!v) return; if (v.shotgun === this) v.shotgun = null; if (v.npc?.actor === this) v.npc = null; const s = side ?? (this.seat === 1 ? 1 : -1); v.doorAt(s, a); const c = pushCircle(a.x, a.z, 0.3, v.y + 0.2, v.y + 1.6, 0.4); this.veh = null; this.sq = null; this.human.mesh.rotation.set(0, v.yaw - s * 1.2, 0); this.place(c.x, Math.max(floorAt(c.x, c.z, v.y + 0.7, 0.6), waveAt(c.x, c.z) - 1.1), c.z, v.yaw - s * 1.2); this.human.setState('move', 0.3); this.human.sit = null; this.ghostCar = v; setTimeout(() => { if (this.ghostCar === v) this.ghostCar = null; }, 800); }
  riding(dt) {
    const v = this.veh, H = this.human; if (v.gone) { this.veh = null; this.gone = true; return; } if (v.dead) { this.unride(); this.hurt(999, v.last?.by, 'boom'); return; } this.st += dt; if (this.role === 'friend' && !this.stay && v === G.player.lastVeh && !v.driver && G.player.state === 'foot') { this.unride(); this.set('follow'); return; }
    if (this.gunner && this.armed) { const f = this.foe; if (f && !f.dead && this.look1(f, dt)) { const D = Math.hypot(f.x - this.x, f.z - this.z); if (D < 45) { H.aim = true; f.chest(a); a.sub(H.joint(2, b)); H.aimYaw = clamp(angleDelta(v.yaw, Math.atan2(a.x, a.z)), -2.6, 2.6); H.aimPitch = clamp(a.y / a.length(), -0.5, 0.6); this.cool -= 0; if (H.aimW > 0.8 && this.cool < 0) { const g = GUNS[this.weapon]; if (this.burst-- > 0) { this.cool = g.rate * 1.6; f.chest(this.chest0); G.weapons.fire(this, this.weapon, this.chest0, 0.045 + D * 0.0014); H.recoil = 1; } else { this.burst = Math.ceil(rand(3, 7)); this.cool = rand(0.7, 1.7); } } } else H.aim = false; } else H.aim = false; }
    H.yaw = v.yaw; H.vx = H.vz = 0; H.lookYaw = damp(H.lookYaw, Math.sin(this.t * 0.4) * 0.5, 2, dt); H.update(dt);
  }
  /** After the vehicle has moved. */
  late() { const v = this.veh; if (!v || v.gone) return; const H = this.human, s = v.spec, w = s.wheelAt, M = G.fleet.matrixOf(v, m); if (v.kind === 'bike' || s.ski) a.set(0, 0, s.ski ? -0.72 : -0.55); else if (v.kind === 'balloon') a.set(-0.3, -0.015, -0.3); else if (v.kind === 'heli') a.set(0.36 * Math.sign(this.seat), 0.4, 0.45); else a.set(w[0] * (this.seat === 1 || this.seat === 2 ? 1 : -1), w[1] - 1.315, w[2] - 0.5 - (Math.abs(this.seat) > 1 ? 0.85 : 0)); a.applyMatrix4(M); this.sq.setFromRotationMatrix(M); const k = clamp(this.st / 0.45); if (k < 1) a.lerp(this.sf, 1 - smooth(0, 1, k)); this.pos.copy(a); this.v.copy(v.v); H.mesh.quaternion.copy(this.sq); H.mesh.updateMatrixWorld(true); }
}
function heightBad(x, z) { return waveAt(x, z) > floorAt(x, z, 6, 1) + 0.6; }

/** The crowd: who exists, where they appear, and how news of trouble spreads. */
export class Peds {
  constructor() {
    this.list = []; this.density = 1; this.enabled = true; this.tick = 0; this.n = 0; this.near2 = [];
    bus.on('gunshot', (e) => this.spook(e.x, e.z, e.r * 0.62, e.by)); bus.on('explosion', (e) => this.spook(e.x, e.z, 60, e.by)); bus.on('pedDead', (e) => { for (const p of this.list) if (p !== e.p && !p.dead && p.role === 'civ' && Math.hypot(p.x - e.p.x, p.z - e.p.z) < 16) p.scare(e.p.x, e.p.z, 11); });
    bus.on('crash', (e) => { if (e.dv > 9) for (const p of this.list) if (p.role === 'civ' && p.mode === 'walk' && Math.hypot(p.x - e.x, p.z - e.z) < 12) p.scare(e.x, e.z, 4); });
  }
  add(look, x, y, z, yaw, o) { const p = new Ped(look, x, y, z, yaw, o); p.idn = this.n++; p.human.visible = Math.hypot(x - G.camera.position.x, z - G.camera.position.z) < 135; this.list.push(p); p.human.update(0.016); return p; }
  remove(p) { const i = this.list.indexOf(p); if (i >= 0) this.list.splice(i, 1); if (p.veh?.shotgun === p) p.veh.shotgun = null; p.dispose(); }
  near(x, z, r) { const o = this.near2; o.length = 0; const P = G.player; if (!P.veh && Math.hypot(P.x - x, P.z - z) < r) o.push(P); for (const p of this.list) if (!p.veh && Math.abs(p.x - x) < r && Math.abs(p.z - z) < r && Math.hypot(p.x - x, p.z - z) < r) o.push(p); return o; }
  spook(x, z, r, by) { let said = 0; for (const p of this.list) { if (p.dead || p === by || p.veh) continue; const D = Math.hypot(p.x - x, p.z - z); if (D > r) continue; if (p.role === 'civ' || p.role === 'worker') { if (p.mode === 'fight' && p.foe !== by) continue; p.scare(x, z, rand(8, 14)); if (!said++ && D < 22) p.say('gun'); } } }
  /** Somebody says something. `who` is a person or a car. */
  shout(who, k) { const L = BARKS[k]; if (!L) return; const p = who.p || who.pos, d = Math.hypot(p.x - G.camera.position.x, p.z - G.camera.position.z); if (d > 26) return; const t = pick(L); if (G.time - (this.lastBark || -9) < 1.1 && k !== 'cop') return; this.lastBark = G.time; G.ui?.bark(t, who); const T = G.audio?.voice(t, p, who.look?.[0]?.fem ? 190 + Math.random() * 40 : 105 + Math.random() * 40, 0.5); if (who.human) who.human.speak = T || t.length * 0.05; }

  populate(dt) {
    if ((this.tick -= dt) > 0) return; this.tick = 0.14; const c = G.camera.position; let room = 0; const near = this.nodes || (this.nodes = []), R = G.player.veh && G.player.veh.speed > 13 ? 112 : 86; near.length = 0; for (const w of walk) { const D = Math.hypot(w.x - c.x, w.z - c.z); if (D < R) { room++; near.push(w); if (D < 55) near.push(w, w); } }
    const h = G.world.sky.hour, day = h > 7 && h < 23 ? 1 : 0.4, want = Math.round(clamp(room * 2.1, 0, 44) * this.density * day * (U.uRain.value > 0.5 ? 0.6 : 1)); this.want = want; let have = 0; for (const p of this.list) if (!p.keep && p.role === 'civ' && !p.dead) have++;
    for (let fill = this.fresh ? want - have : 1; fill > 0 && have < want && near.length; fill--) for (let k = 0; k < 8; k++) { const w = pick(near), l = pick(w.links); if (!l || l.cross) continue; const t = Math.random(), sd = rand(-1.1, 1.1), L = Math.hypot(l.to.x - w.x, l.to.z - w.z) || 1, x = w.x + (l.to.x - w.x) * t - ((l.to.z - w.z) / L) * sd, z = w.z + (l.to.z - w.z) * t + ((l.to.x - w.x) / L) * sd, D = Math.hypot(x - c.x, z - c.z); if (D > R + 4 || D < 9 || (!this.fresh && D < 60 && !this.hid(x, w.y, z))) continue; const pr = pushCircle(x, z, 0.35, w.y, w.y + 1.7, 0.4); if (pr.hit) continue; const work = x > 300 && z > 180 && Math.random() < 0.5, beat = !work && Math.random() < 0.035 && !G.police?.heat, p = this.add(work ? WORKER() : beat ? COP() : civilian(), x, w.y, z, Math.random() * 6, beat ? { role: 'cop', cop: true, weapon: 'pistol', mode: 'walk' } : { role: 'civ', mode: 'walk' }); have++; p.from = w; p.prev = w; p.to = l.to; p.side = sd; if (Math.random() < 0.13 && have + 1 < want) { p.set('idle'); p.idleT = rand(14, 40); p.to = null; p.node = w; const q = this.add(civilian(), x + 0.95, w.y, z + 0.4, 0, { role: 'civ', mode: 'idle' }); q.idleT = p.idleT + 1; q.node = w; p.pal = q; q.pal = p; have++; } break; }
    for (let i = this.list.length - 1; i >= 0; i--) { const p = this.list[i]; if (p.gone) { this.list.splice(i, 1); continue; } if (p.keep) continue; const D = Math.hypot(p.x - c.x, p.z - c.z); if (D > R + 32 || (D > 70 && !p.seen && p.role === 'civ' && have > want) || (p.dead && p.deadT > 18 && !p.seen) || (p.dead && p.deadT > 60) || p.y < -30) this.remove(p); }
    this.fresh = false;
  }
  hid(x, y, z) { const c = G.camera.position; sph.center.set(x, y + 1, z); sph.radius = 1.5; if (!G.fleet.frustum.intersectsSphere(sph)) return Math.hypot(x - c.x, z - c.z) > 24; return Math.hypot(x - c.x, z - c.z) > 22 && !clearLine(c.x, c.y, c.z, x, y + 1.5, z) && !clearLine(c.x, c.y, c.z, x, y + 0.4, z); }
  clear() { for (const p of [...this.list]) if (!p.keep) this.remove(p); }
  update(dt) { if (this.enabled) this.populate(dt); for (const p of [...this.list]) if (!p.gone) p.update(dt); }
  late() { for (const p of this.list) if (p.veh) p.late(); }
}
void ZERO;
