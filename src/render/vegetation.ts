import * as THREE from 'three'
import { type TerrainGrid, TerrainModel, LAKE } from '../world/terrain.ts'
import { type RoadSamples, LAKE_LEVEL, STRETCHES } from '../world/road.ts'
import { Simplex2, mulberry32, smoothstep } from '../world/noise.ts'

/**
 * Grey-box trees: instanced conifers and broadleaf trees, densest along the
 * forest climb, scattered through the meadows, thinning out above the
 * treeline. Real tree models replace these in a later block.
 */
export function buildTrees(grid: TerrainGrid, road: RoadSamples, count = 9000): THREE.Group {
  const group = new THREE.Group()
  const rand = mulberry32(7)
  const noise = new Simplex2(31)
  const forestFrom = STRETCHES[1].from * road.length
  const forestTo = STRETCHES[2].from * road.length
  const startY = road.y[0]

  const conifers: THREE.Matrix4[] = []
  const broadleaf: THREE.Matrix4[] = []
  const tint: THREE.Color[] = []
  const tintB: THREE.Color[] = []
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const span = { x: (grid.nx - 1) * grid.spacing, z: (grid.nz - 1) * grid.spacing }

  let tries = 0
  while (conifers.length + broadleaf.length < count && tries < count * 30) {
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

    const conifer = rand() < 0.7 + (y - startY) / 600
    const h = conifer ? 12 + rand() * 14 : 8 + rand() * 8
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2)
    m.compose(new THREE.Vector3(x, y - 0.3, z), q, new THREE.Vector3(h * 0.32 * (0.8 + rand() * 0.4), h, h * 0.32 * (0.8 + rand() * 0.4)))
    const c = new THREE.Color().setHSL(conifer ? 0.3 + rand() * 0.06 : 0.2 + rand() * 0.08, 0.45 + rand() * 0.15, conifer ? 0.16 + rand() * 0.06 : 0.25 + rand() * 0.08)
    if (conifer) { conifers.push(m.clone()); tint.push(c) } else { broadleaf.push(m.clone()); tintB.push(c) }
  }

  // Conifer: a trunk plus three stacked cones, merged into one unit-height shape.
  const parts: THREE.BufferGeometry[] = []
  const trunk = new THREE.CylinderGeometry(0.05, 0.08, 0.3, 6).translate(0, 0.15, 0)
  parts.push(trunk)
  for (const [y, r, h] of [[0.32, 0.5, 0.42], [0.52, 0.4, 0.36], [0.72, 0.28, 0.3]] as const) {
    parts.push(new THREE.ConeGeometry(r, h, 8).translate(0, y + h / 2 - 0.1, 0))
  }
  const coniferGeo = mergeSimple(parts)
  const broadGeo = mergeSimple([
    new THREE.CylinderGeometry(0.05, 0.08, 0.45, 6).translate(0, 0.22, 0),
    new THREE.IcosahedronGeometry(0.55, 1).scale(1, 0.75, 1).translate(0, 0.72, 0),
  ])
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, vertexColors: false })

  for (const [geo, list, colors] of [[coniferGeo, conifers, tint], [broadGeo, broadleaf, tintB]] as const) {
    const inst = new THREE.InstancedMesh(geo, mat, list.length)
    list.forEach((mm, i) => { inst.setMatrixAt(i, mm); inst.setColorAt(i, colors[i]) })
    inst.castShadow = true
    inst.receiveShadow = true
    inst.computeBoundingSphere()
    group.add(inst)
  }
  return group
}

function mergeSimple(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = []
  const nrm: number[] = []
  const idx: number[] = []
  let base = 0
  for (const g0 of geos) {
    const g = g0.index ? g0 : g0
    const p = g.getAttribute('position')
    const n = g.getAttribute('normal')
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i))
      nrm.push(n.getX(i), n.getY(i), n.getZ(i))
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(g.index.getX(i) + base)
    else for (let i = 0; i < p.count; i++) idx.push(i + base)
    base += p.count
  }
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3))
  out.setIndex(idx)
  return out
}
