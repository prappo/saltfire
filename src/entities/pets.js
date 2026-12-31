import * as THREE from 'three';
import { G, bus, ease } from '../core/ctx.js';
import { Geo, TAU, angleDelta, clamp, damp, lerp, money, pick, rand } from '../core/util.js';
import { STATIC_ATTRS } from '../gfx/materials.js';
import { boxCircle, castRay, clearLine, floorAt, pushCircle, sat } from '../world/colliders.js';
import { measure, nearestEdge, route, stroll } from '../world/roads.js';
import { heightAt } from '../world/terrain.js';
import { ROAD } from '../world/layout.js';
import { waveAt } from '../gfx/water.js';

/**
 * Biscuit the dog, and ten cats who ran away when the ground began to shake.
 * Biscuit follows Kai about, rides in the passenger seat and has a nose for hidden things.
 * Nothing in the city can hurt any of them.
 */
const PI = Math.PI, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), off = (o, x, z) => Math.hypot(o.x - x, o.z - z);
const a = V(), b = V(), c = V(), R = new THREE.Matrix4(), B = new THREE.Matrix4(), M = new THREE.Matrix4(), T = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), box = {}, col = new THREE.Color();

/* ------------------------------------------------------------------- shapes */

const shape = (fn, tint) => { const g = new Geo(STATIC_ATTRS); g.set('aS', 0, 0, 0.92, 0); fn(g); const o = g.build(); if (tint) { const p = o.attributes.position, k = o.attributes.color; for (let i = 0; i < p.count; i++) { const m = tint(p.getX(i), p.getY(i), p.getZ(i)); if (m !== 1) k.setXYZ(i, k.getX(i) * m, k.getY(i) * m, k.getZ(i) * m); } } return o; };
const FUR = '#cf9049', DARK = '#8a5a2b', PALE = '#f6ead4', NOSE = '#17130f';
/** Sizes: hip height, where the legs, neck and tail join, and how far everything folds to sit or lie down. */
const DOG = {
  h: 0.36, hy: -0.02, hx: 0.078, fz: 0.17, rz: -0.23, neck: [0.2, 0.36], tail: [0.07, -0.34], sitA: 0.55, sitD: 0.2, lieD: 0.215, fold: 1.22,
  body: () => shape((g) => { g.sphere(0, 0, 0.15, 0.135, 0.155, 0.2, 16, 11, FUR); g.sphere(0, -0.005, -0.06, 0.12, 0.135, 0.22, 16, 11, FUR); g.sphere(0, -0.01, -0.24, 0.128, 0.145, 0.15, 16, 11, FUR); g.sphere(0, 0.022, -0.09, 0.124, 0.132, 0.18, 14, 9, DARK); g.sphere(0, -0.035, 0.25, 0.1, 0.12, 0.115, 12, 9, PALE); g.bar([0, 0.03, 0.24], [0, 0.2, 0.37], 0.1, 11, FUR, { r1: 0.08 }); g.set('aS', 0, 0, 0.5, 0.1); g.bar([0, 0.117, 0.304], [0, 0.152, 0.331], 0.098, 13, '#d8402a', { r1: 0.095 }); g.set('aS', 0, 0.1, 0.3, 0.7); g.sphere(0, 0.055, 0.405, 0.022, 0.026, 0.01, 8, 6, '#ffc93c'); }),
  head: () => shape((g) => { g.sphere(0, 0.06, 0.03, 0.1, 0.1, 0.115, 16, 11, FUR); g.sphere(0, 0.025, 0.142, 0.058, 0.052, 0.1, 13, 9, PALE); g.sphere(0, 0.1, 0.085, 0.03, 0.06, 0.06, 9, 7, PALE); for (const s of [-1, 1]) { g.sphere(s * 0.107, 0.04, 0.006, 0.026, 0.09, 0.055, 10, 8, DARK); } g.sphere(0, -0.032, 0.15, 0.04, 0.02, 0.075, 9, 6, '#e8d9bd'); g.box(0, -0.028, 0.175, 0.034, 0.01, 0.075, '#ea7f90', { bottom: true }); g.set('aS', 0, 0, 0.15, 0); g.sphere(0, 0.056, 0.233, 0.025, 0.02, 0.02, 9, 7, NOSE); for (const s of [-1, 1]) { g.sphere(s * 0.05, 0.088, 0.117, 0.02, 0.024, 0.014, 9, 7, NOSE); g.set('aS', 0, 1, 0.2, 0); g.sphere(s * 0.046, 0.096, 0.13, 0.006, 0.006, 0.004, 5, 4, '#ffffff'); g.set('aS', 0, 0, 0.15, 0); } }),
  tailG: () => shape((g) => { g.bar([0, -0.01, 0.02], [0, 0.11, -0.085], 0.03, 8, FUR, { r1: 0.024 }); g.bar([0, 0.11, -0.085], [0, 0.215, -0.08], 0.024, 8, FUR, { r1: 0.018 }); g.sphere(0, 0.232, -0.076, 0.024, 0.034, 0.024, 8, 6, PALE); }),
  leg: () => shape((g) => { g.bar([0, 0.03, 0], [0, -0.17, -0.012], 0.052, 9, FUR, { r1: 0.036 }); g.bar([0, -0.17, -0.012], [0, -0.31, 0.005], 0.035, 9, FUR, { r1: 0.031 }); g.sphere(0, -0.315, 0.02, 0.039, 0.027, 0.053, 9, 6, PALE); }),
};
const stripes = (x, y, z) => (y > -0.035 && Math.sin(z * 82 + Math.abs(x) * 22) > 0.25 ? 0.5 : 1);
const CAT = {
  h: 0.235, hy: -0.015, hx: 0.045, fz: 0.1, rz: -0.13, neck: [0.095, 0.19], tail: [0.035, -0.215], sitA: 0.62, sitD: 0.13, lieD: 0.155, fold: 1.34,
  body: (tabby) => shape((g) => { g.sphere(0, 0, 0.09, 0.072, 0.083, 0.115, 20, 14, '#ffffff'); g.sphere(0, -0.004, -0.03, 0.07, 0.078, 0.14, 20, 14, '#ffffff'); g.sphere(0, -0.004, -0.14, 0.077, 0.086, 0.095, 20, 14, '#ffffff'); g.bar([0, 0.02, 0.14], [0, 0.1, 0.2], 0.056, 10, '#ffffff', { r1: 0.048 }); }, tabby ? stripes : null),
  head: (tabby) => shape((g) => { g.sphere(0, 0.045, 0.02, 0.074, 0.066, 0.07, 18, 13, '#ffffff'); g.sphere(0, 0.022, 0.077, 0.034, 0.024, 0.024, 10, 7, '#ffffff'); for (const s of [-1, 1]) g.bar([s * 0.044, 0.082, 0.012], [s * 0.06, 0.152, 0.006], 0.032, 5, '#ffffff', { r1: 0.003 }); }, tabby ? (x, y, z) => (y > 0.07 && Math.sin(x * 150 + 1.5) > 0.35 ? 0.5 : 1) : null),
  face: () => shape((g) => { for (const s of [-1, 1]) { g.set('aS', 30, 1.4, 0, 0); g.sphere(s * 0.03, 0.055, 0.076, 0.0165, 0.018, 0.012, 10, 8, '#c4e24e'); g.set('aS', 0, 0, 0.2, 0); g.sphere(s * 0.0305, 0.055, 0.0865, 0.005, 0.0135, 0.004, 7, 6, NOSE); g.bar([s * 0.0455, 0.088, 0.0225], [s * 0.0585, 0.136, 0.0125], 0.019, 4, '#e79aa2', { r1: 0.002 }); } g.set('aS', 0, 0, 0.4, 0); g.sphere(0, 0.036, 0.1, 0.0095, 0.007, 0.006, 7, 5, '#e08a94'); }),
  tailG: () => shape((g) => { const P = [[0, 0, 0.02], [0, 0.045, -0.075], [0, 0.13, -0.125], [0, 0.22, -0.115], [0, 0.29, -0.075]]; for (let i = 0; i < 4; i++) g.bar(P[i], P[i + 1], 0.021 - i * 0.002, 8, '#ffffff', { r1: 0.019 - i * 0.002 }); g.sphere(0, 0.29, -0.075, 0.0135, 0.0135, 0.0135, 7, 5, '#ffffff'); }),
  leg: () => shape((g) => { g.bar([0, 0.02, 0], [0, -0.205, 0], 0.028, 8, '#ffffff', { r1: 0.018 }); g.sphere(0, -0.207, 0.01, 0.023, 0.017, 0.031, 9, 6, '#ffffff'); }),
  collar: () => shape((g) => { g.set('aS', 0, 0.05, 0.5, 0.1); g.bar([0, 0.066, 0.174], [0, 0.082, 0.187], 0.057, 12, '#ffffff', { r1: 0.055 }); }),
};
/** Professor Paws would like to see what he is looking at. */
const specs = () => shape((g) => { g.set('aS', 0, 0, 0.4, 0.3); for (const s of [-1, 1]) for (let i = 0; i < 12; i++) { const k = (i / 12) * TAU, j = ((i + 1) / 12) * TAU; g.bar([s * 0.031 + Math.cos(k) * 0.024, 0.055 + Math.sin(k) * 0.024, 0.094], [s * 0.031 + Math.cos(j) * 0.024, 0.055 + Math.sin(j) * 0.024, 0.094], 0.0032, 5, '#20262b', { cap: false }); } g.bar([-0.008, 0.058, 0.095], [0.008, 0.058, 0.095], 0.003, 5, '#20262b'); });

/* ------------------------------------------------------------------- who and where */

export const CATS = [
  { id: 'pickle', name: 'Pickle', at: [188.7, 329.6, -PI / 2], hint: 'Can smell fish from three streets away. There is a shop that sells bait.', about: 'Smells faintly of bait and is proud of it.', body: '#a9b58c', tabby: 1, tag: '#d8402a', hz: 640 },
  { id: 'waffles', name: 'Waffles', at: [-37.5, 726.5, PI], hint: 'Would do anything for a dropped doughnut. Try the far end of the pier.', about: 'Has eaten eleven doughnuts and regrets none.', body: '#f0a24c', tabby: 1, face: '#e9c396', tag: '#3d7fa6', hz: 590 },
  { id: 'socks', name: 'Captain Socks', at: [-861, 309, 2.4], hint: 'Always wanted a ship of his own. One ran aground on the west coast.', about: 'Has stopped answering to anything but Captain.', shot: 0.6, body: '#262a30', legs: '#dedad0', tag: '#e0a526', hz: 480 },
  { id: 'noodle', name: 'Noodle', at: [-86.4, 299.3, PI], hint: 'Sleeps wherever it smells of soup.', about: 'Long, warm and usually near a bowl.', body: '#dccaa4', tail: '#b8935f', tag: '#1f8a86', hz: 700, long: 1.15 },
  { id: 'midnight', name: 'Midnight', at: [-928.3, 229.4, 0.6], hint: 'Black as the night, so look beside the brightest light on the island.', about: 'Only the eyes show up in photographs.', body: '#17181d', tag: '#c79bff', hz: 520 },
  { id: 'marble', name: 'Marble', at: [-314, -148, -1.3], hint: 'Likes old stones and low notes.', about: 'Hums along, a little flat.', body: '#a9b0b6', head: '#d6d8d6', legs: '#d6d8d6', tag: '#ff6f91', hz: 620 },
  { id: 'tugboat', name: 'Tugboat', at: [298, 558.5, -0.4], hint: 'The biggest cat in the harbour. Meets every ferry.', about: 'It took two cushions.', body: '#7f94a8', tabby: 1, tag: '#d8402a', hz: 380, size: 1.5 },
  { id: 'pancake', name: 'Pancake', at: [133, 339, 0.8], hint: 'Likes somewhere flat, high and warm. Cars sleep up there too.', about: 'Completely flat by noon every day.', body: '#d3a56c', tail: '#8a5a2b', head: '#dfc79f', tag: '#8fe3d2', hz: 600 },
  { id: 'paws', name: 'Professor Paws', at: [70.4, -534, 0.2], hint: 'Studies the stars, mostly with eyes shut.', about: 'Has discovered two comets and a sardine.', body: '#d9d7cf', tail: '#6f7478', tag: '#24282c', hz: 560, specs: true },
  { id: 'gravy', name: 'Gravy', at: [24.6, 234.4, -2.4], hint: 'Follows the brass band. Has a soft spot for the tuba.', about: 'Purrs in the key of B flat.', body: '#8a5a38', tabby: 1, tag: '#ffc93c', hz: 460 },
];
const TUG = 1.18; // a bit larger than life, so that small people on a sofa can see them

export class Pets {
  constructor(h) {
    this.h = h; const mat = G.world.staticMat, many = (geo, n) => { const I = new THREE.InstancedMesh(geo, mat, n); I.castShadow = I.receiveShadow = true; I.frustumCulled = false; I.count = 0; I.visible = false; G.scene.add(I); return I; };
    this.dogM = { body: many(DOG.body(), 1), head: many(DOG.head(), 1), tail: many(DOG.tailG(), 1), leg: many(DOG.leg(), 4) }; this.catM = { body: many(CAT.body(), 10), tabby: many(CAT.body(1), 10), head: many(CAT.head(), 10), tabHead: many(CAT.head(1), 10), face: many(CAT.face(), 10), tail: many(CAT.tailG(), 10), leg: many(CAT.leg(), 40), collar: many(CAT.collar(), 10), specs: many(specs(), 1) };
    const S = (this.S = G.world.spots.pets); this.cats = CATS.map((k, i) => ({ ...k, x: k.at[0], z: k.at[1], y: floorAt(k.at[0], k.at[1], k.id === 'gravy' ? 7 : 400, 0), yaw: k.at[2], bed: S.beds[i], found: false, mode: 'lost', size: (k.size || 1) * TUG, sit: 1, lie: 0, ph: 0, amp: 0, look: 0, nod: 0, wag: rand(TAU), t: rand(6), next: rand(2, 6), sp: 0 }));
    this.dog = { x: S.kennel.x, y: S.kennel.y, z: S.kennel.z, yaw: S.kennel.yaw, size: 1.12, sit: 1, lie: 0, ph: 0, amp: 0, look: 0, nod: 0, wag: 0, sp: 0, vy: 0, mode: 'home', t: 0, dog: true }; this.on = false; this.met = false; this.n = 0; this.pins();
  }

  /* ----------------------------------------------------------------- bookkeeping */

  get found() { return this.cats.reduce((n, k) => n + (k.found ? 1 : 0), 0); }
  reset() { for (const k of this.cats) { k.found = false; k.mode = 'lost'; [k.x, k.z, k.yaw] = k.at; k.y = floorAt(k.x, k.z, k.id === 'gravy' ? 7 : 400, 0); k.sit = 1; k.lie = 0; } this.on = this.met = false; this.lead = null; this.rise(); this.kennel(); this.pins(); }
  saved() { return { cats: this.cats.filter((k) => k.found).map((k) => k.id), on: this.on, met: this.met }; }
  restore(d) { if (!d) return; for (const k of this.cats) if (d.cats?.includes(k.id)) { k.found = true; this.settle(k); } this.on = !!d.on; this.met = !!d.met; if (this.on) this.dog.mode = 'away'; this.pins(); }
  /** Lost cats show up on the radar when he is close; the yard shows where everybody lives. */
  pins() { for (const k of this.cats) G.ui.blip('cat:' + k.id, k.found ? null : { x: k.x, z: k.z, kind: 'cat', col: '#ffb3c9', near: ease(130, 60), quiet: true, k: 1.15 }); G.ui.blip('kennel', { x: this.S.gate.x, z: this.S.gate.z, kind: 'paw', col: '#ffb3c9', near: 150, quiet: true, k: 1.1 }); }
  settle(k) { k.mode = 'home'; k.x = k.bed.x; k.z = k.bed.z; k.y = k.bed.y; k.yaw = rand(TAU); k.sit = 0; k.lie = 1; k.next = rand(4, 20); k.job = 'nap'; }
  kennel() { const D = this.dog, K = this.S.kennel; D.mode = 'home'; D.x = K.x; D.y = K.y; D.z = K.z; D.yaw = K.yaw; D.sit = 1; D.lie = 0; D.sp = 0; D.vy = 0; D.path = null; this.lead = null; }
  /** Bring Biscuit along, or not. */
  toggle() { this.met = true; this.on = !this.on; if (this.on) { this.dog.mode = 'away'; this.dog.t = 1; G.audio.ui('select'); G.audio.at('bark', G.camera.position, 0.7); } else { this.kennel(); G.audio.ui('back'); } this.h.save(); }
  get busy() { return !!(G.story.active || G.act.race || G.cutscene || G.player.dead || G.player.state === 'busted'); }

  /* ----------------------------------------------------------------- frame */

  update(dt) {
    if (!G.started) return; const P = G.player; this.canAsk = G.control && !G.story.active && !P.veh && P.state === 'foot' && !P.swim && !G.explore.script && !G.act.script && !G.lockMove && !G.ui.askWant; if (this.step) { const s = this.step, k = 1 - Math.exp(-10 * dt); s.t += dt; if (P.state !== 'foot' || P.dead) this.rise(P); else if (s.t < 0.7) { P.pos.x += (s.x - P.x) * k; P.pos.z += (s.z - P.z) * k; P.human.yaw = s.yaw; } } this.herd(dt, P); this.hound(dt, P);
  }
  /** After everything has moved, so that nobody lags behind the car they sit in. */
  late() { if (this.dog.mode === 'car') this.ride(); this.draw(); }

  /* ----------------------------------------------------------------- cats */

  herd(dt, P) {
    const C = G.camera.position, S = this.S; for (const k of this.cats) {
      const d = Math.hypot(k.x - C.x, k.z - C.z); k.near = d < 120; if (!k.near) continue; k.t += dt; k.wag += dt * (k.sp > 0.2 ? 5 : 1.6); const her = off(k, P.x, P.z), close = her < 9 && Math.abs(P.y - k.y) < 4;
      if (k.mode === 'home') this.potter(k, dt, S); else if (k.mode === 'off') { k.go -= dt; this.trot(k, dt, k.tx, k.tz, 5.4, CAT); if (k.go <= 0) { for (let i = 0; i < 9; i++) G.fx.dust(k.x + rand(-0.2, 0.2), k.y + 0.1, k.z + rand(-0.2, 0.2), 0.4, [0.75, 0.72, 0.66]); this.settle(k); } continue; }
      // heads turn towards him, with dignity
      const want = k.still ? 0 : close && k.lie < 0.5 ? clamp(angleDelta(k.yaw, Math.atan2(P.x - k.x, P.z - k.z)), -1.25, 1.25) : Math.sin(k.t * 0.4) * 0.5 * (1 - k.lie); k.look = damp(k.look, want, 4, dt); k.nod = damp(k.nod, k.still ? 0.12 : close && k.lie < 0.5 ? clamp(Math.atan2(P.y + 1.4 - k.y - 0.3, Math.max(0.8, her)), -0.2, 0.6) : k.lie * -0.35, 4, dt);
      if ((k.next -= dt) <= 0) { k.next = rand(4, 8) * (k.found ? 3 : 1); if (d < 45 && (!k.found || Math.random() < 0.3)) G.audio.at('meow', k, k.found ? 0.3 : 0.9, k.hz * rand(0.94, 1.08)); }
      if (her < 2.3 && Math.abs(P.y - k.y) < 1.5 && this.canAsk && !(this.asked && this.asked !== k)) { this.asked = k; G.ui.prompt(`${G.ui.key('use')} ${k.found ? `Stroke ${k.name}` : `Say hello to ${k.name}`}`); this.canAsk = false; if (G.input.take('use')) { if (k.found) this.fuss(k); else this.find(k); } } else if (this.asked === k) this.asked = null;
    }
  }
  /** Home life: naps, a little stroll, somebody else's cushion. */
  potter(k, dt, S) {
    const b0 = k.bed; if (k.job === 'nap') { k.lie = damp(k.lie, 1, 3, dt); k.sit = damp(k.sit, 0, 3, dt); k.sp = 0; k.amp = damp(k.amp, 0, 6, dt); } else if (k.job === 'sit') { k.lie = damp(k.lie, 0, 4, dt); k.sit = damp(k.sit, 1, 4, dt); k.sp = 0; k.amp = damp(k.amp, 0, 6, dt); } else { k.lie = damp(k.lie, 0, 6, dt); k.sit = damp(k.sit, 0, 6, dt); if (k.lie < 0.2) this.trot(k, dt, k.tx, k.tz, 0.9, CAT); if (off(k, k.tx, k.tz) < 0.25) { k.job = k.bound ? 'nap' : 'sit'; k.wait = rand(4, 12); } }
    if ((k.wait = (k.wait ?? rand(3, 30)) - dt) > 0) return; const r = Math.random(); k.wait = rand(6, 22); if (k.job === 'sit' || (k.job === 'nap' && r < 0.6)) { const [x0, x1, z0, z1] = S.area; k.job = 'walk'; k.bound = r < 0.35; k.tx = k.bound ? b0.x : rand(x0, x1); k.tz = k.bound ? b0.z : rand(z0, z1); } else k.job = pick(['nap', 'sit']);
  }
  fuss(k) { const P = G.player, w = Math.atan2(k.x - P.x, k.z - P.z), r = Math.min(0.66, off(k, P.x, P.z)); this.stoop(P, 2, { x: k.x - Math.sin(w) * r, z: k.z - Math.cos(w) * r, yaw: w }, 0.44 * k.size, true); G.audio.at('purr', k, 1); if (k.job === 'nap' || k.job === 'walk') { k.job = 'sit'; k.wait = rand(3, 6); } }
  /** He steps up to somebody, crouches down and gives them a proper stroke. `to` = { x, z, yaw }, `y` = how high that back is. */
  stoop(P, s, to, y, low) { const H = P.human; P.v.set(0, 0, 0); P.sneak = true; P.low = low; H.play('pat', s); H.patY = y; H.patZ = low ? 0.6 : 0.56; P.face = H.yaw = to.yaw; const up = floorAt(to.x, to.z, P.y + 0.7, 0.4); if (up - P.y > 0.12 && up - P.y < 1) P.pos.y = up + 0.02; this.step = { ...to, t: 0 }; G.explore.later(s, () => this.rise(P)); }
  rise(P = G.player) { P.sneak = P.low = false; P.gaze = null; this.step = null; }
  find(k) {
    const P = G.player, all = this.cats.length, yaw = Math.atan2(k.x - P.x, k.z - P.z); k.found = true; this.asked = null; G.lockMove = true; const n = this.found; this.pins(); G.audio.at('purr', k, 1.4); G.audio.ui('treasure'); G.explore.party(k.x, k.y + 0.7, k.z, 0.5); bus.emit('cash', { n: 200, why: 'cat' });
    // a picture of the two of them: room for a camera in front, sun on their faces, a view behind, and a free spot for him at the cat's side
    const s = k.size, sun = G.world.sky.keyDir; let best = null; for (let i = 0; i < 16; i++) { const w = (k.shot ?? yaw) + (i / 16) * TAU, sx = Math.sin(w), cz = Math.cos(w), y = k.y + 0.5; if (castRay(k.x, y, k.z, sx, 0, cz, 2.3, true) || castRay(k.x, k.y + 0.16, k.z, sx, 0, cz, 1.7, true)) continue; const far = castRay(k.x, y + 0.5, k.z, -sx, 0.05, -cz, 60, true)?.t ?? 60; for (const g of [1, -1]) { const x = k.x + cz * g * 0.5 - sx * 0.4, z = k.z - sx * g * 0.5 - cz * 0.4; if (pushCircle(x, z, 0.3, k.y + 0.35, k.y + 1.4, 0.2).hit || Math.abs(floorAt(x, z, k.y + 0.5, 0.5) - k.y) > 0.5) continue; const v = (k.shot != null && !i ? 3 : 0) + Math.min(far, 40) / 40 + (sun.x * sx + sun.z * cz) * 0.5 - off(P, x, z) * 0.22; if (!best || v > best.v) best = { v, w, x, z, g }; } }
    const b = best || { w: yaw, x: P.x, z: P.z }, to = { x: b.x, z: b.z, yaw: Math.atan2(k.x - b.x, k.z - b.z) }; this.stoop(P, 2.3, to, 0.46 * s, true); P.gaze = b.w; k.yaw = b.w; k.look = 0; k.nod = 0.12; k.still = 1; k.sit = 1; k.lie = 0; const d = [Math.sin(b.w), Math.cos(b.w)], D = this.dog, trio = best && D.mode === 'heel' && off(D, k.x, k.z) < 14; let mx = (k.x * 1.2 + b.x) / 2.2, mz = (k.z * 1.2 + b.z) / 2.2; if (trio) { const r = 0.34 + 0.2 * s, x = k.x - d[1] * b.g * r - d[0] * 0.3, z = k.z + d[0] * b.g * r - d[1] * 0.3; D.mode = 'pet'; D.t = -0.8; D.happy = 4; D.pet = { x, z, yaw: b.w, sit: 1 }; mx = (k.x + b.x + x) / 3; mz = (k.z + b.z + z) / 3; }
    G.explore.later(0.85, () => { G.explore.film = { fov: trio ? 47 : 40, view: () => [[mx + d[0] * 1.95, k.y + 0.8, mz + d[1] * 1.95], [mx, k.y + 0.52 + 0.06 * s, mz]], done: (img) => { G.explore.film = null; if (img) G.explore.cards['cat:' + k.id] = img; G.ui.postcard({ img, name: `${k.name}!`, line: k.about, sub: `Cat ${n} of ${all}. Gone home to the yard`, gold: true }); this.h.save(); } }; });
    G.explore.later(2.4, () => { G.lockMove = false; k.still = 0; const S = this.S.gate, h = Math.atan2(S.x - k.x, S.z - k.z); let w = h; for (const o of [0, 0.8, -0.8, 1.6, -1.6, 2.4, PI]) { w = h + o; if (!castRay(k.x, k.y + 0.4, k.z, Math.sin(w), 0, Math.cos(w), 9, true)) break; } k.mode = 'off'; k.sit = 0; k.go = 1.7; k.tx = k.x + Math.sin(w) * 14; k.tz = k.z + Math.cos(w) * 14; G.audio.at('meow', k, 0.8, k.hz * 1.15); });
    if (n === 1) G.explore.later(8, () => G.ui.help(`${k.name} has gone home to the yard. Nine more are out there: the Explore page has a clue for each of them.`, 10));
    const prize = { 5: 1000, [all]: 5000 }[n]; if (prize) G.explore.later(7.5, () => { G.ui.card('pass', n === all ? 'Every cat is home' : 'Half of them are home', n === all ? 'The yard has never been so quiet, or so hairy' : 'Five cushions full, five to go', 5, [['Bonus', money(prize)]]); G.audio.ui('pass'); bus.emit('cash', { n: prize, why: 'cat' }); G.explore.party(); if (n === all) G.play.show(14); });
  }

  /* ----------------------------------------------------------------- walking */

  /** Take a step towards a point. Walls push, steps are climbed, and the sea is swum. */
  trot(o, dt, tx, tz, want, D) {
    const d = off(o, tx, tz), dog = D === DOG, r = dog ? 0.24 : 0.15; let w = Math.atan2(tx - o.x, tz - o.z); if (o.dodge > 0) { o.dodge -= dt; w += o.side * 1.15; } const turn = angleDelta(o.yaw, w); o.yaw += clamp(turn, -8 * dt, 8 * dt); const sp = (d < 0.12 ? 0 : want) * (Math.abs(turn) > 1.2 ? 0.35 : 1); o.sp = damp(o.sp, sp, 7, dt); const s = o.sp * dt; let x = o.x + Math.sin(o.yaw) * s, z = o.z + Math.cos(o.yaw) * s, hit = false;
    const k = pushCircle(x, z, r, o.y + 0.32, o.y + 0.75, 0.4); if (k.hit) { x = k.x; z = k.z; hit = true; } for (const v of G.fleet.list) { if (v === G.player.veh && o.mode === 'car') continue; const h = v.spec.half; if (Math.hypot(v.p.x - x, v.p.z - z) > h[2] + 1.6 || Math.abs(v.y - o.y) > 2.2) continue; if (v.speed > 4 && off(v.p, x, z) < h[2] + 1.4 && o.vy === 0) o.vy = 3.2; if (!boxCircle(v.planBox(box), x, z, r + 0.08)) continue; x -= sat.nx * sat.depth; z -= sat.nz * sat.depth; hit = true; }
    const f = floorAt(x, z, o.y, 0.55), wl = waveAt(x, z); if (f > o.y + 0.62) { hit = true; o.sp *= 0.4; } else { o.x = x; o.z = z; } if (hit && want > 0.5) { o.jam = (o.jam || 0) + dt; if (o.jam > 0.35 && !(o.dodge > 0)) { o.dodge = rand(0.5, 1); o.side = o.jam > 1.4 ? -(o.side || 1) : o.side || (Math.random() < 0.5 ? 1 : -1); } } else o.jam = Math.max(0, (o.jam || 0) - dt * 0.8);
    this.stand(o, dt, floorAt(o.x, o.z, o.y, 0.55), wl, D); o.amp = damp(o.amp, clamp(o.sp / (dog ? 5 : 3.4), o.sp > 0.15 ? 0.3 : 0, 1), 9, dt); o.ph += dt * (o.sp > 0.1 ? (dog ? 5 + o.sp * 2.1 : 6 + o.sp * 3.4) : 0); void f;
  }
  /** Settle onto the ground, or float. */
  stand(o, dt, f, wl, D) {
    const deep = wl - (D === DOG ? 0.24 : 0.16) * o.size; o.wet = f < deep - 0.05; const g = o.wet ? deep : f; o.vy = (o.vy || 0) - 13 * dt; o.y += o.vy * dt; if (o.y <= g || (o.vy <= 0 && o.y - g < 0.14)) { o.y = o.y < g - 0.02 ? Math.min(g, o.y + Math.max(2.4 * dt, (g - o.y) * 14 * dt)) : g; o.vy = 0; }
    if (o.wet && o.sp > 0.5 && Math.random() < dt * 9) G.fx.add({ x: o.x + Math.sin(o.yaw) * 0.3, y: wl + 0.03, z: o.z + Math.cos(o.yaw) * 0.3, vx: rand(-0.6, 0.6), vy: rand(0.4, 1), vz: rand(-0.6, 0.6), life: 0.5, s0: 0.1, s1: 0.45, type: 4, a: 0.5, grav: 5 });
  }

  /* ----------------------------------------------------------------- the dog */

  hound(dt, P) {
    const D = this.dog, K = this.S.kennel, on = this.on && !this.busy; D.t += dt; D.wag += dt * (D.happy > 0 ? 17 : D.mode === 'home' ? 3 : 8); D.happy = Math.max(0, (D.happy || 0) - dt); D.barkT = (D.barkT || 0) - dt; this.digT = (this.digT ?? rand(90, 160)) - dt * (on && D.mode === 'heel' ? 1 : 0); const d = off(D, P.x, P.z);
    if (!on) { if (D.mode !== 'home') { if (this.on) { if (D.mode !== 'away') { D.mode = 'away'; D.t = 0; } } else this.kennel(); } if (D.mode === 'home') this.waiting(D, dt, P, K, d); return; }
    if (D.mode === 'home') D.mode = 'away'; if (P.veh && D.mode !== 'car') { const s = this.place(P.veh); if (s && P.state === 'drive') { if (d < 60 || D.mode === 'away') { D.mode = 'car'; D.sit = s.stand ? 0 : 1; D.lie = 0; D.vy = 0; D.hop = d < 9 ? { x: D.x, y: D.y, z: D.z, t: 0 } : null; if (this.lead && !this.lead.there) this.note(this.lead); this.lead = null; if (d < 25) G.audio.at('bark', D, 0.6, 1); this.ride(dt); return; } } }
    if (D.mode === 'car') { if (P.veh && P.state !== 'exit') { D.look = damp(D.look, Math.sin(D.t * 0.6) * 0.9, 2, dt); D.nod = damp(D.nod, 0.12, 2, dt); D.amp = damp(D.amp, 0, 8, dt); if (D.hop && (D.hop.t += dt) > 0.4) D.hop = null; return; } this.hopOut(P); return; }
    if (D.mode === 'away') { const calm = P.state === 'foot' && (P.grounded || P.swim) && !P.veh; D.calm = calm ? (D.calm || 0) + dt : 0; if (D.calm > 1.1) this.appear(P); return; }
    if (P.veh || P.state === 'ride' || P.state === 'climb' || P.state === 'rag') { if (d > 70) { D.mode = 'away'; D.calm = 0; } else { D.sp = 0; D.amp = damp(D.amp, 0, 8, dt); D.sit = damp(D.sit, 1, 5, dt); D.lie = damp(D.lie, 0, 5, dt); D.look = damp(D.look, clamp(angleDelta(D.yaw, Math.atan2(P.x - D.x, P.z - D.z)), -1.2, 1.2), 5, dt); this.stand(D, dt, floorAt(D.x, D.z, D.y, 0.55), waveAt(D.x, D.z), DOG); } return; }
    if (d > 48 || (Math.abs(P.y - D.y) > 7 && P.state === 'foot' && P.grounded && (D.lost = (D.lost || 0) + dt) > 2.5)) { D.mode = 'away'; D.calm = 0; D.lost = 0; this.lead = null; return; } if (Math.abs(P.y - D.y) < 5) D.lost = 0;
    if (D.mode === 'pet') { const p = D.pet, k = 1 - Math.exp(-9 * dt); D.x += (p.x - D.x) * k; D.z += (p.z - D.z) * k; D.yaw += angleDelta(D.yaw, p.yaw) * k; D.sp = 0; D.sit = damp(D.sit, p.sit || 0, 8, dt); D.lie = damp(D.lie, 0, 8, dt); D.amp = damp(D.amp, 0, 8, dt); D.look = damp(D.look, p.sit ? 0 : Math.sin(D.t * 3) * 0.12, 8, dt); D.nod = damp(D.nod, p.sit ? 0.1 : 0.4, 8, dt); this.stand(D, dt, floorAt(D.x, D.z, D.y, 0.55), waveAt(D.x, D.z), DOG); if (D.t > 1.7) D.mode = 'heel'; return; }
    if (D.mode === 'lead') this.guide(D, dt, P, d); else if (D.mode === 'dig') this.dig(D, dt); else this.heel(D, dt, P, d);
    if (d < 1.9 && Math.abs(P.y - D.y) < 1.2 && this.canAsk && P.v.length() < 2.4 && D.mode !== 'dig') { G.ui.prompt(`${G.ui.key('use')} Stroke Biscuit`); this.canAsk = false; if (G.input.take('use')) this.stroke(D, P); }
  }
  /** At the kennel: asleep, or up on all paws if somebody interesting comes past. */
  waiting(D, dt, P, K, d) {
    const C = G.camera.position; if (Math.hypot(D.x - C.x, D.z - C.z) > 130) return; const calm = !this.busy && !P.veh && P.state === 'foot'; if (!this.met && calm && d < 15 && d > 1.7 && Math.abs(P.y - D.y) < 2) { D.sit = damp(D.sit, 0, 8, dt); D.lie = damp(D.lie, 0, 8, dt); this.trot(D, dt, P.x, P.z, 5.5, DOG); if (D.barkT < 0) { D.barkT = 1.6; G.audio.at('bark', D, 0.9); } return; }
    if (off(D, K.x, K.z) > 0.4 && d > 3) { D.sit = damp(D.sit, 0, 8, dt); this.trot(D, dt, K.x, K.z, 2.4, DOG); } else { D.sp = 0; D.amp = damp(D.amp, 0, 8, dt); const near = d < 12; D.lie = damp(D.lie, near ? 0 : 1, 3, dt); D.sit = damp(D.sit, near ? 1 : 0, 3, dt); D.look = damp(D.look, near ? clamp(angleDelta(D.yaw, Math.atan2(P.x - D.x, P.z - D.z)), -1.2, 1.2) : 0, 4, dt); D.nod = damp(D.nod, near ? 0.35 : -0.3, 4, dt); this.stand(D, dt, floorAt(D.x, D.z, D.y, 0.55), -99, DOG); }
    if (d < 2.1 && calm && this.canAsk) { G.ui.prompt(`${G.ui.key('use')} ${this.met ? 'Take Biscuit along' : 'Say hello to Biscuit'}`); this.canAsk = false; if (G.input.take('use')) { const first = !this.met; this.met = this.on = true; this.stroke(D, P, true); if (first) this.hello(); this.h.save(); } }
  }
  /** Free roam: no introductions, just a dog. */
  join() { this.met = this.on = true; this.dog.mode = 'away'; this.dog.calm = -1; G.explore.later(15, () => { if (this.on) this.hello(); }); }
  hello() { G.explore.later(1.4, () => { G.ui.toast('Biscuit is coming with you', 'good'); G.ui.help(`Biscuit can smell treasure, cats and good places. Walk up and press ${G.ui.key('use')} for a scratch behind the ears, then follow that tail.`, 11); }); }
  heel(D, dt, P, d) {
    const moving = P.v.length() > 0.8, w = P.human.yaw + 2.5, tx = P.x + Math.sin(w) * 1.5, tz = P.z + Math.cos(w) * 1.5, gap = off(D, tx, tz); if (moving) D.still = 0; else D.still = (D.still || 0) + dt;
    if (gap > (moving ? 0.5 : 1.9) || D.wet) { D.sit = damp(D.sit, 0, 9, dt); D.lie = damp(D.lie, 0, 9, dt); D.look = damp(D.look, 0, 5, dt); D.nod = damp(D.nod, 0, 5, dt); this.trot(D, dt, moving ? tx : P.x, moving ? tz : P.z, D.wet ? 2.6 : clamp(0.6 + gap * 1.7, 1.2, 8.8), DOG); if (gap > 26 && D.jam > 2.5) { D.mode = 'away'; D.calm = 0; } return; }
    D.sp = 0; D.amp = damp(D.amp, 0, 9, dt); D.sit = damp(D.sit, D.still > 0.9 && D.still < 22 ? 1 : 0, 5, dt); D.lie = damp(D.lie, D.still >= 22 ? 1 : 0, 3, dt); const h = Math.atan2(P.x - D.x, P.z - D.z), t = angleDelta(D.yaw, h); if (Math.abs(t) > 0.9 && D.lie < 0.3) D.yaw += clamp(t, -3 * dt, 3 * dt); D.look = damp(D.look, clamp(t, -1, 1), 5, dt); D.nod = damp(D.nod, D.lie > 0.5 ? -0.3 : 0.42, 5, dt); this.stand(D, dt, floorAt(D.x, D.z, D.y, 0.55), waveAt(D.x, D.z), DOG);
    if (this.digT < 0 && D.still > 1 && !P.swim && this.soft(D.x, D.z)) { this.digT = rand(140, 240); D.mode = 'dig'; D.t = 0; D.happy = 3; }
  }
  soft(x, z) { return heightAt(x, z) > 0.6 && Math.abs(floorAt(x, z, 400, 0) - heightAt(x, z)) < 0.05 && !(x > -410 && x < 430 && z > -50 && z < 529); }
  /** Paws going like a windmill, and something shiny at the bottom. */
  dig(D, dt) { D.sit = damp(D.sit, 0, 9, dt); D.lie = 0; D.amp = 0.9; D.ph += dt * 26; D.nod = damp(D.nod, -0.8, 6, dt); D.sp = 0; if (Math.random() < dt * 26) G.fx.dust(D.x - Math.sin(D.yaw) * 0.35, D.y + 0.1, D.z - Math.cos(D.yaw) * 0.35, 0.5, [0.4, 0.32, 0.22]); if (D.t > 2.3) { D.mode = 'heel'; const n = pick([40, 60, 80, 120]); bus.emit('cash', { n, why: 'dog' }); G.ui.toast(pick(['Biscuit dug up some coins', 'Biscuit found somebody\'s lunch money', 'Biscuit buried this last week']), 'good'); G.audio.at('bark', D, 0.8); D.happy = 3; } }
  stroke(D, P, hello) {
    const w = Math.atan2(D.x - P.x, D.z - P.z); this.stoop(P, 1.7, { x: P.x, z: P.z, yaw: w }, 0.8, false); D.pet = { x: P.x + Math.sin(w) * 1.02, z: P.z + Math.cos(w) * 1.02, yaw: w + PI }; D.mode = 'pet'; D.t = 0; D.happy = 4; this.lead = null; G.audio.at('bark', D, 0.9); if (!G.explore.cards.dog) this.portrait(P, w); if (hello) return; const s = this.scent(D.x, D.z);
    if (!s) { G.explore.later(1.8, () => G.ui.toast(pick(['Nothing new near here, says Biscuit', 'Biscuit sniffs, and shrugs']))); return; }
    G.explore.later(1.8, () => { if (this.busy || P.veh || D.mode !== 'heel') return; G.ui.toast(s.what === 'cat' ? 'Biscuit can smell a cat. Follow that tail!' : 'Biscuit has smelled something. Follow that tail!', 'good'); D.mode = 'lead'; D.path = this.trail(D, s); this.lead = { ...s, i: 0, t: 0 }; });
  }
  /** The first cuddle goes in the album. */
  portrait(P, w) {
    const x = P.x + Math.sin(w) * 0.52, z = P.z + Math.cos(w) * 0.52, y = P.y, s = [1, -1].find((k) => !castRay(x, y + 0.8, z, Math.cos(w) * k, 0, -Math.sin(w) * k, 2.6, true)); if (!s) return; const c = Math.cos(w + s * 0.3) * s, d = -Math.sin(w + s * 0.3) * s;
    G.explore.later(1, () => { if (G.explore.film || P.state !== 'foot') return; G.explore.film = { fov: 42, view: () => [[x + c * 2.35, y + 1.0, z + d * 2.35], [x, y + 0.66, z]], done: (img) => { G.explore.film = null; if (img) { G.explore.cards.dog = img; this.h.save(); } } }; });
  }
  /** The best smell around: cats first, then chests and places. */
  scent(x, z) { let k = null, bd = 260; for (const o of this.cats) if (!o.found && off(o, x, z) < bd) { bd = off(o, x, z); k = { x: o.x, z: o.z, y: o.y, what: 'cat' }; } const n = G.explore.nearest(x, z, 420); return n && (!k || n.d < bd * 0.6) ? n : k; }
  /** Straight there across open country, along the pavements in town, beside the road in the hills. */
  trail(D, s) {
    const far = off(D, s.x, s.z), sy = s.y != null && s.y - Math.max(0, heightAt(s.x, s.z)) < 6 ? s.y : heightAt(s.x, s.z), sees = (o) => clearLine(o.x, (o.y ?? D.y) + 0.8, o.z, s.x, Math.max(sy, D.y - 30) + 0.8, s.z); if (far < 12 || sees(D)) return [s];
    let p = stroll(D.x, D.y, D.z, s.x, sy, s.z); if (!p) {
      const r = route(D.x, D.z, s.x, s.z).filter((o, i, A) => !i || off(o, A[i - 1].x, A[i - 1].z) > 1.5); if (r.length < 2 || measure(r).len > far * 2.3 + 50) return [s];
      p = r.map((o, i) => { const u = r[Math.max(0, i - 1)], v = r[Math.min(r.length - 1, i + 1)], w = Math.atan2(v.x - u.x, v.z - u.z), k = (ROAD[nearestEdge(o.x, o.z).edge?.type]?.hw ?? 6) + 0.9; return { x: o.x - Math.cos(w) * k, z: o.z + Math.sin(w) * k }; });
    }
    let i = 0; for (let n = Math.min(p.length - 1, 5); n > 0; n--) if (off(p[n], D.x, D.z) < 90 && clearLine(D.x, D.y + 0.8, D.z, p[n].x, (p[n].y ?? heightAt(p[n].x, p[n].z)) + 0.8, p[n].z)) { i = n; break; } p = p.slice(i);
    const k = p.findIndex((o) => o.y != null && off(o, s.x, s.z) < 45 && sees(o)); if (k >= 0) p.length = k + 1; return [...p, s];
  }
  guide(D, dt, P, d) {
    const L = this.lead; if (!L) { D.mode = 'heel'; return; } L.t += dt; const gone = (L.what === 'chest' && !G.explore.chests.some((k) => !k.got && off(k, L.x, L.z) < 1)) || (L.what === 'cat' && !this.cats.some((k) => !k.found && off(k, L.x, L.z) < 1)) || (L.what === 'place' && G.explore.seen[L.id]); if (gone) { D.mode = 'heel'; D.happy = 4; this.lead = null; G.audio.at('bark', D, 0.8); return; }
    let t = D.path[L.i]; while (L.i < D.path.length - 1 && off(D, t.x, t.z) < 2.4) t = D.path[++L.i]; const end = L.i === D.path.length - 1, left = off(D, t.x, t.z), there = (L.there ||= end && (left < (L.what === 'place' ? 6 : 2.2) || (left < 34 && D.jam > 1.5))), high = there && L.y != null && L.y - D.y > 3.5; D.look = damp(D.look, 0, 5, dt); D.nod = damp(D.nod, 0, 5, dt);
    if (there || d > 15 || P.state !== 'foot') { // wait for him, and say so
      D.sp = 0; D.amp = damp(D.amp, 0, 8, dt); D.sit = damp(D.sit, 1, 5, dt); const h = angleDelta(D.yaw, Math.atan2(P.x - D.x, P.z - D.z)); D.yaw += clamp(h, -5 * dt, 5 * dt); D.nod = damp(D.nod, high && D.barkT > 1.2 ? 1.1 : 0.3, 5, dt); this.stand(D, dt, floorAt(D.x, D.z, D.y, 0.55), waveAt(D.x, D.z), DOG); if (D.barkT < 0) { D.barkT = there ? 3.4 : 2.6; D.happy = 1.4; G.audio.at('bark', D, 1.1); } if (there && (L.stay = (L.stay || 0) + dt) > 26) { D.mode = 'heel'; this.lead = null; } if (there && !L.said && d < 12) { L.said = true; G.ui.toast(high ? 'Biscuit is looking up. Somewhere high, then' : L.what === 'chest' ? 'Somewhere very near here' : L.what === 'cat' ? 'There!' : 'This is the place', 'good'); } return;
    }
    D.sit = damp(D.sit, 0, 9, dt); D.lie = 0; this.trot(D, dt, t.x, t.z, clamp(d < 7 ? 7.6 : d < 11 ? 5.6 : 3.6, 2, D.wet ? 2.8 : 8.6), DOG); if (D.jam > 4 || L.t > 240) { D.mode = 'heel'; this.lead = null; this.note(L); }
  }
  note(L) { G.ui.waypoint(L.x, L.z); G.ui.toast('Biscuit has put it on your map'); }
  /** Come running in from somewhere he is not looking. */
  appear(P) {
    const D = this.dog; for (let i = 0; i < 14; i++) { const w = G.cam.yaw + PI + rand(-0.8, 0.8), r = i < 9 ? rand(5, 9) : rand(1.4, 2.4), x = P.x + Math.sin(w) * r, z = P.z + Math.cos(w) * r, f = Math.max(floorAt(x, z, P.y + 1, 1), P.swim ? waveAt(x, z) - 0.3 : -99); if (Math.abs(f - P.y) > 1.7 || pushCircle(x, z, 0.3, f + 0.3, f + 0.8, 0.2).hit || !clearLine(x, f + 0.5, z, P.x, P.y + 0.7, P.z)) continue; D.x = x; D.y = f; D.z = z; D.yaw = Math.atan2(P.x - x, P.z - z); D.mode = 'heel'; D.sp = 5; D.sit = D.lie = 0; D.vy = 0; D.jam = 0; D.still = 0; if (D.barkT < 0) { D.barkT = 6; G.audio.at('bark', D, 0.7, 1); } return; } D.calm = 0.4;
  }
  /** A seat with a view, if this thing has one. `in` = on board but out of sight. */
  place(v) {
    const w = v.spec.wheelAt; if (v.type === 'kart') return null; if (v.kind === 'bike') return { x: 0, y: 0.87, z: -0.56 }; if (v.spec.ski) return { x: 0, y: 0.84, z: -0.72 }; if (v.kind === 'heli') return { x: -0.36, y: 1.27, z: 0.42 }; if (v.kind === 'balloon') return { x: 0.02, y: 0.65, z: -0.46, yaw: PI / 2, stand: true }; if (v.type === 'jet' || !w) return { x: 0, y: 1, z: 0, in: true }; return { x: -w[0], y: w[1] - 0.44, z: w[2] - 0.4 };
  }
  ride() { const D = this.dog, v = G.player.veh, s = v && this.place(v); if (!s) return; G.fleet.matrixOf(v, M); D.in = s.in; D.root = (this.rootM ||= new THREE.Matrix4()).copy(M).multiply(T.makeTranslation(s.x, s.y, s.z)).multiply(B.makeRotationY(s.yaw || 0)).multiply(T.makeScale(D.size, D.size, D.size)); a.setFromMatrixPosition(D.root); D.x = a.x; D.y = a.y; D.z = a.z; D.yaw = v.yaw; if (D.hop) { const k = clamp(D.hop.t / 0.4), h = D.hop; D.root.setPosition(lerp(h.x, a.x, k), lerp(h.y, a.y, k) + Math.sin(k * PI) * 0.7, lerp(h.z, a.z, k)); } }
  hopOut(P) { const D = this.dog, v = P.ghostCar || P.veh, w = (v?.yaw ?? P.yaw) - PI / 2, r = (v?.spec.half[0] ?? 0.6) + 0.7; D.root = null; D.mode = 'heel'; D.vy = 0; D.sit = 0; D.still = 0; const x = D.x + Math.sin(w) * r, z = D.z + Math.cos(w) * r, f = floorAt(x, z, D.y + 0.8, 0.8); if (P.state === 'glide' || D.y - f > 6) { D.mode = 'away'; D.calm = 0; return; } D.x = x; D.z = z; D.y = Math.max(f, D.y - 0.6); D.yaw = w; }

  /* ----------------------------------------------------------------- drawing */

  /** Work out every joint of one animal and hand the matrices to `put(part, matrix)`. */
  pose(o, D, put) {
    const s = o.size, sit = o.sit, lie = o.lie, A = o.amp, run = clamp((o.sp - 4.4) / 2.5), L = o.long || 1; if (o.root) R.copy(o.root); else { let tilt = 0; if (A > 0.05 || o.dog) { const f0 = heightAt(o.x + Math.sin(o.yaw) * 0.3, o.z + Math.cos(o.yaw) * 0.3), f1 = heightAt(o.x - Math.sin(o.yaw) * 0.3, o.z - Math.cos(o.yaw) * 0.3); tilt = Math.abs(heightAt(o.x, o.z) - o.y) < 0.2 ? -Math.atan2(f0 - f1, 0.6) * (1 - sit) : 0; } o.tilt = lerp(o.tilt || 0, tilt, 0.2); R.compose(a.set(o.x, o.y, o.z), q.setFromEuler(e.set(o.tilt, o.yaw, 0)), b.set(s, s, s * L)); }
    const bob = (Math.abs(Math.sin(o.ph)) * 0.05 + run * Math.sin(o.ph) * 0.05) * A * D.h * 2.4, rock = run * Math.sin(o.ph + 0.6) * 0.2 * A, breathe = Math.sin(o.t * 2.4) * 0.006 * (1 - A), pitch = -sit * D.sitA + rock + (o.wet ? -0.24 : 0);
    B.copy(R).multiply(T.makeTranslation(0, D.h - sit * D.sitD - lie * D.lieD + bob + breathe, D.rz)).multiply(T.makeRotationX(pitch)).multiply(T.makeTranslation(0, 0, -D.rz)); put('body', B);
    M.copy(B).multiply(T.makeTranslation(0, D.neck[0], D.neck[1])).multiply(T.makeRotationFromEuler(e.set(-pitch - o.nod + rock * 0.5 + lie * 0.1, o.look, Math.sin(o.t * 0.7) * 0.06 * sit))); put('head', M);
    M.copy(B).multiply(T.makeTranslation(0, D.tail[0], D.tail[1])).multiply(T.makeRotationFromEuler(e.set(o.dog ? -0.1 - sit * 0.5 + lie * -0.7 + run * -0.5 : -0.25 - sit * 0.9 - lie * 1.25, Math.sin(o.wag) * (o.dog ? 0.6 : 0.25 + lie * 0.5), Math.sin(o.wag) * (o.dog ? 0.5 : 0.16)))); put('tail', M);
    for (let i = 0; i < 4; i++) { const front = i < 2, side = i % 2 ? -1 : 1, ph = o.ph + (run > 0.5 ? (front ? 0 : 2.5) + side * 0.25 : front === (side > 0) ? 0 : PI), swing = Math.sin(ph) * A * (0.55 + run * 0.35), fold = front ? -lie * D.fold : -sit * (1.42 - D.sitA) - lie * D.fold; M.copy(B).multiply(T.makeTranslation(side * D.hx, D.hy + (front ? sit * 0.012 : 0), front ? D.fz : D.rz)).multiply(T.makeRotationFromEuler(e.set((front ? -pitch : 0) + swing + fold, 0, side * (front ? 0 : sit * 0.12)))); put('leg', M); }
  }
  draw() {
    const D = this.dog, m = this.dogM, C = G.camera.position, seen = D.mode !== 'away' && !(D.mode === 'car' && D.in) && Math.hypot(D.x - C.x, D.z - C.z) < 140 && !(D.mode === 'car' && G.cam.vmode === 2); let l = 0; if (seen) this.pose(D, DOG, (k, x) => m[k].setMatrixAt(k === 'leg' ? l++ : 0, x)); for (const k in m) { m[k].count = seen ? (k === 'leg' ? 4 : 1) : 0; m[k].visible = seen; if (seen) m[k].instanceMatrix.needsUpdate = true; } if (D.mode !== 'car') D.root = null;
    const N = { body: 0, tabby: 0, head: 0, tabHead: 0, face: 0, tail: 0, leg: 0, collar: 0, specs: 0 }, I = this.catM, set = (k, x, c0) => { const n = N[k]++; I[k].setMatrixAt(n, x); I[k].setColorAt(n, col.set(c0)); }; for (const k of this.cats) { if (!k.near) continue; const head = k.head || k.face || k.body; this.pose(k, CAT, (p, x) => { if (p === 'body') { set(k.tabby ? 'tabby' : 'body', x, k.body); set('collar', x, k.tag); } else if (p === 'head') { set(k.tabby ? 'tabHead' : 'head', x, head); set('face', x, '#ffffff'); if (k.specs) set('specs', x, '#ffffff'); } else if (p === 'tail') set('tail', x, k.tail || k.body); else set('leg', x, k.legs || k.body); }); }
    for (const k in I) { I[k].count = N[k]; I[k].visible = N[k] > 0; if (N[k]) { I[k].instanceMatrix.needsUpdate = true; if (I[k].instanceColor) I[k].instanceColor.needsUpdate = true; } }
  }
}
void UP; void c; void q2;
