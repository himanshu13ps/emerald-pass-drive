import { type RoadSamples, STRETCHES } from '../world/road.ts'

/** Sample index of the start gantry; the finish gantry is the same distance from the end. */
export const GANTRY_OFFSET = 15
export const RESET_PENALTY = 3
const GHOST_STEP = 0.1
const STORAGE_KEY = 'emerald-pass:best:v1'

export interface BestRun {
  time: number
  splits: number[]
  /** Pose every 0.1 s: x, y, z, qx, qy, qz, qw (rounded). */
  ghost: number[]
}

export type TrialEvent =
  | { type: 'go' }
  | { type: 'split'; index: number; time: number; delta: number | null; name: string }
  | { type: 'finish'; time: number; best: BestRun | null; newBest: boolean; splits: number[] }

export interface Storage {
  getItem(k: string): string | null
  setItem(k: string, v: string): void
}

/**
 * Time trial: a three-second countdown with the car held on the brakes, the
 * clock from "go" to the summit gantry, splits at each stretch of the road,
 * a penalty for every reset, and the best run kept in local storage with a
 * ghost of it.
 */
export class TimeTrial {
  phase: 'countdown' | 'running' | 'finished' = 'countdown'
  countdown = 3
  time = 0
  penalty = 0
  readonly checkpoints: number[]
  readonly names: string[]
  readonly finishIdx: number
  splits: number[] = []
  best: BestRun | null
  /** Set when the autopilot drove any part of the run: such runs are not saved. */
  assisted = false
  private ghost: number[] = []
  private ghostT = 0
  private readonly store: Storage | null

  constructor(road: RoadSamples, store: Storage | null) {
    this.store = store
    this.finishIdx = road.count - GANTRY_OFFSET
    // One split where each later stretch begins.
    this.checkpoints = STRETCHES.slice(1).map((s) => Math.round((s.from * road.length) / road.step))
    this.names = STRETCHES.slice(1).map((s) => s.name)
    this.best = TimeTrial.load(store)
  }

  static load(store: Storage | null): BestRun | null {
    try {
      const raw = store?.getItem(STORAGE_KEY)
      if (!raw) return null
      const b = JSON.parse(raw) as BestRun
      return typeof b.time === 'number' && Array.isArray(b.splits) ? b : null
    } catch {
      return null
    }
  }

  get total(): number {
    return this.time + this.penalty
  }

  /** Called on a manual or automatic reset during the run. */
  reset(): void {
    if (this.phase === 'running') this.penalty += RESET_PENALTY
  }

  /** `pose` is recorded for the ghost while running. */
  update(dt: number, roadIdx: number, pose: ArrayLike<number>): TrialEvent[] {
    const events: TrialEvent[] = []
    if (this.phase === 'countdown') {
      this.countdown -= dt
      if (this.countdown <= 0) {
        this.phase = 'running'
        this.countdown = 0
        events.push({ type: 'go' })
      }
      return events
    }
    if (this.phase !== 'running') return events
    this.time += dt
    this.ghostT += dt
    while (this.ghostT >= GHOST_STEP) {
      this.ghostT -= GHOST_STEP
      for (let k = 0; k < 7; k++) this.ghost.push(Math.round(pose[k] * (k < 3 ? 100 : 10000)) / (k < 3 ? 100 : 10000))
    }
    const n = this.splits.length
    if (n < this.checkpoints.length && roadIdx >= this.checkpoints[n]) {
      const t = this.total
      this.splits.push(t)
      const ref = this.best?.splits[n]
      events.push({ type: 'split', index: n, time: t, delta: ref === undefined ? null : t - ref, name: this.names[n] })
    }
    if (roadIdx >= this.finishIdx && this.splits.length === this.checkpoints.length) {
      this.phase = 'finished'
      const t = this.total
      const newBest = !this.assisted && (!this.best || t < this.best.time)
      const prev = this.best
      if (newBest) {
        this.best = { time: t, splits: [...this.splits], ghost: this.ghost }
        try {
          this.store?.setItem(STORAGE_KEY, JSON.stringify(this.best))
        } catch {
          // Storage full or blocked: keep the best for this session only.
        }
      }
      events.push({ type: 'finish', time: t, best: prev, newBest, splits: [...this.splits] })
    }
    return events
  }

  /** The best run's pose at time t into the run, or null past its end. */
  static ghostPose(best: BestRun, t: number, out: number[]): boolean {
    const frames = best.ghost.length / 7
    if (frames < 2) return false
    const f = t / GHOST_STEP
    const i = Math.floor(f)
    if (i >= frames - 1) return false
    const a = f - i
    for (let k = 0; k < 7; k++) out[k] = best.ghost[i * 7 + k] * (1 - a) + best.ghost[(i + 1) * 7 + k] * a
    return true
  }
}

export function formatTime(t: number): string {
  const m = Math.floor(t / 60)
  const s = t - m * 60
  return `${m}:${s.toFixed(2).padStart(5, '0')}`
}

export function formatDelta(d: number): string {
  return `${d < 0 ? '−' : '+'}${Math.abs(d).toFixed(2)}`
}
