// A „színpad": vászon, betöltés, takarékos képkocka-ütemezés, minőség-igazítás és az egér/érintés kezelése Hex Cicához.
import type { HexMood } from '../HexCica'
import { HexCat, type CatToy } from './cat'
import { loadCatModel } from './model'
import { CatRenderer } from './renderer'

export type { CatToy } from './cat'

export interface StageLayout {
  /** a vászon mérete CSS-pixelben */
  w: number
  h: number
  /** pixel / modellegység (a cica kb. 2,85 egység magas) */
  k: number
  /** a talppont helye a vásznon */
  x: number
  y: number
}

interface StageEvents {
  onSay?(text: string): void
  onCaught?(): void
  /** játék után visszaért a helyére */
  onHome?(): void
  /** ennyi képponttal van arrébb a helyétől */
  onShift?(px: number): void
  /** elaludt vagy felébredt (alvós hangulatban is fent van, ha foglalkoznak vele) */
  onAsleep?(asleep: boolean): void
  /** egy perce nem nyúltak a játékhoz: ideje elrakni */
  onBored?(): void
  /** vissza a rajzolt cicára: nem bírja a gép, vagy (lost) a böngésző elvette a WebGL-t – utóbbi később újraindítható */
  onFail?(lost: boolean): void
}

/** Minőségi fokozatok: bundarétegek száma és a rajzolt pixel / CSS-pixel arány.
 *  Sima (1×) kijelzőn is dupla felbontással indul: a kis területen ez olcsó, a bunda viszont sokkal puhább tőle. */
const QUALITY = [
  { shells: 15, res: 2 },
  { shells: 12, res: 1.6 },
  { shells: 9, res: 1.3 },
  { shells: 7, res: 1 },
]
/** Ennyi ezredmásodpercnél többet ne dolgozzon egy képen a videokártya; a leggyengébb fokozaton túl pedig ez a végső határ. */
const GPU_GOAL = 4.6
const GPU_LIMIT = 14
const TAP_MS = 450
const TAP_PX = 9

const wait = (ms: number) => new Promise<void>(r => window.setTimeout(r, ms))
const idle = () =>
  new Promise<void>(r => {
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(() => r(), { timeout: 1200 })
    else window.setTimeout(r, 60)
  })

export class HexStage {
  /** Ezt a dobozt illeszti be a felület oda, ahol a cica épp ül (sarok vagy a chat fejléce). */
  readonly host = document.createElement('div')
  private canvas = document.createElement('canvas')
  private zones: HTMLDivElement[] = []
  private layout: StageLayout = { w: 210, h: 230, k: 60, x: 105, y: 222 }
  private rect: DOMRect | null = null
  private rectAt = 0
  private raf = 0
  private timer = 0
  private last = 0
  private level = 0
  private slow: number[] = []
  private strikes = 0
  private born = 0
  private paused = new Set<string>()
  private obs: MutationObserver
  private down: { id: number; x: number; y: number; t: number; far: boolean; touch: boolean; grab: boolean } | null = null
  private lookAt = 0
  private playSeen = 0
  private dead = false
  /** nyugodt állapotban kb. 30, telefonon 24 kép/mp */
  private calm = matchMedia('(pointer: coarse)').matches ? 41 : 33
  ev: StageEvents = {}

  private constructor(private r: CatRenderer, readonly cat: HexCat) {
    this.canvas = r.gl.canvas as HTMLCanvasElement
    this.canvas.setAttribute('aria-hidden', 'true')
    this.host.className = 'hex3d-host'
    this.host.append(this.canvas)
    for (const z of ['head', 'body', 'tail']) {
      const d = document.createElement('div')
      d.className = `hex3d-hit is-${z}`
      this.zones.push(d)
      this.host.append(d)
    }
    this.host.addEventListener('pointerdown', this.onDown)
    this.host.addEventListener('pointermove', this.onMove)
    this.host.addEventListener('pointerup', this.onUp)
    this.host.addEventListener('pointercancel', this.onCancel)
    this.host.addEventListener('pointerleave', this.onLeave)
    this.host.addEventListener('contextmenu', this.onMenu)
    window.addEventListener('pointermove', this.onWindow, { passive: true })
    window.addEventListener('pointerdown', this.onWindow, { passive: true })
    window.addEventListener('resize', this.onResize, { passive: true })
    document.addEventListener('visibilitychange', this.sync)
    this.canvas.addEventListener('webglcontextlost', this.onLost)
    this.obs = new MutationObserver(this.sync)
    this.obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-game-focus', 'data-game-focus-size'] })
    this.born = performance.now()
    // ahol az oldal díszei is lassúnak mérték a gépet, ott eleve egyszerűbb bundával indul
    if (document.documentElement.dataset.perf === 'lite') this.level = 2
    this.sync()
  }

  /** Betöltés kis lépésekben, hogy közben az oldal ne akadjon meg. */
  static async create(): Promise<HexStage> {
    const canvas = document.createElement('canvas')
    const r = new CatRenderer(canvas)
    try {
      const model = await loadCatModel()
      for (let i = 0; i < 100 && !r.compiled(); i++) await wait(50)
      await idle()
      await r.upload(model)
      await idle()
      if (r.gl.isContextLost()) throw new Error('betöltés közben megszakadt a WebGL')
      // az események csak a kész színpadon át mennek ki
      const out: { stage?: HexStage } = {}
      const cat = new HexCat(model, r, {
        say: t => out.stage?.ev.onSay?.(t),
        caught: () => out.stage?.ev.onCaught?.(),
      })
      out.stage = new HexStage(r, cat)
      return out.stage
    } catch (e) {
      r.dispose()
      throw e
    }
  }

  // ------------------------------------------------------------------ hely és méret
  /** Beköltözik a megadott dobozba; méretváltáskor a cica „átpattan" az új méretre. */
  mount(slot: HTMLElement, l: StageLayout) {
    const from = this.host.isConnected ? this.layout.k / l.k : 0.3
    this.layout = l
    if (this.host.parentElement !== slot) {
      slot.append(this.host)
      this.cat.goHome()
    }
    this.host.style.width = this.canvas.style.width = `${l.w}px`
    this.host.style.height = this.canvas.style.height = `${l.h}px`
    this.cat.setBounds((8 - l.x) / l.k, (l.w - 8 - l.x) / l.k)
    this.rect = null
    if (Math.abs(from - 1) > 0.02) this.cat.pop(Math.min(1.1, Math.max(0.3, from)))
    this.resize()
  }

  private resize() {
    const q = QUALITY[this.level]
    this.r.setView({ ...this.layout, res: q.res })
    this.place()
    this.render()
    this.wake()
  }

  private place() {
    const { k, x, y } = this.layout
    const cx = x + this.cat.offset * k
    const box: [number, number, number, number][] = [[-1.0, 1.12, 2.0, 1.8], [-1.0, 0, 2.0, 1.3], [0.85, 0.35, 0.45, 1.15]]
    box.forEach(([l, b, w, h], i) => {
      const s = this.zones[i].style
      s.width = `${w * k}px`
      s.height = `${h * k}px`
      s.transform = `translate(${(cx + l * k).toFixed(1)}px,${(y - (b + h) * k).toFixed(1)}px)`
    })
  }

  private box() {
    const t = performance.now()
    if (!this.rect || t - this.rectAt > 900) {
      this.rect = this.canvas.getBoundingClientRect()
      this.rectAt = t
    }
    return this.rect
  }

  private xy(e: PointerEvent): [number, number] {
    const b = this.box()
    const s = b.width ? this.layout.w / b.width : 1
    return [(e.clientX - b.left) * s, (e.clientY - b.top) * s]
  }

  // ------------------------------------------------------------------ képkockák
  private gap() {
    if (this.cat.asleep) return 66
    return this.cat.lively || this.down ? 0 : this.calm
  }

  private wake() {
    if (this.dead || this.paused.size || this.raf || this.timer) return
    const g = this.gap()
    if (g > 20) {
      this.timer = window.setTimeout(() => {
        this.timer = 0
        this.raf = requestAnimationFrame(this.frame)
      }, g - 9)
    } else this.raf = requestAnimationFrame(this.frame)
  }

  /** Azonnal felébreszti a lassított ütemezést (pl. hozzáértek a cicához). */
  private hurry() {
    if (!this.timer) return
    window.clearTimeout(this.timer)
    this.timer = 0
    this.wake()
  }

  private frame = (now: number) => {
    this.raf = 0
    if (this.dead || this.paused.size) return
    const gap = now - this.last
    // 120–144 Hz-es kijelzőn is elég a kb. 60–72 kép/mp
    if (gap > 11.5) {
      this.last = now
      this.cat.update(Math.min(0.1, Math.max(0.001, gap / 1000)))
      if (this.cat.offset !== this.placedAt) {
        this.placedAt = this.cat.offset
        this.place()
        this.ev.onShift?.(this.cat.offset * this.layout.k)
      }
      this.render()
      this.calibrate()
      if (!this.r.canTime && this.gap() === 0) this.measure(gap)
      else this.slow.length = 0
      if (this.cat.asleep !== this.wasAsleep) {
        this.wasAsleep = this.cat.asleep
        this.ev.onAsleep?.(this.wasAsleep)
      }
      if (this.cat.home !== this.wasHome) {
        this.wasHome = this.cat.home
        if (this.wasHome) this.ev.onHome?.()
      }
      if (this.cat.toy && now - this.playSeen > 60000) this.ev.onBored?.()
    }
    this.wake()
  }
  private placedAt = 0
  private wasHome = true
  private wasAsleep = false

  private render() {
    if (this.dead) return
    const want = Math.round(this.layout.k * 0.2 * 1.25)
    this.cat.draw(Math.min(QUALITY[this.level].shells, Math.max(7, want)))
  }

  /** Induláskor megméri a videokártyát, és addig egyszerűsíti a bundát, amíg egy kép bele nem fér a keretbe. */
  private calibrate() {
    if (this.tuned || performance.now() - this.born < 900) return
    this.r.timeNext(ms => {
      this.gpu.push(ms)
      if (this.gpu.length < 9) return
      const mid = this.gpu.sort((a, b) => a - b)[4]
      this.gpu = []
      if (mid <= GPU_GOAL) this.tuned = true
      else if (this.level < QUALITY.length - 1) {
        this.level++
        this.resize()
      } else {
        this.tuned = true
        if (mid > GPU_LIMIT) this.ev.onFail?.(false)
      }
    })
  }
  private tuned = false
  private gpu: number[] = []

  /** Ahol a videokártya ideje nem mérhető (Firefox, Safari): ha játék közben tartósan szaggat, egyszerűbb bundával rajzol;
   *  a végén átadja a helyét a rajzolt cicának. */
  private measure(gap: number) {
    if (gap > 250 || performance.now() - this.born < 3000) return
    this.slow.push(gap)
    if (this.slow.length < 50) return
    const mid = [...this.slow].sort((a, b) => a - b)[25]
    this.slow.length = 0
    if (mid < 27) {
      this.strikes = 0
      return
    }
    if (++this.strikes < 2) return
    this.strikes = 0
    if (this.level < QUALITY.length - 1) {
      this.level++
      this.resize()
    } else if (mid > 48) this.ev.onFail?.(false)
  }

  private sync = () => {
    const d = document.documentElement.dataset
    this.cat.light = d.theme === 'light'
    this.pause('hidden', document.hidden)
    this.pause('game', d.gameFocus === '1')
    if (!this.paused.size && !this.cat.lively) this.render()
  }

  pause(why: string, on: boolean) {
    if (on) this.paused.add(why)
    else this.paused.delete(why)
    if (this.paused.size) {
      cancelAnimationFrame(this.raf)
      window.clearTimeout(this.timer)
      this.raf = this.timer = 0
    } else {
      this.last = performance.now()
      this.slow.length = 0
      this.wake()
    }
  }

  // ------------------------------------------------------------------ a felület parancsai
  setMood(m: HexMood) {
    this.cat.setMood(m)
    this.hurry()
  }

  setToy(t: CatToy | null) {
    this.cat.setToy(t)
    this.host.classList.toggle('is-play', !!t)
    this.host.classList.toggle('is-food', t === 'food')
    this.playSeen = performance.now()
    this.hurry()
  }

  feed() {
    this.cat.feed()
    this.hurry()
  }

  cheer() {
    this.cat.cheer()
    this.hurry()
  }

  nap() {
    this.cat.nap()
    this.hurry()
  }

  /** Felébred, és odanéz a megadott elemre (pl. a chat beviteli mezőjére, amíg írnak bele). */
  watch(el?: Element | null) {
    this.cat.rouse()
    if (el) {
      const b = this.box(), r = el.getBoundingClientRect()
      this.cat.lookAt(r.left + r.width * 0.3 - b.left, r.top + r.height / 2 - b.top)
    }
    this.hurry()
  }

  /** Billentyűzetről / gombról is lehessen simogatni. */
  stroke() {
    this.cat.cuddle()
    this.hurry()
  }

  // ------------------------------------------------------------------ egér, érintés
  private onDown = (e: PointerEvent) => {
    if (e.button > 0 || this.down) return
    const [x, y] = this.xy(e)
    const touch = e.pointerType !== 'mouse'
    let grab = false
    if (this.cat.toy) {
      grab = this.cat.toyGrab(x, y)
      if (!grab) this.moveToy(x, y, touch)
      this.cat.toyPress(true)
      this.playSeen = performance.now()
    }
    this.down = { id: e.pointerId, x, y, t: performance.now(), far: false, touch, grab }
    if (grab) this.host.classList.add('is-hold')
    // érintésnél a függőleges húzás maradjon görgetés, ezért csak játék közben fogjuk meg a mutatót
    if (this.cat.toy || !touch) {
      try { this.host.setPointerCapture(e.pointerId) } catch { /* közben felengedték */ }
    }
    this.hurry()
  }

  private onMove = (e: PointerEvent) => {
    const [x, y] = this.xy(e)
    const d = this.down
    if (d && d.id === e.pointerId && Math.hypot(x - d.x, y - d.y) > TAP_PX) d.far = true
    if (this.cat.toy) {
      this.playSeen = performance.now()
      this.moveToy(x, y, e.pointerType !== 'mouse')
    } else this.cat.over(x, y, !!d)
    this.hurry()
  }

  private moveToy(x: number, y: number, touch: boolean) {
    const { w, h } = this.layout
    // ujjal játszva a játék kicsit az ujj fölött legyen, hogy látszódjon
    const up = !touch || this.cat.toy === 'yarn' ? 0 : this.cat.toy === 'food' ? 48 : 34
    this.cat.toyMove(Math.min(w - 10, Math.max(10, x)), Math.min(h - 8, Math.max(10, y - up)))
  }

  private onUp = (e: PointerEvent) => {
    const d = this.down
    if (!d || d.id !== e.pointerId) return
    this.down = null
    this.host.classList.remove('is-hold')
    const [x, y] = this.xy(e)
    const tap = !d.far && performance.now() - d.t < TAP_MS
    this.cat.toyPress(false)
    if (this.cat.toy) {
      if (d.grab) this.cat.toyDrop()
      if (tap && !d.grab) this.cat.toyTap(x, y)
    } else if (tap) this.cat.tap(x, y)
    this.hurry()
  }

  private onCancel = (e: PointerEvent) => {
    if (this.down?.id !== e.pointerId) return
    this.down = null
    this.host.classList.remove('is-hold')
    this.cat.toyPress(false)
    this.cat.toyDrop()
    this.cat.leave()
  }

  private onLeave = () => {
    if (!this.down) this.cat.leave()
  }

  private onMenu = (e: Event) => e.preventDefault()

  /** Az egész oldalon követi a mutatót a tekintetével. */
  private onWindow = (e: PointerEvent) => {
    if (this.paused.size || this.cat.toy) return
    const t = performance.now()
    if (t - this.lookAt < 30) return
    this.lookAt = t
    const [x, y] = this.xy(e)
    this.cat.lookAt(x, y)
  }

  private onResize = () => {
    this.rect = null
    this.resize()
  }

  private onLost = (e: Event) => {
    e.preventDefault()
    if (!this.dead) this.ev.onFail?.(true)
  }

  dispose() {
    if (this.dead) return
    this.dead = true
    cancelAnimationFrame(this.raf)
    window.clearTimeout(this.timer)
    this.obs.disconnect()
    window.removeEventListener('pointermove', this.onWindow)
    window.removeEventListener('pointerdown', this.onWindow)
    window.removeEventListener('resize', this.onResize)
    document.removeEventListener('visibilitychange', this.sync)
    this.host.remove()
    this.r.dispose()
  }
}
