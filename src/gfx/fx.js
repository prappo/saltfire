import * as THREE from 'three';
import { G, bus } from '../core/ctx.js';
import { TAU, clamp, damp, lerp, rand, smooth } from '../core/util.js';
import { U, FOG_GLSL } from './materials.js';
import { floorAt, castRay } from '../world/colliders.js';
import { groundNormal, heightAt } from '../world/terrain.js';
import { VOLCANO } from '../world/layout.js';
import { waveAt } from './water.js';
import { breakProp, propGeo, props } from '../world/props.js';

/**
 * Everything short-lived: smoke, fire, sparks, tracers, skid marks, scorch,
 * flying debris, rain, soft contact shadows, beacons and the pool of small lights.
 */
const SMOKE = 0, GLOW = 1, FIRE = 2, STREAK = 3, SPRAY = 4, RING = 5, FLAKE = 6; // and 7, a flake of ash
const MAX = 2000, VS = /* glsl */`
attribute vec4 aP, aV, aC, aM; varying vec2 vQ; varying vec4 vC, vM; varying vec3 vWP; varying float vZ, vT;
void main() {
  vec4 mv = viewMatrix * vec4( aP.xyz, 1.0 ); vec2 q = position.xy; vQ = q; vC = aC; vM = aM; vT = aV.w; vWP = aP.xyz;
  float L = length( aV.xyz );
  if ( L > 0.001 ) { vec3 ax = normalize( ( viewMatrix * vec4( aV.xyz, 0.0 ) ).xyz ), sd = normalize( cross( ax, normalize( mv.xyz ) + vec3( 0.0, 0.0, 1e-4 ) ) ); mv.xyz += ax * q.y * L * 0.5 + sd * q.x * aP.w * 0.5; }
  else { float c = cos( aM.x ), s = sin( aM.x ); vec2 r = vec2( q.x * c - q.y * s, q.x * s + q.y * c ); if ( aV.w > 5.5 ) r.y *= abs( cos( aM.x * 1.7 + aM.y * 9.0 ) ) * 0.9 + 0.1; mv.xy += r * aP.w * 0.5; }
  vZ = -mv.z; gl_Position = projectionMatrix * mv;
}`, FS = /* glsl */`
varying vec2 vQ; varying vec4 vC, vM; varying vec3 vWP; varying float vZ, vT; uniform sampler2D uNoise, uPrev, uLamp; uniform vec2 uRes; uniform vec3 uAmb, uSunL, uSunV; uniform float uLampK, uSSR;
${FOG_GLSL}
void main() {
  float r = length( vQ ), a = 0.0, add = vM.w; vec3 c = vC.rgb; int t = int( vT + 0.5 ); float life = vM.z;
  if ( t == 0 ) { // lit smoke, eaten away by noise as it ages
    vec2 u = vQ * 0.17 + vM.y; float n = texture2D( uNoise, u ).r * 0.6 + texture2D( uNoise, u * 2.3 + 0.3 ).a * 0.4; a = ( 1.0 - smoothstep( 0.25, 1.0, r + ( n - 0.5 ) * 0.7 ) ) * smoothstep( life * 0.75 - 0.35, life * 0.75 + 0.35, n + 0.18 );
    vec3 N = normalize( vec3( vQ * 0.9 + ( n - 0.5 ) * 0.5, sqrt( max( 0.05, 1.0 - r * r ) ) ) ); float d = dot( N, uSunV ) * 0.5 + 0.5; vec4 lm = texture2D( uLamp, vWP.xz / 2048.0 + 0.5 ); c *= uAmb + uSunL * d * d + lm.rgb * uLampK * 0.6 * ( 1.0 - smoothstep( 5.0, 12.0, vWP.y - lm.a ) );
  } else if ( t == 1 ) { float k = max( 0.0, 1.0 - r ); a = k * k * k; c *= a; }
  else if ( t == 2 ) { vec2 u = vQ * vec2( 0.16, 0.12 ) + vec2( vM.y, vM.y * 3.0 - life * 0.55 ); float n = texture2D( uNoise, u ).r * 0.55 + texture2D( uNoise, u * 2.1 ).a * 0.45; a = smoothstep( 0.12, 0.55, ( 1.0 - r ) * 0.75 + ( n - 0.5 ) * 1.5 - life * 0.35 ); float h = clamp( a * 1.25 - life * 0.85, 0.0, 1.0 ); c *= mix( vec3( 0.7, 0.07, 0.01 ), mix( vec3( 2.6, 0.75, 0.1 ), vec3( 4.6, 2.9, 1.1 ), h ), h ); c *= a; }
  else if ( t == 3 ) { float w = 1.0 - abs( vQ.x ), l = 1.0 - smoothstep( 0.2, 1.0, abs( vQ.y ) ); a = w * w * l; c *= a; }
  else if ( t == 4 ) { float n = texture2D( uNoise, vQ * 0.5 + vM.y ).g, m = texture2D( uNoise, vQ * 0.2 + vM.y ).r; a = ( 1.0 - smoothstep( 0.3, 1.0, r ) ) * smoothstep( 0.35 + life * 0.3, 0.95, n * 0.55 + m * 0.6 ); c *= uAmb * 1.25 + uSunL * 0.6; }
  else if ( t == 5 ) { a = smoothstep( 0.72, 0.9, r ) * ( 1.0 - smoothstep( 0.9, 1.0, r ) ); c *= a; }
  else if ( t == 6 ) { a = step( max( abs( vQ.x ), abs( vQ.y ) ), 0.8 ); c *= uAmb + uSunL * 0.6; }
  else { float n = texture2D( uNoise, vQ * 0.21 + vM.y ).r; a = ( 1.0 - smoothstep( 0.35, 0.85, r + ( n - 0.5 ) * 0.9 ) ) * smoothstep( 1.1, 3.2, vZ ); vec4 lm = texture2D( uLamp, vWP.xz / 2048.0 + 0.5 ); c *= uAmb * 0.9 + uSunL * 0.9 + lm.rgb * uLampK * 0.5 * ( 1.0 - smoothstep( 5.0, 12.0, vWP.y - lm.a ) ); }
  a *= vC.a; if ( t == 1 || t == 2 || t == 3 || t == 5 ) c *= vC.a;
  float d = texture2D( uPrev, gl_FragCoord.xy / uRes ).a, soft = t == 3 || t > 5 ? 1.0 : clamp( ( d - vZ ) / ( t == 1 ? 0.25 : 0.7 ) + 0.12, 0.0, 1.0 ); if ( uSSR < 0.5 ) soft = 1.0; soft *= smoothstep( 0.15, 0.9, vZ );
  float f = sfFogAmt( vWP ); if ( t == 1 || t == 2 || t == 3 || t == 5 ) { c *= ( 1.0 - f ) * soft; a *= soft * ( 1.0 - add ); } else { c = mix( c, sfFogCol( vWP ), f ) * a * soft; a *= soft; }
  if ( a + c.r + c.g + c.b < 0.002 ) discard; gl_FragColor = vec4( c, a );
}`;

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), m4 = new THREE.Matrix4(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), ONE = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0), nrm = new THREE.Vector3();

export class FX {
  constructor(scene, mat) {
    this.scene = scene; this.P = []; this.pool = []; this.lights = []; this.frame = []; this.debris = []; this.loose = []; this.tl = {}; this.emit = [];
    // particles
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); this.at = {};
    for (const k of ['aP', 'aV', 'aC', 'aM']) { const A = (this.at[k] = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4)); A.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, A); } g.instanceCount = 0;
    this.u = { uRes: { value: new THREE.Vector2(1, 1) }, uAmb: { value: new THREE.Color() }, uSunL: { value: new THREE.Color() }, uSunV: { value: new THREE.Vector3() } };
    const M = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: { ...U, ...this.u }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, side: THREE.DoubleSide }); this.mesh = new THREE.Mesh(g, M); this.mesh.frustumCulled = false; this.mesh.renderOrder = 20; scene.add(this.mesh);
    this.buildMarks(scene); this.buildBlobs(scene); this.buildRain(scene); this.buildBeacons(scene); this.buildStars(scene);
    // chips of glass, plastic, wood and metal
    const dg = new THREE.BoxGeometry(1, 1, 1), dm = new THREE.MeshStandardMaterial({ roughness: 0.6 }); this.chips = new THREE.InstancedMesh(dg, dm, 170); this.chips.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(170 * 3), 3); this.chips.frustumCulled = false; this.chips.count = 0; this.chips.castShadow = false; scene.add(this.chips); this.staticMat = mat;
    bus.on('propBreak', (e) => this.smash(e)); bus.on('splash', (e) => { this.splash(e.x, e.y, e.z, e.k); G.audio?.at('splash', e, clamp(e.k)); });
    bus.on('crash', (e) => this.crash(e)); bus.on('scrape', (e) => { if (Math.random() < 0.5) this.spark(e.x, e.y + 0.1, e.z, rand(-1, 1), 1, rand(-1, 1), 2); G.audio?.scrape(e); });
  }

  /* ---------------------------------------------------------------- particles */

  /** One particle. Unset fields take gentle defaults. */
  add(o) {
    if (this.P.length >= MAX) return null; const p = this.pool.pop() || {}; p.x = o.x; p.y = o.y; p.z = o.z; p.vx = o.vx || 0; p.vy = o.vy || 0; p.vz = o.vz || 0; p.t = 0; p.life = o.life || 1; p.s0 = o.s0 ?? 0.3; p.s1 = o.s1 ?? p.s0; p.rot = o.rot ?? Math.random() * TAU; p.vr = o.vr ?? rand(-0.8, 0.8); p.type = o.type || 0; p.r = o.r ?? 1; p.g = o.g ?? 1; p.b = o.b ?? 1; p.a = o.a ?? 1; p.drag = o.drag ?? 1; p.grav = o.grav || 0; p.str = o.str || 0; p.in = o.in ?? 0.08; p.seed = Math.random(); p.floor = o.floor; p.bounce = o.bounce || 0; p.fadeP = o.fadeP ?? 1; p.sx = 0; p.sy = 0; p.sz = 0; p.fix = false; this.P.push(p); return p;
  }
  smoke(x, y, z, o = {}) { const g = o.g ?? 0.5; return this.add({ x, y, z, vx: rand(-0.4, 0.4) + (o.vx || 0), vy: rand(0.4, 1.2) * (o.up ?? 1) + (o.vy || 0), vz: rand(-0.4, 0.4) + (o.vz || 0), life: o.life ?? rand(1, 2), s0: o.s0 ?? 0.4, s1: o.s1 ?? 2.2, r: g * (o.warm ?? 1), g, b: g / (o.warm ?? 1), a: o.a ?? 0.4, drag: o.drag ?? 1.4, type: SMOKE, in: o.in ?? 0.1, fadeP: 1.2 }); }
  spark(x, y, z, nx, ny, nz, n = 6) { for (let i = 0; i < n; i++) { const s = rand(2, 8); this.add({ x, y, z, vx: nx * s * 0.6 + rand(-3, 3), vy: ny * s * 0.6 + rand(0, 4), vz: nz * s * 0.6 + rand(-3, 3), life: rand(0.15, 0.5), s0: 0.035, s1: 0.015, type: STREAK, str: 0.035, r: 5, g: 2.6, b: 0.8, grav: 13, drag: 0.6, bounce: 0.4, in: 0 }); } }
  glow(x, y, z, s, r, g, b, life = 0.12, a = 1) { this.add({ x, y, z, s0: s, s1: s * 0.7, type: GLOW, r, g, b, a, life, in: 0, vr: 0 }); }
  dust(x, y, z, k = 1, col = [0.42, 0.38, 0.33]) { for (let i = 0; i < 3 * k; i++) this.add({ x: x + rand(-0.2, 0.2) * k, y: y + 0.05, z: z + rand(-0.2, 0.2) * k, vx: rand(-1, 1) * k, vy: rand(0.2, 1) * k, vz: rand(-1, 1) * k, life: rand(0.5, 1.2), s0: 0.2 * k, s1: 1.2 * k, r: col[0], g: col[1], b: col[2], a: 0.3, drag: 2.5 }); }

  muzzle(p, d, id) {
    const big = id === 'shotgun' || id === 'rifle' ? 1.35 : id === 'launcher' ? 2 : 1; this.glow(p.x + d.x * 0.08, p.y + d.y * 0.08, p.z + d.z * 0.08, 0.5 * big, 4.5, 2.6, 0.9, 0.05); for (let i = 0; i < 3; i++) this.add({ x: p.x, y: p.y, z: p.z, vx: d.x * rand(6, 14) + rand(-1, 1), vy: d.y * rand(6, 14) + rand(-1, 1), vz: d.z * rand(6, 14) + rand(-1, 1), life: 0.05, s0: 0.12 * big, s1: 0.04, type: STREAK, str: 0.03, r: 6, g: 3.4, b: 1, in: 0 });
    this.smoke(p.x + d.x * 0.1, p.y + d.y * 0.1, p.z + d.z * 0.1, { vx: d.x * 2.2, vy: d.y * 2, vz: d.z * 2.2, life: 0.5, s0: 0.08, s1: 0.5 * big, a: 0.2, g: 0.6, up: 0.4 }); this.light(p.x, p.y, p.z, 9 * big, 7, 4.2, 1.6, 0.06);
  }
  tracer(p, dx, dy, dz, len) { if (len < 3) return; const L = Math.min(len * 0.5, 9), s = 230, T = Math.max(0.02, (len - L) / s); this.add({ x: p.x + dx * L * 0.5, y: p.y + dy * L * 0.5, z: p.z + dz * L * 0.5, vx: dx * s, vy: dy * s, vz: dz * s, life: T, s0: 0.03, s1: 0.03, type: STREAK, str: L / s, r: 2.6, g: 1.7, b: 0.7, a: 0.55, in: 0, drag: 0, fadeP: 0.3 }); }
  shell(m, id) { v1.set(-0.02, 0.05, 0.02).applyMatrix4(m); v2.set(-1, 0.6, -0.1).transformDirection(m); this.chip(v1.x, v1.y, v1.z, v2.x * rand(1.6, 2.6), 1.6 + rand(0, 1), v2.z * rand(1.6, 2.6), id === 'shotgun' ? [0.7, 0.12, 0.08] : [0.75, 0.52, 0.18], id === 'shotgun' ? [0.02, 0.02, 0.055] : [0.012, 0.012, 0.03], 2.4); }
  /** Bullet meeting a surface. */
  impact(x, y, z, nx, ny, nz, kind) {
    const gr = kind === 'ground'; for (let i = 0; i < 3; i++) this.add({ x, y, z, vx: nx * rand(1, 3) + rand(-0.6, 0.6), vy: ny * rand(1, 3) + rand(0, 0.8), vz: nz * rand(1, 3) + rand(-0.6, 0.6), life: rand(0.3, 0.8), s0: 0.08, s1: 0.65, r: 0.55, g: 0.51, b: 0.46, a: 0.4, drag: 3.5 }); if (!gr) this.spark(x, y, z, nx, ny, nz, 3); this.mark(x + nx * 0.015, y + ny * 0.015, z + nz * 0.015, nx, ny, nz, gr ? 0.09 : 0.075, 1); for (let i = 0; i < 2; i++) this.chip(x, y, z, nx * 2 + rand(-1, 1), ny * 2 + rand(0.5, 2), nz * 2 + rand(-1, 1), [0.4, 0.38, 0.35], [0.03, 0.02, 0.03], 1.2);
  }
  /** Cartoon puff when somebody is struck: dust and threads, no gore. */
  hitCloth(x, y, z, dx, dy, dz, k = 0.6) { for (let i = 0; i < 4; i++) this.add({ x, y, z, vx: dx * rand(0.5, 2.5) + rand(-0.8, 0.8), vy: dy * 2 + rand(-0.2, 1.1), vz: dz * rand(0.5, 2.5) + rand(-0.8, 0.8), life: rand(0.18, 0.42), s0: 0.09, s1: 0.42 * k + 0.2, r: 0.92, g: 0.86, b: 0.76, a: 0.55, drag: 4 }); this.add({ x, y, z, s0: 0.1, s1: 0.75, life: 0.16, type: RING, r: 1.7, g: 1.4, b: 0.9, a: 0.6, in: 0 }); }

  explosion(x, y, z, r, k = 1) {
    const g = floorAt(x, z, y + 1, 1), s = r / 8; this.light(x, y + 1.2, z, r * 5, 26 * k, 13 * k, 4 * k, 0.55); this.glow(x, y + 0.8, z, r * 1.7, 5, 2.7, 1, 0.13); G.world.sky.flash = Math.max(G.world.sky.flash, 0.1 * k);
    for (let i = 0; i < 20; i++) { const a = Math.random() * TAU, e = rand(0.05, 1), v = rand(2, 9) * s; this.add({ x: x + rand(-0.6, 0.6) * s, y: y + rand(0, 1), z: z + rand(-0.6, 0.6) * s, vx: Math.cos(a) * v * (1 - e * 0.5), vy: e * v * 1.15, vz: Math.sin(a) * v * (1 - e * 0.5), life: rand(0.35, 0.95), s0: 1.4 * s, s1: 4.6 * s, type: FIRE, drag: 3.4, in: 0.02, a: 1 }); }
    for (let i = 0; i < 18; i++) { const a = Math.random() * TAU, v = rand(1, 5.5) * s; this.add({ x: x + rand(-1, 1) * s, y: y + rand(0.2, 1.8) * s, z: z + rand(-1, 1) * s, vx: Math.cos(a) * v, vy: rand(1.2, 5) * s, vz: Math.sin(a) * v, life: rand(1.6, 3.8), s0: 1.8 * s, s1: 6.5 * s, r: 0.13, g: 0.12, b: 0.115, a: 0.72, drag: 1.5, in: 0.12 }); }
    for (let i = 0; i < 26; i++) { const a = Math.random() * TAU, v = rand(7, 21) * s; this.add({ x, y: y + 0.5, z, vx: Math.cos(a) * v, vy: rand(3, 15) * s, vz: Math.sin(a) * v, life: rand(0.5, 1.5), s0: 0.09, s1: 0.03, type: STREAK, str: 0.05, r: 6, g: 2.6, b: 0.6, grav: 14, drag: 0.5, bounce: 0.3, in: 0 }); }
    for (let i = 0; i < 14; i++) { const a = (i / 14) * TAU; this.add({ x, y: g + 0.4, z, vx: Math.cos(a) * 13 * s, vy: 0.4, vz: Math.sin(a) * 13 * s, life: rand(0.6, 1.1), s0: 0.9 * s, s1: 3.8 * s, r: 0.46, g: 0.42, b: 0.37, a: 0.32, drag: 3.2 }); } this.add({ x, y: y + 0.4, z, s0: 1, s1: r * 3, life: 0.3, type: RING, r: 2.4, g: 1.7, b: 1, a: 0.4, in: 0 });
    for (let i = 0; i < 12; i++) this.chip(x, y + 0.6, z, rand(-10, 10) * s, rand(5, 14) * s, rand(-10, 10) * s, [0.06, 0.055, 0.05], [rand(0.06, 0.3), rand(0.03, 0.08), rand(0.06, 0.26)], 6); if (y - g < 3) { groundNormal(x, z, nrm); this.mark(x, g + 0.03, z, nrm.x, nrm.y, nrm.z, r * 0.42, 2); }
    if (g < 0 && y < 2) this.splash(x, 0, z, 2);
    for (let i = 0; i < 3; i++) this.emit.push({ t: rand(2.4, 6), x: x + rand(-1.2, 1.2), y: g + 0.1, z: z + rand(-1.2, 1.2), k: rand(0.5, 0.9), next: 0 });
  }
  trail(p, v) { const s = v.length(); for (let i = 0; i < 2; i++) { const k = i * 0.4; this.smoke(p.x - v.x / s * k, p.y - v.y / s * k, p.z - v.z / s * k, { life: rand(0.8, 1.5), s0: 0.16, s1: 1.1, a: 0.42, g: 0.62, up: 0.2 }); } this.glow(p.x - v.x / s * 0.3, p.y - v.y / s * 0.3, p.z - v.z / s * 0.3, 0.6, 5, 2.4, 0.7, 0.05); }
  splash(x, y, z, k = 1) { for (let i = 0; i < 12 * k + 4; i++) { const a = Math.random() * TAU, v = rand(0.6, 3.6) * Math.sqrt(k); this.add({ x: x + Math.cos(a) * 0.4 * k, y, z: z + Math.sin(a) * 0.4 * k, vx: Math.cos(a) * v, vy: rand(1.5, 6.5) * Math.sqrt(k), vz: Math.sin(a) * v, life: rand(0.5, 1), s0: 0.35 * Math.sqrt(k), s1: 1.5 * k ** 0.6, type: SPRAY, r: 0.9, g: 0.97, b: 1, a: 0.75, grav: 9, drag: 0.8 }); } }
  geyser(x, y, z, T = 14) { this.emit.push({ t: T, x, y, z, k: 1, next: 0, kind: 'water' }); }
  fire(x, y, z, k = 1, vx = 0, vz = 0) { this.add({ x: x + rand(-0.3, 0.3) * k, y, z: z + rand(-0.3, 0.3) * k, vx: vx * 0.6 + rand(-0.3, 0.3), vy: rand(1.4, 2.6), vz: vz * 0.6 + rand(-0.3, 0.3), life: rand(0.35, 0.7), s0: 0.75 * k, s1: 1.1 * k, type: FIRE, drag: 0.7, in: 0.15 }); if (Math.random() < 0.55) this.smoke(x, y + 0.7 * k, z, { vx: vx * 0.4, vz: vz * 0.4, vy: 1.7, life: rand(1.4, 2.8), s0: 0.6 * k, s1: 3 * k, a: 0.6, g: 0.07, warm: 1.05 }); }
  tyre(x, y, z, k, vx, vz, dirt) { const c = dirt === 2 ? [0.62, 0.5, 0.33] : dirt ? [0.3, 0.255, 0.2] : [0.74, 0.74, 0.76]; this.add({ x: x + rand(-0.12, 0.12), y: y + 0.12, z: z + rand(-0.12, 0.12), vx: vx * 0.18 + rand(-0.7, 0.7), vy: rand(0.3, 1), vz: vz * 0.18 + rand(-0.7, 0.7), life: rand(0.7, 1.7) * (dirt ? 0.9 : 1), s0: 0.35, s1: rand(1.7, 3.1), r: c[0], g: c[1], b: c[2], a: 0.32 * k, drag: 1.8 }); }

  /* ---------------------------------------------------------------- debris */

  chip(x, y, z, vx, vy, vz, col, s, life = 3) { if (this.debris.length >= 170) this.debris.shift(); this.debris.push({ p: new THREE.Vector3(x, y, z), v: new THREE.Vector3(vx, vy, vz), q: new THREE.Quaternion().random(), w: new THREE.Vector3(rand(-9, 9), rand(-9, 9), rand(-9, 9)), col, s, t: life, rest: false }); }
  crash(e) {
    const k = clamp((e.dv - 2) / 14), n = Math.round(3 + k * 14); if (e.what !== 'ground') { this.spark(e.x, e.y, e.z, rand(-1, 1), 0.6, rand(-1, 1), n); if (k > 0.12) { const c = e.v.spec.wr ? [[0.55, 0.62, 0.64], [0.05, 0.05, 0.055]] : [[0.4, 0.4, 0.4]]; for (let i = 0; i < k * 16; i++) this.chip(e.x, e.y + rand(-0.1, 0.4), e.z, e.v.v.x * 0.4 + rand(-4, 4), rand(1, 5), e.v.v.z * 0.4 + rand(-4, 4), c[i % c.length], [rand(0.02, 0.1), 0.012, rand(0.02, 0.09)], 5); } this.dust(e.x, e.y - 0.3, e.z, 0.6 + k); } else if (e.dv > 4) this.dust(e.x, e.y, e.z, 1 + k * 2);
    G.audio?.crash(e); if (e.v.driver?.isPlayer) G.cam.shake(0.15 + k * 0.7); else G.cam.shakeAt(e.x, e.y, e.z, k * 0.4, 25);
  }
  /** Street furniture torn loose: hide the instance and send a copy flying. */
  smash(e) {
    const it = e.it, d = breakProp(it); if (!d) return; const x = it.x, y = it.y, z = it.z; G.audio?.at(it.mass > 50 ? 'clang' : 'thud', { x, y: y + 0.5, z }, clamp(0.4 + it.mass / 120)); bus.emit('propGone', { it, by: e.by });
    if (d.fx === 'explode') { G.weapons.explode(x, y + 0.6, z, 6.5, 0.85, e.by?.driver ? e.by.driver.actor : e.by, it); return; } if (d.fx === 'wood') { for (let i = 0; i < 14; i++) this.chip(x + rand(-0.4, 0.4), y + rand(0.1, 1), z + rand(-0.4, 0.4), (e.vx || 0) * 0.5 + rand(-3, 3), rand(1, 5), (e.vz || 0) * 0.5 + rand(-3, 3), [0.4, 0.27, 0.13], [rand(0.05, 0.12), 0.03, rand(0.2, 0.6)], 6); this.dust(x, y + 0.4, z, 1.4, [0.5, 0.42, 0.3]); return; }
    if (d.fx === 'geyser') this.geyser(x, y + 0.1, z); if (d.fx === 'paper' || d.fx === 'litter') for (let i = 0; i < 16; i++) { const c = d.fx === 'paper' ? [0.85, 0.83, 0.78] : [[0.75, 0.3, 0.2], [0.8, 0.78, 0.7], [0.2, 0.5, 0.5]][i % 3]; this.add({ x: x + rand(-0.4, 0.4), y: y + rand(0.3, 1), z: z + rand(-0.4, 0.4), vx: (e.vx || 0) * 0.4 + rand(-2, 2), vy: rand(2, 5), vz: (e.vz || 0) * 0.4 + rand(-2, 2), life: rand(2.5, 5), s0: rand(0.12, 0.24), type: FLAKE, r: c[0], g: c[1], b: c[2], drag: 2, grav: 2.2, vr: rand(-6, 6), floor: y }); }
    if (this.loose.length > 13) { const o = this.loose.shift(); this.scene.remove(o.mesh); } const mesh = new THREE.Mesh(propGeo(it.type), this.staticMat); mesh.scale.setScalar(it.s); mesh.castShadow = true; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; this.scene.add(mesh); const h = d.h * it.s; if (d.box || d.r) { const sp = Math.hypot(e.vx || 0, e.vz || 0), dx = sp ? e.vx / sp : 0, dz = sp ? e.vz / sp : 0; this.loose.push({ mesh, h, r: d.box ? Math.min(d.box[0], d.box[1]) / 2 : Math.min(d.r, 0.4), p: new THREE.Vector3(x, y + h * 0.4, z), v: new THREE.Vector3(e.vx * 0.85 + rand(-1, 1), Math.min(7, 1.6 + sp * 0.22), e.vz * 0.85 + rand(-1, 1)), q: new THREE.Quaternion().setFromAxisAngle(UP, it.yaw), w: new THREE.Vector3(dz * sp * 0.55 + rand(-1, 1), rand(-2, 2), -dx * sp * 0.55 + rand(-1, 1)), t: 0 }); }
  }
  stepLoose(dt) {
    for (let i = this.loose.length - 1; i >= 0; i--) {
      const o = this.loose[i]; o.t += dt; if (o.still) { if (o.t > 40) { this.scene.remove(o.mesh); this.loose.splice(i, 1); } continue; } o.v.y -= 14 * dt; o.p.addScaledVector(o.v, dt); const w = o.w.length(); if (w > 0.01) o.q.premultiply(q1.setFromAxisAngle(v1.copy(o.w).divideScalar(w), w * dt)).normalize();
      // two contact points: the ends of its long axis
      v1.set(0, 1, 0).applyQuaternion(o.q); let on = 0; for (const s of [-0.4, 0.6]) { const L = o.h * s, x = o.p.x + v1.x * L, y = o.p.y + v1.y * L, z = o.p.z + v1.z * L, f = floorAt(x, z, y + 0.5, 0.2) + Math.min(0.12, o.r); if (y < f) { on++; o.p.y += (f - y) * 0.6; v2.set(v1.x * L, v1.y * L, v1.z * L); const vy = o.v.y + o.w.z * v2.x - o.w.x * v2.z; if (vy < 0) { const j = -vy * 0.62; o.v.y += j; o.w.x -= (v2.z * j * 2.4) / (o.h * o.h * 0.4 + 0.1); o.w.z += (v2.x * j * 2.4) / (o.h * o.h * 0.4 + 0.1); if (vy < -3) G.audio?.at('thud', o.p, clamp(-vy / 12)); } const k = Math.exp(-4 * dt); o.v.x *= k; o.v.z *= k; o.w.multiplyScalar(Math.exp(-3 * dt)); } } if (on && o.v.lengthSq() < 0.12 && o.w.lengthSq() < 0.2 && o.t > 1) o.still = true; if (o.p.y < -8) o.still = true;
      o.mesh.matrix.compose(v3.copy(o.p).addScaledVector(v1, -o.h * 0.4), o.q, v2.setScalar(o.mesh.scale.x)); o.mesh.matrixWorldNeedsUpdate = true;
    }
    let n = 0; const A = this.chips.instanceMatrix.array, C = this.chips.instanceColor.array; for (let i = this.debris.length - 1; i >= 0; i--) { const o = this.debris[i]; if ((o.t -= dt) <= 0) { this.debris.splice(i, 1); continue; } if (!o.rest) { o.v.y -= 14 * dt; o.p.addScaledVector(o.v, dt); const f = floorAt(o.p.x, o.p.z, o.p.y + 0.3, 0.1) + 0.01, w = o.w.length(); q1.setFromAxisAngle(v1.copy(o.w).divideScalar(w || 1), w * dt); o.q.premultiply(q1); if (o.p.y < f) { o.p.y = f; if (o.v.y < -1.2) { o.v.y *= -0.34; o.w.multiplyScalar(0.6); } else { o.v.y = 0; o.rest = o.v.x ** 2 + o.v.z ** 2 < 0.05; } o.v.x *= 0.7; o.v.z *= 0.7; } } }
    for (const o of this.debris) { const k = Math.min(1, o.t * 2); m4.compose(o.p, o.q, v1.set(o.s[0] * k, o.s[1] * k, o.s[2] * k)); m4.toArray(A, n * 16); C[n * 3] = o.col[0]; C[n * 3 + 1] = o.col[1]; C[n * 3 + 2] = o.col[2]; n++; } this.chips.count = n; this.chips.visible = n > 0; if (n) { this.chips.instanceMatrix.needsUpdate = true; this.chips.instanceColor.needsUpdate = true; }
  }

  /* ---------------------------------------------------------------- skids, holes, scorch */

  buildMarks(scene) {
    const N = (this.mk = { n: 2200, i: 0 }), g = new THREE.BufferGeometry(), idx = new Uint32Array(N.n * 6); for (let i = 0; i < N.n; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6); N.pos = new THREE.BufferAttribute(new Float32Array(N.n * 12), 3); N.dat = new THREE.BufferAttribute(new Float32Array(N.n * 16), 4); g.setAttribute('position', N.pos); g.setAttribute('aD', N.dat); g.setIndex(new THREE.BufferAttribute(idx, 1));
    const mat = new THREE.ShaderMaterial({ uniforms: { ...U }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, side: THREE.DoubleSide, vertexShader: 'attribute vec4 aD; varying vec4 vD; varying vec3 vWP; void main() { vD = aD; vWP = position; gl_Position = projectionMatrix * viewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: `varying vec4 vD; varying vec3 vWP; uniform sampler2D uNoise; uniform float uTime; ${FOG_GLSL} void main() { float age = uTime - vD.z, kind = floor( vD.w ), k = fract( vD.w ) * 1.02, a; vec3 c = vec3( 0.012 ); if ( age < 0.0 || age > 70.0 || vD.w <= 0.0 ) discard; if ( kind < 0.5 ) { float n = texture2D( uNoise, vWP.xz * 0.9 ).g; a = k * ( 1.0 - smoothstep( 0.55, 1.0, abs( vD.x ) ) ) * ( 0.55 + 0.45 * n ) * ( 1.0 - smoothstep( 25.0, 60.0, age ) ) * 0.8; } else { float r = length( vD.xy ), n = texture2D( uNoise, vD.xy * 0.12 + vWP.xz * 0.1 ).r; if ( kind < 1.5 ) { a = ( 1.0 - smoothstep( 0.18, 0.4, r ) ) * 0.95 + ( 1.0 - smoothstep( 0.3, 1.0, r ) ) * 0.35; } else { a = ( 1.0 - smoothstep( 0.2, 1.0, r + ( n - 0.5 ) * 0.9 ) ) * 0.82; } a *= 1.0 - smoothstep( 40.0, 70.0, age ); } gl_FragColor = vec4( c, a * ( 1.0 - sfFogAmt( vWP ) ) ); }` });
    N.mesh = new THREE.Mesh(g, mat); N.mesh.frustumCulled = false; N.mesh.renderOrder = 2; scene.add(N.mesh);
  }
  quad(c, uv, val, birth = U.uTime.value) { const N = this.mk, i = N.i; N.i = (i + 1) % N.n; for (let k = 0; k < 4; k++) { N.pos.setXYZ(i * 4 + k, c[k][0], c[k][1], c[k][2]); N.dat.setXYZW(i * 4 + k, uv[k][0], uv[k][1], birth, Array.isArray(val) ? val[k] : val); } N.lo = Math.min(N.lo ?? i, i); N.hi = Math.max(N.hi ?? i, i); }
  mark(x, y, z, nx, ny, nz, s, kind) { v1.set(nx, ny, nz); v2.set(Math.abs(ny) > 0.9 ? 1 : 0, Math.abs(ny) > 0.9 ? 0 : 1, 0).cross(v1).normalize(); v3.crossVectors(v1, v2); const a = Math.random() * TAU, c = Math.cos(a) * s, d = Math.sin(a) * s, ax = v2.x * c + v3.x * d, ay = v2.y * c + v3.y * d, az = v2.z * c + v3.z * d, bx = -v2.x * d + v3.x * c, by = -v2.y * d + v3.y * c, bz = -v2.z * d + v3.z * c; this.quad([[x - ax - bx, y - ay - by, z - az - bz], [x + ax - bx, y + ay - by, z + az - bz], [x + ax + bx, y + ay + by, z + az + bz], [x - ax + bx, y - ay + by, z - az + bz]], [[-1, -1], [1, -1], [1, 1], [-1, 1]], kind + 0.5); }
  skids(v, dt) {
    if (!v.wheels.length || v.camD > 110) return; const S = (v.sk ||= [null, null, null, null]), w2 = v.spec.ww * 0.5; for (let i = 0; i < 4; i++) {
      const w = v.wheels[i], k = v.kind === 'bike' && i % 2 ? 0 : w.on ? clamp(w.slip) : 0; if (k < 0.22) { S[i] = null; continue; } const x = v.kind === 'bike' ? v.p.x + v.Z.x * w.z : w.cx, z = v.kind === 'bike' ? v.p.z + v.Z.z * w.z : w.cz, y = w.cy + 0.025, soft = v.surf.kind !== 'road'; if (Math.random() < (soft ? 1.3 : 1) * k * dt * 34) this.tyre(x, y, z, clamp(k * 1.1) * (U.uWet.value > 0.5 && !soft ? 0.55 : 1), v.v.x, v.v.z, v.surf.kind === 'sand' && Math.hypot(x - VOLCANO.x, z - VOLCANO.z) > 640 ? 2 : soft); const L = S[i]; if (!L) { S[i] = { x, y, z, k: 0, l: null }; continue; } const dx = x - L.x, dz = z - L.z, D = Math.hypot(dx, dz); if (D < 0.28) continue; if (D > 4) { S[i] = null; continue; } const nx = (dz / D) * w2, nz = (-dx / D) * w2, l = [[x + nx, y, z + nz], [x - nx, y, z - nz]], o = L.l || [[L.x + nx, L.y, L.z + nz], [L.x - nx, L.y, L.z - nz]], K = clamp(k * 0.8, 0, 0.92) * (soft ? 0.45 : 1); this.quad([o[0], o[1], l[1], l[0]], [[-1, 0], [1, 0], [1, 1], [-1, 1]], [L.k, L.k, K, K]); S[i] = { x, y, z, k: K, l }; }
  }

  /* ---------------------------------------------------------------- contact shadows */

  buildBlobs(scene) {
    const g = new THREE.PlaneGeometry(2, 2); g.rotateX(-Math.PI / 2); const m = new THREE.ShaderMaterial({ uniforms: { ...U }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, vertexShader: 'attribute vec3 aB; varying vec3 vB; varying vec2 vQ; varying vec3 vWP; void main() { vB = aB; vQ = position.xz; vec4 w = instanceMatrix * vec4( position, 1.0 ); vWP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }', fragmentShader: `varying vec3 vB; varying vec2 vQ; varying vec3 vWP; ${FOG_GLSL} void main() { vec2 p = abs( vQ ) * vB.xy, b = vB.xy - vec2( min( vB.x, vB.y ) * 0.72 ); float R = min( vB.x, vB.y ) * 0.72, d = length( max( p - b, 0.0 ) ) / R, a = ( 1.0 - smoothstep( 0.0, 1.0, d ) ); gl_FragColor = vec4( 0.0, 0.0, 0.0, a * a * vB.z * ( 1.0 - sfFogAmt( vWP ) ) ); }` });
    this.blobs = new THREE.InstancedMesh(g, m, 170); this.blobA = new THREE.InstancedBufferAttribute(new Float32Array(170 * 3), 3); this.blobA.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aB', this.blobA); this.blobs.frustumCulled = false; this.blobs.count = 0; this.blobs.renderOrder = 1.5; scene.add(this.blobs);
  }
  drawBlobs(cam) {
    let n = 0; const B = this.blobs, A = B.instanceMatrix.array, D = this.blobA.array, put = (M, hx, hz, a) => { if (n >= 170) return; M.toArray(A, n * 16); D[n * 3] = hx; D[n * 3 + 1] = hz; D[n * 3 + 2] = a; n++; };
    for (const v of G.fleet.list) { if (!v.seen || v.camD > 130 || v.kind === 'boat' || v.afloat) continue; const [hx, , hz] = v.spec.half, hang = v.flies || v.kind === 'hover', air = hang ? Math.max(0, v.y - floorAt(v.x, v.z, v.y + 0.3, 0)) : v.onGround || v.asleep ? 0 : Math.max(0, v.y - floorAt(v.x, v.z, v.y, 0)); if (air > 5) continue; const k = 1 - air / 5; v.toWorld(0, 0.035 - (hang ? air : 0), 0, v1); if (air > 0.3) v1.y = floorAt(v.x, v.z, v.y, 0) + 0.04; const ex = hx + 0.34, ez = hz + 0.3; m4.compose(v1, air > 0.3 ? q1.setFromAxisAngle(UP, v.yaw) : v.q, v2.set(ex, 1, ez)); put(m4, ex, ez, 0.82 * k * (v.Y.y > 0.5 ? 1 : 0.3)); }
    G.weapons.everyone((p) => { if (p.gone || p.veh || p.swim || !p.human.visible) return; const d = p.pos.distanceTo(cam.position); if (d > 45) return; const f = p.grounded ? p.y : floorAt(p.x, p.z, p.y, 0.1); if (p.y - f > 3) return; const s = p.human.rag ? 0.62 : 0.4; groundNormal(p.x, p.z, nrm); if (Math.abs(f - heightAt(p.x, p.z)) > 0.1) nrm.set(0, 1, 0); m4.compose(v1.set(p.x, f + 0.03, p.z), q1.setFromUnitVectors(UP, nrm), v2.set(s, 1, s)); put(m4, s, s, 0.6 * (1 - (p.y - f) / 3) * (1 - smooth(32, 45, d))); });
    B.count = n; B.visible = n > 0; if (n) { B.instanceMatrix.needsUpdate = true; this.blobA.needsUpdate = true; }
  }

  /* ---------------------------------------------------------------- rain, beacons */

  buildRain(scene) {
    const N = 5200, p = new Float32Array(N * 6), e = new Float32Array(N * 2); for (let i = 0; i < N; i++) { const x = Math.random(), y = Math.random(), z = Math.random(); p.set([x, y, z, x, y, z], i * 6); e[i * 2] = 0; e[i * 2 + 1] = 1; } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aE', new THREE.BufferAttribute(e, 1)); this.rainU = { uCam: { value: new THREE.Vector3() }, uVel: { value: new THREE.Vector3() }, uCol: { value: new THREE.Color() }, uK: { value: 0 } };
    this.rain = new THREE.LineSegments(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...this.rainU, uTime: U.uTime }, vertexShader: 'attribute float aE; uniform vec3 uCam, uVel; uniform float uTime; varying float vA; void main() { vec3 B = vec3( 34.0, 20.0, 34.0 ), v = vec3( 2.2, -21.0, 1.1 ), p = position * B + v * uTime * ( 0.9 + 0.2 * fract( position.x * 91.7 ) ); p = mod( p - uCam + B * 0.5, B ) - B * 0.5 + uCam; vA = 1.0 - smoothstep( 8.0, 17.0, distance( p, uCam ) ); p += ( v - uVel ) * aE * 0.021; vA *= 0.25 + 0.75 * aE; gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 ); }', fragmentShader: 'uniform vec3 uCol; uniform float uK; varying float vA; void main() { gl_FragColor = vec4( uCol, vA * uK ); }' })); this.rain.frustumCulled = false; this.rain.renderOrder = 19; this.rain.visible = false; scene.add(this.rain); this.cover = 0;
  }
  buildBeacons(scene) {
    this.beacons = []; const g = new THREE.CylinderGeometry(1, 1, 1, 40, 1, true); g.translate(0, 0.5, 0); const ring = new THREE.RingGeometry(0.62, 1, 48); ring.rotateX(-Math.PI / 2);
    const mk = (k) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { ...U, uCol: { value: new THREE.Color(1, 0.6, 0.15) }, uA: { value: 1 } }, vertexShader: 'varying vec2 vU; varying vec3 vWP; void main() { vU = uv; vec4 w = modelMatrix * vec4( position, 1.0 ); vWP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }', fragmentShader: k ? `varying vec2 vU; varying vec3 vWP; uniform vec3 uCol; uniform float uA, uTime; ${FOG_GLSL} void main() { float h = vU.y, s = pow( max( 1.0 - h, 0.0 ), 2.4 ), b = 0.55 + 0.45 * smoothstep( 0.3, 0.9, sin( ( vU.x * 6.2832 * 3.0 ) - uTime * 1.6 + h * 5.0 ) ); gl_FragColor = vec4( uCol * s * b * uA * ( 1.0 - sfFogAmt( vWP ) ), 1.0 ); }` : `varying vec2 vU; varying vec3 vWP; uniform vec3 uCol; uniform float uA, uTime; ${FOG_GLSL} void main() { vec2 p = vU * 2.0 - 1.0; float r = length( p ), w = fract( uTime * 0.6 ); float a = 0.8 * smoothstep( 0.62, 0.66, r ) * ( 1.0 - smoothstep( 0.72, 1.0, r ) ) + 0.5 * ( 1.0 - smoothstep( 0.0, 0.08, abs( r - mix( 0.62, 1.0, w ) ) ) ) * ( 1.0 - w ); gl_FragColor = vec4( uCol * a * uA * ( 1.0 - sfFogAmt( vWP ) ), 1.0 ); }` });
    for (let i = 0; i < 10; i++) { const gp = new THREE.Group(), c = new THREE.Mesh(g, mk(1)), r = new THREE.Mesh(ring, mk(0)); c.renderOrder = r.renderOrder = 18; r.position.y = 0.06; gp.add(c, r); gp.visible = false; gp.userData = { c, r }; scene.add(gp); this.beacons.push(gp); } this.want = [];
  }
  /** Cartoon stars that circle the heads of people who are out cold. */
  buildStars(scene) {
    const g = new THREE.BufferGeometry(), p = [], n = [], P = []; for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU, r = i % 2 ? 0.44 : 1; P.push([Math.sin(a) * r, Math.cos(a) * r]); }
    for (let i = 0; i < 10; i++) for (const s of [1, -1]) { const [a, b] = s > 0 ? [P[(i + 1) % 10], P[i]] : [P[i], P[(i + 1) % 10]], c = [0, 0, 0.36 * s]; v1.set(a[0], a[1], -c[2]); v2.set(b[0], b[1], -c[2]); v3.crossVectors(v1, v2).normalize(); p.push(...c, a[0], a[1], 0, b[0], b[1], 0); for (let k = 0; k < 3; k++) n.push(v3.x, v3.y, v3.z); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    const m = new THREE.ShaderMaterial({ uniforms: { ...U, uL: (this.starL = { value: new THREE.Color(1, 1, 1) }) }, side: THREE.DoubleSide, vertexShader: 'varying vec3 vN, vWP; void main() { vec4 w = instanceMatrix * vec4( position, 1.0 ); vWP = w.xyz; vN = normalize( mat3( instanceMatrix ) * normal ); gl_Position = projectionMatrix * viewMatrix * w; }', fragmentShader: `varying vec3 vN, vWP; uniform vec3 uL; ${FOG_GLSL} void main() { float d = dot( normalize( vN ), normalize( vec3( 0.45, 0.8, 0.35 ) ) ) * 0.5 + 0.5; vec3 c = mix( vec3( 0.85, 0.36, 0.02 ), vec3( 1.0, 0.74, 0.16 ), d ) * ( uL * ( 0.35 + d ) + 0.16 ); gl_FragColor = vec4( mix( c, sfFogCol( vWP ), sfFogAmt( vWP ) ), 1.0 ); }` });
    this.stars = new THREE.InstancedMesh(g, m, 96); this.stars.frustumCulled = false; this.stars.count = 0; this.stars.visible = false; this.stars.castShadow = false; scene.add(this.stars); this.out = [];
  }
  /** Ask for a ring of stars over somebody's head this frame. */
  dizzy(p) { this.out.push(p); }
  drawStars(cam) {
    let n = 0; const S = this.stars, A = S.instanceMatrix.array, s = G.world.sky, T = U.uTime.value; for (const p of this.out) {
      if (p.gone || !p.human.visible || n > 92) continue; p.human.joint(3, v1); if (v1.distanceToSquared(cam.position) > 2000) continue; const o = p.starT = p.starT ?? T, k = smooth(0.15, 0.7, T - o), ph = (p.id || 0) * 1.7;
      for (let i = 0; i < 4; i++) { const a = T * 2.7 + ph + (i / 4) * TAU, r = 0.36 * k; v2.set(v1.x + Math.cos(a) * r, v1.y + 0.3 + Math.sin(a * 2 + i) * 0.035, v1.z + Math.sin(a) * r); q1.setFromAxisAngle(UP, -a * 1.6 + i); m4.compose(v2, q1, v3.setScalar(0.085 * k + 1e-4)); m4.toArray(A, n * 16); n++; } }
    this.out.length = 0; S.count = n; S.visible = n > 0; if (!n) return; S.instanceMatrix.needsUpdate = true; this.starL.value.copy(s.hemi.color).multiplyScalar(s.hemi.intensity * 0.55); this.starL.value.r += s.sun.color.r * s.sun.intensity * 0.16; this.starL.value.g += s.sun.color.g * s.sun.intensity * 0.16; this.starL.value.b += s.sun.color.b * s.sun.intensity * 0.16;
  }
  /** Ask for a beacon this frame. */
  beacon(x, y, z, r, col = [1.5, 0.75, 0.12], h = 2.6) { this.want.push([x, y, z, r, col, h]); }
  drawBeacons(cam) { this.beacons.forEach((b, i) => { const w = this.want[i]; b.visible = !!w; if (!w) return; const [x, y, z, r, col, h] = w, d = Math.hypot(x - cam.position.x, z - cam.position.z), far = smooth(50, 260, d); b.position.set(x, y, z); b.userData.c.scale.set(r * (1 - far * 0.55), h + far * 34, r * (1 - far * 0.55)); b.userData.r.scale.setScalar(r * 1.18); for (const m of [b.userData.c, b.userData.r]) { m.material.uniforms.uCol.value.setRGB(...col); m.material.uniforms.uA.value = (m === b.userData.c ? 0.5 + far * 0.5 : 0.9) * smooth(0.5, 3.5, d + 1); } }); this.want.length = 0; }

  /* ---------------------------------------------------------------- lights */

  light(x, y, z, r, cr, cg, cb, life) { this.lights.push({ x, y, z, r, cr, cg, cb, t: life, life }); }
  /** A light that lasts for this frame only. */
  frameLight(x, y, z, r, cr, cg, cb) { this.frame.push({ x, y, z, r, cr, cg, cb, t: 1, life: 1 }); }
  drawLights(dt, cam) {
    for (let i = this.lights.length - 1; i >= 0; i--) if ((this.lights[i].t -= dt) <= 0) this.lights.splice(i, 1); const c = cam.position, L = [...this.lights, ...this.frame]; for (const l of L) l.s = ((l.cr + l.cg + l.cb) * (l.t / l.life)) / (1 + ((l.x - c.x) ** 2 + (l.y - c.y) ** 2 + (l.z - c.z) ** 2) * 0.002); L.sort((a, b) => b.s - a.s); const n = Math.min(8, L.length);
    for (let i = 0; i < n; i++) { const l = L[i], k = l.t / l.life; U.uPtP.value[i].set(l.x, l.y, l.z, l.r); U.uPtC.value[i].set(l.cr * k, l.cg * k, l.cb * k); } U.uPtN.value = n; this.frame.length = 0;
  }

  /* ---------------------------------------------------------------- frame */

  /** Continuous effects that hang off vehicles. */
  vehicles(dt) {
    for (const v of G.fleet.list) {
      if (v.camD > 150) continue; this.skids(v, dt); const hp = v.hp / v.spec.hp, L = v.spec.half[2];
      if (!v.dead && hp < 0.42 && v.spec.wr && Math.random() < dt * (hp < 0.2 ? 26 : 11)) { v.toWorld(rand(-0.3, 0.3), v.spec.half[1] * 1.3, L * 0.72, v1); this.smoke(v1.x, v1.y, v1.z, { vx: v.v.x * 0.5, vz: v.v.z * 0.5, a: 0.34, g: hp < 0.2 ? 0.1 : 0.62, s0: 0.3, s1: 1.7, life: rand(0.7, 1.4) }); }
      if (v.fire > 0) { for (let i = 0; i < 2; i++) if (Math.random() < dt * 48) { v.toWorld(rand(-0.6, 0.6), v.spec.half[1] * 1.15, L * rand(0.35, 0.95), v1); this.fire(v1.x, v1.y, v1.z, 0.75, v.v.x, v.v.z); } v.toWorld(0, 1.4, L * 0.6, v1); this.frameLight(v1.x, v1.y, v1.z, 13, 4.5 + Math.random() * 1.5, 1.9 + Math.random() * 0.6, 0.4); }
      if (v.dead) { v.wreckT = (v.wreckT || 0) + dt; if (v.wreckT < 16 && v.drowned < 1) { if (Math.random() < dt * 30 * (1 - v.wreckT / 18)) { v.toWorld(rand(-0.7, 0.7), v.spec.half[1], rand(-L, L) * 0.7, v1); this.fire(v1.x, v1.y, v1.z, 0.95, v.v.x, v.v.z); } if (v.wreckT < 12) this.frameLight(v.x, v.p.y + 1, v.z, 12, 3.6 + Math.random(), 1.5, 0.3); } else if (v.wreckT < 30 && Math.random() < dt * 5) this.smoke(v.x + rand(-0.6, 0.6), v.p.y + 0.6, v.z + rand(-0.6, 0.6), { a: 0.35, g: 0.1, s0: 0.7, s1: 3, life: 2.4 }); }
      if (v.siren && !v.dead && v.camD < 90) { const T = v.sirenT, bl = Math.floor(T * 0.5 * 2) % 2, on = (T * 3) % 1 > 0.45; if (on) this.frameLight(v.x, v.y + v.spec.half[1] * 2 + 0.7, v.z, 15, bl ? 0.1 : 1.9, 0.14, bl ? 2.5 : 0.1); }
      if (v.surf.kind !== 'road' && v.onGround && v.speed > 5 && Math.random() < dt * v.speed * 0.9) { const w = v.wheels[2 + (Math.random() < 0.5 ? 0 : 1)]; if (w?.on) this.tyre(w.cx, w.cy, w.cz, clamp(v.speed / 18) * 0.9, v.v.x, v.v.z, true); }
      if (U.uWet.value > 0.3 && v.onGround && v.speed > 9 && v.surf.kind === 'road' && Math.random() < dt * v.speed * 1.1) { const w = v.wheels[2 + (Math.random() < 0.5 ? 0 : 1)]; if (w?.on) this.add({ x: w.cx, y: w.cy + 0.1, z: w.cz, vx: v.v.x * 0.35 + rand(-0.6, 0.6), vy: rand(0.6, 1.6), vz: v.v.z * 0.35 + rand(-0.6, 0.6), life: 0.55, s0: 0.3, s1: 1.7, type: SPRAY, r: 0.75, g: 0.8, b: 0.85, a: 0.3 * U.uWet.value, grav: 3, drag: 1.5 }); }
      this.crafts(v, dt, L);
      if ((v.kind === 'boat' || v.kind === 'hover' || v.spec.floats) && v.afloat && v.speed > 2.5) { const k = clamp(v.speed / 18), wl = waveAt(v.x, v.z), W = v.spec.half[0] * (v.spec.floats ? 1.7 : 0.7), n = v.driver?.isPlayer && v.speed > 14 ? 2 : 1; if (v.spec.plume && v.speed > 13) for (let i = 0; i < 2; i++) if (Math.random() < dt * 70) { v.toWorld(rand(-0.4, 0.4), 0, -L - 0.5, v1); this.add({ x: v1.x, y: wl + 0.1, z: v1.z, vx: v.v.x * 0.45 + rand(-0.7, 0.7), vy: rand(4.5, 8.5) * clamp(v.speed / 32, 0.5, 1), vz: v.v.z * 0.45 + rand(-0.7, 0.7), life: rand(0.8, 1.3), s0: 0.4, s1: 2.1, type: SPRAY, a: 0.7, grav: 9, drag: 0.7 }); }
        for (let i = 0; i < n; i++) if (Math.random() < dt * 60 * k + 0.1) { v.toWorld(rand(-W, W), 0, -L - 0.2, v1); this.add({ x: v1.x, y: wl + 0.05, z: v1.z, vx: -v.Z.x * 2 + rand(-1, 1), vy: rand(0.6, 2.8) * k, vz: -v.Z.z * 2 + rand(-1, 1), life: rand(0.6, 1.3), s0: 0.5, s1: 2.6 * k + 0.6, type: SPRAY, a: 0.6, grav: 4 }); const s = Math.random() < 0.5 ? 1 : -1; v.toWorld(s * (W + 0.1), 0, L * 0.45, v1); this.add({ x: v1.x, y: wl + 0.1, z: v1.z, vx: v.X.x * s * 2.6 + v.v.x * 0.4, vy: rand(0.8, 2.6) * k, vz: v.X.z * s * 2.6 + v.v.z * 0.4, life: 0.7, s0: 0.3, s1: 1.7, type: SPRAY, a: 0.55 * k, grav: 6 }); } }
      if (v.kind === 'heli' && v.rotor > 0.6) { const f = floorAt(v.x, v.z, v.y, 0), wl = heightAt(v.x, v.z) < 0 ? waveAt(v.x, v.z) : -99, gy = Math.max(f, wl), h = v.y - gy; if (h < 9 && Math.random() < dt * 40) { const a = Math.random() * TAU, r = rand(2, 5); this.add({ x: v.x + Math.cos(a) * r, y: gy + 0.2, z: v.z + Math.sin(a) * r, vx: Math.cos(a) * 9, vy: rand(0.2, 1.4), vz: Math.sin(a) * 9, life: 0.9, s0: 0.6, s1: 3, type: wl > f ? SPRAY : SMOKE, r: wl > f ? 0.9 : 0.45, g: wl > f ? 0.95 : 0.41, b: wl > f ? 1 : 0.36, a: 0.24 * (1 - h / 9), drag: 2 }); } }
    }
  }
  /** Jet flames, burners, air cushions and coloured smoke. */
  crafts(v, dt, L) {
    const s = v.spec; if (v.dead) return;
    if (s.jet && v.pw > 0.2) { const k = v.pw * (0.35 + 0.65 * Math.max(0, v.throttle)); v.toWorld(0, 1.26, -L - 0.5, v1); this.frameLight(v1.x, v1.y, v1.z, 7 * k, 3.4 * k, 1.5 * k, 0.4 * k); for (let i = 0; i < 2; i++) this.add({ x: v1.x, y: v1.y, z: v1.z, vx: v.v.x - v.Z.x * 26 * k, vy: v.v.y - v.Z.y * 26 * k, vz: v.v.z - v.Z.z * 26 * k, life: 0.07, s0: 0.62, s1: 0.12, type: GLOW, r: i ? 0.7 : 4.2 * k, g: i ? 1.1 * k : 1.7 * k, b: i ? 3 * k : 0.35, in: 0, drag: 0 }); }
    if (v.burn > 0.04) { v.toWorld(0, 3.1, 0, v1); this.frameLight(v1.x, v1.y + 2.2, v1.z, 15, 5.2 * v.burn, 2.5 * v.burn, 0.6 * v.burn); if (Math.random() < dt * 60) for (const x of [0.18, -0.18]) { v.toWorld(x, 3.0, 0, v1); this.add({ x: v1.x, y: v1.y, z: v1.z, vx: v.v.x, vy: v.v.y + rand(6, 9), vz: v.v.z, life: 0.26, s0: 0.3, s1: 0.75, type: FIRE, drag: 1, in: 0.02 }); } }
    if (v.kind === 'hover' && v.pw > 0.4 && Math.random() < dt * 34) { const a = Math.random() * TAU, sea = v.afloat, x = v.x + v.X.x * Math.cos(a) * s.half[0] + v.Z.x * Math.sin(a) * L, z = v.z + v.X.z * Math.cos(a) * s.half[0] + v.Z.z * Math.sin(a) * L, soft = sea || v.y < 4.1 || heightAt(x, z) > 6; if (soft) this.add({ x, y: v.y + 0.02, z, vx: (x - v.x) * 1.5 + v.v.x * 0.5, vy: rand(0.4, 1.3), vz: (z - v.z) * 1.5 + v.v.z * 0.5, life: 0.8, s0: 0.35, s1: 1.8, type: sea ? SPRAY : SMOKE, r: sea ? 0.9 : 0.4, g: sea ? 0.96 : 0.36, b: sea ? 1 : 0.31, a: 0.3, drag: 1.8, grav: sea ? 3 : 0 }); }
    if (v.smoke && v.pw > 0.4) { // a long bright ribbon behind the aeroplane
      v.smT = (v.smT || 0) + v.speed * dt; const hue = (G.time * 0.16) % 1, c = (o) => 0.18 + 0.82 * clamp(Math.abs(((hue + o) % 1) * 6 - 3) - 1); while (v.smT > 2.2) { v.smT -= 2.2; v.toWorld(rand(-0.1, 0.1), 0.9, -L - 0.4, v1); v1.addScaledVector(v.Z, -v.smT); this.add({ x: v1.x, y: v1.y, z: v1.z, vx: v.v.x * 0.03, vy: 0.1, vz: v.v.z * 0.03, life: rand(4.5, 6), s0: 0.9, s1: 4.2, r: c(0), g: c(0.667), b: c(0.333), a: 0.62, drag: 0.8, in: 0.03, fadeP: 1.3 }); } }
    if (v.kind === 'plane' && !v.onGround && v.speed > 22 && Math.abs(v.steer) > 0.6 && !v.smoke) for (const x of [s.span - 0.1, 0.1 - s.span]) { v.toWorld(x, s.jet ? 1.1 : s.floats ? 3.1 : 2.45, s.jet ? -2 : 0.2, v1); this.add({ x: v1.x, y: v1.y, z: v1.z, life: 0.75, s0: 0.12, s1: 0.5, r: 0.95, g: 0.97, b: 1, a: 0.3, drag: 1, in: 0.02, vr: 0 }); }
  }
  update(dt, cam) {
    for (let i = this.emit.length - 1; i >= 0; i--) { const e = this.emit[i]; if ((e.t -= dt) <= 0) { this.emit.splice(i, 1); continue; } if (Math.hypot(e.x - cam.position.x, e.z - cam.position.z) > 170) continue; if (e.kind === 'water') { const k = Math.min(1, e.t / 2); for (let j = 0; j < 3; j++) this.add({ x: e.x + rand(-0.1, 0.1), y: e.y + 0.2, z: e.z + rand(-0.1, 0.1), vx: rand(-1, 1), vy: rand(9, 13) * k, vz: rand(-1, 1), life: rand(0.9, 1.7), s0: 0.35, s1: 1.9, type: SPRAY, a: 0.55, grav: 12, drag: 0.35, floor: e.y }); } else { if ((e.next -= dt) < 0) { e.next = 0.05; this.fire(e.x, e.y + 0.2, e.z, e.k * Math.min(1, e.t)); } this.frameLight(e.x, e.y + 0.8, e.z, 8, 2.4 * e.k, 1, 0.2); } }
    this.vehicles(dt); this.stepLoose(dt); const P = this.P; for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; p.t += dt; if (p.t >= p.life) { this.pool.push(p); P[i] = P[P.length - 1]; P.pop(); continue; } const d = Math.exp(-p.drag * dt); p.vx *= d; p.vz *= d; p.vy = p.vy * d - p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.vr * dt; if (p.bounce && p.vy < 0) { const f = heightAt(p.x, p.z); if (p.y < f + 0.02) { p.y = f + 0.02; p.vy *= -p.bounce; p.vx *= 0.7; p.vz *= 0.7; } } else if (p.floor !== undefined && p.y < p.floor + 0.02 && p.vy < 0) { p.y = p.floor + 0.02; p.vx *= 0.8; p.vz *= 0.8; p.vr *= 0.8; p.vy = 0; } }
    // light the smoke with the current sky
    const s = G.world.sky, d = 1 - s.night; this.u.uAmb.value.copy(s.hemi.color).multiplyScalar(s.hemi.intensity * 0.72); this.u.uSunL.value.copy(s.sun.color).multiplyScalar(s.sun.intensity * 0.36 * lerp(0.4, 1, d)); this.u.uSunV.value.copy(s.keyDir).transformDirection(cam.matrixWorldInverse); this.u.uRes.value.set(G.post.rt.width, G.post.rt.height);
    const c = cam.position; for (const p of P) p.d = (p.x - c.x) ** 2 + (p.y - c.y) ** 2 + (p.z - c.z) ** 2; P.sort((a, b) => b.d - a.d); const { aP, aV, aC, aM } = this.at; let n = 0; for (const p of P) {
      const k = p.t / p.life, i = n * 4, size = lerp(p.s0, p.s1, p.type === SMOKE || p.type === FIRE || p.type === RING ? 1 - (1 - k) * (1 - k) : k), al = p.a * Math.min(1, p.in ? p.t / (p.in * p.life) : 1) * Math.pow(1 - k, p.fadeP); aP.array[i] = p.x; aP.array[i + 1] = p.y; aP.array[i + 2] = p.z; aP.array[i + 3] = size * (p.type === STREAK ? 2 : 1); aV.array[i] = p.vx * p.str; aV.array[i + 1] = p.vy * p.str; aV.array[i + 2] = p.vz * p.str; aV.array[i + 3] = p.type; aC.array[i] = p.r; aC.array[i + 1] = p.g; aC.array[i + 2] = p.b; aC.array[i + 3] = al; aM.array[i] = p.rot; aM.array[i + 1] = p.seed; aM.array[i + 2] = k; aM.array[i + 3] = p.type === FIRE ? 0.55 : 1; n++; }
    for (const k in this.at) { const A = this.at[k]; A.clearUpdateRanges(); A.addUpdateRange(0, n * 4); A.needsUpdate = n > 0; } this.mesh.geometry.instanceCount = n; this.mesh.visible = n > 0;
    const N = this.mk; if (N.lo !== undefined) { const wrap = N.hi - N.lo > N.n / 2; for (const [A, w] of [[N.pos, 12], [N.dat, 16]]) { A.clearUpdateRanges(); if (!wrap) A.addUpdateRange(N.lo * w, (N.hi - N.lo + 1) * w); A.needsUpdate = true; } N.lo = N.hi = undefined; }
    this.drawBlobs(cam); this.drawBeacons(cam); this.drawStars(cam); this.drawLights(dt, cam); this.wet(dt, cam);
  }
  wet(dt, cam) {
    const k = U.uRain.value; this.rain.visible = k > 0.03; if (!this.rain.visible) return; const c = cam.position; if ((this.coverT = (this.coverT || 0) - dt) < 0) { this.coverT = 0.25; this.roof = !!castRay(c.x, c.y, c.z, 0.05, 1, 0.03, 45, true); } this.cover = damp(this.cover, this.roof ? 1 : 0, 5, dt); const u = this.rainU; u.uVel.value.copy(c).sub(u.uCam.value).divideScalar(Math.max(dt, 0.004)).multiplyScalar(0.75); if (u.uVel.value.length() > 80) u.uVel.value.set(0, 0, 0); u.uCam.value.copy(c); u.uK.value = k * 0.34 * (1 - this.cover); const s = G.world.sky; u.uCol.value.copy(s.hemi.color).multiplyScalar(0.35 + s.hemi.intensity * 0.5).addScalar(0.12);
    if (this.cover < 0.5) for (let i = 0; i < 5 * k; i++) { const a = Math.random() * TAU, r = 2 + Math.random() * 14, x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r, y = floorAt(x, z, c.y + 8, 8); this.add({ x, y: y + 0.04, z, vy: 1.3, life: 0.16, s0: 0.05, s1: 0.24, type: SPRAY, a: 0.55, grav: 8 }); }
  }
}
void props; void q2; void ONE; void FLAKE; void heightAt; void smooth;
