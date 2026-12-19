export type QualityName = 'low' | 'medium' | 'high'

/** Everything that trades looks for speed, in one place. */
export interface Quality {
  name: QualityName
  cascades: number
  shadowMapSize: number
  /** How far from the camera shadows are drawn (m). */
  shadowFar: number
  trees: number
  rocks: number
  /** Grass clumps in the near ring (the far ring gets 1.5x as many); 0 turns grass off. */
  grass: number
  ao: 'off' | 'half' | 'full'
  smaaHigh: boolean
  /** Upper limit for the device pixel ratio; dynamic resolution works below it. */
  maxPixelRatio: number
}

export const QUALITY: Record<QualityName, Quality> = {
  low: { name: 'low', cascades: 2, shadowMapSize: 1024, shadowFar: 600, trees: 4000, rocks: 600, grass: 0, ao: 'off', smaaHigh: false, maxPixelRatio: 1 },
  medium: { name: 'medium', cascades: 3, shadowMapSize: 2048, shadowFar: 1200, trees: 7000, rocks: 1200, grass: 11000, ao: 'half', smaaHigh: false, maxPixelRatio: 1 },
  high: { name: 'high', cascades: 4, shadowMapSize: 2048, shadowFar: 2000, trees: 12000, rocks: 2200, grass: 18000, ao: 'full', smaaHigh: true, maxPixelRatio: 1.5 },
}

export function pickQuality(params: URLSearchParams): Quality {
  const q = params.get('quality')
  if (q === 'low' || q === 'medium' || q === 'high') return QUALITY[q]
  if (params.has('lite')) return QUALITY.low
  return QUALITY.medium
}

/**
 * Dynamic resolution: lowers the render scale when frames run long and
 * raises it again when there is headroom. Checked once a second.
 */
export class ResolutionGovernor {
  scale = 1
  private t = 0
  private n = 0
  private readonly min = 0.55
  private readonly apply: (scale: number) => void
  constructor(apply: (scale: number) => void) {
    this.apply = apply
  }

  frame(dt: number): void {
    this.t += dt
    this.n++
    if (this.t < 1) return
    const fps = this.n / this.t
    this.t = 0
    this.n = 0
    let next = this.scale
    if (fps < 48) next = Math.max(this.min, this.scale - (fps < 35 ? 0.15 : 0.08))
    else if (fps > 58) next = Math.min(1, this.scale + 0.05)
    if (next !== this.scale) {
      this.scale = next
      this.apply(next)
    }
  }
}
