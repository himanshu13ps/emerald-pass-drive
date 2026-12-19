import * as THREE from 'three'
import type { Car } from '../physics/car.ts'

/** A grey-box car body; the real model arrives in block 4. */
export class CarMesh {
  readonly root = new THREE.Group()
  private readonly wheels: THREE.Object3D[] = []
  private readonly car: Car

  constructor(car: Car) {
    this.car = car
    const [hx, , hz] = car.spec.halfExtents
    const paint = new THREE.MeshPhysicalMaterial({ color: 0x0f6b5c, roughness: 0.35, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.08 })
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x111418, roughness: 0.05, metalness: 0.1 })
    const lower = new THREE.Mesh(new THREE.BoxGeometry(hx * 2, 0.5, hz * 2), paint)
    lower.position.y = 0.2
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(hx * 1.7, 0.42, hz * 1.05), glass)
    cabin.position.set(0, 0.66, 0.15)
    const roof = new THREE.Mesh(new THREE.BoxGeometry(hx * 1.6, 0.06, hz * 0.85), paint)
    roof.position.set(0, 0.9, 0.2)
    const tail = new THREE.Mesh(new THREE.BoxGeometry(hx * 1.7, 0.07, 0.04), new THREE.MeshStandardMaterial({ color: 0x330000, emissive: 0xff2010, emissiveIntensity: 2.2 }))
    tail.position.set(0, 0.32, hz + 0.01)
    const head = new THREE.Mesh(new THREE.BoxGeometry(hx * 1.6, 0.06, 0.04), new THREE.MeshStandardMaterial({ color: 0xdddddd, emissive: 0xfff2d0, emissiveIntensity: 1.5 }))
    head.position.set(0, 0.34, -hz - 0.01)
    for (const m of [lower, cabin, roof]) { m.castShadow = true; m.receiveShadow = true }
    this.root.add(lower, cabin, roof, tail, head)

    const r = car.spec.wheelRadius
    const tyre = new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.9 })
    const rim = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, roughness: 0.3, metalness: 0.9 })
    for (let i = 0; i < 4; i++) {
      const w = new THREE.Group()
      const t = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.24, 24).rotateZ(Math.PI / 2), tyre)
      const h = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.62, r * 0.62, 0.25, 12).rotateZ(Math.PI / 2), rim)
      t.castShadow = true
      w.add(t, h)
      this.wheels.push(w)
      this.root.add(w)
    }
  }

  /** Places the mesh at the given (interpolated) pose and updates the wheels. */
  sync(pose: { position: THREE.Vector3; quaternion: THREE.Quaternion }): void {
    this.root.position.copy(pose.position)
    this.root.quaternion.copy(pose.quaternion)
    const c = this.car.controller
    for (let i = 0; i < 4; i++) {
      const cp = c.wheelChassisConnectionPointCs(i)!
      const len = c.wheelSuspensionLength(i) ?? this.car.spec.suspensionRest
      const w = this.wheels[i]
      w.position.set(cp.x, cp.y - len, cp.z)
      w.rotation.set(0, 0, 0)
      w.rotateY(c.wheelSteering(i) ?? 0)
      w.rotateX(c.wheelRotation(i) ?? 0)
    }
  }
}
