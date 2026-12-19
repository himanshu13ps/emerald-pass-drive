import * as THREE from 'three'
import { Sky } from 'three/addons/objects/Sky.js'
import { LAKE } from '../world/terrain.ts'
import { LAKE_LEVEL } from '../world/road.ts'

export interface Lighting {
  sun: THREE.DirectionalLight
  sunDir: THREE.Vector3
  /** Keeps the shadow camera centred on a point (the car). */
  follow(target: THREE.Vector3): void
}

/** Golden hour: the sun 7 degrees up, in the west-north-west. */
export const SUN_ELEVATION = 7
export const SUN_AZIMUTH = -68 // degrees from north (-z), negative toward west

export function sunDirection(): THREE.Vector3 {
  const el = THREE.MathUtils.degToRad(SUN_ELEVATION)
  const az = THREE.MathUtils.degToRad(SUN_AZIMUTH)
  // North is -z, east is +x.
  return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize()
}

export function setupEnvironment(scene: THREE.Scene, renderer: THREE.WebGLRenderer): Lighting {
  const sunDir = sunDirection()

  const sky = new Sky()
  sky.scale.setScalar(40000)
  const u = sky.material.uniforms
  u.turbidity.value = 9
  u.rayleigh.value = 2.8
  u.mieCoefficient.value = 0.006
  u.mieDirectionalG.value = 0.86
  u.sunPosition.value.copy(sunDir)
  scene.add(sky)

  // Image-based lighting from the same sky, so materials pick up its colour.
  const pmrem = new THREE.PMREMGenerator(renderer)
  const skyScene = new THREE.Scene()
  const skyCopy = new Sky()
  skyCopy.scale.setScalar(40000)
  Object.assign(skyCopy.material.uniforms.sunPosition.value, sunDir)
  for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG'] as const) {
    skyCopy.material.uniforms[k].value = u[k].value
  }
  skyScene.add(skyCopy)
  scene.environment = pmrem.fromScene(skyScene, 0, 1, 50000).texture
  scene.environmentIntensity = 0.55

  // Warm haze; thicker toward the sun is approximated by the fog colour.
  scene.fog = new THREE.FogExp2(0xd8ad80, 0.00022)

  const hemi = new THREE.HemisphereLight(0x9fb8d8, 0x4a4a2a, 0.35)
  scene.add(hemi)

  const sun = new THREE.DirectionalLight(0xffc27a, 3.2)
  sun.castShadow = true
  sun.shadow.mapSize.set(4096, 4096)
  const sc = sun.shadow.camera
  sc.left = -110; sc.right = 110; sc.top = 110; sc.bottom = -110
  sc.near = 10; sc.far = 1200
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.6
  scene.add(sun)
  scene.add(sun.target)

  const follow = (t: THREE.Vector3) => {
    // Snap to a coarse grid to reduce shadow shimmer as the car moves.
    const snap = 2
    const cx = Math.round(t.x / snap) * snap
    const cz = Math.round(t.z / snap) * snap
    sun.target.position.set(cx, t.y, cz)
    sun.position.copy(sun.target.position).addScaledVector(sunDir, 600)
  }
  return { sun, sunDir, follow }
}

export function buildLake(): THREE.Mesh {
  const geo = new THREE.CircleGeometry(1, 96)
  geo.rotateX(-Math.PI / 2)
  geo.scale(LAKE.rx * 1.45, 1, LAKE.rz * 1.45)
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0x1f5d5a,
    roughness: 0.04,
    metalness: 0,
    envMapIntensity: 1.4,
    transparent: true,
    opacity: 0.92,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.position.set(LAKE.cx, LAKE_LEVEL, LAKE.cz)
  mesh.receiveShadow = true
  return mesh
}
