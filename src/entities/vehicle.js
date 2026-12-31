import * as THREE from 'three';
import { G, bus, ease } from '../core/ctx.js';
import { TAU, clamp, damp, lerp, smooth } from '../core/util.js';
import { U } from '../gfx/materials.js';
import { waveAt } from '../gfx/water.js';
import { groundNormal, isTown, roadDist, heightAt } from '../world/terrain.js';
import { floorAt, hit, queryColliders, boxOverlap, boxCircle, sat, topAt, botAt } from '../world/colliders.js';

export const GRAV = 13.5; // a little heavier than life keeps cars planted and jumps snappy

/**
 * half: body half extents. cg: centre of mass above the road. accel in m/s2, top in m/s.
 * drive: share of power at the front axle. grip: tyre friction. lock: steering angle at rest.
 */
const car = (name, o) => ({
  name, kind: 'car', cg: 0.5, freq: 1.9, zeta: 0.42, travel: 0.16, rest: 0.24, brake: 15, drive: 0.4, grip: 1.12, lock: 0.62, hp: 1000, rim: 'alloy', seats: 4, value: 900, engine: 'four', colors: PAINTS, ...o,
});
const PAINTS = ['#c9ced1', '#22282c', '#7d868b', '#e9e5da', '#8f2b22', '#1f4d73', '#2d6a5b', '#b8862f', '#5a3a4f', '#3c4a34', '#d06a3b', '#5d7f95'];
const BRIGHT = ['#d8a62e', '#c4402c', '#12857f', '#e8e4d8', '#24282c', '#3466a8', '#e8662e', '#6a4a9c'];

const air = (name, o) => ({ ...car(name, { kind: 'plane', cg: 0.95, freq: 1.5, zeta: 0.5, travel: 0.22, rest: 0.26, brake: 11, grip: 1.05, lock: 0.5, hp: 1500, rim: 'steel', seats: 2, value: 0, engine: 'prop', ceil: 330, ...o }) });

export const SPEC = {
  compact: car('Tamarin Pip', { mass: 1050, half: [0.87, 0.74, 1.95], wr: 0.31, ww: 0.19, zf: 1.24, zr: -1.22, tx: 0.74, accel: 7.2, top: 43, drive: 1, value: 450, rim: 'steel', engine: 'small', colors: ['#d8a62e', '#7fb5b0', '#e9e5da', '#c4402c', '#5d7f95', '#9bb36a'] }),
  sedan: car('Corvane Regent', { mass: 1450, half: [0.94, 0.7, 2.42], wr: 0.345, ww: 0.225, zf: 1.44, zr: -1.42, tx: 0.79, accel: 8.2, top: 51, value: 900 }),
  taxi: car('Regent Cab', { mass: 1480, half: [0.94, 0.72, 2.42], wr: 0.345, ww: 0.225, zf: 1.44, zr: -1.42, tx: 0.79, accel: 8.4, top: 51, value: 700, rim: 'steel' }),
  police: car('Constabulary Regent', { mass: 1580, half: [0.94, 0.74, 2.44], wr: 0.345, ww: 0.225, zf: 1.44, zr: -1.42, tx: 0.79, accel: 10.4, top: 59, grip: 1.22, value: 0, rim: 'steel', engine: 'eight', hp: 1250, siren: true }),
  coupe: car('Vey Halyard', { mass: 1330, half: [0.94, 0.61, 2.16], wr: 0.345, ww: 0.25, zf: 1.32, zr: -1.28, tx: 0.79, cg: 0.42, accel: 11.2, top: 63, drive: 0.35, grip: 1.26, freq: 2.2, travel: 0.12, value: 2600, rim: 'multi', seats: 2, engine: 'six', colors: BRIGHT }),
  super: car('Zeffra Obsidian', { mass: 1280, half: [1.01, 0.56, 2.26], wr: 0.35, ww: 0.3, zf: 1.4, zr: -1.3, tx: 0.84, cg: 0.36, accel: 14.6, top: 76, drive: 0.4, grip: 1.42, freq: 2.5, travel: 0.1, brake: 19, value: 6500, rim: 'multi', seats: 2, engine: 'twelve', colors: ['#e8662e', '#d8a62e', '#12857f', '#24282c', '#c9ced1', '#8d1f3a'] }),
  muscle: car('Harrow Maul', { mass: 1620, half: [0.97, 0.66, 2.44], wr: 0.36, ww: 0.27, zf: 1.48, zr: -1.36, tx: 0.8, cg: 0.45, accel: 12.2, top: 62, drive: 0, grip: 1.1, value: 2100, seats: 2, engine: 'eight', loose: 1, colors: ['#c4402c', '#1f4d73', '#24282c', '#d06a3b', '#3c4a34', '#d8a62e'] }),
  suv: car('Corvane Ridgeback', { mass: 2150, half: [1.0, 0.9, 2.43], wr: 0.405, ww: 0.26, zf: 1.46, zr: -1.4, tx: 0.84, cg: 0.62, accel: 8.6, top: 53, drive: 0.5, grip: 1.12, travel: 0.22, hp: 1300, value: 1700, engine: 'eight', offroad: 1 }),
  pickup: car('Harrow Drayman', { mass: 2000, half: [1.0, 0.88, 2.65], wr: 0.41, ww: 0.26, zf: 1.67, zr: -1.45, tx: 0.84, cg: 0.62, accel: 7.8, top: 48, drive: 0.4, travel: 0.22, hp: 1250, value: 1000, rim: 'steel', seats: 2, engine: 'eight', offroad: 1, colors: ['#8f2b22', '#e9e5da', '#5d7f95', '#3c4a34', '#22282c', '#b8862f'] }),
  tow: car("Quill & Sons Tow", { mass: 2700, half: [1.0, 0.9, 2.85], wr: 0.41, ww: 0.26, zf: 1.87, zr: -1.65, tx: 0.84, cg: 0.62, accel: 7.6, top: 47, drive: 0.4, travel: 0.2, hp: 1700, value: 0, rim: 'steel', seats: 2, engine: 'diesel', offroad: 0.6 }),
  van: car('Pell Carrier', { mass: 2250, half: [1.01, 1.14, 2.6], wr: 0.36, ww: 0.24, zf: 1.68, zr: -1.52, tx: 0.84, cg: 0.66, accel: 6.4, top: 43, drive: 1, grip: 1.02, value: 800, rim: 'steel', seats: 2, engine: 'diesel', colors: ['#e9e5da', '#c9ced1', '#5d7f95', '#b8862f', '#22282c'] }),
  ambulance: car('Pell Medic', { mass: 2400, half: [1.01, 1.16, 2.6], wr: 0.36, ww: 0.24, zf: 1.68, zr: -1.52, tx: 0.84, cg: 0.62, accel: 8.4, top: 52, drive: 1, value: 0, rim: 'steel', seats: 2, engine: 'diesel', siren: true }),
  cashvan: car('Savings Bullion Van', { mass: 3900, half: [1.01, 1.15, 2.66], wr: 0.36, ww: 0.24, zf: 1.68, zr: -1.52, tx: 0.84, cg: 0.62, accel: 6.6, top: 44, drive: 0, hp: 3600, value: 0, rim: 'dark', seats: 2, engine: 'diesel', armour: 0.35 }),
  truck: car('Pell Stevedore', { mass: 4600, half: [1.12, 1.5, 3.45], wr: 0.44, ww: 0.28, zf: 2.42, zr: -2.05, tx: 0.93, cg: 0.8, accel: 5, top: 37, drive: 0, grip: 0.98, hp: 2200, value: 1100, rim: 'steel', seats: 2, engine: 'diesel', freq: 1.7 }),
  bus: car('Cindra Transit', { mass: 8800, half: [1.27, 1.5, 5.6], wr: 0.48, ww: 0.3, zf: 3.9, zr: -3.2, tx: 1.06, cg: 0.85, accel: 4.2, top: 33, drive: 0, grip: 0.98, hp: 3000, lock: 0.75, value: 0, rim: 'steel', seats: 8, engine: 'diesel', freq: 1.5 }),
  bike: car('Vey Needle', { kind: 'bike', mass: 260, half: [0.3, 0.55, 0.98], wr: 0.31, ww: 0.16, zf: 0.74, zr: -0.68, tx: 0.24, cg: 0.42, accel: 14, top: 70, drive: 0, grip: 1.3, lock: 0.5, hp: 600, value: 1500, rim: 'moto', seats: 1, engine: 'bike', colors: BRIGHT }),
  monster: car('Harrow Stomper', { mass: 3400, half: [1.24, 1.36, 2.45], wr: 0.8, ww: 0.6, zf: 1.52, zr: -1.46, tx: 1.14, cg: 1.1, accel: 11, top: 46, drive: 0.5, grip: 1.24, freq: 1.35, travel: 0.42, rest: 0.42, zeta: 0.36, hp: 4200, value: 0, rim: 'lug', seats: 2, engine: 'eight', offroad: 1, stomp: 1, eye: [0, 2.35, 0.95], colors: ['#5b3fb0', '#1f8f5a', '#c4302c', '#1f6fb0'] }),
  kart: car('Tamarin Bean', { mass: 380, half: [0.64, 0.42, 1.02], wr: 0.165, ww: 0.17, zf: 0.68, zr: -0.62, tx: 0.52, cg: 0.2, accel: 12, top: 38, drive: 0, grip: 1.75, lock: 0.6, freq: 3, travel: 0.06, rest: 0.1, hp: 900, value: 0, rim: 'dark', seats: 1, engine: 'small', open: 1, dim: 1, eye: [0, 1.0, 0.2], pose: { lean: -0.42, feet: [-0.05, 0.66], wheel: [0, 0.32, 0.46] }, colors: ['#e2543a', '#f6c531', '#1f8fb0', '#4aa84a', '#e86aa0'] }),
  buggy: car('Harrow Sandflea', { mass: 900, half: [0.88, 0.8, 1.72], wr: 0.4, ww: 0.32, zf: 1.22, zr: -1.12, tx: 0.82, cg: 0.46, accel: 12.5, top: 56, drive: 0.3, grip: 1.3, freq: 1.55, travel: 0.32, rest: 0.34, hp: 1300, value: 0, rim: 'dark', seats: 2, engine: 'four', offroad: 1, open: 1, eye: [0, 1.36, 0.6], colors: ['#f26a1b', '#1f9f8f', '#f6c531', '#c4302c'] }),
  icecream: car('Pell Softserve', { mass: 2250, half: [1.01, 1.18, 2.6], wr: 0.36, ww: 0.24, zf: 1.68, zr: -1.52, tx: 0.84, cg: 0.6, accel: 7.4, top: 46, drive: 1, grip: 1.05, hp: 1500, value: 0, rim: 'steel', seats: 2, engine: 'diesel', jingle: 1, colors: ['#fff0d8'] }),
  // aeroplanes: stall, slow, cruise and top are airspeeds in m/s; the undercarriage is an ordinary set of wheels
  plane: air('Tamarin Puffin', { mass: 1100, half: [0.66, 1.18, 3.2], wr: 0.26, ww: 0.16, zf: 2.0, zr: -0.48, tx: 1.05, accel: 8.5, stall: 15, slow: 20, cruise: 33, top: 50, turn: 1.0, belly: 0.72, span: 5, eye: [0, 2.06, 1.4], props: [[0, 1.19, 2.96, 1.02]], colors: ['#1f7f9a', '#c4302c', '#3a8f4a', '#5b3fb0'] }),
  seaplane: air('Kane Duckfoot', { mass: 1500, half: [0.72, 1.5, 3.2], wr: 0.2, ww: 0.14, zf: 1.7, zr: -0.6, tx: 1.25, accel: 9, stall: 15, slow: 20, cruise: 31, top: 45, turn: 0.95, belly: 0.3, span: 5, floats: 1, eye: [0, 2.68, 1.4], props: [[0, 1.81, 2.96, 1.02]], colors: ['#f6c531', '#f2ede2', '#1f9f8f'] }),
  jet: air('Zeffra Sparkler', { mass: 1900, half: [0.72, 1.2, 3.9], wr: 0.24, ww: 0.17, zf: 2.55, zr: -0.8, tx: 0.98, accel: 17, stall: 22, slow: 32, cruise: 60, top: 98, turn: 0.86, belly: 0.62, span: 3.9, jet: 1, eye: [0, 1.95, 2.4], engine: 'jet', colors: ['#1f4fb0', '#c4302c', '#24282c', '#7a3fb0'] }),
  boat: { name: 'Kane Skiff', kind: 'boat', mass: 1500, half: [1.1, 0.7, 3.4], cg: 0.35, accel: 9, top: 30, hp: 1200, value: 2200, seats: 4, engine: 'boat', colors: ['#12857f', '#1f4d73', '#c4402c', '#22282c'] },
  speedboat: { name: 'Kane Rooster', kind: 'boat', mass: 1700, half: [1.2, 0.75, 4.2], cg: 0.35, accel: 21, top: 62, drag: 0.5, turn: 1.15, hp: 1800, value: 0, seats: 4, engine: 'boat', deck: 0.86, plume: 1, eye: [0, 1.6, 0.9], colors: ['#c4302c', '#1f4fb0', '#f26a1b', '#5b3fb0'] },
  jetski: { name: 'Vey Tadpole', kind: 'boat', mass: 420, half: [0.52, 0.5, 1.5], cg: 0.25, accel: 19, top: 50, drag: 0.6, turn: 1.75, hp: 900, value: 0, seats: 2, engine: 'ski', deck: 0.4, ski: 1, dim: 1, eye: [0, 1.5, 0.2], colors: ['#4aa84a', '#f26a1b', '#1f8fb0', '#e86aa0'] },
  hover: { name: 'Pell Puddle', kind: 'hover', mass: 1300, half: [1.36, 0.8, 2.65], cg: 0.5, accel: 11, top: 34, hp: 1600, value: 0, seats: 2, engine: 'fan', deck: 0.76, eye: [0, 1.78, 0.6], props: [[0, 1.72, -1.72, 0.84]], colors: ['#1f8fb0', '#c4302c', '#4aa84a'] },
  balloon: { name: 'Big Marmalade', kind: 'balloon', mass: 700, half: [0.86, 0.6, 0.86], cg: 0.5, accel: 4, top: 9, hp: 1400, value: 0, seats: 2, engine: 'none', deck: 0.12, dim: 1, eye: [0, 1.7, 0.7], pose: { lean: 0.02, feet: [-0.87, 0.02, 0.13], wheel: [0, 0.25, 0.4] }, colors: ['#f08a24'] },
  heli: { name: 'Thorne Kittiwake', kind: 'heli', mass: 1400, half: [1.05, 1.3, 2.6], cg: 1.3, top: 52, hp: 1100, value: 0, seats: 2, engine: 'heli', colors: ['#d06a3b', '#1f4d73'] },
  heliP: { name: 'Constabulary Kittiwake', kind: 'heli', mass: 1400, half: [1.05, 1.3, 2.6], cg: 1.3, top: 56, hp: 1300, value: 0, seats: 2, engine: 'heli', colors: ['#e9edef'] },
};

const V = () => new THREE.Vector3(), near = [], box = { x: 0, z: 0, hx: 0, hz: 0, cs: 1, sn: 0 };
const n = V(), rc = V(), vc = V(), f = V(), s2 = V(), im = V(), tmp = V(), loc = V();
const STEP = { boat: 'stepBoat', heli: 'stepHeli', plane: 'stepPlane', hover: 'stepHover', balloon: 'stepBalloon' };
let nextId = 1;

export class Vehicle {
  constructor(type, x, y, z, yaw = 0, o = {}) {
    const s = (this.spec = SPEC[type]); this.type = type; this.id = nextId++; this.kind = s.kind;
    this.p = new THREE.Vector3(x, y + s.cg, z); this.q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    this.v = V(); this.w = V(); this.X = V(); this.Y = V(); this.Z = V();
    const [hx, hy, hz] = s.half, m = s.mass, k = s.kind === 'bike' ? 4 : 1; // principal inertia of the box
    this.Ii = [1 / ((m * (hy * hy + hz * hz)) / 3 * 1.15), 1 / ((m * (hx * hx + hz * hz)) / 3), 1 / ((m * (hx * hx + hy * hy)) / 3 * 1.7 * k)];
    this.color = o.color || s.colors[(Math.random() * s.colors.length) | 0]; this.dirt = o.dirt ?? Math.random() ** 2 * 0.8;
    this.hp = s.hp; this.dents = [0, 0, 0, 0]; this.burnt = 0; this.fire = 0; this.dead = false; this.drowned = 0; this.flip = 0;
    this.throttle = 0; this.steer = 0; this.hand = false; this.lift = 0; this.pitchIn = 0; // inputs
    this.sa = 0; this.rpm = 0.1; this.gear = 1; this.spin = 0; this.lean = 0; this.leanV = 0; this.airT = 0; this.slipA = 0; this.slip = 0; this.surf = { mu: 1, drag: 0, kind: 'road' };
    this.engineOn = false; this.siren = false; this.sirenT = Math.random() * 4; this.horn = 0; this.blink = 0; this.lightsOff = false; this.locked = false;
    this.driver = null; this.npc = null; this.passengers = []; this.asleep = !!o.asleep; this.role = o.role || 'any'; this.keep = false; this.age = 0; this.last = { by: null, t: -99 };
    this.wheels = [];
    if (s.wr) {
      const W2 = (TAU * s.freq) ** 2, L = s.zf - s.zr; this.c0 = GRAV / W2; // sag at rest
      for (const [sx, z2, fr] of [[1, s.zf, 1], [-1, s.zf, 1], [1, s.zr, 0], [-1, s.zr, 0]]) {
        const share = (m * (fr ? -s.zr : s.zf)) / L / 2, k2 = share * W2;
        this.wheels.push({ x: s.tx * sx, z: z2, front: !!fr, my: s.wr - s.cg + s.rest, k: k2, c: 2 * s.zeta * Math.sqrt(k2 * share), comp: this.c0, on: false, load: 0, slip: 0, rot: 0, av: 0, cx: 0, cy: 0, cz: 0, drive: s.kind === 'plane' ? 0 : (fr ? s.drive : 1 - s.drive) / 2 });
      }
    }
    this.basis();
  }
  get yaw() { return Math.atan2(this.Z.x, this.Z.z); }
  get speed() { return this.v.length(); }
  get fwd() { return this.v.dot(this.Z); }
  get x() { return this.p.x; } get z() { return this.p.z; }
  get y() { return this.p.y - this.spec.cg; }
  get flies() { return this.kind === 'heli' || this.kind === 'plane' || this.kind === 'balloon'; }
  /** Clear air underneath, counting the sea as ground. */
  get above() { const { x, y, z } = this.p, h = y - this.spec.cg; return h - Math.max(floorAt(x, z, y, 0), heightAt(x, z) < 0 ? 0 : -99); }
  basis() {
    const { x, y, z, w } = this.q;
    this.X.set(1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)); this.Y.set(2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)); this.Z.set(2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y));
  }
  /** Local point ( x left, y above the road, z forward ) to world. */
  toWorld(x, y, z, o = V()) { const h = y - this.spec.cg; return o.set(this.p.x + this.X.x * x + this.Y.x * h + this.Z.x * z, this.p.y + this.X.y * x + this.Y.y * h + this.Z.y * z, this.p.z + this.X.z * x + this.Y.z * h + this.Z.z * z); }
  toLocal(x, y, z, o = V()) { tmp.set(x - this.p.x, y - this.p.y, z - this.p.z); return o.set(tmp.dot(this.X), tmp.dot(this.Y), tmp.dot(this.Z)); }
  setPose(x, y, z, yaw) { this.p.set(x, y + this.spec.cg, z); this.q.setFromAxisAngle(tmp.set(0, 1, 0), yaw); this.v.set(0, 0, 0); this.w.set(0, 0, 0); this.basis(); this.sa = 0; }
  wake() { this.asleep = false; }

  velAt(r, o) { const w = this.w, v = this.v; return o.set(v.x + w.y * r.z - w.z * r.y, v.y + w.z * r.x - w.x * r.z, v.z + w.x * r.y - w.y * r.x); }
  /** Inverse of the effective mass felt at r along unit direction d. */
  invMass(r, d) {
    const cx = r.y * d.z - r.z * d.y, cy = r.z * d.x - r.x * d.z, cz = r.x * d.y - r.y * d.x, { X, Y, Z, Ii } = this;
    const a = cx * X.x + cy * X.y + cz * X.z, b = cx * Y.x + cy * Y.y + cz * Y.z, c = cx * Z.x + cy * Z.y + cz * Z.z;
    return 1 / this.spec.mass + a * a * Ii[0] + b * b * Ii[1] + c * c * Ii[2];
  }
  impulse(r, jx, jy, jz, spin = 1) {
    const k = 1 / this.spec.mass; this.v.x += jx * k; this.v.y += jy * k; this.v.z += jz * k;
    this.torque((r.y * jz - r.z * jy) * spin, (r.z * jx - r.x * jz) * spin, (r.x * jy - r.y * jx) * spin);
  }
  /** Angular impulse in world space. */
  torque(tx, ty, tz) {
    const { X, Y, Z, Ii, w } = this, a = (tx * X.x + ty * X.y + tz * X.z) * Ii[0], b = (tx * Y.x + ty * Y.y + tz * Y.z) * Ii[1], c = (tx * Z.x + ty * Z.y + tz * Z.z) * Ii[2];
    w.x += X.x * a + Y.x * b + Z.x * c; w.y += X.y * a + Y.y * b + Z.y * c; w.z += X.z * a + Y.z * b + Z.z * c;
  }

  update(dt, subs = 2) {
    this.age += dt; if (this.siren) this.sirenT += dt; this.horn = Math.max(0, this.horn - dt); this.blink += dt;
    if (this.asleep) return;
    if (this.wheels.length) this.sampleSurface();
    const h = dt / subs;
    for (let i = 0; i < subs; i++) { this[STEP[this.kind] || 'stepCar'](h); this.integrate(h); this.collideStatic(); }
    this.afterStep(dt);
  }
  integrate(dt) {
    const { p, v, w, q } = this, sp = v.length(); if (sp > 110) v.multiplyScalar(110 / sp); const ws = w.length(); if (ws > 11) w.multiplyScalar(11 / ws);
    p.addScaledVector(v, dt);
    const hx = w.x * dt * 0.5, hy = w.y * dt * 0.5, hz = w.z * dt * 0.5, { x, y, z, w: qw } = q;
    q.set(x + hx * qw + hy * z - hz * y, y + hy * qw + hz * x - hx * z, z + hz * qw + hx * y - hy * x, qw - hx * x - hy * y - hz * z).normalize(); this.basis();
  }
  sampleSurface() {
    const s = this.surf, { x, z } = this.p, wet = U.uWet.value, y = this.p.y;
    const off = !isTown(x, z) && roadDist(x, z) > 0.9 && y < heightAt(x, z) + 2.5; const rug = this.spec.offroad || 0;
    if (!off) { s.kind = 'road'; s.mu = 1 - 0.16 * wet; s.drag = 0; } else if (y < 4.2) { s.kind = 'sand'; s.mu = 0.66 + 0.14 * rug; s.drag = 2.6 - 1.6 * rug; } else { s.kind = 'grass'; s.mu = 0.76 + 0.14 * rug - 0.1 * wet; s.drag = 1.3 - 0.9 * rug; }
  }

  /* ---------------------------------------------------------------- car */

  stepCar(dt) {
    const s = this.spec, { p, v, w, X, Y, Z } = this, vf = v.dot(Z), sp = Math.abs(vf), m = s.mass, dead = this.dead || this.drowned > 1.2 || !this.engineOn;
    v.y -= GRAV * dt; if (this.onGround > 1) this.wayF = vf;
    // steering: less lock at speed, and the front wheels help chase a slide
    const slide = sp > 5 && vf > 0 ? Math.atan2(v.dot(X), Math.abs(vf)) : 0; this.slipA = slide;
    const max = s.lock * lerp(1, 0.16, smooth(4, 46, sp)), aid = clamp(slide, -0.7, 0.7) * (this.hand ? 0.35 : 0.72), want = clamp(this.steer * max + aid, -s.lock * 1.15, s.lock * 1.15);
    this.sa = damp(this.sa, want, this.steer === 0 ? 11 : 8, dt);
    const cs = Math.cos(this.sa), sn = Math.sin(this.sa), t = dead ? 0 : this.throttle;
    // longitudinal demand: throttle against the direction of travel is braking
    let acc = 0, brk = 0;
    if (t > 0) { if (vf < -1) brk = s.brake * t; else acc = s.accel * t * Math.pow(Math.max(0, 1 - vf / s.top), 0.62) * lerp(0.78, 1, smooth(0, 7, vf)); } else if (t < 0) { if (vf > 1) brk = s.brake * -t; else acc = s.accel * 0.62 * t * Math.max(0, 1 + vf / 13); } else brk = dead ? 3.5 : 1.1 + sp * 0.03;
    if (!this.driver && !this.npc && !this.towed) brk = Math.max(brk, 6);
    this.braking = (t < 0 && vf > 1) || (t > 0 && vf < -1) || this.hand; this.reversing = vf < -0.4 && t < 0;
    brk += this.surf.drag * Math.min(1, sp / 6);
    let on = 0, slipMax = 0; const mu0 = s.grip * this.surf.mu * GRAV; void mu0;
    for (const wh of this.wheels) {
      rc.set(X.x * wh.x + Y.x * wh.my + Z.x * wh.z, X.y * wh.x + Y.y * wh.my + Z.y * wh.z, X.z * wh.x + Y.z * wh.my + Z.z * wh.z);
      const mx = p.x + rc.x, my = p.y + rc.y, mz = p.z + rc.z, free = s.rest + this.c0 + s.wr, up = Math.max(Y.y, 0.4); let gx = mx - Y.x * free, gz = mz - Y.z * free;
      let gy = floorAt(gx, gz, my - 0.22, 0, 0.5); if (s.stomp && this.lump) gy = this.lump(gx, gz, gy); const dist = (my - gy) / up, comp = free - dist, was = wh.on; wh.on = comp > 0 && Y.y > 0.28; wh.slip = 0;
      if (!wh.on) { wh.comp = damp(wh.comp, -0.06, 9, dt); wh.load = 0; if (wh.drive && t) wh.av = damp(wh.av, (t * s.top) / s.wr, 2, dt); wh.rot += wh.av * dt; continue; }
      on++; if (hit.col) n.set(-hit.sx, 1, -hit.sz).normalize(); else groundNormal(gx, gz, n);
      wh.comp = Math.min(comp, this.c0 + s.travel + 0.05); rc.addScaledVector(Y, -dist); velContact(this, rc, vc);
      wh.cx = p.x + rc.x; wh.cy = gy; wh.cz = p.z + rc.z;
      let N = wh.k * comp - wh.c * vc.dot(n); const over = comp - this.c0 - s.travel; if (over > 0) N += wh.k * 7 * over - wh.c * 1.5 * Math.min(0, vc.dot(n));
      N = clamp(N, 0, wh.k * this.c0 * 7); wh.load = N; void was; this.impulse(rc, n.x * N * dt, n.y * N * dt, n.z * N * dt);
      if (over > 0.02) { velContact(this, rc, vc); const need = Math.min(2.4, over * 7) - vc.dot(n); if (need > 0) { const j = (need * 0.6) / this.invMass(rc, n); this.impulse(rc, n.x * j, n.y * j, n.z * j); } } // bump stops are solid
      // tyre frame on the ground plane
      if (wh.front) f.set(Z.x * cs + X.x * sn, Z.y * cs + X.y * sn, Z.z * cs + X.z * sn); else f.copy(Z);
      f.addScaledVector(n, -f.dot(n)).normalize(); s2.crossVectors(n, f); velContact(this, rc, vc); const vl = vc.dot(f), vs = vc.dot(s2);
      let mu = s.grip * this.surf.mu * (wh.front ? 1 : 1.06), jm = mu * N * dt; const lock = this.hand && !wh.front;
      const share = (wh.load || N) / (m * GRAV); let jl; const eff = 1 / this.invMass(rc, f);
      if (lock) jl = -Math.sign(vl) * Math.min(Math.abs(vl) * eff, jm * 0.5); else { jl = acc * m * wh.drive * dt; const lim = jm * (s.loose && !wh.front && sp < 24 ? 1.02 : 0.9); jl = clamp(jl, -lim, lim); if (brk) jl -= Math.sign(vl) * Math.min(Math.abs(vl) * eff * 0.9, brk * m * share * dt, jm * 0.96); }
      const al = Math.atan2(Math.abs(vs), Math.max(Math.abs(vl), 1.4)), room = Math.sqrt(Math.max(0.12, 1 - (0.72 * jl * jl) / (jm * jm + 1e-6))), cap = jm * Math.sin(1.42 * Math.atan(11 * al)) * room * (lock ? 0.36 : !wh.front && Math.abs(slide) > 0.3 && t > 0.3 ? 0.86 : 1);
      const js = -Math.sign(vs) * Math.min(cap, Math.abs(vs) / this.invMass(rc, s2));
      wh.slip = clamp(Math.max((al - 0.13) * 2.4 * smooth(2, 7, Math.hypot(vl, vs)), lock ? smooth(1, 6, Math.abs(vl)) : 0, s.loose && acc > 6 && wh.drive && sp < 14 && sp > 0.5 ? 0.5 : 0, this.braking && brk > 9 && sp > 12 ? 0.35 : 0)); slipMax = Math.max(slipMax, wh.slip);
      // forces act partway up towards the centre of mass, which tames body roll and rollovers
      const lift = -rc.y; im.set(rc.x, rc.y + lift * 0.68, rc.z); this.impulse(im, f.x * jl + s2.x * js, f.y * jl + s2.y * js, f.z * jl + s2.z * js);
      wh.av = lock ? 0 : vl / s.wr + (wh.slip > 0.4 && acc > 5 && wh.drive ? 26 : 0); wh.rot += wh.av * dt;
    }
    this.onGround = on; this.slip = slipMax;
    if (on >= 2) {
      this.airT = 0;
      // steer assistance: pull yaw rate towards what the wheels ask for
      const L = s.zf - s.zr, lat = (s.grip * GRAV * 1.05) / Math.max(sp, 3), wantY = clamp((vf * Math.tan(this.sa)) / L, -lat, lat), yr = w.dot(Y), k = this.hand ? 0.4 : 3.2, flat = Math.hypot(v.x, v.z); w.addScaledVector(Y, (wantY - yr) * Math.min(1, k * dt));
      if (this.hand && this.steer && flat > 3.5) w.addScaledVector(Y, (this.steer * 3.1 - yr) * Math.min(1, 3.6 * smooth(3.5, 9, flat) * dt)); // handbrake turns come round
      const roll = w.dot(Z); w.addScaledVector(Z, -roll * Math.min(1, 2.4 * dt)); if (s.top > 60) v.y -= sp * 0.02 * dt;
    } else if (this.kind === 'plane') this.airT += dt; else {
      this.airT += dt; w.multiplyScalar(1 - Math.min(1, 0.9 * dt));
      if (this.driver && this.airT > 0.12 && this.kind === 'car') { // flips and rolls while the handbrake is held; otherwise it flies like an arrow and lands on its wheels
        const rx = w.dot(X), rz = w.dot(Z), over = Y.y < 0.35 && Math.max(Math.abs(rx), Math.abs(rz)) > 1.6; if (over && !this.trick) { const b = Math.abs(rx) > Math.abs(rz) ? X : Z, a = b === X ? rx : rz; w.addScaledVector(b, (Math.sign(a) * 7 - a) * Math.min(1, 7 * dt)); } // past the point of no return: carry the turn through
        else if (this.trick && (this.airPitch || this.steer)) { const k = Math.min(1, 7 * dt), a = (this.airPitch || 0) * 6.6 - w.dot(X), b = -this.steer * 6.6 - w.dot(Z); w.addScaledVector(X, a * k); w.addScaledVector(Z, b * k); }
        else { const h = Math.hypot(v.x, v.z), pit = h > 4 ? clamp(Math.atan2(v.y, h) * 0.6, -0.4, 0.4) * (this.wayF < 0 ? -1 : 1) : 0, dr = this.wayF < 0 ? -1 : 1, ya = h > 6 ? Math.atan2(v.x * dr, v.z * dr) : this.yaw, cp = Math.cos(pit), sp1 = Math.sin(pit), k = Math.min(1, ease(4.5, 2.4) * dt); n.set(Math.sin(ya) * cp, sp1, Math.cos(ya) * cp); tmp.crossVectors(Z, n); im.set(-Math.sin(ya) * sp1, cp, -Math.cos(ya) * sp1); s2.crossVectors(Y, im); tmp.add(s2).multiplyScalar(ease(3, 1.6)); w.x += (tmp.x - w.x) * k; w.y += (tmp.y - w.y) * k; w.z += (tmp.z - w.z) * k; } }
      else if (this.driver && this.airT > 0.12) { if (this.trick) { const a = (this.airPitch || 0) * 6.6 - w.dot(X); w.addScaledVector(X, a * Math.min(1, 9 * dt)); } }
      else if (Y.y > 0.2) { tmp.set(Y.z, 0, -Y.x); w.addScaledVector(tmp, -1.6 * dt); } // settle towards level
    }
    // air drag beyond the engine's own limit
    const dr = 0.00042 * v.length() * dt; v.x -= v.x * dr; v.z -= v.z * dr;
    if (this.kind === 'bike') this.holdUpright(dt, on);
    this.bodyGround(dt, on); if (!s.floats) this.wade(dt);
    // parked cars stop dead rather than creep
    if (sp < 0.25 && !t && on === 4 && Math.abs(v.y) < 0.2) { const k = Math.min(1, 14 * dt); v.x -= v.x * k; v.z -= v.z * k; w.multiplyScalar(1 - k); }
  }
  holdUpright(dt, on) {
    const { Y, w, X, Z } = this; if (!on && this.trick && this.airPitch) return; if (on) groundNormal(this.p.x, this.p.z, n); else n.set(0, 1, 0); tmp.crossVectors(Y, n); w.addScaledVector(tmp, 60 * dt); const a = w.dot(X), c = w.dot(Z); w.addScaledVector(X, -a * Math.min(1, 7 * dt)); w.addScaledVector(Z, -c * Math.min(1, 12 * dt));
    const lat = clamp((this.fwd * this.w.dot(Y)) / GRAV, -1.3, 1.3); this.lean = damp(this.lean, on ? Math.atan(lat) * 0.92 : this.lean * 0.98, 7, dt);
  }
  /** Bodywork against the ground: roofs, bumpers and hard landings. */
  bodyGround(dt, on) {
    const { p, X, Y, Z, v } = this, s = this.spec, [hx, hy, hz] = s.half; if (on === 4 && Y.y > 0.93) return;
    const lo = (s.belly ?? 0.24) - s.cg, hi = hy * 2 - s.cg - 0.05, low = Y.y > 0.55; let deep = 0;
    for (let i = 0; i < 8; i++) {
      const top = i > 3; if (top && low) break; const lx = (i & 1 ? hx : -hx) * (top ? 0.72 : 0.96), ly = top ? hi : lo, lz = (i & 2 ? hz : -hz) * (top ? 0.45 : 0.96);
      rc.set(X.x * lx + Y.x * ly + Z.x * lz, X.y * lx + Y.y * ly + Z.y * lz, X.z * lx + Y.z * ly + Z.z * lz);
      const g = floorAt(p.x + rc.x, p.z + rc.z, p.y + 0.1, 0), pen = g - (p.y + rc.y); if (pen <= 0 || pen > 1.8) continue;
      velContact(this, rc, vc); n.set(0, 1, 0); const vn = vc.y; deep = Math.max(deep, pen);
      if (vn < 0) { const j = (-vn * 1.12) / this.invMass(rc, n); this.impulse(rc, 0, j, 0); if (vn < -4) this.crash(rc, -vn * 0.7, 'ground'); velContact(this, rc, vc); const t = Math.hypot(vc.x, vc.z); if (t > 0.05) { im.set(vc.x / t, 0, vc.z / t); const jt = Math.min(t / this.invMass(rc, im), 0.42 * j + 0.42 * s.mass * GRAV * dt * 0.3); this.impulse(rc, -im.x * jt, 0, -im.z * jt); if (t > 5) bus.emit('scrape', { x: p.x + rc.x, y: g, z: p.z + rc.z, v: t }); } }
    }
    if (deep > 0) p.y += Math.min(deep, 0.3) * 0.5;
    // stuck on the roof or side: let the driver rock it back over
    if (Y.y < 0.35 && v.length() < 2.5) { this.flip += dt; if (this.flip > 1.3 && (this.driver || this.npc) && !this.dead) { tmp.crossVectors(Y, n.set(0, 1, 0)); if (tmp.lengthSq() < 0.02) tmp.copy(Z); tmp.normalize(); this.w.addScaledVector(tmp, 17 * dt); if (this.v.y < 1.5) v.y += (GRAV + 6) * dt; } } else this.flip = 0;
  }
  /** Cars flood and sink. */
  wade(dt) {
    const { p, v, w } = this, wl = waveAt(p.x, p.z), depth = wl - (p.y - this.spec.cg + 0.35); if (depth < 0 || heightAt(p.x, p.z) > 0.6) { this.drowned = Math.max(0, this.drowned - dt * 0.4); this.wet = 0; return; }
    if (!this.wet) { this.wet = 1; if (v.length() > 4) bus.emit('splash', { x: p.x, y: wl, z: p.z, k: clamp(v.length() / 18, 0.4, 2) }); }
    const k = clamp(depth / 1.1); v.multiplyScalar(1 - Math.min(1, (0.6 + 2.2 * k) * dt)); w.multiplyScalar(1 - Math.min(1, 2 * dt)); this.drowned += dt * (depth > 0.4 ? 1 : 0.2); const sink = Math.max(0, 1 - this.drowned / 7); v.y += GRAV * k * (0.72 + 0.4 * sink) * dt; if (this.drowned > 1.2) this.engineOn = false;
  }

  /* ---------------------------------------------------------------- boat */

  stepBoat(dt) {
    const s = this.spec, { p, v, w, X, Y, Z } = this, vf = v.dot(Z), vl = v.dot(X), m = s.mass; v.y -= GRAV * dt; let wet = 0; const t = this.dead ? 0 : this.throttle;
    const kx = s.half[0] / 1.1, kz = s.half[2] / 3.4;
    for (const [px, pz] of [[0.75, 2.1], [-0.75, 2.1], [0.95, -0.4], [-0.95, -0.4], [0.9, -2.9], [-0.9, -2.9]]) {
      const lx = px * kx, lz = pz * kz; rc.set(X.x * lx + Y.x * -0.5 + Z.x * lz, X.y * lx + Y.y * -0.5 + Z.y * lz, X.z * lx + Y.z * -0.5 + Z.z * lz); const wx = p.x + rc.x, wz = p.z + rc.z, y = p.y + rc.y, d = waveAt(wx, wz) - y; velContact(this, rc, vc);
      if (d > 0) { wet++; const j = (m / 6) * (Math.min(d, 0.9) * 46 - vc.y * 4.2) * dt; this.impulse(rc, 0, Math.max(0, j), 0); }
      const g = heightAt(wx, wz), pen = g - y; if (pen > 0) { n.set(0, 1, 0); if (vc.y < 0) this.impulse(rc, 0, -vc.y / this.invMass(rc, n), 0); p.y += pen * 0.2; const k = Math.min(1, 5 * dt); v.x -= v.x * k; v.z -= v.z * k; this.aground = 1; }
    }
    this.afloat = wet > 0; this.onGround = wet; const k = wet / 6;
    if (wet > 1) {
      const drive = t > 0 ? s.accel * t * Math.max(0, 1 - vf / s.top) : 5 * t * Math.max(0, 1 + vf / 7); v.addScaledVector(Z, drive * k * dt); v.addScaledVector(X, -vl * Math.min(1, 2.1 * dt)); v.addScaledVector(Z, -vf * Math.min(1, (s.drag ?? 1) * (0.16 + Math.abs(vf) * 0.006) * dt));
      const turn = this.steer * 1.15 * (s.turn ?? 1) * clamp(Math.abs(vf) / 7) * (vf < 0 ? -1 : 1) * lerp(1, 0.62, clamp(vf / s.top)); w.y = damp(w.y, turn, 2.6, dt); w.addScaledVector(X, -clamp(vf / s.top) * 0.55 * dt * (t > 0 ? 1 : 0)); w.addScaledVector(Z, turn * clamp(Math.abs(vf) / 12) * (s.ski ? 0.5 : 1.7) * dt * -1); if (s.ski) { w.addScaledVector(X, clamp(Z.y < 0.04 ? (0.04 - Z.y) * 26 : 0, 0, 5) * -dt); if (Z.y < -0.12) v.y += 7 * dt; }
      tmp.set(Y.z, 0, -Y.x); w.addScaledVector(tmp, -5 * dt); w.multiplyScalar(1 - Math.min(1, 1.5 * dt));
    } else w.multiplyScalar(1 - Math.min(1, 0.5 * dt));
    this.sa = damp(this.sa, this.steer * 0.5, 6, dt); this.slip = 0; if (s.ski) this.lean = damp(this.lean, this.steer * 0.36 * clamp(vf / 12), 5, dt);
  }

  /* ---------------------------------------------------------------- helicopter */

  stepHeli(dt) {
    const s = this.spec, { p, v, w, X, Y, Z } = this, dead = this.dead || !this.engineOn; this.rotor = damp(this.rotor || 0, dead ? 0 : 1, dead ? 0.35 : 0.75, dt); this.spin += this.rotor * 34 * dt; const pw = smooth(0.55, 0.95, this.rotor); v.y -= GRAV * dt;
    if (pw > 0.01) {
      const low = this.lift < 0 ? p.y - s.cg - floorAt(p.x, p.z, p.y, 0) : 99, hold = clamp((-v.y + this.lift * Math.min(11, 1.6 + Math.max(0, low) * 0.75)) * 1.7, -9, 12), // sinks gently near the ground
        thrust = (GRAV / Math.max(0.6, Y.y) + hold) * pw; v.addScaledVector(Y, thrust * dt);
      const vf = v.dot(Z), high = p.y > 260 ? -(p.y - 260) * 0.2 : 0; v.y += high * dt; const tp = -this.pitchIn * 0.46 + clamp(vf / s.top, -1, 1) * (this.pitchIn ? 0.04 : -0.18), roll = -this.steer * clamp(0.16 + Math.abs(vf) / 50, 0, 0.55), yr = this.steer * lerp(1.7, 0.95, clamp(vf / 40));
      // wanted up vector: nose down to go forward, bank into the turn
      const yaw = this.yaw, fx = Math.sin(yaw), fz = Math.cos(yaw), lx = Math.cos(yaw), lz = -Math.sin(yaw); n.set(-fx * tp - lx * roll, 1, -fz * tp - lz * roll).normalize(); if (this.onGround && this.lift <= 0) n.set(0, 1, 0); tmp.crossVectors(Y, n); w.addScaledVector(tmp, 13 * pw * dt); w.y = damp(w.y, yr, 3.4, dt); const a = w.dot(X), c = w.dot(Z); w.addScaledVector(X, -a * Math.min(1, 5 * dt)); w.addScaledVector(Z, -c * Math.min(1, 5 * dt));
      const side = v.dot(X); v.addScaledVector(X, -side * Math.min(1, 0.9 * dt)); v.x -= v.x * 0.2 * dt; v.z -= v.z * 0.2 * dt;
    } else if (this.dead) w.y += 3.5 * dt;
    this.onGround = 0; for (const [lx, lz] of [[1, 1.6], [-1, 1.6], [1, -1.2], [-1, -1.2], [0, -5.4]]) { const ly = (lz < -5 ? 1.4 : 0.02) - s.cg; rc.set(X.x * lx + Y.x * ly + Z.x * lz, X.y * lx + Y.y * ly + Z.y * lz, X.z * lx + Y.z * ly + Z.z * lz); const g = Math.max(floorAt(p.x + rc.x, p.z + rc.z, p.y, 0), waveAt(p.x + rc.x, p.z + rc.z) - 0.6), pen = g - p.y - rc.y; if (pen <= 0) continue; this.onGround++; velContact(this, rc, vc); n.set(0, 1, 0); if (vc.y < 0) { this.impulse(rc, 0, (-vc.y * 1.05) / this.invMass(rc, n), 0); if (vc.y < -4) this.crash(rc, -vc.y * 1.5, 'ground'); } p.y += pen * 0.35; const k = Math.min(1, 4 * dt); v.x -= v.x * k; v.z -= v.z * k; w.y -= w.y * k; }
    if (this.onGround > 2 && this.dead && !this.burnt) this.hp = -1;
  }

  /* ---------------------------------------------------------------- aeroplanes */

  /**
   * Flying for people who have never flown: the nose goes where the stick says, the wings level
   * themselves, and lift only fades when it is far too slow. Wheels, brakes and bumps are the car's.
   */
  stepPlane(dt) {
    const s = this.spec, { p, v, w, X, Y, Z } = this, easy = ease(true, false) && this.driver?.isPlayer, run = !this.dead && this.engineOn && this.drowned < 1.2; this.stepCar(dt); let on = this.onGround >= 2; const wet = s.floats ? this.float(dt) : 0; if (wet > 1) on = true;
    this.pw = damp(this.pw || 0, run ? 1 : 0, run ? 1.1 : 0.7, dt); const vf = v.dot(Z), th = run ? this.throttle : 0, L = clamp((vf - s.stall * 0.45) / (s.stall * 0.55)), hi = p.y - s.cg, gnd = Math.max(floorAt(p.x, p.z, p.y, 0), heightAt(p.x, p.z) < 0 ? 0 : -99), up = hi - gnd; this.alt = up; this.spin += (6 + 60 * this.pw * (0.55 + 0.45 * clamp(vf / s.top + Math.max(0, th)))) * dt * this.pw; this.landT = on ? (this.landT || 0) + dt : 0;
    // thrust: on the ground it follows the throttle, in the air it holds a comfortable speed by itself
    if (on) { if (th > 0) v.addScaledVector(Z, s.accel * th * this.pw * Math.max(0, 1 - vf / s.top) * dt); else if (th < 0 && vf < 1 && vf > -4) v.addScaledVector(Z, -5 * dt); } else if (run) { const want = th > 0 ? lerp(s.cruise, s.top, th) : th < 0 ? lerp(s.cruise, s.slow, -th) : s.cruise, a = clamp((want - vf) * 0.8, -10, vf < s.stall ? s.accel * 1.5 : s.accel); v.addScaledVector(Z, a * this.pw * dt); }
    v.addScaledVector(Z, -4.5 * Z.y * L * dt); v.y += GRAV * (on ? Math.min(L, 0.85) : L) * dt;
    if (on && this.landT > (this.flew ? 1.6 : 0.2) && L > 0.96 && th > 0) this.rise = 2.4; // fast enough: it lifts itself off
    // slowing down near the ground means landing
    let climb = run ? this.lift : -0.3; if (easy && run && !on && th < -0.3 && !this.lift && up < 40) climb = -0.55; if (this.rise > 0) { this.rise -= dt; climb = Math.max(climb, 0.5); if (th <= 0 && on) this.rise = 0; }
    if (easy && !on) { // rising ground ahead: ease over it
      const sp = Math.hypot(v.x, v.z), low = Math.max(0, floorAt(p.x, p.z, p.y, 0)); let need = -1; for (const t of [0.5, 1, 1.7, 2.5]) { const x = p.x + v.x * t, z = p.z + v.z * t, top = Math.max(0, floorAt(x, z, 400, 0)); if (top < low + 5) continue; need = Math.max(need, (top + 7 - hi) / Math.max(6, sp * t)); } this.dodge = damp(this.dodge || 0, need > 0.03 ? clamp(need * 2.4, 0, 1.6) : 0, need > 0.03 ? 9 : 2.5, dt); if (this.dodge > 0.03) climb = Math.max(climb, this.dodge); } else this.dodge = 0;
    if (p.y > s.ceil - 25) climb = Math.min(climb, (s.ceil - p.y) / 25); let pit = climb > 0 ? climb * 0.52 : climb * 0.62; if (!on && this.lift <= 0 && run && up < 14) { pit = Math.max(pit, -0.05 - up * 0.028); const sink = easy ? 1.3 + up * 0.42 : 3 + up; if (v.y < -sink) v.y = damp(v.y, -sink, 5, dt); }
    // attitude: turn the nose and wings towards where they are wanted
    const auth = on ? (L > 0.7 ? smooth(0.7, 1, L) * 0.7 : 0) : 0.25 + 0.75 * L, yaw = this.yaw, roll = on ? 0 : this.steer * 0.92 * (run ? 1 : 0), cp = Math.cos(pit), fx = Math.sin(yaw) * cp, fy = Math.sin(pit), fz = Math.cos(yaw) * cp, cr = Math.cos(roll), sr = Math.sin(roll), lx = Math.cos(yaw), lz = -Math.sin(yaw), ux = -Math.sin(yaw) * fy, uy = cp, uz = -Math.cos(yaw) * fy;
    if (auth > 0) { n.set(fx, fy, fz); tmp.crossVectors(Z, n); im.set(ux * cr + lx * sr, uy * cr, uz * cr + lz * sr); s2.crossVectors(Y, im); tmp.add(s2).multiplyScalar(2.6); if (on) tmp.addScaledVector(Y, w.dot(Y)); else tmp.y += this.steer * s.turn * clamp(vf / s.slow, 0.3, 1.1) * (run ? 1 : 0.2); const k = Math.min(1, 5.5 * auth * dt); w.x += (tmp.x - w.x) * k; w.y += (tmp.y - w.y) * k; w.z += (tmp.z - w.z) * k; }
    if (!on) { this.flew = true; v.addScaledVector(X, -v.dot(X) * Math.min(1, 2.8 * L * dt)); v.addScaledVector(Y, -v.dot(Y) * Math.min(1, 3.4 * L * dt)); } else if (this.landT > 3 && vf < 4) this.flew = false;
    if (Y.y < 0.1 && v.length() < 6 && this.driver) { tmp.crossVectors(Y, n.set(0, 1, 0)); if (tmp.lengthSq() < 0.02) tmp.copy(Z); w.addScaledVector(tmp.normalize(), 20 * dt); if (up < 2) v.y += (GRAV + 5) * dt; } // on its back: roll over again
  }
  /** Floats under a seaplane: buoyant, slippery ahead, stubborn sideways. */
  float(dt) {
    const s = this.spec, { p, v, w, X, Y, Z } = this, m = s.mass; let wet = 0; if (heightAt(p.x, p.z) > 1.2) return 0;
    for (const lx of [1.25, -1.25]) for (const lz of [2.2, 0.1, -2.2]) { const ly = -s.cg; rc.set(X.x * lx + Y.x * ly + Z.x * lz, X.y * lx + Y.y * ly + Z.y * lz, X.z * lx + Y.z * ly + Z.z * lz); const wx = p.x + rc.x, wz = p.z + rc.z, d = waveAt(wx, wz) - p.y - rc.y; if (d <= 0) continue; wet++; velContact(this, rc, vc); if (vc.y < -4 && !this.splashT) { this.splashT = 0.4; bus.emit('splash', { x: wx, y: 0, z: wz, k: clamp(-vc.y / 7, 0.5, 1.6) }); } this.impulse(rc, 0, Math.max(0, (m / 6) * (Math.min(d, 0.9) * 40 - vc.y * 5) * dt), 0); }
    this.splashT = Math.max(0, (this.splashT || 0) - dt); this.afloat = wet > 1; if (!wet) return 0; const vf = v.dot(Z), k = wet / 6; v.addScaledVector(X, -v.dot(X) * Math.min(1, 2 * k * dt)); v.addScaledVector(Z, -vf * Math.min(1, (this.throttle > 0 ? 0.1 : this.throttle < 0 ? 0.9 : 0.3) * k * dt)); const turn = this.steer * 0.95 * clamp(0.25 + Math.abs(vf) / 9, 0, 1); w.y = damp(w.y, turn, 2.5, dt); w.x -= w.x * Math.min(1, 1.6 * dt); w.z -= w.z * Math.min(1, 1.6 * dt); this.drowned = 0; this.onGround = Math.max(this.onGround, wet); return wet;
  }

  /* ---------------------------------------------------------------- hovercraft and balloon */

  /** A cushion of air over anything flat enough: sea, sand, road or grass. */
  stepHover(dt) {
    const s = this.spec, { p, v, w, X, Y, Z } = this, m = s.mass, run = !this.dead && this.engineOn; this.pw = damp(this.pw || 0, run ? 1 : 0, 1.5, dt); this.spin += this.pw * (16 + 40 * Math.max(0, this.throttle)) * dt; v.y -= GRAV * dt; let on = 0, sea = 0; const [hx, , hz] = s.half, ride = 0.3 + 0.3 * this.pw;
    for (const a of [0.8, -0.8]) for (const b of [0.85, 0, -0.85]) { const lx = hx * a, lz = hz * b, ly = 0.3 - s.cg; rc.set(X.x * lx + Y.x * ly + Z.x * lz, X.y * lx + Y.y * ly + Z.y * lz, X.z * lx + Y.z * ly + Z.z * lz); const wx = p.x + rc.x, wz = p.z + rc.z, y = p.y + rc.y, f = floorAt(wx, wz, y + 0.5, 0.5), wl = waveAt(wx, wz), top = Math.max(f, wl); if (wl > f) sea++; const c = ride + 0.34 - (y - top); if (c <= 0) continue; on++; velContact(this, rc, vc); this.impulse(rc, 0, Math.max(0, (m / 6) * (Math.min(c, 1) * 40 - vc.y * 5.5) * dt), 0); if (c > 0.9) p.y += (c - 0.9) * 0.2; }
    this.onGround = on; this.afloat = sea > 2; const vf = v.dot(Z), k = on / 6, t = run ? this.throttle : 0;
    if (on > 1) { v.addScaledVector(Z, (t > 0 ? s.accel * t * Math.max(0, 1 - vf / s.top) : 8 * t * Math.max(0, 1 + vf / 8)) * k * dt); v.addScaledVector(X, -v.dot(X) * Math.min(1, (this.hand ? 0.35 : 1.9) * dt)); v.addScaledVector(Z, -vf * Math.min(1, (run ? 0.1 : 1.6) * dt)); }
    w.y = damp(w.y, run ? this.steer * 1.2 * clamp(0.5 + Math.abs(vf) / 16) : 0, 3, dt); w.x -= w.x * Math.min(1, 2.6 * dt); w.z -= w.z * Math.min(1, 2.6 * dt); w.addScaledVector(Z, -this.steer * clamp(vf / 14) * 0.9 * dt); if (Y.y < 0.86 || !on) { tmp.set(Y.z, 0, -Y.x); w.addScaledVector(tmp, -7 * dt); } this.sa = damp(this.sa, this.steer * 0.5, 6, dt); this.slip = 0;
  }
  /** Up when the burner roars, down when it does not, and wherever you point it in between. */
  stepBalloon(dt) {
    const s = this.spec, { p, v, w, Y, Z } = this, run = !this.dead && this.engineOn; this.burn = damp(this.burn || 0, run && this.lift > 0 ? 1 : 0, 5, dt); const g = Math.max(floorAt(p.x, p.z, p.y + 0.2, 0.4), heightAt(p.x, p.z) < 0 ? waveAt(p.x, p.z) - 0.25 : -99), up = p.y - s.cg - g; this.alt = up; const cap = clamp((300 - p.y) / 20), low = clamp(up / 9, 0.16, 1); v.y = damp(v.y, !run ? -1.6 : this.lift > 0 ? 6.5 * cap : this.lift < 0 ? -5.5 * low : up < 0.4 ? 0 : p.y > 300 ? -1 : 0, 1.3, dt);
    const drift = up > 1 ? 1 : 0, sp = run ? this.throttle * s.top * drift : 0, wx = drift * 0.7 * Math.sin(G.time * 0.05), wz = drift * 0.5; v.x = damp(v.x, Z.x * sp + wx, up > 1 ? 0.8 : 3, dt); v.z = damp(v.z, Z.z * sp + wz, up > 1 ? 0.8 : 3, dt); if (up < 0) { p.y -= up; if (v.y < 0) v.y = 0; } this.onGround = up < 0.12 ? 4 : 0; w.y = damp(w.y, run ? this.steer * 0.75 : 0, 2, dt); n.set(-v.x * 0.012 + 0.012 * Math.sin(G.time * 0.9), 1, -v.z * 0.012 + 0.012 * Math.cos(G.time * 0.7)).normalize(); tmp.crossVectors(Y, n); w.x = damp(w.x, tmp.x * 3, 3, dt); w.z = damp(w.z, tmp.z * 3, 3, dt);
  }

  /* ---------------------------------------------------------------- walls and street furniture */

  planBox(o = box) { const yaw = this.yaw, [hx, , hz] = this.spec.half; o.x = this.p.x; o.z = this.p.z; o.hx = hx; o.hz = hz; o.cs = Math.cos(yaw); o.sn = Math.sin(yaw); return o; }
  collideStatic() {
    const { p, v } = this, s = this.spec, [hx, hy, hz] = s.half, R = Math.hypot(hx, hz), y0 = p.y - s.cg, y1 = y0 + hy * 2; queryColliders(p.x, p.z, R + 0.3, near); if (!near.length) return; const a = this.planBox();
    for (const c of near) {
      if (c.ghost || (!c.thick && c.y0 > y1)) continue; if (c.ya === undefined && c.y1 < y0 + 0.36) continue;
      if (c.r) { if (!boxCircle(a, c.x, c.z, c.r)) continue; } else if (!boxOverlap(a, c)) continue;
      if (c.ya !== undefined) { // slopes: judge the face being met, at the height this part of the car has reached
        const lz = (sat.px - c.x) * c.sn + (sat.pz - c.z) * c.cs, end = sat.nx * c.sn + sat.nz * c.cs, top = end < -0.7 ? c.ya : end > 0.7 ? c.yb : topAt(c, lz), dx = sat.px - p.x, dz = sat.pz - p.z, low = y0 + clamp((dx * this.Z.x + dz * this.Z.z) * this.Z.y + (dx * this.X.x + dz * this.X.z) * this.X.y, -1.5, 1.5);
        const ox = p.x - c.x, oz = p.z - c.z, over = Math.abs(ox * c.cs - oz * c.sn) < c.hx && Math.abs(ox * c.sn + oz * c.cs) < c.hz;
        if (top < Math.max(low, y0) + (over ? 1 : 0.5) || (c.thick && botAt(c, lz) > y1 - 0.1)) continue;
      }
      let { nx, nz, depth } = sat; const { px, pz } = sat, thin = Math.min(c.hx, c.hz);
      if (thin < 0.5 && c.ya === undefined && Math.max(c.hx, c.hz) > 1.2) { // rails are built in pieces: slide along them rather than catch on the joints
        const k = c.hx < c.hz, ax = k ? c.cs : c.sn, az = k ? -c.sn : c.cs, d = (p.x - c.x) * ax + (p.z - c.z) * az; if (Math.abs(nx * ax + nz * az) < 0.94 && (c.road || Math.abs(d) > thin + 0.4)) { const g = Math.abs(d) < 0.9 && c.road || (d < 0 ? -1 : 1); nx = ax * g; nz = az * g; depth = clamp(hx * Math.abs(ax * a.cs - az * a.sn) + hz * Math.abs(ax * a.sn + az * a.cs) + thin - Math.abs(d), 0, 0.12); }
      }
      rc.set(px - p.x, 0, pz - p.z); velContact(this, rc, vc); n.set(nx, 0, nz); const vn = vc.x * nx + vc.z * nz, sp = Math.hypot(v.x, v.z);
      if (c.brk && !c.brk.broken) { const need = c.brk.v * clamp(1500 / s.mass, 0.5, 1.6); if (sp > need && vn < -0.6) { const k = c.brk.mass / (c.brk.mass + s.mass); bus.emit('propBreak', { it: c.brk, vx: v.x, vy: v.y, vz: v.z, by: this }); v.x *= 1 - k * 0.9; v.z *= 1 - k * 0.9; if (c.brk.mass > 60) this.crash(rc, sp * k * 2.6, 'prop'); continue; } }
      p.x += nx * depth; p.z += nz * depth; a.x = p.x; a.z = p.z; if (vn >= 0) continue;
      const j = (-vn * (1.12 + 0.12 * clamp(-vn / 12))) / this.invMass(rc, n), tx = -nz, tz = nx, vt = vc.x * tx + vc.z * tz; im.set(tx, 0, tz); const jt = clamp(-vt / this.invMass(rc, im), -0.22 * j, 0.22 * j); this.impulse(rc, nx * j + tx * jt, 0, nz * j + tz * jt, 0.72);
      if (vn < -2.2) this.crash(rc, -vn, 'wall', c); else if (Math.abs(vt) > 5) bus.emit('scrape', { x: px, y: p.y, z: pz, v: Math.abs(vt) });
    }
  }

  /** Impact at offset r with closing speed dv: dents, damage and noise. */
  crash(r, dv, what, other = null) {
    if (dv < 1.8) return; const lx = r.x * this.X.x + r.z * this.X.z, lz = r.x * this.Z.x + r.z * this.Z.z, [hx, , hz] = this.spec.half; const k = clamp((dv - 1.8) / 16) * (this.spec.armour || 1), side = Math.abs(lz) / hz > (Math.abs(lx) / hx) * 0.92 ? (lz > 0 ? 0 : 1) : lx > 0 ? 2 : 3;
    if (what !== 'ground') this.dents[side] = Math.min(1, this.dents[side] + k * 0.85); this.hurt(Math.pow(Math.max(0, dv - 2.6), 1.45) * 7.5, null, what); bus.emit('crash', { x: this.p.x + r.x, y: this.p.y + r.y, z: this.p.z + r.z, dv, v: this, what, other });
  }
  hurt(d, by = null, how = '') {
    if (this.dead || this.god) return; d *= this.spec.armour || 1; const mine = (this.towed || this).driver?.isPlayer; if (mine) d *= ease(0.28, 0.62); this.hp -= d; if (by) this.last = { by, t: G.time }; if (this.hp <= 0 && !this.fire) { this.hp = 0; this.fire = 0.001; bus.emit('carFire', this); } if (how === 'blast' && !mine && this.hp <= 0 && d > 320) this.fire = Math.max(this.fire, 5.05); // a direct hit does not wait
  }
  afterStep(dt) {
    if (this.fire && !this.dead) { this.fire += dt; if (this.drowned > 2) this.fire = 0; else if (this.fire > (this.kind === 'heli' && this.onGround ? 0.2 : 5.2)) this.explode(); }
    if ((this.kind === 'heli' || this.kind === 'plane' && this.alt > 3) && this.hp <= 0 && !this.dead) this.explode();
    // sleep when nobody is using it and it has come to rest
    if (!this.driver && !this.npc && !this.towed && this.kind !== 'boat' && !this.afloat) { if (this.v.lengthSq() < 0.02 && this.w.lengthSq() < 0.02 && this.onGround >= 3) { this.rest = (this.rest || 0) + dt; if (this.rest > 1.2 && !this.fire) { this.asleep = true; this.v.set(0, 0, 0); this.w.set(0, 0, 0); } } else this.rest = 0; }
    if (this.p.y < -30) this.lost = true;
  }
  explode() {
    if (this.dead) return; this.dead = true; this.fire = 0; this.hp = 0; this.burnt = 1; this.engineOn = false; this.siren = false; this.dents = this.dents.map((d) => Math.min(1, d + 0.5)); this.v.y += 5.5; this.w.x += (Math.random() - 0.5) * 3; this.w.z += (Math.random() - 0.5) * 3; this.wreckT = 0;
    bus.emit('explosion', { x: this.p.x, y: this.p.y, z: this.p.z, r: 8.5, power: 1, by: this.last.by, src: this });
  }
  repair() { this.hp = this.spec.hp; this.dents = [0, 0, 0, 0]; this.fire = 0; this.dirt = 0; }
  /** Best side to get in on: world position beside the driver's door. */
  doorAt(side = 1, o = V()) { const s = this.spec, z = this.kind === 'bike' || s.ski ? -0.1 : this.kind === 'heli' ? 0.5 : this.kind === 'balloon' ? 0 : (s.wheelAt?.[2] ?? 0.3) - 0.55; return this.toWorld((s.half[0] + 0.55) * side, 0.1, z, o); }
}
const velContact = (b, r, o) => b.velAt(r, o); void loc;
