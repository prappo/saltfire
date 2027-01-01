import * as THREE from 'three';

/**
 * Where shadows fall is decided by one question for every dot on the screen: is
 * something else nearer to the sun? Graphics chips can answer it by themselves,
 * softened at the edges. Some drivers get it wrong, though (Apple's simulated iPad
 * says "in shade" every time), and then the whole island is dark. So the game
 * first asks a question it knows the answer to, and compares by hand if need be.
 */
export function comparesDepth(r) {
  const cam = new THREE.Camera(), scene = new THREE.Scene(), quad = new THREE.Mesh(new THREE.PlaneGeometry(1, 2).translate(-0.5, 0, 0)), map = shadeMap(8, 8, true), out = new THREE.WebGLRenderTarget(2, 1, { depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), px = new Uint8Array(8), all = [quad.geometry, map, map.depthTexture, out]; quad.frustumCulled = false; scene.add(quad);
  const paint = (vertexShader, fragmentShader, uniforms, to) => { quad.material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, depthWrite: true, depthTest: to === map }); all.push(quad.material); r.setRenderTarget(to); r.clear(); r.render(scene, cam); };
  try {
    paint('void main() { gl_Position = vec4( position.xy, -0.5, 1.0 ); }', 'void main() { gl_FragColor = vec4( 1.0 ); }', {}, map); // left half: something near, right half: nothing
    all.push(quad.geometry = new THREE.PlaneGeometry(2, 2)); paint('void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }', 'uniform sampler2DShadow tD; void main() { gl_FragColor = vec4( texture( tD, vec3( gl_FragCoord.x < 1.0 ? 0.25 : 0.75, 0.5, 0.5 ) ) ); }', { tD: { value: map.depthTexture } }, out);
    r.readRenderTargetPixels(out, 0, 0, 2, 1, px); return px[0] < 90 && px[4] > 165;
  } catch (e) { console.warn(e); return false; } finally { r.setRenderTarget(null); for (const q of all) q.dispose(); }
}

/** Only the depths are ever looked at. Left alone, three.js keeps a full-colour picture beside them that is as large again, and writes it anew for every frame. */
export function shadeMap(w, h, hardware) {
  const m = new THREE.WebGLRenderTarget(w, h, { format: THREE.RedFormat, generateMipmaps: false }), d = (m.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedShortType)); d.format = THREE.DepthFormat; d.compareFunction = hardware ? THREE.LessEqualCompare : null; d.minFilter = d.magFilter = hardware ? THREE.LinearFilter : THREE.NearestFilter; d.name = 'shadows'; return m;
}

// The light way, for tablets: pick one of the two maps and look once, where the chip blends four neighbours by itself.
{
  const C = THREE.ShaderChunk, f = C.shadowmap_pars_fragment, head = 'vec4 shadowWorldPosition = vec4( vSunShadowWorldPosition.xyz', a = f.indexOf(head), b = f.indexOf('return shadow;', a);
  if (a > 0) C.shadowmap_pars_fragment = `${f.slice(0, a)}
    #if defined( SF_LITE ) && defined( SHADOWMAP_TYPE_PCF )
      float z = vSunShadowWorldPosition.w; if ( z > sunShadowCascade[ 1 ].y ) return 1.0;
      vec4 P = vec4( vSunShadowWorldPosition.xyz + vSunShadowWorldNormal * sunLightShadows[ 0 ].shadowNormalBias, 1.0 ); bool near = z < sunShadowCascade[ 0 ].y;
      vec3 q = near ? ( sunShadowMatrix[ 0 ] * P ).xyz : ( sunShadowMatrix[ 1 ] * P ).xyz; q.z += sunLightShadows[ 0 ].shadowBias;
      float s = texture( shadowMap, q ); return near ? s : mix( s, 1.0, smoothstep( sunShadowCascade[ 1 ].z, sunShadowCascade[ 1 ].y, z ) );
    #else
    ${f.slice(a, b)}return shadow;
    #endif
${f.slice(b + 'return shadow;'.length)}`;
}

// the comparison by hand: nine neighbours, each counting for as much of it as lies within one dot of this point
{
  const C = THREE.ShaderChunk, from = C.shadowmap_pars_fragment.indexOf('float depth = textureLod( shadowMap, shadowCoord.xy, 0.0 ).r;'), end = '#endif', to = C.shadowmap_pars_fragment.indexOf(end, from) + end.length;
  if (from > 0) C.shadowmap_pars_fragment = C.shadowmap_pars_fragment.slice(0, from) + `
    vec2 sp = shadowCoord.xy * shadowMapSize - 1.0, sb = floor( sp ), sf = sp - sb, st = 1.0 / shadowMapSize; sb = ( sb + 0.5 ) * st;
    vec3 wx = vec3( 1.0 - sf.x, 1.0, sf.x ), wy = vec3( 1.0 - sf.y, 1.0, sf.y ); shadow = 0.0;
    for ( int j = 0; j < 3; j ++ ) for ( int i = 0; i < 3; i ++ ) shadow += wx[ i ] * wy[ j ] * step( shadowCoord.z, textureLod( shadowMap, sb + vec2( float( i ), float( j ) ) * st, 0.0 ).r );
    shadow *= 0.25;
` + C.shadowmap_pars_fragment.slice(to);
}
