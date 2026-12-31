import * as THREE from 'three';
import { G, bus, ease } from '../core/ctx.js';
import { TAU, angleDelta, clamp, damp, lerp, money, pick, rand, smooth } from '../core/util.js';
import { addCollider, boxCircle, floorAt, pushCircle, sat } from '../world/colliders.js';
import { groundNormal, heightAt } from '../world/terrain.js';
import { waveAt } from '../gfx/water.js';
import { poi, pools } from '../world/city.js';
import { ballGeo, dolphinGeo, duckGeo } from '../world/wonders.js';
import { Slide, Swing, Trolleys, Wheel, Zip } from './rides.js';
import { COURSES, Courses } from './courses.js';
import { clock } from './race.js';

/**
 * Fun and games: everything on the island that bounces, spins, squirts, sings or floats.
 * None of it can be lost, and all of it can be done again.
 */
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), n3 = V(), a = V(), b = V(), c = V(), e = new THREE.Euler(0, 0, 0, 'YXZ'), m = new THREE.Matrix4(), q = new THREE.Quaternion(), box = {}, TEAL = [0.15, 1.1, 0.95], off = (o, x, z) => Math.hypot(o.x - x, o.z - z);
const FLASH = [[3.2, 0.7, 0.5], [3.0, 1.9, 0.4], [0.5, 2.6, 2.2], [0.8, 1.1, 3.4], [2.8, 0.7, 2.4], [2.6, 2.5, 2.2], [0.8, 2.9, 0.7]];
const CRATER = { x: -40, z: -520, r: 84 }, KETTLE = { x: -486, z: -322, r: 26 };

export class Play {
  constructor(h) {
    this.h = h; const S = (this.S = G.world.spots), mat = G.world.staticMat; this.best = {}; this.tramps = S.tramps; this.jets = S.geysers.map((g) => ({ ...g, on: 0, acc: 0 })); this.row = 0; this.flight = null; this.shells = []; this.sky = 0; this.told = {}; this.standT = 0;
    this.chute = S.rides.find((r) => r.id === 'whoosh'); this.slide = new Slide(this.chute.path, () => this.slid()); this.swing = new Swing(S.swing, (P) => { this.flight = { x: P.x, z: P.z, t: 0 }; }); this.wheel = new Wheel(() => this.rode()); this.zips = S.zips.map((z) => { const k = new Zip(z, () => this.zipped(k)); return k; }); this.trolleys = new Trolleys(this.zips); this.courses = new Courses(this);
    const mesh = (geo, shadow = true) => { const k = new THREE.Mesh(geo, mat); k.castShadow = shadow; k.receiveShadow = true; G.scene.add(k); return k; }, many = (geo, n) => { const k = new THREE.InstancedMesh(geo, mat, n); k.castShadow = true; k.frustumCulled = false; k.count = 0; k.visible = false; G.scene.add(k); return k; };
    this.ball = { p: V(S.pitch.x, S.pitch.y + 1.7, S.pitch.z), v: V(), q: new THREE.Quaternion(), r: 1.7, in: 0, lost: 0, mesh: mesh(ballGeo()) }; this.ball.mesh.scale.setScalar(1.7); this.goals = 0;
    this.duck = { ...S.duck, mesh: mesh(duckGeo()), t: 0, cd: 0 }; addCollider({ x: S.duck.x, z: S.duck.z, r: 3.3, y0: -4, y1: 3.7 }); this.ducklings = many(duckGeo(), pools.length * 2); this.pod = { I: many(dolphinGeo(), 3), t: 0, k: 0, side: 1 };
    this.song = { n: 0, seq: [], i: 0, t: 1.5, mode: 'sing' }; G.rise = (x, y, z) => this.rise(x, y, z); bus.on('crash', (ev) => { if (ev.v && off(this.duck, ev.v.p.x, ev.v.p.z) < 10) this.quack(ev.v === G.player.veh ? 'Admiral Waddle looks at you for a long time.' : ''); }); this.pins();
  }

  /* ----------------------------------------------------------------- bookkeeping */

  reset() { this.best = {}; this.row = 0; this.flight = null; this.goals = 0; this.told = {}; this.courses?.reset(); this.song = { n: 0, seq: [], i: 0, t: 1.5, mode: 'sing' }; this.serve(true); this.pins(); }
  saved() { return { best: this.best, told: this.told }; }
  restore(d) { this.best = d?.best || {}; this.told = d?.told || {}; this.pins(); }
  /** What there is to do, for the menu. */
  get list() {
    const B = this.best, S = this.S, sec = (k) => (B[k] ? clock(B[k]) : ''), L = [
      { id: 'whoosh', name: 'The Big Whoosh', x: 132, z: 590, about: 'Climb the tower on the beach and sit down in the chute. Hold {up} to go faster.', best: B.whoosh ? `Best ${B.whoosh.toFixed(1)} seconds` : '' }, { id: 'bounce', name: 'Trampolines', x: 9, z: 580, about: 'Hold {jump} to go higher every time. There are some in the playground too.', best: B.bounce ? `Highest ${B.bounce.toFixed(1)} metres` : '' },
      { id: 'goal', name: 'Giant Football', x: 44, z: 582, about: 'Run at the ball, or walk up and press {use} for a big kick. Cars may play too.', best: B.goal ? `${B.goal} ${B.goal > 1 ? 'goals' : 'goal'}` : '' }, { id: 'wheel', name: 'The Pier Wheel', x: poi.wheel.x, z: poi.wheel.z - 6.4, about: 'Take a seat and look around. Jump out at the top if you dare.', best: B.wheel ? 'Ridden' : '' },
      ...this.zips.map((k) => ({ id: 'zip:' + k.z.id, name: { tower: 'Tower Zip', obs: 'Volcano Zip', lamp: 'Lighthouse Zip', control: 'Airfield Zip', tree: 'Woodland Zip' }[k.z.id], x: k.z.a[0], z: k.z.a[2], about: { tower: 'From the roof of Thorne Tower all the way to the beach. Take the lift.', obs: 'Off the observatory platform and down the side of the volcano.', lamp: 'From the lamp of the lighthouse to the grass.', control: 'From the airfield control tower, over the hangars.', tree: 'From the top of the treehouse.' }[k.z.id], best: B['zip:' + k.z.id] ? 'Done' : '' })),
      { id: 'swing', name: 'The Big Swing', x: S.swing.x, z: S.swing.z, about: 'Hold {up} to swing higher. Let go with {jump} on the way up and see how far you fly.', best: B.swing ? `Longest flight ${Math.round(B.swing)} metres` : '' }, { id: 'kettle', name: 'The Kettles', x: KETTLE.x, z: KETTLE.z, about: 'Stand on the big one and wait.', best: B.kettle ? 'Launched' : '' },
      { id: 'heads', name: 'The Humming Heads', x: S.ring.x, z: S.ring.z, about: 'Hum their tune back to them. They light up in order.', best: B.heads ? 'They like you' : '' }, { id: 'glory', name: 'Hoop of Glory', x: 843, z: 340, about: 'Drive off the big ramp and through the ring at the Crumple Zone.', best: B.glory ? `${B.glory} times through` : '' },
      ...COURSES.map((k) => ({ id: k.id, name: k.name, x: k.pts[0][0], z: k.sea ? k.pts[0][1] : k.pts[0][2], about: k.about, best: B[k.id] ? 'Best ' + sec(k.id) : '' })), { id: 'duck', name: 'Admiral Waddle', x: this.duck.x, z: this.duck.z, about: 'Sound your horn beside the giant duck and wait for the answer.', best: B.duck ? 'Saluted' : '' },
    ]; for (const l of L) l.about = l.about.replace(/\{(\w+)\}/g, (_, k) => G.ui.key(k)); return L;
  }
  get tried() { return this.list.reduce((n, l) => n + (l.best ? 1 : 0), 0); }
  /** Something was finished for the first time, or better than before. */
  done(k) { this.pins(); this.h.save(); const L = this.list; if (!this.best.all && L.every((l) => l.best)) { this.best.all = 1; G.explore.later(5, () => { G.ui.card('pass', 'You have played everything', 'The island is all yours', 5, [['Bonus', money(5000)]]); G.audio.ui('pass'); bus.emit('cash', { n: 5000, why: 'play' }); this.show(24); }); } void k; }
  /** First time pays, a record pays a little. */
  prize(k, value, first, again = 0, better = (o, v) => v > o) { const old = this.best[k], isNew = old === undefined, up = isNew || better(old, value); if (up) this.best[k] = value; const n = isNew ? first : up ? again : 0; if (n) bus.emit('cash', { n, why: 'play' }); if (up) this.done(k); return isNew ? 'first' : up ? 'best' : ''; }
  pins() { const P = (id, x, z, o = {}) => G.ui.blip('fun:' + id, { x, z, kind: 'balloon', col: this.best[id] ? '#8fe3d2' : '#ffb3c9', near: 200, quiet: true, k: 1, ...o }); P('whoosh', 132, 590); P('swing', this.S.swing.x, this.S.swing.z); P('kettle', KETTLE.x, KETTLE.z); P('bounce', 9, 588); for (const z of this.zips || []) P('zip:' + z.z.id, z.z.a[0], z.z.a[2], { near: 110 }); G.ui.blip('fun:ball', { ref: this.ball, x: this.ball.p.x, z: this.ball.p.z, kind: 'dot', col: '#ffd23c', near: 160, quiet: true }); }

  update(dt) {
    const P = G.player; this.swing.idle(dt); if (this.zips.some((z) => z.who || z.drawn)) { this.trolleys.draw(); for (const z of this.zips) z.drawn = !!z.who; } this.waddle(dt); if (!G.started) return; this.fireworks(dt); if (G.cutscene) return;
    this.springs(dt, P); this.geysers(dt, P); this.football(dt, P); this.heads(dt, P); this.glory(P); this.courses.update(dt); this.dolphins(dt, P); this.cave(); if (this.flight) this.measure(dt, P); if (G.control && !P.veh && P.state === 'foot' && !G.explore.script && !G.act.script && !P.swim) this.offer(P);
  }

  /* ----------------------------------------------------------------- rides */

  offer(P) {
    const near = (o, r, h = 1.7) => off(o, P.x, P.z) < r && Math.abs(o.y - P.y) < h, ask = (s, trip) => { G.ui.prompt(`${G.ui.key('use')} ${s}`); if (G.input.take('use')) trip.start(P); }, S = this.S.swing;
    if (near(this.chute.at, 3.3)) ask(`Slide down${this.best.whoosh ? `. Best ${this.best.whoosh.toFixed(1)} seconds` : ''}`, this.slide); else if (near(S, 2.9, 2.4)) ask('Sit on the swing', this.swing); else if (near(this.wheel.at, 2.7)) ask('Ride the big wheel', this.wheel); else for (const z of this.zips) if (near({ x: z.z.a[0], y: z.z.floor, z: z.z.a[2] }, 2.1)) { ask(z.z.name[0].toUpperCase() + z.z.name.slice(1), z); break; }
    if (this.swing.who === P && !this.told.swing) { this.told.swing = 1; G.ui.help(`Hold ${G.ui.key('up')} to swing higher. ${G.ui.key('jump')} lets go: try it on the way up. ${G.ui.key('enter')} gets off.`, 9); } if (this.slide.who === P && P.state === 'ride' && !this.told.slide) { this.told.slide = 1; G.ui.help(`Hold ${G.ui.key('up')} to lie flat and go faster. ${G.ui.key('left')} ${G.ui.key('right')} climb the walls.`, 7); }
  }
  slid() { const t = this.slide.won; if (!t) return; const r = this.prize('whoosh', t, 200, 50, (o, v) => v < o), rec = t < 19 && !this.best.record; G.ui.toast(`Whoosh! ${t.toFixed(1)} seconds${r === 'best' ? '. Your best yet' : ''}`, 'good'); if (rec) { this.best.record = 1; bus.emit('cash', { n: 500, why: 'play' }); G.explore.later(2.2, () => { G.ui.toast('You beat the record of nineteen seconds!', 'good'); G.audio.ui('pass'); this.show(5); }); } G.audio.ui('check'); }
  rode() { if (this.wheel.turned > 3) { if (this.prize('wheel', 1, 100) === 'first') { G.audio.ui('check'); G.ui.toast('What a view. Come back when it is dark.', 'good'); } } }
  zipped(k) { if (!k.won) return; const r = this.prize('zip:' + k.z.id, 1, 200); G.audio.ui('check'); G.ui.toast(r ? 'Zipped it!' : pick(['Again!', 'Smooth landing.', 'Still the best way down.']), 'good'); G.explore.party(G.player.x, G.player.y + 1.2, G.player.z, 0.4); }
  /** How far he got from the swing before touching anything. */
  measure(dt, P) { const f = this.flight; f.t += dt; if (P.veh || P.dead || P.state === 'rag' || P.state === 'ride') { this.flight = null; return; } if (f.t < 0.35 || !(P.state === 'foot' && (P.grounded || P.swim))) { f.d = off(f, P.x, P.z); if (f.d > 25) G.ui.prompt(`${Math.round(f.d)} metres`); return; } const d = off(f, P.x, P.z); this.flight = null; if (d < 6) return; const r = this.prize('swing', d, 150, 60); G.ui.toast(`You flew ${Math.round(d)} metres${r === 'best' ? '. A new record' : ''}`, 'good'); G.audio.ui('check'); if (r) G.explore.party(P.x, P.y + 1.4, P.z, 0.4); }

  /* ----------------------------------------------------------------- trampolines */

  tramp(P, extra) { for (const t of this.tramps) if (Math.abs(t.x - P.x) < t.r + extra && off(t, P.x, P.z) < t.r + extra) return t; return null; }
  /** Over a trampoline the jump key means higher, not the glider. */
  springy(P) { const t = this.tramp(P, 0.7); return !!t && P.y > t.y - 0.4 && P.y < t.y + 14; }
  springs(dt, P) {
    const t = P.state === 'foot' ? this.tramp(P, 0.7) : null; if (!t || P.y < t.y - 0.4) { this.standT = 0; if (this.row && P.grounded) this.row = 0; return; }
    if (P.grounded && Math.abs(P.y - t.y) < 0.4) { this.standT += dt; if (this.standT > 0.1) this.bounce(P, 4.5); } else if (!P.grounded && ease(1, 0) && Math.hypot(P.wx, P.wz) < 0.5) { P.v.x += ((t.x - P.x) * 1.5 - P.v.x * 1.4) * dt; P.v.z += ((t.z - P.z) * 1.5 - P.v.z * 1.4) * dt; }
    if (this.row < 3 && G.control && !this.told.hop) G.ui.prompt(`Hold ${G.ui.key('jump')} to go higher`);
  }
  /** Called whenever he lands. True if whatever he landed on threw him back up. */
  bounce(P, v, water) {
    const t = water ? null : this.tramp(P, 0.1); if (!t || Math.abs(P.y - t.y) > 0.5 || P.dead) { this.row = 0; return false; } const hold = G.control !== false && G.input.down('jump'), up = hold ? clamp(v * 1.02 + 2.6, 8, t.pow) : clamp(v * 0.86, 5.6, t.pow * 0.72); if (hold) this.told.hop = 1;
    P.vy = up; P.grounded = false; P.airT = 0.02; P.pos.y = t.y + 0.04; P.feather = true; P.sneak = false; this.standT = 0; this.row++; const H = P.human; H.landT = 0.3; if (hold && up > 9) P.somersault(this.row % 4 === 3 ? -1 : up > 16 ? 2 : 1, (up / 15) * 1.7); G.audio.at('boing', P.pos, 0.9, 0.75 + up / 17); for (let i = 0; i < 6; i++) { const k = rand(TAU); G.fx.dust(P.x + Math.cos(k) * 0.5, t.y, P.z + Math.sin(k) * 0.5, 0.35, [0.7, 0.68, 0.62]); }
    const h = (up * up) / 30; if (h > (this.best.bounce || 0) + 0.2) { const first = !this.best.bounce; this.best.bounce = h; if (first) this.done('bounce'); } const pay = { 5: 25, 10: 50, 20: 100, 40: 200 }[this.row]; if (pay) { G.ui.toast(`${this.row} bounces in a row`, 'good'); bus.emit('cash', { n: pay, why: 'play' }); if (this.row > 9) G.explore.party(P.x, P.y + 1.5, P.z, 0.5); } return true;
  }

  /* ----------------------------------------------------------------- hot springs */

  geysers(dt, P) {
    const C = G.camera.position; for (const g of this.jets) {
      if (off(g, C.x, C.z) > 260) { g.on = 0; continue; } const ph = (G.time + g.ph) % g.T, big = g.pow > 20, dur = big ? 1.8 : 1.25, was = g.on, soon = g.T - ph; g.on = ph < dur ? 1 : 0;
      if (!g.on) { if (soon < 1.4) { g.acc += dt * 26; while (g.acc > 1) { g.acc--; G.fx.add({ x: g.x + rand(-0.4, 0.4), y: g.y - 0.1, z: g.z + rand(-0.4, 0.4), vx: rand(-1, 1), vy: rand(1.5, 4.5), vz: rand(-1, 1), life: rand(0.3, 0.7), s0: 0.1, s1: 0.5, type: 4, a: 0.5, grav: 9 }); } if (big) G.cam.shakeAt(g.x, g.y, g.z, dt * 1.7, 24); } else if (Math.random() < dt * 5) G.fx.smoke(g.x, g.y + 0.2, g.z, { g: 0.9, a: 0.2, s0: 0.5, s1: 2.6, life: 2.4, up: 1.4 }); continue; }
      if (!was) { G.audio.at('steam', g, big ? 3 : 1.6); G.audio.at('whoosh', g, big ? 2 : 1); g.acc = 0; } const k = smooth(dur, dur * 0.45, ph); g.acc += dt * (big ? 190 : 110); while (g.acc > 1) { g.acc--; G.fx.add({ x: g.x + rand(-0.25, 0.25), y: g.y, z: g.z + rand(-0.25, 0.25), vx: rand(-1.5, 1.5), vy: g.pow * rand(0.7, 1.08) * (0.3 + 0.7 * k), vz: rand(-1.5, 1.5), life: rand(1.1, 2), s0: big ? 0.5 : 0.35, s1: big ? 3 : 1.9, type: 4, a: 0.5, grav: 14, drag: 0.12, floor: g.y - 1 }); } if (Math.random() < dt * 14) G.fx.smoke(g.x, g.y + g.pow * 0.5, g.z, { g: 0.95, a: 0.25, s0: 1.2, s1: 6, life: 2.6 });
      if (P.state === 'foot' && !P.veh && off(g, P.x, P.z) < g.r && P.y < g.y + 1.8 && P.y > g.y - 1.6 && P.vy < g.pow * 0.5) this.launch(P, g.pow);
      for (const v of G.fleet.list) if (off(g, v.p.x, v.p.z) < g.r + 1.2 && v.y < g.y + 1.4 && v.v.y < 4) { v.wake(); v.v.y = g.pow * 0.52 * clamp(1500 / v.spec.mass, 0.5, 1); v.w.x += rand(-0.7, 0.7); v.w.z += rand(-0.7, 0.7); }
    }
  }
  launch(P, pow) { P.vy = pow; P.grounded = false; P.airT = 0.05; P.pos.y += 0.1; P.feather = true; P.sneak = false; if (pow > 20) { P.somersault(2, 2.4); G.cam.shake(0.3); } P.human.play('cheer', 1.2); G.audio.at('whoosh', P.pos, 1); if (pow > 20 && this.prize('kettle', 1, 150) === 'first') { G.ui.toast('The Kettle has boiled!', 'good'); G.audio.ui('check'); } }
  /** Warm air for the glider: how fast it lifts at this spot, or nothing. */
  rise(x, y, z) {
    for (const g of this.jets) if (g.on && y < g.y + (g.pow * g.pow) / 24 && off(g, x, z) < g.r + 2.2) return 15;
    let d = off(CRATER, x, z); if (d < CRATER.r && y < 335) return 0.3 + 6.7 * smooth(CRATER.r, 58, d); if (off(KETTLE, x, z) < KETTLE.r && y < 62) return 3.4; for (const [sx, sy, sz] of poi.steam) if (Math.hypot(sx - x, sz - z) < 13 && y > sy - 3 && y < sy + 110) return 8.5; void d; return 0;
  }

  /* ----------------------------------------------------------------- the giant ball */

  /** Put the ball back on the spot. */
  serve(quiet) { const B = this.ball, S = this.S.pitch; if (!B) return; B.p.set(S.x, S.y + (quiet ? 1.7 : 11), S.z); B.v.set(0, 0, 0); B.in = 0; B.lost = 0; }
  football(dt, P) {
    const B = this.ball, C = G.camera.position, S = this.S.pitch, r = B.r; if (off(B.p, C.x, C.z) > 320 && off(S, C.x, C.z) > 320) { B.mesh.visible = false; return; } B.mesh.visible = true; const n = Math.min(4, Math.max(1, Math.ceil(dt / 0.012))), h = dt / n, p = B.p, v = B.v; this.kickT = Math.max(0, (this.kickT || 0) - dt);
    for (let i = 0; i < n; i++) {
      v.y -= 9.5 * h; const dr = Math.exp(-0.22 * h); v.multiplyScalar(dr); p.addScaledVector(v, h); const f = floorAt(p.x, p.z, p.y - r * 0.45, 0.35), wl = waveAt(p.x, p.z);
      if (p.y - r < f) { p.y = f + r; if (v.y < 0) { if (v.y < -2.4) G.audio.at('boing', p, clamp(-v.y / 14, 0.15, 0.7), 0.55); v.y = v.y < -1 ? -v.y * 0.64 : 0; } const k = Math.exp(-0.5 * h); v.x *= k; v.z *= k; groundNormal(p.x, p.z, n3); if (n3.y < 0.985) { v.x += n3.x * 9 * h; v.z += n3.z * 9 * h; } }
      if (wl > f && p.y - r * 0.6 < wl) { v.y += (wl - (p.y - r * 0.6)) * 26 * h; v.y *= Math.exp(-2.6 * h); v.x *= Math.exp(-0.45 * h); v.z *= Math.exp(-0.45 * h); }
      const k = pushCircle(p.x, p.z, r * 0.94, p.y - r * 0.55, p.y + r * 0.55, 0.15); if (k.hit) { p.x = k.x; p.z = k.z; const vn = v.x * k.nx + v.z * k.nz; if (vn < 0) { v.x -= 1.6 * vn * k.nx; v.z -= 1.6 * vn * k.nz; if (vn < -3) G.audio.at('boing', p, 0.4, 0.7); } }
    }
    this.nudge(P, B); for (const o of G.fleet.list) { if (off(o.p, p.x, p.z) > o.spec.half[2] + r + 1.5 || p.y - r > o.y + o.spec.half[1] * 2 || p.y + r < o.y) continue; if (!boxCircle(o.planBox(box), p.x, p.z, r)) continue; const mx = -sat.nx, mz = -sat.nz; p.x += mx * sat.depth; p.z += mz * sat.depth; o.velAt(a.set(sat.px - o.p.x, 0, sat.pz - o.p.z), b); const close = (b.x - v.x) * mx + (b.z - v.z) * mz; if (close > 0) { v.x += mx * close * 1.55; v.z += mz * close * 1.55; v.y += Math.min(8, close * 0.34); if (close > 2) G.audio.at('boing', p, clamp(close / 16, 0.3, 1), 0.6); } }
    const sp = v.length(); if (sp > 34) v.multiplyScalar(34 / sp); const roll = Math.hypot(v.x, v.z); if (roll > 0.02) B.q.premultiply(q.setFromAxisAngle(c.set(v.z / roll, 0, -v.x / roll), (roll / r) * dt)); B.mesh.position.copy(p); B.mesh.quaternion.copy(B.q); this.score(dt, B, S, P);
  }
  /** He dribbles by running into it; E gives it a proper boot. */
  nudge(P, B) {
    if (P.veh || P.state !== 'foot') return; const p = B.p, v = B.v, dx = p.x - P.x, dz = p.z - P.z, D = Math.hypot(dx, dz) || 0.01, low = P.y < p.y + B.r && P.y + 1.7 > p.y - B.r; if (!low) return; const nx = dx / D, nz = dz / D, min = B.r * (P.y < p.y - 0.8 ? 0.86 : 0.98) + 0.28;
    if (D < min) { if (P.y > p.y + 0.7) { P.vy = 8.5; P.grounded = false; P.airT = 0.05; P.feather = true; v.y -= 3; G.audio.at('boing', p, 0.7, 0.8); return; } const g = min - D; p.x += nx * g; p.z += nz * g; const vn = (P.v.x - v.x) * nx + (P.v.z - v.z) * nz; if (vn > 0) { v.x += nx * vn * 1.45; v.z += nz * vn * 1.45; v.y += Math.min(3, vn * 0.36); if (vn > 1.5 && this.kickT <= 0) { this.kickT = 0.3; G.audio.at('boing', p, clamp(vn / 10, 0.2, 0.6), 0.62); } } }
    if (D < min + 1.5 && G.control) { G.ui.prompt(`${G.ui.key('use')} Kick it`); if (G.input.take('use')) { let yaw = G.cam.yaw; if (ease(true, false)) for (const gx of [41, 83]) { const w = Math.atan2(gx - p.x, this.S.pitch.z - p.z), k = angleDelta(yaw, w); if (Math.abs(k) < 0.55 && off(this.S.pitch, p.x, p.z) < 45) { yaw += k * 0.85; break; } } P.human.punch = { t: 0, dur: 0.5, side: 1, kind: 'kick' }; P.human.yaw = yaw; v.x = Math.sin(yaw) * 17; v.z = Math.cos(yaw) * 17; v.y = 5.2; G.audio.at('boing', p, 1, 0.5); G.audio.at('punch', p, 0.5); } }
  }
  score(dt, B, S, P) {
    const p = B.p, v = B.v; if (B.in > 0) { const s = Math.sign(p.x - S.x), line = S.x + s * S.hx; p.x = s > 0 ? clamp(p.x, line - 0.4, line + 2.2) : clamp(p.x, line - 2.2, line + 0.4); v.x *= Math.exp(-4 * dt); v.z *= Math.exp(-4 * dt); if ((B.in -= dt) <= 0) this.serve(); return; }
    const past = Math.abs(p.x - S.x) - S.hx; if (past > 0.5 && past < 3 && Math.abs(p.z - S.z) < 4 && p.y < S.y + 4.6) { B.in = 2.8; this.goals++; const first = !this.best.goal; this.best.goal = (this.best.goal || 0) + 1; bus.emit('cash', { n: first ? 250 : 60, why: 'play' }); G.ui.card('yay', 'Goal!', this.goals > 1 ? `${this.goals} so far` : pick(['The crowd goes wild. The crowd is a crab.', 'Straight in the net']), 2.2); G.audio.ui('pass'); G.explore.party(p.x, p.y + 1, p.z, 1.6); if (first || this.goals % 5 === 0) this.show(5); this.done('goal'); return; }
    const out = off(S, p.x, p.z); B.lost = (out > 60 || waveAt(p.x, p.z) > heightAt(p.x, p.z) + 1) && off(p, P.x, P.z) > 22 ? B.lost + dt : 0; if (B.lost > 9) this.serve();
  }

  /* ----------------------------------------------------------------- the stones that hum */

  hum(h, k = 1) { h.glow = k; G.audio.at('hum', h, 3 * k, h.note); for (let i = 0; i < 12 * k; i++) G.fx.add({ x: h.x + Math.sin(h.yaw) * 2.2 + rand(-1, 1), y: h.y + rand(-1, 1), z: h.z + Math.cos(h.yaw) * 2.2 + rand(-1, 1), vx: Math.sin(h.yaw) * rand(0.6, 2.4), vy: rand(0.4, 2), vz: Math.cos(h.yaw) * rand(0.6, 2.4), life: rand(0.7, 1.5), s0: 0.13, s1: 0.04, type: 1, r: 0.4, g: 2.6, b: 2.2, drag: 1 }); }
  heads(dt, P) {
    const R = this.S.ring, H = this.S.heads, S = this.song, d = off(R, P.x, P.z); if (d > 70) return; for (const h of H) { h.glow = damp(h.glow || 0, 0, 1.5, dt); if (h.glow > 0.02) G.fx.frameLight(h.x + Math.sin(h.yaw) * 3.2, h.y, h.z + Math.cos(h.yaw) * 3.2, 9, 0.4 * h.glow, 3 * h.glow, 2.6 * h.glow); }
    if (d > 13.5 || P.veh || P.state !== 'foot') { if ((S.idle = (S.idle ?? 2) - dt) < 0) { S.idle = rand(2.5, 5); this.hum(pick(H), 0.35); } S.mode = 'sing'; S.i = 0; S.t = 1.4; return; }
    const chest = G.explore.chests.find((k) => k.id === 'heads'), solved = !!this.best.heads; let sel = null, bd = 0.46; for (const h of H) { const k = Math.abs(angleDelta(G.cam.yaw, Math.atan2(h.x - P.x, h.z - P.z))); if (k < bd) { bd = k; sel = h; } }
    if (solved && !chest.got && d < 2.6) return; if (sel) G.fx.beacon(sel.x + Math.sin(sel.yaw) * 2.7, heightAt(sel.x, sel.z), sel.z + Math.cos(sel.yaw) * 2.7, 1.5, TEAL, 2.2); const press = () => { if (!sel || !G.control) return false; G.ui.prompt(`${G.ui.key('use')} Hum with this stone`); return G.input.take('use'); };
    if (solved) { if (press()) this.hum(sel); return; } if (!S.seq.length) this.tune(S); if (!this.told.heads) { this.told.heads = 1; G.ui.help(`The stones are humming a tune. Watch which ones light up. Then look at them in the same order and press ${G.ui.key('use')}.`, 12); }
    if (S.mode === 'sing') { G.ui.prompt('Listen and watch'); if ((S.t -= dt) <= 0) { this.hum(H[S.seq[S.i]]); S.i++; S.t = 0.95; if (S.i >= S.seq.length) { S.mode = 'copy'; S.i = 0; S.t = 12; } } return; }
    if ((S.t -= dt) <= 0) { S.mode = 'sing'; S.i = 0; S.t = 0.4; return; } if (!press()) return; this.hum(sel); S.t = 10; if (sel.i !== S.seq[S.i]) { G.ui.toast('Nearly. Listen once more'); S.mode = 'sing'; S.i = 0; S.t = 1.9; return; } if (++S.i < S.seq.length) return;
    S.n++; if (S.n < 3) { G.audio.ui('check'); G.ui.toast(S.n === 1 ? 'They liked that. Here comes a longer one' : 'One more', 'good'); this.tune(S); S.mode = 'sing'; S.i = 0; S.t = 2.4; return; }
    this.best.heads = 1; G.explore.open.add('heads'); bus.emit('cash', { n: 500, why: 'play' }); H.forEach((h, i) => G.explore.later(0.5 + i * 0.16, () => this.hum(h))); G.explore.later(1.8, () => { G.ui.toast('The chest in the middle just clicked open', 'good'); G.audio.ui('treasure'); this.show(5); }); this.done('heads');
  }
  /** A new tune, one note longer than the last. */
  tune(S) { const n = ease(2, 3) + S.n; S.seq = []; while (S.seq.length < n) { const k = (Math.random() * 7) | 0; if (k !== S.seq[S.seq.length - 1]) S.seq.push(k); } }

  /* ----------------------------------------------------------------- the ring at the Crumple Zone */

  glory(P) {
    const R = this.S.rings[0], v = P.veh, p = v ? v.p : P.pos; if (!R || off(R, p.x, p.z) > 60) { this.gz = null; return; } const s = (p.x - R.x) * Math.sin(R.yaw) + (p.z - R.z) * Math.cos(R.yaw), was = this.gz; this.gz = s; if (was === null || was === undefined || Math.sign(was) === Math.sign(s) || !(v || P.state === 'glide')) return;
    if (Math.hypot((p.x - R.x) * Math.cos(R.yaw) - (p.z - R.z) * Math.sin(R.yaw), p.y - R.y) > R.r * ease(1.15, 1)) return; const first = !this.best.glory; this.best.glory = (this.best.glory || 0) + 1; bus.emit('cash', { n: first ? 500 : 150, why: 'play' }); G.ui.card('yay', 'Hoop of Glory', first ? 'Straight through the middle' : pick(['Again! Again!', 'Like threading a needle', 'Nothing but air']), 2.6); G.audio.ui('pass'); G.explore.party(R.x, R.y, R.z, 2); if (first) this.show(8); this.done('glory');
  }

  /* ----------------------------------------------------------------- ducks and dolphins */

  quack(line) { const D = this.duck; if (G.time < D.cd) return; D.cd = G.time + 1.6; D.hop = 1; G.audio.at('quack', { x: D.x, y: 6, z: D.z }, 4); if (line) G.ui.toast(line); }
  waddle(dt) {
    const D = this.duck, C = G.camera.position, P = G.player; D.t += dt; D.hop = damp(D.hop || 0, 0, 2.4, dt); const near = off(D, C.x, C.z) < 1500; D.mesh.visible = near; if (near) { const x = D.x + Math.sin(D.t * 0.21) * 0.4, z = D.z + Math.cos(D.t * 0.17) * 0.4, h = waveAt(x, z), dx = waveAt(x + 2.5, z) - waveAt(x - 2.5, z), dz = waveAt(x, z + 2.5) - waveAt(x, z - 2.5); D.mesh.position.set(x, h - 0.55 + Math.abs(Math.sin(D.hop * 9)) * D.hop * 0.8, z); D.mesh.quaternion.setFromEuler(e.set(0, Math.sin(D.t * 0.045) * 2.4 + 0.6, 0)).premultiply(q.setFromUnitVectors(UP, a.set(-dx * 0.11, 1, -dz * 0.11).normalize())); }
    this.paddle(C); if (!G.started || !G.control) return; const p = P.veh ? P.veh.p : P.pos, d = off(D, p.x, p.z); if (d > 46) return; const hoot = P.veh ? G.input.pressed('use') : d < 15 && P.state === 'foot' && (G.ui.prompt(`${G.ui.key('use')} Salute the Admiral`), G.input.take('use')); if (P.veh && d < 34 && !this.best.duck) G.ui.prompt(`${G.ui.key('use')} Sound your horn`); if (!hoot) return; if (!P.veh && !P.swim) P.human.play('wave', 1.4); G.explore.later(0.5, () => { D.cd = 0; const first = this.prize('duck', 1, 200) === 'first'; this.quack(first ? 'The Admiral returns your salute!' : pick(['Quack.', 'The Admiral approves.', 'Quack, and well said.'])); if (first) { G.audio.ui('check'); this.show(4); } });
  }
  /** Ordinary ducks in the pools on Fern Ridge. */
  paddle(C) { const I = this.ducklings; let n = 0; pools.forEach((o, i) => { if (off(o, C.x, C.z) > 130) return; for (const k of [0, 1]) { const t = this.duck.t * (0.22 + 0.05 * k) + i * 2.1 + k * 2.6, x = Math.sin(t) * 1.5, z = Math.sin(t * 2) * 0.62, yaw = Math.atan2(Math.cos(t) * 1.5, Math.cos(t * 2) * 1.24), cs = Math.cos(o.yaw), sn = Math.sin(o.yaw); q.setFromAxisAngle(UP, o.yaw + yaw); I.setMatrixAt(n++, m.compose(a.set(o.x + x * cs + z * sn, o.y - 0.02 + Math.sin(t * 9) * 0.012, o.z - x * sn + z * cs), q, b.setScalar(k ? 0.075 : 0.1))); } }); I.count = n; I.visible = n > 0; if (n) I.instanceMatrix.needsUpdate = true; }
  /** They love a fast boat. Three of them, leaping one after another. */
  dolphins(dt, P) {
    const D = this.pod, v = P.veh, wet = v && (v.kind === 'boat' || v.kind === 'hover') && v.speed > 9 && heightAt(v.p.x, v.p.z) < -3.5; D.k = damp(D.k, wet ? 1 : 0, wet ? 0.5 : 1.5, dt); if (D.k < 0.35) { D.I.visible = false; D.on = false; return; } if (!D.on) { D.on = true; D.side = Math.random() < 0.5 ? 1 : -1; D.yaw = v ? Math.atan2(v.v.x, v.v.z) : D.yaw; D.was = [0, 0, 0]; if (v) { D.x = v.p.x; D.z = v.p.z; } }
    if (v) { const sp = Math.max(6, Math.hypot(v.v.x, v.v.z)); D.yaw += angleDelta(D.yaw, Math.atan2(v.v.x, v.v.z)) * Math.min(1, 2 * dt); D.x = damp(D.x + Math.sin(D.yaw) * sp * dt, v.p.x, 2, dt); D.z = damp(D.z + Math.cos(D.yaw) * sp * dt, v.p.z, 2, dt); } D.t += dt; const sn = Math.sin(D.yaw), cs = Math.cos(D.yaw); let n = 0;
    for (let i = 0; i < 3; i++) { const T = 2.5, ph = ((D.t + i * 0.62) % T) / T, side = D.side * (6.5 + i * 2.1) * (i === 2 ? -1 : 1), fwd = 7 - i * 3.6, x = D.x + sn * fwd + cs * side, z = D.z + cs * fwd - sn * side, w = waveAt(x, z), arc = Math.sin(ph * Math.PI * 2 - 0.4), y = w - 0.7 + arc * 2.3 * smooth(0.35, 0.8, D.k), pitch = -Math.cos(ph * Math.PI * 2 - 0.4) * 0.95; if (heightAt(x, z) > -2) continue; q.setFromEuler(e.set(pitch, D.yaw, 0)); D.I.setMatrixAt(n++, m.compose(a.set(x, y, z), q, b.setScalar(1.05))); const above = y > w ? 1 : 0; if (above !== D.was[i]) { D.was[i] = above; G.fx.splash(x, w, z, 0.5); if (off(G.camera.position, x, z) < 40) G.audio.at('splash', a, 0.35); } }
    D.I.count = n; D.I.visible = n > 0; D.I.instanceMatrix.needsUpdate = true; if (n && !this.best.pod && D.t > 4) { this.best.pod = 1; G.ui.toast('Dolphins! They want to race'); }
  }
  /** Crystals throw coloured light about. */
  cave() { const K = this.S.grotto, C = G.camera.position; if (off(K, C.x, C.z) > 34) return; K.lights.forEach(([x, y, z, r, g, l], i) => { const k = 0.8 + 0.2 * Math.sin(G.time * 0.9 + i * 2); G.fx.frameLight(x, y, z, 12, r * k, g * k, l * k); }); if (Math.random() < 0.2) G.fx.glow(K.x + rand(-7, 7), K.y + rand(0.6, 5), K.z + rand(-7, 7), rand(0.03, 0.09), 1.4, 1.6, 2.6, rand(0.5, 1.4)); }

  /* ----------------------------------------------------------------- fireworks */

  /** Send up n rockets: over the pier for the evening show, otherwise somewhere he is looking. */
  show(n, pier) { this.sky = Math.max(this.sky, n); this.pier = !!pier; this.next = Math.min(this.next || 0, 0.2); }
  fireworks(dt) {
    const h = G.world.sky.hour, was = this.hour ?? h, C = G.camera.position; this.hour = h; for (const at of [20.6, 21.6, 22.8]) if (was < at && h >= at && h - was < 0.5 && Math.hypot(C.x + 43, C.z - 740) < 1300 && !G.story.active) { this.show(26, true); if (Math.hypot(C.x + 43, C.z - 740) < 800 && !this.told.fw) { this.told.fw = 1; G.ui.toast('Fireworks over the pier!'); } }
    if (this.sky > 0 && (this.next -= dt) <= 0) { this.sky--; this.next = this.pier && this.sky < 9 ? rand(0.1, 0.3) : rand(0.3, 1); let x = rand(-170, 80), y = 1, z = rand(780, 850); if (!this.pier) { const w = G.cam.yaw + rand(-0.55, 0.55), d = rand(85, 140); x = C.x + Math.sin(w) * d; z = C.z + Math.cos(w) * d; y = Math.max(heightAt(x, z), 0, C.y - 20); } this.shells.push({ x, y, z, vx: rand(-4, 4), vy: this.pier ? rand(66, 84) : rand(44, 54), vz: rand(-4, 4), t: rand(1.45, 1.9), kind: (Math.random() * 7) | 0, col: pick(FLASH), two: pick(FLASH) }); G.audio.at('rocket', a.set(x, y + 10, z), 4); }
    for (let i = this.shells.length - 1; i >= 0; i--) { const s = this.shells[i]; s.t -= dt; s.vy -= 13 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt; G.fx.add({ x: s.x, y: s.y, z: s.z, vx: rand(-1, 1), vy: rand(-3, 0), vz: rand(-1, 1), life: rand(0.35, 0.7), s0: clamp(off(s, C.x, C.z) / 90, 0.8, 3.4), s1: 0.2, type: 1, r: 2.4, g: 1.5, b: 0.6, in: 0 }); if (s.t <= 0) { this.shells.splice(i, 1); this.burst(s); } }
  }
  /** Balls, rings, willows, stars, crackles and one that smiles. Sparks are drawn larger far away, so that a show can be seen from the hills. */
  burst(s) {
    const { x, y, z, kind } = s, C = G.camera.position, d = Math.hypot(x - C.x, y - C.y, z - C.z), size = clamp(d / 38, 2, 8), S = d > 170 ? 1.75 : 1.2, w = Math.atan2(x - C.x, z - C.z), rx = Math.cos(w), rz = -Math.sin(w);
    const add = (vx, vy, vz, k, o = {}) => G.fx.add({ x, y, z, vx: vx * S, vy: vy * S, vz: vz * S, life: rand(1.7, 2.5), s0: size, s1: size * 0.3, type: 1, r: k[0], g: k[1], b: k[2], grav: 4.2, drag: 1.25, in: 0, fadeP: 1.25, ...o }), ball = (n, v, k, o) => { for (let i = 0; i < n; i++) { const h = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - h * h), t = i * 2.39996; add(Math.cos(t) * r * v, h * v, Math.sin(t) * r * v, k, o); } }, flat = (u, v, k) => add(rx * u, v, rz * u, k, { life: 2.4 });
    if (kind === 1) { const t = rand(0.6), f = rand(TAU); for (let i = 0; i < 48; i++) { const k = (i / 48) * TAU, r = 31; add(Math.cos(k) * r * Math.cos(f), Math.sin(k) * r * Math.sin(t) + Math.cos(k) * r * Math.sin(f) * 0.4, Math.sin(k) * r * Math.cos(t), s.col); } ball(34, 13, s.two); }
    else if (kind === 2) for (let i = 0; i < 90; i++) { a.randomDirection().multiplyScalar(rand(14, 23)); add(a.x, Math.abs(a.y) * 0.9 + 3, a.z, i % 3 ? [3, 1.7, 0.5] : s.col, { life: rand(2.4, 3.6), grav: 7, s0: size * 0.8 }); }
    else if (kind === 3) { ball(64, 28, s.col); ball(40, 14, s.two); }
    else if (kind === 4) { const Y = [3.2, 2.3, 0.35]; for (let i = 0; i < 40; i++) flat(Math.cos((i / 40) * TAU) * 28, Math.sin((i / 40) * TAU) * 28, Y); for (const e of [-1, 1]) for (let i = 0; i < 6; i++) flat(e * 10 + Math.cos(i * 1.05) * 1.6, 9 + Math.sin(i * 1.05) * 2.6, Y); for (let i = 0; i < 17; i++) { const k = Math.PI * (1.16 + (0.68 * i) / 16); flat(Math.cos(k) * 17, Math.sin(k) * 17 + 1, Y); } }
    else if (kind === 5) { for (let i = 0; i < 10; i++) for (let j = 0; j < 6; j++) { const P = (n) => { const r = n % 2 ? 12.5 : 31, k = (n / 10) * TAU + Math.PI / 2; return [Math.cos(k) * r, Math.sin(k) * r]; }, p = P(i), q2 = P(i + 1), k = j / 6; flat(lerp(p[0], q2[0], k), lerp(p[1], q2[1], k), s.col); } ball(18, 6, s.two); }
    else { ball(96, 27, s.col); if (kind === 6) for (let i = 0; i < 5; i++) G.explore.later(0.9 + i * 0.16, () => { for (let j = 0; j < 12; j++) { a.randomDirection().multiplyScalar(rand(8, 24) * S); G.fx.add({ x: x + a.x, y: y + a.y - 3, z: z + a.z, life: rand(0.08, 0.2), s0: size * 1.3, s1: size * 0.5, type: 1, r: 4, g: 3.6, b: 2.8, in: 0 }); } }); }
    G.fx.glow(x, y, z, size * 9, s.col[0] * 0.8, s.col[1] * 0.8, s.col[2] * 0.8, 0.18); G.fx.light(x, y, z, 190, s.col[0] * 2, s.col[1] * 2, s.col[2] * 2, 0.7); G.explore.later(Math.min(1.2, d / 340), () => G.audio.at('bang', b.set(x, y, z), 9));
  }
}
