// Rapier physics world: terrain heightfield, road surface trimesh, car.
import RAPIER from '@dimforge/rapier3d-compat'
import type { TerrainGrid } from '../world/terrain.ts'
import { type RoadSamples, ROAD_HALF_WIDTH, SHOULDER } from '../world/road.ts'

export { RAPIER }

export async function initPhysics(): Promise<void> {
  await RAPIER.init()
}

export function createWorld(): RAPIER.World {
  return new RAPIER.World({ x: 0, y: -9.81, z: 0 })
}

export function addTerrainCollider(world: RAPIER.World, g: TerrainGrid): void {
  // Rapier wants heights column-major with rows along z: index = ix * nz + iz.
  const { nx, nz } = g
  const h = new Float32Array(nx * nz)
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) h[ix * nz + iz] = g.heights[iz * nx + ix]
  }
  const sx = (nx - 1) * g.spacing
  const sz = (nz - 1) * g.spacing
  const desc = RAPIER.ColliderDesc.heightfield(nz - 1, nx - 1, h, { x: sx, y: 1, z: sz })
    .setTranslation(g.x0 + sx / 2, 0, g.z0 + sz / 2)
    .setFriction(0.9)
  world.createCollider(desc)
}

/** Cross-section offsets of the drivable surface, left to right (m). */
export const ROAD_SECTION = [
  -(ROAD_HALF_WIDTH + SHOULDER), -ROAD_HALF_WIDTH, 0, ROAD_HALF_WIDTH, ROAD_HALF_WIDTH + SHOULDER,
]

/** Right-hand horizontal normal of the road at sample i. */
export function roadRight(road: RoadSamples, i: number): [number, number] {
  // Tangent (tx, tz) rotated: right = (-tz, tx) when z points south and x east.
  return [-road.tz[i], road.tx[i]]
}

export function roadSurfaceVertices(road: RoadSamples): { positions: Float32Array; indices: Uint32Array } {
  const cols = ROAD_SECTION.length
  const positions = new Float32Array(road.count * cols * 3)
  for (let i = 0; i < road.count; i++) {
    const [rx, rz] = roadRight(road, i)
    for (let c = 0; c < cols; c++) {
      const o = ROAD_SECTION[c]
      // Shoulders drop slightly so the edge reads as a kerb line.
      const dy = Math.abs(o) > ROAD_HALF_WIDTH ? -0.05 : 0
      const k = (i * cols + c) * 3
      positions[k] = road.x[i] + rx * o
      positions[k + 1] = road.y[i] + dy
      positions[k + 2] = road.z[i] + rz * o
    }
  }
  const quads = (road.count - 1) * (cols - 1)
  const indices = new Uint32Array(quads * 6)
  let q = 0
  for (let i = 0; i < road.count - 1; i++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = i * cols + c
      const b = a + 1
      const d = a + cols
      const e = d + 1
      // Counter-clockwise seen from above (+y), so normals point up.
      indices[q++] = a; indices[q++] = b; indices[q++] = d
      indices[q++] = b; indices[q++] = e; indices[q++] = d
    }
  }
  return { positions, indices }
}

export function addRoadCollider(world: RAPIER.World, road: RoadSamples): void {
  const { positions, indices } = roadSurfaceVertices(road)
  world.createCollider(RAPIER.ColliderDesc.trimesh(positions, indices).setFriction(1.0))
  world.createCollider(RAPIER.ColliderDesc.trimesh(...apronVertices(road)).setFriction(0.8))
}

/**
 * Physics-only ramps from each shoulder edge down to just below the verge,
 * so wheels and the floor pan roll back onto the road instead of catching
 * on its edge. Never drawn: the terrain sits on top of them.
 */
export function apronVertices(road: RoadSamples): [Float32Array, Uint32Array] {
  const edge = ROAD_HALF_WIDTH + SHOULDER
  const section: Array<[number, number]> = [[-(edge + 2.5), -0.4], [-edge, -0.05], [edge, -0.05], [edge + 2.5, -0.4]]
  const cols = section.length
  const positions = new Float32Array(road.count * cols * 3)
  for (let i = 0; i < road.count; i++) {
    const [rx, rz] = roadRight(road, i)
    section.forEach(([o, dy], c) => {
      const k = (i * cols + c) * 3
      positions[k] = road.x[i] + rx * o
      positions[k + 1] = road.y[i] + dy
      positions[k + 2] = road.z[i] + rz * o
    })
  }
  // Only the two outer strips (columns 0-1 and 2-3); the road covers the middle.
  const indices = new Uint32Array((road.count - 1) * 2 * 6)
  let q = 0
  for (let i = 0; i < road.count - 1; i++) {
    for (const c of [0, 2]) {
      const a = i * cols + c
      const b = a + 1
      const d = a + cols
      const e = d + 1
      indices[q++] = a; indices[q++] = b; indices[q++] = d
      indices[q++] = b; indices[q++] = e; indices[q++] = d
    }
  }
  return [positions, indices]
}
