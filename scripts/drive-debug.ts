import { buildRoad } from '../src/world/road.ts'
import { TerrainModel, nearGridSpec } from '../src/world/terrain.ts'
import { initPhysics, createWorld, addTerrainCollider, addRoadCollider } from '../src/physics/world.ts'
import { Car } from '../src/physics/car.ts'
await initPhysics()
const road = buildRoad(1)
const model = new TerrainModel(road)
const spec = nearGridSpec(road, 300, 4)
const grid = model.buildGrid(spec.x0, spec.z0, spec.nx, spec.nz, spec.spacing)
const world = createWorld()
addTerrainCollider(world, grid)
addRoadCollider(world, road)
const car = new Car(world)
car.place(road.x[5], road.y[5] + 0.9, road.z[5], road.tx[5], road.tz[5])
console.log('mass', car.body.mass().toFixed(0), 'fwd', car.forward().map(v => v.toFixed(2)), 'road t', road.tx[5].toFixed(2), road.tz[5].toFixed(2))
const dt = 1 / 120
for (let s = 0; s <= 12 * 120; s++) {
  car.update({ throttle: 1, brake: 0, steer: 0, handbrake: false }, dt)
  world.step()
  if (s % 120 === 0) {
    const p = car.body.translation(), v = car.body.linvel()
    console.log(`t=${(s * dt).toFixed(0)} pos=(${p.x.toFixed(1)},${p.y.toFixed(2)},${p.z.toFixed(1)}) v=(${v.x.toFixed(1)},${v.y.toFixed(1)},${v.z.toFixed(1)}) spd=${(car.state.speed * 3.6).toFixed(0)} gear=${car.state.gear} rpm=${car.state.rpm.toFixed(0)} contact=${car.state.wheelContact.map(Number).join('')} susp=${[0,1,2,3].map(i=>car.controller.wheelSuspensionLength(i)?.toFixed(2)).join(',')}`)
  }
}
