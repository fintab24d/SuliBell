// Neon részecske-motor: három rétegen dolgozik, adaptív "potato PC" optimalizációval:
// 1. Háttér (fxcanvas-bg, fixed, z-index: -1): lebegő bokeh gömbök, csillogó por, csengetéskori gyűrű-hullámok,
//    napsugárzás (derült), sodródó felhők (borult/részben felhős), több rétegű köd (ködös), villámcsapások és égi villanás (vihar).
// 2. Kártyákhoz kötött réteg (fx-ledges-root, absolute dokumentum-réteg, z-index: 10): a látható kártyák tetején megmaradó
//    hósapka és becsapódó eső-fröccsenések/vízgyűrűk — görgetéskor nulla elcsúszással és nulla layout-thrashinggel.
// 3. Előtér (fxcanvas-fg, fixed, z-index: 10): szitálás / eső / zivatar / hó / lebegő ködfátyol, szikrák, tűzijáték és konfetti.
import { isPotatoActive, POTATO_MAX_FPS } from './perfFrame'

type RGB = [number, number, number]
const TAU = Math.PI * 2
const rnd = (a: number, b: number) => a + Math.random() * (b - a)

const LEDGE_OFFSET_Y = 30 // Hány px hely van a kártya felső éle felett a hósapkának és felcsapódó cseppeknek
const LEDGE_BELOW_Y = 8   // Hány px nyúlik a kártya felső éle alá
const LEDGE_H = LEDGE_OFFSET_Y + LEDGE_BELOW_Y

function parseColor(s: string): RGB | null {
  s = s.trim()
  const h = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s)
  if (h) {
    let v = h[1]
    if (v.length === 3) v = v.split('').map(c => c + c).join('')
    return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)]
  }
  const r = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(s)
  return r ? [+r[1], +r[2], +r[3]] : null
}
const FALLBACK: RGB[] = [[255, 79, 195], [45, 226, 255], [255, 176, 46], [57, 255, 122]]
const VARS = ['--n-pink', '--n-cyan', '--n-amber', '--n-green']
/** Az állapothoz tartozó hangsúlyszín indexe a palettán (óra: rózsaszín, szünet: cián, tanítás előtt: borostyán). */
export const PHASE_FOCUS: Record<string, number> = { lesson: 0, break: 1, before: 2, after: 3, closed: 3 }

function makeSprite([r, g, b]: RGB) {
  const s = document.createElement('canvas')
  s.width = s.height = 64
  const c = s.getContext('2d')!
  const gr = c.createRadialGradient(32, 32, 0, 32, 32, 32)
  gr.addColorStop(0, 'rgba(255,255,255,.95)')
  gr.addColorStop(0.16, `rgba(${r},${g},${b},.9)`)
  gr.addColorStop(0.5, `rgba(${r},${g},${b},.22)`)
  gr.addColorStop(1, `rgba(${r},${g},${b},0)`)
  c.fillStyle = gr
  c.fillRect(0, 0, 64, 64)
  return s
}

/** Előre lerenderelt puha ködfelhő-textúra (128x128), hogy futás közben csak egyetlen GPU blit (drawImage) legyen. */
function makeMistSprite([r, g, b]: RGB) {
  const s = document.createElement('canvas')
  s.width = s.height = 128
  const c = s.getContext('2d')!
  const gr = c.createRadialGradient(64, 64, 4, 64, 64, 64)
  gr.addColorStop(0, `rgba(${r},${g},${b},.78)`)
  gr.addColorStop(0.42, `rgba(${r},${g},${b},.36)`)
  gr.addColorStop(0.75, `rgba(${r},${g},${b},.1)`)
  gr.addColorStop(1, `rgba(${r},${g},${b},0)`)
  c.fillStyle = gr
  c.fillRect(0, 0, 128, 128)
  return s
}

/** Előre lerenderelt többrétegű felhő sprite (320x140). */
function makeCloudSprite([r, g, b]: RGB, rim?: RGB) {
  const s = document.createElement('canvas')
  s.width = 320
  s.height = 140
  const c = s.getContext('2d')!
  const puffs: [number, number, number, number][] = [
    [76, 86, 46, 0.72],
    [126, 62, 56, 0.88],
    [186, 64, 52, 0.84],
    [240, 84, 42, 0.7],
    [156, 86, 48, 0.82],
    [104, 90, 40, 0.74],
    [212, 90, 38, 0.68],
  ]
  for (const [px, py, pr, pa] of puffs) {
    const gr = c.createRadialGradient(px, py, pr * 0.16, px, py, pr)
    gr.addColorStop(0, `rgba(${r},${g},${b},${pa})`)
    gr.addColorStop(0.58, `rgba(${r},${g},${b},${(pa * 0.58).toFixed(2)})`)
    gr.addColorStop(1, `rgba(${r},${g},${b},0)`)
    c.fillStyle = gr
    c.fillRect(px - pr, py - pr, pr * 2, pr * 2)
  }
  if (rim) {
    const [rr, rg, rb] = rim
    const topPuffs: [number, number, number, number][] = [
      [126, 52, 42, 0.42],
      [186, 54, 38, 0.36],
      [78, 76, 32, 0.28],
    ]
    for (const [px, py, pr, pa] of topPuffs) {
      const gr = c.createRadialGradient(px, py, pr * 0.1, px, py, pr)
      gr.addColorStop(0, `rgba(${rr},${rg},${rb},${pa})`)
      gr.addColorStop(0.65, `rgba(${rr},${rg},${rb},${(pa * 0.3).toFixed(2)})`)
      gr.addColorStop(1, `rgba(${rr},${rg},${rb},0)`)
      c.fillStyle = gr
      c.fillRect(px - pr, py - pr, pr * 2, pr * 2)
    }
  }
  return s
}

/** Előre lerenderelt Hold sprite (160x160): izzó ezüstös holdkorong finom kráterekkel és félhold-árnyékkal. */
function makeMoonSprite() {
  const s = document.createElement('canvas')
  s.width = 160
  s.height = 160
  const c = s.getContext('2d')!
  const cx = 80, cy = 80, r = 34

  // Lágy holdudvar
  const halo = c.createRadialGradient(cx, cy, r * 0.8, cx, cy, 78)
  halo.addColorStop(0, 'rgba(210, 232, 255, 0.48)')
  halo.addColorStop(0.45, 'rgba(150, 195, 255, 0.18)')
  halo.addColorStop(1, 'rgba(130, 175, 245, 0)')
  c.fillStyle = halo
  c.fillRect(0, 0, 160, 160)

  // Holdkorong
  const disc = c.createRadialGradient(cx - 10, cy - 10, 4, cx, cy, r)
  disc.addColorStop(0, 'rgba(255, 255, 252, 0.98)')
  disc.addColorStop(0.7, 'rgba(226, 238, 255, 0.94)')
  disc.addColorStop(1, 'rgba(178, 206, 242, 0.88)')
  c.fillStyle = disc
  c.beginPath()
  c.arc(cx, cy, r, 0, Math.PI * 2)
  c.fill()

  // Finom kráterek
  c.save()
  c.beginPath()
  c.arc(cx, cy, r, 0, Math.PI * 2)
  c.clip()
  const craters: [number, number, number, number][] = [
    [cx - 12, cy - 8, 7, 0.14],
    [cx + 6, cy + 12, 9, 0.12],
    [cx - 4, cy + 16, 4.5, 0.15],
    [cx + 14, cy - 14, 5.5, 0.11],
    [cx - 19, cy + 7, 5, 0.13],
  ]
  for (const [kx, ky, kr, ka] of craters) {
    c.fillStyle = `rgba(115, 145, 190, ${ka})`
    c.beginPath()
    c.arc(kx, ky, kr, 0, Math.PI * 2)
    c.fill()
  }
  // Enyhe sötétedés a jobb oldali szegélyen (térhatás)
  const shade = c.createRadialGradient(cx + 16, cy + 6, r * 0.25, cx + 10, cy + 4, r * 1.15)
  shade.addColorStop(0, 'rgba(20, 35, 72, 0.28)')
  shade.addColorStop(0.65, 'rgba(20, 35, 72, 0.08)')
  shade.addColorStop(1, 'rgba(20, 35, 72, 0)')
  c.fillStyle = shade
  c.fillRect(cx - r, cy - r, r * 2, r * 2)
  c.restore()

  return s
}

function makeStickerSprite(glyph: string, glow?: string) {
  const s = document.createElement('canvas')
  s.width = s.height = 48
  const c = s.getContext('2d')!
  if (glow) {
    const gr = c.createRadialGradient(24, 24, 2, 24, 24, 22)
    gr.addColorStop(0, glow)
    gr.addColorStop(1, 'rgba(0,0,0,0)')
    c.globalAlpha = 0.38
    c.fillStyle = gr
    c.fillRect(0, 0, 48, 48)
    c.globalAlpha = 1
  }
  c.font = '700 26px "Google Sans", "Segoe UI Emoji", "Apple Color Emoji", sans-serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillStyle = '#ffffff'
  c.fillText(glyph, 24, 25)
  return s
}

export type CelebrateKind =
  | 'fireworks'
  | 'confetti'
  | 'both'
  | 'arcade'
  | 'matrix'
  | 'cats'
  | 'chill'
  | 'gold'
  | 'warp'
  | 'hacker'
  | 'weather'
  | 'christmas'

interface FestiveFlake { x: number; y: number; vy: number; r: number; a: number; ph: number; sway: number }

interface Orb { x: number; y: number; vx: number; vy: number; r: number; a: number; ci: number; cj: number; t: number; ph: number }
interface Dust { x: number; y: number; vx: number; vy: number; r: number; a: number; ci: number; ph: number; sp: number }
interface Spark { x: number; y: number; vx: number; vy: number; r: number; life: number; max: number; ci: number }
interface Sticker { x: number; y: number; vx: number; vy: number; g: number; rot: number; vr: number; size: number; life: number; max: number; glyph: string; glow?: string }
interface PixelSpark { x: number; y: number; vx: number; vy: number; size: number; life: number; max: number; col: string }
interface MatrixCol { x: number; y: number; v: number; stepAcc: number; stepMs: number; ch: string }
interface Drop { x: number; y: number; v: number; len: number; a: number; bucket: 0 | 1 | 2; ph: number; r: number }
interface MistBand { x: number; y: number; vx: number; w: number; h: number; a: number; ph: number; fg: boolean }
interface Bolt { pts: [number, number][]; branches: [number, number][][]; life: number; max: number }
interface Splash { x: number; y: number; vx: number; vy: number; r: number; life: number; max: number; alpha: number }
interface Ripple { x: number; y: number; r: number; maxR: number; life: number; max: number }
interface Rocket { x: number; y: number; vy: number; ty: number; ci: number }
interface Paper { x: number; y: number; vx: number; vy: number; rot: number; vr: number; w: number; h: number; colStr: string; ph: number }
interface Wave { x: number; y: number; r0: number; r1: number; t: number; max: number; ci: number }

interface Ledge {
  el: HTMLElement
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  docX: number
  docY: number
  vx0: number
  vx1: number
  vy: number
  w: number
  seed: number
  snowDepth: number // 0..1 (a felhalmozódott hó vastagsága)
  drawnSnow: number // utoljára kirajzolt hóvastagság (felesleges újrarajzolás elkerülésére)
  splashes: Splash[]
  ripples: Ripple[]
  empty: boolean
}

export type WeatherKind = 'none' | 'clear' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'storm'

/** WMO időjárási kód -> részletes animációtípus + erősség. */
export function weatherKind(code: number | null | undefined): [WeatherKind, number] {
  if (code == null) return ['none', 0]
  if (code >= 95) return ['storm', code >= 96 ? 1.45 : 1.25]             // Zivatar / Vihar (nagyon sok + villám)
  if (code === 85 || code === 86) return ['snow', 1.35]                  // Hózápor
  if (code >= 71 && code <= 77) return ['snow', code === 75 ? 1.35 : 1]  // Havazás
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) {        // Eső / Zápor (több csapadék)
    const heavy = code === 65 || code === 67 || code === 82
    return ['rain', heavy ? 1.45 : 1.0]
  }
  if (code >= 51 && code <= 57) {                                        // Szitálás (kevés, finom csepp)
    return ['drizzle', code >= 55 ? 0.45 : 0.32]
  }
  if (code === 45 || code === 48) return ['fog', code === 48 ? 1.25 : 1] // Ködös
  if (code === 3) return ['cloudy', 1.25]                                // Borult
  if (code === 1 || code === 2) return ['cloudy', 0.7]                   // Részben felhős
  if (code === 0) return ['clear', 1]                                    // Derült / Napsütés
  return ['none', 0]
}

export class FxEngine {
  private ctxBg: CanvasRenderingContext2D
  private ctxFg: CanvasRenderingContext2D | null = null
  private ledgesRoot: HTMLDivElement | null = null
  private resizeObs: ResizeObserver | null = null
  private w = 0
  private h = 0
  private dpr = 1
  private bgDpr = 1
  private ledgeDpr = 1
  private sc = 1
  private scrollX = 0
  private scrollY = 0
  private orbs: Orb[] = []
  private dust: Dust[] = []
  private sparks: Spark[] = []
  private waves: Wave[] = []
  private pal: RGB[] = []
  private palCss: string[] = []
  private sprites: HTMLCanvasElement[] = []
  private stickerCache = new Map<string, HTMLCanvasElement>()
  private snowSprite!: HTMLCanvasElement
  private sunSprite!: HTMLCanvasElement
  private moonSprite!: HTMLCanvasElement
  private moonGlowSprite!: HTMLCanvasElement
  private mistDarkSprite!: HTMLCanvasElement
  private mistLightSprite!: HTMLCanvasElement
  private cloudDarkSprite!: HTMLCanvasElement
  private cloudLightSprite!: HTMLCanvasElement
  private isNight = false
  private focus = 0
  private additive = true
  private raf = 0
  private last = 0
  private frame = 0
  private time = 0
  private hiddenAt = 0
  private running = false
  private wkind: WeatherKind = 'none'
  private wpow = 0
  private festiveSnow = false
  private festiveFlakes: FestiveFlake[] = []
  private drops: Drop[] = []
  private mists: MistBand[] = []
  private bolts: Bolt[] = []
  private ledges: Ledge[] = []
  private visibleLedges: Ledge[] = []
  private ledgesDirty = true
  private lastLedgeScan = 0
  private hasLedgeActivity = false
  private rockets: Rocket[] = []
  private papers: Paper[] = []
  private stickers: Sticker[] = []
  private pixels: PixelSpark[] = []
  private matrixCols: MatrixCol[] = []
  private matrixUntil = 0
  private queue: { t: number; fn: () => void }[] = []
  private flash = 0
  private nextBolt = 0
  /** Hangjelzés a tűzijáték / konfetti eseményeire (pan: -1…1). */
  onSound?: (kind: 'launch' | 'boom' | 'pop', pan: number) => void

  // Hardver + adaptív teljesítmény-szabályozó (GPU-előnyös, alacsony CPU-terhelés)
  private readonly lowSpec: boolean
  private readonly midSpec: boolean
  private readonly isTouch: boolean
  private baseMaxFps: number
  private currentMaxFps: number
  private ambientMaxFps: number
  private fgDirty = false
  private perfScale = 1
  private avgWorkMs = 4
  private lastPerfAdjust = 0

  constructor(
    private canvasBg: HTMLCanvasElement,
    private canvasFg?: HTMLCanvasElement | null,
    private tv = false
  ) {
    const ctxOpts: CanvasRenderingContext2DSettings = { alpha: true }
    const cBg = canvasBg.getContext('2d', ctxOpts) ?? canvasBg.getContext('2d')
    if (!cBg) throw new Error('A háttér canvas nem érhető el')
    this.ctxBg = cBg
    if (canvasFg) {
      this.ctxFg = canvasFg.getContext('2d', ctxOpts) ?? canvasFg.getContext('2d')
      canvasFg.style.visibility = 'hidden'
    }
    const cores = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency || 4) : 4
    const mem = typeof navigator !== 'undefined' ? ((navigator as { deviceMemory?: number }).deviceMemory || 8) : 8
    this.isTouch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
    this.lowSpec = cores <= 2 || mem <= 2
    this.midSpec = !this.lowSpec && (cores <= 4 || mem <= 4)
    this.baseMaxFps = tv ? POTATO_MAX_FPS : this.lowSpec ? 45 : 60
    this.currentMaxFps = this.baseMaxFps
    this.ambientMaxFps = tv ? POTATO_MAX_FPS : this.lowSpec ? 45 : 60
    if (this.lowSpec) this.perfScale = 0.72
    else if (this.midSpec) this.perfScale = 0.88

    const cs = getComputedStyle(document.documentElement)
    this.pal = VARS.map((v, i) => parseColor(cs.getPropertyValue(v)) ?? FALLBACK[i])
    this.palCss = this.pal.map(([r, g, b]) => `rgb(${r},${g},${b})`)
    this.sprites = this.pal.map(makeSprite)
    this.snowSprite = makeSprite([235, 245, 255])
    this.sunSprite = makeMistSprite([255, 210, 95])
    this.moonSprite = makeMoonSprite()
    this.moonGlowSprite = makeMistSprite([140, 185, 255])
    this.mistDarkSprite = makeMistSprite([185, 215, 245])
    this.mistLightSprite = makeMistSprite([135, 162, 198])
    this.cloudDarkSprite = makeCloudSprite([110, 145, 200], [185, 215, 250])
    this.cloudLightSprite = makeCloudSprite([125, 145, 178], [235, 244, 255])
    try {
      const h = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Europe/Budapest' }).format(new Date()))
      this.isNight = h >= 18 || h < 6
    } catch { /* fallback false */ }
  }

  private syncPerfAttr() {
    if (typeof document === 'undefined') return
    if (this.lowSpec || this.level >= 3 || this.perfScale <= 0.68) {
      document.documentElement.dataset.perf = 'lite'
    } else {
      delete document.documentElement.dataset.perf
    }
  }

  start() {
    if (this.running) return
    this.running = true
    this.additive = document.documentElement.dataset.theme !== 'light'
    this.syncPerfAttr()
    this.scrollX = window.scrollX
    this.scrollY = window.scrollY
    if (!this.ledgesRoot) {
      const root = document.createElement('div')
      root.className = 'fx-ledges-root'
      root.setAttribute('aria-hidden', 'true')
      document.body.appendChild(root)
      this.ledgesRoot = root
    }
    this.resize()
    if (typeof ResizeObserver !== 'undefined') {
      const target = document.querySelector('main') || document.body
      this.resizeObs = new ResizeObserver(() => { this.ledgesDirty = true })
      this.resizeObs.observe(target)
    }
    window.addEventListener('resize', this.onResize)
    window.addEventListener('scroll', this.onScroll, { passive: true })
    window.addEventListener('pointerdown', this.onDown, { passive: true })
    document.addEventListener('visibilitychange', this.onVis)
    document.addEventListener('resume', this.onVis)
    window.addEventListener('focus', this.onVis)
    window.addEventListener('pageshow', this.onVis)
    this.last = performance.now()
    this.raf = requestAnimationFrame(this.tick)
    this.scheduleProbe(4500) // betöltés közben ne ítéljen
  }

  stop() {
    this.running = false
    window.clearTimeout(this.probeTimer); cancelAnimationFrame(this.probeRaf)
    cancelAnimationFrame(this.raf); window.clearTimeout(this.wake)
    this.resizeObs?.disconnect()
    this.resizeObs = null
    window.removeEventListener('resize', this.onResize)
    window.removeEventListener('scroll', this.onScroll)
    window.removeEventListener('pointerdown', this.onDown)
    document.removeEventListener('visibilitychange', this.onVis)
    document.removeEventListener('resume', this.onVis)
    window.removeEventListener('focus', this.onVis)
    window.removeEventListener('pageshow', this.onVis)
    this.ctxBg.clearRect(0, 0, this.canvasBg.width, this.canvasBg.height)
    if (this.ctxFg && this.canvasFg) {
      this.ctxFg.clearRect(0, 0, this.canvasFg.width, this.canvasFg.height)
    }
    for (const l of this.ledges) l.canvas.remove()
    this.ledges = []
    this.visibleLedges = []
    this.ledgesRoot?.remove()
    this.ledgesRoot = null
    if (typeof document !== 'undefined') delete document.documentElement.dataset.perf
  }

  /** Az állapotváltáskor a gömbök fokozatosan átveszik az új állapot színét. */
  setPhase(phase: string) {
    const f = PHASE_FOCUS[phase] ?? 3
    if (f === this.focus) return
    this.focus = f
    for (const o of this.orbs) if (Math.random() < 0.7) { o.ci = o.t >= 1 ? o.cj : o.ci; o.cj = f; o.t = 0 }
  }

  /** Csengetés: gyűrű-hullámok és szikra-robbanás a számlap körül (x, y, a számlap sugara). */
  bell(x: number, y: number, rad: number) {
    if (typeof document !== 'undefined' && document.hidden) return
    for (let i = 0; i < 3; i++) this.waves.push({ x, y, r0: rad * 0.9, r1: rad * (2.6 + i * 0.7), t: -i * 0.16, max: 1.25, ci: this.focus })
    const n = Math.round((this.tv ? 80 : 120) * this.perfScale)
    for (let i = 0; i < n; i++) {
      const a = rnd(0, TAU), sp = rnd(140, 520)
      this.sparks.push({ x: x + Math.cos(a) * rad, y: y + Math.sin(a) * rad, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: rnd(3, 8), life: rnd(0.7, 1.6), max: 1.6, ci: this.pick(0.6) })
    }
    this.capSparks()
  }

  /** Napszak beállítása: nappal Nap sugarakkal, este Hold és csillagok. */
  setNight(night: boolean) {
    this.isNight = night
  }

  /** Finom, teljesítménybarát ünnepi hóesés háttéreffekt (kapcsolható, valódi havazáskor nem dupláz). */
  setFestiveSnow(on: boolean) {
    if (this.festiveSnow === on) return
    this.festiveSnow = on
    this.fitFestiveFlakes()
  }

  private fitFestiveFlakes() {
    if (!this.festiveSnow) {
      this.festiveFlakes.length = 0
      return
    }
    const area = Math.min(1.25, Math.max(0.55, (this.w * this.h) / (1920 * 1080))) * (this.tv ? 0.65 : 1) * this.perfScale
    const want = Math.max(18, Math.round(52 * area))
    while (this.festiveFlakes.length < want) {
      this.festiveFlakes.push({
        x: rnd(0, Math.max(1, this.w)),
        y: rnd(0, Math.max(1, this.h)),
        vy: rnd(22, 54) * this.sc,
        r: rnd(2.2, 5.4) * this.sc,
        a: rnd(0.28, 0.72),
        ph: rnd(0, TAU),
        sway: rnd(10, 26),
      })
    }
    this.festiveFlakes.length = Math.min(this.festiveFlakes.length, want)
  }

  /** Valódi időjárás: derült, felhős/borult, ködös, szitálás, eső, hó, vihar (villámlással). */
  setWeather(code: number | null | undefined) {
    const [k, p] = weatherKind(code)
    if (this.wkind === k && this.wpow === p) return
    const wasSnow = this.wkind === 'snow'
    this.wkind = k
    this.wpow = p
    this.bolts = []
    this.flash = 0
    this.nextBolt = this.time + (k === 'storm' ? rnd(2.2, 5.5) : 999)
    this.scanLedges(true)
    if (k === 'snow' && !wasSnow) {
      for (const l of this.ledges) {
        if (l.snowDepth < 0.35) l.snowDepth = 0.35
      }
    }
    this.fitDrops()
    this.fitMists()
    this.fitFestiveFlakes()
  }

  private getStickerSprite(glyph: string, glow?: string): HTMLCanvasElement {
    const k = glow ? `${glyph}|${glow}` : glyph
    let spr = this.stickerCache.get(k)
    if (!spr) {
      spr = makeStickerSprite(glyph, glow)
      this.stickerCache.set(k, spr)
    }
    return spr
  }

  private spawnStickerFountain(glyphs: string[], count: number, ox: number, oy: number, opts?: { spread?: number; upMin?: number; upMax?: number; g?: number; sizeMin?: number; sizeMax?: number; life?: number; glow?: string }) {
    const cnt = Math.max(6, Math.round(count * this.perfScale))
    const upMin = opts?.upMin ?? 220
    const upMax = opts?.upMax ?? 520
    const spread = opts?.spread ?? 260
    const grav = opts?.g ?? 420
    const life = opts?.life ?? 2.4
    for (let i = 0; i < cnt; i++) {
      this.stickers.push({
        x: ox + rnd(-28, 28),
        y: oy + rnd(-12, 12),
        vx: rnd(-spread, spread),
        vy: -rnd(upMin, upMax),
        g: grav,
        rot: rnd(-0.5, 0.5),
        vr: rnd(-3.5, 3.5),
        size: rnd(opts?.sizeMin ?? 22, opts?.sizeMax ?? 38) * this.sc,
        life: rnd(life * 0.7, life),
        max: life,
        glyph: glyphs[i % glyphs.length],
        glow: opts?.glow,
      })
    }
    if (this.stickers.length > 140) this.stickers.splice(0, this.stickers.length - 140)
  }

  /** Nagy pillanat vagy Easter Egg: mindegyik típushoz egyedi vizuális effekt tartozik. */
  celebrate(kind: CelebrateKind = 'both', power = 1, ox?: number, oy?: number) {
    if (typeof document !== 'undefined' && document.hidden) return
    const k = (this.tv ? 0.7 : 1) * this.perfScale
    const cx = ox ?? this.w * 0.5
    const cy = oy ?? this.h * 0.45

    if (kind === 'matrix') {
      // Zuhanó zöld Mátrix-karakterek az egész képernyőn
      const glyphs = 'アイウエオカキクケコサシスセソタチツテト0123456789ABCDEF'
      const cols = Math.max(14, Math.round((this.w / 28) * this.perfScale))
      this.matrixCols = []
      for (let i = 0; i < cols; i++) {
        this.matrixCols.push({
          x: (i + 0.5) * (this.w / cols) + rnd(-6, 6),
          y: rnd(-this.h * 0.7, 0),
          v: rnd(210, 420) * this.sc,
          stepAcc: 0,
          stepMs: rnd(0.06, 0.14),
          ch: glyphs[(Math.random() * glyphs.length) | 0],
        })
      }
      this.matrixUntil = this.time + 7.5
      this.onSound?.('pop', 0)
      return
    }

    if (kind === 'arcade') {
      // 8-bites pixel robbanások + nagy tűzijátékok
      const cols = ['#ff4fc3', '#2de2ff', '#facc15', '#39ff7a', '#a855f7']
      const burstOrigins: [number, number][] = [
        [this.w * 0.25, this.h * 0.32],
        [this.w * 0.75, this.h * 0.32],
        [this.w * 0.5, this.h * 0.45],
      ]
      burstOrigins.forEach(([bx, by], idx) => {
        this.queue.push({
          t: this.time + idx * 0.28,
          fn: () => {
            this.onSound?.('boom', (bx / this.w) * 2 - 1)
            const cnt = Math.round(52 * this.perfScale)
            for (let i = 0; i < cnt; i++) {
              const a = (i / cnt) * TAU
              const sp = rnd(120, 380) * this.sc
              this.pixels.push({
                x: bx,
                y: by,
                vx: Math.cos(a) * sp,
                vy: Math.sin(a) * sp,
                size: rnd(5, 11) * this.sc,
                life: rnd(0.9, 1.6),
                max: 1.6,
                col: cols[i % cols.length],
              })
            }
            if (this.pixels.length > 260) this.pixels.splice(0, this.pixels.length - 260)
            this.waves.push({ x: bx, y: by, r0: 8, r1: 240 * this.sc, t: 0, max: 0.55, ci: idx % this.pal.length })
          },
        })
      })
      const n = Math.max(4, Math.round(6 * power * this.perfScale))
      for (let i = 0; i < n; i++) this.queue.push({ t: this.time + 0.5 + i * 0.45, fn: () => this.launch(rnd(0.15, 0.85)) })
      return
    }

    if (kind === 'cats') {
      this.spawnStickerFountain(['🐱', '🐾', '😺', '💖'], 42, this.w * 0.5, this.h * 0.85, {
        spread: this.w * 0.38,
        upMin: 360,
        upMax: 680,
        g: 390,
        life: 3.1,
        glow: 'rgba(255,79,195,0.65)',
      })
      this.onSound?.('pop', 0)
      return
    }

    if (kind === 'chill') {
      // Alulról lassan felszálló pihenő-buborékok + nyugodt hullámok
      const cnt = Math.round(32 * this.perfScale)
      const glyphs = ['🫧', '☕', '🛋️', '✨', '🎧']
      for (let i = 0; i < cnt; i++) {
        this.queue.push({
          t: this.time + rnd(0, 1.4),
          fn: () => {
            this.stickers.push({
              x: rnd(this.w * 0.08, this.w * 0.92),
              y: this.h + 24,
              vx: rnd(-35, 35),
              vy: -rnd(120, 230),
              g: -18,
              rot: rnd(-0.2, 0.2),
              vr: rnd(-0.8, 0.8),
              size: rnd(24, 40) * this.sc,
              life: rnd(2.8, 4.2),
              max: 4.2,
              glyph: glyphs[(Math.random() * glyphs.length) | 0],
              glow: 'rgba(45,226,255,0.55)',
            })
          },
        })
      }
      for (let i = 0; i < 3; i++) {
        this.waves.push({ x: cx, y: cy, r0: 12, r1: Math.min(this.w, this.h) * (0.45 + i * 0.14), t: -i * 0.22, max: 1.5, ci: 1 })
      }
      this.onSound?.('pop', 0)
      return
    }

    if (kind === 'gold') {
      // Arany harang + csillagzuhatag + arany konfetti
      this.spawnStickerFountain(['🔔', '⭐', '✨', '👑'], 34, this.w * 0.5, this.h * 0.42, {
        spread: this.w * 0.36,
        upMin: 220,
        upMax: 520,
        g: 340,
        life: 3.0,
        glow: 'rgba(250,204,21,0.75)',
      })
      const goldCols: RGB[] = [[250, 204, 21], [254, 240, 138], [245, 158, 11], [255, 255, 255]]
      const n = Math.round(90 * k)
      for (let i = 0; i < n; i++) {
        const c = goldCols[i % goldCols.length]
        this.queue.push({
          t: this.time + rnd(0, 1.5),
          fn: () => this.papers.push({
            x: rnd(0, this.w), y: rnd(-40, -8), vx: rnd(-40, 40), vy: rnd(130, 250),
            rot: rnd(0, TAU), vr: rnd(-6, 6), w: rnd(7, 13) * this.sc, h: rnd(4, 8) * this.sc,
            colStr: `rgb(${c[0]},${c[1]},${c[2]})`, ph: rnd(0, TAU),
          }),
        })
      }
      this.waves.push({ x: cx, y: cy, r0: 16, r1: Math.min(this.w, this.h) * 0.65, t: 0, max: 1.2, ci: 2 })
      this.onSound?.('boom', 0)
      return
    }

    if (kind === 'warp') {
      // Időörvény: órából kiinduló koncentrikus gyűrűk + hipertér csillagcsíkok
      for (let i = 0; i < 6; i++) {
        this.waves.push({
          x: cx,
          y: cy,
          r0: 18,
          r1: Math.max(this.w, this.h) * (0.35 + i * 0.14),
          t: -i * 0.14,
          max: 1.15,
          ci: i % this.pal.length,
        })
      }
      const n = Math.round(110 * this.perfScale)
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + rnd(-0.08, 0.08)
        const sp = rnd(260, 760) * this.sc
        this.sparks.push({ x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: rnd(3, 6.5), life: rnd(0.8, 1.5), max: 1.5, ci: i % this.pal.length })
      }
      this.capSparks()
      this.onSound?.('launch', 0)
      return
    }

    if (kind === 'hacker') {
      this.spawnStickerFountain(['0', '1', '</>', '{ }', '⚡'], 36, cx, cy, {
        spread: 240,
        upMin: 340,
        upMax: 620,
        g: 460,
        life: 2.3,
        sizeMin: 18,
        sizeMax: 28,
        glow: 'rgba(45,226,255,0.75)',
      })
      this.onSound?.('pop', 0)
      return
    }

    if (kind === 'weather') {
      this.spawnStickerFountain(['☀️', '🌙', '⚡', '❄️', '🌈', '☁️'], 34, cx, cy, {
        spread: 280,
        upMin: 240,
        upMax: 520,
        g: 360,
        life: 2.6,
        glow: 'rgba(120,200,255,0.65)',
      })
      this.waves.push({ x: cx, y: cy, r0: 10, r1: 220 * this.sc, t: 0, max: 0.85, ci: 1 })
      this.onSound?.('pop', 0)
      return
    }

    if (kind === 'christmas') {
      this.spawnStickerFountain(['❄️', '🎄', '🎁', '⭐', '🔔', '✨'], 34, cx, cy, {
        spread: this.w * 0.34,
        upMin: 220,
        upMax: 480,
        g: 310,
        life: 2.8,
        glow: 'rgba(255, 209, 102, 0.72)',
      })
      const xmasCols: RGB[] = [[230, 57, 70], [45, 212, 130], [255, 209, 102], [248, 250, 252]]
      const n = Math.round(70 * k)
      for (let i = 0; i < n; i++) {
        const c = xmasCols[i % xmasCols.length]
        this.queue.push({
          t: this.time + rnd(0, 1.1),
          fn: () => this.papers.push({
            x: rnd(0, this.w), y: rnd(-36, -6), vx: rnd(-35, 35), vy: rnd(115, 220),
            rot: rnd(0, TAU), vr: rnd(-5, 5), w: rnd(6, 12) * this.sc, h: rnd(4, 7) * this.sc,
            colStr: `rgb(${c[0]},${c[1]},${c[2]})`, ph: rnd(0, TAU),
          }),
        })
      }
      this.onSound?.('pop', 0)
      return
    }

    if (kind !== 'confetti') {
      const n = Math.max(4, Math.round(9 * power * this.perfScale))
      for (let i = 0; i < n; i++) this.queue.push({ t: this.time + 0.2 + i * 0.55 + rnd(0, 0.25), fn: () => this.launch(rnd(0.12, 0.88)) })
    }
    if (kind !== 'fireworks') {
      const n = Math.round(120 * power * k)
      for (let i = 0; i < n; i++) this.queue.push({ t: this.time + rnd(0, 2.0), fn: () => this.papers.push(this.newPaper()) })
      for (const at of [0, 0.35, 0.8]) this.queue.push({ t: this.time + at, fn: () => this.onSound?.('pop', rnd(-0.8, 0.8)) })
    }
  }

  private launch(fx: number) {
    this.onSound?.('launch', fx * 2 - 1)
    this.rockets.push({ x: this.w * fx, y: this.h + 10, vy: -rnd(this.h * 0.75, this.h * 1.0), ty: rnd(this.h * 0.14, this.h * 0.45), ci: (Math.random() * this.pal.length) | 0 })
  }

  private explode(x: number, y: number, ci: number) {
    this.onSound?.('boom', (x / this.w) * 2 - 1)
    const n = Math.round((this.tv ? 55 : 80) * this.perfScale), sp0 = rnd(190, 330) * this.sc, two = (ci + 1 + ((Math.random() * 3) | 0)) % this.pal.length
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rnd(-0.05, 0.05), sp = sp0 * (i % 2 ? 1 : 0.62) * rnd(0.92, 1.05)
      this.sparks.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: rnd(3, 6), life: rnd(1.1, 1.8), max: 1.8, ci: i % 2 ? ci : two })
    }
    this.waves.push({ x, y, r0: 4, r1: sp0 * 0.45, t: 0, max: 0.5, ci })
    this.capSparks()
  }

  private newPaper(): Paper {
    const cols: RGB[] = [...this.pal, [138, 92, 255], [255, 255, 255]]
    const c = cols[(Math.random() * cols.length) | 0]
    return {
      x: rnd(0, this.w), y: rnd(-40, -8), vx: rnd(-40, 40), vy: rnd(130, 260),
      rot: rnd(0, TAU), vr: rnd(-6, 6), w: rnd(7, 13) * this.sc, h: rnd(4, 8) * this.sc,
      colStr: `rgb(${c[0]},${c[1]},${c[2]})`, ph: rnd(0, TAU)
    }
  }

  private fitDrops() {
    const area = Math.min(1.35, Math.max(0.55, (this.w * this.h) / (1920 * 1080))) * (this.tv ? 0.6 : 1) * this.perfScale
    let base = 0
    if (this.wkind === 'drizzle') base = 105        // wpow 0.32..0.45 -> ~34..47 finom csepp
    else if (this.wkind === 'rain') base = 138      // wpow 1.0..1.45  -> ~138..200 esőcsepp
    else if (this.wkind === 'storm') base = 228     // wpow 1.25..1.45 -> ~285..330 sűrű viharos csepp
    else if (this.wkind === 'snow') base = 115      // wpow 1.0..1.35  -> ~115..155 hópihe

    const want = base === 0 ? 0 : Math.max(12, Math.round(base * this.wpow * area))
    while (this.drops.length < want) this.drops.push(this.newDrop(true))
    this.drops.length = Math.min(this.drops.length, want)
  }

  private resetDrop(d: Drop, anywhere: boolean): Drop {
    const snow = this.wkind === 'snow'
    const drizzle = this.wkind === 'drizzle'
    const storm = this.wkind === 'storm'
    d.x = snow ? rnd(-20, this.w + 20) : rnd(-20, this.w + (storm ? 320 : 220))
    d.y = anywhere ? rnd(0, this.h) : rnd(-60, -5)
    const a = snow ? rnd(0.5, 0.92) : drizzle ? rnd(0.24, 0.48) : storm ? rnd(0.52, 0.95) : rnd(0.4, 0.85)
    d.a = a
    d.bucket = a < 0.45 ? 0 : a < 0.72 ? 1 : 2
    d.v = snow ? rnd(42, 92) : drizzle ? rnd(360, 540) : storm ? rnd(920, 1320) : rnd(680, 960)
    d.len = (drizzle ? rnd(8, 15) : storm ? rnd(24, 44) : rnd(16, 30)) * this.sc
    d.ph = rnd(0, TAU)
    d.r = snow ? rnd(3.2, 7.5) : 4
    return d
  }

  private newDrop(anywhere: boolean): Drop {
    return this.resetDrop({ x: 0, y: 0, v: 0, len: 0, a: 0, bucket: 0, ph: 0, r: 4 }, anywhere)
  }

  private fitMists() {
    let wantBg = 0
    let wantFg = 0
    if (this.wkind === 'fog') {
      wantBg = Math.round(8 * this.wpow * this.perfScale)
      wantFg = Math.round(3 * this.perfScale)
    } else if (this.wkind === 'cloudy') {
      wantBg = Math.max(6, Math.round(9 * this.wpow * this.perfScale))
      wantFg = this.wpow > 1 ? Math.max(2, Math.round(3 * this.perfScale)) : 1
    } else if (this.wkind === 'rain' || this.wkind === 'storm') {
      wantBg = this.wkind === 'storm' ? 4 : 2
      wantFg = this.wkind === 'storm' ? 2 : 0
    }

    const total = wantBg + wantFg
    this.mists = []
    for (let i = 0; i < total; i++) {
      const isFg = i >= wantBg
      const isCloud = this.wkind === 'cloudy'
      const isFog = this.wkind === 'fog'
      const bw = isCloud ? rnd(260, 520) * this.sc : rnd(420, 780) * this.sc
      const bh = isCloud ? bw * 0.44 : rnd(170, 320) * this.sc
      const y = isCloud ? rnd(-bh * 0.15, this.h * 0.48) : rnd(-bh * 0.15, this.h - bh * 0.35)
      const vx = (isCloud ? rnd(8, 22) : isFog ? rnd(10, 26) : rnd(28, 65)) * (Math.random() < 0.85 ? 1 : -1)
      const a = isFg
        ? (isCloud ? rnd(0.18, 0.32) : isFog ? rnd(0.055, 0.105) : rnd(0.035, 0.07))
        : (isCloud ? rnd(0.48, 0.78) : isFog ? rnd(0.16, 0.3) : rnd(0.08, 0.16))
      this.mists.push({ x: rnd(-bw * 0.4, this.w), y, vx, w: bw, h: bh, a, ph: rnd(0, TAU), fg: isFg })
    }
  }

  private spawnLightning() {
    const startX = rnd(this.w * 0.1, this.w * 0.9)
    const endY = rnd(this.h * 0.36, this.h * 0.68)
    const segs = 8
    const pts: [number, number][] = [[startX, 0]]
    const branches: [number, number][][] = []
    let cx = startX, cy = 0
    for (let i = 1; i <= segs; i++) {
      cx += rnd(-42, 42) * this.sc
      cy = (i / segs) * endY + rnd(-10, 10)
      pts.push([cx, cy])
      if (i >= 2 && i <= 6 && Math.random() < 0.45) {
        let bx = cx, by = cy
        const br: [number, number][] = [[bx, by]]
        const dir = Math.random() < 0.5 ? -1 : 1
        for (let k = 0; k < 3; k++) {
          bx += dir * rnd(18, 40) * this.sc
          by += rnd(22, 48) * this.sc
          br.push([bx, by])
        }
        branches.push(br)
      }
    }
    this.bolts.push({ pts, branches, life: 0.28, max: 0.28 })
    if (this.bolts.length > 3) this.bolts.shift()
    this.flash = 1
    this.queue.push({ t: this.time + 0.14, fn: () => { this.flash = 0.72 } })
  }

  /** Kártyához kötött eső-becsapódás (localX: 0..l.w a kártya saját koordináta-rendszerében). */
  private createLedgeSplash(l: Ledge, localX: number, localTopY: number, droplets: number) {
    for (let i = 0; i < droplets; i++) {
      l.splashes.push({
        x: localX + rnd(-2, 2),
        y: localTopY - 1,
        vx: rnd(-45, 25),
        vy: -rnd(55, 130) * this.sc,
        r: rnd(1.2, 2.2) * this.sc,
        life: rnd(0.15, 0.3),
        max: 0.3,
        alpha: rnd(0.6, 0.92),
      })
    }
    if (l.splashes.length > 42) l.splashes.splice(0, l.splashes.length - 42)

    l.ripples.push({
      x: localX,
      y: localTopY + 1,
      r: 1,
      maxR: rnd(4, 9) * this.sc,
      life: 0.26,
      max: 0.26,
    })
    if (l.ripples.length > 28) l.ripples.splice(0, l.ripples.length - 28)
  }

  burst(x: number, y: number, n = 16, power = 1) {
    const cnt = Math.round(n * this.perfScale)
    for (let i = 0; i < cnt; i++) {
      const a = rnd(0, TAU), sp = rnd(60, 260) * power
      this.sparks.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: rnd(2.5, 6), life: rnd(0.5, 1.2), max: 1.2, ci: this.pick(0.45) })
    }
    this.capSparks()
  }

  // ---- kártya-peremek szkennelése (nulla layout thrashing: először minden DOM-olvasás, utána az írások!) ----
  private scanLedges(force = false) {
    const now = performance.now()
    if (!force && !this.ledgesDirty && now - this.lastLedgeScan < 1600) return
    this.lastLedgeScan = now
    this.ledgesDirty = false
    if (!this.ledgesRoot) return
    const needLedges = this.wkind === 'snow' || this.wkind === 'rain' || this.wkind === 'drizzle' || this.wkind === 'storm'
    if (!needLedges) {
      if (this.ledges.length) {
        for (const l of this.ledges) l.canvas.remove()
        this.ledges = []
        this.visibleLedges = []
      }
      this.hasLedgeActivity = false
      return
    }

    const els = Array.from(
      document.querySelectorAll<HTMLElement>('.panel, .bento-hdr, .ticker')
    ).filter(el => {
      if (el.closest('.mymodal-bg, .alertfs, .maint-overlay, .askbox, .testlab-dock')) return false
      let p = el.parentElement
      while (p) {
        if (p.matches && p.matches('.panel, .bento-hdr, .ticker')) return false
        p = p.parentElement
      }
      return true
    })

    // 1. FÁZIS: CSAK olvasás (getBoundingClientRect egyetlen batch-ben, nulla köztes DOM-írás!)
    const sx = window.scrollX
    const sy = window.scrollY
    this.scrollX = sx
    this.scrollY = sy
    const measured: { el: HTMLElement; w: number; docX: number; docY: number; vx0: number; vx1: number; vy: number }[] = []
    for (const el of els) {
      const r = el.getBoundingClientRect()
      if (r.width <= 30 || r.height <= 20) continue
      measured.push({
        el,
        w: Math.round(r.width),
        docX: Math.round(r.left + sx),
        docY: Math.round(r.top + sy),
        vx0: r.left,
        vx1: r.right,
        vy: r.top,
      })
    }

    // 2. FÁZIS: DOM-módosítások és cache frissítése
    const prevMap = new Map<HTMLElement, Ledge>()
    for (const l of this.ledges) prevMap.set(l.el, l)

    const next: Ledge[] = []
    for (const m of measured) {
      let l = prevMap.get(m.el)
      if (l) {
        prevMap.delete(m.el)
        this.applyLedgeGeometry(l, m.docX, m.docY, m.w, m.vx0, m.vx1, m.vy)
        next.push(l)
      } else {
        const canvas = document.createElement('canvas')
        canvas.className = 'fx-ledge'
        const ctx = canvas.getContext('2d')
        if (!ctx) continue
        this.ledgesRoot.appendChild(canvas)
        l = {
          el: m.el,
          canvas,
          ctx,
          docX: -99999,
          docY: -99999,
          vx0: m.vx0,
          vx1: m.vx1,
          vy: m.vy,
          w: 0,
          seed: rnd(0, 100),
          snowDepth: this.wkind === 'snow' ? 0.35 : 0,
          drawnSnow: -1,
          splashes: [],
          ripples: [],
          empty: true,
        }
        this.applyLedgeGeometry(l, m.docX, m.docY, m.w, m.vx0, m.vx1, m.vy)
        next.push(l)
      }
    }

    for (const old of prevMap.values()) old.canvas.remove()
    this.ledges = next
    this.refreshVisibleLedges()
  }

  private applyLedgeGeometry(l: Ledge, docX: number, docY: number, w: number, vx0: number, vx1: number, vy: number) {
    l.vx0 = vx0
    l.vx1 = vx1
    l.vy = vy
    const targetW = Math.max(1, Math.round(w * this.ledgeDpr))
    const targetH = Math.max(1, Math.round(LEDGE_H * this.ledgeDpr))
    if (l.w !== w || l.canvas.width !== targetW || l.canvas.height !== targetH) {
      l.w = w
      l.canvas.width = targetW
      l.canvas.height = targetH
      l.canvas.style.width = `${w}px`
      l.canvas.style.height = `${LEDGE_H}px`
      l.drawnSnow = -1
      l.empty = false
    }
    if (l.docX !== docX || l.docY !== docY) {
      l.docX = docX
      l.docY = docY
      l.canvas.style.transform = `translate3d(${docX}px, ${docY - LEDGE_OFFSET_Y}px, 0)`
    }
  }

  private refreshVisibleLedges() {
    this.visibleLedges.length = 0
    for (const l of this.ledges) {
      l.vx0 = l.docX - this.scrollX
      l.vx1 = l.vx0 + l.w
      l.vy = l.docY - this.scrollY
      if (l.vy >= -40 && l.vy <= this.h + 40 && l.vx1 > 0 && l.vx0 < this.w) {
        this.visibleLedges.push(l)
      }
    }
  }

  // ---- belső részek ----
  private onResize = () => this.resize()
  private onScroll = () => {
    this.scrollX = window.scrollX
    this.scrollY = window.scrollY
    this.refreshVisibleLedges()
  }
  /** Amíg a fül rejtve volt, a központi valós idővel előreléptetjük/lejáratjuk az átmeneti effekteket, hogy visszatéréskor ne fussanak le késve. */
  private expireTransient(awaySec: number) {
    this.time += awaySec
    if (this.queue.length) {
      this.queue = this.queue.filter(q => q.t > this.time)
    }
    for (let i = this.waves.length - 1; i >= 0; i--) {
      this.waves[i].t += awaySec
      if (this.waves[i].t > this.waves[i].max) {
        this.waves[i] = this.waves[this.waves.length - 1]
        this.waves.pop()
      }
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      this.sparks[i].life -= awaySec
      if (this.sparks[i].life <= 0) {
        this.sparks[i] = this.sparks[this.sparks.length - 1]
        this.sparks.pop()
      }
    }
    for (let i = this.pixels.length - 1; i >= 0; i--) {
      this.pixels[i].life -= awaySec
      if (this.pixels[i].life <= 0) {
        this.pixels[i] = this.pixels[this.pixels.length - 1]
        this.pixels.pop()
      }
    }
    for (let i = this.stickers.length - 1; i >= 0; i--) {
      this.stickers[i].life -= awaySec
      if (this.stickers[i].life <= 0) {
        this.stickers[i] = this.stickers[this.stickers.length - 1]
        this.stickers.pop()
      }
    }
    for (let i = this.papers.length - 1; i >= 0; i--) {
      const p = this.papers[i]
      p.y += p.vy * awaySec
      if (p.y > this.h + 24) {
        this.papers[i] = this.papers[this.papers.length - 1]
        this.papers.pop()
      }
    }
    if (awaySec >= 1.5) this.rockets.length = 0
    if (awaySec >= 0.5) this.bolts.length = 0
    this.flash = Math.max(0, this.flash - awaySec * 2)
    if (this.matrixCols.length && this.time >= this.matrixUntil) {
      this.matrixCols.length = 0
    }
    if (this.ctxFg && this.canvasFg) {
      this.ctxFg.clearRect(0, 0, this.canvasFg.width, this.canvasFg.height)
    }
  }

  private onVis = () => {
    if (document.hidden) {
      cancelAnimationFrame(this.raf); window.clearTimeout(this.wake)
      if (!this.hiddenAt) this.hiddenAt = performance.now()
      this.queue.length = 0
    } else if (this.running) {
      cancelAnimationFrame(this.raf); window.clearTimeout(this.wake)
      const now = performance.now()
      const awaySec = this.hiddenAt ? Math.max(0, (now - this.hiddenAt) / 1000) : 0
      this.hiddenAt = 0
      if (awaySec > 0.25) this.expireTransient(awaySec)
      this.last = now
      this.raf = requestAnimationFrame(this.tick)
      this.slow = 0; this.good = 0
      this.scheduleProbe(2500)
    }
  }
  private onDown = (e: PointerEvent) => { this.burst(e.clientX, e.clientY, 16, 1); if (this.running) { window.clearTimeout(this.wake); cancelAnimationFrame(this.raf); this.raf = requestAnimationFrame(this.tick) } }
  private pick(focusWeight: number) { return Math.random() < focusWeight ? this.focus : (Math.random() * this.pal.length) | 0 }
  private capSparks() {
    const maxSparks = this.lowSpec ? 180 : 420
    if (this.sparks.length > maxSparks) this.sparks.splice(0, this.sparks.length - maxSparks)
  }

  private resize() {
    const w = window.innerWidth, h = window.innerHeight
    const rawDpr = window.devicePixelRatio || 1
    this.dpr = this.tv || this.lowSpec || this.isTouch ? 1 : this.midSpec ? Math.min(rawDpr, 1.1) : Math.min(rawDpr, 1.15)
    this.ledgeDpr = this.tv || this.lowSpec || this.isTouch ? 1 : Math.min(rawDpr, 1.15)

    if (this.level >= 1) this.dpr *= 0.5
    this.bgDpr = this.level >= 1 ? 0.5 : 1
    this.canvasBg.width = Math.round(w * this.bgDpr)
    this.canvasBg.height = Math.round(h * this.bgDpr)
    if (this.canvasFg) {
      this.canvasFg.width = Math.round(w * this.dpr)
      this.canvasFg.height = Math.round(h * this.dpr)
      if (this.ctxFg) {
        this.ctxFg.setTransform(1, 0, 0, 1, 0, 0)
        this.ctxFg.clearRect(0, 0, this.canvasFg.width, this.canvasFg.height)
      }
      this.fgDirty = false
    }
    this.w = w; this.h = h
    this.sc = Math.max(0.6, Math.min(1.5, Math.min(w, h) / 900))
    const k = Math.min(1.35, Math.max(0.55, (w * h) / (1920 * 1080))) * (this.tv ? 0.6 : 1) * this.perfScale
    const no = Math.max(6, Math.round(10 * k)), nd = Math.max(14, Math.round(34 * k))
    while (this.orbs.length < no) this.orbs.push(this.newOrb())
    this.orbs.length = Math.min(this.orbs.length, no)
    while (this.dust.length < nd) this.dust.push(this.newDust())
    this.dust.length = Math.min(this.dust.length, nd)
    this.scanLedges(true)
    this.fitDrops()
    this.fitMists()
    this.fitFestiveFlakes()
  }

  private newOrb(): Orb {
    const c = this.pick(0.5)
    return { x: rnd(0, this.w), y: rnd(0, this.h), vx: rnd(-18, 18), vy: rnd(-14, 14), r: rnd(70, 170) * this.sc, a: rnd(0.05, 0.12), ci: c, cj: c, t: 1, ph: rnd(0, TAU) }
  }
  private newDust(): Dust {
    return { x: rnd(0, this.w), y: rnd(0, this.h), vx: rnd(-6, 6), vy: rnd(-26, -6), r: rnd(2, 6), a: rnd(0.25, 0.8), ci: this.pick(0.4), ph: rnd(0, TAU), sp: rnd(0.8, 2.6) }
  }

  /**
   * Gyenge gép felismerése a képkockák valódi üteméből (a rajzolás grafikai része a JS-időben nem látszik).
   * 0: teljes minőség • 1: félfelbontású részecske-vászon (elmosódott fények, alig látszik) • 2: a lebegő részecskék pihennek (a csengetés, szikrák stb. megmaradnak) • 3: „lite” stílus
   */
  private level = 0
  private slow = 0
  private good = 0
  private probeTimer = 0
  private probeRaf = 0
  private fastDisplay = false
  private retryAt = 0
  private retryWait = 600_000
  private setLevel(level: number) {
    this.level = level
    this.slow = 0
    this.good = 0
    this.retryAt = performance.now() + this.retryWait
    this.syncPerfAttr()
    this.resize()
  }
  /**
   * Pár másodpercenként 24 képkockányi mintát vesz; két egymást követő lassú minta után lép eggyel könnyebbre. Négy jó minta után abbahagyja.
   * Ha egyszerűsített, tíz perc múlva újra kipróbálja a teljes minőséget (lehet, hogy csak átmenetileg volt lassú a gép), utána mindig kétszer annyit vár.
   */
  private scheduleProbe(delay: number) {
    window.clearTimeout(this.probeTimer)
    cancelAnimationFrame(this.probeRaf)
    if (this.level >= 3 || this.good >= 4) {
      if (this.level) this.probeTimer = window.setTimeout(() => {
        this.retryWait *= 2
        this.setLevel(0)
        this.scheduleProbe(2500)
      }, Math.max(0, this.retryAt - performance.now()))
      return
    }
    this.probeTimer = window.setTimeout(() => {
      let first = 0, prev = 0, n = 0, min = 1e9
      const frame = (ts: number) => {
        if (!this.running || document.hidden) return
        if (!first) first = ts
        else { n += 1; min = Math.min(min, ts - prev) }
        if (n && min > 2) this.vsync = Math.min(this.vsync, min)
        prev = ts
        if (n < 24) { this.probeRaf = requestAnimationFrame(frame); return }
        const avg = (prev - first) / n
        // 50 kép/mp alatt lassú. Amíg 26 ms-nál rövidebb közt nem láttunk, a kijelző 30 Hz-es is lehet: ott csak 25 kép/mp alatt az.
        if (min < 26) this.fastDisplay = true
        if (avg > (this.fastDisplay ? 20 : 40)) { this.slow += 1; this.good = 0 } else { this.slow = 0; this.good += 1 }
        if (this.slow >= 2) this.setLevel(this.level + 1)
        this.scheduleProbe(2500)
      }
      this.probeRaf = requestAnimationFrame(frame)
    }, delay)
  }
  /** A kijelző képkockaköze (ms), a legrövidebb mért közből (60 Hz: 16,7 • 240 Hz: 4,2). */
  private vsync = 16.7
  private wake = 0
  /** A következő rajzolásig alszik: két rajzolás közt nem ébreszti fel feleslegesen az egész oldalt. */
  private sleepUntilNext(targetFps: number) {
    window.clearTimeout(this.wake)
    if (targetFps >= 58) { this.raf = requestAnimationFrame(this.tick); return }
    const wait = this.last + 1000 / targetFps - 1 - performance.now()
    const lead = this.vsync * 0.5 + 0.5 // fél képkockával a rajzolás előtt ébred, így egyetlen felesleges képkockát sem kér
    if (wait <= lead + 1) { this.raf = requestAnimationFrame(this.tick); return }
    this.wake = window.setTimeout(() => { if (this.running) this.raf = requestAnimationFrame(this.tick) }, wait - lead)
  }

  private tick = (now: number) => {
    if (!this.running || document.hidden) return
    const hasBurst =
      this.rockets.length > 0 ||
      this.sparks.length > 0 ||
      this.papers.length > 0 ||
      this.waves.length > 0 ||
      this.bolts.length > 0 ||
      this.pixels.length > 0 ||
      this.stickers.length > 0 ||
      this.matrixCols.length > 0 ||
      this.flash > 0.02
    if (this.level >= 2 && !hasBurst && !this.queue.length) {
      // Pihenő részecskék: a vásznak eltűnnek, és csak ötödmásodpercenként nézünk rá, van-e új (vagy időzített) effekt
      this.canvasBg.style.visibility = 'hidden'
      if (this.canvasFg) this.canvasFg.style.visibility = 'hidden'
      this.last = now
      this.wake = window.setTimeout(() => this.tick(performance.now()), 200)
      return
    }
    if (this.canvasBg.style.visibility) this.canvasBg.style.visibility = ''
    const baseTargetFps = hasBurst ? this.currentMaxFps : Math.min(this.currentMaxFps, this.ambientMaxFps)
    const targetFps = isPotatoActive() ? Math.min(baseTargetFps, POTATO_MAX_FPS) : baseTargetFps
    if (now - this.last < 1000 / targetFps - 1.2) { this.sleepUntilNext(targetFps); return }
    const dt = Math.min(0.05, (now - this.last) / 1000 || 0.016)
    this.last = now
    this.time += dt
    if (++this.frame % 30 === 0) this.additive = document.documentElement.dataset.theme !== 'light'

    const t0 = performance.now()
    this.step(dt)
    this.draw()
    const workMs = performance.now() - t0
    this.sleepUntilNext(targetFps)
    this.avgWorkMs = this.avgWorkMs * 0.92 + workMs * 0.08

    // Adaptív teljesítmény-figyelő: először részecske-sűrűséget csökkent, csak extrém lassulásnál vesz vissza FPS-t
    if (now - this.lastPerfAdjust > 2000) {
      this.lastPerfAdjust = now
      if (this.avgWorkMs > 10.5 && this.perfScale > 0.56) {
        this.perfScale = Math.max(0.55, +(this.perfScale - 0.12).toFixed(2))
        if (this.avgWorkMs > 14) {
          this.currentMaxFps = Math.max(this.lowSpec || this.tv ? POTATO_MAX_FPS : 45, this.baseMaxFps - 15)
        }
        this.syncPerfAttr()
        this.fitDrops()
        this.fitMists()
      } else if (this.avgWorkMs < 5.0 && this.perfScale < (this.lowSpec ? 0.72 : 1)) {
        this.perfScale = Math.min(this.lowSpec ? 0.75 : 1, +(this.perfScale + 0.08).toFixed(2))
        this.currentMaxFps = this.baseMaxFps
        this.syncPerfAttr()
        this.fitDrops()
        this.fitMists()
      }
    }
  }

  private step(dt: number) {
    const { w, h } = this
    for (const o of this.orbs) {
      o.x += o.vx * dt; o.y += o.vy * dt
      if (o.t < 1) { o.t = Math.min(1, o.t + dt / 1.4); if (o.t >= 1) o.ci = o.cj }
      if (o.x < -o.r) o.x = w + o.r; else if (o.x > w + o.r) o.x = -o.r
      if (o.y < -o.r) o.y = h + o.r; else if (o.y > h + o.r) o.y = -o.r
    }
    for (const d of this.dust) {
      d.x += d.vx * dt; d.y += d.vy * dt
      if (d.y < -10) { d.y = h + 10; d.x = rnd(0, w) }
      if (d.x < -10) d.x = w + 10; else if (d.x > w + 10) d.x = -10
    }
    for (let i = this.queue.length - 1; i >= 0; i--) {
      if (this.queue[i].t <= this.time) {
        const q = this.queue[i]
        this.queue[i] = this.queue[this.queue.length - 1]
        this.queue.pop()
        q.fn()
      }
    }
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i]
      r.y += r.vy * dt; r.vy *= 1 - 0.6 * dt
      if (Math.random() < 0.75) this.sparks.push({ x: r.x + rnd(-2, 2), y: r.y, vx: rnd(-14, 14), vy: rnd(10, 50), r: rnd(2, 3.5), life: rnd(0.25, 0.5), max: 0.5, ci: r.ci })
      if (r.y <= r.ty || r.vy > -60) {
        this.explode(r.x, r.y, r.ci)
        this.rockets[i] = this.rockets[this.rockets.length - 1]
        this.rockets.pop()
      }
    }
    for (let i = this.papers.length - 1; i >= 0; i--) {
      const q = this.papers[i]
      q.y += q.vy * dt; q.x += (q.vx + Math.sin(this.time * 2.4 + q.ph) * 55) * dt; q.rot += q.vr * dt
      if (q.y > h + 20) {
        this.papers[i] = this.papers[this.papers.length - 1]
        this.papers.pop()
      }
    }

    // Felhők / ködfelhők mozgatása
    for (const m of this.mists) {
      m.x += m.vx * dt
      if (m.vx > 0 && m.x > w + 40) m.x = -m.w - 40
      else if (m.vx < 0 && m.x < -m.w - 40) m.x = w + 40
    }

    // Finom, nem zavaró ünnepi hóesés (ha az időjárás amúgy is havas, nem duplázzuk)
    if (this.festiveFlakes.length && this.wkind !== 'snow') {
      for (const fl of this.festiveFlakes) {
        fl.y += fl.vy * dt
        fl.x += Math.sin(this.time * 0.75 + fl.ph) * fl.sway * dt
        if (fl.y > h + 16) {
          fl.y = rnd(-24, -6)
          fl.x = rnd(0, w)
        }
        if (fl.x < -16) fl.x = w + 16
        else if (fl.x > w + 16) fl.x = -16
      }
    }

    // Kártya-peremek ellenőrzése (ritkítva + csak látható kártyákra)
    this.scanLedges(false)

    // Időjárás és látható kártyákkal való ütközés
    const wk = this.wkind
    const isSnow = wk === 'snow'
    const isRainLike = wk === 'drizzle' || wk === 'rain' || wk === 'storm'

    if (this.drops.length) {
      const windTilt = wk === 'drizzle' ? 0.08 : wk === 'storm' ? 0.26 : 0.16
      const hitChance = wk === 'drizzle' ? 0.28 : wk === 'storm' ? 0.72 : 0.6
      const dropletMin = wk === 'drizzle' ? 1 : wk === 'storm' ? 3 : 2
      const vLedges = this.visibleLedges
      const hasLedges = vLedges.length > 0

      for (const d of this.drops) {
        const prevY = d.y
        d.y += d.v * dt
        d.x += (isSnow ? Math.sin(this.time * 0.9 + d.ph) * 24 : -d.v * windTilt) * dt

        let hit = false
        if (hasLedges && d.y >= -10 && d.y <= h + 15) {
          if (isSnow) {
            for (const l of vLedges) {
              if (d.x >= l.vx0 - 4 && d.x <= l.vx1 + 4 && prevY <= l.vy + 4 && d.y >= l.vy - 2) {
                hit = true
                l.snowDepth = Math.min(1, l.snowDepth + 0.02)
                break
              }
            }
          } else if (isRainLike) {
            for (const l of vLedges) {
              if (d.x >= l.vx0 + 2 && d.x <= l.vx1 - 2) {
                const snowOffset = l.snowDepth * 8 * this.sc
                const topY = l.vy - snowOffset
                if (prevY <= topY + 4 && d.y >= topY - 2 && Math.random() < hitChance) {
                  hit = true
                  this.createLedgeSplash(l, d.x - l.vx0, -snowOffset, dropletMin + ((Math.random() * 2) | 0))
                  if (l.snowDepth > 0) l.snowDepth = Math.max(0, l.snowDepth - 0.04)
                  break
                }
              }
            }
          }
        }

        if (hit || d.y > h + 30 || d.x < -80 || d.x > w + 340) {
          this.resetDrop(d, false)
        }
      }
    }

    // Hófelhalmozódás / olvadás a kártyákon + aktivitás jelzése
    let ledgeActive = false
    for (const l of this.ledges) {
      if (isSnow) {
        l.snowDepth = Math.min(1, l.snowDepth + dt * 0.032)
      } else if (l.snowDepth > 0) {
        l.snowDepth = Math.max(0, l.snowDepth - dt * (isRainLike ? 0.35 : 0.06))
      }
      if (l.snowDepth > 0.04 || l.splashes.length > 0 || l.ripples.length > 0 || !l.empty) {
        ledgeActive = true
      }
    }
    this.hasLedgeActivity = ledgeActive

    // Vihar villámcsapások időzítése
    if (wk === 'storm' && this.time > this.nextBolt) {
      this.spawnLightning()
      this.nextBolt = this.time + rnd(3.2, 8.2) / Math.max(1, this.wpow * 0.8)
    }

    for (let i = this.bolts.length - 1; i >= 0; i--) {
      this.bolts[i].life -= dt
      if (this.bolts[i].life <= 0) {
        this.bolts[i] = this.bolts[this.bolts.length - 1]
        this.bolts.pop()
      }
    }

    // Csak látható kártyák fröccsenéseinek/gyűrűinek léptetése
    for (const l of this.ledges) {
      for (let i = l.splashes.length - 1; i >= 0; i--) {
        const s = l.splashes[i]
        s.life -= dt
        if (s.life <= 0) {
          l.splashes[i] = l.splashes[l.splashes.length - 1]
          l.splashes.pop()
          continue
        }
        s.vy += 450 * dt
        s.x += s.vx * dt
        s.y += s.vy * dt
      }
      for (let i = l.ripples.length - 1; i >= 0; i--) {
        const r = l.ripples[i]
        r.life -= dt
        if (r.life <= 0) {
          l.ripples[i] = l.ripples[l.ripples.length - 1]
          l.ripples.pop()
          continue
        }
        const prog = 1 - r.life / r.max
        r.r = 1 + (r.maxR - 1) * prog
      }
    }

    this.flash = Math.max(0, this.flash - dt * 3.4)
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i]
      s.life -= dt
      if (s.life <= 0) {
        this.sparks[i] = this.sparks[this.sparks.length - 1]
        this.sparks.pop()
        continue
      }
      const drag = 1 - 2.2 * dt
      s.vx *= drag; s.vy = s.vy * drag + 90 * dt
      s.x += s.vx * dt; s.y += s.vy * dt
    }
    for (let i = this.waves.length - 1; i >= 0; i--) {
      this.waves[i].t += dt
      if (this.waves[i].t > this.waves[i].max) {
        this.waves[i] = this.waves[this.waves.length - 1]
        this.waves.pop()
      }
    }
    for (let i = this.stickers.length - 1; i >= 0; i--) {
      const s = this.stickers[i]
      s.life -= dt
      if (s.life <= 0) {
        this.stickers[i] = this.stickers[this.stickers.length - 1]
        this.stickers.pop()
        continue
      }
      s.vy += s.g * dt
      s.vx *= 1 - 0.5 * dt
      s.x += s.vx * dt
      s.y += s.vy * dt
      s.rot += s.vr * dt
    }
    for (let i = this.pixels.length - 1; i >= 0; i--) {
      const p = this.pixels[i]
      p.life -= dt
      if (p.life <= 0) {
        this.pixels[i] = this.pixels[this.pixels.length - 1]
        this.pixels.pop()
        continue
      }
      p.vy += 120 * dt
      p.vx *= 1 - 1.5 * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
    }
    if (this.matrixCols.length) {
      const glyphs = 'アイウエオカキクケコサシスセソタチツテト0123456789ABCDEF'
      const aliveMatrix = this.time < this.matrixUntil
      for (let i = this.matrixCols.length - 1; i >= 0; i--) {
        const mc = this.matrixCols[i]
        mc.y += mc.v * dt
        mc.stepAcc += dt
        if (mc.stepAcc >= mc.stepMs) {
          mc.stepAcc = 0
          mc.ch = glyphs[(Math.random() * glyphs.length) | 0]
        }
        if (mc.y > h + 180) {
          if (aliveMatrix) {
            mc.y = rnd(-140, -10)
            mc.v = rnd(210, 420) * this.sc
          } else {
            this.matrixCols[i] = this.matrixCols[this.matrixCols.length - 1]
            this.matrixCols.pop()
          }
        }
      }
    }
  }

  private spr(c: CanvasRenderingContext2D, ci: number, x: number, y: number, r: number, a: number) {
    c.globalAlpha = Math.max(0, Math.min(1, a))
    c.drawImage(this.sprites[ci], x - r, y - r, r * 2, r * 2)
  }

  /** Látható kártyák hósapkáinak, eső-csobbanásainak és vízgyűrűinek kirajzolása (zero shadowBlur, inkrementális hó-cache). */
  private drawLedges() {
    if (!this.hasLedgeActivity) return
    const isDark = this.additive
    const hWin = this.h
    for (const l of this.ledges) {
      const visible = l.vy >= -40 && l.vy <= hWin + 40 && l.vx1 > 0 && l.vx0 < this.w
      const hasSnow = l.snowDepth > 0.04 && l.w > 20
      const hasRipples = l.ripples.length > 0
      const hasSplashes = l.splashes.length > 0

      if (!hasSnow && !hasRipples && !hasSplashes) {
        if (!l.empty) {
          l.ctx.setTransform(1, 0, 0, 1, 0, 0)
          l.ctx.clearRect(0, 0, l.canvas.width, l.canvas.height)
          l.empty = true
          l.drawnSnow = -1
        }
        continue
      }

      if (!visible) continue

      // Ha csak hó van, és alig változott a vastagsága, nem rajzoljuk újra minden képkockán!
      if (!hasRipples && !hasSplashes && l.drawnSnow >= 0 && Math.abs(l.snowDepth - l.drawnSnow) < 0.015) {
        continue
      }

      l.empty = false
      l.drawnSnow = hasSnow ? l.snowDepth : -1
      const c = l.ctx
      c.setTransform(this.ledgeDpr, 0, 0, this.ledgeDpr, 0, 0)
      c.clearRect(0, 0, l.w, LEDGE_H)

      const y = LEDGE_OFFSET_Y

      // 1. Megmaradó hósapka a kártya tetején (olcsó alá-árnyékkal shadowBlur nélkül)
      if (hasSnow) {
        const h = l.snowDepth * 10 * this.sc
        const x0 = 2
        const x1 = l.w - 2

        c.beginPath()
        c.moveTo(x0 + 8, y + 2)
        c.lineTo(x1 - 8, y + 2)
        c.quadraticCurveTo(x1 + 1, y, x1, y - h * 0.6)

        const bumpW = 28 * this.sc
        const count = Math.max(2, Math.round((x1 - x0) / bumpW))
        const step = (x1 - x0) / count
        for (let i = count; i >= 0; i--) {
          const curX = x0 + i * step
          const prevX = x0 + Math.max(0, i - 1) * step
          const midX = (curX + prevX) / 2
          const varH = Math.sin(curX * 0.05 + l.seed) * 1.5
          c.quadraticCurveTo(midX, y - h - varH - 1, prevX, y - h * 0.7)
        }
        c.quadraticCurveTo(x0 - 1, y, x0 + 8, y + 2)
        c.closePath()

        c.lineWidth = 2.5
        c.strokeStyle = isDark ? 'rgba(0, 0, 0, 0.3)' : 'rgba(20, 60, 110, 0.14)'
        c.stroke()

        const grad = c.createLinearGradient(0, y - h - 2, 0, y + 2)
        if (isDark) {
          grad.addColorStop(0, '#ffffff')
          grad.addColorStop(0.7, '#f0f6ff')
          grad.addColorStop(1, '#d8e8fc')
        } else {
          grad.addColorStop(0, '#ffffff')
          grad.addColorStop(0.7, '#eef5fc')
          grad.addColorStop(1, '#cce0f5')
        }
        c.fillStyle = grad
        c.fill()

        c.fillStyle = isDark ? 'rgba(255, 255, 255, 0.92)' : 'rgba(255, 255, 255, 0.85)'
        c.beginPath()
        for (let i = 1; i < count; i++) {
          const bx = x0 + i * step
          const by = y - h - Math.sin(bx * 0.05 + l.seed) * 1.5
          const rr = 1.15 * this.sc
          c.moveTo(bx + rr, by + 1.5)
          c.arc(bx, by + 1.5, rr, 0, TAU)
        }
        c.fill()
      }

      // 2. Eső-becsapódási vízgyűrűk
      if (hasRipples) {
        c.lineWidth = 1.2 * this.sc
        for (const rip of l.ripples) {
          const f = rip.life / rip.max
          c.strokeStyle = isDark ? `rgba(160, 230, 255, ${(f * 0.72).toFixed(2)})` : `rgba(40, 100, 200, ${(f * 0.58).toFixed(2)})`
          c.beginPath()
          c.ellipse(rip.x, y + rip.y, rip.r * 1.6, rip.r * 0.5, 0, 0, TAU)
          c.stroke()
        }
      }

      // 3. Eső-becsapódási vízcseppek (fröccsenés) egyetlen batch-ben!
      if (hasSplashes) {
        c.fillStyle = isDark ? 'rgba(180, 235, 255, 0.82)' : 'rgba(45, 110, 210, 0.75)'
        c.beginPath()
        for (const s of l.splashes) {
          c.moveTo(s.x + s.r, y + s.y)
          c.arc(s.x, y + s.y, s.r, 0, TAU)
        }
        c.fill()
      }
    }
  }

  private drawWeatherBg(cBg: CanvasRenderingContext2D, isDark: boolean) {
    const wk = this.wkind
    const t = this.time

    // Derült vagy részben felhős ég: nappal Nap sok sugárral, este Hold és csillagok
    if (wk === 'clear' || (wk === 'cloudy' && this.wpow < 1)) {
      const mul = wk === 'clear' ? 1 : 0.6
      const sx = this.w * 0.88
      const sy = this.h * 0.13
      const rad = Math.min(this.w, this.h) * 0.42

      if (this.isNight) {
        // Pislákoló csillagok az éjszakai égbolton (derült / gyéren felhős ég)
        if (isDark) {
          cBg.globalCompositeOperation = 'lighter'
          cBg.fillStyle = '#e4f0ff'
          const starCount = wk === 'clear' ? 28 : 14
          for (let i = 0; i < starCount; i++) {
            const fx = ((i * 197 + 31) % 97) / 97
            const fy = ((i * 131 + 17) % 61) / 100
            const tw = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(t * (1.2 + (i % 5) * 0.35) + i * 1.7))
            cBg.globalAlpha = tw * mul
            const sz = (i % 4 === 0 ? 3.2 : 2) * this.sc
            cBg.fillRect(fx * this.w - sz * 0.5, fy * this.h - sz * 0.5, sz, sz)
          }
        }

        // Holdudvar és holdsugarak
        cBg.globalCompositeOperation = isDark ? 'lighter' : 'source-over'
        cBg.globalAlpha = (isDark ? 0.34 : 0.25) * mul
        cBg.drawImage(this.moonGlowSprite, sx - rad, sy - rad, rad * 2, rad * 2)

        cBg.globalAlpha = (isDark ? 0.045 : 0.035) * mul
        cBg.fillStyle = '#cde2ff'
        const mLen = Math.max(this.w, this.h) * 0.85
        cBg.beginPath()
        for (let i = 0; i < 6; i++) {
          const ang = 1.85 + i * 0.34 + Math.sin(t * 0.28 + i) * 0.05
          const halfW = 0.035 + (i % 2) * 0.02
          cBg.moveTo(sx, sy)
          cBg.lineTo(sx + Math.cos(ang - halfW) * mLen, sy + Math.sin(ang - halfW) * mLen)
          cBg.lineTo(sx + Math.cos(ang + halfW) * mLen, sy + Math.sin(ang + halfW) * mLen)
          cBg.closePath()
        }
        cBg.fill()

        // Holdkorong
        const moonSize = Math.min(this.w, this.h) * 0.17 * mul + 28 * this.sc
        cBg.globalCompositeOperation = 'source-over'
        cBg.globalAlpha = (isDark ? 0.92 : 0.72) * mul
        cBg.drawImage(this.moonSprite, sx - moonSize * 0.5, sy - moonSize * 0.5, moonSize, moonSize)
      } else {
        // Nappali meleg aura és világító napkorong
        cBg.globalCompositeOperation = isDark ? 'lighter' : 'source-over'
        cBg.globalAlpha = (isDark ? 0.42 : 0.52) * mul
        cBg.drawImage(this.sunSprite, sx - rad, sy - rad, rad * 2, rad * 2)

        const sunR = Math.min(this.w, this.h) * 0.042
        cBg.globalAlpha = (isDark ? 0.75 : 0.88) * mul
        cBg.fillStyle = isDark ? '#fff1b8' : '#ffe27a'
        cBg.beginPath()
        cBg.arc(sx, sy, sunR, 0, TAU)
        cBg.fill()

        // 12 rövid, körben forgó korona-sugár a napkorong körül (egyetlen batch fill!)
        cBg.fillStyle = isDark ? '#ffe39a' : '#ffd25a'
        cBg.globalAlpha = (isDark ? 0.16 : 0.24) * mul
        cBg.beginPath()
        for (let i = 0; i < 12; i++) {
          const ang = t * 0.12 + (i * TAU) / 12
          const len = sunR * (2.6 + 0.5 * Math.sin(t * 1.1 + i))
          cBg.moveTo(sx, sy)
          cBg.lineTo(sx + Math.cos(ang - 0.09) * len, sy + Math.sin(ang - 0.09) * len)
          cBg.lineTo(sx + Math.cos(ang + 0.09) * len, sy + Math.sin(ang + 0.09) * len)
          cBg.closePath()
        }
        cBg.fill()

        // 10 hosszú, legyezőszerű napsugár az égen át (2 alpha-csoportba batch-elve!)
        cBg.fillStyle = isDark ? '#ffe39a' : '#ffcf5c'
        const maxDim = Math.max(this.w, this.h)
        for (let parity = 0; parity < 2; parity++) {
          cBg.globalAlpha = ((isDark ? 0.042 : 0.068) + parity * 0.018) * mul
          cBg.beginPath()
          for (let i = parity; i < 10; i += 2) {
            const ang = 1.55 + i * 0.26 + Math.sin(t * 0.32 + i * 0.8) * 0.05
            const len = maxDim * (0.95 + (i % 3) * 0.16)
            const halfW = 0.028 + (i % 3) * 0.018
            cBg.moveTo(sx, sy)
            cBg.lineTo(sx + Math.cos(ang - halfW) * len, sy + Math.sin(ang - halfW) * len)
            cBg.lineTo(sx + Math.cos(ang + halfW) * len, sy + Math.sin(ang + halfW) * len)
            cBg.closePath()
          }
          cBg.fill()
        }
      }
      cBg.globalAlpha = 1
      if (wk === 'clear') return
    }

    // Háttér köd- vagy felhőrétegek (cloudy, fog, rain, storm)
    if (this.mists.length) {
      cBg.globalCompositeOperation = 'source-over'
      if (wk === 'fog') {
        cBg.fillStyle = isDark ? 'rgba(135, 165, 200, 0.07)' : 'rgba(145, 168, 196, 0.14)'
        cBg.fillRect(0, 0, this.w, this.h)
      } else if (wk === 'cloudy' && this.wpow > 1) {
        cBg.fillStyle = isDark ? 'rgba(65, 90, 130, 0.06)' : 'rgba(120, 145, 180, 0.08)'
        cBg.fillRect(0, 0, this.w, this.h)
      } else if (wk === 'storm') {
        cBg.fillStyle = isDark ? 'rgba(20, 30, 60, 0.12)' : 'rgba(60, 82, 125, 0.1)'
        cBg.fillRect(0, 0, this.w, this.h)
      }

      const spr = wk === 'cloudy'
        ? (isDark ? this.cloudDarkSprite : this.cloudLightSprite)
        : (isDark ? this.mistDarkSprite : this.mistLightSprite)

      for (const m of this.mists) {
        if (m.fg) continue
        const breath = 0.85 + 0.15 * Math.sin(t * 0.4 + m.ph)
        cBg.globalAlpha = m.a * breath
        cBg.drawImage(spr, m.x, m.y, m.w, m.h)
      }
      cBg.globalAlpha = 1
    }

    // Vihar villámcsapások + égi villanás
    if (this.bolts.length) {
      cBg.globalCompositeOperation = isDark ? 'lighter' : 'source-over'
      for (const b of this.bolts) {
        const f = Math.max(0, b.life / b.max)
        cBg.lineCap = 'round'
        cBg.lineJoin = 'round'
        // Széles fényudvar pass
        cBg.strokeStyle = isDark ? `rgba(120, 195, 255, ${(f * 0.45).toFixed(2)})` : `rgba(85, 115, 235, ${(f * 0.5).toFixed(2)})`
        cBg.lineWidth = 7 * this.sc
        cBg.beginPath()
        b.pts.forEach(([x, y], idx) => (idx === 0 ? cBg.moveTo(x, y) : cBg.lineTo(x, y)))
        for (const br of b.branches) br.forEach(([x, y], idx) => (idx === 0 ? cBg.moveTo(x, y) : cBg.lineTo(x, y)))
        cBg.stroke()

        // Éles fényes mag pass
        cBg.strokeStyle = isDark ? `rgba(245, 252, 255, ${f.toFixed(2)})` : `rgba(255, 255, 255, ${(f * 0.95).toFixed(2)})`
        cBg.lineWidth = 2 * this.sc
        cBg.stroke()
      }
    }

    if (this.flash > 0.02) {
      cBg.globalCompositeOperation = isDark ? 'lighter' : 'source-over'
      cBg.globalAlpha = this.flash * (isDark ? 0.24 : 0.34)
      cBg.fillStyle = isDark ? '#e8f0ff' : '#cddcff'
      cBg.fillRect(0, 0, this.w, this.h)
      cBg.globalAlpha = 1
    }
  }

  private draw() {
    const cBg = this.ctxBg
    const cFg = this.ctxFg ?? this.ctxBg
    const t = this.time
    const isDark = this.additive

    // 1. Háttér canvas (orbs, dust, hullámok, időjárási égbolt — elmosódott réteg, bgDpr felbontáson)
    cBg.setTransform(this.bgDpr, 0, 0, this.bgDpr, 0, 0)
    cBg.clearRect(0, 0, this.w, this.h)
    cBg.globalCompositeOperation = isDark ? 'lighter' : 'source-over'
    const k = isDark ? 1 : 0.75

    for (const o of this.orbs) {
      const a = o.a * (0.8 + 0.2 * Math.sin(t * 0.5 + o.ph)) * k
      if (o.t >= 1) this.spr(cBg, o.ci, o.x, o.y, o.r, a)
      else { this.spr(cBg, o.ci, o.x, o.y, o.r, a * (1 - o.t)); this.spr(cBg, o.cj, o.x, o.y, o.r, a * o.t) }
    }
    for (const d of this.dust) this.spr(cBg, d.ci, d.x, d.y, d.r * 2.2, d.a * (0.55 + 0.45 * Math.sin(t * d.sp + d.ph)) * k)

    for (const wv of this.waves) {
      if (wv.t < 0) continue
      const p = wv.t / wv.max, e = 1 - (1 - p) * (1 - p) * (1 - p)
      cBg.beginPath()
      cBg.arc(wv.x, wv.y, wv.r0 + (wv.r1 - wv.r0) * e, 0, TAU)
      cBg.globalAlpha = (1 - p) * 0.85 * k
      cBg.strokeStyle = this.palCss[wv.ci]
      cBg.lineWidth = 2 + 6 * (1 - p)
      cBg.stroke()
    }
    cBg.globalAlpha = 1

    this.drawWeatherBg(cBg, isDark)

    // Finom, nem zavaró ünnepi hóesés a háttérrétegen (előre renderelt sprite-tal, nulla shadowBlur)
    if (this.festiveFlakes.length && this.wkind !== 'snow') {
      cBg.globalCompositeOperation = 'source-over'
      const spr = isDark ? this.snowSprite : this.sprites[1]
      for (const fl of this.festiveFlakes) {
        cBg.globalAlpha = isDark ? fl.a : fl.a * 0.72
        const sz = fl.r * 2.8
        cBg.drawImage(spr, fl.x - sz * 0.5, fl.y - sz * 0.5, sz, sz)
      }
      cBg.globalAlpha = 1
    }

    // 2. Kártyákhoz rögzített hósapkák és becsapódások
    this.drawLedges()

    // 3. Előtér canvas (köd-pára, hulló csapadék, szikrák, konfetti — üresjáratban nulla törlés!)
    const hasFgMist = this.mists.some(m => m.fg)
    const hasFg =
      hasFgMist ||
      this.drops.length > 0 ||
      this.sparks.length > 0 ||
      this.pixels.length > 0 ||
      this.matrixCols.length > 0 ||
      this.stickers.length > 0 ||
      this.rockets.length > 0 ||
      this.papers.length > 0

    if (!hasFg) {
      if (this.fgDirty && this.ctxFg && this.canvasFg) {
        cFg.setTransform(1, 0, 0, 1, 0, 0)
        cFg.clearRect(0, 0, this.canvasFg.width, this.canvasFg.height)
        this.fgDirty = false
      }
      if (this.canvasFg && this.canvasFg.style.visibility !== 'hidden') {
        this.canvasFg.style.visibility = 'hidden'
      }
      return
    }
    this.fgDirty = true
    if (this.canvasFg && this.canvasFg.style.visibility !== 'visible') {
      this.canvasFg.style.visibility = 'visible'
    }

    if (this.ctxFg) {
      cFg.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
      cFg.clearRect(0, 0, this.w, this.h)
    }

    // Finom előtér-felhők vagy ködfátyol (felhős / ködös / vihar)
    if (this.mists.length) {
      cFg.globalCompositeOperation = 'source-over'
      const mistSpr = this.wkind === 'cloudy'
        ? (isDark ? this.cloudDarkSprite : this.cloudLightSprite)
        : (isDark ? this.mistDarkSprite : this.mistLightSprite)
      for (const m of this.mists) {
        if (!m.fg) continue
        cFg.globalAlpha = m.a * (0.85 + 0.15 * Math.sin(t * 0.45 + m.ph))
        cFg.drawImage(mistSpr, m.x, m.y, m.w, m.h)
      }
      cFg.globalAlpha = 1
    }

    // Időjárási csapadék: hó vagy batch-elt szitálás / eső / vihar
    if (this.drops.length) {
      const wk = this.wkind
      cFg.globalCompositeOperation = 'source-over'
      if (wk === 'snow') {
        const flk = isDark ? this.snowSprite : this.sprites[1]
        for (const d of this.drops) {
          cFg.globalAlpha = Math.min(1, d.a * 1.1)
          cFg.drawImage(flk, d.x - d.r * 1.6, d.y - d.r * 1.6, d.r * 3.2, d.r * 3.2)
        }
      } else {
        const tilt = wk === 'drizzle' ? 0.08 : wk === 'storm' ? 0.26 : 0.16
        const [r, g, b] = isDark
          ? (wk === 'storm' ? [170, 232, 255] : [135, 220, 255])
          : (wk === 'storm' ? [28, 72, 168] : [40, 96, 194])
        cFg.lineCap = 'round'
        cFg.lineWidth = (wk === 'drizzle' ? 1.25 : wk === 'storm' ? 2.3 : 1.9) * this.sc
        const alphas = wk === 'drizzle' ? [0.24, 0.36, 0.48] : wk === 'storm' ? [0.46, 0.68, 0.9] : [0.36, 0.56, 0.8]

        // 3 alpha-vödörbe csoportosítva: 300 draw call helyett mindössze 3 stroke() hívás!
        for (let bucket = 0; bucket < 3; bucket++) {
          cFg.strokeStyle = `rgba(${r},${g},${b},${alphas[bucket]})`
          cFg.beginPath()
          let any = false
          for (const d of this.drops) {
            if (d.bucket !== bucket) continue
            any = true
            cFg.moveTo(d.x, d.y)
            cFg.lineTo(d.x + d.len * tilt, d.y - d.len)
          }
          if (any) cFg.stroke()
        }
      }
      cFg.globalAlpha = 1
    }

    // Kattintás és mozgás szikrák az előtérben
    cFg.globalCompositeOperation = isDark ? 'lighter' : 'source-over'
    for (const s of this.sparks) {
      const f = Math.max(0, Math.min(1, s.life / s.max))
      const al = f * Math.sqrt(f) * k
      this.spr(cFg, s.ci, s.x, s.y, s.r * (0.6 + 0.4 * f) * 2.4, al)
      this.spr(cFg, s.ci, s.x - s.vx * 0.018, s.y - s.vy * 0.018, s.r * 1.6, al * 0.6)
    }
    cFg.globalAlpha = 1

    // 8-bites árkád pixel szikrák
    if (this.pixels.length) {
      cFg.globalCompositeOperation = 'source-over'
      for (const p of this.pixels) {
        cFg.globalAlpha = Math.max(0, Math.min(1, p.life / p.max))
        cFg.fillStyle = p.col
        const hs = p.size * 0.5
        cFg.fillRect(p.x - hs, p.y - hs, p.size, p.size)
      }
      cFg.globalAlpha = 1
    }

    // Mátrix kód-eső az előtérben
    if (this.matrixCols.length) {
      const glyphs = 'アイウエオカキクケコサシスセソタチツテト0123456789ABCDEF'
      const fade = this.time < this.matrixUntil ? 1 : Math.max(0, 1 - (this.time - this.matrixUntil) * 0.8)
      const fz = Math.round(18 * this.sc)
      cFg.globalCompositeOperation = 'source-over'
      cFg.font = `700 ${fz}px monospace`
      cFg.textAlign = 'center'
      for (const mc of this.matrixCols) {
        for (let step = 0; step < 6; step++) {
          const yy = mc.y - step * fz * 1.15
          if (yy < -fz || yy > this.h + fz) continue
          cFg.globalAlpha = (step === 0 ? 0.96 : Math.max(0.1, 0.72 - step * 0.12)) * fade
          cFg.fillStyle = step === 0 ? '#eafff0' : step === 1 ? '#4ade80' : '#16a34a'
          const gIdx = (mc.ch.charCodeAt(0) + step * 7) % glyphs.length
          cFg.fillText(step === 0 ? mc.ch : glyphs[gIdx], mc.x, yy)
        }
      }
      cFg.globalAlpha = 1
    }

    // Egyedi matricák / emojik / kódjelek (cica, chill, arany, hacker, időjárás)
    if (this.stickers.length) {
      const dpr = this.dpr
      cFg.globalCompositeOperation = 'source-over'
      for (const s of this.stickers) {
        const spr = this.getStickerSprite(s.glyph, s.glow)
        const f = Math.max(0, Math.min(1, s.life / s.max))
        cFg.globalAlpha = f < 0.25 ? f * 4 : 1
        const cs = Math.cos(s.rot)
        const sn = Math.sin(s.rot)
        cFg.setTransform(dpr * cs, dpr * sn, -dpr * sn, dpr * cs, s.x * dpr, s.y * dpr)
        cFg.drawImage(spr, -s.size * 0.5, -s.size * 0.5, s.size, s.size)
      }
      cFg.setTransform(dpr, 0, 0, dpr, 0, 0)
      cFg.globalAlpha = 1
    }

    // Ünneplés: rakéták és konfetti az előtérben (save/restore nélkül, közvetlen mátrixszal)
    cFg.globalCompositeOperation = 'source-over'
    for (const r of this.rockets) this.spr(cFg, this.focus, r.x, r.y, 12, 1)
    cFg.globalAlpha = 1
    if (this.papers.length) {
      const dpr = this.dpr
      for (const q of this.papers) {
        const cs = Math.cos(q.rot)
        const sn = Math.sin(q.rot)
        const sy = Math.cos(t * 5 + q.ph)
        cFg.setTransform(dpr * cs, dpr * sn, -dpr * sn * sy, dpr * cs * sy, q.x * dpr, q.y * dpr)
        cFg.fillStyle = q.colStr
        cFg.fillRect(-q.w * 0.5, -q.h * 0.5, q.w, q.h)
      }
      cFg.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
  }
}
