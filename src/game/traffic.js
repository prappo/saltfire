import * as THREE from 'three';
import { G, bus } from '../core/ctx.js';
import { clamp, pick, rand, lerp } from '../core/util.js';
import { U } from '../gfx/materials.js';
import { poi } from '../world/city.js';
import { lanes, sampleLine, project, signalFor, parked } from '../world/roads.js';
import { parking } from '../world/city.js';
import { districtAt } from '../world/layout.js';
import { clearLine, pushCircle, floorAt } from '../world/colliders.js';
import { waveAt } from '../gfx/water.js';
import { Human } from '../entities/human.js';
import { SPEC } from '../entities/vehicle.js';
import { steerTo, bendSpeed } from './driving.js';
import { civilian, COP, RIDER, MEDIC, EEL, GUARD } from './looks.js';

const P = {}, m = new THREE.Matrix4(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), sph = new THREE.Sphere(), box = {};
const MIX = {
  city: { sedan: 22, compact: 17, suv: 11, pickup: 7, coupe: 7, muscle: 6, van: 8, taxi: 12, truck: 3, bus: 2.4, bike: 5, super: 1.6, police: 2.6, ambulance: 0.6, icecream: 0.6 },
  rich: { sedan: 16, compact: 6, suv: 16, coupe: 14, super: 6, muscle: 5, taxi: 16, van: 5, bus: 2, bike: 4, police: 3, icecream: 0.5 },
  docks: { truck: 20, van: 16, pickup: 16, sedan: 14, compact: 9, muscle: 4, suv: 6, bike: 4, police: 1.5 },
  hills: { suv: 22, pickup: 16, coupe: 13, sedan: 14, super: 7, bike: 10, compact: 8, van: 4, muscle: 6 },
};
const PARKED = { any: { sedan: 24, compact: 22, suv: 12, pickup: 9, coupe: 9, muscle: 7, van: 8, bike: 7, super: 1.2 }, fast: { super: 9, coupe: 10, muscle: 7, suv: 3 }, police: { police: 1 }, medic: { ambulance: 1 }, work: { truck: 5, van: 5, pickup: 3 } };
const roll = (t) => { let s = 0; for (const k in t) s += t[k]; s *= Math.random(); for (const k in t) if ((s -= t[k]) <= 0) return k; return Object.keys(t)[0]; };

/** Everyday drivers: they keep their lane, obey the lights, queue, honk, overtake wrecks and panic. */
export class Traffic {
  constructor(scene) {
    this.auto = []; this.density = 1; this.enabled = true; this.tick = 0; this.pts = []; for (const l of lanes) for (let s = 12; s < l.len - 6; s += 21) { sampleLine(l, s, P); this.pts.push({ l, s, x: P.x, y: P.y, z: P.z, tx: P.tx, tz: P.tz }); }
    this.spots = [...parked, ...parking].map((p, i) => ({ ...p, y: p.y ?? null, fill: Math.abs(Math.sin(i * 91.7) * 43758.5) % 1, car: null, seed: i })).filter((p) => Math.hypot((p.x - poi.yardGate.x) * 1.5, p.z - poi.yardGate.z) > 9.2); this.bake(scene); // nobody parks across the yard gate
    bus.on('carGone', (v) => { if (v.spot) { v.spot.car = null; v.spot = null; } }); bus.on('gunshot', (e) => this.alarm(e.x, e.z, 34, e.by)); bus.on('explosion', (e) => this.alarm(e.x, e.z, 70, e.by));
    bus.on('carHit', (e) => { for (const [me, o] of [[e.a, e.b], [e.b, e.a]]) { const n = me.npc; if (!n?.auto || n.cool > G.time) continue; n.cool = G.time + 3; const byP = o.driver?.isPlayer; if (byP && e.dv > 4) { const r = Math.random(); if (me.type === 'police') continue; if (r < 0.34) n.panic = 9; else if (r < 0.56 && o.speed < 7 && e.dv < 11 && me.kind === 'car') n.rage = 1.2; else { n.pause = 1.6; me.horn = 0.7; } if (Math.random() < 0.6) G.peds?.shout(me, 'crash'); } else if (e.dv > 5) n.pause = 1.5; } });
  }

  /* ---------------------------------------------------------------- drivers you can see */

  /** Bake seated figures so a street full of drivers costs a handful of draw calls. */
  bake(scene) {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }); this.looks = []; const add = (look, bike) => {
      const H = new Human(...look); H.setState('sit', 0.001); H.sit = bike ? { bike: true, lean: 0.62, wheel: [0, 0.05, 0.58], feet: [-0.57, 0.14, 0.17], steer: 0 } : { lean: -0.24, wheel: [0, 0.33, 0.47], feet: [-0.33, 0.56], steer: 0 }; for (let i = 0; i < 6; i++) H.update(0.05); const g = H.geo, n = g.attributes.position.count, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), P2 = g.attributes.aP, pal = H.mat.userData.uPal.value; H.mesh.position.set(0, 0, 0); H.mesh.rotation.set(0, 0, 0); H.mesh.updateMatrixWorld(true); H.mesh.skeleton.update(); for (let i = 0; i < n; i++) { v1.fromBufferAttribute(g.attributes.position, i); H.mesh.applyBoneTransform(i, v1); v1.toArray(pos, i * 3); const c = pal[Math.round(P2.getX(i))] || pal[0], k = P2.getY(i); col[i * 3] = c.x * k; col[i * 3 + 1] = c.y * k; col[i * 3 + 2] = c.z * k; }
      const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.BufferAttribute(pos, 3)); o.setAttribute('color', new THREE.BufferAttribute(col, 3)); o.setIndex(g.index); o.computeVertexNormals(); const M = new THREE.InstancedMesh(o, mat, 24); M.count = 0; M.frustumCulled = false; M.matrixAutoUpdate = false; M.castShadow = bike; scene.add(M); H.dispose(); this.looks.push({ look, mesh: M, n: 0, bike }); };
    for (const i of [0, 1, 2, 5, 6, 7, 11, 12]) add(civilian(i)); this.copLook = this.looks.length; add(COP()); this.medicLook = this.looks.length; add(MEDIC()); this.eelLook = this.looks.length; add(EEL()); this.guardLook = this.looks.length; add(GUARD()); this.riderLook = this.looks.length; add(RIDER(), true); add(RIDER(), true);
  }
  lookFor(type) { return type === 'police' || type === 'heliP' ? this.copLook : type === 'ambulance' ? this.medicLook : type === 'bike' ? this.riderLook + (Math.random() < 0.5 ? 1 : 0) : (Math.random() * 8) | 0; }
  draw(cam) {
    for (const v of G.fleet.list) { const n = v.npc; if (!n || n.look === undefined || !v.seen || v.camD > 62 || v.dead) continue; const L = this.looks[n.look], M = L.mesh; if (L.n >= 24) continue; const w = v.spec.wheelAt; G.fleet.matrixOf(v, m); if (L.bike) v1.set(0, -0.005, -0.24); else if (v.kind === 'heli') v1.set(0.36, 0.4, 0.45); else v1.set(w[0], w[1] - 1.315, w[2] - 0.5); m.elements[12] += v1.x * m.elements[0] + v1.y * m.elements[4] + v1.z * m.elements[8]; m.elements[13] += v1.x * m.elements[1] + v1.y * m.elements[5] + v1.z * m.elements[9]; m.elements[14] += v1.x * m.elements[2] + v1.y * m.elements[6] + v1.z * m.elements[10]; if (n.out) m.elements[13] -= 0.35; m.toArray(M.instanceMatrix.array, L.n++ * 16); }
    for (const L of this.looks) { L.mesh.count = L.n; L.mesh.visible = L.n > 0; if (L.n) L.mesh.instanceMatrix.needsUpdate = true; L.n = 0; } void cam;
  }

  /* ---------------------------------------------------------------- population */

  /** Would the player notice something popping in here? */
  hidden(x, y, z, far = 150) { const c = G.camera.position, d = Math.hypot(x - c.x, z - c.z); if (d > 215) return true; sph.center.set(x, y + 1, z); sph.radius = 4; if (!G.fleet.frustum.intersectsSphere(sph)) return d > 26; if (d > far && U.uFogP.value.x > 0.0016) return true; return d > 34 && !clearLine(c.x, c.y, c.z, x, y + 1.4, z) && !clearLine(c.x, c.y, c.z, x, y + 0.5, z); }
  spawnAt(type, l, s, o = {}) { sampleLine(l, s, P); const v = G.fleet.spawn(type, P.x, P.y, P.z, Math.atan2(P.tx, P.tz), o); this.adopt(v, l, s); v.v.set(P.tx, 0, P.tz).multiplyScalar(l.speed * 0.7); return v; }
  /** Clear passing and parked cars off a patch of ground. */
  room(x, z, r = 5) { G.stands?.room(x, z, r); for (const c of [...G.fleet.list]) if (!c.keep && !c.driver && !c.towed && Math.hypot(c.p.x - x, c.p.z - z) < r + c.spec.half[2] * 0.6) { if (c.spot) { c.spot.car = null; c.spot.used = true; c.spot = null; } if (c.npc?.auto) this.drop(c); else G.fleet.remove(c); } for (const s of this.spots) if (!s.car && Math.hypot(s.x - x, s.z - z) < r + 2.5) s.used = true; }
  /** A scripted driver goes back to being ordinary traffic, if there is a lane nearby. */
  takeBack(v) { if (!v.npc || v.dead || v.towed) return false; let best = null, bd = 60; for (const p of this.pts) { const d = Math.hypot(p.x - v.p.x, p.z - v.p.z) + (1 - (p.tx * v.Z.x + p.tz * v.Z.z)) * 8; if (d < bd) { bd = d; best = p; } } if (!best) return false; this.adopt(v, best.l, best.s); return true; }
  /** Put an ordinary driver behind the wheel. */
  adopt(v, l, s) { v.engineOn = true; v.wake(); v.npc = { auto: true, seg: l, s, nxt: null, f: rand(0.86, 1.14), wait: 0, off: 0, offT: 0, panic: 0, rage: 0, pause: 0, cool: 0, look: v.npc?.look ?? this.lookFor(v.type), hp: 55, res: null, stuck: 0, honk: rand(1, 4) }; this.choose(v.npc); if (!this.auto.includes(v)) this.auto.push(v); return v; }
  populate(dt) {
    const c = G.camera.position; this.tick -= dt; if (this.tick > 0) return; this.tick = 0.12; const near = []; let room = 0; for (const p of this.pts) { const d = Math.hypot(p.x - c.x, p.z - c.z); if (d > 60 && d < 225) near.push(p); if (d < 225) room++; } const want = Math.round(clamp(room / 4.6, 3, 34) * this.density * lerp(1, 0.62, U.uNight.value)); this.want = want;
    for (let fill = this.fresh ? want - this.auto.length : 1; fill > 0 && this.auto.length < want && near.length; fill--) for (let k = 0; k < 7; k++) { const p = pick(near); if (Math.hypot(p.x - c.x, p.z - c.z) < 90 && !this.fresh) continue; if (!this.fresh && !this.hidden(p.x, p.y, p.z)) continue; if (this.fresh && Math.hypot(p.x - c.x, p.z - c.z) < 30) continue; if (G.fleet.list.some((o) => Math.hypot(o.p.x - p.x, o.p.z - p.z) < (o.keep && o.speed > 12 ? 120 : 15))) continue; const D = districtAt(p.x, p.z), t = roll(MIX[D === 'Highwater' ? 'rich' : D === 'Gantry Docks' ? 'docks' : p.x < -420 || p.z < -80 ? 'hills' : 'city']); if (t === 'bus' && p.l.edge.type !== 'ave') continue; if (t === 'icecream' && (G.world.sky.hour < 8 || G.world.sky.hour > 21 || this.auto.some((v) => v.type === t))) continue; if (SPEC[t].half[2] > 3 && p.l.edge.type === 'hill') continue; this.spawnAt(t, p.l, p.s); break; }
    for (const v of [...this.auto]) { if (v.keep) continue; const d = Math.hypot(v.p.x - c.x, v.p.z - c.z); if (d > 262 || (d > 170 && this.hidden(v.p.x, v.p.y, v.p.z) && this.auto.length > want) || (v.npc?.stuck > 26 && this.hidden(v.p.x, v.p.y, v.p.z))) this.drop(v); }
    // parked cars wake up as you approach and vanish once you have gone
    for (const s of this.spots) { const d = Math.hypot(s.x - c.x, s.z - c.z); if (s.car) { if (d > 205 && !s.car.driver && !s.car.keep) { const v = s.car; s.car = null; v.spot = null; if (Math.hypot(v.p.x - c.x, v.p.z - c.z) > 150) G.fleet.remove(v); } } else if (d < 165 && !s.used && s.fill < (s.kind === 'any' ? 0.62 : 0.85) && (this.fresh || d > 105 || this.hidden(s.x, 5, s.z))) { if (G.fleet.list.length > 96 || G.fleet.list.some((o) => Math.hypot(o.p.x - s.x, o.p.z - s.z) < 4.6)) continue; const t = roll(PARKED[s.kind] || PARKED.any), y = s.y ?? floorAt(s.x, s.z, 5, 1.5), v = G.fleet.spawn(t, s.x, y, s.z, s.yaw + (t === 'bike' ? 0.5 : 0), { asleep: true }); v.spot = s; s.car = v; v.locked = Math.random() < 0.7; } else if (s.used && d > 260) s.used = false; }
    // abandoned vehicles
    for (const v of [...G.fleet.list]) { if (v.npc || v.driver || v.keep || v.spot || v.towed || v === G.player.lastVeh && Math.hypot(v.p.x - c.x, v.p.z - c.z) < 330) continue; const d = Math.hypot(v.p.x - c.x, v.p.z - c.z), old = (v.idle = (v.idle || 0) + 0.12); if (d > 230 || (d > 90 && old > 40 && this.hidden(v.p.x, v.p.y, v.p.z)) || (v.dead && old > 55 && this.hidden(v.p.x, v.p.y, v.p.z))) G.fleet.remove(v); }
    this.fresh = false;
  }
  drop(v) { this.release(v.npc, v); const i = this.auto.indexOf(v); if (i >= 0) this.auto.splice(i, 1); G.fleet.remove(v); }
  /** Stop driving this car for its owner; somebody else has taken over. */
  quit(v) { if (v.npc) this.release(v.npc, v); const i = this.auto.indexOf(v); if (i >= 0) this.auto.splice(i, 1); v.ind = 0; }
  clear() { for (const v of [...this.auto]) if (!v.keep) this.drop(v); for (const s of this.spots) if (s.car && !s.car.driver && !s.car.keep) { const v = s.car; s.car = null; v.spot = null; G.fleet.remove(v); } for (const v of [...G.fleet.list]) if (!v.keep && !v.driver && !v.npc) G.fleet.remove(v); }

  /** Pull the driver out through the given door. */
  eject(v, side, by) {
    const n = v.npc; if (!n) return null; this.quit(v); v.npc = null; v.throttle = 0; if (n.dead) return null; const p = v.doorAt(side, v1.clone()), c = pushCircle(p.x, p.z, 0.3, v.y + 0.2, v.y + 1.6, 0.4), look = this.looks[n.look]?.look || civilian(), cop = v.type === 'police'; const ped = G.peds.add(look, c.x, Math.max(floorAt(c.x, c.z, v.y + 0.7, 0.6), waveAt(c.x, c.z) - 1), c.z, v.yaw - side * Math.PI / 2, { cop, role: cop ? 'cop' : 'civ' }); ped.ghostCar = v; if (by) { ped.human.update(0.01); ped.knock(v.X.x * side * 2.6 + v.v.x * 0.5, 1.3, v.X.z * side * 2.6 + v.v.z * 0.5, 1); ped.after = cop ? 'fight' : Math.random() < 0.22 ? 'fight' : 'flee'; ped.foe = by; ped.lostCar = v; bus.emit('carjack', { v, ped, by }); if (by.isPlayer) G.peds.shout(ped, 'jacked'); } return ped;
  }
  /** Bullets, fists or fire have reached an occupied car. */
  shotAt(v, by, x, y, z, dmg) {
    const n = v.npc; if (!n) return; bus.emit('npcCarHit', { v, by }); if (dmg && n.hp !== undefined) { v.toWorld(v.spec.wheelAt?.[0] ?? 0, (v.spec.wheelAt?.[1] ?? 0.9) + 0.15, (v.spec.wheelAt?.[2] ?? 0) - 0.55, v1); const d = Math.hypot(v1.x - x, v1.y - y, v1.z - z); if (d < 1.0) { n.hp -= dmg * (n.tough || 1); if (n.hp <= 0 && !n.dead) { n.dead = true; n.out = true; v.horn = 3.5; v.throttle = 0; v.steer = rand(-0.4, 0.4); this.release(n, v); bus.emit('driverDown', { v, by }); } } } if (n.auto && !n.dead) { n.panic = Math.max(n.panic, 12); n.pause = 0; }
  }
  alarm(x, z, r, by) { for (const v of this.auto) { const d = Math.hypot(v.p.x - x, v.p.z - z); if (d < r && v.npc && by?.veh !== v && v.type !== 'police') { if (Math.random() < 0.8) v.npc.panic = Math.max(v.npc.panic, rand(5, 11)); } } }

  /* ---------------------------------------------------------------- driving */

  choose(b) { const o = b.seg.next || []; if (!o.length) { b.nxt = null; return; } let s = 0; for (const k of o) s += k.turn === 'S' ? 3 : k.turn === 'U' ? 0.2 : 1; s *= Math.random(); b.nxt = o[o.length - 1]; for (const k of o) if ((s -= k.turn === 'S' ? 3 : k.turn === 'U' ? 0.2 : 1) <= 0) { b.nxt = k; break; } }
  release(b, v) { if (b?.res) { const a = b.res.node.busy, i = a.findIndex((e) => e.v === v); if (i >= 0) a.splice(i, 1); b.res = null; } }
  /** Claim a path through a junction if nothing that crosses it is under way. */
  reserve(n, k, v, b) { for (let i = n.busy.length - 1; i >= 0; i--) { const e = n.busy[i]; if (e.v.gone || e.v.dead || e.v.npc !== e.b || (e.b.seg !== e.k && e.b.nxt !== e.k) || G.time - e.t > 16) { if (e.b.res === e.k) e.b.res = null; n.busy.splice(i, 1); } } if (n.busy.some((e) => e.v !== v && k.conf.has(e.k))) return false; for (const o of this.auto) { const q = o.npc; if (o !== v && q?.seg === k.to && q.s < v.spec.half[2] * 2 + 3 && o.speed < 1.5) return false; } n.busy.push({ v, b, k, t: G.time }); b.res = k; return true; }

  think(v, b, dt) {
    const f = Math.max(0, v.fwd), hz = v.spec.half[2]; if (b.dead) { v.throttle = 0; v.hand = v.speed < 4; return; } if (v.fire > 0 && v.speed < 9) { this.abandon(v); return; } if (v.Y.y < 0.3 && v.speed < 1) { b.flipT = (b.flipT || 0) + dt; if (b.flipT > 2.5) this.abandon(v); return; }
    if (b.rage > 0 && v.speed < 1.2) { b.rage -= dt; v.throttle = 0; v.hand = true; if (b.rage <= 0) { const p = this.eject(v, 1, null); if (p) { p.aggro(G.player); G.peds.shout(p, 'rage'); } } return; }
    let seg = b.seg; const pr = project(seg, v.p.x, v.p.z, b.s, 16); b.s = pr.s; if (pr.d > 9) { b.lostT = (b.lostT || 0) + dt; if (b.lostT > 5) this.relane(v, b); } else b.lostT = 0;
    if (seg.len - b.s < 0.5 && b.nxt) { if (seg.link) { b.seg = seg.to; b.s = 0; this.choose(b); this.release(b, v); } else { b.seg = b.nxt; b.s = 0; b.nxt = b.seg.to; } seg = b.seg; }
    const look = 4.8 + f * 0.52, ah = b.s + look; if (ah <= seg.len || !b.nxt) sampleLine(seg, Math.min(seg.len, ah), P); else sampleLine(b.nxt, Math.min(b.nxt.len, ah - seg.len), P); const off = b.off; const lx = steerTo(v, P.x + P.tz * off, P.z - P.tx * off), end = seg.len - b.s, slow = b.panic > 0 ? 1.65 : 1; b.panic = Math.max(0, b.panic - dt); b.pause = Math.max(0, b.pause - dt);
    let v0 = Math.min(26, seg.speed * b.f * slow); if (!seg.link && b.nxt) v0 = Math.min(v0, Math.sqrt((b.nxt.speed * slow) ** 2 + 2 * 3 * Math.max(0, end - 2))); if (seg.edge && !seg.edge.grid) { b.bt = (b.bt || 0) - dt; if (b.bt < 0) { b.bt = 0.2; b.bend = bendSpeed(seg, b.s, v, 40, 0.42); } v0 = Math.min(v0, b.bend); } if (U.uWet.value > 0.5) v0 *= 0.9; if (b.pause > 0) v0 = 0.01;
    v.ind = !seg.link && end < 34 && b.nxt ? (b.nxt.turn === 'L' ? 1 : b.nxt.turn === 'R' ? 2 : 0) : seg.link ? (seg.turn === 'L' ? 1 : seg.turn === 'R' ? 2 : 0) : 0; if (b.pause > 0.4) v.ind = 3;
    // traffic lights and right of way
    let gap = 99, lv = 0, queue = false; const stopAt = end - hz - 0.5; if (!seg.link && b.nxt && b.panic <= 0 && stopAt < 6 + (f * f) / 7) { const k = b.nxt, n = k.node, sg = signalFor(n, k.axis); let stop = sg === 0 || (sg === 1 && stopAt > (f * f) / 11); if (!stop && b.res !== k && !this.reserve(n, k, v, b)) stop = true; if (stop && stopAt > -1.5) { gap = Math.max(0.2, stopAt + 1.7); queue = true; } }
    // whatever is in the way along the arc we are about to drive
    const reach = 9 + f * 2.1, k2 = lx / (look * look); let who = null; for (const o of G.fleet.list) { if (o === v) continue; const dx = o.p.x - v.p.x, dz = o.p.z - v.p.z; if (dx * dx + dz * dz > (reach + 7) ** 2 || Math.abs(o.p.y - v.p.y) > 3) continue; const fz = dx * v.Z.x + dz * v.Z.z; if (fz < 0) continue; const fx = dx * v.X.x + dz * v.X.z, c = Math.abs(v.Z.x * o.Z.x + v.Z.z * o.Z.z), s = Math.sqrt(Math.max(0, 1 - c * c)), ow = c * o.spec.half[0] + s * o.spec.half[2], ol = c * o.spec.half[2] + s * o.spec.half[0], g = fz - hz - ol; if (g > reach || Math.abs(fx - k2 * fz * fz) > v.spec.half[0] + ow + 0.22) continue; if (g < gap) { gap = g; lv = Math.max(0, o.v.x * v.Z.x + o.v.z * v.Z.z); who = o; queue = !!o.npc?.auto; } }
    for (const p of G.peds.near(v.p.x, v.p.z, reach)) { const dx = p.x - v.p.x, dz = p.z - v.p.z, fz = dx * v.Z.x + dz * v.Z.z; if (fz < 0 || p.veh || Math.abs(p.y - v.y) > 2) continue; const fx = dx * v.X.x + dz * v.X.z; if (Math.abs(fx - k2 * fz * fz) > v.spec.half[0] + 0.6) continue; const g = fz - hz - 0.7; if (g < gap) { if (b.panic > 0 && p.isPlayer) continue; gap = g; lv = 0; who = p; queue = false; } }
    const a = 2.7 * b.f, sS = 2.1 + Math.max(0, f * 1.0 + (f * (f - lv)) / (2 * Math.sqrt(a * 4.4))), acc = a * (1 - Math.pow(f / Math.max(0.5, v0), 4) - (sS / Math.max(gap, 0.3)) ** 2);
    if (acc > 0) { v.throttle = clamp(acc / v.spec.accel + 0.04 + f * 0.004, 0, 0.8); v.hand = false; } else { v.throttle = -clamp(-acc / v.spec.brake, 0, 1); if (f < 0.5) { v.throttle = 0; v.hand = true; } else v.hand = false; }
    // impatience
    if (f < 0.6 && gap < 6) { b.stuck += dt; if (!queue) { b.wait += dt; b.honk -= dt; if (b.wait > 1.4 && b.honk < 0) { b.honk = rand(1.5, 5); v.horn = rand(0.18, 0.7); if (who?.isPlayer && Math.random() < 0.4) G.peds.shout(v, 'move'); } if (b.wait > 4.5 && who && !who.human) { b.offT = 5; } } } else { b.wait = Math.max(0, b.wait - dt); if (f > 2) b.stuck = 0; }
    if (b.offT > 0) { b.offT -= dt; const s = who && who.p ? Math.sign((who.p.x - v.p.x) * v.X.x + (who.p.z - v.p.z) * v.X.z) : 0; b.side ||= s > 0.3 ? -1 : 1; b.off += clamp(b.side * 3.4 - b.off, -3 * dt, 3 * dt); if (f < 0.6 && gap < 1.6) { v.hand = false; v.throttle = -0.5; v.steer = -b.side * 0.8; } else if (f < 3) { v.hand = false; v.throttle = Math.max(v.throttle, 0.25); } } else { b.off += clamp(-b.off, -1.6 * dt, 1.6 * dt); b.side = 0; } if (b.panic > 0 && b.stuck > 3.5) this.abandon(v);
  }
  /** Give up on the car and run. */
  abandon(v) { const p = this.eject(v, 1, null); if (p) { p.scare(v.p.x, v.p.z, 14); } v.hand = true; }
  relane(v, b) { let best = null, bd = 60; for (const p of this.pts) { const dx = p.x - v.p.x, dz = p.z - v.p.z, d = Math.hypot(dx, dz) + (1 - (p.tx * v.Z.x + p.tz * v.Z.z)) * 6; if (d < bd) { bd = d; best = p; } } b.lostT = 0; if (best) { this.release(b, v); b.seg = best.l; b.s = best.s; this.choose(b); } }

  update(dt) {
    if (this.enabled) this.populate(dt); for (const v of [...this.auto]) { const b = v.npc; if (!b?.auto || v.gone || v.dead) { this.quit(v); if (v.dead && b) v.npc = null; continue; } if (v.asleep) v.wake(); this.think(v, b, dt); }
    if (G.time > (this.tune || 0)) { const c = G.camera.position, v = this.auto.find((o) => o.spec.jingle && !o.npc?.panic && Math.hypot(o.p.x - c.x, o.p.z - c.z) < 60); this.tune = G.time + (v ? 24 : 1); if (v) G.audio?.jingle(v); } // you hear it before you see it
    for (const v of G.fleet.list) if (v.alarm > 0) { v.alarm -= dt; v.ind = 3; if ((v.alarm % 0.9) > 0.45) v.horn = 0.05; if (v.alarm <= 0) v.ind = 0; }
  }
}
void box;
