import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { Car } from '../physics/car.ts'

/**
 * The Phoenix 455 '71 by Daniel Zhabotinsky (CC-BY 4.0, Sketchfab), prepared
 * in Blender: car forward along -Z, ground at y = 0, origin midway between
 * the axles, each wheel a separate node with its origin at the hub.
 */
const MODEL = 'phoenix455.glb'
/** Hub height in the model (m). */
const HUB_Y = 0.326

export class CarMesh {
  readonly root = new THREE.Group()
  private readonly body = new THREE.Group()
  private readonly wheels: THREE.Object3D[] = []
  private readonly car: Car
  private brakeMat: THREE.MeshStandardMaterial | null = null
  private reverseMat: THREE.MeshStandardMaterial | null = null

  private constructor(car: Car) {
    this.car = car
    this.root.add(this.body)
  }

  static async create(car: Car): Promise<CarMesh> {
    const mesh = new CarMesh(car)
    const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/${MODEL}`)
    mesh.build(gltf.scene)
    return mesh
  }

  private build(scene: THREE.Object3D): void {
    // Deep emerald paint under a clear coat.
    const paint = new THREE.MeshPhysicalMaterial({
      color: 0x0b3d2c, metalness: 0.55, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06,
    })
    const wheelNodes: Record<string, THREE.Object3D> = {}
    const parts: THREE.Object3D[] = []
    scene.traverse((o) => {
      if (/^wheel_(FL|FR|RL|RR)$/.test(o.name)) wheelNodes[o.name] = o
    })
    for (const child of [...scene.children]) parts.push(child)

    for (const p of parts) {
      const isWheel = p.name in wheelNodes
      p.traverse((o) => {
        const m = o as THREE.Mesh
        if (!m.isMesh) return
        m.castShadow = true
        m.receiveShadow = true
        const mat = m.material as THREE.MeshStandardMaterial
        if (mat.name === 'Phoenix445_Bodymat') m.material = paint
        else if (mat.transparent) {
          mat.depthWrite = false
          m.castShadow = false
        }
        if (p.name === 'brake_lights' || p.name === 'reverse_lights' || p.name === 'headlights') {
          const lit = mat.clone()
          if (p.name === 'brake_lights') { lit.emissive = new THREE.Color(0xff1a0a); this.brakeMat = lit }
          if (p.name === 'reverse_lights') { lit.emissive = new THREE.Color(0xfff4e0); this.reverseMat = lit }
          if (p.name === 'headlights') { lit.emissive = new THREE.Color(0xfff1d6); lit.emissiveIntensity = 0.6 }
          if (p.name !== 'headlights') lit.emissiveIntensity = 0
          m.material = lit
        }
      })
      if (!isWheel) this.body.add(p)
    }
    // Wheels follow the physics: index order matches the controller (FL, FR, RL, RR).
    for (const name of ['wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR']) {
      const holder = new THREE.Group()
      const w = wheelNodes[name]
      if (w) {
        w.position.set(0, 0, 0)
        holder.add(w)
      }
      this.wheels.push(holder)
      this.root.add(holder)
    }
  }

  /** A see-through copy of the car for the best-run ghost (call after a sync). */
  makeGhost(): THREE.Object3D {
    const ghost = this.root.clone(true)
    const mat = new THREE.MeshBasicMaterial({ color: 0xbfe8ff, transparent: true, opacity: 0.22, depthWrite: false })
    ghost.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      m.material = mat
      m.castShadow = false
      m.receiveShadow = false
    })
    ghost.visible = false
    return ghost
  }

  /** World positions where the rear tyres meet the ground (for smoke). */
  rearContacts(out: THREE.Vector3[]): void {
    const r = this.car.spec.wheelRadius
    for (let k = 0; k < 2; k++) {
      const w = this.wheels[2 + k]
      out[k].set(0, -r, 0)
      // Contact point straight below the hub in the car's frame.
      out[k].applyQuaternion(this.root.quaternion).add(w.getWorldPosition(new THREE.Vector3()))
    }
  }

  /** Places the mesh at the given (interpolated) pose and updates the wheels. */
  sync(pose: { position: THREE.Vector3; quaternion: THREE.Quaternion }): void {
    this.root.position.copy(pose.position)
    this.root.quaternion.copy(pose.quaternion)
    const c = this.car.controller
    let hubY = 0
    for (let i = 0; i < 4; i++) {
      const cp = c.wheelChassisConnectionPointCs(i)!
      const len = c.wheelSuspensionLength(i) ?? this.car.spec.suspensionRest
      const w = this.wheels[i]
      w.position.set(cp.x, cp.y - len, cp.z)
      hubY += (cp.y - len) / 4
      w.rotation.set(0, 0, 0)
      w.rotateY(c.wheelSteering(i) ?? 0)
      w.rotateX(c.wheelRotation(i) ?? 0)
    }
    // The body sits on the average hub height, so it rides on its suspension.
    this.body.position.y = hubY - HUB_Y
    const st = this.car.state
    if (this.brakeMat) this.brakeMat.emissiveIntensity = st.braking > 0.05 ? 3.5 : 0.25
    if (this.reverseMat) this.reverseMat.emissiveIntensity = st.gear < 0 ? 2.5 : 0
  }
}
