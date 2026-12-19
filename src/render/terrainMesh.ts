import * as THREE from 'three'
import type { TerrainGrid } from '../world/terrain.ts'
import { Simplex2, smoothstep } from '../world/noise.ts'
import { LAKE_LEVEL } from '../world/road.ts'
import type { GroundTextures } from './textures.ts'

const tmp = new THREE.Color()
const GRASS_A = new THREE.Color(0x4f7a2a)
const GRASS_B = new THREE.Color(0x6f8f34)
const MEADOW_GOLD = new THREE.Color(0x9a9a3c)
const FOREST_FLOOR = new THREE.Color(0x3a4a22)
const ROCK = new THREE.Color(0x6e6a62)
const ROCK_DARK = new THREE.Color(0x4c4843)
const SNOW = new THREE.Color(0xf2f4f7)
const SHORE = new THREE.Color(0x8a7f62)
const GRAVEL = new THREE.Color(0x7a7266)

/**
 * Builds a terrain mesh from a height grid. Colour comes from slope, height,
 * distance to the road and noise: a grey-box stand-in for proper materials.
 * `sink` lowers vertices inside a rectangle (used by the far mesh so it hides
 * under the detailed near mesh).
 */
export function buildTerrainMesh(
  g: TerrainGrid,
  tex: GroundTextures,
  sink?: { x0: number; z0: number; x1: number; z1: number; depth: number },
): THREE.Mesh {
  const { nx, nz, x0, z0, spacing, heights } = g
  const pos = new Float32Array(nx * nz * 3)
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const k = iz * nx + ix
      const x = x0 + ix * spacing
      const z = z0 + iz * spacing
      let y = heights[k]
      if (sink && x > sink.x0 && x < sink.x1 && z > sink.z0 && z < sink.z1) y -= sink.depth
      pos[k * 3] = x
      pos[k * 3 + 1] = y
      pos[k * 3 + 2] = z
    }
  }
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6)
  let q = 0
  for (let iz = 0; iz < nz - 1; iz++) {
    for (let ix = 0; ix < nx - 1; ix++) {
      const a = iz * nx + ix
      const b = a + 1
      const c = a + nx
      const d = c + 1
      idx[q++] = a; idx[q++] = c; idx[q++] = b
      idx[q++] = b; idx[q++] = c; idx[q++] = d
    }
  }
  const uv = new Float32Array(nx * nz * 2)
  for (let k = 0; k < nx * nz; k++) {
    uv[k * 2] = pos[k * 3] / 7
    uv[k * 2 + 1] = pos[k * 3 + 2] / 7
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  geo.setIndex(new THREE.BufferAttribute(idx, 1))
  geo.computeVertexNormals()

  const nrm = geo.getAttribute('normal') as THREE.BufferAttribute
  const col = new Float32Array(nx * nz * 3)
  // Texture layer weights: grass, forest floor, rock, gravel. Whatever is
  // left over (snow, lake shore) shows the flat vertex colour instead.
  const mix = new Float32Array(nx * nz * 4)
  const noise = new Simplex2(99)
  for (let k = 0; k < nx * nz; k++) {
    const x = pos[k * 3]
    const y = pos[k * 3 + 1]
    const z = pos[k * 3 + 2]
    const up = nrm.getY(k)
    const slope = Math.acos(Math.min(1, up)) // radians
    const n1 = noise.fbm(x / 60, z / 60, 3)
    const n2 = noise.fbm(x / 9, z / 9, 2)
    tmp.copy(GRASS_A).lerp(GRASS_B, 0.5 + 0.5 * n1)
    tmp.lerp(MEADOW_GOLD, smoothstep(0.2, 0.7, noise.fbm(x / 140 + 5, z / 140, 2)) * 0.45)
    tmp.lerp(FOREST_FLOOR, smoothstep(0.0, 0.5, noise.fbm(x / 200 - 3, z / 200 + 9, 3)) * 0.5)
    const rockT = smoothstep(0.55, 0.85, slope + n2 * 0.08)
    tmp.lerp(n2 > 0 ? ROCK : ROCK_DARK, rockT)
    const snowLine = 520 + n1 * 70
    const snowT = smoothstep(snowLine, snowLine + 60, y) * (1 - smoothstep(0.75, 1.0, slope))
    tmp.lerp(SNOW, snowT)
    if (y < LAKE_LEVEL + 1.2 && y > LAKE_LEVEL - 3) tmp.lerp(SHORE, 0.7)
    const d = g.roadDist[k]
    if (d < 6.5) tmp.lerp(GRAVEL, smoothstep(6.5, 4.4, d) * 0.85)
    tmp.offsetHSL(0, 0, n2 * 0.03)
    const forestT = smoothstep(0.0, 0.5, noise.fbm(x / 200 - 3, z / 200 + 9, 3)) * 0.8
    const shoreT = y < LAKE_LEVEL + 1.2 && y > LAKE_LEVEL - 3 ? 0.7 : 0
    const gravelT = d < 6.5 ? smoothstep(6.5, 4.4, d) * 0.9 : 0
    const flat = Math.max(snowT, shoreT * 0.6)
    let w0 = (1 - forestT) * (1 - rockT), w1 = forestT * (1 - rockT), w2 = rockT
    w0 *= 1 - gravelT; w1 *= 1 - gravelT; w2 *= 1 - gravelT
    const w3 = gravelT + shoreT * 0.4
    const sum = w0 + w1 + w2 + w3 || 1
    const keep = (1 - flat) / sum
    mix[k * 4] = w0 * keep
    mix[k * 4 + 1] = w1 * keep
    mix[k * 4 + 2] = w2 * keep
    mix[k * 4 + 3] = w3 * keep
    col[k * 3] = tmp.r
    col[k * 3 + 1] = tmp.g
    col[k * 3 + 2] = tmp.b
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  geo.setAttribute('aMix', new THREE.BufferAttribute(mix, 4))
  geo.computeBoundingSphere()

  const mat = groundMaterial(tex)
  const mesh = new THREE.Mesh(geo, mat)
  mesh.receiveShadow = true
  mesh.castShadow = false
  return mesh
}

/**
 * Ground material: four photo textures blended by the per-vertex weights,
 * projected from above (rock triplanar, so cliffs don't smear). Each layer
 * is sampled at two scales and mixed by a slow noise to hide tiling.
 */
function groundMaterial(tex: GroundTextures): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 })
  const uniforms = {
    tGrass: { value: tex.grass[0] }, nGrass: { value: tex.grass[1] },
    tForest: { value: tex.forest[0] }, nForest: { value: tex.forest[1] },
    tRock: { value: tex.rock[0] }, nRock: { value: tex.rock[1] },
    tGravel: { value: tex.gravel[0] }, nGravel: { value: tex.gravel[1] },
    tMacro: { value: detailTexture() },
  }
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 aMix;
varying vec4 vMix;
varying vec3 vGroundPos;
varying vec3 vGroundNormal;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vMix = aMix;
vGroundPos = (modelMatrix * vec4(position, 1.0)).xyz;
vGroundNormal = normalize(mat3(modelMatrix) * normal);`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D tGrass, nGrass, tForest, nForest, tRock, nRock, tGravel, nGravel, tMacro;
varying vec4 vMix;
varying vec3 vGroundPos;
varying vec3 vGroundNormal;
vec3 gNormal;
// Two scales of one texture, blended by slow noise, to break up repeats.
vec4 twoScale(sampler2D t, vec2 p, float size, float m) {
  vec4 a = texture2D(t, p / size);
  vec4 b = texture2D(t, p / (size * 3.7) + 0.37);
  return mix(a, b, 0.35 + 0.3 * m);
}
vec3 unpackN(vec4 c) { return c.xyz * 2.0 - 1.0; }`)
      .replace('#include <map_fragment>', `
  float macro = texture2D(tMacro, vGroundPos.xz / 190.0).g * 2.0 - 1.0;
  float m = clamp(texture2D(tMacro, vGroundPos.xz / 47.0).g * 3.0 - 2.0, 0.0, 1.0);
  vec2 p = vGroundPos.xz;
  vec3 gn = normalize(vGroundNormal);
  vec3 albedo = vec3(0.0);
  vec3 nPert = vec3(0.0);
  vec4 c;
  // The photos keep their detail but take their hue from the hand-tuned
  // vertex palette (each texture divided by its own mean colour).
  vec3 pal = vColor.rgb;
  if (vMix.x > 0.01) { c = twoScale(tGrass, p, 3.2, m); albedo += mix(c.rgb, pal * c.rgb / vec3(0.309, 0.227, 0.1), 0.8) * vMix.x; nPert += unpackN(twoScale(nGrass, p, 3.2, m)) * vMix.x; }
  if (vMix.y > 0.01) { c = twoScale(tForest, p, 3.5, m); albedo += mix(c.rgb, pal * 0.8 * c.rgb / vec3(0.144, 0.102, 0.058), 0.7) * vMix.y; nPert += unpackN(twoScale(nForest, p, 3.5, m)) * vMix.y; }
  if (vMix.z > 0.01) {
    // Triplanar for rock.
    vec3 bw = pow(abs(gn), vec3(4.0));
    bw /= bw.x + bw.y + bw.z;
    vec3 r = texture2D(tRock, vGroundPos.zy / 7.0).rgb * bw.x + texture2D(tRock, p / 7.0).rgb * bw.y + texture2D(tRock, vGroundPos.xy / 7.0).rgb * bw.z;
    albedo += mix(r, vec3(0.2, 0.195, 0.185) * r / vec3(0.156, 0.107, 0.034), 0.75) * vMix.z;
    nPert += unpackN(texture2D(nRock, p / 7.0)) * vMix.z * bw.y;
  }
  if (vMix.w > 0.01) { c = twoScale(tGravel, p, 2.5, m); albedo += c.rgb * vec3(0.85, 0.83, 0.8) * vMix.w; nPert += unpackN(twoScale(nGravel, p, 2.5, m)) * vMix.w; }
  float flat_ = clamp(1.0 - (vMix.x + vMix.y + vMix.z + vMix.w), 0.0, 1.0);
  albedo *= 1.0 + macro * 0.18;
  diffuseColor.rgb = albedo + vColor.rgb * flat_;
  gNormal = normalize(gn + vec3(nPert.x, 0.0, -nPert.y) * 0.8);
`)
      // Use only the flat colour path through vertex colours (handled above).
      .replace('#include <color_fragment>', '')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
normal = normalize((viewMatrix * vec4(gNormal, 0.0)).xyz);`)
  }
  return mat
}

let detail: THREE.Texture | null = null

/** Tiling ground detail (clumps and speckle), multiplied over the vertex colour. */
function detailTexture(): THREE.Texture {
  if (detail) return detail
  const size = 256
  const noise = new Simplex2(5)
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Tileable: sample noise on a torus.
      const a = (x / size) * Math.PI * 2
      const b = (y / size) * Math.PI * 2
      const nx = Math.cos(a) * 3, ny = Math.sin(a) * 3, nz = Math.cos(b) * 3, nw = Math.sin(b) * 3
      const v = noise.fbm(nx + nz * 0.7, ny + nw * 0.7, 4) * 0.6 + noise.fbm(nx * 4 + nw, ny * 4 - nz, 2) * 0.4
      const g = 205 + v * 50
      const k = (y * size + x) * 4
      data[k] = g * 0.98
      data[k + 1] = g
      data[k + 2] = g * 0.94
      data[k + 3] = 255
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.generateMipmaps = true
  tex.anisotropy = 8
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  detail = tex
  return tex
}
