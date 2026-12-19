import * as THREE from 'three'
import type { TerrainGrid } from '../world/terrain.ts'
import { Simplex2, smoothstep } from '../world/noise.ts'
import { LAKE_LEVEL } from '../world/road.ts'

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
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setIndex(new THREE.BufferAttribute(idx, 1))
  geo.computeVertexNormals()

  const nrm = geo.getAttribute('normal') as THREE.BufferAttribute
  const col = new Float32Array(nx * nz * 3)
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
    col[k * 3] = tmp.r
    col[k * 3 + 1] = tmp.g
    col[k * 3 + 2] = tmp.b
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  geo.computeBoundingSphere()

  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.receiveShadow = true
  mesh.castShadow = false
  return mesh
}
