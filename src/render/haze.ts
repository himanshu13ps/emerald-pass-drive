import * as THREE from 'three'

/**
 * Replaces three.js's fog with directional haze: warm and bright looking
 * toward the low sun, cooler and bluer looking away from it, and thinner
 * looking up. Must run before any material compiles.
 */
export function installHaze(sunDir: THREE.Vector3, toward: number, away: number): void {
  const lin = (hex: number) => new THREE.Color(hex) // Color() stores linear values
  const v3 = (c: THREE.Color) => `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`
  const s = sunDir.clone().normalize()
  const sun = `vec3(${s.x.toFixed(4)}, ${s.y.toFixed(4)}, ${s.z.toFixed(4)})`

  THREE.ShaderChunk.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogView;
#endif`
  THREE.ShaderChunk.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogView = mvPosition.xyz;
#endif`
  THREE.ShaderChunk.fog_pars_fragment = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogView;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif`
  THREE.ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  vec3 hazeDir = normalize( ( vec4( vFogView, 0.0 ) * viewMatrix ).xyz );
  float hazeDist = length( vFogView );
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * hazeDist * hazeDist );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, hazeDist );
  #endif
  fogFactor *= mix( 1.0, 0.45, clamp( hazeDir.y * 3.0, 0.0, 1.0 ) );
  float hazeSun = pow( max( dot( hazeDir, ${sun} ), 0.0 ), 5.0 );
  vec3 hazeColor = mix( ${v3(lin(away))}, ${v3(lin(toward))}, hazeSun );
  hazeColor = mix( hazeColor, fogColor, 0.35 );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, hazeColor, fogFactor );
#endif`
}
