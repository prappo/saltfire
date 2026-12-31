import * as THREE from 'three';
import { HALF, CITY_Y, ROAD, VOLCANO, natural, coast, edges, curbAt, cityRect } from './layout.js';
import { clamp, lerp, smooth, fbm } from '../core/util.js';
import { patch } from '../gfx/materials.js';

/** Height field: 513 x 513 samples, 4 m apart. The mesh and the physics share it exactly. */
export const N = 513, CELL = 4;
const H = new Float32Array(N * N), RD = new Float32Array(N * N).fill(99);
const inRect = (x, z, m = 0) => x > cityRect.x0 - m && x < cityRect.x1 + m && z > cityRect.z0 - m && z < cityRect.z1 + m;

export function buildHeights() {
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) H[j * N + i] = natural(i * CELL - HALF, j * CELL - HALF);

  // Cut roads into the land: flat under the carriageway, eased back to the slope beside it.
  const flat = 5.8, ease = 24, bestY = new Float32Array(N * N);
  for (const e of edges) {
    const hw = ROAD[e.type].hw, R = hw + flat + ease;
    for (let k = 0; k < e.pts.length - 1; k++) {
      const a = e.pts[k], b = e.pts[k + 1]; if (a.br || b.br) continue;
      const i0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - R + HALF) / CELL)), i1 = Math.min(N - 1, Math.ceil((Math.max(a.x, b.x) + R + HALF) / CELL));
      const j0 = Math.max(0, Math.floor((Math.min(a.z, b.z) - R + HALF) / CELL)), j1 = Math.min(N - 1, Math.ceil((Math.max(a.z, b.z) + R + HALF) / CELL));
      const dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz || 1;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = i * CELL - HALF, z = j * CELL - HALF, t = clamp(((x - a.x) * dx + (z - a.z) * dz) / L2);
        const d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t) - hw, q = j * N + i;
        if (d < RD[q]) { RD[q] = d; if (!e.grid) bestY[q] = lerp(a.y, b.y, t); else bestY[q] = CITY_Y - 0.12; }
      }
    }
  }
  for (let q = 0; q < N * N; q++) if (RD[q] < flat + ease) H[q] = lerp(bestY[q], H[q], smooth(flat, flat + ease, RD[q]));
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = i * CELL - HALF, z = j * CELL - HALF; if (inRect(x, z, -0.5)) H[j * N + i] = CITY_Y - 0.14;
  }
}

/** Terrain height using the same triangle split as the mesh. */
export function heightAt(x, z) {
  let fx = (x + HALF) / CELL, fz = (z + HALF) / CELL;
  fx = fx < 0 ? 0 : fx > N - 1.001 ? N - 1.001 : fx; fz = fz < 0 ? 0 : fz > N - 1.001 ? N - 1.001 : fz;
  const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, q = j * N + i;
  const h00 = H[q], h11 = H[q + N + 1];
  if (u > v) { const h10 = H[q + 1]; return h00 + (h10 - h00) * u + (h11 - h10) * v; }
  const h01 = H[q + N]; return h00 + (h01 - h00) * v + (h11 - h01) * u;
}
/** Walkable ground: terrain outside town, road and pavement levels inside it. */
export function groundAt(x, z) { return inRect(x, z) ? CITY_Y + curbAt(x, z) : heightAt(x, z); }
export function slopeAt(x, z) { const e = 3; return Math.hypot(heightAt(x + e, z) - heightAt(x - e, z), heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e); }
export function groundNormal(x, z, v) {
  if (inRect(x, z)) return v.set(0, 1, 0);
  const e = 1.2; return v.set(heightAt(x - e, z) - heightAt(x + e, z), 2 * e, heightAt(x, z - e) - heightAt(x, z + e)).normalize();
}
/** Metres from the nearest carriageway edge (capped). */
export function roadDist(x, z) {
  const i = clamp(Math.round((x + HALF) / CELL), 0, N - 1), j = clamp(Math.round((z + HALF) / CELL), 0, N - 1); return RD[j * N + i];
}
export const isTown = (x, z, m = 0) => inRect(x, z, m);

export function biomeAt(x, z, h, sl) {
  const s = -coast(x, z), r = Math.hypot(x - VOLCANO.x, z - VOLCANO.z);
  const strand = z > 522 && x < 250 && x > -560;
  let sand = strand ? 1 : 1 - smooth(1.6, 3.4, h + (fbm(x * 0.05, z * 0.05, 2) - 0.5) * 2);
  const ash = x < 640 ? 1 - smooth(120, 300, r + (fbm(x * 0.013, z * 0.013, 3) - 0.5) * 150) : 0;
  const rock = Math.max(smooth(0.5, 0.95, sl), s < 26 && !strand && h > 1.5 ? smooth(0.3, 0.6, sl) : 0);
  const lush = clamp(1.25 - ash - Math.max(0, h - 60) / 150);
  return [sand * (1 - rock), rock, ash * (1 - sand), lush];
}

const TERRAIN = /* glsl */`
vec2 p = vWP.xz; vec4 b = vB;
float n1 = texture2D( uNoise, p * 0.011 ).r, n2 = texture2D( uNoise, p * 0.057 ).a, n4 = texture2D( uNoise, p * 0.29 ).r, n3 = texture2D( uNoise, p * 0.83 ).g;
float near = 1.0 - smoothstep( 25.0, 90.0, distance( cameraPosition, vWP ) );
float dry = smoothstep( 0.32, 0.72, n1 + ( 1.0 - b.w ) * 0.45 + ( n2 - 0.5 ) * 0.3 );
vec3 grass = mix( vec3( 0.042, 0.098, 0.022 ), vec3( 0.17, 0.155, 0.05 ), dry ) * ( 0.62 + 0.55 * n2 + 0.32 * n4 );
grass *= mix( 1.0, 0.78 + 0.44 * n3, near );
// golden beaches everywhere except in the shadow of the volcano, where the sand is black
float gold = smoothstep( 540.0, 760.0, distance( p, vec2( ${VOLCANO.x.toFixed(1)}, ${VOLCANO.z.toFixed(1)} ) ) + ( n1 - 0.5 ) * 160.0 );
vec2 pr = mat2( 0.809, 0.588, -0.588, 0.809 ) * p, ps = mat2( 0.454, -0.891, 0.891, 0.454 ) * p; float n6 = texture2D( uNoise, pr * 0.037 ).r * 0.55 + texture2D( uNoise, ps * 0.093 ).a * 0.45; // turned copies hide the repeat
vec3 sand = mix( mix( vec3( 0.026, 0.026, 0.031 ), vec3( 0.075, 0.07, 0.074 ), n1 * 0.5 + n4 * 0.5 ), mix( vec3( 0.37, 0.265, 0.14 ), vec3( 0.58, 0.44, 0.255 ), n1 * 0.3 + n6 * 0.45 + mix( 0.5, n4, near ) * 0.25 ), gold );
sand *= mix( 1.0, 0.8 + 0.4 * n3, near );
float strata = 0.5 + 0.5 * sin( vWP.y * 1.5 + n1 * 9.0 + n2 * 3.0 );
vec3 rock = mix( vec3( 0.045, 0.042, 0.046 ), vec3( 0.15, 0.135, 0.13 ), n2 * 0.55 + strata * 0.45 ) * ( 0.75 + 0.5 * n4 );
vec3 ash = mix( vec3( 0.04, 0.035, 0.038 ), vec3( 0.15, 0.085, 0.066 ), smoothstep( 0.3, 0.75, n1 * 0.7 + n2 * 0.3 ) ) * ( 0.7 + 0.6 * n4 );
float ws = smoothstep( 0.32, 0.68, b.x + ( n4 - 0.5 ) * 0.4 ), wr = smoothstep( 0.3, 0.62, b.y + ( n2 - 0.5 ) * 0.5 ), wa = smoothstep( 0.3, 0.7, b.z + ( n2 - 0.5 ) * 0.5 );
vec3 c = mix( grass, ash, wa ); c = mix( c, sand, ws ); c = mix( c, rock, wr );
sfR = mix( 0.95, 0.72, ws );
// tide line: dark, glossy and slightly foamy where waves have just been
float wl = 0.55 + 0.3 * sin( uTime * 0.55 + n1 * 5.0 ), wetS = 1.0 - smoothstep( wl, wl + 0.7, vWP.y );
c *= mix( 1.0, 0.5, wetS ); sfR = mix( sfR, 0.16, wetS * ws );
if ( ws > 0.5 && near > 0.0 ) c += step( 0.992, n3 ) * mix( 0.22, 0.12, gold ) * near;
diffuseColor.rgb = c; sfM = 0.0;
// glowing fissures inside the crater
float inner = 1.0 - smoothstep( 62.0, 92.0, distance( p, vec2( ${VOLCANO.x.toFixed(1)}, ${VOLCANO.z.toFixed(1)} ) ) );
if ( inner > 0.0 ) { float ck = texture2D( uNoise, p * 0.03 ).b; float gl = ( 1.0 - smoothstep( 0.0, 0.16, ck ) ) * inner * smoothstep( 158.0, 122.0, vWP.y ); sfE = vec3( 3.4, 0.7, 0.08 ) * gl * ( 0.6 + 0.4 * sin( uTime * 1.4 + n1 * 12.0 ) ) * uLava; }
`;

export function buildTerrainMesh(scene, renderLayers) {
  const mat = patch(new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 }), {
    key: 'terrain', wet: 0.5,
    vPars: 'attribute vec4 aB; varying vec4 vB;', vMain: 'vB = aB;',
    fPars: `varying vec4 vB;
      vec3 sfBump( vec3 n, float h ) { vec3 dx = dFdx( - vViewPosition ), dy = dFdy( - vViewPosition ); vec3 r1 = cross( dy, n ), r2 = cross( n, dx ); float det = dot( dx, r1 ); vec3 g = sign( det ) * ( dFdx( h ) * r1 + dFdy( h ) * r2 ); return normalize( abs( det ) * n - g ); }`,
    fColor: TERRAIN,
    fNormal: 'if ( near > 0.01 ) normal = sfBump( normal, ( n4 * 0.22 + n3 * 0.02 ) * near * ( 1.0 - 0.8 * wetS ) );',
  });
  const group = new THREE.Group(); group.name = 'terrain';
  const S = 32, C = (N - 1) / S, idx = [];
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const a = j * (S + 1) + i, b = a + 1, c = a + S + 1, d = c + 1; idx.push(a, d, b, a, c, d); }
  const index = new THREE.Uint16BufferAttribute(idx, 1);
  const at = (i, j) => H[clamp(j, 0, N - 1) * N + clamp(i, 0, N - 1)];
  for (let cj = 0; cj < C; cj++) for (let ci = 0; ci < C; ci++) {
    const n = (S + 1) * (S + 1), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), bio = new Float32Array(n * 4); let q = 0, top = -99;
    for (let j = 0; j <= S; j++) for (let i = 0; i <= S; i++, q++) {
      const gi = ci * S + i, gj = cj * S + j, x = gi * CELL - HALF, z = gj * CELL - HALF, h = at(gi, gj); if (h > top) top = h;
      const nx = at(gi - 1, gj) - at(gi + 1, gj), nz = at(gi, gj - 1) - at(gi, gj + 1), l = Math.hypot(nx, 2 * CELL, nz);
      pos.set([x, h, z], q * 3); nor.set([nx / l, (2 * CELL) / l, nz / l], q * 3);
      bio.set(biomeAt(x, z, h, Math.hypot(nx, nz) / (2 * CELL)), q * 4);
    }
    if (top < -17) continue; // open sea floor
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('aB', new THREE.BufferAttribute(bio, 4));
    g.setIndex(index); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.castShadow = top > 26; m.matrixAutoUpdate = false; group.add(m);
  }
  scene.add(group);
  return group;
}

/** Heights as a filterable texture, for water depth and the map. */
export function heightTexture() {
  const d = new Uint16Array(N * N); for (let i = 0; i < N * N; i++) d[i] = THREE.DataUtils.toHalfFloat(H[i]);
  const t = new THREE.DataTexture(d, N, N, THREE.RedFormat, THREE.HalfFloatType);
  t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}
