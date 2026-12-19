import { buildRoad, STRETCHES } from '../src/world/road.ts'
const r = buildRoad(1)
let minR = Infinity, at = 0, maxGrade = 0, gAt = 0
for (let i = 5; i < r.count - 5; i++) {
  const rad = 1 / Math.max(1e-6, Math.abs(r.curvature[i]))
  if (rad < minR) { minR = rad; at = i }
  const g = Math.abs(r.y[i + 5] - r.y[i - 5]) / 10
  if (g > maxGrade) { maxGrade = g; gAt = i }
}
console.log('length', r.length.toFixed(1), 'm; climb', (r.y[r.count - 1] - r.y[0]).toFixed(1))
console.log('min radius', minR.toFixed(1), 'm at', at, '; max grade', (maxGrade * 100).toFixed(1), '% at', gAt)
for (const s of STRETCHES) console.log(s.name, Math.round(s.from * r.length))
// tight corners list
let i = 0
while (i < r.count) {
  if (1 / Math.abs(r.curvature[i]) < 30) {
    let j = i, best = i
    while (j < r.count && 1 / Math.abs(r.curvature[j]) < 30) { if (Math.abs(r.curvature[j]) > Math.abs(r.curvature[best])) best = j; j++ }
    console.log('tight corner', i, '-', j, 'min R', (1 / Math.abs(r.curvature[best])).toFixed(1))
    i = j
  } else i++
}
