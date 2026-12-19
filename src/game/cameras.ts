import * as THREE from 'three'
import type { Car } from '../physics/car.ts'
import type { TerrainGrid } from '../world/terrain.ts'
import { TerrainModel } from '../world/terrain.ts'

export type CameraMode = 'chase' | 'far' | 'bonnet'
const MODES: CameraMode[] = ['chase', 'far', 'bonnet']

/** Smoothed chase camera that never dips under the ground. */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera
  mode: CameraMode = 'chase'
  private readonly pos = new THREE.Vector3()
  private readonly look = new THREE.Vector3()
  private yaw = 0
  private ready = false
  private readonly car: Car
  private readonly grid: TerrainGrid

  constructor(car: Car, grid: TerrainGrid) {
    this.car = car
    this.grid = grid
    this.camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 30000)
  }

  next(): void {
    this.mode = MODES[(MODES.indexOf(this.mode) + 1) % MODES.length]
  }

  /** `pose` is the car's interpolated render pose, so the camera moves as smoothly as the car. */
  update(dt: number, pose: { position: THREE.Vector3; quaternion: THREE.Quaternion }): void {
    const b = this.car.body
    const p = pose.position
    const f = this.car.forward()
    const v = b.linvel()
    const speed = Math.hypot(v.x, v.z)
    const carPos = new THREE.Vector3(p.x, p.y, p.z)
    // Follow the direction of travel when moving, the body heading when slow.
    const heading = speed > 2 ? Math.atan2(v.x, v.z) : Math.atan2(-f[0], -f[2]) + Math.PI
    const target = speed > 2 && this.car.state.speed < -1 ? heading + Math.PI : heading
    let dy = target - this.yaw
    while (dy > Math.PI) dy -= 2 * Math.PI
    while (dy < -Math.PI) dy += 2 * Math.PI
    this.yaw = this.ready ? this.yaw + dy * (1 - Math.exp(-dt * 4)) : target

    if (this.mode === 'bonnet') {
      const quat = pose.quaternion
      this.camera.position.copy(new THREE.Vector3(0, 0.95, -0.4).applyQuaternion(quat).add(carPos))
      this.camera.quaternion.copy(quat)
      this.camera.fov = 68
      this.camera.updateProjectionMatrix()
      this.ready = true
      return
    }
    const dist = this.mode === 'chase' ? 6.4 : 11
    const height = this.mode === 'chase' ? 2.1 : 3.8
    const back = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw))
    const want = carPos.clone().addScaledVector(back, dist)
    want.y += height
    const ground = TerrainModel.sample(this.grid, want.x, want.z) + 0.6
    want.y = Math.max(want.y, ground)
    if (!this.ready) { this.pos.copy(want); this.look.copy(carPos) }
    this.pos.lerp(want, 1 - Math.exp(-dt * 9))
    this.pos.y = Math.max(this.pos.y, ground)
    const lookAt = carPos.clone().addScaledVector(back, -4)
    lookAt.y += 1.0
    this.look.lerp(lookAt, 1 - Math.exp(-dt * 12))
    this.camera.position.copy(this.pos)
    this.camera.lookAt(this.look)
    this.camera.fov = 58 + Math.min(14, speed * 0.25)
    this.camera.updateProjectionMatrix()
    this.ready = true
  }
}
