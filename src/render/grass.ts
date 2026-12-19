import * as THREE from 'three'
import { type TerrainGrid, LAKE } from '../world/terrain.ts'
import { ROAD_HALF_WIDTH, SHOULDER, LAKE_LEVEL } from '../world/road.ts'
import { Simplex2, mulberry32, smoothstep } from '../world/noise.ts'

/**
 * GPU grass and wildflowers. A fixed set of instances lives in a square tile
 * that wraps around the camera, so the same blades reappear ahead as the car
 * drives on. The vertex shader reads the terrain height and a density value
 * from a float texture made from the terrain grid, and bends blades in a
 * travelling wind.
 */

/**
 * Two rings of grass, both centred ahead of the camera since grass behind it
 * is never seen. The near ring is dense with curved blades; it thins out
 * gradually with distance until it matches the far ring's density, and the
 * far ring fades in over the same band, so there is no visible edge. Clumps
 * drop out one by one (each has its own threshold) and grow in over a short
 * distance rather than popping.
 */
interface Tier {
  tile: number
  blades: number
  segs: number
  /** Full density out to the first radius, thinning to `thin` by the second (m). */
  thinFrom: [number, number]
  thin: number
  /** Fade in from this radius to the next (m); 0, 0 for no inner hole. */
  inner: [number, number]
  /** Fade out between these radii (m). */
  outer: [number, number]
  size: number
  /** How far ahead of the camera the tile is centred (m). */
  ahead: number
}
const NEAR: Tier = { tile: 76, blades: 10, segs: 2, thinFrom: [10, 32], thin: 0.15, inner: [0, 0], outer: [30, 37], size: 0.5, ahead: 14 }
const FAR: Tier = { tile: 170, blades: 6, segs: 1, thinFrom: [45, 80], thin: 0, inner: [24, 36], outer: [70, 82], size: 0.55, ahead: 60 }
/** Far-ring clumps per near-ring clump. */
const FAR_RATIO = 1.5

/** Height in R, grass density in G, one texel per terrain grid point. */
function fieldTexture(grid: TerrainGrid, startY: number): THREE.DataTexture {
  const { nx, nz, heights, roadDist, spacing } = grid
  const data = new Float32Array(nx * nz * 4)
  const noise = new Simplex2(53)
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const k = iz * nx + ix
      const h = heights[k]
      const x = grid.x0 + ix * spacing
      const z = grid.z0 + iz * spacing
      const hx = heights[k + (ix < nx - 1 ? 1 : 0)] - heights[k - (ix > 0 ? 1 : 0)]
      const hz = heights[k + (iz < nz - 1 ? nx : 0)] - heights[k - (iz > 0 ? nx : 0)]
      const slope = Math.hypot(hx, hz) / (2 * spacing)
      let d = smoothstep(ROAD_HALF_WIDTH + SHOULDER + 0.2, ROAD_HALF_WIDTH + SHOULDER + 1.6, roadDist[k])
      d *= 1 - smoothstep(0.55, 0.85, slope)
      d *= 1 - smoothstep(startY + 230, startY + 290, h)
      const lake = Math.hypot((x - LAKE.cx) / LAKE.rx, (z - LAKE.cz) / LAKE.rz)
      if (lake < 1.5) d *= smoothstep(LAKE_LEVEL + 0.2, LAKE_LEVEL + 0.9, h)
      d *= 0.55 + 0.45 * smoothstep(-0.4, 0.4, noise.fbm(x / 55, z / 55, 3))
      data[k * 4] = h
      data[k * 4 + 1] = d
    }
  }
  const tex = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat, THREE.FloatType)
  tex.minFilter = THREE.NearestFilter
  tex.magFilter = THREE.NearestFilter
  tex.needsUpdate = true
  return tex
}

/** A clump of tapered blades, one unit tall, with a base-to-tip colour ramp. */
function clumpGeometry(blades: number, seed: number, flower: boolean, segs: number): THREE.InstancedBufferGeometry {
  const rand = mulberry32(seed)
  const pos: number[] = []
  const col: number[] = []
  const idx: number[] = []
  const base = new THREE.Color(0x2c3a12)
  const tip = new THREE.Color(0x7f9a3a)
  const c = new THREE.Color()
  for (let b = 0; b < blades; b++) {
    const a = rand() * Math.PI * 2
    const r = Math.sqrt(rand()) * 0.45
    const cx = Math.cos(a) * r
    const cz = Math.sin(a) * r
    const face = rand() * Math.PI
    const fx = Math.cos(face)
    const fz = Math.sin(face)
    const h = 0.55 + rand() * 0.45
    const lean = (rand() - 0.5) * 0.4
    const w = 0.045 + rand() * 0.03
    const first = pos.length / 3
    for (let s = 0; s <= segs; s++) {
      const t = s / segs
      const half = w * (1 - t * 0.92)
      const y = t * h
      const ox = cx + Math.cos(a) * lean * t * t
      const oz = cz + Math.sin(a) * lean * t * t
      pos.push(ox - fx * half, y, oz - fz * half, ox + fx * half, y, oz + fz * half)
      c.copy(base).lerp(tip, Math.pow(t, 0.8))
      col.push(c.r, c.g, c.b, c.r, c.g, c.b)
    }
    for (let s = 0; s < segs; s++) {
      const i = first + s * 2
      idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2)
    }
  }
  if (flower) {
    // A small coloured head on a stem; the head colour comes from the instance.
    const first = pos.length / 3
    const y = 0.75
    const s = 0.07
    pos.push(-s, y, -s, s, y, -s, -s, y, s, s, y, s)
    for (let i = 0; i < 4; i++) col.push(-1, -1, -1)
    idx.push(first, first + 2, first + 1, first + 1, first + 2, first + 3)
    const f2 = pos.length / 3
    pos.push(-s, y - s, 0, s, y - s, 0, -s, y + s, 0, s, y + s, 0)
    for (let i = 0; i < 4; i++) col.push(-1, -1, -1)
    idx.push(f2, f2 + 1, f2 + 2, f2 + 1, f2 + 3, f2 + 2)
  }
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  // Grass lit as if facing the sky reads far softer than true blade normals.
  const nrm = new Float32Array(pos.length)
  for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3))
  g.setIndex(idx)
  return g
}

export interface Grass {
  group: THREE.Group
  update(camera: THREE.Camera, time: number): void
}

const PALETTE = [0xf4f1e6, 0xf2d34a, 0xa98be0, 0xe6e0f4, 0xf0a33c, 0xd9566a]

export function buildGrass(grid: TerrainGrid, startY: number, count: number): Grass {
  const field = fieldTexture(grid, startY)
  const uniforms = {
    uField: { value: field },
    uFieldOrigin: { value: new THREE.Vector2(grid.x0, grid.z0) },
    uFieldSpacing: { value: grid.spacing },
    uFieldSize: { value: new THREE.Vector2(grid.nx, grid.nz) },
    uDir: { value: new THREE.Vector2(0, -1) },
    uCam: { value: new THREE.Vector2() },
    uTime: { value: 0 },
  }
  const group = new THREE.Group()
  group.name = 'grass'

  const make = (n: number, seed: number, flower: boolean, tier: Tier) => {
    const TILE = tier.tile
    const geo = clumpGeometry(flower ? 3 : tier.blades, seed, flower, tier.segs)
    const rand = mulberry32(seed + 1)
    const off = new Float32Array(n * 4)
    const tint = new Float32Array(n * 3)
    const c = new THREE.Color()
    for (let i = 0; i < n; i++) {
      off[i * 4] = rand() * TILE
      off[i * 4 + 1] = rand() * TILE
      off[i * 4 + 2] = rand() * Math.PI * 2
      off[i * 4 + 3] = rand()
      if (flower) c.set(PALETTE[Math.floor(rand() * PALETTE.length)])
      else c.setRGB(0.85 + rand() * 0.3, 0.85 + rand() * 0.3, 0.8 + rand() * 0.2)
      c.toArray(tint, i * 3)
    }
    geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(off, 4))
    geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 3))
    geo.instanceCount = n
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide })
    mat.name = flower ? 'flowers' : 'grass'
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms)
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
attribute vec4 aOffset;
attribute vec3 aTint;
uniform sampler2D uField;
uniform vec2 uFieldOrigin;
uniform float uFieldSpacing;
uniform vec2 uFieldSize;
uniform vec2 uCam;
uniform vec2 uDir;
uniform float uTime;
vec2 fieldAt(vec2 p) {
  vec2 g = clamp((p - uFieldOrigin) / uFieldSpacing, vec2(0.0), uFieldSize - 1.001);
  ivec2 i = ivec2(floor(g));
  vec2 f = fract(g);
  vec2 a = texelFetch(uField, i, 0).rg;
  vec2 b = texelFetch(uField, i + ivec2(1, 0), 0).rg;
  vec2 c = texelFetch(uField, i + ivec2(0, 1), 0).rg;
  vec2 d = texelFetch(uField, i + ivec2(1, 1), 0).rg;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}`)
        .replace('#include <color_vertex>', `#include <color_vertex>
#ifdef USE_COLOR
  if (vColor.r < 0.0) vColor.rgb = aTint; else vColor.rgb *= aTint;
#endif`)
        .replace('#include <begin_vertex>', `
  // Wrap this instance into the tile centred just ahead of the camera.
  vec2 center = uCam + uDir * ${tier.ahead.toFixed(1)};
  vec2 wp = center + mod(aOffset.xy - center + ${(TILE / 2).toFixed(1)}, ${TILE.toFixed(1)}) - ${(TILE / 2).toFixed(1)};
  vec2 fld = fieldAt(wp);
  float dist = length(wp - uCam);
  float fade = mix(1.0, ${tier.thin.toFixed(2)}, smoothstep(${tier.thinFrom[0].toFixed(1)}, ${tier.thinFrom[1].toFixed(1)}, dist));
  fade *= 1.0 - smoothstep(${tier.outer[0].toFixed(1)}, ${tier.outer[1].toFixed(1)}, dist);
  ${tier.inner[1] > 0 ? `fade *= smoothstep(${tier.inner[0].toFixed(1)}, ${tier.inner[1].toFixed(1)}, dist);` : ''}
  float keep = clamp((fld.y * fade - aOffset.w) * 14.0, 0.0, 1.0);
  float scale = keep * (0.55 + 0.9 * fract(aOffset.w * 17.13)) * ${flower ? (tier.size * 1.4).toFixed(2) : tier.size.toFixed(2)};
  float ca = cos(aOffset.z), sa = sin(aOffset.z);
  vec3 transformed = vec3(ca * position.x - sa * position.z, position.y, sa * position.x + ca * position.z) * scale;
  // Wind: slow gusts rolling across the slope plus a quick flutter.
  float gust = sin(dot(wp, vec2(0.11, 0.07)) - uTime * 1.3) * 0.5 + 0.5;
  float flutter = sin(uTime * 4.1 + aOffset.w * 40.0) * 0.25;
  float bend = (0.12 + 0.28 * gust + flutter * 0.1) * position.y * position.y;
  transformed.xz += vec2(0.8, 0.6) * bend * scale;
  transformed.y -= bend * bend * 0.3 * scale;
  transformed += vec3(wp.x, fld.x - 0.05, wp.y);`)
    }
    const mesh = new THREE.Mesh(geo, mat)
    mesh.frustumCulled = false
    mesh.receiveShadow = true
    mesh.castShadow = false
    group.add(mesh)
  }
  // `count` is the near ring; the far ring is spread thinner over more ground.
  make(count, 101, false, NEAR)
  make(Math.round(count * 0.1), 202, true, NEAR)
  make(Math.round(count * FAR_RATIO), 303, false, FAR)
  make(Math.round(count * FAR_RATIO * 0.1), 404, true, FAR)

  const look = new THREE.Vector3()
  return {
    group,
    update(camera, time) {
      uniforms.uCam.value.set(camera.position.x, camera.position.z)
      camera.getWorldDirection(look)
      const len = Math.hypot(look.x, look.z) || 1
      uniforms.uDir.value.set(look.x / len, look.z / len)
      uniforms.uTime.value = time
    },
  }
}
