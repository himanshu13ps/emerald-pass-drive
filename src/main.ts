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
import { buildProps } from './render/props.ts'
import { buildGrass } from './render/grass.ts'
import { loadModels } from './render/models.ts'
import { loadGroundTextures } from './render/textures.ts'
import { loadTreeCardMaterial, setTreeWind } from './render/treeCards.ts'
import { setupEnvironment, sunDirection, createSun, setupCsmMaterials } from './render/environment.ts'
import { installHaze } from './render/haze.ts'
import { createPost } from './render/post.ts'
import { buildWater } from './render/water.ts'
import { CarMesh } from './render/carMesh.ts'
import { Input } from './game/input.ts'
import { CameraRig } from './game/cameras.ts'
import { pickQuality, ResolutionGovernor } from './game/quality.ts'
import { CarAudio } from './game/audio.ts'
import { TyreSmoke } from './render/smoke.ts'
import { TimeTrial, formatTime, formatDelta } from './game/trial.ts'
import { Menu, type Mode } from './ui/menu.ts'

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

  installHaze(sunDirection(), 0xf2b77a, 0x9fb3c9)
  const renderer = new THREE.WebGLRenderer({
    antialias: false, stencil: false, depth: true,
    powerPreference: 'high-performance', preserveDrawingBuffer: params.has('shot'),
  })
  const quality = pickQuality(params)
  const basePixelRatio = Math.min(devicePixelRatio, quality.maxPixelRatio)
  renderer.setPixelRatio(basePixelRatio)
  renderer.setSize(innerWidth, innerHeight)
  // Tone mapping happens in the post-processing chain.
  renderer.toneMapping = THREE.NoToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  document.body.prepend(renderer.domElement)

  const scene = new THREE.Scene()
  const light = setupEnvironment(scene, renderer)
  say('Growing the forest…')
  await frame()
  const ground = await loadGroundTextures()
  scene.add(buildTerrainMesh(near, ground))
  const margin = 80
  scene.add(buildTerrainMesh(far, ground, {
    x0: near.x0 + margin, z0: near.z0 + margin,
    x1: near.x0 + (near.nx - 1) * near.spacing - margin,
    z1: near.z0 + (near.nz - 1) * near.spacing - margin,
    depth: 30,
  }))
  scene.add(buildRoadMesh(road, ground))
  const water = buildWater(light.sunDir, true)
  scene.add(water)
  const [cards, props] = await Promise.all([loadTreeCardMaterial(), Promise.all(
    ['guardrail.glb', 'wall.glb', 'sign.glb', 'gantry.glb', 'rocks.glb'].map(loadModels),
  )])
  scene.add(buildTrees(near, road, cards, quality.trees))
  scene.add(buildProps(road, near, new Map(props.flatMap((m) => [...m])), quality.rocks))
  const grass = quality.grass > 0 ? buildGrass(near, road.y[0], quality.grass) : null
  if (grass) scene.add(grass.group)
  const carMesh = await CarMesh.create(car)
  scene.add(carMesh.root)
  const smoke = new TyreSmoke()
  scene.add(smoke.points)
  const audio = new CarAudio()
  const contacts = [new THREE.Vector3(), new THREE.Vector3()]
  const carVel = new THREE.Vector3()
  let lastThrottle = 0

  const rig = new CameraRig(car, near)
  const post = createPost(renderer, scene, rig.camera, quality)
  const sun = createSun(scene, rig.camera, light.sunDir, quality)
  const governor = new ResolutionGovernor((scale) => {
    renderer.setPixelRatio(basePixelRatio * scale)
    post.setSize(innerWidth, innerHeight)
  })
  setupCsmMaterials(scene, sun)
  const input = new Input()
  let autopilot: Autopilot | null = params.has('autopilot') ? new Autopilot(road, 80) : null
  let roadIdx = 0

  // Physics runs at a fixed 120 Hz; the picture is drawn between the last two
  // physics states so motion stays smooth at any display refresh rate.
  const prevPos = new THREE.Vector3()
  const prevQuat = new THREE.Quaternion()
  const curPos = new THREE.Vector3()
  const curQuat = new THREE.Quaternion()
  const pose = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() }
  const snapshot = () => {
    const t = car.body.translation()
    const r = car.body.rotation()
    curPos.set(t.x, t.y, t.z)
    curQuat.set(r.x, r.y, r.z, r.w)
  }

  const placeAt = (i: number) => {
    i = Math.max(2, Math.min(road.count - 3, i))
    car.place(road.x[i], road.y[i] + 0.7, road.z[i], road.tx[i], road.tz[i])
    roadIdx = i
    snapshot()
    prevPos.copy(curPos)
    prevQuat.copy(curQuat)
  }
  placeAt(params.has('at') ? Math.round(Number(params.get('at')) / road.step) : 8)

  // Modes: the menu opens first; free drive, or a time trial with a ghost.
  let trial: TimeTrial | null = null
  const store = (() => { try { return localStorage } catch { return null } })()
  pose.position.copy(curPos)
  pose.quaternion.copy(curQuat)
  carMesh.sync(pose)
  const ghost = carMesh.makeGhost()
  scene.add(ghost)
  const ghostPose = [0, 0, 0, 0, 0, 0, 1]
  const poseArr = [0, 0, 0, 0, 0, 0, 1]
  const menu = new Menu({
    start: (mode: Mode) => {
      if (mode === 'trial') {
        trial = new TimeTrial(road, store)
        autopilot = null
        placeAt(5)
      } else {
        if (trial) placeAt(8)
        trial = null
        menu.setTimer(null)
      }
      ghost.visible = false
    },
    setAssists: (on) => { car.assists.tcs = on; car.assists.abs = on },
    setQuality: (q) => {
      const u = new URL(location.href)
      u.searchParams.set('quality', q)
      location.href = u.toString()
    },
  }, quality.name, car.assists.tcs, TimeTrial.load(store))
  if (params.has('shot') || params.has('autopilot')) menu.hide()

  input.onPress = (code) => {
    if (code === 'Escape') {
      if (menu.open) menu.hide()
      else { menu.setBest(TimeTrial.load(store)); menu.show() }
      return
    }
    if (menu.open) return
    if (code === 'KeyR') { trial?.reset(); placeAt(roadIdx) }
    if (code === 'KeyC') rig.next()
    if (code === 'KeyP') {
      autopilot = autopilot ? null : new Autopilot(road, 80)
      if (trial && autopilot) trial.assisted = true
    }
    if (code === 'KeyH') hud.classList.toggle('hidden')
    if (code === 'KeyT') { car.assists.tcs = !car.assists.tcs; car.assists.abs = car.assists.tcs; menu.setAssists(car.assists.tcs) }
    if (code === 'KeyM') audio.setMuted(!audio.muted)
  }
  addEventListener('resize', () => {
    renderer.setSize(innerWidth, innerHeight)
    post.setSize(innerWidth, innerHeight)
    rig.camera.aspect = innerWidth / innerHeight
    rig.camera.updateProjectionMatrix()
    sun.updateFrustums()
    smoke.resize()
  })

  status.remove()
  const STEP = 1 / 120
  let acc = 0
  let last = performance.now()
  let fpsT = 0
  let fpsN = 0
  let fps = 0
  let hudT = 0

  let lastFov = rig.camera.fov
  let clock = 0
  const tick = (dt: number) => {
    // The menu pauses the world; the scene keeps rendering behind it.
    acc += menu.open ? 0 : Math.min(dt, 0.1)
    while (acc >= STEP) {
      let ctrl = autopilot ? autopilot.drive(car) : input.read(STEP)
      // Held on the brakes for the countdown and after the finish.
      if (trial && trial.phase !== 'running') ctrl = { throttle: 0, brake: 1, steer: trial.phase === 'countdown' ? 0 : ctrl.steer, handbrake: false }
      prevPos.copy(curPos)
      prevQuat.copy(curQuat)
      car.update(ctrl, STEP)
      lastThrottle = ctrl.throttle
      world.step()
      snapshot()
      acc -= STEP
    }
    const alpha = acc / STEP
    pose.position.lerpVectors(prevPos, curPos, alpha)
    pose.quaternion.slerpQuaternions(prevQuat, curQuat, alpha)
    const p = car.body.translation()
    roadIdx = nearestSample(road, p.x, p.z, roadIdx, 40)
    // Fell off the world: put the car back on the road.
    if (p.y < road.y[roadIdx] - 25) { trial?.reset(); placeAt(roadIdx) }
    carMesh.sync(pose)
    if (trial && !menu.open) runTrial(trial, dt)
    // Slide, wheelspin and locked brakes all make the tyres smoke and squeal.
    const st = car.state
    const kmhNow = Math.abs(st.speed) * 3.6
    const slide = Math.min(1, Math.max(0, (st.slip - 0.12) / 0.25))
    const scrub = Math.min(1, Math.max(slide, st.wheelspin * 2, st.locked && kmhNow > 10 ? 0.8 : 0))
    const lv = car.body.linvel()
    carVel.set(lv.x, lv.y, lv.z)
    carMesh.rearContacts(contacts)
    smoke.update(dt, contacts, scrub > 0.15 ? scrub : 0, carVel)
    audio.update(st.rpm, lastThrottle, kmhNow, scrub)
    rig.update(dt, pose)
    if (Math.abs(rig.camera.fov - lastFov) > 0.5) { sun.updateFrustums(); lastFov = rig.camera.fov }
    sun.update()
    water.material.uniforms.time.value += dt * 0.6
    clock += dt
    grass?.update(rig.camera, clock)
    setTreeWind(clock)
    post.composer.render(dt)
  }

  const runTrial = (t: TimeTrial, dt: number) => {
    pose.position.toArray(poseArr, 0)
    poseArr[3] = pose.quaternion.x; poseArr[4] = pose.quaternion.y; poseArr[5] = pose.quaternion.z; poseArr[6] = pose.quaternion.w
    for (const e of t.update(dt, roadIdx, poseArr)) {
      if (e.type === 'go') menu.showFlash('<b>GO</b>', 1.2)
      if (e.type === 'split') {
        const d = e.delta === null ? '' : ` <span class="${e.delta <= 0 ? 'good' : 'bad'}">${formatDelta(e.delta)}</span>`
        menu.showFlash(`${e.name} · ${formatTime(e.time)}${d}`)
      }
      if (e.type === 'finish') {
        ghost.visible = false
        menu.setTimer(null)
        menu.showResults(e.time, e.best, e.newBest, e.splits, t.names, t.assisted)
        menu.setBest(t.best)
      }
    }
    if (t.phase === 'countdown') menu.setTimer(String(Math.ceil(t.countdown)), true)
    else if (t.phase === 'running') menu.setTimer(formatTime(t.total) + (t.penalty ? `  (+${t.penalty} s)` : ''))
    // Ghost of the best run, timed from "go".
    if (t.best && t.phase === 'running' && TimeTrial.ghostPose(t.best, t.time, ghostPose)) {
      ghost.visible = true
      ghost.position.set(ghostPose[0], ghostPose[1], ghostPose[2])
      ghost.quaternion.set(ghostPose[3], ghostPose[4], ghostPose[5], ghostPose[6]).normalize()
    } else ghost.visible = false
  }

  const loop = () => {
    const now = performance.now()
    const dt = (now - last) / 1000
    last = now
    tick(dt)
    menu.tick(dt)
    governor.frame(dt)
    fpsT += dt
    fpsN++
    if (fpsT > 0.5) { fps = fpsN / fpsT; fpsT = 0; fpsN = 0 }
    // Rewriting the HUD forces layout, so ten times a second is plenty.
    hudT += dt
    if (hudT > 0.1) {
      hudT = 0
      updateHud(road, car, roadIdx, fps, `${quality.name} · ${Math.round(governor.scale * 100)}%`)
    }
    requestAnimationFrame(loop)
  }

  if (params.has('shot')) {
    // Deterministic still for automated screenshots: settle, then render.
    for (let i = 0; i < 90; i++) tick(1 / 60)
    rig.mode = (params.get('cam') as never) || 'chase'
    for (let i = 0; i < 30; i++) tick(1 / 60)
    updateHud(road, car, roadIdx, 0, '')
    ;(window as unknown as { __shotReady: boolean }).__shotReady = true
    return
  }
  requestAnimationFrame(loop)
}

function updateHud(road: RoadSamples, car: Car, idx: number, fps: number, detail: string) {
  const kmh = Math.abs(car.state.speed) * 3.6
  const gear = car.state.gear < 0 ? 'R' : String(car.state.gear)
  const along = idx * road.step
  hud.innerHTML =
    `<div class="speed">${kmh.toFixed(0)}<span>km/h</span></div>` +
    `<div class="gear">${gear} · ${Math.round(car.state.rpm)} rpm</div>` +
    `<div class="where">${STRETCHES[stretchAt(road, along)].name} · ${(along / 1000).toFixed(2)} / ${(road.length / 1000).toFixed(2)} km</div>` +
    `<div class="assist">${car.assists.tcs ? 'TCS · ABS on' : 'Assists off'}</div>` +
    (fps ? `<div class="fps">${fps.toFixed(0)} fps · ${detail}</div>` : '')
}

main().catch((e) => {
  console.error(e)
  say(`Something went wrong: ${(e as Error).message}`)
})
