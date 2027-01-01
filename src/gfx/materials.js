import * as THREE from 'three';
import { fbm, Rng, clamp } from '../core/util.js';

/**
 * Uniforms shared by every material in the game. They are assigned by reference
 * in `patch`, so changing `.value` here updates the whole world at once.
 */
export const U = {
  uTime: { value: 0 }, uNight: { value: 0 }, uWet: { value: 0 }, uRain: { value: 0 }, uAsh: { value: 0 },
  uNoise: { value: null },
  uLamp: { value: null }, uLampK: { value: 0 },
  uFogC: { value: new THREE.Color(0.6, 0.75, 0.9) }, uFogS: { value: new THREE.Color(1, 0.8, 0.6) },
  uFogP: { value: new THREE.Vector4(0.0009, 0.012, 0, 0.97) },
  uSun: { value: new THREE.Vector3(0, 1, 0) },
  uWind: { value: 1 }, uLava: { value: 1 },
  // headlight beams ( position + range, direction + cone cosine ) and short-lived point lights ( position + range, colour )
  uBmN: { value: 0 }, uBmP: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) }, uBmD: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
  uPtN: { value: 0 }, uPtP: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) }, uPtC: { value: Array.from({ length: 8 }, () => new THREE.Vector3()) },
  uPrev: { value: null }, uPVP: { value: new THREE.Matrix4() }, uSSR: { value: 0 },
};

/**
 * The light way of drawing, for tablets and modest computers: one look at the
 * shadow map instead of five, flat rooms behind the windows, no mirror images.
 * Materials made by `patch` are translated anew when it changes.
 */
export const Lite = {
  on: false, seen: new Set(),
  set(on) { if (on === this.on) return; this.on = on; if (U.uNoise.value) { U.uNoise.value.anisotropy = on ? 1 : 4; U.uNoise.value.needsUpdate = true; } for (const m of this.seen) m.needsUpdate = true; },
};

/** A picture that never changes: once the graphics chip has it, the page gives up the canvas it was painted on. */
export function drawnOnce(t) { t.onUpdate = () => { t.onUpdate = null; t.image.width = t.image.height = 1; }; return t; }

/** Tileable noise: R soft fbm, G grain, B cell cracks, A second fbm. */
export function makeNoise(size = 256) {
  const data = new Uint8Array(size * size * 4), rng = new Rng(77);
  const per = (x, y, f, seed) => { // periodic fbm by blending four offset copies
    const u = x / size, v = y / size;
    const a = fbm(u * f + seed, v * f, 5), b = fbm((u - 1) * f + seed, v * f, 5), c = fbm(u * f + seed, (v - 1) * f, 5), d = fbm((u - 1) * f + seed, (v - 1) * f, 5);
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  };
  const pts = []; for (let i = 0; i < 46; i++) pts.push([rng.r() * size, rng.r() * size]);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let d1 = 1e9, d2 = 1e9;
    for (const p of pts) {
      let dx = Math.abs(p[0] - x), dy = Math.abs(p[1] - y); dx = Math.min(dx, size - dx); dy = Math.min(dy, size - dy);
      const d = Math.hypot(dx, dy); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
    }
    const i = (y * size + x) * 4;
    data[i] = clamp((per(x, y, 6, 3) - 0.5) * 1.9 + 0.5) * 255;
    data[i + 1] = rng.r() * 255;
    data[i + 2] = clamp((d2 - d1) / 7) * 255;
    data[i + 3] = clamp((per(x, y, 14, 41) - 0.5) * 1.9 + 0.5) * 255;
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

const V_PARS = /* glsl */`
varying vec3 vWP;
uniform float uTime, uWind;
`;
const V_WP = /* glsl */`
vec4 sfW = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
  sfW = batchingMatrix * sfW;
#endif
#ifdef USE_INSTANCING
  sfW = instanceMatrix * sfW;
#endif
vWP = ( modelMatrix * sfW ).xyz;
`;

/** Screen-space reflections against last frame, stored as colour + view depth. */
export const SSR_GLSL = /* glsl */`
uniform sampler2D uPrev; uniform mat4 uPVP; uniform float uSSR;
vec4 sfSSR( vec3 P, vec3 R, float blur ) {
  float t = 0.5 + max( 0.0, distance( cameraPosition, P ) - 60.0 ) * 0.02, pt = 0.0; // far away one pixel covers many metres, so a short first step would hit the surface it left
  for ( int i = 0; i < 18; i ++ ) {
    vec4 c = uPVP * vec4( P + R * t, 1.0 ); if ( c.w <= 0.1 ) break;
    vec2 uv = c.xy / c.w * 0.5 + 0.5; if ( uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 ) break;
    float d = c.w - textureLod( uPrev, uv, 0.0 ).a, lim = min( 0.6 + t * 0.4, 0.4 + c.w * 0.3 ); // the second limit keeps things close to the camera out of water far behind them
    if ( d > 0.0 && d < lim ) {
      float a = pt, b = t; for ( int k = 0; k < 4; k ++ ) { float m = ( a + b ) * 0.5; vec4 q = uPVP * vec4( P + R * m, 1.0 ); vec2 w = q.xy / q.w * 0.5 + 0.5; float h = q.w - textureLod( uPrev, w, 0.0 ).a; if ( h > 0.0 && h < lim ) { b = m; uv = w; } else a = m; }
      vec2 e = smoothstep( vec2( 0.0 ), vec2( 0.09 ), uv ) * smoothstep( vec2( 0.0 ), vec2( 0.09 ), 1.0 - uv );
      return vec4( min( textureLod( uPrev, uv, blur ).rgb, vec3( 12.0 ) ), e.x * e.y );
    }
    pt = t; t *= 1.33;
  }
  return vec4( 0.0 );
}`;

export const FOG_GLSL = /* glsl */`
uniform vec3 uFogC, uFogS, uSun; uniform vec4 uFogP;
float sfFogAmt( vec3 wp ) {
  vec3 d = wp - cameraPosition; float L = length( d );
  float k = uFogP.y, ya = max( cameraPosition.y - uFogP.z, -20.0 ), yb = max( wp.y - uFogP.z, -20.0 ), dy = yb - ya;
  float hf = abs( dy ) > 0.05 ? ( exp( -k * ya ) - exp( -k * yb ) ) / ( k * dy ) : exp( -k * ya );
  return min( 1.0 - exp( -uFogP.x * L * clamp( hf, 0.0, 3.0 ) ), uFogP.w );
}
vec3 sfFogCol( vec3 wp ) {
  float s = pow( max( dot( normalize( wp - cameraPosition ), uSun ), 0.0 ), 7.0 );
  return mix( uFogC, uFogS, s );
}
vec3 sfFog( vec3 c, vec3 wp ) { return mix( c, sfFogCol( wp ), sfFogAmt( wp ) ); }
`;

const F_PARS = /* glsl */`
varying vec3 vWP;
uniform sampler2D uNoise, uLamp;
uniform float uTime, uNight, uWet, uRain, uLampK, uLava, uAsh;
${FOG_GLSL}
float sfHash( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
float sfHash1( float n ) { return fract( sin( n * 127.1 ) * 43758.5453 ); }
// Street lamps are baked into a top-down light map, so any surface can look its lighting up by position.
vec3 sfLamp( vec3 wp, vec3 n ) {
  vec4 l = texture2D( uLamp, wp.xz / 2048.0 + 0.5 );
  float h = wp.y - l.a;
  float f = 1.0 - smoothstep( 5.5, 13.0, h );
  return l.rgb * f * ( 0.62 + 0.38 * n.y ) * uLampK;
}
uniform int uBmN, uPtN; uniform vec4 uBmP[ 6 ], uBmD[ 6 ], uPtP[ 8 ]; uniform vec3 uPtC[ 8 ];
// Headlights, muzzle flashes, sirens and explosions. Fixed-size arrays keep the shaders from recompiling.
vec3 sfDyn( vec3 wp, vec3 n ) {
  vec3 o = vec3( 0.0 );
  for ( int i = 0; i < 6; i ++ ) { if ( i >= uBmN ) break;
    vec3 d = wp - uBmP[ i ].xyz; float L = length( d ), R = uBmP[ i ].w; if ( L > R ) continue; d /= L;
    float a = dot( d, normalize( uBmD[ i ].xyz ) ), c = smoothstep( uBmD[ i ].w, 1.0, a ), k = 1.0 - L / R;
    o += vec3( 1.0, 0.93, 0.8 ) * c * c * k * k * mix( 0.1 + 0.6 * max( dot( n, -d ), 0.0 ), 0.62, smoothstep( 0.5, 0.9, n.y ) ) * 78.0 / ( 7.0 + L * 0.6 ); }
  for ( int i = 0; i < 8; i ++ ) { if ( i >= uPtN ) break;
    vec3 d = uPtP[ i ].xyz - wp; float L = length( d ), R = uPtP[ i ].w; if ( L > R ) continue;
    float k = 1.0 - L / R; o += uPtC[ i ] * k * k * ( 0.3 + 0.7 * max( dot( n, d / max( L, 0.01 ) ), 0.0 ) ); }
  return o;
}
`;

/**
 * Adds the shared world features (atmosphere, lamp light, wetness) to a built-in
 * material and lets callers inject their own surface code. Injected colour code
 * may write sfR (roughness), sfM (metalness), sfE (emission) and sfN (normal tilt).
 */
export function patch(mat, o = {}) {
  mat.fog = false;
  const { key = 'base', vPars = '', vPos = '', vMain = '', fPars = '', fColor = '', fNormal = '', fLights = '', fEnd = '', uniforms = {}, wet: puddles = 0, fade = false, noLamp = false } = o;
  Lite.seen.add(mat); mat.onBeforeCompile = (s) => {
    const wet = Lite.on ? 0 : puddles; Object.assign(s.uniforms, U, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\n' + V_PARS + vPars)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + vPos)
      .replace('#include <project_vertex>', '#include <project_vertex>\n' + V_WP + vMain);
    let f = s.fragmentShader
      .replace('#include <common>', '#include <common>\n' + (Lite.on ? '#define SF_LITE\n' : '') + F_PARS + (wet ? SSR_GLSL : '') + fPars)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float sfR = -1.0, sfM = -1.0; vec3 sfE = vec3( 0.0 );
        ${fColor}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif ( sfR >= 0.0 ) roughnessFactor = sfR;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nif ( sfM >= 0.0 ) metalnessFactor = sfM;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 sfWN = normalize( ( vec4( normal, 0.0 ) * viewMatrix ).xyz );
        ${fNormal}
        if ( uAsh > 0.001 ) { float ab = uAsh * smoothstep( 0.3, 0.85, sfWN.y ) * smoothstep( 0.62 - uAsh * 0.5, 0.86 - uAsh * 0.4, texture2D( uNoise, vWP.xz * 0.043 ).r * 0.65 + texture2D( uNoise, vWP.xz * 0.37 ).r * 0.35 ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.4, 0.385, 0.37 ), ab * 0.88 ); roughnessFactor = mix( roughnessFactor, 1.0, ab ); metalnessFactor *= 1.0 - ab; }
        ${puddles ? `if ( uWet > 0.002 ) { float up = smoothstep( 0.6, 0.95, sfWN.y ) * uWet * ${puddles.toFixed(2)};
          float pud = smoothstep( 0.42, 0.62, texture2D( uNoise, vWP.xz * 0.021 ).r + uWet * 0.12 );
          diffuseColor.rgb *= mix( 1.0, 0.42, up ); roughnessFactor = mix( roughnessFactor, mix( 0.3, 0.04, pud ), up ); }` : ''}`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n' + fLights)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += sfE;');
    if (!noLamp) f = f.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          vec3 lampL = sfLamp( vWP, sfWN ) + sfDyn( vWP, sfWN );
          reflectedLight.indirectDiffuse += lampL * diffuseColor.rgb;
          ${wet ? `if ( uSSR > 0.5 && uWet > 0.02 && sfWN.y > 0.7 ) {
            vec3 V = normalize( vWP - cameraPosition ); float gz = pow( 1.0 - max( -V.y, 0.0 ), 3.0 ), pd = smoothstep( 0.42, 0.62, texture2D( uNoise, vWP.xz * 0.021 ).r + uWet * 0.12 );
            vec2 rip = ( texture2D( uNoise, vWP.xz * 0.9 + uTime * 0.02 ).rg - 0.5 ) * mix( 0.10, 0.025, pd );
            if ( uRain > 0.05 ) rip += ( texture2D( uNoise, vWP.xz * 1.7 + floor( uTime * 12.0 ) * 0.37 ).ga - 0.5 ) * 0.05 * uRain * pd;
            vec4 rf = sfSSR( vWP, normalize( vec3( V.x + rip.x, -V.y, V.z + rip.y ) ), mix( 3.2, 0.6, pd ) );
            float k = uWet * ${wet.toFixed(2)} * mix( 0.10 + 0.34 * gz, 0.24 + 0.6 * gz, pd ) * rf.a;
            reflectedLight.indirectSpecular = reflectedLight.indirectSpecular * ( 1.0 - rf.a * 0.7 ) + rf.rgb * k;
          }` : ''}
        }`);
    f = f.replace('#include <fog_fragment>', fade
      ? `${fEnd} gl_FragColor.a *= 1.0 - sfFogAmt( vWP );`
      : `${fEnd} gl_FragColor.rgb = sfFog( gl_FragColor.rgb, vWP );`);
    s.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => 'sf:' + key + (mat.isMeshPhysicalMaterial ? 'P' : '') + (fade ? 'F' : '') + (Lite.on ? 'L' : '');
  return mat;
}

/* ------------------------------------------------------------------ static world */

/**
 * One material for every static surface. Per-vertex data picks what it is:
 *   aF = ( u metres, v metres, wall length, wall height )
 *   aS = ( style, seed | emission, floor height | roughness, bay width | metalness )
 */
const FACADE = /* glsl */`
float st = floor( vS.x + 0.5 );
if ( st < 0.5 ) {
  // plain painted surface
  sfR = vS.z; sfM = vS.w;
  float g = texture2D( uNoise, vWP.xz * 0.05 + vWP.y * 0.037 ).r;
  diffuseColor.rgb *= 0.9 + 0.2 * g;
  sfE = diffuseColor.rgb * vS.y;
} else if ( st > 29.5 && st < 30.5 ) {
  // glows after dark (lamp heads, neon tubes)
  sfE = diffuseColor.rgb * vS.y * uNight; sfR = 0.4; sfM = 0.0;
} else if ( st > 30.5 && st < 31.5 ) {
  // lava
  vec2 q = ( vWP.xz + vWP.yy * vec2( 0.8, -0.6 ) * step( 0.5, vS.y ) ) * 0.03 * ( 1.0 + vS.y ), w = vec2( texture2D( uNoise, q * 0.35 + uTime * 0.0030 ).r, texture2D( uNoise, q * 0.35 + 0.5 - uTime * 0.0022 ).a ) - 0.5;
  float up = smoothstep( 0.46, 0.8, texture2D( uNoise, q * 0.21 + w * 0.5 + uTime * 0.0016 ).r );
  float plate = texture2D( uNoise, q * 0.55 + w * 0.42 ).b, fine = texture2D( uNoise, q * 1.6 - w * 0.6 ).b;
  float hot = max( 1.0 - smoothstep( 0.02, 0.24 + 0.6 * up, plate ), ( 1.0 - smoothstep( 0.0, 0.16, fine ) ) * ( 0.25 + 0.6 * up ) );
  hot = clamp( hot + up * 0.35, 0.0, 1.0 );
  diffuseColor.rgb = vec3( 0.03 ); sfR = 0.9; sfM = 0.0;
  sfE = mix( vec3( 0.16, 0.010, 0.0 ), vec3( 5.4, 1.5, 0.16 ), hot * hot ) * ( 0.4 + 0.9 * hot ) * uLava;
} else if ( st > 31.5 && st < 32.5 ) {
  // corrugated metal
  float c = sin( vF.x * 20.0 ); float fw = clamp( fwidth( vF.x ) * 7.0, 0.0, 1.0 );
  float rust = smoothstep( 0.55, 0.8, texture2D( uNoise, vF.xy * 0.045 + vS.y ).r );
  diffuseColor.rgb *= mix( 0.82 + 0.22 * c, 0.86, fw );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.16, 0.06, 0.025 ), rust * 0.55 );
  sfR = 0.55; sfM = 0.35;
} else {
  float len = vF.z, hgt = vF.w, seed = vS.y;
  bool shop = st > 5.5 && st < 6.5;
  float nb = max( 1.0, floor( len / vS.w + 0.35 ) ), bw = len / nb, fh = vS.z;
  vec2 cell = vec2( clamp( floor( vF.x / bw ), 0.0, nb - 1.0 ), floor( vF.y / fh ) );
  vec2 p = vec2( vF.x - cell.x * bw, vF.y - cell.y * fh );
  vec2 fw = max( fwidth( vF.xy ), vec2( 0.0005 ) );
  float far = max( fw.x / bw, fw.y / fh );

  // window opening inside the bay: x0, x1, y0, y1, recess depth
  vec4 r; float dep = 0.18, glassM = 0.55, glassR = 0.07, litP = 0.42; vec3 tint = vec3( 0.13, 0.17, 0.2 ), frame = vec3( 0.05 );
  if ( st < 1.5 )      { r = vec4( 0.07, bw - 0.07, 0.75, fh - 0.08 ); dep = 0.06; glassM = 0.86; tint = mix( vec3( 0.2, 0.34, 0.4 ), vec3( 0.42, 0.44, 0.46 ), fract( seed * 7.3 ) ); litP = 0.5; }
  else if ( st < 2.5 ) { r = vec4( 0.0, bw, 1.05, fh - 0.55 ); dep = 0.22; glassM = 0.7; tint = vec3( 0.2, 0.27, 0.3 ); litP = 0.55; }
  else if ( st < 3.5 ) { float m = ( bw - min( 1.45, bw * 0.5 ) ) * 0.5; r = vec4( m, bw - m, 0.85, fh - 0.55 ); dep = 0.24; frame = vec3( 0.55 ); }
  else if ( st < 4.5 ) { r = vec4( 0.4, bw - 0.4, 0.12, fh - 0.5 ); dep = 0.34; glassM = 0.5; litP = 0.5; frame = vec3( 0.4 ); }
  else if ( st < 5.5 ) { r = vec4( 0.5, bw - 0.5, fh - 2.0, fh - 0.7 ); dep = 0.1; litP = 0.3; }
  else if ( shop )     { r = vec4( 0.22, bw - 0.22, 0.45, fh - 1.05 ); dep = 0.3; glassM = 0.16; litP = 0.86; tint = vec3( 0.06, 0.075, 0.085 ); }
  else                 { float m = ( bw - 1.05 ) * 0.5; r = vec4( m, bw - m, 0.95, fh - 0.75 ); dep = 0.2; frame = vec3( 0.75 ); } // cottage
  bool door = shop && abs( cell.x - floor( nb * 0.5 ) ) < 0.5;
  if ( door ) r.z = 0.04;

  vec3 V = normalize( vWP - cameraPosition ), N = normalize( vFN );
  vec3 T3 = normalize( cross( vec3( 0.0, 1.0, 0.0 ), N ) );
  vec3 v = vec3( dot( V, T3 ), V.y, max( -dot( V, N ), 0.04 ) );
  vec2 e = fw * 0.75;
  #define SFBOX( q ) ( smoothstep( r.x - e.x, r.x + e.x, q.x ) * ( 1.0 - smoothstep( r.y - e.x, r.y + e.x, q.x ) ) * smoothstep( r.z - e.y, r.z + e.y, q.y ) * ( 1.0 - smoothstep( r.w - e.y, r.w + e.y, q.y ) ) )
  float inO = SFBOX( p );
  float cover = ( r.y - r.x ) * ( r.w - r.z ) / ( bw * fh );
  float blur = smoothstep( 0.35, 0.8, far );
  inO = mix( inO, cover, blur );
  vec2 hit = p + v.xy / v.z * dep;
  float inG = mix( SFBOX( hit ), 1.0, max( blur, smoothstep( 0.12, 0.3, far ) ) );
  float glass = inO * inG;

  // wall
  vec3 wall = diffuseColor.rgb;
  float gr = texture2D( uNoise, vF.xy * 0.09 + seed ).r, streak = texture2D( uNoise, vec2( vF.x * 0.13 + seed, vF.y * 0.012 ) ).a;
  wall *= 0.84 + 0.2 * gr + 0.12 * ( streak - 0.5 );
  wall *= 0.72 + 0.28 * smoothstep( 0.0, 2.2, vF.y );
  if ( st > 2.5 && st < 3.5 && fract( seed * 3.7 ) > 0.55 ) { // brick courses
    vec2 b = vec2( vF.x / 0.24, vF.y / 0.085 ); b.x += 0.5 * mod( floor( b.y ), 2.0 );
    vec2 q = fract( b ), bf = fw / vec2( 0.24, 0.085 );
    float m = smoothstep( 0.0, 0.1 + bf.x, q.x ) * smoothstep( 0.0, 0.16 + bf.y, q.y );
    float keep = 1.0 - smoothstep( 0.25, 0.7, max( bf.x, bf.y ) );
    wall *= mix( 0.96, mix( 0.68, 0.9 + 0.26 * sfHash( floor( b ) + seed ), m ), keep );
  }
  float ledge = 1.0 - smoothstep( 0.0, 0.16 + fw.y, abs( p.y - 0.12 ) );
  if ( st > 1.5 && st < 4.5 ) wall *= 1.0 + 0.16 * ledge * ( 1.0 - blur );
  if ( st < 1.5 ) wall = mix( wall, tint * 0.35, 0.55 );
  vec3 reveal = wall * ( hit.y > r.w ? 0.32 : hit.y < r.z ? 1.05 : 0.6 );
  // frame around the pane
  vec2 fd = min( hit - r.xz, r.yw - hit ); float fr = 1.0 - smoothstep( 0.05, 0.05 + max( e.x, e.y ) * 2.0, min( fd.x, fd.y ) );
  float mull = ( st > 2.5 && st < 4.5 || st > 6.5 ) ? 1.0 - smoothstep( 0.025, 0.025 + e.x * 2.0, abs( hit.x - bw * 0.5 ) ) : 0.0;
  fr = max( fr, mull ) * ( 1.0 - smoothstep( 0.04, 0.16, far ) );

  // room behind the pane, traced as a box in tangent space
  float id = sfHash( cell + seed * 91.7 ), id2 = sfHash( cell * 1.7 + seed * 13.1 );
  float on = step( id, shop ? 0.93 : litP * ( 0.25 + 0.75 * uNight ) );
  vec3 roomC = mix( vec3( 0.55, 0.42, 0.3 ), vec3( 0.4, 0.46, 0.5 ), id2 );
  vec3 lampC = shop ? mix( vec3( 1.0, 0.8, 0.55 ), vec3( 0.8, 0.95, 1.0 ), id2 ) : mix( vec3( 1.0, 0.66, 0.34 ), vec3( 0.85, 0.92, 1.0 ), step( 0.72, id2 ) );
  vec3 room = roomC * 0.5; float bright = 0.55;
  #if defined( SF_ROOMS ) && ! defined( SF_LITE )
  if ( far < 0.16 ) {
    float D = shop ? 7.0 : 4.2; vec3 ro = vec3( hit, 0.0 ), sz = vec3( bw, fh, D );
    vec3 sv = step( 0.0, v ), tm = ( sv * sz - ro ) / mix( min( v, vec3( -1e-3 ) ), max( v, vec3( 1e-3 ) ), sv ); float t = min( tm.x, min( tm.y, tm.z ) ); vec3 h = ro + v * t;
    float ao = clamp( 1.0 - 0.45 * h.z / D, 0.5, 1.0 );
    if ( t == tm.y ) { room = v.y > 0.0 ? roomC * 0.95 : vec3( 0.2, 0.14, 0.1 ); bright = v.y > 0.0 ? 0.8 + 2.2 * smoothstep( 0.55, 0.0, length( ( h.xz - sz.xz * 0.5 ) / vec2( 1.0, 1.2 ) ) ) : 0.5; }
    else if ( t == tm.x ) { room = roomC * 0.8; bright = 0.62; }
    else { room = roomC; bright = 0.72;
      vec2 pic = abs( h.xy - vec2( bw * ( 0.3 + 0.4 * id ), fh * 0.55 ) ); if ( pic.x < 0.45 && pic.y < 0.34 ) room = vec3( id2, id, 0.5 ) * 0.5;
      if ( h.y < 1.0 && abs( h.x - bw * id2 ) < 0.8 ) room = vec3( 0.12, 0.09, 0.08 ); }
    room *= ao;
    if ( shop ) { // shelving in the window
      vec2 sh = vec2( h.x * 2.2, h.y * 2.4 ); float item = sfHash( floor( sh ) + seed ); if ( t == tm.z && h.y < fh * 0.7 ) room = mix( room, 0.25 + 0.6 * vec3( item, sfHash1( item * 9.0 ), sfHash1( item * 5.0 ) ), step( 0.18, fract( sh.y ) ) * step( 0.12, fract( sh.x ) ) );
      // goods on a plinth just behind the glass
      vec2 w = hit + v.xy / v.z * 0.7; float k = floor( w.x / 0.62 ), hh = sfHash1( k * 3.1 + seed * 17.0 + cell.x * 7.0 ), px = abs( fract( w.x / 0.62 ) - 0.5 ) * 0.62; vec3 gc = 0.2 + 0.7 * vec3( sfHash1( k + seed * 5.0 ), sfHash1( k * 1.7 + 3.0 + seed ), sfHash1( k * 2.3 + 8.0 ) );
      if ( !door ) { if ( w.y < 0.82 ) { room = mix( vec3( 0.7, 0.66, 0.58 ), lampC, 0.2 ) * ( w.y > 0.78 ? 1.0 : 0.5 ); bright = 0.8; }
        else if ( hh > 0.35 && w.y < 0.82 + 0.25 + hh * 0.75 && px < 0.1 + 0.16 * hh * step( w.y, 0.82 + 0.55 * hh ) ) { room = gc * ( 0.75 + 0.5 * smoothstep( 0.25, 0.0, px ) ); bright = 1.0; } } }
  }
  #endif
  // blinds or curtains
  if ( !shop && st > 2.5 ) { float cur = step( 0.45, id2 ) * smoothstep( 0.0, 0.05, abs( hit.x - bw * 0.5 ) - ( r.y - r.x ) * ( 0.18 + 0.2 * id ) ); room = mix( room, vec3( 0.6, 0.55, 0.48 ) * ( 0.8 + 0.2 * sin( hit.x * 60.0 ) ), cur * 0.9 ); }
  else if ( !shop ) { float bl = step( r.w - ( r.w - r.z ) * id2 * 0.7, hit.y ) * step( 0.5, id ); room = mix( room, vec3( 0.5 ), bl * 0.7 ); }

  float fres = pow( max( 1.0 - v.z, 0.0 ), 4.0 );
  vec3 pane = tint * ( 0.8 + 0.4 * id );
  vec3 col = mix( mix( wall, reveal, inO ), mix( pane, frame, fr ), glass );
  if ( shop ) { // fascia band above the glass
    float band = smoothstep( fh - 0.95, fh - 0.93, p.y ) * ( 1.0 - blur ); col = mix( col, wall * 0.55, band );
  }
  diffuseColor.rgb = col;
  float gl = glass * ( 1.0 - fr );
  sfM = mix( 0.0, glassM, gl ); sfR = mix( 0.86, glassR + 0.05 * id, gl );
  float day = 1.0 - uNight;
  sfE = gl * ( 1.0 - 0.6 * fres ) * room * lampC * ( on * bright * ( ( shop ? 0.75 : 0.16 ) * day + 1.5 * uNight ) + 0.05 * day );
  // the odd TV
  if ( !shop && id > 0.965 && uNight > 0.5 ) sfE += gl * vec3( 0.15, 0.3, 0.6 ) * ( 0.6 + 0.5 * sin( uTime * 9.0 + id * 400.0 ) * sin( uTime * 23.0 ) );
}
`;

export function makeStaticMaterial(rooms = true) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
  if (rooms) m.defines.SF_ROOMS = 1;
  return patch(m, {
    key: 'static' + (rooms ? 1 : 0), wet: 0.7,
    vPars: 'attribute vec4 aF, aS; varying vec4 vF, vS; varying vec3 vFN;',
    vMain: `vF = aF; vS = aS;
      #ifdef USE_INSTANCING
        vFN = mat3( modelMatrix ) * mat3( instanceMatrix ) * objectNormal;
      #else
        vFN = mat3( modelMatrix ) * objectNormal;
      #endif`,
    fPars: 'varying vec4 vF, vS; varying vec3 vFN;',
    fColor: FACADE,
  });
}
export const STATIC_ATTRS = { aF: 4, aS: 4 };

/** Foliage: static material look plus wind sway driven by aW (0 at trunk, 1 at tips). */
export function makeFoliageMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0, side: THREE.DoubleSide });
  return patch(m, {
    key: 'foliage',
    vPars: 'attribute float aW; varying float vW;',
    vPos: `vW = aW;
      #ifdef USE_INSTANCING
        float ph = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.17;
      #else
        float ph = 0.0;
      #endif
      transformed.x += aW * uWind * ( 0.10 * sin( uTime * 1.3 + ph ) + 0.05 * sin( uTime * 3.1 + ph * 2.0 + position.y ) );
      transformed.z += aW * uWind * ( 0.08 * cos( uTime * 1.1 + ph * 1.3 ) );`,
    fPars: 'varying float vW;',
    fNormal: 'if ( ! gl_FrontFacing && vMapUv.x > 0.5 && ( vMapUv.y > 0.5 || ( vMapUv.x > 0.85 && vMapUv.y < 0.15 ) ) ) { normal = - normal; sfWN = - sfWN; }',
    fColor: `diffuseColor.rgb *= 0.8 + 0.4 * texture2D( uNoise, vWP.xz * 0.11 + vWP.y * 0.07 ).a;
      sfR = 0.78; sfE = diffuseColor.rgb * uFogS * 0.10 * vW * pow( max( dot( normalize( vWP - cameraPosition ), uSun ), 0.0 ), 3.0 );`,
  });
}

/** Skinned characters: aP picks a palette slot, so outfits vary without new geometry. */
/** Features drawn on the head: they stay smooth however close the camera comes, and they can move. */
const FACE = `
  vec3 face( int pi, vec3 f, inout float glint ) {
    float ax = abs( f.x ), px = clamp( fwidth( f.y ), 0.00025, 0.004 ) * 0.8, boy = max( 0.0, - uFace.x );
    if ( pi > 8 ) {
      vec2 e = vec2( ax - 0.0305, f.y - 0.012 ) / ( 1.0 + 0.17 * boy ); float r = length( e ), lid = mix( 0.0044, -0.0068, uFace.z ) - 22.0 * e.x * e.x; vec3 c = vec3( 0.78, 0.76, 0.72 );
      if ( pi == 10 ) { vec3 iris = mix( vec3( 0.12, 0.062, 0.026 ), uPal[1] * 1.7, 0.4 ); iris = mix( iris, vec3( 0.02 ), smoothstep( 0.0038, 0.0056, r ) ); c = mix( vec3( 0.006 ), iris, smoothstep( 0.0021, 0.0027, r ) ); glint = 0.75 * smoothstep( 0.0013, 0.0007, length( vec2( f.x - sign( f.x ) * 0.0305 - 0.0017, e.y - 0.0019 ) ) ) * step( e.y, lid ); }
      return mix( c, uPal[0] * 0.78, smoothstep( - px, px, e.y - lid ) );
    }
    vec3 c = uPal[0]; float front = smoothstep( 0.02, 0.06, f.z ), n = fract( sin( dot( floor( f.xy * vec2( 1500.0, 700.0 ) ), vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
    c *= mix( vec3( 1.0 ), vec3( 1.13, 0.9, 0.86 ), front * ( 0.55 * exp( - q2( ( ax - 0.04 ) / 0.019 ) - q2( ( f.y + 0.03 ) / 0.018 ) ) + 0.4 * exp( - q2( f.x / 0.012 ) - q2( ( f.y + 0.024 ) / 0.012 ) ) ) );
    float gap = uFace.y * 0.0095 * ( 1.0 - q2( min( 1.0, ax / 0.021 ) ) ), t = min( 1.0, ax / 0.0228 ), y = f.y + 0.0602 + boy * ( 0.0006 - 5.2 * ax * ax ), up = 0.0054 * ( 1.0 - t * t ) * ( 1.0 - 0.36 * exp( - q2( f.x / 0.0046 ) ) ) + 0.0006, lo = 0.0068 * ( 1.0 - t * t * t ) + 0.0004;
    if ( uFace.x > 0.0 ) {
      float jaw = smoothstep( 0.005, -0.004, f.y - mix( -0.069, 0.004, smoothstep( 0.02, 0.068, ax ) ) ) * smoothstep( -0.034, -0.004, f.z ), lip = smoothstep( px + 0.0012, - px, f.y + 0.0425 + ax * 0.22 ) * smoothstep( 0.0375, 0.031, ax ) * smoothstep( -0.004, 0.0, f.y + 0.064 + ( 0.031 - ax ) * 0.0 ) * front, side = smoothstep( 0.024, 0.028, ax ) * smoothstep( 0.041, 0.034, ax ) * smoothstep( -0.05, -0.056, f.y ) * front;
      c = mix( c, uPal[1] * ( 0.62 + 0.5 * n ), clamp( max( jaw, max( lip, side ) ), 0.0, 1.0 ) * uFace.x );
    }
    float w = smoothstep( 0.0234, 0.0222, ax ) * step( 0.03, f.z ), lips = smoothstep( px, - px, y - up ) * smoothstep( px, - px, - y - lo - gap ) * w; vec3 lc = uPal[6] * ( y > 0.0 ? 0.82 : 1.06 ); c = mix( c, lc, lips * 0.88 );
    float line = smoothstep( px + 0.0006, 0.0, abs( y + gap * 0.5 ) - gap * 0.5 ) * smoothstep( 0.0245, 0.021, ax ) * step( 0.03, f.z ); c = mix( c, mix( vec3( 0.05, 0.012, 0.01 ), vec3( 0.62, 0.6, 0.54 ), smoothstep( 0.0022, 0.0036, gap ) * smoothstep( px, - px, - y - 0.0029 ) * smoothstep( 0.017, 0.014, ax ) ), line * 0.9 );
    c *= 1.0 - 0.2 * exp( - q2( f.x / 0.015 ) - q2( ( f.y + 0.0735 + gap ) / 0.0032 ) ) * front; c *= 1.0 - 0.5 * exp( - q2( ( ax - 0.0062 ) / 0.0028 ) - q2( ( f.y + 0.0352 ) / 0.0022 ) ) * front;
    return c;
  }
  /* zips, lapels, ties and buttons */
  vec3 cloth( vec3 f ) {
    vec3 c = uPal[2]; float y = f.y + 1.622, ax = abs( f.x ), px = clamp( fwidth( f.y ) + fwidth( f.x ), 0.0004, 0.006 ) * 0.7, k = uFace.w; if ( f.z < 0.02 ) return c;
    if ( k < 1.5 ) {
      float w = 0.027 + 0.021 * smoothstep( 1.06, 1.42, y ); c *= 1.0 - 0.5 * exp( - q2( ( ax - w - 0.003 ) / 0.0024 ) ); c *= 1.0 - 0.4 * exp( - q2( ( ax - 0.082 - ( y - 1.09 ) * 0.4 ) / 0.0018 ) ) * smoothstep( 0.034, 0.03, abs( y - 1.09 ) );
      if ( y < 1.022 ) c *= 0.84 + 0.12 * sin( f.x * 1150.0 ) * smoothstep( 0.0024, 0.001, px ); return mix( c, uPal[5] * ( 1.0 - 0.34 * smoothstep( w - 0.018, w, ax ) ), smoothstep( px, - px, ax - w ) );
    } else if ( k < 2.5 ) {
      float w = max( 0.0, ( y - 1.19 ) * 0.225 ), on = step( 1.19, y ), lap = w + 0.036 * smoothstep( 1.19, 1.3, y ) * ( 1.0 - 0.4 * smoothstep( 1.37, 1.45, y ) ), tie = y > 1.424 ? 0.0115 : mix( 0.0158, 0.0078, smoothstep( 1.2, 1.42, y ) ); vec3 s = uPal[7] * ( 1.0 - 0.32 * smoothstep( w - 0.016, w, ax ) );
      if ( k < 2.1 ) s = mix( s, uPal[5] * ( 1.0 - 0.3 * exp( - q2( ( y - 1.423 ) / 0.003 ) ) ), smoothstep( px, - px, ax - tie ) ); else if ( y > 1.405 ) s = mix( s, uPal[0], smoothstep( px, - px, ax - ( y - 1.405 ) * 0.7 ) );
      c *= 1.0 - 0.5 * on * exp( - q2( ( ax - lap ) / 0.0021 ) ); c *= 1.0 + 0.16 * on * smoothstep( px, - px, ax - lap ); c *= 1.0 - 0.5 * ( 1.0 - on ) * exp( - q2( f.x / 0.0018 ) ); c *= 1.0 - 0.4 * exp( - q2( ( y - 1.302 - ( f.x - 0.085 ) * 0.12 ) / 0.0018 ) ) * smoothstep( 0.022, 0.019, abs( f.x - 0.086 ) );
      c *= 1.0 - 0.6 * smoothstep( px, - px, min( length( vec2( f.x - 0.011, y - 1.168 ) ), length( vec2( f.x - 0.011, y - 1.085 ) ) ) - 0.0058 ); return mix( c, s, smoothstep( px, - px, ax - w ) * on );
    } else if ( k < 3.5 ) {
      float w = max( 0.0, ( y - 1.345 ) * 0.36 ), on = step( 1.3, y ), lap = w + 0.05 * smoothstep( 1.3, 1.37, y ), row = abs( fract( ( y - 0.05 ) / 0.088 ) - 0.5 ) * 0.088; c *= 1.0 - 0.5 * on * exp( - q2( ( ax - lap ) / 0.0024 ) ); c *= 1.0 + 0.14 * on * smoothstep( px, - px, ax - lap ); c *= 1.0 - 0.45 * ( 1.0 - on ) * exp( - q2( ( f.x - 0.05 ) / 0.002 ) );
      if ( y < 1.3 ) c = mix( c, uPal[5], smoothstep( px, - px, length( vec2( ax - 0.034, row ) ) - 0.0072 ) ); c *= 1.0 - 0.35 * smoothstep( 0.019, 0.016, abs( y - 1.066 ) ) ; return mix( c, uPal[7] * 0.8, smoothstep( px, - px, ax - w ) * step( 1.345, y ) );
    } else if ( k < 4.5 ) {
      float w = max( 0.0, ( y - 1.372 ) * 0.5 ), row = abs( fract( y / 0.074 ) - 0.5 ) * 0.074; c *= 1.0 - 0.3 * exp( - q2( ( f.x - 0.012 ) / 0.0016 ) ); c = mix( c, uPal[7] * 0.9, smoothstep( px, - px, length( vec2( f.x, row ) ) - 0.0044 ) ); c *= 1.0 - 0.35 * exp( - q2( ( y - 1.3 ) / 0.0016 ) ) * smoothstep( 0.026, 0.023, abs( f.x - 0.082 ) ); c *= 1.0 - 0.3 * exp( - q2( ( ax - w ) / 0.004 ) ) * step( 1.372, y ); return mix( c, uPal[0] * 0.94, smoothstep( px, - px, ax - w ) * step( 1.372, y ) );
    }
    float pk = max( abs( y - 1.05 ) - 0.052, ax - 0.092 + 0.4 * max( 0.0, y - 1.05 ) ); c *= 1.0 - 0.34 * exp( - q2( pk / 0.0024 ) ); return mix( c, uPal[7], 0.9 * smoothstep( px, - px, abs( ax - 0.024 ) - 0.0024 ) * smoothstep( 1.31, 1.312, y ) );
  }`;

export function makeHumanMaterial(palette) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0 });
  const uPal = { value: palette }, uHurt = { value: 0 }, uFace = { value: new THREE.Vector4() }; // beard (below nought: a boy's wide eyes and half a smile), mouth open, blink, cut of the coat
  patch(m, {
    key: 'human', uniforms: { uPal, uHurt, uFace },
    vPars: 'attribute vec2 aP; varying vec2 vP; varying vec3 vFp;', vMain: 'vP = aP; vFp = position - vec3( 0.0, 1.622, 0.0 );',
    fPars: 'varying vec2 vP; varying vec3 vFp; uniform vec3 uPal[8]; uniform float uHurt; uniform vec4 uFace; float q2( float x ) { return x * x; }' + FACE,
    fColor: `int pi = int( vP.x + 0.5 ); vec3 pc = uPal[0];
      if ( pi == 1 ) pc = uPal[1]; else if ( pi == 2 ) pc = uPal[2]; else if ( pi == 3 ) pc = uPal[3]; else if ( pi == 4 ) pc = uPal[4]; else if ( pi == 5 ) pc = uPal[5]; else if ( pi == 6 ) pc = uPal[6]; else if ( pi == 7 ) pc = uPal[7];
      float glint = 0.0; if ( pi == 11 ) pc = cloth( vFp ); else if ( pi > 7 ) pc = face( pi, vFp, glint ); if ( pi == 8 ) pi = 0;
      diffuseColor.rgb = pc * vP.y; sfR = pi == 0 ? 0.6 : pi == 4 ? 0.5 : 0.85;
      sfE = vec3( 0.5, 0.05, 0.03 ) * uHurt + glint;`,
  });
  m.userData = { uPal, uHurt, uFace };
  return m;
}

/* ------------------------------------------------------------------ vehicles */

const CAR_V = `attribute vec2 aM, iE; attribute vec3 iC; attribute vec4 iL, iD; uniform vec3 uHalf;
  varying vec2 vM, vEx; varying vec3 vPC, vOP; varying vec4 vL; varying float vDm;`;
/** Crumple zones: each of the four sides folds inwards by its own damage value. */
const DENT = `
  { vec3 h = position / uHalf; float n1 = sin( position.x * 7.1 + position.y * 9.3 ) * sin( position.z * 6.7 - position.y * 5.1 + 1.0 ), n2 = sin( position.x * 11.0 - position.z * 9.0 + position.y * 13.0 );
    float a = smoothstep( 0.42, 1.0, h.z ) * iD.x, b = smoothstep( 0.42, 1.0, -h.z ) * iD.y, c = smoothstep( 0.45, 1.0, h.x ) * iD.z, d = smoothstep( 0.45, 1.0, -h.x ) * iD.w;
    transformed.z += ( b - a ) * ( 0.26 + 0.2 * n1 ); transformed.x += ( d - c ) * ( 0.10 + 0.08 * n1 ); transformed.y += ( a + b ) * 0.09 * n2 - ( c + d ) * 0.02 * n1; vDm = max( max( a, b ), max( c, d ) ); }`;
const CAR_PASS = 'vM = aM; vEx = iE; vPC = iC; vL = iL; vOP = position;';
const CAR_F = 'varying vec2 vM, vEx; varying vec3 vPC, vOP; varying vec4 vL; varying float vDm;';

/**
 * Bodywork. Instance data: iC paint colour, iL ( headlamps, tail + brake, indicators, siren phase ),
 * iD dents ( front, rear, left, right ), iE ( dirt, burnt ).
 */
export function makeCarMaterial(half, coat = true) {
  const m = coat ? new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.06 }) : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4 });
  return patch(m, {
    key: 'car' + (coat ? 1 : 0), uniforms: { uHalf: { value: half } }, vPars: CAR_V, vPos: DENT, vMain: CAR_PASS, fPars: CAR_F,
    fColor: `
      int mc = int( vM.x + 0.5 ); float coat = 0.0; float dn = texture2D( uNoise, vOP.zy * 0.31 + vOP.x * 0.17 ).r, dg = texture2D( uNoise, vOP.zy * 2.3 + vOP.x ).g;
      if ( mc == 0 ) { diffuseColor.rgb *= vPC; sfR = 0.36; sfM = 0.3; coat = 1.0; }
      else if ( mc == 1 ) { sfR = 0.38; sfM = 0.05; coat = 1.0; }
      else if ( mc == 2 ) { sfR = vM.y; sfM = 0.0; }
      else if ( mc == 3 ) { sfR = vM.y; sfM = 0.95; }
      else if ( mc == 4 ) { sfR = 0.1; sfM = 0.75; sfE = vec3( 1.0, 0.93, 0.8 ) * vL.x * 11.0; }
      else if ( mc == 5 ) { sfR = 0.18; sfM = 0.1; sfE = vec3( 1.0, 0.05, 0.02 ) * vL.y * 5.0; }
      else if ( mc == 6 || mc == 7 ) { sfR = 0.2; sfM = 0.1; float zz = vL.z - 4.0 * step( 3.5, vL.z ), bl = mc == 6 ? mod( zz, 2.0 ) : step( 1.5, zz ); sfE = vec3( 1.0, 0.42, 0.04 ) * bl * 6.0; }
      else if ( mc == 8 ) { sfR = 0.2; sfE = vec3( 1.0 ) * step( 3.5, vL.z ) * 3.0; }
      else if ( mc == 9 || mc == 10 ) { sfR = 0.2; float f = vL.w <= 0.0 ? 0.0 : step( 0.5, fract( vL.w * 0.5 + ( mc == 9 ? 0.0 : 0.5 ) ) ) * step( 0.45, fract( vL.w * 3.0 ) ); sfE = ( mc == 9 ? vec3( 0.05, 0.25, 1.0 ) : vec3( 1.0, 0.05, 0.03 ) ) * f * 15.0; }
      else if ( mc == 11 ) { sfR = 0.4; sfE = diffuseColor.rgb * ( 0.5 + 2.2 * uNight ) * step( 0.01, 1.0 - vEx.y ); }
      else { sfR = 0.92; sfM = 0.0; }
      if ( mc < 4 ) { // road dirt low down, scraped paint where it has been hit, soot when it has burned
        float low = 1.0 - smoothstep( 0.2, 0.95, vOP.y ); float dirt = vEx.x * ( 0.25 + 0.75 * low ) * smoothstep( 0.25, 0.75, dn + dg * 0.25 ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.13, 0.105, 0.08 ), dirt * 0.8 ); sfR = mix( sfR, 0.9, dirt ); coat *= 1.0 - dirt;
        float sc = smoothstep( 0.62, 0.8, dn + vDm * 0.42 - 0.1 ) * step( 0.08, vDm ) * ( mc < 2 ? 1.0 : 0.0 ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.32, 0.31, 0.3 ) * ( 0.5 + dg ), sc * 0.8 ); sfR = mix( sfR, 0.6, sc ); coat *= 1.0 - sc; }
      if ( vEx.y > 0.0 ) { diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.022, 0.02, 0.018 ) + vec3( 0.06, 0.03, 0.015 ) * dn, vEx.y * 0.96 ); sfR = mix( sfR, 0.95, vEx.y ); sfM *= 1.0 - vEx.y; coat *= 1.0 - vEx.y; sfE *= 1.0 - vEx.y; }`,
    fLights: coat ? 'material.clearcoat *= coat;' : '',
  });
}
/** Tinted glass; iE.y also breaks it. */
export function makeCarGlass(half) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.05, metalness: 0.1, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  return patch(m, {
    key: 'carglass', uniforms: { uHalf: { value: half } }, vPars: CAR_V, vPos: DENT, vMain: CAR_PASS, fPars: CAR_F,
    fColor: `diffuseColor.rgb = vec3( 0.018, 0.03, 0.034 ); float ck = texture2D( uNoise, vOP.zy * 0.7 + vOP.x * 0.9 ).b; float broke = step( 0.5, vDm + vEx.y );
      diffuseColor.a = 0.46; if ( broke > 0.5 ) { float w = 1.0 - smoothstep( 0.0, 0.16, ck ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.6, 0.66, 0.68 ), w ); diffuseColor.a = max( 0.18, w * 0.8 ); } if ( vEx.y > 0.5 ) diffuseColor.a = 0.0;`,
    fEnd: 'gl_FragColor.a = clamp( gl_FragColor.a + max( gl_FragColor.r, max( gl_FragColor.g, gl_FragColor.b ) ) * 0.55, 0.0, 1.0 );',
  });
}
