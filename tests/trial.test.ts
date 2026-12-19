import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildRoad } from '../src/world/road.ts'
import { TimeTrial, formatTime, formatDelta, RESET_PENALTY } from '../src/game/trial.ts'

class MemStore {
  data = new Map<string, string>()
  getItem(k: string) { return this.data.get(k) ?? null }
  setItem(k: string, v: string) { this.data.set(k, v) }
}

function drive(trial: TimeTrial, finish: number, speed: number, resets = 0) {
  const pose = [0, 0, 0, 0, 0, 0, 1]
  let idx = 5
  const dt = 1 / 60
  let events: ReturnType<TimeTrial['update']> = []
  for (let s = 0; s < 60 * 1000 && trial.phase !== 'finished'; s++) {
    if (trial.phase === 'running') idx = Math.min(finish + 1, idx + speed * dt)
    if (resets > 0 && trial.phase === 'running' && idx > 500) { trial.reset(); resets-- }
    events = events.concat(trial.update(dt, Math.floor(idx), pose))
  }
  return events
}

test('time trial: countdown, splits, finish, best time and penalty', () => {
  const road = buildRoad(1)
  const store = new MemStore()
  const t1 = new TimeTrial(road, store)
  const e1 = drive(t1, t1.finishIdx, 20)
  assert.equal(e1[0].type, 'go')
  const splits = e1.filter((e) => e.type === 'split')
  assert.equal(splits.length, 4)
  const fin = e1.find((e) => e.type === 'finish')!
  assert.ok(fin.type === 'finish' && fin.newBest)
  // Roughly (finish - start) / speed seconds.
  assert.ok(Math.abs(t1.total - (t1.finishIdx - 5) / 20) < 0.2, `time ${t1.total}`)
  assert.ok(t1.best!.ghost.length > 7 * 100)

  // A slower run with a reset is not a new best and shows a positive delta.
  const t2 = new TimeTrial(road, store)
  assert.ok(t2.best, 'best loaded from storage')
  const e2 = drive(t2, t2.finishIdx, 18, 1)
  assert.equal(t2.penalty, RESET_PENALTY)
  const f2 = e2.find((e) => e.type === 'finish')!
  assert.ok(f2.type === 'finish' && !f2.newBest)
  const s2 = e2.find((e) => e.type === 'split')!
  assert.ok(s2.type === 'split' && s2.delta !== null && s2.delta > 0)

  // Ghost playback interpolates and ends.
  const out: number[] = []
  assert.ok(TimeTrial.ghostPose(t1.best!, 1, out))
  assert.equal(TimeTrial.ghostPose(t1.best!, 9999, out), false)
})

test('time formatting', () => {
  assert.equal(formatTime(83.456), '1:23.46')
  assert.equal(formatTime(5), '0:05.00')
  assert.equal(formatDelta(-1.234), '−1.23')
  assert.equal(formatDelta(0.5), '+0.50')
})
