import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildRoad } from '../src/world/road.ts'
import { TerrainModel, nearGridSpec } from '../src/world/terrain.ts'
import { initPhysics, createWorld, addTerrainCollider, addRoadCollider } from '../src/physics/world.ts'
import { Car } from '../src/physics/car.ts'
import { Autopilot } from '../src/physics/autopilot.ts'

test('a car can drive the whole road without leaving it or falling through', async () => {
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
  const pilot = new Autopilot(road, 75)
  const dt = 1 / 120
  let t = 0
  let worstOff = 0
  let topKmh = 0
  while (t < 400) {
    const input = pilot.drive(car)
    car.update(input, dt)
    world.step()
    t += dt
    const p = car.body.translation()
    const i = pilot.index
    const off = Math.hypot(p.x - road.x[i], p.z - road.z[i])
    worstOff = Math.max(worstOff, off)
    topKmh = Math.max(topKmh, car.state.speed * 3.6)
    assert.ok(p.y > road.y[i] - 3, `fell through at sample ${i}, y=${p.y.toFixed(1)} road=${road.y[i].toFixed(1)}`)
    if (i >= road.count - 10) break
  }
  console.log(`finished in ${t.toFixed(1)} s, worst offset ${worstOff.toFixed(1)} m, top ${topKmh.toFixed(0)} km/h`)
  assert.ok(pilot.index >= road.count - 10, `stopped at sample ${pilot.index} of ${road.count}`)
  assert.ok(worstOff < 5, `left the road by ${worstOff.toFixed(1)} m`)
})
