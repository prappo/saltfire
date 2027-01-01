import * as THREE from 'three';
import { U } from './materials.js';

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';

const DOWN = /* glsl */`
varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uPx; uniform float uFirst;
vec3 s( vec2 o ) { return min( max( texture2D( tMap, vUv + o * uPx ).rgb, vec3( 0.0 ) ), vec3( 40.0 ) ); } // max first: it also swallows a stray NaN
vec3 pre( vec3 c ) { float l = max( c.r, max( c.g, c.b ) ); float k = clamp( l - 0.72, 0.0, 0.6 ); k = k * k / 1.2; return c * max( k, l - 1.02 ) / max( l, 1e-4 ); }
float w( vec3 c ) { return 1.0 / ( 1.0 + max( c.r, max( c.g, c.b ) ) ); }
void main() {
  vec3 a = s( vec2( -2, 2 ) ), b = s( vec2( 0, 2 ) ), c = s( vec2( 2, 2 ) ), d = s( vec2( -2, 0 ) ), e = s( vec2( 0 ) ), f = s( vec2( 2, 0 ) );
  vec3 g = s( vec2( -2, -2 ) ), h = s( vec2( 0, -2 ) ), i = s( vec2( 2, -2 ) ), j = s( vec2( -1, 1 ) ), k = s( vec2( 1, 1 ) ), l = s( vec2( -1, -1 ) ), m = s( vec2( 1, -1 ) );
  if ( uFirst > 0.5 ) { // average by luminance so single bright pixels do not flicker
    vec3 q0 = ( a + b + d + e ) * 0.25, q1 = ( b + c + e + f ) * 0.25, q2 = ( d + e + g + h ) * 0.25, q3 = ( e + f + h + i ) * 0.25, q4 = ( j + k + l + m ) * 0.25;
    float w0 = w( q0 ) * 0.125, w1 = w( q1 ) * 0.125, w2 = w( q2 ) * 0.125, w3 = w( q3 ) * 0.125, w4 = w( q4 ) * 0.5;
    gl_FragColor = vec4( pre( ( q0 * w0 + q1 * w1 + q2 * w2 + q3 * w3 + q4 * w4 ) / ( w0 + w1 + w2 + w3 + w4 ) ), 1.0 );
  } else gl_FragColor = vec4( e * 0.125 + ( a + c + g + i ) * 0.03125 + ( b + d + f + h ) * 0.0625 + ( j + k + l + m ) * 0.125, 1.0 );
}`;
const UP = /* glsl */`
varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uPx; uniform float uK;
void main() {
  vec3 c = texture2D( tMap, vUv ).rgb * 4.0;
  c += ( texture2D( tMap, vUv + vec2( uPx.x, 0 ) ).rgb + texture2D( tMap, vUv - vec2( uPx.x, 0 ) ).rgb + texture2D( tMap, vUv + vec2( 0, uPx.y ) ).rgb + texture2D( tMap, vUv - vec2( 0, uPx.y ) ).rgb ) * 2.0;
  c += texture2D( tMap, vUv + uPx ).rgb + texture2D( tMap, vUv - uPx ).rgb + texture2D( tMap, vUv + vec2( uPx.x, -uPx.y ) ).rgb + texture2D( tMap, vUv + vec2( -uPx.x, uPx.y ) ).rgb;
  gl_FragColor = vec4( c / 16.0 * uK, 1.0 );
}`;
const FINAL = /* glsl */`
varying vec2 vUv; uniform sampler2D tMap, tBloom; uniform float uExp, uBloom, uTime, uHurt, uGrey, uSpeed, uUnder, uNightK, uSharp; uniform vec2 uRes;
vec3 tone( vec3 x ) { // filmic curve fitted to keep saturated neon and sunset hues
  mat3 a = mat3( 0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777 ), b = mat3( 1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602 );
  x = a * x; x = ( x * ( x + 0.0245786 ) - 0.000090537 ) / ( x * ( 0.983729 * x + 0.4329510 ) + 0.238081 ); return clamp( b * x, 0.0, 1.0 );
}
void main() {
  vec2 uv = vUv, d = uv - 0.5; float r2 = dot( d, d );
  if ( uUnder > 0.5 ) uv += vec2( sin( uv.y * 22.0 + uTime * 2.2 ), cos( uv.x * 18.0 + uTime * 1.9 ) ) * 0.0022;
  vec3 c = max( texture2D( tMap, uv ).rgb, vec3( 0.0 ) );
  if ( uSharp > 0.01 ) { // crisp up a picture that was drawn smaller than the screen
    vec2 p = 1.0 / uRes; vec3 n = texture2D( tMap, uv + vec2( p.x, 0 ) ).rgb, s = texture2D( tMap, uv - vec2( p.x, 0 ) ).rgb, e = texture2D( tMap, uv + vec2( 0, p.y ) ).rgb, w = texture2D( tMap, uv - vec2( 0, p.y ) ).rgb;
    c = clamp( c + ( c * 4.0 - n - s - e - w ) * 0.16 * uSharp, min( c, min( min( n, s ), min( e, w ) ) ), max( c, max( max( n, s ), max( e, w ) ) ) );
  }
  if ( uSpeed > 0.01 ) { // radial smear towards the edges at speed
    float k = uSpeed * smoothstep( 0.05, 0.4, r2 ) * 0.055;
    c = c * 0.28 + 0.24 * texture2D( tMap, uv - d * k * 0.5 ).rgb + 0.24 * texture2D( tMap, uv - d * k ).rgb + 0.24 * texture2D( tMap, uv - d * k * 1.6 ).rgb;
  }
  #ifndef LITE
  float ca = 0.0011 * r2 * 4.0; c.r = mix( c.r, texture2D( tMap, uv + d * ca ).r, 0.7 ); c.b = mix( c.b, texture2D( tMap, uv - d * ca ).b, 0.7 );
  #endif
  c += texture2D( tBloom, uv ).rgb * uBloom;
  if ( uUnder > 0.5 ) c = mix( c, vec3( 0.01, 0.10, 0.13 ), 0.55 );
  c = tone( c * uExp * 0.92 );
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  c = mix( vec3( l ), c, 1.13 - uGrey );
  // cool shadows against warm highlights
  c = mix( c * vec3( 0.955, 0.995, 1.06 ), c * vec3( 1.035, 1.005, 0.955 ), smoothstep( 0.08, 0.62, l ) );
  c = mix( c, c * c * ( 3.0 - 2.0 * c ), 0.22 );
  c *= 1.0 - smoothstep( 0.16, 0.62, r2 ) * 0.42;
  c = mix( c, vec3( 0.55, 0.03, 0.02 ), uHurt * smoothstep( 0.1, 0.5, r2 ) * 0.75 );
  c = mix( c * 12.92, 1.055 * pow( max( c, vec3( 0.0 ) ), vec3( 0.41666 ) ) - 0.055, step( 0.0031308, c ) );
  float n = fract( sin( dot( gl_FragCoord.xy + fract( uTime ) * 61.0, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
  gl_FragColor = vec4( c + ( n - 0.5 ) * 0.016, 1.0 );
}`;

const HIST = /* glsl */`
varying vec2 vUv; uniform sampler2D tMap, tDepth; uniform vec2 uNF;
void main() { float z = texture2D( tDepth, vUv ).r * 2.0 - 1.0; gl_FragColor = vec4( texture2D( tMap, vUv ).rgb, 2.0 * uNF.x * uNF.y / ( uNF.y + uNF.x - z * ( uNF.y - uNF.x ) ) ); }`;

/** HDR scene target, progressive bloom and a single grading pass to the screen. */
export class Post {
  constructor(renderer) {
    this.r = renderer; this.levels = 6;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.quad = new THREE.Mesh(g); this.quad.frustumCulled = false; this.sc = new THREE.Scene(); this.sc.add(this.quad);
    const mk = (f, u, o) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: f, uniforms: u, depthTest: false, depthWrite: false, toneMapped: false, ...o });
    this.down = mk(DOWN, { tMap: { value: null }, uPx: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
    this.up = mk(UP, { tMap: { value: null }, uPx: { value: new THREE.Vector2() }, uK: { value: 1 } }, { blending: THREE.AdditiveBlending, transparent: true });
    this.final = mk(FINAL, { tMap: { value: null }, tBloom: { value: null }, uExp: { value: 1 }, uBloom: { value: 0.5 }, uTime: { value: 0 }, uHurt: { value: 0 }, uGrey: { value: 0 }, uSpeed: { value: 0 }, uUnder: { value: 0 }, uNightK: { value: 0 }, uSharp: { value: 0 }, uRes: { value: new THREE.Vector2() } });
    this.histM = mk(HIST, { tMap: { value: null }, tDepth: { value: null }, uNF: { value: new THREE.Vector2() } }); this.reflect = true;
    this.u = this.final.uniforms; this.mips = []; this.samples = 4;
    // bright colours in four bytes a dot rather than eight: half the memory, and half the data to move for every frame
    this.hdr = renderer.extensions.has('EXT_color_buffer_float') ? { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat } : { type: THREE.HalfFloatType };
  }
  /** The light way keeps no depth for mirror images, and lets the glow start from a quarter of the size. */
  set lite(on) { if (on === this.light) return; this.light = on; this.levels = on ? 4 : 6; this.final.defines = on ? { LITE: 1 } : {}; this.final.needsUpdate = true; }
  setSize(w, h, samples = this.samples) {
    w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h)); this.samples = samples;
    this.rt?.dispose(); this.mips.forEach((m) => m.dispose()); this.mips = [];
    this.rt = new THREE.WebGLRenderTarget(w, h, { ...this.hdr, samples, depthBuffer: true, stencilBuffer: false });
    this.hist?.dispose(); if (!this.light) this.rt.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.hist = new THREE.WebGLRenderTarget(this.light ? 2 : Math.max(2, w >> 1), this.light ? 2 : Math.max(2, h >> 1), { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); U.uPrev.value = this.hist.texture; this.warm = 0;
    let mw = this.light ? w >> 1 : w, mh = this.light ? h >> 1 : h;
    for (let i = 0; i < this.levels; i++) { mw = Math.max(2, mw >> 1); mh = Math.max(2, mh >> 1); this.mips.push(new THREE.WebGLRenderTarget(mw, mh, { ...this.hdr, depthBuffer: false })); }
    this.u.uRes.value.set(w, h);
  }
  pass(mat, target, clear = true) { this.quad.material = mat; this.r.setRenderTarget(target); const a = this.r.autoClear; this.r.autoClear = clear; this.r.render(this.sc, this.cam); this.r.autoClear = a; }
  render(scene, camera) {
    const r = this.r, sm = r.shadowMap.autoUpdate;
    U.uSSR.value = this.reflect && this.warm > 1 ? 1 : 0;
    r.setRenderTarget(this.rt); r.render(scene, camera);
    r.shadowMap.autoUpdate = false;
    if (this.reflect) { this.histM.uniforms.tMap.value = this.rt.texture; this.histM.uniforms.tDepth.value = this.rt.depthTexture; this.histM.uniforms.uNF.value.set(camera.near, camera.far); this.pass(this.histM, this.hist); U.uPVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); this.warm++; }
    let src = this.rt;
    for (let i = 0; i < this.levels; i++) { this.down.uniforms.tMap.value = src.texture; this.down.uniforms.uPx.value.set(1 / src.width, 1 / src.height); this.down.uniforms.uFirst.value = i === 0 ? 1 : 0; this.pass(this.down, this.mips[i]); src = this.mips[i]; }
    for (let i = this.levels - 1; i > 0; i--) { const s = this.mips[i]; this.up.uniforms.tMap.value = s.texture; this.up.uniforms.uPx.value.set(1 / s.width, 1 / s.height); this.up.uniforms.uK.value = 0.85; this.pass(this.up, this.mips[i - 1], false); }
    this.u.tMap.value = this.rt.texture; this.u.tBloom.value = this.mips[0].texture; this.pass(this.final, null);
    r.shadowMap.autoUpdate = sm;
  }
}
