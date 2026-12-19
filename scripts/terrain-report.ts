import { buildRoad, LAKE_LEVEL } from '../src/world/road.ts'
import { TerrainModel, nearGridSpec } from '../src/world/terrain.ts'
const road = buildRoad(1)
const model = new TerrainModel(road)
const spec = nearGridSpec(road, 700, 4)
console.log('grid', spec.nx, 'x', spec.nz, '=', spec.nx * spec.nz)
let t = performance.now()
const g = model.buildGrid(spec.x0, spec.z0, spec.nx, spec.nz, spec.spacing)
console.log('built in', (performance.now() - t).toFixed(0), 'ms')
let worst = 0, at = 0
for (let i = 0; i < road.count; i += 2) {
  const h = TerrainModel.sample(g, road.x[i], road.z[i])
  const e = road.y[i] - h
  if (Math.abs(e - 0.25) > Math.abs(worst)) { worst = e - 0.25; at = i }
}
console.log('road surface minus terrain, worst deviation from 0.25 m bed:', worst.toFixed(2), 'at', at)
let mn = Infinity, mx = -Infinity, below = 0
for (const h of g.heights) { mn = Math.min(mn, h); mx = Math.max(mx, h); if (h < LAKE_LEVEL) below++ }
console.log('height range', mn.toFixed(0), mx.toFixed(0), 'cells under lake level', below)
