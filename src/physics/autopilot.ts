// A simple driver that follows the road. Used by tests and the attract camera.
import type { RoadSamples } from '../world/road.ts'
import type { Car, CarInput } from './car.ts'

export function nearestSample(road: RoadSamples, x: number, z: number, hint = -1, window = 60): number {
  let best = 0
  let bestD = Infinity
  const from = hint < 0 ? 0 : Math.max(0, hint - window)
  const to = hint < 0 ? road.count : Math.min(road.count, hint + window)
  for (let i = from; i < to; i++) {
    const d = (road.x[i] - x) ** 2 + (road.z[i] - z) ** 2
    if (d < bestD) { bestD = d; best = i }
  }
  return best
}

export class Autopilot {
  private idx = 0
  private readonly road: RoadSamples
  private readonly cruiseKmh: number

  constructor(road: RoadSamples, cruiseKmh = 70) {
    this.road = road
    this.cruiseKmh = cruiseKmh
  }

  get index(): number { return this.idx }

  drive(car: Car): CarInput {
    const road = this.road
    const p = car.body.translation()
    this.idx = nearestSample(road, p.x, p.z, this.idx === 0 ? -1 : this.idx)
    const speed = Math.max(0, car.state.speed)
    const look = Math.min(road.count - 1, this.idx + Math.round(6 + speed * 0.9))
    const tx = road.x[look] - p.x
    const tz = road.z[look] - p.z
    const f = car.forward()
    // Cross product sign: positive means the target is to the right.
    const cross = f[0] * tz - f[2] * tx
    const dot = f[0] * tx + f[2] * tz
    const ang = Math.atan2(cross, dot)
    // Slow for upcoming curvature.
    let maxCurv = 0
    for (let k = this.idx; k < Math.min(road.count, this.idx + 60); k++) maxCurv = Math.max(maxCurv, Math.abs(road.curvature[k]))
    const safe = Math.min(this.cruiseKmh, Math.sqrt(4.5 / Math.max(maxCurv, 1e-4)) * 3.6)
    const kmh = speed * 3.6
    return {
      steer: Math.max(-1, Math.min(1, ang * 2.5)),
      throttle: kmh < safe ? Math.min(1, (safe - kmh) / 10) : 0,
      brake: kmh > safe + 4 ? Math.min(1, (kmh - safe) / 15) : 0,
      handbrake: false,
    }
  }
}
