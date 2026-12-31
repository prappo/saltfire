import * as THREE from 'three';
import { G, bus } from '../core/ctx.js';
import { money, rgb } from '../core/util.js';
import { floorAt } from '../world/colliders.js';
import { heightAt } from '../world/terrain.js';
import { waveAt } from '../gfx/water.js';

/**
 * Planes, boats, karts and other toys that are always waiting in the same places around the
 * island, free to borrow. Take one and another turns up once you are gone.
 */
const PI = Math.PI, SKY = '#9fd8ff', e = new THREE.Euler(0, 0, 0, 'YXZ');
const DRAFT = { boat: 0.14, speedboat: 0.14, jetski: 0.04, seaplane: 0.34, hover: 0 };

function places() {
  const S = G.world.spots, J = S.jetties, K = S.kart; // beside a jetty: metres along it, metres to its left, and how far to turn
  const by = (i, along, side, turn = 0) => { const j = J[i], s = Math.sin(j.yaw), c = Math.cos(j.yaw); return { x: j.x + s * along + c * side, z: j.z + c * along - s * side, yaw: j.yaw + turn, wet: true }; };
  const grid = (row, col) => ({ x: K.x + col * 2.3, z: K.z + 5 + row * 4.4 + (col > 0 ? 1.8 : 0), yaw: K.yaw, y: K.y });
  return [
    { id: 'puffin', type: 'plane', x: 850, z: 92, yaw: 1.2, color: '#c4302c', icon: 'plane' }, { id: 'puffin2', type: 'plane', x: 890, z: -140, yaw: 0, color: '#1f7f9a', icon: 'plane' }, { id: 'jet', type: 'jet', x: 850, z: 292, yaw: 1.9, color: '#1f4fb0', icon: 'plane' }, { id: 'heli', type: 'heli', x: 846, z: 205, yaw: PI / 2, color: '#d06a3b', icon: 'heli' },
    { id: 'kart1', type: 'kart', ...grid(0, -1), color: '#e2543a', icon: 'wheel' }, { id: 'kart2', type: 'kart', ...grid(0, 1), color: '#f6c531' }, { id: 'kart3', type: 'kart', ...grid(1, -1), color: '#1f8fb0' }, { id: 'kart4', type: 'kart', ...grid(1, 1), color: '#e86aa0' },
    { id: 'stomper', type: 'monster', x: 822, z: 350, yaw: 0, color: '#1f8f5a', icon: 'wheel' }, { id: 'flea', type: 'buggy', x: 838, z: 346, yaw: 0, color: '#f26a1b' },
    { id: 'duckfoot', type: 'seaplane', ...by(1, 38.6, 0, -PI / 2), yaw: -PI / 2, color: '#f6c531', icon: 'plane' }, { id: 'rooster1', type: 'speedboat', ...by(1, 22, -3.4), color: '#1f4fb0' },
    { id: 'rooster2', type: 'speedboat', ...by(0, 24, -3.4), color: '#c4302c', icon: 'boat' }, { id: 'tadpole1', type: 'jetski', ...by(0, 22, 2.75), color: '#4aa84a' }, { id: 'tadpole2', type: 'jetski', ...by(0, 27, 2.75), color: '#e86aa0' },
    { id: 'puddle', type: 'hover', x: 26, z: 612, yaw: 0.35, color: '#1f8fb0', icon: 'boat' }, { id: 'flea2', type: 'buggy', x: -26, z: 571, yaw: PI / 2, color: '#1f9f8f', icon: 'wheel' }, { id: 'stomper2', type: 'monster', x: 24, z: 560, yaw: -PI / 2, color: '#5b3fb0' },
    { id: 'marmalade', type: 'balloon', x: -30, z: 232, yaw: 0.6, icon: 'balloon' }, { id: 'softserve', type: 'icecream', x: 40, z: 516.4, yaw: PI / 2, icon: 'cone' },
    { id: 'rooster3', type: 'speedboat', ...by(2, 16, -3.4), color: '#f26a1b', icon: 'boat' }, { id: 'tadpole3', type: 'jetski', ...by(2, 16, 2.75), color: '#1f8fb0' }, { id: 'rooster4', type: 'speedboat', ...by(3, 18, -3.4), color: '#5b3fb0', icon: 'boat' }, { id: 'tadpole4', type: 'jetski', ...by(3, 18, 2.75), color: '#f26a1b' },
    { id: 'tadpole5', type: 'jetski', ...by(4, 11, -2.75), color: '#4aa84a', icon: 'boat' }, { id: 'puddle2', type: 'hover', ...by(4, 13, 4), color: '#c4302c' }, { id: 'flea3', type: 'buggy', x: -462, z: -296, yaw: 2.2, color: '#f6c531', icon: 'wheel' },
  ];
}

const ASK = { plane: 'Fly the plane', jet: 'Fly the jet', seaplane: 'Fly the seaplane', heli: 'Fly the helicopter', kart: 'Hop in the kart', monster: 'Climb into the monster truck', buggy: 'Take the beach buggy', speedboat: 'Take the speedboat', jetski: 'Ride the water scooter', hover: 'Drive the hovercraft', balloon: 'Go up in the balloon', icecream: 'Drive the ice cream van' };
/** What to press, told the first couple of times you sit in each kind of thing. */
const LESSON = {
  plane: (w, k) => [`Hold ${w.go} and the plane takes off by itself. ${w.up} climbs, ${w.down} goes down, ${w.turn}.`, `To land, fly low over the runway and hold ${w.slow}. ${k('lights')} makes coloured smoke. ${k('enter')} high up: jump out and glide.`],
  seaplane: (w, k) => [`Hold ${w.go} and it lifts off the water by itself. ${w.up} climbs, ${w.down} goes down, ${w.turn}.`, `It can land on the sea: fly low and hold ${w.slow}. ${k('lights')} makes coloured smoke.`],
  heli: (w) => [`${w.up} goes up, ${w.down} comes down, ${w.go} flies forward, ${w.turn}.`],
  balloon: (w) => [`Hold ${w.up} to fire the burner and rise. ${w.down} brings you down gently.`, `${w.go} drifts the way the basket points, ${w.turn}.`],
  boat: (w) => [`${w.go} to go, ${w.turn}, ${w.slow} to slow down. You can swim, so hop out wherever you like.`], hover: (w) => [`It floats over sand, grass and sea alike. ${w.go} to go, ${w.turn}. It takes a while to stop.`],
  kart: (w, k) => [`Fancy a race? Roll up to the chequered line and press ${k('grab')}.`], monster: () => ['Drive over empty cars to flatten them. The old ones at the Crumple Zone are there for exactly that.'], icecream: (w, k) => [`${k('use')} plays the tune.`], buggy: () => ['Made for sand, hills and big ramps.'],
};

export class Stands {
  constructor() {
    this.all = places(); this.junk = G.world.spots.junk.map((s, i) => ({ ...s, id: 'junk' + i, junk: true })); this.taught = {}; this.tips = []; this.run = 0; this.runT = 0; this.quiet = 99; this.pins(); bus.on('entered', (v) => this.teach(v)); bus.on('crushed', (o) => this.crunch(o));
  }
  pins() { for (const s of this.all) if (s.icon) G.ui.blip('stand:' + s.id, { x: s.x, z: s.z, kind: s.icon, col: SKY, near: 260, k: 1.05 }); }
  reset() { for (const s of [...this.all, ...this.junk]) { if (s.v && !s.v.gone && !s.v.driver) G.fleet.remove(s.v); s.v = undefined; s.back = 0; } this.taught = {}; this.tips = []; this.pins(); }
  /** Something else needs this patch of ground. */
  room(x, z, r) { for (const s of [...this.all, ...this.junk]) { const v = s.v; if (v && !v.driver && !v.gone && Math.hypot(v.p.x - x, v.p.z - z) < r + v.spec.half[2] * 0.7) { G.fleet.remove(v); s.v = null; s.back = 25; } } }

  put(s) {
    const y = s.wet ? waveAt(s.x, s.z) - (DRAFT[s.type] || 0) : floorAt(s.x, s.z, (s.y ?? heightAt(s.x, s.z)) + 2, 1), v = G.fleet.spawn(s.type, s.x, y, s.z, s.yaw, { asleep: true, color: s.color, dirt: s.junk ? 0.7 : 0.04 }); v.keep = v.owned = true; v.stand = s; if (s.junk) { v.junk = v.noEnter = true; v.owned = false; } s.v = v; return v;
  }
  free(s) { for (const v of G.fleet.list) if (Math.hypot(v.p.x - s.x, v.p.z - s.z) < v.spec.half[2] + 2.6) return false; return true; }

  update(dt) {
    if (!G.started) return; const P = G.player, C = P.veh ? P.veh.p : P.pos; let ask = null, near = 9;
    for (const s of this.all) {
      const d = Math.hypot(s.x - C.x, s.z - C.z), v = s.v; if (!v) { s.back = (s.back || 0) - dt; if (s.back <= 0 && d < 280 && (v === undefined || d > 45) && this.free(s)) this.put(s); continue; }
      if (v.gone || v.dead) { v.keep = false; s.v = null; s.back = 10; continue; } const off = Math.hypot(v.p.x - s.x, v.p.z - s.z); if (off > 14 || (off > 4 && !v.driver && d > 60)) { v.keep = false; s.v = null; s.back = 12; continue; } if (!v.driver && d > 360) { G.fleet.remove(v); s.v = undefined; continue; }
      if (s.wet && v.asleep && d < 220) this.moor(v, s); if (d < near && !P.veh && P.state === 'foot') { const k = Math.hypot(v.p.x - P.x, v.p.z - P.z) - v.spec.half[2] * 0.4; if (k < 4.2 && Math.abs(v.y - P.y) < 2.4) { near = d; ask = v; } }
    }
    if (ask && G.control) G.ui.prompt(`${G.ui.key('enter')} ${ASK[ask.type] || 'Get in'}`); this.scrap(dt, C); this.runT -= dt; const t = this.tips[0]; if (t && (t.t -= dt) <= 0) { this.tips.shift(); if (P.veh === t.v && !G.cutscene) G.ui.help(t.s, 8.5); }
  }
  /** Boats on their ropes ride the swell without costing any physics. */
  moor(v, s) {
    const { x, z, yaw } = s, sn = Math.sin(yaw), cs = Math.cos(yaw), L = v.spec.half[2] * 0.7, B = v.spec.half[0] + 0.5, h = waveAt(x, z), f = waveAt(x + sn * L, z + cs * L), b = waveAt(x - sn * L, z - cs * L), l = waveAt(x + cs * B, z - sn * B), r = waveAt(x - cs * B, z + sn * B);
    v.p.set(x, (h * 2 + f + b) / 4 - (DRAFT[s.type] || 0) + v.spec.cg, z); v.q.setFromEuler(e.set((-(f - b) / (2 * L)) * 0.7, yaw, ((l - r) / (2 * B)) * 0.5)); v.basis();
  }

  /* ------------------------------------------------------------- old cars to flatten */

  scrap(dt, C) {
    const S = this.junk, d = Math.hypot(S[0].x - C.x, S[0].z - C.z); this.quiet += dt; if (d > 380) { for (const s of S) if (s.v) { if (!s.v.gone) G.fleet.remove(s.v); s.v = undefined; } return; } if (d > 300) return;
    for (const s of S) { const v = s.v; if (v === undefined) { if (this.free(s)) this.put(s); continue; } if (v && !v.gone && !v.flat && !v.dead && Math.hypot(v.p.x - s.x, v.p.z - s.z) < 5) continue; if (this.quiet < 30 || Math.hypot(s.x - C.x, s.z - C.z) < 22) continue; if (v && !v.gone) G.fleet.remove(v); s.v = undefined; for (let i = 0; i < 6; i++) G.fx.dust(s.x + (Math.random() - 0.5) * 3, s.y + 0.3, s.z + (Math.random() - 0.5) * 2, 1.4); }
  }
  crunch({ v, by }) {
    this.quiet = 0; G.audio.at('clang', v.p, 1); G.audio.at('glass', v.p, 0.7); for (let i = 0; i < 10; i++) { const r = Math.random, a = r() * 6.28, k = 2 + r() * 4; G.fx.chip(v.p.x + Math.cos(a) * 0.8, v.y + 0.8, v.p.z + Math.sin(a) * 1.4, Math.cos(a) * k, 2 + r() * 4, Math.sin(a) * k, rgb(i % 3 ? v.color : '#8b9294'), [0.08 + r() * 0.2, 0.03, 0.06 + r() * 0.2], 3.5); } G.cam.shakeAt(v.p.x, v.y, v.p.z, 0.35); if (!by.driver?.isPlayer) return;
    this.run = this.runT > 0 ? this.run + 1 : 1; this.runT = 3.5; G.stats.crushed = (G.stats.crushed || 0) + 1; const n = 40 * this.run; bus.emit('cash', { n, why: 'crush' }); G.ui.toast(this.run > 1 ? `Crunch! ${this.run} in a row: ${money(n)}` : `Crunch! ${money(n)}`, 'good');
  }

  /* ------------------------------------------------------------- lessons */

  teach(v) {
    if (!v.driver?.isPlayer || G.story.active) return; const k = v.spec.floats ? 'seaplane' : v.kind === 'car' ? v.type : v.kind, L = LESSON[k], n = this.taught[k] || 0; this.tips.length = 0; if (!L || n > 1) return; this.taught[k] = n + 1; const w = G.ui.ways; L(w, (a) => G.ui.key(a)).forEach((s, i) => this.tips.push({ s, v, t: i ? 9 : 0.7 }));
  }
}
