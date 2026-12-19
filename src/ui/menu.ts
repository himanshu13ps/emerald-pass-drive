import { formatTime, formatDelta, type BestRun } from '../game/trial.ts'
import type { QualityName } from '../game/quality.ts'

export type Mode = 'free' | 'trial'

export interface MenuHandlers {
  start(mode: Mode): void
  setAssists(on: boolean): void
  setQuality(q: QualityName): void
}

const el = (html: string) => {
  const d = document.createElement('div')
  d.innerHTML = html.trim()
  return d.firstElementChild as HTMLElement
}

/** Start/pause menu, the time-trial clock and the results card. */
export class Menu {
  readonly root: HTMLElement
  private readonly timer: HTMLElement
  private readonly flash: HTMLElement
  private readonly results: HTMLElement
  private readonly handlers: MenuHandlers
  private flashT = 0
  open = true

  constructor(handlers: MenuHandlers, quality: QualityName, assists: boolean, best: BestRun | null) {
    this.handlers = handlers
    this.root = el(`
      <div id="menu">
        <div class="card">
          <h1>Emerald Pass</h1>
          <p class="sub">2.1 km · 126 m climb · golden hour</p>
          <div class="buttons">
            <button data-mode="free">Free drive</button>
            <button data-mode="trial" class="primary">Time trial</button>
          </div>
          <p class="best"></p>
          <div class="settings">
            <label>Quality
              <select name="quality">
                <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
              </select>
            </label>
            <label><input type="checkbox" name="assists" /> Traction control and ABS</label>
          </div>
          <p class="hint">Esc opens this menu · R resets (+3 s in a time trial)</p>
          <p class="credits">Car: “Phoenix 455 '71” by Daniel Zhabotinsky (CC BY 4.0) · Trees and textures: Poly Haven (CC0)</p>
        </div>
      </div>`)
    this.timer = el(`<div id="timer"></div>`)
    this.flash = el(`<div id="flash"></div>`)
    this.results = el(`<div id="results"></div>`)
    document.body.append(this.root, this.timer, this.flash, this.results)

    const q = this.root.querySelector('select') as HTMLSelectElement
    q.value = quality
    q.addEventListener('change', () => handlers.setQuality(q.value as QualityName))
    const a = this.root.querySelector('input[name=assists]') as HTMLInputElement
    a.checked = assists
    a.addEventListener('change', () => handlers.setAssists(a.checked))
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('button[data-mode]')) {
      b.addEventListener('click', () => {
        this.hide()
        handlers.start(b.dataset.mode as Mode)
      })
    }
    this.setBest(best)
  }

  setBest(best: BestRun | null): void {
    ;(this.root.querySelector('.best') as HTMLElement).textContent = best ? `Best time ${formatTime(best.time)}` : 'No time set yet'
  }

  setAssists(on: boolean): void {
    ;(this.root.querySelector('input[name=assists]') as HTMLInputElement).checked = on
  }

  show(): void {
    this.open = true
    this.root.classList.remove('hidden')
    this.results.classList.remove('shown')
  }

  hide(): void {
    this.open = false
    this.root.classList.add('hidden')
    this.results.classList.remove('shown')
  }

  /** Clock text, or null to hide it. */
  setTimer(text: string | null, big = false): void {
    this.timer.textContent = text ?? ''
    this.timer.classList.toggle('shown', text !== null)
    this.timer.classList.toggle('big', big)
  }

  showFlash(html: string, seconds = 3): void {
    this.flash.innerHTML = html
    this.flash.classList.add('shown')
    this.flashT = seconds
  }

  tick(dt: number): void {
    if (this.flashT > 0) {
      this.flashT -= dt
      if (this.flashT <= 0) this.flash.classList.remove('shown')
    }
  }

  showResults(time: number, prev: BestRun | null, newBest: boolean, splits: number[], names: string[], assisted: boolean): void {
    const rows = splits.map((t, i) => {
      const ref = prev?.splits[i]
      const d = ref === undefined ? '' : `<span class="${t <= ref ? 'good' : 'bad'}">${formatDelta(t - ref)}</span>`
      return `<tr><td>${names[i]}</td><td>${formatTime(t)}</td><td>${d}</td></tr>`
    }).join('')
    const head = assisted ? 'Autopilot run (not saved)' : newBest ? 'New best time!' : prev ? `Best ${formatTime(prev.time)}` : ''
    this.results.innerHTML = `
      <div class="card">
        <h2>${formatTime(time)}</h2>
        <p class="sub">${head}</p>
        <table>${rows}</table>
        <div class="buttons">
          <button data-act="retry" class="primary">Race again</button>
          <button data-act="free">Free drive</button>
        </div>
      </div>`
    this.results.classList.add('shown')
    for (const b of this.results.querySelectorAll<HTMLButtonElement>('button')) {
      b.addEventListener('click', () => {
        this.results.classList.remove('shown')
        this.handlers.start(b.dataset.act === 'retry' ? 'trial' : 'free')
      })
    }
  }
}
