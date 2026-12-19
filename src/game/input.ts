import type { CarInput } from '../physics/car.ts'

/** Keyboard and gamepad input, smoothed for keyboards. */
export class Input {
  private readonly keys = new Set<string>()
  private steer = 0
  private throttle = 0
  private brake = 0
  onPress: (code: string) => void = () => {}

  constructor() {
    addEventListener('keydown', (e) => {
      if (!this.keys.has(e.code)) this.onPress(e.code)
      this.keys.add(e.code)
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault()
    })
    addEventListener('keyup', (e) => this.keys.delete(e.code))
    addEventListener('blur', () => this.keys.clear())
  }

  private down(...codes: string[]): boolean {
    return codes.some((c) => this.keys.has(c))
  }

  read(dt: number): CarInput {
    let steerTarget = (this.down('KeyD', 'ArrowRight') ? 1 : 0) - (this.down('KeyA', 'ArrowLeft') ? 1 : 0)
    let thr = this.down('KeyW', 'ArrowUp') ? 1 : 0
    let brk = this.down('KeyS', 'ArrowDown') ? 1 : 0
    let hand = this.down('Space')

    const pad = navigator.getGamepads?.().find((g) => g && g.connected)
    if (pad) {
      const ax = pad.axes[0] ?? 0
      if (Math.abs(ax) > 0.08) steerTarget = Math.sign(ax) * ((Math.abs(ax) - 0.08) / 0.92) ** 1.4
      const rt = pad.buttons[7]?.value ?? 0
      const lt = pad.buttons[6]?.value ?? 0
      if (rt > 0.02) thr = rt
      if (lt > 0.02) brk = lt
      if (pad.buttons[0]?.pressed) hand = true
      // Analogue input needs no smoothing.
      this.steer = steerTarget
      this.throttle = thr
      this.brake = brk
      return { steer: this.steer, throttle: thr, brake: brk, handbrake: hand }
    }

    // Keyboards are digital: ramp toward the target so inputs feel analogue.
    const ramp = (v: number, t: number, up: number, down: number) =>
      v + Math.max(-down * dt, Math.min(up * dt, t - v))
    // Steering winds on slowly (full lock after about a second of holding)
    // and unwinds quicker; a curve keeps short taps as small corrections.
    const back = steerTarget === 0 || Math.sign(steerTarget) !== Math.sign(this.steer)
    this.steer = ramp(this.steer, steerTarget, back ? 4 : 1.1, back ? 4 : 1.1)
    this.throttle = ramp(this.throttle, thr, 4, 8)
    this.brake = ramp(this.brake, brk, 5, 10)
    const steer = Math.sign(this.steer) * Math.abs(this.steer) ** 1.6
    return { steer, throttle: this.throttle, brake: this.brake, handbrake: hand }
  }
}
