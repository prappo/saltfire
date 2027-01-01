import * as THREE from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { SunLightShadow } from 'three/addons/lights/SunLightShadow.js';
import { U, Lite } from './materials.js';
import { shadeMap } from './shade.js';
import { G } from '../core/ctx.js';
import { lerp, clamp, smooth, damp, Geo } from '../core/util.js';
import { VOLCANO } from '../world/layout.js';

/* ----------------------------------------------------------------- shared GLSL */

export const S = {
  uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() },
  uDisc: { value: new THREE.Color() }, uMoon: { value: new THREE.Vector3() }, uStars: { value: 0 },
  uCloud: { value: 0.42 }, uCLit: { value: new THREE.Color() }, uCDark: { value: new THREE.Color() }, uAshSky: { value: 0 },
};
export const SKY_GLSL = /* glsl */`
uniform vec3 uZen, uHor, uGlow;
vec3 skyBase( vec3 d ) {
  float h = max( d.y, 0.0 );
  vec3 c = mix( uHor, uZen, pow( smoothstep( 0.0, 0.85, h ), 0.55 ) );
  float s = max( dot( d, uSun ), 0.0 );
  c += uGlow * ( pow( s, 5.0 ) * 0.32 + pow( s, 40.0 ) * 0.55 ) * ( 1.0 - 0.5 * h );
  return c;
}`;

const SKY_FRAG = /* glsl */`
varying vec3 vD;
uniform vec3 uSun, uDisc, uMoon, uCLit, uCDark; uniform float uTime, uStars, uCloud, uAshSky; uniform sampler2D uNoise;
${SKY_GLSL}
float h21( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
float dens( vec2 uv ) {
  return texture2D( uNoise, uv ).r * 0.56 + texture2D( uNoise, uv * 2.3 + 0.31 ).r * 0.28 + texture2D( uNoise, uv * 5.7 - 0.2 ).a * 0.16;
}
void main() {
  vec3 d = normalize( vD );
  vec3 c = skyBase( d );
  if ( d.y < 0.0 ) c = mix( uHor, uHor * 0.55, smoothstep( 0.0, -0.3, d.y ) );
  // stars, twinkling
  if ( uStars > 0.01 && d.y > 0.0 ) {
    vec2 g = vec2( atan( d.x, d.z ) * 60.0, d.y * 95.0 ), id = floor( g ); float r = h21( id );
    vec2 o = fract( g ) - 0.5 - ( vec2( h21( id + 3.1 ), h21( id + 7.7 ) ) - 0.5 ) * 0.7;
    c += step( 0.93, r ) * smoothstep( 0.09, 0.0, length( o ) ) * ( 0.6 + 0.5 * sin( uTime * 2.5 + r * 90.0 ) ) * uStars * vec3( 0.8, 0.9, 1.1 ) * smoothstep( 0.0, 0.25, d.y );
  }
  float sd = dot( d, uSun );
  c += uDisc * smoothstep( 0.99955, 0.99985, sd );
  float md = dot( d, uMoon ); vec3 moon = vec3( 1.5, 1.6, 1.8 ) * smoothstep( 0.99935, 0.99955, md );
  moon *= 0.7 + 0.3 * texture2D( uNoise, d.xy * 7.0 ).r; c += ( moon + vec3( 0.1, 0.13, 0.2 ) * pow( max( md, 0.0 ), 180.0 ) ) * uStars;
  if ( d.y > 0.015 ) {
    vec2 uv = d.xz / ( d.y + 0.16 ) * 0.115 + uTime * 0.00055; float n = dens( uv );
    float cv = smoothstep( 1.0 - uCloud, 1.0 - uCloud + 0.26, n + 0.16 );
    vec2 to = uSun.xz / ( abs( uSun.y ) + 0.45 ) * 0.022; float lit = clamp( 0.55 + ( n - dens( uv + to ) ) * 3.4, 0.0, 1.0 );
    vec3 cc = mix( uCDark, uCLit, lit ) + uGlow * pow( max( sd, 0.0 ), 12.0 ) * ( 1.0 - cv ) * 1.2;
    c = mix( c, cc, cv * smoothstep( 0.015, 0.2, d.y ) * 0.92 );
  }
  // eruption: smoke banner drifting from the summit
  if ( uAshSky > 0.0 ) { float n = texture2D( uNoise, d.xz / ( abs( d.y ) + 0.25 ) * 0.16 + uTime * 0.0016 ).r; c = mix( c, vec3( 0.05, 0.03, 0.03 ) + vec3( 0.55, 0.1, 0.02 ) * smoothstep( 0.5, 0.9, n ) * ( 1.0 - d.y ), uAshSky * smoothstep( 0.15, 0.6, n + 0.35 ) * 0.88 ); }
  gl_FragColor = vec4( c, 1.0 );
}`;

/* ----------------------------------------------------------------- time of day */

const hex = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
// hour, zenith, horizon, sun glow, key light colour, key intensity, ambient sky, ambient ground, ambient level, fog density, exposure
const KEYS = [
  [0, '#070d22', '#121f3d', '#000000', '#8fb0ff', 0.85, '#3c5690', '#141420', 0.62, 1.0, 1.25],
  [4.8, '#0a1330', '#26305a', '#1a1020', '#8fb0ff', 0.6, '#3c5690', '#141420', 0.6, 1.3, 1.25],
  [5.9, '#294a86', '#d88a78', '#ff7a4a', '#ff9e6e', 0.5, '#7d8fc0', '#2c2630', 0.7, 1.7, 1.15],
  [7.0, '#3a78bd', '#f2c39a', '#ffb070', '#ffc58e', 2.8, '#9fbbe0', '#4a4238', 0.75, 1.5, 1.0],
  [9.0, '#2a78c8', '#b4d9ea', '#ffe2b0', '#fff0d6', 4.3, '#b9d3ec', '#8a7f68', 0.8, 1.0, 0.96],
  [13.0, '#1b6fd0', '#a9d8f2', '#fff0d0', '#fff8ea', 5.0, '#bdd8f0', '#968a70', 0.82, 0.85, 0.92],
  [16.2, '#2670c8', '#bcdcee', '#ffe0a8', '#ffe2b4', 4.8, '#bcd2ea', '#97836a', 0.84, 0.9, 1.0],
  [17.9, '#3a68b0', '#f6bf8a', '#ff9a50', '#ffb877', 3.8, '#aab6dc', '#7d624c', 0.8, 1.2, 1.05],
  [18.9, '#3a4a88', '#ee9a76', '#ff8048', '#ffa06c', 1.6, '#8f93bb', '#4a3a3c', 0.84, 1.4, 1.15],
  [19.7, '#1f2b5e', '#82597e', '#5a2a3c', '#a99cff', 0.3, '#6671a6', '#2a2430', 0.76, 1.35, 1.24],
  [21.0, '#0a1230', '#1b2750', '#0a0510', '#8fb0ff', 0.8, '#3f5894', '#15141f', 0.62, 1.1, 1.25],
  [24, '#070d22', '#121f3d', '#000000', '#8fb0ff', 0.85, '#3c5690', '#141420', 0.62, 1.0, 1.25],
].map((k) => [k[0], hex(k[1]), hex(k[2]), hex(k[3]), hex(k[4]), k[5], hex(k[6]), hex(k[7]), k[8], k[9], k[10]]);

const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
function sample(h) {
  let i = 0; while (i < KEYS.length - 2 && h >= KEYS[i + 1][0]) i++;
  const a = KEYS[i], b = KEYS[i + 1], t = clamp((h - a[0]) / (b[0] - a[0]));
  return a.map((v, k) => (Array.isArray(v) ? mix3(v, b[k], t) : lerp(v, b[k], t)));
}

const _ember = new THREE.Color(1, 0.4, 0.15), _m = new THREE.Matrix4(), _dir = new THREE.Vector3(), _c = new THREE.Vector3(), _o = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
/**
 * Two cascades: a tight one for people and cars, a wide one so whole streets
 * cast shadows. Each is fitted to the bounding sphere of its slice of the view,
 * which keeps its size constant as the camera turns, then snapped to texels.
 */
class StreetShadow extends SunLightShadow {
  constructor() { super(); this.near = 46; this.reach = 430; this.casters = 330; }
  /** The light way stops drawing shadows sooner. */
  lite(on) { this.near = on ? 34 : 46; this.reach = on ? 170 : 430; this.casters = on ? 260 : 330; }
  updateMatrices(light, view) {
    if (!view) return;
    const inset = Math.min(0.25, (Math.ceil(this.radius) + 1) / this.mapSize.x), res = this.mapSize.x * (1 - 2 * inset);
    const ty = Math.tan((view.fov * Math.PI) / 360) / view.zoom, k2 = ty * ty * (1 + view.aspect * view.aspect);
    _dir.setFromMatrixPosition(light.matrixWorld).normalize();
    _m.lookAt(_o.set(0, 0, 0), _c.copy(_dir).negate(), _up);
    const ends = [view.near, this.near, this.reach]; let from = view.near;
    for (let i = 0; i < 2; i++) {
      const n = from, f = ends[i + 1], fade = f - 0.12 * (f - ends[i]);
      const wide = k2 >= (f - n) / (f + n), mid = wide ? f : 0.5 * (f + n) * (1 + k2);
      const r = (wide ? f * Math.sqrt(k2) : 0.5 * Math.sqrt((f - n) ** 2 + 2 * (f * f + n * n) * k2 + (f + n) ** 2 * k2 * k2)) * (1 + 1 / res);
      _c.set(0, 0, -mid).applyMatrix4(view.matrixWorld);
      const inv = _m.clone().transpose(), tx = (2 * r) / res; _c.applyMatrix4(inv);
      _c.x = Math.round(_c.x / tx) * tx; _c.y = Math.round(_c.y / tx) * tx; _c.z += r + this.casters; _c.applyMatrix4(_m);
      const cam = this._cameras[i]; cam.position.copy(_c); cam.quaternion.setFromRotationMatrix(_m);
      cam.left = cam.bottom = -r; cam.right = cam.top = r; cam.near = 0.5; cam.far = 2 * r + this.casters + 60;
      cam.coordinateSystem = this.camera.coordinateSystem; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
      this._viewports[i].set(i + inset, inset, 1 - 2 * inset, 1 - 2 * inset);
      this._cascadeData[i].set(i ? from : -1e10, f, fade, 0);
      this._updateMatrix(cam, this._matrices[i], this._frustums[i], this._viewports[i]);
      if (i) this._matrices[i].elements[14] -= (tx * 3.2) / (cam.far - cam.near);
      from = fade;
    }
  }
}

export class Sky {
  /** How finely shadows are drawn. `anew` makes a fresh map even when the size stays the same. */
  shade(size, anew) {
    const s = this.sun.shadow, e = s.getFrameExtents(); if (s.map && s.mapSize.x === size && !anew) return; s.map?.depthTexture?.dispose(); s.map?.dispose(); s.mapSize.set(size, size); s.map = shadeMap(size * e.x, size * e.y, G.renderer.shadowMap.type === THREE.PCFShadowMap);
  }
  constructor(scene) {
    this.hour = 17.1; this.rate = 1 / 60; // one game minute per real second
    this.weather = 'clear'; this.wetTarget = 0; this.rain = 0; this.cloudT = 0.42; this.nextWeather = 260; this.eruption = 0; this.flash = 0;
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false,
      uniforms: { ...S, uSun: U.uSun, uTime: U.uTime, uNoise: U.uNoise },
      vertexShader: 'varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * vec4( mat3( modelViewMatrix ) * position, 1.0 ); gl_Position = p.xyww; }',
      fragmentShader: SKY_FRAG,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(10, 40, 24), mat);
    this.dome.frustumCulled = false; this.dome.renderOrder = -100; scene.add(this.dome);

    this.sun = new SunLight(0xffffff, 4); this.sun.shadow = new StreetShadow();
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.05; this.sun.shadow.radius = 1.6;
    this.shade(2048); scene.add(this.sun);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1); scene.add(this.hemi);

    // A tiny stand-in world to reflect: the sky plus a ring of dark blocks, so paintwork picks up a skyline.
    this.envScene = new THREE.Scene(); this.envScene.add(new THREE.Mesh(this.dome.geometry, mat));
    const g = new Geo(); for (let i = 0; i < 26; i++) { const a = (i / 26) * Math.PI * 2, h = 4 + ((i * 7) % 5) * 3.4; g.box(Math.sin(a) * 40, -6, Math.cos(a) * 40, 7, h + 6, 5, [1, 1, 1], { yaw: a }); }
    g.box(0, -8, 0, 160, 2, 160, [0.7, 0.7, 0.7]);
    this.envMat = new THREE.MeshBasicMaterial({ vertexColors: true }); this.envScene.add(new THREE.Mesh(g.build(), this.envMat));
    this.lastEnv = -99; this.env = null; this.sunDir = new THREE.Vector3(); this.keyDir = new THREE.Vector3(0, 1, 0); this.flick = 0; this.scene = scene;
  }

  refreshEnv(renderer) {
    this.pmrem ||= new THREE.PMREMGenerator(renderer);
    const old = this.env; this.env = this.pmrem.fromScene(this.envScene, Lite.on ? 0 : 0.01, 0.1, 200);
    this.scene.environment = this.env.texture; if (old) old.dispose(); this.lastEnv = this.hour;
  }

  setWeather(w) {
    this.weather = w; this.wetTarget = w === 'rain' ? 1 : 0; this.cloudT = w === 'rain' ? 0.92 : w === 'cloudy' ? 0.66 : 0.4;
  }
  get night() { return U.uNight.value; }
  get clock() { const h = Math.floor(this.hour), m = Math.floor((this.hour - h) * 60); return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`; }

  update(dt, renderer) {
    if (!this.freeze) this.hour = (this.hour + dt * this.rate) % 24;
    const h = this.hour, k = sample(h);
    // weather drifts by itself unless a mission pins it
    if (!this.lockWeather && (this.nextWeather -= dt) < 0) {
      this.nextWeather = 170 + Math.random() * 260; const r = Math.random(); this.setWeather(r < 0.58 ? 'clear' : r < 0.8 ? 'cloudy' : 'rain');
    }
    this.rain = damp(this.rain, this.wetTarget, 0.25, dt); U.uRain.value = this.rain;
    U.uWet.value = damp(U.uWet.value, this.wetTarget, this.wetTarget > U.uWet.value ? 0.12 : 0.025, dt);
    S.uCloud.value = damp(S.uCloud.value, this.cloudT, 0.2, dt);
    const over = smooth(0.55, 0.92, S.uCloud.value), er = this.eruption; S.uAshSky.value = smooth(0.1, 0.8, er);

    // sun by day, moon by night, each riding a tilted arc
    const isDay = h > 5.7 && h < 19.3, t = isDay ? (h - 5.7) / 13.6 : ((h + 24 - 19.3) % 24) / 10.4, a = t * Math.PI;
    const arc = (v, t2) => v.set(Math.cos(t2 * Math.PI), Math.sin(t2 * Math.PI) * 0.86 + 0.02, 0.32 + 0.24 * Math.sin(t2 * Math.PI)).normalize();
    arc(this.sunDir, t); const edge = smooth(0, 0.07, t) * smooth(1, 0.93, t);
    if (isDay) { U.uSun.value.copy(this.sunDir); S.uMoon.value.set(0, -1, 0); } else { S.uMoon.value.copy(this.sunDir); U.uSun.value.set(-this.sunDir.x, -0.4, this.sunDir.z).normalize(); }
    // after dark an erupting mountain outshines the moon, so the key light comes from the crater
    const dark = 1 - smooth(5.6, 6.9, h) * (1 - smooth(18.3, 19.5, h)), fire = smooth(0.15, 0.75, er) * dark, eye = G.camera?.position; let key = k[5] * edge * lerp(1, 0.16, over) * lerp(1, 0.25, er); this.keyDir.copy(this.sunDir); this.sun.color.setRGB(...k[4]);
    if (fire > 0 && eye) { this.flick += dt; const D = Math.hypot(VOLCANO.x - eye.x, VOLCANO.z - eye.z) || 1, f = this.flick, beat = 0.9 + 0.1 * Math.sin(f * 5.3) * Math.sin(f * 2.1 + 1) + 0.05 * Math.sin(f * 13.7); _c.set((VOLCANO.x - eye.x) / D, clamp(130 / D, 0.4, 1.1), (VOLCANO.z - eye.z) / D).normalize(); this.keyDir.lerp(_c, fire).normalize(); this.sun.color.lerp(_ember, fire); key = lerp(key, lerp(2.7, 1.5, smooth(150, 900, D)) * smooth(0.1, 0.95, er) * beat, fire); }
    this.sun.position.copy(this.keyDir).multiplyScalar(100); this.sun.intensity = key + this.flash * 5;

    const grey = (c, amt, lum = 0.5) => { const l = (c[0] * 0.3 + c[1] * 0.6 + c[2] * 0.1) * lum; return mix3(c, [l * 0.92, l, l * 1.06], amt); };
    const zen = grey(k[1], over * 0.85, 1.5), hor = grey(k[2], over * 0.85, 0.78);
    const red = [0.32, 0.075, 0.03];
    S.uZen.value.setRGB(...mix3(zen, [0.05, 0.03, 0.03], er * 0.85)); S.uHor.value.setRGB(...mix3(hor, red, er * 0.8));
    S.uGlow.value.setRGB(...k[3]).multiplyScalar(1 - over * 0.9);
    const disc = edge * (1 - over) * (isDay ? 60 : 0); S.uDisc.value.setRGB(k[4][0] * disc, k[4][1] * disc * 0.9, k[4][2] * disc * 0.75);
    U.uNight.value = 1 - smooth(5.6, 6.9, h) * (1 - smooth(18.3, 19.5, h)); U.uNight.value = Math.max(U.uNight.value, over * 0.28, er * 0.7);
    S.uStars.value = (1 - smooth(4.6, 5.8, h) * (1 - smooth(19.3, 20.8, h))) * (1 - over);
    const day = 1 - U.uNight.value;
    S.uCLit.value.setRGB(...mix3(mix3(k[2], k[4], 0.6), [1, 1, 1], 0.25 * day)).multiplyScalar(lerp(0.1, 1.12, clamp(k[5] / 3)) * lerp(1, 0.42, over));
    S.uCDark.value.setRGB(...mix3(k[1], k[2], 0.45)).multiplyScalar(lerp(0.8, 0.42, over));
    this.hemi.color.setRGB(...mix3(grey(k[6], 0.38, 1), [0.34, 0.17, 0.15], fire * 0.55)); this.hemi.groundColor.setRGB(...mix3(k[7], [0.2, 0.06, 0.025], fire * 0.6)); this.hemi.intensity = k[8] * lerp(2.4, 2.6, day) * (1 + 0.65 * fire);
    this.scene.environmentIntensity = lerp(0.7, 1.15, day);
    U.uLampK.value = 1.55 * smooth(0.35, 0.9, U.uNight.value);
    U.uFogC.value.setRGB(...mix3(mix3(hor, zen, 0.16), [0.12, 0.05, 0.035], er * 0.7)); U.uFogS.value.copy(U.uFogC.value).lerp(S.uGlow.value, 0.5 * (1 - over));
    U.uFogP.value.set(0.00048 * k[9] * (1 + over * 1.7 + er * 1.3 + U.uAsh.value * 1.5), 0.0085, 0, 0.965);
    this.exposure = k[10]; this.flash = damp(this.flash, 0, 9, dt);
    this.envMat.color.setRGB(...mix3(k[2], k[7], 0.65)).multiplyScalar(lerp(0.3, 0.5, day));
    const drift = Math.abs(((this.hour - this.lastEnv + 36) % 24) - 12);
    if (renderer && (drift > (Lite.on ? 1 : 0.3) || this.dirtyEnv) /* made in one go, so the light way makes it seldom */) { this.dirtyEnv = false; this.refreshEnv(renderer); }
  }
}
