import * as THREE from 'three'
import { type TerrainGrid, TerrainModel, LAKE } from '../world/terrain.ts'
import { type RoadSamples, LAKE_LEVEL, STRETCHES } from '../world/road.ts'
import { Simplex2, mulberry32, smoothstep } from '../world/noise.ts'
import { instance } from './models.ts'
import { CARD_KINDS, cardGeometry } from './treeCards.ts'


/**
 * Instanced fir tree cards (see treeCards.ts), densest along the
 * forest climb, scattered through the meadows, thinning out above the
 * treeline.
 */
export function buildTrees(grid: TerrainGrid, road: RoadSamples, cardMaterial: THREE.Material, count = 9000): THREE.Group {
  const group = new THREE.Group()
  const rand = mulberry32(7)
  const noise = new Simplex2(31)
  const forestFrom = STRETCHES[1].from * road.length
  const forestTo = STRETCHES[2].from * road.length
  const startY = road.y[0]

  const lists: THREE.Matrix4[][] = Array.from({ length: CARD_KINDS }, () => [])
  const tints: THREE.Color[][] = Array.from({ length: CARD_KINDS }, () => [])
  let placed = 0
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const span = { x: (grid.nx - 1) * grid.spacing, z: (grid.nz - 1) * grid.spacing }

  let tries = 0
  while (placed < count && tries < count * 30) {
    tries++
    const x = grid.x0 + rand() * span.x
    const z = grid.z0 + rand() * span.z
    const ix = Math.round((x - grid.x0) / grid.spacing)
    const iz = Math.round((z - grid.z0) / grid.spacing)
    const d = grid.roadDist[iz * grid.nx + ix]
    if (d < 7.5) continue
    const y = TerrainModel.sample(grid, x, z)
    if (y < LAKE_LEVEL + 1.5 && Math.hypot((x - LAKE.cx) / LAKE.rx, (z - LAKE.cz) / LAKE.rz) < 1.4) continue
    const yx = TerrainModel.sample(grid, x + 2, z) - TerrainModel.sample(grid, x - 2, z)
    const yz = TerrainModel.sample(grid, x, z + 2) - TerrainModel.sample(grid, x, z - 2)
    const slope = Math.hypot(yx, yz) / 4
    if (slope > 0.9) continue
    // Density: forest patches from noise, plus a dense band along the forest climb.
    let density = smoothstep(0.05, 0.45, noise.fbm(x / 260, z / 260, 3)) * 0.8
    // Find which part of the road this is near (cheap: use nearest of a few samples).
    let nearest = 0
    let best = Infinity
    for (let i = 0; i < road.count; i += 25) {
      const dd = (road.x[i] - x) ** 2 + (road.z[i] - z) ** 2
      if (dd < best) { best = dd; nearest = i }
    }
    const along = nearest * road.step
    if (along > forestFrom - 60 && along < forestTo + 20 && d < 260) density = Math.max(density, 0.95)
    // Treeline and thinning on steep ground.
    const treeline = startY + 280 + noise.fbm(x / 300, z / 300, 2) * 40
    density *= 1 - smoothstep(treeline - 40, treeline, y)
    density *= 1 - smoothstep(0.5, 0.9, slope)
    // Keep the view open near the road in the meadows and by the lake.
    density *= along > forestFrom - 60 && along < forestTo + 20 ? 1 : smoothstep(10, 60, d) * 0.85 + 0.15
    if (rand() > density) continue
    placed++

    // Kind 0 is the tall dense fir, 1 the medium, 2 the sparse one; the
    // sparse fir is commoner high up and at the forest edge.
    const r = rand()
    const kind = r < 0.42 ? 0 : r < 0.8 ? 1 : 2
    const h = (kind === 0 ? 17 : 13) + rand() * (kind === 0 ? 9 : 8)
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2)
    const w = h * (0.9 + rand() * 0.2)
    m.compose(new THREE.Vector3(x, y - 0.15, z), q, new THREE.Vector3(w, h, w))
    // Per-tree tint: small shifts in brightness and warmth.
    const l = 0.85 + rand() * 0.3
    const c = new THREE.Color(l * (0.95 + rand() * 0.1), l, l * (0.92 + rand() * 0.08))
    lists[kind].push(m.clone())
    tints[kind].push(c)
  }

  for (let k = 0; k < CARD_KINDS; k++) {
    group.add(instance([{ geometry: cardGeometry(k), material: cardMaterial }], lists[k], { colors: tints[k] }))
  }
  return group
}
