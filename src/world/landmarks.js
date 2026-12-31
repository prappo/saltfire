import * as THREE from 'three';
import { Geo, TAU, damp } from '../core/util.js';
import { STATIC_ATTRS, patch, U } from '../gfx/materials.js';
import { poi } from './city.js';
import { G } from '../core/ctx.js';

/** The few landmarks that move: the pier wheel and the lighthouse beam. */
export class Landmarks {
  constructor(scene) {
    const W = poi.wheel, mat = G.world.staticMat, g = new Geo(STATIC_ATTRS), n = 16, R = W.r;
    g.set('aS', 0, 0, 0.5, 0.4);
    for (const z of [-1.5, 1.5]) for (let i = 0; i < n * 2; i++) { const a = (i / (n * 2)) * TAU, b = ((i + 1) / (n * 2)) * TAU; g.set('aS', 30, 1.1, 0, 0); g.beam([Math.sin(a) * R, Math.cos(a) * R, z], [Math.sin(b) * R, Math.cos(b) * R, z], 0.24, 0.24, '#f7f3ea'); g.set('aS', 30, 2.6, 0, 0); if (i % 2 === 0) for (const k of [0.3, 0.44, 0.58, 0.72, 0.86]) g.box(Math.sin(a) * R * k, Math.cos(a) * R * k - 0.13, z * (0.7 + 0.3 * k) + Math.sign(z) * 0.13, 0.3, 0.3, 0.12, ['#ffd166', '#66f0e0', '#ff6f91', '#c79bff'][(i / 2 + Math.round(k * 7)) % 4], { bottom: true }); g.set('aS', 0, 0, 0.5, 0.4); if (i % 2 === 0) g.beam([0, 0, z * 0.7], [Math.sin(a) * R, Math.cos(a) * R, z], 0.12, 0.12, '#f7f3ea'); g.set('aS', 30, 5, 0, 0); g.box(Math.sin(a) * (R + 0.2), Math.cos(a) * (R + 0.2) - 0.2, z * 1.1, 0.42, 0.42, 0.26, ['#ff6f91', '#66f0e0', '#ffd166', '#c79bff'][i % 4]); }
    g.set('aS', 0, 0, 0.5, 0.4); g.bar([0, 0, -2.4], [0, 0, 2.4], 0.7, 14, '#d8402a'); this.wheel = new THREE.Mesh(g.build(), mat); this.wheel.position.set(W.x, W.y, W.z); this.wheel.castShadow = true; scene.add(this.wheel);
    const c = new Geo(STATIC_ATTRS); c.set('aS', 0, 0, 0.5, 0.2); for (const s of [-1, 1]) { c.box(0, -2.3, s * 0.84, 1.96, 1.0, 0.09, '#fff', { bottom: true }); c.box(s * 0.94, -2.3, 0, 0.09, 1.0, 1.7, '#fff', { bottom: true }); c.box(0, -1.32, s * 0.84, 2.06, 0.08, 0.17, '#f7f3ea', { bottom: true }); c.box(s * 0.94, -1.32, 0, 0.17, 0.08, 1.85, '#f7f3ea', { bottom: true }); c.box(0, -1.63, s * 0.56, 1.8, 0.09, 0.44, '#8a6239', { bottom: true }); c.box(0, -2.25, s * 0.7, 1.8, 0.64, 0.12, '#8a6239'); } c.box(0, -2.32, 0, 1.9, 0.09, 1.7, '#8f9698', { bottom: true }); c.cyl(0, -0.25, 0, 1.5, 0.12, 0.62, 12, '#fff', { bottom: true }); c.bar([0, 0.3, 0], [0, 0, 0], 0.07, 6, '#cfd6da'); for (const x of [-0.9, 0.9]) for (const z of [-0.8, 0.8]) c.box(x, -1.3, z, 0.08, 1.1, 0.08, '#fff'); c.set('aS', 30, 3.4, 0, 0); c.sphere(0, -0.36, 0, 0.13, 0.13, 0.13, 8, 6, '#ffe9c0');
    this.cars = new THREE.InstancedMesh(c.build(), mat, n); this.cars.castShadow = true; this.cars.frustumCulled = false; const col = new THREE.Color(); for (let i = 0; i < n; i++) this.cars.setColorAt(i, col.set(['#d8402a', '#e0a526', '#1f8a86', '#3d7fa6'][i % 4])); scene.add(this.cars); this.n = n; this.R = R;
    const s = new Geo(STATIC_ATTRS); s.set('aS', 0, 0, 0.6, 0.3); for (const z of [-3.4, 3.4]) for (const x of [-9, 9]) s.beam([W.x + x, 4.3, W.z + z], [W.x, W.y, W.z + z * 0.7], 0.6, 0.6, '#d8402a'); const sm = new THREE.Mesh(s.build(), mat); sm.castShadow = true; scene.add(sm);
    // two opposed cones of light
    const b = new THREE.BufferGeometry(), pos = [], al = [], idx = []; for (const d of [1, -1]) { const base = pos.length / 3; for (let i = 0; i <= 14; i++) { const a = (i / 14) * TAU; pos.push(Math.cos(a) * 0.7, Math.sin(a) * 0.7, d); al.push(1); pos.push(Math.cos(a) * 17, Math.sin(a) * 9, d * 230); al.push(0); } for (let i = 0; i < 14; i++) idx.push(base + i * 2, base + i * 2 + 1, base + i * 2 + 3, base + i * 2, base + i * 2 + 3, base + i * 2 + 2); }
    b.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); b.setAttribute('aA', new THREE.Float32BufferAttribute(al, 1)); b.setIndex(idx);
    this.beam = new THREE.Mesh(b, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uNight: U.uNight }, vertexShader: 'attribute float aA; varying float vA; void main() { vA = aA; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }', fragmentShader: 'varying float vA; uniform float uNight; void main() { gl_FragColor = vec4( vec3( 1.0, 0.92, 0.72 ) * 0.16 * vA * vA * uNight, 1.0 ); }' }));
    this.beam.position.set(poi.beam.x, poi.beam.y, poi.beam.z); this.beam.frustumCulled = false; scene.add(this.beam); this.t = 0; this.a = 0; this.rate = 0.09; this.rider = -1; this.m = new THREE.Matrix4();
  }
  update(dt) { this.beam.rotation.y = this.t * 0.55; this.beam.visible = U.uNight.value > 0.25; void dt; }
  /** Turn the wheel, a little faster for a paying passenger. Runs before the player moves, so nobody slides about in the seat. */
  turn(dt) {
    this.t += dt; this.rate = damp(this.rate, this.rider < 0 ? 0.09 : 0.21, 0.7, dt); this.a = (this.a + this.rate * dt) % TAU; this.wheel.rotation.z = -this.a; for (let i = 0; i < this.n; i++) this.cars.setMatrixAt(i, this.seat(i, this.m)); this.cars.instanceMatrix.needsUpdate = true;
  }
  /** Where gondola `i` is just now. */
  seat(i, m) { const q = this.a + (i / this.n) * TAU; return m.makeRotationZ(Math.sin(this.t * 1.1 + i) * 0.05).setPosition(poi.wheel.x + Math.sin(q) * this.R, poi.wheel.y + Math.cos(q) * this.R, poi.wheel.z); }
  /** The gondola nearest the platform. */
  get lowest() { let b = 0, bd = 9; for (let i = 0; i < this.n; i++) { const d = Math.abs(((this.a + (i / this.n) * TAU - Math.PI + Math.PI * 3) % TAU) - Math.PI); if (d < bd) { bd = d; b = i; } } return b; }
}
void patch;
