import * as THREE from 'three';
import { G, bus, ease } from '../core/ctx.js';
import { angleDelta, clamp, damp, pick, rand } from '../core/util.js';
import { U } from '../gfx/materials.js';
import { clearLine, floorAt } from '../world/colliders.js';
import { groundAt } from '../world/terrain.js';
import { districtAt } from '../world/layout.js';
import { Hunter, speedTo } from './driving.js';
import { GUNS } from './guns.js';
import { COP, RIOT } from './looks.js';

const a = new THREE.Vector3(), b = new THREE.Vector3(), q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
/** Points needed for each level of heat. */
const STEP = [0, 10, 40, 105, 200, 340], CARS = [0, 2, 3, 4, 5, 6], FEW = [0, 1, 2, 2, 3, 4], TOP = [0, 31, 37, 45, 51, 55], EASY = [0, 24, 28, 34, 40, 44], ARMS = [0, 'pistol', 'pistol', 'shotgun', 'smg', 'rifle'];
const CALLS = {
  1: ['Disturbance reported in %.', 'Possible vehicle theft, %. Any car, please.', 'Caller in % says someone is being rude with a tow truck.'],
  2: ['Suspect is hostile. Units to %.', 'Officer needs assistance, %.'], 3: ['Suspect is armed. Block the roads around %.', 'All cars to %. Weapons free.'],
  4: ['Get the helicopter over %.', 'Air support is lifting off for %.'], 5: ['This is Crane. I want armoured units in % and I want this finished.'], 0: ['Suspect lost. Stand down, finish your sandwiches.', 'No sign of him in %. Back to your beats.'],
};

/** The Port Cinder Constabulary: hears about crimes, turns up, and escalates. */
export class Police {
  constructor(scene) {
    this.heat = 0; this.pts = 0; this.maxHeat = 5; this.off = false; this.hold = false; this.units = []; this.reports = []; this.seen = false; this.unseen = 0; this.last = { x: 0, z: 0 }; this.radius = 90; this.arrestT = 0; this.tick = 0; this.spawnT = 0; this.blockT = 14; this.heli = null; this.shotT = -99; this.sureT = 0;
    const g = new THREE.ConeGeometry(1, 1, 28, 1, true).translate(0, -0.5, 0); this.beam = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uK: { value: 0 } }, vertexShader: 'varying float vH, vE; void main() { vH = -position.y; vec4 w = modelMatrix * vec4( position, 1.0 ); vec3 n = mat3( modelMatrix ) * vec3( normal.x, 0.0, normal.z ); vE = clamp( abs( dot( n / max( length( n ), 1e-4 ), normalize( cameraPosition - w.xyz ) ) ), 0.0, 1.0 ); gl_Position = projectionMatrix * viewMatrix * w; }', fragmentShader: 'varying float vH, vE; uniform float uK; void main() { gl_FragColor = vec4( vec3( 0.75, 0.88, 1.0 ) * uK * pow( max( vE, 0.001 ), 1.6 ) * ( 1.0 - vH * 0.75 ), 1.0 ); }' })); this.beam.frustumCulled = false; this.beam.visible = false; scene.add(this.beam);
    const mine = (e) => e.by?.isPlayer; let shotCd = 0;
    bus.on('carjack', (e) => mine(e) && this.crime(e.v.type === 'police' ? 30 : 9, e.v.p.x, e.v.p.z, 40)); bus.on('carBreakIn', (v) => { this.crime(5, v.p.x, v.p.z, 20); if (Math.random() < 0.35) v.alarm = 9; }); bus.on('stole', (v) => { if (v.type === 'police' && !v.npc) this.crime(18, v.p.x, v.p.z, 45); });
    bus.on('pedHurt', (e) => { if (!mine(e)) return; const r = e.p.role; if (r === 'gang' || r === 'guard' || e.p.hostile && !e.p.cop) return; this.crime(e.p.cop ? 24 : e.how === 'car' ? 6 : 5, e.p.x, e.p.z, 36); if (e.p.cop) this.sureT = 4; });
    bus.on('pedDead', (e) => { if (mine(e)) this.crime(e.p.cop ? 48 : e.p.role === 'gang' || e.p.role === 'guard' ? 2 : 24, e.p.x, e.p.z, 40); });
    bus.on('gunshot', (e) => { if (!mine(e)) return; this.shotT = G.time; if (G.time > shotCd) { shotCd = G.time + 1.4; this.crime(4, e.x, e.z, 62); } }); bus.on('explosion', (e) => mine(e) && this.crime(30, e.x, e.z, 130)); bus.on('driverDown', (e) => mine(e) && this.crime(26, e.v.p.x, e.v.p.z, 50)); bus.on('npcCarHit', (e) => mine(e) && this.crime(3, e.v.p.x, e.v.p.z, 40));
    bus.on('carHit', (e) => { for (const [me, o] of [[e.a, e.b], [e.b, e.a]]) if (me.driver?.isPlayer && o.npc) { if (o.type === 'police' && e.dv > 3 && G.time > (this.bumpCd || 0)) { this.bumpCd = G.time + 2.5; if (this.heat < 3 || e.dv > 9) this.crime(12, e.x, e.z, 60); } else if (e.dv > 9) this.crime(4, e.x, e.z, 40); } });
    bus.on('crime', (e) => this.crime(e.sev * 5, e.x, e.z, 34)); bus.on('playerDead', () => { this.off2 = true; });
  }

  /* ---------------------------------------------------------------- heat */

  /** Somebody has to notice before anyone comes. Officers react at once, bystanders phone it in. */
  crime(sev, x, z, r) {
    if (this.off || G.cutscene || G.player.dead) return; if (this.heat && (this.seen || this.unseen < 5)) return this.add(sev); for (const p of G.peds.list) if (p.cop && !p.dead && Math.hypot(p.x - x, p.z - z) < 70 && clearLine(p.x, p.y + 1.6, p.z, x, groundAt(x, z) + 1.4, z)) return this.add(sev); for (const v of G.traffic.auto) if (v.type === 'police' && Math.hypot(v.p.x - x, v.p.z - z) < 75) return this.add(sev);
    let w = 0; for (const p of G.peds.list) if (p.role !== 'gang' && p.role !== 'guard' && !p.dead && Math.hypot(p.x - x, p.z - z) < r) w++; for (const v of G.traffic.auto) if (Math.hypot(v.p.x - x, v.p.z - z) < r) w++; if (w && Math.random() < 0.35 + w * 0.22) this.reports.push({ sev, t: G.time + rand(1.4, 3.4) });
  }
  add(sev) {
    if (this.off) return; const top = this.maxHeat >= 5 ? 460 : STEP[this.maxHeat + 1] - 1; sev *= ease(0.6); if (this.heat && sev < 10) sev *= 0.6; this.pts = Math.min(top, this.pts + sev); let l = 0; while (l < 5 && this.pts >= STEP[l + 1]) l++; if (l > this.heat) this.level(l);
  }
  level(l) { const was = this.heat; this.heat = l; if (l > was) { this.unseen = 0; if (!was) { this.last.x = G.player.x; this.last.z = G.player.z; this.spawnT = 0.6; this.sureT = 5; } this.radius = 80 + l * 26; } bus.emit('heat', { level: l, was }); if (l !== was) this.dispatch(l); }
  set(l) { this.pts = l ? STEP[l] + 2 : 0; if (l !== this.heat) this.level(l); this.sureT = 6; }
  dispatch(l) { const t = pick(CALLS[l] || CALLS[1]).replace('%', districtAt(G.player.x, G.player.z)); G.ui?.dispatch(t); G.audio?.dispatch(t); }
  /** Call everybody off. */
  clear(quiet) { this.pts = 0; this.reports.length = 0; this.arrestT = 0; if (this.heat) { const was = this.heat; this.heat = 0; bus.emit('heat', { level: 0, was }); if (!quiet) this.dispatch(0); } this.seen = false; for (const u of this.units) u.home = 0.01; for (const p of G.peds.list) if (p.cop && !p.unit && !p.dead && !p.human.rag) { p.foe = null; p.hostile = false; p.set('walk'); } }
  /** Remove every trace, for respawns and scene changes. */
  reset() { this.clear(true); for (const u of [...this.units]) this.remove(u); if (this.heli) { this.dropHeli(); } this.beam.visible = false; this.off2 = false; }
  remove(u) { const i = this.units.indexOf(u); if (i >= 0) this.units.splice(i, 1); for (const p of u.crew) if (!p.dead) G.peds.remove(p); else { p.keep = false; p.unit = null; } if (u.v && !u.v.gone && u.v.driver === null) G.fleet.remove(u.v); }

  /* ---------------------------------------------------------------- units */

  get lethal() { const P = G.player; if (this.heat < 4 && ease(true, false)) return false; return this.heat >= 3 || (this.heat === 2 && (G.time - this.shotT < 14 || P.armedVisible)); }
  officer(x, y, z, yaw) { const riot = this.heat >= 5, p = G.peds.add(riot ? RIOT() : COP(), x, y, z, yaw, { role: riot ? 'riot' : 'cop', cop: true, keep: true, weapon: this.arm(), skill: (0.75 + this.heat * 0.11) * ease(0.5) }); return p; }
  arm() { const w = ARMS[Math.max(1, this.heat)]; return this.heat >= 3 && Math.random() < 0.4 ? 'pistol' : w; }
  crewUp(u) { const v = u.v; v.npc = { cop: true, look: G.traffic.copLook, hp: 80, unit: u }; v.engineOn = true; v.siren = true; v.keep = true; v.wake(); }
  spawn() {
    const know = this.seen || this.unseen < 3, P = know ? G.player : this.last, pv = know ? G.player.veh?.v || G.player.v : { x: 0, z: 0 }, sp = Math.hypot(pv.x, pv.z); let best = null, bs = -1e9; for (let i = 0; i < 60; i++) { const p = pick(G.traffic.pts), d = Math.hypot(p.x - P.x, p.z - P.z); if (d < 85 || d > 230) continue; if (!G.traffic.hidden(p.x, p.y, p.z, 140) || G.fleet.list.some((o) => Math.hypot(o.p.x - p.x, o.p.z - p.z) < 9)) continue; const to = -((p.x - P.x) * p.tx + (p.z - P.z) * p.tz) / d, ahead = sp > 8 ? ((p.x - P.x) * pv.x + (p.z - P.z) * pv.z) / (d * sp) : 0, s = to * 1.2 + ahead * 0.8 - Math.abs(d - 120) * 0.008 + Math.random(); if (s > bs) { bs = s; best = p; } } if (!best) return null;
    const v = G.fleet.spawn('police', best.x, best.y, best.z, Math.atan2(best.tx, best.tz)); v.v.set(best.tx, 0, best.tz).multiplyScalar(15); const u = { v, crew: [], hunter: new Hunter(v), state: 'chase', t: 0, home: 0, stuck: 0 }; this.crewUp(u); if (this.heat >= 2) { const p = this.officer(best.x, best.y, best.z, 0); p.unit = u; p.gunner = true; p.foe = G.player; p.rideIn(v, -1); u.crew.push(p); } this.units.push(u); return u;
  }
  /** Officers climb out and close in. */
  deploy(u) {
    const v = u.v, d = v.npc && !v.npc.dead ? G.traffic.eject(v, 1, null) : null; if (d) { d.keep = true; d.unit = u; d.role = this.heat >= 5 ? 'riot' : 'cop'; d.weapon = this.arm(); d.human.hold = GUNS[d.weapon].hold; d.skill = (0.8 + this.heat * 0.1) * ease(0.5); u.crew.push(d); } for (const p of u.crew) { if (p.veh) p.unride(); this.brief(p); } v.hand = true; v.throttle = 0; v.keep = true; v.engineOn = true; u.state = 'foot'; u.t = 0; if (d) d.say('cop');
  }
  brief(p) { p.foe = G.player; p.hostile = true; const m = this.lethal ? 'fight' : 'arrest'; if (p.mode !== m && !p.human.rag) p.set(m); }
  recall(u) { u.state = 'recall'; u.t = 0; for (const p of u.crew) { p.foe = null; p.hostile = false; if (!p.human.rag && !p.dead) p.set('idle'); } }

  drive(u, dt) {
    const v = u.v, P = G.player, tv = P.veh, H = u.hunter; if (!v.npc || v.npc.dead) { this.lose(u); return; } u.t += dt; const know = this.seen || this.unseen < 2.5, tx = know ? P.x : u.gx ?? this.last.x, tz = know ? P.z : u.gz ?? this.last.z, D = Math.hypot(tx - v.p.x, tz - v.p.z), pv = tv?.v || P.v, slow = Math.hypot(pv.x, pv.z);
    if (u.state === 'stop') { speedTo(v, 0, 2); v.steer = damp(v.steer, 0, 4, dt); if (v.speed < 1.4) this.deploy(u); else if (u.t > 3) u.state = 'chase'; return; }
    H.o.top = ease(EASY, TOP)[this.heat] || 24; if (know) { u.gx = undefined; if (D < (tv ? 12 : 19) && slow < (tv ? 3.4 : 7.6) && Math.abs(P.y - v.p.y) < 5 && !(tv?.flies && tv.above > 3)) { u.state = 'stop'; u.t = 0; return; } H.update(dt, tx, tz, pv.x, pv.z, this.heat <= 1 && tv ? 7 : tv ? ease(6, this.heat === 2 ? 2 : 0) : this.heat === 2 ? 2 : 0); }
    else { if (D < 16 || !u.gx || u.st > 14) { u.st = 0; const an = Math.random() * 6.28, r = Math.random() * this.radius; let bp = null, bd = 1e9; for (let i = 0; i < 14; i++) { const p = pick(G.traffic.pts), d = Math.hypot(p.x - this.last.x - Math.cos(an) * r, p.z - this.last.z - Math.sin(an) * r); if (d < bd) { bd = d; bp = p; } } u.gx = bp.x; u.gz = bp.z; } u.st = (u.st || 0) + dt; H.o.top = 19; H.update(dt, u.gx, u.gz, 0, 0, 0); }
    if (v.speed < 0.8) { u.stuck += dt; if (u.stuck > 9 && G.traffic.hidden(v.p.x, v.p.y, v.p.z)) this.remove(u); else if (u.stuck > 6 && D < 42 && know) this.deploy(u); } else u.stuck = 0; const D0 = Math.hypot(v.p.x - P.x, v.p.z - P.z); if (D0 > 330 || (D0 > 185 && slow > 9 && G.traffic.hidden(v.p.x, v.p.y, v.p.z))) this.remove(u);
  }
  onFoot(u, dt) {
    const P = G.player, v = u.v; u.t += dt; u.crew = u.crew.filter((p) => { if (p.dead || p.gone) { p.keep = false; p.unit = null; return false; } return true; }); if (!u.crew.length) { this.lose(u); return; }
    const far = Math.min(...u.crew.map((p) => Math.hypot(p.x - P.x, p.z - P.z))), fled = P.veh && P.veh.speed > 6 && far > 20, ok = v && !v.gone && !v.dead && !v.driver && !v.fire && Math.hypot(v.p.x - u.crew[0].x, v.p.z - u.crew[0].z) < 70; if (u.state === 'foot') { for (const p of u.crew) this.brief(p); if (ok && !u.block && (fled || (this.unseen > 5 && far > 35))) this.recall(u); if (!ok && far > 95 && !u.crew.some((p) => p.seen)) this.remove(u); if (u.block && v) { const m = P.veh?.v || P.v, past = (v.p.x - P.x) * m.x + (v.p.z - P.z) * m.z < 0; if (far > 270 || (far > 130 && past)) this.remove(u); } return; }
    // back to the car
    if (!ok || u.t > 14) { u.state = 'foot'; return; } let ready = 0; for (const p of [...u.crew]) { if (p.veh) { ready++; continue; } if (p.human.rag) continue; const side = !v.npc ? 1 : -1; v.doorAt(side, a); const D = Math.hypot(a.x - p.x, a.z - p.z); if (p.mode !== 'path') p.set('path'); p.path = [[a.x, a.z, 5.6]]; if (D < 0.8) { if (!v.npc) { u.crew.splice(u.crew.indexOf(p), 1); G.peds.remove(p); this.crewUp(u); G.audio?.at('door', v.p, 0.5); ready++; } else if (v.shotgun) { u.crew.splice(u.crew.indexOf(p), 1); G.peds.remove(p); } else { p.gunner = true; p.foe = P; p.rideIn(v, -1); ready++; } } }
    if (v.npc && (u.crew.every((p) => p.veh) || u.t > 6.5)) { for (const p of [...u.crew]) if (!p.veh) { u.crew.splice(u.crew.indexOf(p), 1); p.unit = null; p.keep = false; } u.state = 'chase'; u.t = 0; v.hand = false; } void ready;
  }
  /** Nobody left in this car. */
  lose(u) { const i = this.units.indexOf(u); if (i >= 0) this.units.splice(i, 1); const v = u.v; if (v && !v.gone) { v.keep = false; if (!v.npc) v.siren = v.siren && Math.random() < 0.7; } for (const p of u.crew) { if (p.veh) p.unride(); p.unit = null; p.keep = false; if (!p.dead && this.heat) this.brief(p); } }
  /** Shift over: rejoin ordinary traffic. */
  goHome(u, dt) {
    u.home += dt; const v = u.v; if (u.state === 'chase' || u.state === 'stop') { if (v.npc && !v.npc.dead) { v.siren = false; for (const p of u.crew) if (p.veh) G.peds.remove(p); let bp = null, bd = 50; for (const p of G.traffic.pts) { const d = Math.hypot(p.x - v.p.x, p.z - v.p.z) + (1 - (p.tx * v.Z.x + p.tz * v.Z.z)) * 8; if (d < bd) { bd = d; bp = p; } } v.keep = false; if (bp) G.traffic.adopt(v, bp.l, bp.s); else v.npc = null; } u.crew.length = 0; this.lose(u); return; }
    if (u.state === 'foot') this.recall(u); this.onFoot(u, dt); if (u.home > 13) { v.siren = false; for (const p of u.crew) { p.keep = false; p.unit = null; p.foe = null; if (!p.dead && !p.veh && !p.human.rag) p.set('walk'); } u.crew.length = 0; this.lose(u); }
  }
  /** Two cars across the road ahead, with officers behind them. */
  roadblock() {
    const P = G.player, v = P.veh, sp = v.speed, ux = v.v.x / sp, uz = v.v.z / sp; let best = null, bs = 1e9; for (const p of G.traffic.pts) { const dx = p.x - P.x, dz = p.z - P.z, d = Math.hypot(dx, dz); if (d < 120 || d > 230) continue; const al = (dx * ux + dz * uz) / d; if (al < 0.93 || Math.abs(p.tx * ux + p.tz * uz) < 0.9) continue; if (!G.traffic.hidden(p.x, p.y, p.z, 120) && d < 170) continue; if (G.fleet.list.some((o) => Math.hypot(o.p.x - p.x, o.p.z - p.z) < 9)) continue; const s = Math.abs(d - 160) + (1 - al) * 300; if (s < bs) { bs = s; best = p; } } if (!best) return false;
    const yaw = Math.atan2(best.tx, best.tz), sx = Math.cos(yaw), sz = -Math.sin(yaw), w = best.l.edge.type === 'ave' || best.l.edge.type === 'hwy' ? 5 : 3.4, back = Math.sign(best.tx * ux + best.tz * uz) || 1, off = (best.l.edge.type === 'ave' || best.l.edge.type === 'hwy' ? 5 : 2.2) * 1; const cx = best.x + sx * off * 0.7, cz = best.z + sz * off * 0.7; let put = 0; for (const k of [-1, 1]) { const x = cx + sx * k * w * 0.62, z = cz + sz * k * w * 0.62; if (G.fleet.list.some((o) => Math.hypot(o.p.x - x, o.p.z - z) < 5)) continue; const c = G.fleet.spawn('police', x, floorAt(x, z, best.y + 2, 1), z, yaw + Math.PI / 2 + k * 0.22); c.siren = true; c.engineOn = true; c.hand = true; c.keep = true; const u = { v: c, crew: [], hunter: new Hunter(c), state: 'foot', t: 0, home: 0, stuck: 0, block: true }; for (const j of [-1, 1]) { const ox = x + best.tx * back * 2.1 + sx * j * 1.2, oz = z + best.tz * back * 2.1 + sz * j * 1.2, p = this.officer(ox, floorAt(ox, oz, best.y + 1, 1), oz, yaw + Math.PI); p.unit = u; p.holdPos = true; u.crew.push(p); } this.units.push(u); put++; } return put > 0;
  }

  /* ---------------------------------------------------------------- helicopter */

  callHeli() { const P = G.player, an = Math.random() * 6.28, x = P.x + Math.cos(an) * 240, z = P.z + Math.sin(an) * 240, v = G.fleet.spawn('heliP', x, groundAt(x, z) + 60, z, an + Math.PI); v.engineOn = true; v.rotor = 1; v.keep = true; v.npc = { cop: true, look: G.traffic.copLook, hp: 90 }; this.heli = { v, a: an, t: 0 }; const p = this.officer(x, 50, z, 0); p.weapon = 'rifle'; p.human.hold = 'rifle'; p.gunner = true; p.foe = P; p.rideIn(v, -1); this.heli.gun = p; }
  dropHeli() { const h = this.heli; if (!h) return; if (h.gun && !h.gun.gone) G.peds.remove(h.gun); if (!h.v.gone && !h.v.dead) G.fleet.remove(h.v); else h.v.keep = false; this.heli = null; this.beam.visible = false; }
  fly(dt) {
    const h = this.heli, v = h.v, P = G.player; h.t += dt; if (v.dead || v.gone || v.npc?.dead) { if (h.gun && !h.gun.gone) { h.gun.keep = false; h.gun.unit = null; } if (v.npc?.dead && !v.dead) { v.steer = 1; v.lift = -0.6; v.pitchIn = 0.3; if (v.onGround || v.p.y < 1) v.explode(); return; } v.keep = false; this.heli = null; this.beam.visible = false; this.heliCd = G.time + 45; return; }
    const leave = !this.heat || this.heat < 3, know = this.seen || this.unseen < 3; if (leave) { h.gone = (h.gone || 0) + dt; } const tx = leave ? v.p.x + Math.cos(h.a) * 200 : know ? P.x : this.last.x + Math.sin(h.t * 0.23) * this.radius * 0.7, tz = leave ? v.p.z + Math.sin(h.a) * 200 : know ? P.z : this.last.z + Math.cos(h.t * 0.31) * this.radius * 0.7; h.a += dt * 0.22; const ox = tx + Math.cos(h.a) * 27, oz = tz + Math.sin(h.a) * 27, base = Math.max(groundAt(v.p.x, v.p.z), groundAt(tx, tz), 0), roof = floorAt(v.p.x + v.v.x, v.p.z + v.v.z, 400, 0), wantY = Math.max(base + (know ? 34 : 44), roof + 14, leave ? 90 : 0, P.veh?.flies ? P.y + 6 : 0);
    const dx = ox - v.p.x, dz = oz - v.p.z, D = Math.hypot(dx, dz), face = D > 45 ? Math.atan2(dx, dz) : Math.atan2(tx - v.p.x, tz - v.p.z), dy = angleDelta(v.yaw, face), fz = dx * v.Z.x + dz * v.Z.z, vf = v.fwd; v.steer = clamp(dy * 1.5, -1, 1); v.pitchIn = clamp(fz * 0.035 - vf * 0.05, -0.7, 1); v.lift = clamp((wantY - v.p.y) * 0.12 - v.v.y * 0.03, -1, 1); if (D < 60 && !leave) { v.v.x += dx * 0.12 * dt; v.v.z += dz * 0.12 * dt; }
    if ((h.gone || 0) > 9 || (leave && G.traffic.hidden(v.p.x, v.p.y, v.p.z) && h.gone > 4)) return this.dropHeli();
    // searchlight
    const night = U.uNight.value > 0.35; this.lx = damp(this.lx ?? tx, know ? P.x : tx, 3, dt); this.lz = damp(this.lz ?? tz, know ? P.z : tz, 3, dt); v.toWorld(0, 0.2, 1.6, a); const gy = floorAt(this.lx, this.lz, P.y + 2, 1); b.set(this.lx, gy, this.lz).sub(a); const L = b.length(); v.aimLight ||= new THREE.Vector3(); v.aimLight.copy(b).divideScalar(L); this.beam.visible = night && !leave; if (night) { this.beam.position.copy(a); this.beam.quaternion.setFromUnitVectors(UP.set(0, -1, 0), v.aimLight); q.copy(this.beam.quaternion); const r = L * 0.1; this.beam.scale.set(r, L * 1.02, r); this.beam.material.uniforms.uK.value = 0.1 * U.uNight.value; G.fx?.frameLight?.(this.lx, gy + 5, this.lz, 13, 0.75, 0.88, 1.0, 2.4); }
  }

  /* ---------------------------------------------------------------- frame */

  look(dt) {
    if ((this.tick -= dt) > 0) return; this.tick = 0.22; const P = G.player; P.chest(a); let s = false; const k = this.unseen > 3 ? 0.62 : 1, R = (U.uNight.value > 0.5 ? 62 : 82) * k, // once they have lost you they only find you close up
      eye = (x, y, z, r) => !s && Math.hypot(x - P.x, z - P.z) < r && clearLine(x, y, z, a.x, a.y + 0.15, a.z) && (s = true); if (this.sureT > 0) s = true; for (const u of this.units) { if (u.v && u.v.npc && !u.v.npc.dead) eye(u.v.p.x, u.v.p.y + 0.8, u.v.p.z, R + 14); for (const p of u.crew) if (!p.dead && !p.human.rag) eye(p.x, p.y + 1.6, p.z, R); } for (const p of G.peds.list) if (p.cop && !p.unit && !p.dead) eye(p.x, p.y + 1.6, p.z, 48); for (const v of G.traffic.auto) if (v.type === 'police') eye(v.p.x, v.p.y + 0.8, v.p.z, 55); if (this.heli && !this.heli.v.dead) eye(this.heli.v.p.x, this.heli.v.p.y - 1, this.heli.v.p.z, 125 * k); this.seen = s;
  }
  update(dt) {
    const P = G.player; this.sureT -= dt; for (let i = this.reports.length - 1; i >= 0; i--) if (G.time > this.reports[i].t) { this.add(this.reports[i].sev); this.reports.splice(i, 1); }
    if (this.heat && !P.dead && P.state !== 'busted') {
      this.look(dt); if (this.seen) { this.unseen = 0; const pv = P.veh?.v || P.v; this.last.x = P.x + pv.x * 0.8; this.last.z = P.z + pv.z * 0.8; this.radius = 80 + this.heat * 26; } else { const out = Math.hypot(P.x - this.last.x, P.z - this.last.z) > this.radius; this.unseen += dt * (out ? 1.7 : 1); }
      this.need = ease(6 + this.heat * 3, 10 + this.heat * 5); if (this.unseen > this.need && !this.hold) { this.clear(); G.ui?.toast('You lost them', 'good'); bus.emit('evaded'); }
      const cars = this.units.filter((u) => !u.block).length; if ((this.spawnT -= dt) < 0) { this.spawnT = rand(1.4, 3.4) - this.heat * 0.2; if (cars < ease(FEW, CARS)[this.heat] && !this.noCars) this.spawn(); }
      for (const v of [...G.traffic.auto]) if (v.type === 'police' && cars < ease(FEW, CARS)[this.heat] + 1 && Math.hypot(v.p.x - P.x, v.p.z - P.z) < 110) { G.traffic.quit(v); const u = { v, crew: [], hunter: new Hunter(v), state: 'chase', t: 0, home: 0, stuck: 0 }; this.crewUp(u); this.units.push(u); }
      for (const p of G.peds.list) if (p.cop && !p.unit && !p.dead && !p.human.rag && !p.veh && p.mode !== 'fight' && p.mode !== 'arrest' && Math.hypot(p.x - P.x, p.z - P.z) < 50) this.brief(p); else if (p.cop && !p.unit && (p.mode === 'fight' || p.mode === 'arrest') && !p.human.rag && !p.dead) this.brief(p);
      if (this.heat >= ease(4, 3) && (P.veh?.kind === 'car' || P.veh?.kind === 'bike') && P.veh.speed > 13 && this.seen && (this.blockT -= dt) < 0) this.blockT = this.roadblock() ? rand(20, 34) - this.heat * 2 : 2;
      if ((this.heat >= ease(5, 4) || this.heat === ease(4, 3) && P.veh?.flies) && !this.heli && G.time > (this.heliCd || 0) && !this.noHeli) this.callHeli(); this.arrest(dt);
    }
    for (const u of [...this.units]) { if (u.v?.gone) { u.v = null; } if (!u.v) { for (const p of u.crew) { p.unit = null; p.keep = false; } this.units.splice(this.units.indexOf(u), 1); continue; } if (u.v.dead && u.state !== 'foot') { this.lose(u); continue; } if (!this.heat) this.goHome(u, dt); else { u.home = 0; if (u.state === 'chase' || u.state === 'stop') this.drive(u, dt); else this.onFoot(u, dt); } } if (this.heli) this.fly(dt);
  }
  /** Stand still next to an officer and it is over. */
  arrest(dt) {
    const P = G.player; let near = false; if (!this.lethal && !P.god) for (const p of G.peds.list) if (p.cop && p.mode === 'arrest' && p.close && !p.dead && !p.human.rag) near = true; const sp = P.veh ? P.veh.speed : Math.hypot(P.v.x, P.v.z), ok = near && (P.veh ? sp < 1.4 : sp < 2.4) && !P.aiming && P.state !== 'climb'; this.arrestT = clamp(this.arrestT + (ok ? dt : -dt * 1.6), 0, 9); if (this.arrestT > (P.veh ? 2.1 : 1.3) * ease(1.8)) { this.arrestT = 0; P.arrest(); }
  }
}
