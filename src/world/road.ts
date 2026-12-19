// The road: an original 2 km mountain pass. Plan coordinates are metres,
// x to the east and z to the south (so "north" is -z), y up.
// The centreline is a centripetal Catmull-Rom spline through CONTROL,
// resampled every metre by arc length. Heights come from a separate
// profile so the climb can be shaped independently of the plan view.

export interface Stretch {
  name: string
  /** Fraction of the total length where this stretch starts. */
  from: number
}

/** Plan-view control points [x, z]. */
function hairpin(cx: number, cz: number, r: number, side: 'east' | 'west'): Array<[number, number]> {
  // Semicircle from the south edge of the turn to the north edge.
  const out: Array<[number, number]> = []
  for (let k = 0; k <= 4; k++) {
    const a = side === 'east' ? Math.PI / 2 - (k * Math.PI) / 4 : Math.PI / 2 + (k * Math.PI) / 4
    out.push([cx + r * Math.cos(a), cz + r * Math.sin(a)])
  }
  return out
}

export const CONTROL: ReadonlyArray<readonly [number, number]> = [
  // valley meadow
  [0, 30], [0, 0], [20, -90], [0, -180], [30, -270], [70, -320],
  // forest climb: S-bends
  [130, -370], [125, -440], [175, -510], [235, -555], [275, -610],
  // lakeshore: west shore of the lake, running north
  [290, -700], [285, -800], [300, -900], [325, -960],
  // switchbacks up the grassy slope north of the lake
  [360, -1000], [405, -1012],
  ...hairpin(430, -1040, 28, 'east'),
  [370, -1068],
  ...hairpin(330, -1096, 28, 'west'),
  [390, -1124],
  ...hairpin(430, -1152, 28, 'east'),
  [380, -1180], [340, -1200],
  // alpine pass
  [320, -1260], [315, -1360], [330, -1440], [325, -1490],
]

/** Height profile: [fraction of length, height in metres above the start]. */
export const PROFILE: ReadonlyArray<readonly [number, number]> = [
  [0, 0], [0.05, 0], [0.2, 10], [0.4, 46], [0.43, 50], [0.6, 50],
  [0.63, 53], [0.86, 110], [0.95, 124], [1, 126],
]

export const STRETCHES: ReadonlyArray<Stretch> = [
  { name: 'Valley meadow', from: 0 },
  { name: 'Forest climb', from: 0.2 },
  { name: 'Lakeshore', from: 0.4 },
  { name: 'Switchbacks', from: 0.6 },
  { name: 'Alpine pass', from: 0.86 },
]

export const ROAD_HALF_WIDTH = 3.0
export const SHOULDER = 1.2
export const LAKE_LEVEL = 46.5

export interface RoadSamples {
  /** Number of samples, spaced STEP metres apart. */
  count: number
  step: number
  length: number
  x: Float32Array
  y: Float32Array
  z: Float32Array
  /** Unit horizontal tangent. */
  tx: Float32Array
  tz: Float32Array
  /** Signed horizontal curvature (1/m), positive turning left. */
  curvature: Float32Array
}

function catmullRom(
  p0: readonly [number, number], p1: readonly [number, number],
  p2: readonly [number, number], p3: readonly [number, number],
  t: number,
): [number, number] {
  // Centripetal parameterisation (alpha = 0.5) avoids cusps and overshoot.
  const d = (a: readonly [number, number], b: readonly [number, number]) =>
    Math.max(1e-4, Math.pow(Math.hypot(b[0] - a[0], b[1] - a[1]), 0.5))
  const t0 = 0
  const t1 = t0 + d(p0, p1)
  const t2 = t1 + d(p1, p2)
  const t3 = t2 + d(p2, p3)
  const u = t1 + (t2 - t1) * t
  const out: [number, number] = [0, 0]
  for (let k = 0; k < 2; k++) {
    const a1 = ((t1 - u) * p0[k] + (u - t0) * p1[k]) / (t1 - t0)
    const a2 = ((t2 - u) * p1[k] + (u - t1) * p2[k]) / (t2 - t1)
    const a3 = ((t3 - u) * p2[k] + (u - t2) * p3[k]) / (t3 - t2)
    const b1 = ((t2 - u) * a1 + (u - t0) * a2) / (t2 - t0)
    const b2 = ((t3 - u) * a2 + (u - t1) * a3) / (t3 - t1)
    out[k] = ((t2 - u) * b1 + (u - t1) * b2) / (t2 - t1)
  }
  return out
}

function profileAt(f: number): number {
  for (let i = 1; i < PROFILE.length; i++) {
    const [f1, h1] = PROFILE[i]
    if (f <= f1) {
      const [f0, h0] = PROFILE[i - 1]
      const t = (f - f0) / (f1 - f0)
      return h0 + (h1 - h0) * t
    }
  }
  return PROFILE[PROFILE.length - 1][1]
}

export function buildRoad(step = 1): RoadSamples {
  // 1. Dense polyline through the control points.
  const dense: number[] = []
  const pts = CONTROL
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)]
    const p1 = pts[i]
    const p2 = pts[i + 1]
    const p3 = pts[Math.min(pts.length - 1, i + 2)]
    const n = 200
    for (let s = 0; s < n; s++) {
      const [x, z] = catmullRom(p0, p1, p2, p3, s / n)
      dense.push(x, z)
    }
  }
  dense.push(pts[pts.length - 1][0], pts[pts.length - 1][1])

  // 2. Cumulative arc length.
  const m = dense.length / 2
  const cum = new Float64Array(m)
  for (let i = 1; i < m; i++) {
    cum[i] = cum[i - 1] + Math.hypot(dense[2 * i] - dense[2 * i - 2], dense[2 * i + 1] - dense[2 * i - 1])
  }
  const length = cum[m - 1]

  // 3. Resample every `step` metres.
  const count = Math.floor(length / step) + 1
  const x = new Float32Array(count)
  const z = new Float32Array(count)
  let j = 0
  for (let i = 0; i < count; i++) {
    const s = i * step
    while (j < m - 2 && cum[j + 1] < s) j++
    const t = (s - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j])
    x[i] = dense[2 * j] + (dense[2 * j + 2] - dense[2 * j]) * t
    z[i] = dense[2 * j + 1] + (dense[2 * j + 3] - dense[2 * j + 1]) * t
  }

  // 4. Height profile, then smoothed with a 41-sample moving average so
  //    grade changes are gradual (no kinks at the profile keys).
  const raw = new Float32Array(count)
  for (let i = 0; i < count; i++) raw[i] = profileAt((i * step) / length)
  const y = new Float32Array(count)
  const half = Math.round(20 / step)
  for (let i = 0; i < count; i++) {
    let sum = 0
    let n = 0
    for (let k = -half; k <= half; k++) {
      const q = Math.min(count - 1, Math.max(0, i + k))
      sum += raw[q]
      n++
    }
    y[i] = sum / n
  }

  // 5. Tangents and curvature.
  const tx = new Float32Array(count)
  const tz = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const a = Math.max(0, i - 1)
    const b = Math.min(count - 1, i + 1)
    const dx = x[b] - x[a]
    const dz = z[b] - z[a]
    const l = Math.hypot(dx, dz) || 1
    tx[i] = dx / l
    tz[i] = dz / l
  }
  const curvature = new Float32Array(count)
  for (let i = 1; i < count - 1; i++) {
    const h0 = Math.atan2(tz[i - 1], tx[i - 1])
    const h1 = Math.atan2(tz[i + 1], tx[i + 1])
    let dh = h1 - h0
    if (dh > Math.PI) dh -= 2 * Math.PI
    if (dh < -Math.PI) dh += 2 * Math.PI
    // With z pointing south, a decreasing heading angle is a left turn.
    curvature[i] = -dh / (2 * step)
  }

  return { count, step, length, x, y, z, tx, tz, curvature }
}

/** Index of the stretch for a given distance along the road. */
export function stretchAt(road: RoadSamples, distance: number): number {
  const f = distance / road.length
  let k = 0
  for (let i = 0; i < STRETCHES.length; i++) if (f >= STRETCHES[i].from) k = i
  return k
}
