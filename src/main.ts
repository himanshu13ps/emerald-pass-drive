import * as THREE from 'three'
import './style.css'
import { buildRoad, stretchAt, STRETCHES, type RoadSamples } from './world/road.ts'
import { TerrainModel, nearGridSpec } from './world/terrain.ts'
import { initPhysics, createWorld, addTerrainCollider, addRoadCollider } from './physics/world.ts'
import { Car } from './physics/car.ts'
import { Autopilot, nearestSample } from './physics/autopilot.ts'
import { buildTerrainMesh } from './render/terrainMesh.ts'
import { buildRoadMesh } from './render/roadMesh.ts'
import { buildTrees } from './render/vegetation.ts'
import { setupEnvironment, buildLake } from './render/environment.ts'
import { CarMesh } from './render/carMesh.ts'
import { Input } from './game/input.ts'
import { CameraRig } from './game/cameras.ts'

const params = new URLSearchParams(location.search)
const status = document.getElementById('status')!
const hud = document.getElementById('hud')!
const say = (s: string) => { status.textContent = s }
const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()))

async function main() {
  say('Laying out the road…')
  await frame()
  const road = buildRoad(1)
  const model = new TerrainModel(road)
  const nearSpec = nearGridSpec(road, 700, 4)
  say('Raising the mountains…')
  await frame()
  const near = model.buildGrid(nearSpec.x0, nearSpec.z0, nearSpec.nx, nearSpec.nz, nearSpec.spacing)
  const farSpacing = 40
  const farHalf = 9000
  const cx = nearSpec.x0 + ((nearSpec.nx - 1) * nearSpec.spacing) / 2
  const cz = nearSpec.z0 + ((nearSpec.nz - 1) * nearSpec.spacing) / 2
  const farN = Math.round((2 * farHalf) / farSpacing) + 1
  const far = model.buildGrid(cx - farHalf, cz - farHalf, farN, farN, farSpacing)

  say('Starting physics…')
  await initPhysics()
  const world = createWorld()
  addTerrainCollider(world, near)
  addRoadCollider(world, road)
  const car = new Car(world)

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: params.has('shot') })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.setSize(innerWidth, innerHeight)
  renderer.toneMapping = THREE.AgXToneMapping
  renderer.toneMappingExposure = 1.05
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  document.body.prepend(renderer.domElement)

  const scene = new THREE.Scene()
  const light = setupEnvironment(scene, renderer)
  say('Growing the forest…')
  await frame()
  scene.add(buildTerrainMesh(near))
  const margin = 80
  scene.add(buildTerrainMesh(far, {
    x0: near.x0 + margin, z0: near.z0 + margin,
    x1: near.x0 + (near.nx - 1) * near.spacing - margin,
    z1: near.z0 + (near.nz - 1) * near.spacing - margin,
    depth: 30,
  }))
  scene.add(buildRoadMesh(road))
  scene.add(buildLake())
  scene.add(buildTrees(near, road, params.has('lite') ? 3000 : 9000))
  const carMesh = new CarMesh(car)
  scene.add(carMesh.root)

  const rig = new CameraRig(car, near)
  const input = new Input()
  let autopilot: Autopilot | null = params.has('autopilot') ? new Autopilot(road, 80) : null
  let roadIdx = 0

  const placeAt = (i: number) => {
    i = Math.max(2, Math.min(road.count - 3, i))
    car.place(road.x[i], road.y[i] + 0.7, road.z[i], road.tx[i], road.tz[i])
    roadIdx = i
  }
  placeAt(params.has('at') ? Math.round(Number(params.get('at')) / road.step) : 8)

  input.onPress = (code) => {
    if (code === 'KeyR') placeAt(roadIdx)
    if (code === 'KeyC') rig.next()
    if (code === 'KeyP') autopilot = autopilot ? null : new Autopilot(road, 80)
    if (code === 'KeyH') hud.classList.toggle('hidden')
  }
  addEventListener('resize', () => {
    renderer.setSize(innerWidth, innerHeight)
    rig.camera.aspect = innerWidth / innerHeight
    rig.camera.updateProjectionMatrix()
  })

  status.remove()
  const STEP = 1 / 120
  let acc = 0
  let last = performance.now()
  let fpsT = 0
  let fpsN = 0
  let fps = 0

  const tick = (dt: number) => {
    acc += Math.min(dt, 0.1)
    while (acc >= STEP) {
      const ctrl = autopilot ? autopilot.drive(car) : input.read(STEP)
      car.update(ctrl, STEP)
      world.step()
      acc -= STEP
    }
    const p = car.body.translation()
    roadIdx = nearestSample(road, p.x, p.z, roadIdx, 40)
    // Fell off the world: put the car back on the road.
    if (p.y < road.y[roadIdx] - 25) placeAt(roadIdx)
    carMesh.sync()
    rig.update(dt)
    light.follow(new THREE.Vector3(p.x, p.y, p.z))
    renderer.render(scene, rig.camera)
  }

  const loop = () => {
    const now = performance.now()
    const dt = (now - last) / 1000
    last = now
    tick(dt)
    fpsT += dt
    fpsN++
    if (fpsT > 0.5) { fps = fpsN / fpsT; fpsT = 0; fpsN = 0 }
    updateHud(road, car, roadIdx, fps)
    requestAnimationFrame(loop)
  }

  if (params.has('shot')) {
    // Deterministic still for automated screenshots: settle, then render.
    for (let i = 0; i < 90; i++) tick(1 / 60)
    rig.mode = (params.get('cam') as never) || 'chase'
    for (let i = 0; i < 30; i++) tick(1 / 60)
    updateHud(road, car, roadIdx, 0)
    ;(window as unknown as { __shotReady: boolean }).__shotReady = true
    return
  }
  requestAnimationFrame(loop)
}

function updateHud(road: RoadSamples, car: Car, idx: number, fps: number) {
  const kmh = Math.abs(car.state.speed) * 3.6
  const gear = car.state.gear < 0 ? 'R' : String(car.state.gear)
  const along = idx * road.step
  hud.innerHTML =
    `<div class="speed">${kmh.toFixed(0)}<span>km/h</span></div>` +
    `<div class="gear">${gear} · ${Math.round(car.state.rpm)} rpm</div>` +
    `<div class="where">${STRETCHES[stretchAt(road, along)].name} · ${(along / 1000).toFixed(2)} / ${(road.length / 1000).toFixed(2)} km</div>` +
    (fps ? `<div class="fps">${fps.toFixed(0)} fps</div>` : '')
}

main().catch((e) => {
  console.error(e)
  say(`Something went wrong: ${(e as Error).message}`)
})
