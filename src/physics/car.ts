// A "sim-lite" car on Rapier's ray-cast vehicle controller: real suspension
// and tyre friction from Rapier, our own engine, gearbox, brakes and assists.
import { RAPIER } from './world.ts'

export interface CarSpec {
  mass: number
  halfExtents: [number, number, number]
  wheelBase: number
  track: number
  wheelRadius: number
  suspensionRest: number
  suspensionStiffness: number
  /** Peak engine torque (N m) and the rpm where it arrives. */
  torque: number
  peakRpm: number
  redline: number
  idle: number
  gears: number[]
  finalDrive: number
  brakeForce: number
  maxSteer: number
}

/** Phoenix 455 '71: a heavy, torquey rear-drive coupe with a 4-speed box. */
export const DEFAULT_CAR: CarSpec = {
  mass: 1620,
  halfExtents: [0.92, 0.32, 2.3],
  wheelBase: 2.74,
  track: 1.71,
  wheelRadius: 0.322,
  suspensionRest: 0.32,
  suspensionStiffness: 60,
  torque: 470,
  peakRpm: 3200,
  redline: 5600,
  idle: 750,
  gears: [2.64, 1.75, 1.34, 1.0],
  finalDrive: 3.55,
  brakeForce: 38,
  maxSteer: 0.52,
}

export interface CarInput {
  throttle: number // 0..1
  brake: number // 0..1
  steer: number // -1 (left) .. 1 (right)
  handbrake: boolean
}

export interface CarState {
  speed: number // m/s, signed along forward
  rpm: number
  gear: number // 1-based, -1 reverse, 0 neutral
  wheelContact: boolean[]
  /** Brake pedal after lag, 0..1, for the brake lights. */
  braking: number
  /** Rear-axle slip angle (rad): how far the car is sliding sideways. */
  slip: number
  /** How far drive force exceeds rear grip (0 = none): wheelspin. */
  wheelspin: number
  /** True while the brakes are locked (ABS off, hard braking). */
  locked: boolean
}

export interface Assists {
  /** Traction control: caps drive force at what the rear tyres can take. */
  tcs: boolean
  /** Anti-lock brakes: keeps braking just below lock-up so steering works. */
  abs: boolean
}

// Lateral grip builds more gently than Rapier's default: less twitchy turn-in.
// The rear keeps more than the front, so the car understeers before it spins.
const SIDE_GRIP_FRONT = 0.78
const SIDE_GRIP_REAR = 0.92

// Car frame: forward is -z, right is +x, up is +y (three.js convention).
export class Car {
  readonly body: RAPIER.RigidBody
  readonly controller: RAPIER.DynamicRayCastVehicleController
  readonly spec: CarSpec
  state: CarState = { speed: 0, rpm: 900, gear: 1, wheelContact: [false, false, false, false], braking: 0, slip: 0, wheelspin: 0, locked: false }
  assists: Assists = { tcs: true, abs: true }
  private steerNow = 0
  private shiftTimer = 0
  /** Throttle and brake after engine and hydraulic lag. */
  private throttleNow = 0
  private brakeNow = 0

  constructor(world: RAPIER.World, spec: CarSpec = DEFAULT_CAR) {
    this.spec = spec
    const [hx, hy, hz] = spec.halfExtents
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setCanSleep(false).setLinearDamping(0.02).setAngularDamping(0.4),
    )
    // Body shell plus a heavy floor pan, which lowers the centre of mass.
    const shellVolume = 8 * hx * hy * hz
    const floorVolume = 8 * hx * 0.06 * hz * 0.9
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(0, 0.25, 0)
        .setDensity((spec.mass * 0.45) / shellVolume).setFriction(0.3),
      this.body,
    )
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, 0.06, hz * 0.9).setTranslation(0, -0.12, 0)
        .setDensity((spec.mass * 0.55) / floorVolume).setFriction(0.3),
      this.body,
    )

    // Extra rotational inertia (engine, passengers, wheels at the corners):
    // the car takes a moment to settle into a turn instead of snapping round.
    this.body.setAdditionalMassProperties(0, { x: 0, y: 0, z: 0 }, { x: 420, y: 900, z: 260 }, { x: 0, y: 0, z: 0, w: 1 }, true)

    this.controller = world.createVehicleController(this.body)
    const wx = spec.track / 2
    const wz = spec.wheelBase / 2
    const positions: Array<[number, number, number]> = [
      [-wx, 0, -wz], // front left
      [wx, 0, -wz], // front right
      [-wx, 0, wz], // rear left
      [wx, 0, wz], // rear right
    ]
    for (const p of positions) {
      this.controller.addWheel(
        { x: p[0], y: p[1], z: p[2] }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 },
        spec.suspensionRest, spec.wheelRadius,
      )
    }
    for (let i = 0; i < 4; i++) {
      this.controller.setWheelSuspensionStiffness(i, spec.suspensionStiffness)
      this.controller.setWheelSuspensionCompression(i, 4.4)
      this.controller.setWheelSuspensionRelaxation(i, 5.3)
      this.controller.setWheelMaxSuspensionTravel(i, 0.22)
      this.controller.setWheelMaxSuspensionForce(i, 40000)
      this.controller.setWheelFrictionSlip(i, i < 2 ? 2.2 : 2.0)
      this.controller.setWheelSideFrictionStiffness(i, i < 2 ? SIDE_GRIP_FRONT : SIDE_GRIP_REAR)
    }
  }

  /** Places the car at rest at a position, facing a horizontal heading vector. */
  place(x: number, y: number, z: number, fx: number, fz: number): void {
    // Rotation about +y that takes the car's forward (-z) onto (fx, fz).
    const yaw = Math.atan2(-fx, -fz)
    this.body.setTranslation({ x, y, z }, true)
    this.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true)
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
    this.state.gear = 1
    this.steerNow = 0
    this.throttleNow = 0
    this.brakeNow = 0
  }

  /** Forward unit vector in world space. */
  forward(): [number, number, number] {
    const q = this.body.rotation()
    // Rotate (0, 0, -1) by q.
    const x = -(2 * (q.x * q.z + q.w * q.y))
    const y = -(2 * (q.y * q.z - q.w * q.x))
    const z = -(1 - 2 * (q.x * q.x + q.y * q.y))
    return [x, y, z]
  }

  update(input: CarInput, dt: number): void {
    const s = this.spec
    const c = this.controller
    // Engine response and brake pressure take a moment to build.
    this.throttleNow += (input.throttle - this.throttleNow) * (1 - Math.exp(-dt / 0.18))
    this.brakeNow += (input.brake - this.brakeNow) * (1 - Math.exp(-dt / 0.1))
    input = { ...input, throttle: this.throttleNow, brake: this.brakeNow }
    const v = this.body.linvel()
    const f = this.forward()
    const speed = v.x * f[0] + v.y * f[1] + v.z * f[2]
    const kmh = Math.abs(speed) * 3.6

    // Steering: smoothed and reduced with speed, so keyboard input is drivable.
    const steerLimit = s.maxSteer / (1 + kmh / 30)
    const target = -input.steer * steerLimit
    // The steering rack turns slower as speed rises, like a heavier wheel.
    const rate = (1.5 / (1 + kmh / 90)) * dt
    this.steerNow += Math.max(-rate, Math.min(rate, target - this.steerNow))
    c.setWheelSteering(0, this.steerNow)
    c.setWheelSteering(1, this.steerNow)

    // Automatic gearbox, with reverse when stopped and holding brake.
    const st = this.state
    this.shiftTimer = Math.max(0, this.shiftTimer - dt)
    if (st.gear > 0 && speed < 0.5 && input.brake > 0.5 && input.throttle < 0.1) st.gear = -1
    if (st.gear < 0 && speed > -0.5 && input.throttle > 0.1) st.gear = 1
    const ratio = st.gear > 0 ? s.gears[st.gear - 1] : 3.2
    const wheelRpm = (Math.abs(speed) / (2 * Math.PI * s.wheelRadius)) * 60
    let rpm = Math.max(s.idle, wheelRpm * ratio * s.finalDrive)
    if (st.gear > 0 && this.shiftTimer === 0) {
      if (rpm > s.redline - 400 && st.gear < s.gears.length) { st.gear++; this.shiftTimer = 0.35 }
      else if (rpm < 2400 && st.gear > 1) { st.gear--; this.shiftTimer = 0.35 }
    }
    rpm = Math.max(s.idle, Math.min(s.redline, wheelRpm * ratio * s.finalDrive))
    st.rpm = rpm

    // Torque curve: rises to peak, falls toward the redline.
    const x = rpm / s.peakRpm
    const curve = x < 1 ? 0.55 + 0.45 * x : Math.max(0.3, 1 - 0.55 * (x - 1) * (x - 1) * 3)
    let drive = 0
    if (input.throttle > 0) {
      const torque = s.torque * curve * input.throttle * (this.shiftTimer > 0 ? 0.2 : 1)
      drive = (torque * ratio * s.finalDrive * 0.9) / s.wheelRadius
      if (st.gear < 0) drive = -drive
      if (rpm >= s.redline) drive = 0
    }
    // Rear-wheel drive. With our axle (-1, 0, 0), Rapier's positive engine
    // force pushes toward +z (backward), so the sign is flipped here.
    // Grip available at each rear tyre, from last step's load.
    let perWheel = -drive / 2
    const grip = (i: number) => (c.wheelSuspensionForce(i) ?? 0) * (c.wheelFrictionSlip(i) ?? 2)
    const cap = Math.min(grip(2), grip(3))
    // No load (wheels in the air) means no meaningful grip figure.
    const loaded = cap > 500
    st.wheelspin = loaded ? Math.min(1, Math.max(0, Math.abs(perWheel) / cap - 0.95)) : 0
    if (this.assists.tcs && loaded && Math.abs(perWheel) > cap * 0.9) {
      perWheel = Math.sign(perWheel) * cap * 0.9
      st.wheelspin = 0
    }
    if (st.wheelspin > 0) st.rpm = Math.min(s.redline, st.rpm + st.wheelspin * 1800)
    c.setWheelEngineForce(0, 0)
    c.setWheelEngineForce(1, 0)
    c.setWheelEngineForce(2, perWheel)
    c.setWheelEngineForce(3, perWheel)

    // Brakes (Rapier brake is an impulse-like value per wheel).
    let brake = 0
    if (input.brake > 0 && st.gear > 0) brake = input.brake * s.brakeForce
    if (st.gear < 0 && input.brake > 0 && speed < -0.5) brake = input.brake * s.brakeForce
    // Without ABS a hard stamp locks the wheels: more stopping force but the
    // fronts lose their side grip, so the car ploughs on instead of turning.
    st.locked = !this.assists.abs && input.brake > 0.8 && Math.abs(speed) > 3
    if (this.assists.abs) brake *= 0.92
    else if (st.locked) brake *= 1.15
    // Engine braking and rolling resistance when coasting.
    const coast = input.throttle < 0.05 && input.brake < 0.05 ? 1.2 : 0
    for (let i = 0; i < 4; i++) {
      const hb = input.handbrake && i >= 2 ? s.brakeForce * 1.5 : 0
      c.setWheelBrake(i, (brake * (i < 2 ? 0.6 : 0.4) * 2) + coast + hb)
    }
    // Handbrake loosens rear grip so the car can rotate in hairpins.
    c.setWheelSideFrictionStiffness(0, st.locked ? 0.3 : SIDE_GRIP_FRONT)
    c.setWheelSideFrictionStiffness(1, st.locked ? 0.3 : SIDE_GRIP_FRONT)
    c.setWheelSideFrictionStiffness(2, input.handbrake ? 0.45 : st.locked ? 0.4 : SIDE_GRIP_REAR)
    c.setWheelSideFrictionStiffness(3, input.handbrake ? 0.45 : st.locked ? 0.4 : SIDE_GRIP_REAR)

    c.updateVehicle(dt)
    st.speed = speed
    st.braking = st.gear < 0 ? 0 : input.brake
    for (let i = 0; i < 4; i++) st.wheelContact[i] = c.wheelIsInContact(i)
    // Sideways slide at the rear axle: velocity there, split into forward and right.
    const w = this.body.angvel()
    const q = this.body.rotation()
    const rz = s.wheelBase / 2
    // Rear axle offset (0, 0, rz) rotated into the world.
    const ox = 2 * (q.x * q.z + q.w * q.y) * rz
    const oy = 2 * (q.y * q.z - q.w * q.x) * rz
    const oz = (1 - 2 * (q.x * q.x + q.y * q.y)) * rz
    const vx = v.x + w.y * oz - w.z * oy
    const vz = v.z + w.x * oy - w.y * ox
    const rightX = -f[2], rightZ = f[0]
    const fwd = vx * f[0] + vz * f[2]
    const lat = vx * rightX + vz * rightZ
    const grounded = st.wheelContact[2] || st.wheelContact[3]
    st.slip = grounded ? Math.atan2(Math.abs(lat), Math.max(Math.abs(fwd), 2)) : 0
  }
}
