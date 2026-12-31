import * as THREE from 'three';
import { G, bus } from '../core/ctx.js';
import { Geo, Rng, clamp, money, rand } from '../core/util.js';
import { STATIC_ATTRS, U } from '../gfx/materials.js';
import { floorAt, pushCircle } from '../world/colliders.js';
import { heightAt, slopeAt, isTown, roadDist } from '../world/terrain.js';
import { poi } from '../world/city.js';
import { walk } from '../world/roads.js';
import { GUNS, GUN_IDS, gunGeo } from './guns.js';

const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
const GLOW = { cash: [0.35, 1.1, 0.4], gun: [1.3, 0.75, 0.2], health: [0.3, 1.2, 0.7], armour: [0.3, 0.75, 1.5], float: [0.3, 1.4, 1.3], item: [1.5, 0.75, 0.12] };

function itemGeo(k) {
  const g = new Geo(STATIC_ATTRS), mat = (r, me, e = 0) => g.set('aS', 0, e, r, me);
  if (k === 'cash') { mat(0.8, 0, 0.25); for (const [x, y, z, a] of [[0, 0, 0, 0.1], [0.05, 0.05, 0.03, -0.35], [-0.04, 0.1, 0, 0.5]]) { g.at(x, y, z, a); g.box(0, 0, 0, 0.3, 0.045, 0.15, '#6fa36a'); g.box(0, -0.003, 0, 0.07, 0.052, 0.156, '#efe6d0', { bottom: true }); g.pop(); } }
  if (k === 'health') { mat(0.5, 0.05, 0.22); g.box(0, 0, 0, 0.42, 0.28, 0.16, '#f2f4f0', { bottom: true }); g.box(0, 0.28, 0, 0.14, 0.05, 0.03, '#1f7a5c'); mat(0.5, 0, 0.7); for (const z of [0.083, -0.083]) { g.box(0, 0.11, z, 0.2, 0.06, 0.006, '#1fa06a', { bottom: true }); g.box(0, 0.04, z, 0.06, 0.2, 0.0065, '#1fa06a', { bottom: true }); } }
  if (k === 'armour') { mat(0.7, 0.05, 0.2); g.box(0, 0, 0, 0.4, 0.44, 0.17, '#27455f', { bottom: true }); for (const x of [-0.13, 0.13]) g.box(x, 0.44, 0, 0.09, 0.12, 0.15, '#27455f'); mat(0.6, 0, 0.5); g.box(0, 0.12, 0.088, 0.26, 0.07, 0.01, '#8fb7d6', { bottom: true }); g.box(0, 0.24, 0.088, 0.26, 0.07, 0.01, '#8fb7d6', { bottom: true }); }
  if (k === 'item') { mat(0.6, 0.1, 0.25); g.box(0, 0, 0, 0.5, 0.34, 0.15, '#7a4a2c', { bottom: true }); g.box(0, 0.34, 0, 0.16, 0.05, 0.03, '#d8a62e'); g.box(0.15, 0.1, 0.08, 0.05, 0.08, 0.012, '#d8a62e'); g.box(-0.15, 0.1, 0.08, 0.05, 0.08, 0.012, '#d8a62e'); }
  if (k === 'book') { mat(0.75, 0, 0.3); g.at(0, 0.02, 0, 0); g.box(0, 0, 0, 0.36, 0.46, 0.1, '#2c4fa3', { bottom: true }); g.box(0.012, 0.015, 0, 0.345, 0.43, 0.076, '#efe6d0', { bottom: true }); g.box(-0.165, -0.002, 0, 0.04, 0.464, 0.108, '#1c3370', { bottom: true }); mat(0.5, 0.2, 0.5); g.box(0.02, 0.27, 0.052, 0.18, 0.08, 0.004, '#e8d8a0', { bottom: true }); g.box(0.02, 0.27, -0.052, 0.18, 0.08, 0.004, '#e8d8a0', { bottom: true }); g.pop(); }
  if (k === 'loot') { mat(0.85, 0, 0.16); g.sphere(0, 0.2, 0, 0.27, 0.2, 0.2, 14, 9, '#b7a780'); g.cyl(0, 0.35, 0, 0.09, 0.055, 0.09, 10, '#b7a780'); g.cyl(0, 0.42, 0, 0.05, 0.12, 0.09, 10, '#c9bb96'); mat(0.6, 0, 0.1); g.cyl(0, 0.405, 0, 0.066, 0.066, 0.025, 10, '#5a4a32'); mat(0.6, 0, 0.4); g.box(0, 0.13, 0.186, 0.17, 0.13, 0.02, '#1f7a5c', { bottom: true }); g.box(0, 0.13, -0.186, 0.17, 0.13, 0.02, '#1f7a5c', { bottom: true }); }
  if (k === 'float') { mat(0.06, 0.2, 0.55); g.sphere(0, 0.24, 0, 0.23, 0.23, 0.23, 16, 12, '#2fb3a4'); mat(0.9, 0, 0.05); for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI; for (let j = 0; j < 14; j++) { const u = (j / 14) * Math.PI * 2, w = ((j + 1) / 14) * Math.PI * 2, f = (t) => [Math.cos(t) * Math.cos(a) * 0.238, 0.24 + Math.sin(t) * 0.238, Math.cos(t) * Math.sin(a) * 0.238]; g.bar(f(u), f(w), 0.011, 4, '#b99a63', { cap: false }); } } for (let j = 0; j < 16; j++) { const u = (j / 16) * Math.PI * 2, w = ((j + 1) / 16) * Math.PI * 2; g.bar([Math.cos(u) * 0.238, 0.24, Math.sin(u) * 0.238], [Math.cos(w) * 0.238, 0.24, Math.sin(w) * 0.238], 0.011, 4, '#b99a63', { cap: false }); } }
  return g.build();
}

/** Things lying about: dropped cash and guns, kits that come back, and the glass floats. */
export class Pickups {
  constructor(scene, mat) {
    this.list = []; this.scene = scene; this.kinds = {}; const add = (id, geo, cap) => { const I = new THREE.InstancedMesh(geo, mat, cap); I.count = 0; I.frustumCulled = false; I.castShadow = true; I.matrixAutoUpdate = false; scene.add(I); this.kinds[id] = I; };
    for (const k of ['cash', 'health', 'armour', 'item', 'book', 'loot', 'float']) add(k, itemGeo(k), k === 'float' ? 40 : 30); for (const id of GUN_IDS) if (id !== 'fists') add('gun:' + id, gunGeo(id), 14);
    const ring = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), rm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: 'attribute vec3 iC; varying vec2 vU; varying vec3 vC; void main() { vU = uv - 0.5; vC = iC; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4( position, 1.0 ); }', fragmentShader: 'varying vec2 vU; varying vec3 vC; void main() { float r = length( vU ) * 2.0; float k = smoothstep( 1.0, 0.0, r ); gl_FragColor = vec4( vC * ( k * k * 0.5 + 0.35 * smoothstep( 0.1, 0.0, abs( r - 0.72 ) ) ), 1.0 ); }' }); this.ringC = new THREE.InstancedBufferAttribute(new Float32Array(160 * 3), 3); ring.setAttribute('iC', this.ringC); this.ring = new THREE.InstancedMesh(ring, rm, 160); this.ring.frustumCulled = false; this.ring.matrixAutoUpdate = false; this.ring.renderOrder = 12; scene.add(this.ring); this.place();
  }
  add(o) { o.t = 0; o.seed = Math.random() * 9; this.list.push(o); return o; }
  /** Something falls out of someone's hands or pockets. */
  drop(kind, x, y, z, o = {}) { const a = Math.random() * 6.28, d = 0.7, c = pushCircle(x + Math.cos(a) * d, z + Math.sin(a) * d, 0.2, y + 0.2, y + 1, 0.4), it = this.add({ kind, x: c.x, z: c.z, y: floorAt(c.x, c.z, y + 0.6, 0.5), life: 70, ...o }); if (this.list.length > 130) { const i = this.list.findIndex((k) => k.life); if (i >= 0) this.list.splice(i, 1); } return it; }
  remove(it) { const i = this.list.indexOf(it); if (i >= 0) this.list.splice(i, 1); }
  /** Permanent stock around the island: always in the same places. */
  place() {
    const r = new Rng(4471), put = (kind, x, z, o = {}, y) => this.add({ kind, x, z, y: y ?? floorAt(x, z, 60, 1), again: 150, ...o }); const near = (k, a, d) => [poi[k].x + Math.cos(a) * d, poi[k].z + Math.sin(a) * d];
    for (const [k, a, d] of [['hospital', 0.3, 5], ['hospital', 2.9, 6], ['food', 2.5, 3], ['bandstand', 1, 7], ['docks', 2, 9], ['airfield', 0.8, 9], ['lighthouse', 2.2, 7], ['observatory', 2.4, 13], ['save', 0.5, 5], ['pier', 1.2, 4]]) if (poi[k]) put('health', ...near(k, a, d), {}, poi[k].y !== undefined && poi[k].y > 6 ? floorAt(...near(k, a, d), poi[k].y + 3, 1) : undefined);
    for (const [k, a, d] of [['police', 2.6, 9], ['guns', 1.7, 4], ['docks', 5, 12], ['plant', 1.5, 9], ['heli', 2.4, 9], ['carpark', 4, 5]]) if (poi[k]) put('armour', ...near(k, a, d), { again: 260 }, poi[k].y !== undefined && poi[k].y > 6 ? floorAt(...near(k, a, d), poi[k].y + 3, 1) : undefined);
    const gun = (id, k, a, d, ammo) => { if (poi[k]) { const [x, z] = near(k, a, d); put('gun', x, z, { id, ammo, again: 320 }, poi[k].y !== undefined && poi[k].y > 6 ? floorAt(x, z, poi[k].y + 3, 1) : undefined); } }; gun('iron', 'save', 2.2, 4, 0); gun('pistol', 'bandstand', 4, 8, 34); gun('smg', 'docks', 0.4, 14, 90); gun('shotgun', 'lighthouse', 4.6, 6, 24); gun('rifle', 'plant', 3.4, 11, 90); gun('launcher', 'observatory', 5.2, 14, 4); gun('can', 'pier', 4.2, 6, 5);
    // thirty glass floats: landmarks, beaches, and streets
    const F = [], fl = (x, z, y) => { if (F.some((f) => Math.hypot(f.x - x, f.z - z) < 40)) return false; F.push(put('float', x, z, { again: 0, n: F.length }, y)); return true; };
    for (const [k, a, d] of [['lighthouse', 0.6, 9], ['observatory', 0.9, 15], ['villa', 3.6, 24], ['heli', 0.4, 16], ['wheel', 1.5, 12], ['pier', 5, 9], ['docks', 3.4, 26], ['plant', 5.4, 22], ['derrick', 0.7, 13], ['ferry', 3.3, 14], ['carpark', 1.8, 8], ['helipad', 0.6, 5], ['fountain', 0.7, 9]]) if (poi[k]) { const [x, z] = near(k, a, d); fl(x, z, poi[k].y !== undefined && poi[k].y > 6 ? floorAt(x, z, poi[k].y + 6, 1) : undefined); }
    for (let i = 0; i < 4000 && F.length < 22; i++) { const x = r.range(-1000, 1000), z = r.range(-800, 760), h = heightAt(x, z); if (h > 1 && h < 3.4 && slopeAt(x, z) < 0.3 && !isTown(x, z, 12)) fl(x, z, h); } for (let i = 0; i < 4000 && F.length < 26; i++) { const x = r.range(-900, 300), z = r.range(-760, 0), h = heightAt(x, z); if (h > 45 && slopeAt(x, z) < 0.5 && roadDist(x, z) > 14 && roadDist(x, z) < 60) fl(x, z, h); } for (let i = 0; i < 400 && F.length < 30; i++) { const w = r.pick(walk); fl(w.x, w.z, w.y); } this.floats = F; this.total = F.length;
  }
  /** Under or inside something parked: nobody can walk there, so it can be reached from beside it. */
  under(it) { for (const v of G.fleet.list) { const dx = it.x - v.p.x, dz = it.z - v.p.z; if (dx * dx + dz * dz > 90) continue; const s = Math.sin(v.yaw), c = Math.cos(v.yaw), h = v.spec.half; if (Math.abs(dx * c - dz * s) < h[0] + 0.45 && Math.abs(dx * s + dz * c) < h[2] + 0.45) return true; } return false; }
  update(dt, cam) {
    const P = G.player, C = cam.position, n = {}; let rings = 0; const car = P.veh, ok = !P.dead && P.state !== 'busted' && !G.cutscene;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const it = this.list[i]; it.t += dt; if (it.life && it.t > it.life) { this.list.splice(i, 1); continue; } if (it.off > 0) { it.off -= dt; continue; } if (it.off === -1) continue; const dx = it.x - P.x, dz = it.z - P.z, D = Math.hypot(dx, dz), dy = it.y - (car ? car.y : P.y); if (ok && Math.abs(dy) < 1.8 && D < (car ? (it.kind === 'float' || it.kind === 'item' ? 2.6 : 0) : D > 1.15 && D < 3 && this.under(it) ? 3 : 1.15) && it.t > 0.35 && !P.human.rag && this.take(it)) { if (it.again) it.off = it.again; else if (it.kind === 'float') it.off = -1; else this.list.splice(i, 1); continue; }
      const d = Math.hypot(it.x - C.x, it.z - C.z); if (d > 130 || G.cutscene || !G.started) continue; const id = it.kind === 'gun' ? 'gun:' + it.id : it.look || it.kind, I = this.kinds[id], k = n[id] || 0; if (!I || k >= I.instanceMatrix.count) continue; const still = it.life && it.life - it.t < 6 && Math.sin(it.t * 14) < 0, sc = it.kind === 'gun' ? 1.5 : 1.15; if (still) continue; p.set(it.x, it.y + 0.42 + Math.sin(it.t * 2.2 + it.seed) * 0.06, it.z); q.setFromAxisAngle(Y, it.t * 1.5 + it.seed); m.compose(p, q, s.setScalar(sc)); m.toArray(I.instanceMatrix.array, k * 16); n[id] = k + 1;
      if (rings < 160 && d < 90) { m.compose(p.set(it.x, it.y + 0.05, it.z), q.identity(), s.set(1.5, 1, 1.5)); m.toArray(this.ring.instanceMatrix.array, rings * 16); this.ringC.setXYZ(rings++, ...GLOW[it.kind]); } if (it.kind === 'float' && d < 24) G.fx.frameLight(it.x, it.y + 0.8, it.z, 7, 0.25, 1.1, 1.0, 1);
    }
    for (const id in this.kinds) { const I = this.kinds[id]; I.count = n[id] || 0; I.visible = I.count > 0; if (I.count) I.instanceMatrix.needsUpdate = true; } this.ring.count = rings; this.ring.visible = rings > 0; if (rings) { this.ring.instanceMatrix.needsUpdate = true; this.ringC.needsUpdate = true; } void U;
  }
  take(it) {
    const P = G.player; switch (it.kind) {
      case 'cash': bus.emit('cash', { n: it.n, why: 'pickup' }); break;
      case 'health': if (P.hp >= 100) return false; P.hp = Math.min(100, P.hp + 60); G.ui?.toast('Patched up', 'good'); break; case 'armour': if (P.armour >= 100) return false; P.armour = 100; G.ui?.toast('Vest on', 'good'); break;
      case 'gun': { const g = GUNS[it.id], had = P.has(it.id); if (had && !g.max) return false; P.give(it.id, it.ammo || 0); G.ui?.toast(had ? `${g.name}: +${it.ammo} rounds` : `Picked up: ${g.name}`); if (!had && P.weapon === 'fists' && !P.veh) P.equip(it.id); break; }
      case 'float': { it.found = true; const n = this.found; G.stats.floats = n; bus.emit('cash', { n: 150, why: 'float' }); G.ui?.toast(`Glass float ${n} of ${this.total}`, 'good'); bus.emit('float', n); G.audio?.ui('float'); break; }
      case 'item': bus.emit('item', it); break;
    } if (it.kind !== 'float') G.audio?.ui(it.kind === 'cash' ? 'cash' : 'pickup'); it.onTake?.(it); return true;
  }
  get found() { return this.floats.reduce((a, f) => a + (f.found ? 1 : 0), 0); }
  /** Back to a fresh island: loose items gone, stock in place, floats waiting. */
  reset() { this.list = this.list.filter((i) => !i.life); for (const i of this.list) i.off = 0; for (const f of this.floats) f.found = false; }
  /** Restore collected floats from a save. */
  restore(ids) { for (const i of ids || []) { const f = this.floats[i]; if (f) { f.found = true; f.off = -1; } } G.stats.floats = this.found; }
  get saved() { return this.floats.filter((f) => f.found).map((f) => f.n); }
}
void clamp; void money; void rand;
