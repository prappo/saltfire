import * as THREE from 'three';
import { U, FOG_GLSL, SSR_GLSL } from './materials.js';
import { S, SKY_GLSL } from './sky.js';
import { heightAt } from '../world/terrain.js';
import { smooth } from '../core/util.js';

/** Swell shared by the shader and the CPU so boats and swimmers ride what you see. */
const WAVES = [[0.9, 0.44, 0.115, 0.95, 0.26], [-0.35, 0.94, 0.19, 1.35, 0.13], [0.6, -0.8, 0.33, 1.9, 0.06], [-0.94, -0.34, 0.052, 0.62, 0.22]]; // dirx, dirz, k, w, amp
export function waveAt(x, z, t = U.uTime.value) {
  const d = -heightAt(x, z), damp = smooth(0.2, 7, d); let y = 0;
  for (const w of WAVES) y += Math.sin((x * w[0] + z * w[1]) * w[2] + t * w[3]) * w[4];
  return y * damp;
}

export class Water {
  constructor(scene, heightTex) {
    const rings = 86, seg = 112, pos = [], idx = [];
    for (let r = 0; r <= rings; r++) { const R = r === 0 ? 0 : 2.2 * Math.pow(1.098, r) - 1.4 + r * 0.55; for (let s = 0; s <= seg; s++) { const a = (s / seg) * Math.PI * 2; pos.push(Math.sin(a) * R, 0, Math.cos(a) * R); } }
    for (let r = 0; r < rings; r++) for (let s = 0; s < seg; s++) { const a = r * (seg + 1) + s, b = a + seg + 1; idx.push(a, b, b + 1, a, b + 1, a + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    const wv = WAVES.map((w) => `y += sin( dot( p, vec2( ${w[0].toFixed(3)}, ${w[1].toFixed(3)} ) ) * ${w[2].toFixed(4)} + uTime * ${w[3].toFixed(3)} ) * ${w[4].toFixed(3)};`).join('\n');
    const dw = WAVES.map((w) => `{ float s = dot( p, vec2( ${w[0].toFixed(3)}, ${w[1].toFixed(3)} ) ) * ${w[2].toFixed(4)}, c = cos( s + uTime * ${w[3].toFixed(3)} ) * ${(w[4] * w[2]).toFixed(5)} * ( 1.0 - smoothstep( 0.5, 2.0, fwidth( s ) ) ); g += vec2( ${w[0].toFixed(3)}, ${w[1].toFixed(3)} ) * c; }`).join('\n');
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: true,
      uniforms: { ...U, ...S, uH: { value: heightTex }, uSunC: { value: new THREE.Color() }, uAmb: { value: new THREE.Color() } },
      vertexShader: /* glsl */`
        uniform float uTime; uniform sampler2D uH; varying vec3 vWP; varying float vDep;
        void main() {
          vec3 w = ( modelMatrix * vec4( position, 1.0 ) ).xyz; vec2 p = w.xz; float y = 0.0;
          vec2 uv = p / 2048.0 + 0.5; float rim = max( abs( uv.x - 0.5 ), abs( uv.y - 0.5 ) ), dep = mix( - texture2D( uH, clamp( uv, 0.002, 0.998 ) ).r, 24.0, smoothstep( 0.44, 0.498, rim ) );
          ${wv}
          y *= smoothstep( 0.2, 7.0, dep ) * ( 1.0 - smoothstep( 250.0, 700.0, distance( cameraPosition.xz, p ) ) );
          w.y += y; vWP = w; vDep = dep; gl_Position = projectionMatrix * viewMatrix * vec4( w, 1.0 );
        }`,
      fragmentShader: /* glsl */`
        varying vec3 vWP; varying float vDep;
        uniform sampler2D uNoise, uH, uLamp; uniform float uTime, uNight, uLampK, uRain; uniform vec3 uSunC, uAmb;
        ${FOG_GLSL} ${SKY_GLSL} ${SSR_GLSL}
        void main() {
          vec2 p = vWP.xz; vec2 uv = p / 2048.0 + 0.5;
          float rim = max( abs( uv.x - 0.5 ), abs( uv.y - 0.5 ) ), dep = mix( - texture2D( uH, clamp( uv, 0.002, 0.998 ) ).r, 24.0, smoothstep( 0.44, 0.498, rim ) );
          vec3 V = normalize( cameraPosition - vWP ); float dist = distance( cameraPosition, vWP );
          vec2 g = vec2( 0.0 ); ${dw}
          g *= smoothstep( 0.2, 7.0, dep ) / ( 1.0 + dist * 0.006 ) * ( 0.55 + 0.9 * texture2D( uNoise, p * 0.0031 + uTime * 0.0012 ).r );
          // two scrolling ripple layers, differentiated from the noise texture
          vec2 q1 = p * 0.045 + uTime * vec2( 0.012, 0.009 ), q2 = p * 0.13 - uTime * vec2( 0.017, -0.012 ); float e = 0.006;
          float a0 = texture2D( uNoise, q1 ).r, b0 = texture2D( uNoise, q2 ).a;
          vec2 r1 = vec2( texture2D( uNoise, q1 + vec2( e, 0.0 ) ).r - a0, texture2D( uNoise, q1 + vec2( 0.0, e ) ).r - a0 );
          vec2 r2 = vec2( texture2D( uNoise, q2 + vec2( e, 0.0 ) ).a - b0, texture2D( uNoise, q2 + vec2( 0.0, e ) ).a - b0 );
          float calm = 1.0 / ( 1.0 + dist * 0.004 );
          g += ( r1 * 1.5 + r2 * 1.2 ) * calm;
          if ( uRain > 0.05 && dist < 60.0 ) g += ( texture2D( uNoise, p * 1.4 + floor( uTime * 14.0 ) * 0.37 ).g - 0.5 ) * 0.22 * uRain;
          vec3 N = normalize( vec3( -g.x, 1.0, -g.y ) );
          float nv = max( dot( N, V ), 0.0 ), F = 0.025 + 0.975 * pow( max( 1.0 - nv, 0.0 ), 5.0 );
          vec3 R = reflect( -V, N ); R.y = abs( R.y );
          vec3 refl = skyBase( R );
          if ( uSSR > 0.5 ) { vec3 N2 = normalize( vec3( -g.x * 0.45, 1.0, -g.y * 0.45 ) ); vec3 R2 = reflect( -V, N2 ); R2.y = max( R2.y, 0.02 ); vec4 rf = sfSSR( vWP, R2, 1.2 ); refl = mix( refl, rf.rgb, rf.a * 0.85 * ( 1.0 - smoothstep( 500.0, 1100.0, dist ) ) ); }
          float murk = 1.0 - exp( -max( dep, 0.0 ) * 0.2 );
          vec3 light = uAmb + uSunC * max( uSun.y, 0.0 ) * 0.5;
          vec3 body = mix( vec3( 0.045, 0.40, 0.38 ), vec3( 0.004, 0.055, 0.095 ), murk ) * light;
          body += vec3( 0.02, 0.16, 0.13 ) * uSunC * pow( max( dot( V, -uSun ) * 0.5 + 0.5, 0.0 ), 3.0 ) * max( g.x + g.y + 0.05, 0.0 ) * 0.6;
          vec3 H = normalize( uSun + V ); float sp = pow( max( dot( N, H ), 0.0 ), 520.0 ) * 26.0 + pow( max( dot( N, H ), 0.0 ), 70.0 ) * 0.35;
          vec3 c = mix( body, refl, F ) + uSunC * sp * step( 0.0, uSun.y );
          // harbour lights smeared across the swell
          if ( uLampK > 0.01 ) { vec2 dir = -normalize( V.xz ); vec3 st = vec3( 0.0 ); for ( int i = 1; i <= 5; i ++ ) st += texture2D( uLamp, ( p + ( dir + g * 1.4 ) * float( i * i ) * 2.6 ) / 2048.0 + 0.5 ).rgb; c += st * uLampK * 0.2 * ( 0.35 + F ); }
          // surf
          vec2 pr = mat2( 0.809, 0.588, -0.588, 0.809 ) * p; // a second copy at another angle and scale hides the repeat
          float n = texture2D( uNoise, p * 0.06 + uTime * 0.01 ).r * 0.55 + texture2D( uNoise, pr * 0.0371 - uTime * 0.006 ).r * 0.45, n2 = texture2D( uNoise, p * 0.34 - uTime * 0.02 ).a * 0.6 + texture2D( uNoise, pr * 0.213 + uTime * 0.013 ).a * 0.4;
          float wide = texture2D( uNoise, pr * 0.0029 + 0.31 ).r;
          float edge = 1.0 - smoothstep( 0.0, 0.55 + n * 0.5, dep );
          float roll = smoothstep( 0.72, 0.98, sin( dep * 2.6 + uTime * 0.9 + n * 5.0 ) ) * ( 1.0 - smoothstep( 0.5, 3.4, dep ) );
          float cap = smoothstep( 0.58, 0.76, n * 0.6 + n2 * 0.4 + length( g ) * 0.4 + ( wide - 0.5 ) * 0.22 ) * smoothstep( 4.0, 10.0, dep ) * 0.25 * calm * ( 1.0 - smoothstep( 90.0, 420.0, dist ) );
          float foam = clamp( ( edge * 0.9 + roll * 0.8 ) * smoothstep( 0.25, 0.65, n2 + edge * 0.3 ) + cap, 0.0, 1.0 );
          c = mix( c, vec3( 0.85, 0.92, 0.95 ) * ( light * 0.85 ), foam );
          float al = max( clamp( 1.0 - exp( -max( dep, 0.0 ) * 1.3 ), 0.0, 1.0 ) * ( 0.72 + 0.28 * murk ), max( foam, F * 0.9 ) ) * smoothstep( -0.12, 0.06, dep );
          gl_FragColor = vec4( sfFog( c, vWP ), al );
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 1; scene.add(this.mesh);
  }
  update(cam, sky) {
    this.mesh.position.set(cam.position.x, 0, cam.position.z);
    this.mat.uniforms.uSunC.value.copy(sky.sun.color).multiplyScalar(Math.min(1.6, sky.sun.intensity * 0.32));
    this.mat.uniforms.uAmb.value.copy(sky.hemi.color).multiplyScalar(sky.hemi.intensity * 0.55);
  }
}
