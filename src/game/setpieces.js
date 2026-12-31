import * as THREE from 'three';
import { G } from '../core/ctx.js';
import { Geo } from '../core/util.js';
import { STATIC_ATTRS } from '../gfx/materials.js';
import { addCollider, removeCollider } from '../world/colliders.js';
import { VOLCANO } from '../world/layout.js';
import { heightAt } from '../world/terrain.js';

/** Things built only for a job: relay boxes, pump heads, a planning table. */
const mat = (g, rough = 0.7, metal = 0, e = 0) => g.set('aS', 0, e, rough, metal), lit = (g, k = 4) => g.set('aS', 30, k, 0, 0);
const BUILD = {
  /** Street cabinet with a transmitter mast. */
  relay(g, lamp = '#ff3d2e') {
    mat(g, 0.55, 0.3); g.box(0, 0, 0, 1.05, 0.12, 0.72, '#8d9a94'); g.box(0, 0.12, 0, 0.95, 1.42, 0.6, '#4f6a63'); g.box(0, 1.54, 0, 1.02, 0.07, 0.68, '#6f8a82'); g.box(0, 0.2, 0.302, 0.82, 1.24, 0.012, '#5c7a72'); mat(g, 0.6, 0); g.box(0, 1.08, 0.31, 0.82, 0.13, 0.01, '#ffc24a'); g.box(-0.2, 1.1, 0.316, 0.06, 0.09, 0.01, '#22282b'); g.box(0.05, 1.1, 0.316, 0.06, 0.09, 0.01, '#22282b'); g.box(0.3, 1.1, 0.316, 0.06, 0.09, 0.01, '#22282b'); mat(g, 0.4, 0.5); for (let i = 0; i < 5; i++) g.box(0, 0.32 + i * 0.09, 0.312, 0.5, 0.03, 0.012, '#33463f'); g.box(0.33, 0.78, 0.33, 0.04, 0.2, 0.05, '#c9ced1');
    g.cyl(0.32, 1.6, -0.12, 0.045, 0.03, 2.9, 8, '#c9ced1'); g.box(0.32, 3.7, -0.12, 1.1, 0.035, 0.035, '#c9ced1'); g.box(0.32, 4.05, -0.12, 0.8, 0.035, 0.035, '#c9ced1'); for (const x of [-0.5, -0.2, 0.2, 0.5]) g.box(0.32 + x, 3.6, -0.12, 0.025, 0.24, 0.025, '#e8e4d8'); g.cyl(0.32, 2.7, 0.02, 0.26, 0.1, 0.12, 14, '#e8e4d8'); lit(g, 5); g.box(0.32, 4.5, -0.12, 0.08, 0.1, 0.08, lamp); g.box(-0.33, 1.36, 0.31, 0.09, 0.05, 0.012, lamp);
  },
  relayOn(g) { BUILD.relay(g, '#5dffd8'); },
  /** Injection pump: a fat painted vessel on a skid with a valve tree. */
  pump(g) {
    mat(g, 0.7, 0.2); g.box(0, 0, 0, 5.4, 0.45, 3.6, '#3b4348'); mat(g, 0.45, 0.25); g.cyl(-0.9, 0.45, 0, 1.35, 1.35, 3.1, 20, '#e8662e'); g.cyl(-0.9, 3.55, 0, 1.35, 0.5, 0.7, 20, '#efece2'); g.cyl(-0.9, 1.4, 0, 1.39, 1.39, 0.35, 20, '#efece2'); g.cyl(-0.9, 2.5, 0, 1.39, 1.39, 0.35, 20, '#efece2'); mat(g, 0.4, 0.6); g.cyl(1.55, 0.45, 0, 0.42, 0.42, 2.7, 12, '#9aa6a8'); g.box(1.55, 1.3, 0, 1.5, 0.34, 0.34, '#9aa6a8'); g.box(1.55, 2.1, 0, 0.34, 0.34, 1.6, '#9aa6a8'); g.cyl(1.55, 3.15, 0, 0.62, 0.62, 0.09, 16, '#c4402c'); g.box(0.4, 1.9, 0, 1.4, 0.26, 0.26, '#9aa6a8'); for (const z of [-1.4, 1.4]) g.box(2.3, 0.45, z, 0.5, 1.2, 0.5, '#4f6a63'); lit(g, 5); g.box(-0.9, 4.25, 0, 0.24, 0.2, 0.24, '#ff3d2e');
  },
  /** A gate valve with a wheel big enough to argue with. */
  valve(g) { mat(g, 0.7, 0.2); g.box(0, 0, 0, 1.9, 0.3, 1.3, '#3b4348'); mat(g, 0.45, 0.4); g.cyl(0, 0.3, 0, 0.42, 0.42, 1.0, 14, '#c9b184'); g.cyl(0, 1.3, 0, 0.5, 0.5, 0.1, 14, '#8b7a55'); for (const s of [-1, 1]) { g.bar([s * 0.2, 0.75, 0], [s * 1.5, 0.75, 0], 0.27, 12, '#c9b184'); g.bar([s * 0.92, 0.75, 0], [s * 1.02, 0.75, 0], 0.4, 12, '#8b7a55'); g.bar([s * 1.5, 0.75, 0], [s * 1.5, -0.6, 0], 0.27, 12, '#c9b184'); } g.bar([0, 1.4, 0], [0, 1.4, 0.62], 0.06, 8, '#9aa6a8'); g.box(0.62, 1.05, 0.32, 0.5, 0.34, 0.03, '#ffc24a'); g.box(0.62, 1.15, 0.342, 0.34, 0.06, 0.01, '#22282b'); },
  /** Its wheel, on its own so that it can turn. */
  wheel(g) { mat(g, 0.5, 0.35); const n = 18, R = 0.46; for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, b = ((i + 1) / n) * Math.PI * 2; g.bar([Math.sin(a) * R, Math.cos(a) * R, 0], [Math.sin(b) * R, Math.cos(b) * R, 0], 0.045, 7, '#c4402c'); } for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; g.bar([0, 0, 0], [Math.sin(a) * R, Math.cos(a) * R, 0], 0.03, 6, '#c4402c'); } g.bar([0, 0, -0.04], [0, 0, 0.06], 0.09, 10, '#8b2f22'); },
  /** What is left of a pair of armoured doors. */
  doors(g) { mat(g, 1, 0); g.box(0, 0.5, 0.05, 1.66, 1.62, 0.06, '#070808', { bottom: true }); mat(g, 0.9, 0); g.box(0, 0.5, -0.02, 1.5, 0.06, 0.3, '#3a3f41'); mat(g, 0.5, 0.5); for (const s of [-1, 1]) { const x = s * 0.9; g.at(x, 0.5, -0.02, s * 1.95); g.box(-s * 0.42, 0, 0, 0.82, 1.6, 0.07, '#4b5558', { bottom: true }); g.box(-s * 0.42, 0.62, 0.05, 0.56, 0.32, 0.03, '#8b9294'); g.box(-s * 0.7, 0.3, 0.06, 0.05, 1.0, 0.05, '#c9ced1'); g.pop(); } mat(g, 1, 0); g.box(0, 1.02, -0.06, 0.8, 0.5, 0.02, '#14110f'); },
  /** Something the mountain threw. */
  boulder(g) { g.set('aS', 31, 11, 0, 0); g.sphere(0, 0.75, 0, 1.35, 1.05, 1.2, 9, 6, '#1d1613'); mat(g, 1, 0); g.sphere(0.72, 0.42, 0.5, 0.8, 0.62, 0.75, 7, 5, '#2b211c'); g.sphere(-0.8, 0.36, -0.45, 0.72, 0.55, 0.8, 7, 5, '#231915'); g.sphere(1.5, 0.12, -0.6, 0.34, 0.26, 0.3, 6, 4, '#2b211c'); g.sphere(-1.2, 0.1, 0.9, 0.26, 0.2, 0.3, 6, 4, '#231915'); },
  /** Lava down the north side, all the way to the water. World coordinates: stand it at the origin. */
  river(g) {
    g.set('aS', 31, 0, 0, 0); const N = 64, L = []; for (let i = 0; i <= N; i++) { const t = i / N, r = 82 + t * 372, x = VOLCANO.x + Math.sin(t * 7.2) * 26 * t + Math.sin(t * 2.3) * 40 * t, z = VOLCANO.z - r, w = 11 + 9 * Math.sin(t * 9 + 1) ** 2 + t * 13; L.push([x, z, w]); } const y = (x, z) => Math.max(heightAt(x, z), -0.4) + 0.75;
    for (let i = 0; i < N; i++) { const [x0, z0, w0] = L[i], [x1, z1, w1] = L[i + 1]; for (const [a, b] of [[-1, -0.33], [-0.33, 0.33], [0.33, 1]]) { const p = (x, w, k, z) => [x + w * k, y(x + w * k, z) + (1 - k * k) * 0.9, z]; g.quad(p(x0, w0, a, z0), p(x0, w0, b, z0), p(x1, w1, b, z1), p(x1, w1, a, z1), '#000', undefined, [0, 1, 0]); } }
  },
  charge(g) { mat(g, 0.6, 0.1); g.box(0, 0, 0, 0.62, 0.34, 0.4, '#d8a62e', { bottom: true }); g.box(-0.18, -0.005, 0, 0.06, 0.352, 0.41, '#22282b', { bottom: true }); g.box(0.18, -0.005, 0, 0.06, 0.352, 0.41, '#22282b', { bottom: true }); lit(g, 6); g.box(0, 0.34, 0, 0.1, 0.05, 0.1, '#ff3d2e'); },
  /** A door on two trestles with the whole city on it. */
  table(g) {
    mat(g, 0.75, 0); for (const x of [-0.8, 0.8]) for (const z of [-0.4, 0.4]) g.box(x, 0, z, 0.07, 0.82, 0.07, '#7a5a3c'); g.box(0, 0.82, 0, 2.05, 0.06, 1.05, '#9a7550'); mat(g, 0.9, 0); g.box(-0.1, 0.88, 0, 1.4, 0.006, 0.86, '#dfe3d4'); g.box(-0.1, 0.886, 0.1, 1.3, 0.003, 0.07, '#8d9a94'); g.box(0.2, 0.886, -0.02, 0.07, 0.003, 0.8, '#8d9a94'); g.box(-0.35, 0.886, 0, 0.05, 0.003, 0.8, '#8d9a94'); mat(g, 0.5, 0.1); g.box(0.35, 0.888, -0.2, 0.2, 0.17, 0.26, '#efece2'); g.box(0.35, 1.058, -0.2, 0.23, 0.03, 0.29, '#c9b184'); g.box(0.2, 0.89, 0.14, 0.1, 0.085, 0.2, '#4f6a63'); g.box(-0.14, 0.89, 0.13, 0.08, 0.055, 0.17, '#c4402c'); g.box(-0.6, 0.888, -0.26, 0.24, 0.1, 0.16, '#7fb2d9'); mat(g, 0.3, 0); g.cyl(0.82, 0.88, 0.32, 0.055, 0.06, 0.12, 12, '#c4402c'); g.cyl(0.84, 0.88, -0.3, 0.055, 0.06, 0.12, 12, '#e8e4d8');
  },
};
const SOLID = { relay: [0.52, 0.36, 1.6], relayOn: [0.52, 0.36, 1.6], pump: [2.7, 1.8, 4.2], table: [1, 0.5, 0.85], valve: [1.6, 0.55, 1.4], boulder: [1.35, 1.2, 1.7] };
const made = {};

/** Stand one up. Returns the mesh and a way to take it down. */
export function prop(kind, x, y, z, yaw, o = {}) {
  const geo = (made[kind] ||= (() => { const g = new Geo(STATIC_ATTRS); BUILD[kind](g); return g.build(); })()), mesh = new THREE.Mesh(geo, G.world.staticMat); mesh.position.set(x, y, z); mesh.rotation.y = yaw; mesh.castShadow = mesh.receiveShadow = true; G.scene.add(mesh);
  const s = o.solid === false ? null : SOLID[kind], c = s ? { x, z, hx: s[0], hz: s[1], y0: y - 0.5, y1: y + s[2], yaw } : null; if (c) addCollider(c); let gone = false;
  return { kind, mesh, x, y, z, yaw, remove() { if (gone) return; gone = true; G.scene.remove(mesh); if (c) removeCollider(c); } };
}
