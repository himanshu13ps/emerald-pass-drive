// Procedural terrain built around the road: a valley floor that follows the
// road's climb, ridged mountains that rise with distance from it, a lake
// basin, and a carved road bed. Pure functions so tests can run in Node.

import { Simplex2, smoothstep, lerp } from './noise.ts'
import { type RoadSamples, ROAD_HALF_WIDTH, SHOULDER, LAKE_LEVEL } from './road.ts'

export const LAKE = { cx: 432, cz: -805, rx: 118, rz: 195, depth: 12 }

/** Road bed sits this far below the road surface mesh. */
const BED_DROP = 0.16
/** Width over which cut and fill slopes blend back into natural ground. */
const CARVE_FALLOFF = 16

export interface TerrainGrid {
  nx: number
  nz: number
  x0: number
  z0: number
  spacing: number
  /** Heights, row-major: index = iz * nx + ix. */
  heights: Float32Array
  /** Horizontal distance to the road centreline (m). */
  roadDist: Float32Array
}

export class TerrainModel {
  private readonly noise = new Simplex2(1977)
  private readonly detail = new Simplex2(4242)
  private readonly coarse: { x: Float32Array; z: Float32Array; y: Float32Array }

  readonly road: RoadSamples

  constructor(road: RoadSamples) {
    this.road = road
    const stride = Math.round(10 / road.step)
    const n = Math.ceil(road.count / stride)
    const x = new Float32Array(n)
    const z = new Float32Array(n)
    const y = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const k = Math.min(road.count - 1, i * stride)
      x[i] = road.x[k]
      z[i] = road.z[k]
      y[i] = road.y[k]
    }
    this.coarse = { x, z, y }
  }

  /** Approximate distance to the road and the road height there (coarse, ~5 m). */
  coarseNearest(px: number, pz: number): { d: number; y: number; regional: number } {
    const { x, z, y } = this.coarse
    let best = Infinity
    let by = 0
    let wsum = 0
    let ysum = 0
    for (let i = 0; i < x.length; i++) {
      const dx = px - x[i]
      const dz = pz - z[i]
      const d2 = dx * dx + dz * dz
      if (d2 < best) {
        best = d2
        by = y[i]
      }
      const w = 1 / (d2 + 400) ** 1.5
      wsum += w
      ysum += w * y[i]
    }
    return { d: Math.sqrt(best), y: by, regional: ysum / wsum }
  }

  /** Natural ground height, before the road is carved in. */
  natural(px: number, pz: number, d: number, regional: number): number {
    const n = this.noise
    // Valley floor follows the road's climb, with gentle rolling meadows.
    let h = regional + n.fbm(px / 260, pz / 260, 4) * 6 * smoothstep(8, 70, d)
    // Hillsides rising from the valley.
    const hills = 0.5 + 0.5 * n.fbm(px / 520 + 11, pz / 520 - 7, 4)
    h += Math.pow(smoothstep(20, 600, d), 1.4) * (80 + 160 * hills)
    // Big ridged mountains in the distance, with snow on the tops.
    const ridge = n.ridged(px / 1700 + 3.1, pz / 1700 + 8.7, 6)
    const massif = 0.5 + 0.5 * n.fbm(px / 3000 - 2, pz / 3000 + 4, 3)
    h += Math.pow(smoothstep(250, 3500, d), 1.3) * (350 + 650 * massif + 700 * ridge * ridge)
    // Small-scale relief so slopes are not smooth.
    h += this.detail.fbm(px / 38, pz / 38, 3) * 1.6 * smoothstep(6, 30, d)

    // Lake basin.
    const ex = (px - LAKE.cx) / LAKE.rx
    const ez = (pz - LAKE.cz) / LAKE.rz
    const e = Math.sqrt(ex * ex + ez * ez) + n.fbm(px / 90, pz / 90, 2) * 0.08
    if (e < 1.75) {
      // A low rim keeps the water in its basin where the valley floor outside
      // is lower than the lake, as it is where the road climbs up to it.
      h = Math.max(h, lerp(LAKE_LEVEL + 1.4, h, smoothstep(1.3, 1.75, e)))
    }
    if (e < 1.6) {
      const shore = 1 - smoothstep(0.85, 1.35, e)
      const bed = LAKE_LEVEL - LAKE.depth * (1 - smoothstep(0, 1, e)) - 0.6
      h = lerp(h, Math.min(h, bed), shore)
    }
    return h
  }

  /** Builds the height grid with the road bed carved in. */
  buildGrid(x0: number, z0: number, nx: number, nz: number, spacing: number): TerrainGrid {
    const road = this.road
    const heights = new Float32Array(nx * nz)
    const roadDist = new Float32Array(nx * nz).fill(Infinity)
    const roadY = new Float32Array(nx * nz)

    // Exact distances near the road: stamp every road sample into the grid.
    const reach = ROAD_HALF_WIDTH + SHOULDER + CARVE_FALLOFF + spacing * 2
    const rCells = Math.ceil(reach / spacing)
    for (let i = 0; i < road.count; i++) {
      const cx = Math.round((road.x[i] - x0) / spacing)
      const cz = Math.round((road.z[i] - z0) / spacing)
      for (let dz = -rCells; dz <= rCells; dz++) {
        const iz = cz + dz
        if (iz < 0 || iz >= nz) continue
        for (let dx = -rCells; dx <= rCells; dx++) {
          const ix = cx + dx
          if (ix < 0 || ix >= nx) continue
          const k = iz * nx + ix
          const px = x0 + ix * spacing
          const pz = z0 + iz * spacing
          const d = Math.hypot(px - road.x[i], pz - road.z[i])
          if (d < roadDist[k]) {
            roadDist[k] = d
            roadY[k] = road.y[i]
          }
        }
      }
    }

    // Far-from-road distance and regional height vary slowly: evaluate them on
    // a coarse lattice and interpolate.
    const L = Math.max(spacing, 16)
    const lnx = Math.ceil(((nx - 1) * spacing) / L) + 2
    const lnz = Math.ceil(((nz - 1) * spacing) / L) + 2
    const latD = new Float32Array(lnx * lnz)
    const latR = new Float32Array(lnx * lnz)
    for (let j = 0; j < lnz; j++) {
      for (let i = 0; i < lnx; i++) {
        const c = this.coarseNearest(x0 + i * L, z0 + j * L)
        latD[j * lnx + i] = c.d
        latR[j * lnx + i] = c.regional
      }
    }
    const lat = (arr: Float32Array, px: number, pz: number) => {
      const fx = (px - x0) / L
      const fz = (pz - z0) / L
      const i = Math.min(lnx - 2, Math.floor(fx))
      const j = Math.min(lnz - 2, Math.floor(fz))
      const tx = fx - i
      const tz = fz - j
      const a = arr[j * lnx + i], b = arr[j * lnx + i + 1]
      const c = arr[(j + 1) * lnx + i], d = arr[(j + 1) * lnx + i + 1]
      return lerp(lerp(a, b, tx), lerp(c, d, tx), tz)
    }

    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) {
        const k = iz * nx + ix
        const px = x0 + ix * spacing
        const pz = z0 + iz * spacing
        const regional = lat(latR, px, pz)
        const near = roadDist[k] < Infinity
        const d = near ? roadDist[k] : Math.max(lat(latD, px, pz), reach - spacing)
        roadDist[k] = d
        let h = this.natural(px, pz, d, regional)
        if (near) {
          const bed = roadY[k] - BED_DROP
          const edge = ROAD_HALF_WIDTH + SHOULDER
          const t = 1 - smoothstep(edge, edge + CARVE_FALLOFF, d)
          // Cut and fill: pull ground to the bed. No ditch: the verge stays
          // level with the shoulder so a car that runs wide can drive back on.
          h = lerp(h, bed, t)
        }
        heights[k] = h
      }
    }
    return { nx, nz, x0, z0, spacing, heights, roadDist }
  }

  /** Bilinear height lookup in a grid. */
  static sample(g: TerrainGrid, px: number, pz: number): number {
    const fx = Math.min(g.nx - 1.001, Math.max(0, (px - g.x0) / g.spacing))
    const fz = Math.min(g.nz - 1.001, Math.max(0, (pz - g.z0) / g.spacing))
    const ix = Math.floor(fx)
    const iz = Math.floor(fz)
    const tx = fx - ix
    const tz = fz - iz
    const h = g.heights
    const a = h[iz * g.nx + ix]
    const b = h[iz * g.nx + ix + 1]
    const c = h[(iz + 1) * g.nx + ix]
    const d = h[(iz + 1) * g.nx + ix + 1]
    return lerp(lerp(a, b, tx), lerp(c, d, tx), tz)
  }
}

/** Grid that covers the road with a margin, at the given spacing. */
export function nearGridSpec(road: RoadSamples, margin: number, spacing: number) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
  for (let i = 0; i < road.count; i++) {
    minX = Math.min(minX, road.x[i]); maxX = Math.max(maxX, road.x[i])
    minZ = Math.min(minZ, road.z[i]); maxZ = Math.max(maxZ, road.z[i])
  }
  const x0 = Math.floor((minX - margin) / spacing) * spacing
  const z0 = Math.floor((minZ - margin) / spacing) * spacing
  const nx = Math.ceil((maxX + margin - x0) / spacing) + 1
  const nz = Math.ceil((maxZ + margin - z0) / spacing) + 1
  return { x0, z0, nx, nz, spacing }
}
