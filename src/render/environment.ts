import * as THREE from 'three'
import { Sky } from 'three/addons/objects/Sky.js'
import { CSM } from 'three/addons/csm/CSM.js'

export interface Lighting {
  sunDir: THREE.Vector3
}

export const SUN_COLOR = 0xff9f55
export const SUN_INTENSITY = 5.2

/**
 * The sun, with cascaded shadow maps so long golden-hour shadows reach far
 * from the car without losing detail close to it.
 */
export function createSun(scene: THREE.Scene, camera: THREE.PerspectiveCamera, sunDir: THREE.Vector3, q: { cascades: number; shadowMapSize: number; shadowFar: number }): CSM {
  const csm = new CSM({
    camera,
    parent: scene,
    cascades: q.cascades,
    maxFar: q.shadowFar,
    mode: 'practical',
    shadowMapSize: q.shadowMapSize,
    shadowBias: -0.00025,
    lightDirection: sunDir.clone().negate(),
    lightIntensity: SUN_INTENSITY,
    lightNear: 1,
    lightFar: 6000,
    lightMargin: 600,
  })
  csm.fade = true
  for (const l of csm.lights) {
    l.color.set(SUN_COLOR)
    l.shadow.normalBias = 0.5
  }
  return csm
}

/** Applies cascade shadows to every lit material in the scene. */
export function setupCsmMaterials(scene: THREE.Object3D, csm: CSM): void {
  const seen = new Set<THREE.Material>()
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const m of mats) {
      if (seen.has(m)) continue
      seen.add(m)
      if (!(m as THREE.MeshStandardMaterial).isMeshStandardMaterial) continue
      // CSM replaces onBeforeCompile; keep any hook the material already had.
      const own = m.onBeforeCompile
      csm.setupMaterial(m)
      const csmHook = m.onBeforeCompile
      m.onBeforeCompile = (shader, renderer) => {
        own.call(m, shader, renderer)
        csmHook.call(m, shader, renderer)
      }
    }
  })
}

/** Golden hour: the sun 7 degrees up, in the west-north-west. */
export const SUN_ELEVATION = 5
export const SUN_AZIMUTH = -40 // degrees from north (-z), negative toward west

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
  scene.environmentIntensity = 0.38

  // Warm haze; thicker toward the sun is approximated by the fog colour.
  // Base haze colour; the haze shader tints it toward the sun (see haze.ts).
  scene.fog = new THREE.FogExp2(0xc9a98a, 0.00021)

  const hemi = new THREE.HemisphereLight(0x87a3d6, 0x3a4520, 0.32)
  scene.add(hemi)

  return { sunDir }
}

