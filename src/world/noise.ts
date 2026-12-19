// 2D simplex noise with a seeded permutation table, plus fractal helpers.
// Written for this project; the algorithm is Ken Perlin's simplex noise.

const F2 = 0.5 * (Math.sqrt(3) - 1)
const G2 = (3 - Math.sqrt(3)) / 6
const GRAD: ReadonlyArray<readonly [number, number]> = [
  [1, 1], [-1, 1], [1, -1], [-1, -1],
  [1, 0], [-1, 0], [0, 1], [0, -1],
]

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export class Simplex2 {
  private readonly perm = new Uint8Array(512)

  constructor(seed: number) {
    const rand = mulberry32(seed)
    const p = new Uint8Array(256)
    for (let i = 0; i < 256; i++) p[i] = i
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1))
      const tmp = p[i]
      p[i] = p[j]
      p[j] = tmp
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255]
  }

  /** Returns noise in roughly [-1, 1]. */
  noise(x: number, y: number): number {
    const s = (x + y) * F2
    const i = Math.floor(x + s)
    const j = Math.floor(y + s)
    const t = (i + j) * G2
    const x0 = x - (i - t)
    const y0 = y - (j - t)
    const i1 = x0 > y0 ? 1 : 0
    const j1 = x0 > y0 ? 0 : 1
    const x1 = x0 - i1 + G2
    const y1 = y0 - j1 + G2
    const x2 = x0 - 1 + 2 * G2
    const y2 = y0 - 1 + 2 * G2
    const ii = i & 255
    const jj = j & 255
    const perm = this.perm
    let n = 0
    let c = 0.5 - x0 * x0 - y0 * y0
    if (c > 0) {
      const g = GRAD[perm[ii + perm[jj]] & 7]
      c *= c
      n += c * c * (g[0] * x0 + g[1] * y0)
    }
    c = 0.5 - x1 * x1 - y1 * y1
    if (c > 0) {
      const g = GRAD[perm[ii + i1 + perm[jj + j1]] & 7]
      c *= c
      n += c * c * (g[0] * x1 + g[1] * y1)
    }
    c = 0.5 - x2 * x2 - y2 * y2
    if (c > 0) {
      const g = GRAD[perm[ii + 1 + perm[jj + 1]] & 7]
      c *= c
      n += c * c * (g[0] * x2 + g[1] * y2)
    }
    return 70 * n
  }

  /** Fractal Brownian motion, output roughly [-1, 1]. */
  fbm(x: number, y: number, octaves: number, lacunarity = 2, gain = 0.5): number {
    let amp = 1
    let freq = 1
    let sum = 0
    let norm = 0
    for (let o = 0; o < octaves; o++) {
      sum += amp * this.noise(x * freq, y * freq)
      norm += amp
      amp *= gain
      freq *= lacunarity
    }
    return sum / norm
  }

  /** Ridged multifractal, output roughly [0, 1]; sharp crests like eroded ridgelines. */
  ridged(x: number, y: number, octaves: number, lacunarity = 2.1, gain = 0.5): number {
    let amp = 1
    let freq = 1
    let sum = 0
    let norm = 0
    let weight = 1
    for (let o = 0; o < octaves; o++) {
      let v = 1 - Math.abs(this.noise(x * freq, y * freq))
      v *= v
      v *= weight
      weight = Math.min(1, Math.max(0, v * 1.6))
      sum += amp * v
      norm += amp
      amp *= gain
      freq *= lacunarity
    }
    return sum / norm
  }
}

export function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}
