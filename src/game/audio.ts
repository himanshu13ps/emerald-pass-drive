/**
 * Synthesised car sound with Web Audio: no recordings, so nothing to license.
 * Engine: a V8 burble built from the firing frequency (rpm / 60 * 4) and two
 * harmonics through a throttle-opened low-pass filter, plus a little
 * rough noise. Tyres: band-passed noise that rises with slip. Wind: low
 * noise that rises with speed. Starts on the first key press or click,
 * since browsers block audio until the user interacts.
 */
export class CarAudio {
  private ctx: AudioContext | null = null
  private osc: OscillatorNode[] = []
  private engineFilter!: BiquadFilterNode
  private engineGain!: GainNode
  private rumbleGain!: GainNode
  private squealGain!: GainNode
  private squealFilter!: BiquadFilterNode
  private windGain!: GainNode
  private master!: GainNode
  muted = false

  constructor() {
    const start = () => {
      this.start()
      removeEventListener('keydown', start)
      removeEventListener('pointerdown', start)
    }
    addEventListener('keydown', start)
    addEventListener('pointerdown', start)
  }

  private noise(ctx: AudioContext): AudioBufferSourceNode {
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const d = buf.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    const src = ctx.createBufferSource()
    src.buffer = buf
    src.loop = true
    return src
  }

  private start(): void {
    if (this.ctx) return
    const ctx = new AudioContext()
    this.ctx = ctx
    this.master = ctx.createGain()
    this.master.gain.value = this.muted ? 0 : 0.55
    const comp = ctx.createDynamicsCompressor()
    this.master.connect(comp).connect(ctx.destination)

    // Engine.
    this.engineFilter = ctx.createBiquadFilter()
    this.engineFilter.type = 'lowpass'
    this.engineFilter.Q.value = 2.5
    this.engineGain = ctx.createGain()
    this.engineGain.gain.value = 0
    this.engineFilter.connect(this.engineGain).connect(this.master)
    const parts: Array<[OscillatorType, number, number]> = [['sawtooth', 1, 0.5], ['square', 0.5, 0.35], ['sawtooth', 2, 0.18]]
    for (const [type, mult, level] of parts) {
      const o = ctx.createOscillator()
      o.type = type
      const g = ctx.createGain()
      g.gain.value = level
      o.connect(g).connect(this.engineFilter)
      o.start()
      ;(o as OscillatorNode & { mult: number }).mult = mult
      this.osc.push(o)
    }
    // Uneven firing: low noise through a narrow band around the burble.
    const rough = this.noise(ctx)
    const roughF = ctx.createBiquadFilter()
    roughF.type = 'lowpass'
    roughF.frequency.value = 180
    this.rumbleGain = ctx.createGain()
    this.rumbleGain.gain.value = 0
    rough.connect(roughF).connect(this.rumbleGain).connect(this.master)
    rough.start()

    // Tyre squeal.
    const sq = this.noise(ctx)
    this.squealFilter = ctx.createBiquadFilter()
    this.squealFilter.type = 'bandpass'
    this.squealFilter.frequency.value = 1700
    this.squealFilter.Q.value = 9
    this.squealGain = ctx.createGain()
    this.squealGain.gain.value = 0
    sq.connect(this.squealFilter).connect(this.squealGain).connect(this.master)
    sq.start()

    // Wind.
    const wind = this.noise(ctx)
    const windF = ctx.createBiquadFilter()
    windF.type = 'lowpass'
    windF.frequency.value = 600
    this.windGain = ctx.createGain()
    this.windGain.gain.value = 0
    wind.connect(windF).connect(this.windGain).connect(this.master)
    wind.start()
  }

  setMuted(m: boolean): void {
    this.muted = m
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.05)
  }

  /** Call every frame. `slip` 0..1 drives the squeal. */
  update(rpm: number, throttle: number, speedKmh: number, slip: number): void {
    const ctx = this.ctx
    if (!ctx) return
    const t = ctx.currentTime
    const fire = (rpm / 60) * 4
    for (const o of this.osc) {
      const mult = (o as OscillatorNode & { mult: number }).mult
      o.frequency.setTargetAtTime(fire * mult, t, 0.03)
    }
    this.engineFilter.frequency.setTargetAtTime(300 + throttle * 1400 + rpm * 0.12, t, 0.05)
    this.engineGain.gain.setTargetAtTime(0.1 + throttle * 0.16, t, 0.05)
    this.rumbleGain.gain.setTargetAtTime(0.25 + throttle * 0.35, t, 0.05)
    const sq = Math.min(1, Math.max(0, slip)) * Math.min(1, speedKmh / 15)
    this.squealGain.gain.setTargetAtTime(sq * 0.22, t, 0.04)
    this.squealFilter.frequency.setTargetAtTime(1500 + sq * 700, t, 0.1)
    this.windGain.gain.setTargetAtTime(Math.min(0.25, (speedKmh / 160) ** 2 * 0.25), t, 0.2)
  }
}
