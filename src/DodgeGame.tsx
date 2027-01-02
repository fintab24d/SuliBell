import { memo, useEffect, useRef, useState, type PointerEvent as PE } from 'react'
import { IconMaximize, IconMinimize, IconX } from './components/Icons'
import { ACCOUNT_SYNC_EVENT, recordBestScore } from './lib/accountSync'
import { calcDodgePoints } from './lib/arenaScore'
import { computeSleepDelayMs, isPotatoActive, POTATO_MAX_FPS, resolveCanvasDpr, shouldRenderFrame } from './lib/perfFrame'
import {
  DODGE_DIFFS,
  DODGE_H,
  DODGE_PLAYER_R,
  DODGE_START_SHIELD,
  DODGE_W,
  clampDodgePoint,
  newDodge,
  startDodgeRun,
  stepDodge,
  steerDodgeBot,
  type DodgeDiff,
  type DodgeState,
} from './lib/dodge'
import { useAnimatedGameFocus } from './lib/gameFocus'
import { fxSound } from './lib/sound'
import { supabase } from './lib/supabase'
import { focusPlayerProfile, usePlayerProfile } from './lib/usePlayerProfile'
import { voterId } from './lib/voter'

const DIFF_KEY = 'dodge-diff'
const BEST_KEY = 'dodge-best'
const DAY_BEST_KEY = 'dodge-day-best'
/** Érintéses irányításnál ennyiszer messzebbre megy a pötty, mint az ujj (az ujj így nem takarja el). */
const TOUCH_SENS = 1.35
/** Ennyi másodpercenként jár egy halk "pop" jelzés a túlélésért. */
const MILESTONE_SEC = 10

const loadDiff = (): DodgeDiff => {
  try {
    const v = localStorage.getItem(DIFF_KEY)
    if (v === 'easy' || v === 'normal' || v === 'hard' || v === 'extreme') return v
  } catch { /* ignore */ }
  return 'normal'
}

const loadBest = (): number => {
  try {
    const n = Number(localStorage.getItem(BEST_KEY) ?? 0)
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
  } catch {
    return 0
  }
}

/** A mai személyes csúcs (eszközönként, játékosazonosítóhoz és naphoz kötve; a szerverről is frissül). */
const loadDayBest = (day: string, pid: string): number => {
  try {
    const raw = JSON.parse(localStorage.getItem(DAY_BEST_KEY) ?? 'null')
    if (raw && raw.day === day && raw.pid === pid) {
      const n = Number(raw.score)
      return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
    }
  } catch { /* ignore */ }
  return 0
}

const saveDayBest = (day: string, pid: string, score: number) => {
  try {
    localStorage.setItem(DAY_BEST_KEY, JSON.stringify({ day, pid, score: Math.max(0, Math.floor(score)) }))
  } catch { /* ignore */ }
}

const fmtSec = (ms: number) => (Math.max(0, ms) / 1000).toFixed(1).replace('.', ',')

/** Kinézet: a SuliBell-es neon, vagy a fekete-fehér, effektek nélküli klasszikus (a játékmenet és a pontozás ugyanaz). */
type DodgeTheme = 'neon' | 'classic'
const THEME_KEY = 'dodge-theme'

const loadTheme = (): DodgeTheme => {
  try {
    return localStorage.getItem(THEME_KEY) === 'classic' ? 'classic' : 'neon'
  } catch {
    return 'neon'
  }
}

const TAU = Math.PI * 2

interface OrbTone {
  rgb: string
  fill: string
  edge: string
}

/** Neon rózsaszín, lila és korall gömbök: telt, éles szélű körök ragyogás nélkül, így a látott méret pontosan a találati méret. */
const ORB_TONES: readonly OrbTone[] = [
  { rgb: '255,79,195', fill: '#ff4fc3', edge: '#a3127d' },
  { rgb: '186,104,255', fill: '#b768ff', edge: '#6224b3' },
  { rgb: '255,92,138', fill: '#ff5c8a', edge: '#a8163f' },
]

/** A játékos pöttye neon módban: fehér közép cián peremmel, hogy élesen elüssön a színes gömböktől. */
const NEON_PLAYER_FILL = '#ffffff'
const NEON_PLAYER_RING = '#2de2ff'
/** Fekete-fehér mód: szürke gömbök fehér pályán, fekete pötty. */
const CLASSIC_ORB = '#8c8c8c'
const CLASSIC_PLAYER = '#111111'
const CLASSIC_PARTICLES = ['#111111', '#555555', '#8c8c8c']

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  max: number
  r: number
  color: string
}

export interface DodgeGameProps {
  schoolId?: string
  day: string
  forbidPlay?: boolean
  locked?: boolean
  lockMessage?: string
  lockButtonLabel?: string
  playsHint?: string | null
  playsLeftLabel?: string | null
  sound?: boolean
  /** Az iskola mai legjobbja ebben a játékban (a napi toplistából). */
  schoolBest?: { name: string; score: number } | null
  onStartPlay?: () => void
  onGameOver?: (score: number, survivedMs: number, diff: DodgeDiff) => void
}

interface RunResult {
  pts: number
  ms: number
  newDayBest: boolean
  newBest: boolean
}

/** 🌀 Neon Kitérő: egérrel (telefonon ujjal) irányított pötty, kerüld a pálya széleiről beúszó neon gömböket! */
export default memo(function DodgeGame({
  schoolId,
  day,
  forbidPlay = false,
  locked = false,
  lockMessage,
  lockButtonLabel,
  playsHint,
  playsLeftLabel,
  sound = false,
  schoolBest = null,
  onStartPlay,
  onGameOver,
}: DodgeGameProps) {
  const cv = useRef<HTMLCanvasElement>(null)
  const [diff, setDiff] = useState<DodgeDiff>(loadDiff)
  const diffRef = useRef(diff)
  diffRef.current = diff
  const [theme, setTheme] = useState<DodgeTheme>(loadTheme)
  const themeRef = useRef(theme)
  themeRef.current = theme
  const [initialGame] = useState<DodgeState>(() => newDodge(diff))
  const g = useRef<DodgeState>(initialGame)
  const [mode, setMode] = useState<'demo' | 'play' | 'over'>('demo')
  const modeRef = useRef(mode)
  const [hudMs, setHudMs] = useState(0)
  const hudTimeRef = useRef<HTMLElement>(null)
  const hudPtsRef = useRef<HTMLElement>(null)
  /** A pálya helye a képernyőn: negyed másodpercig megjegyezzük, hogy ne minden egérmozdulatnál kelljen újramérni. */
  const rectRef = useRef<{ box: DOMRect; at: number } | null>(null)
  const fieldRect = () => {
    const now = performance.now()
    if (cv.current && (!rectRef.current || now - rectRef.current.at > 250)) rectRef.current = { box: cv.current.getBoundingClientRect(), at: now }
    return rectRef.current?.box ?? null
  }
  const [result, setResult] = useState<RunResult | null>(null)
  const [best, setBest] = useState<number>(loadBest)
  const bestRef = useRef(best)
  bestRef.current = best

  const profile = usePlayerProfile(schoolId)
  const pid = profile.playerId || voterId()
  const [dayBest, setDayBest] = useState<number>(() => loadDayBest(day, pid))
  const dayBestRef = useRef(dayBest)
  dayBestRef.current = dayBest
  const dayRef = useRef(day)
  dayRef.current = day
  const pidRef = useRef(pid)
  pidRef.current = pid
  const [nameErr, setNameErr] = useState('')

  const soundRef = useRef(sound)
  soundRef.current = sound
  const onStartRef = useRef(onStartPlay)
  onStartRef.current = onStartPlay
  const onOverRef = useRef(onGameOver)
  onOverRef.current = onGameOver

  // Effektek és bemenet (renderelés nélkül, refekben)
  const particles = useRef<Particle[]>([])
  const flash = useRef(0)
  const wave = useRef<{ x: number; y: number; t: number } | null>(null)
  const pulse = useRef(0)
  const lastMilestone = useRef(0)
  const demoWait = useRef(0)
  const lastPointer = useRef<{ x: number; y: number } | null>(null)
  const touchAnchor = useRef<{ id: number; cx: number; cy: number; px: number; py: number } | null>(null)

  const setModeBoth = (m: 'demo' | 'play' | 'over') => {
    modeRef.current = m
    setMode(m)
  }

  const wakeLoopRef = useRef<() => void>(() => {})
  const resetToDemo = () => {
    g.current = newDodge(diffRef.current)
    particles.current = []
    wave.current = null
    flash.current = 0
    touchAnchor.current = null
    setHudMs(0)
    setModeBoth('demo')
    wakeLoopRef.current()
  }

  const {
    focusOpen,
    isCompactFocus,
    canToggleSize,
    toggleFocusSize,
    focusWrapClass,
    shellRef,
    focusShellStyle,
    onDragPointerDown,
    onHeadDoubleClick,
    openFocus,
    closeFocus,
  } = useAnimatedGameFocus(true, () => {
    if (modeRef.current === 'play') resetToDemo()
  })
  const focusRef = useRef(focusOpen)
  focusRef.current = focusOpen

  // Tanóra kezdetén a futó kör megszakad, a fókusz ablak bezárul (mint a Snake-nél)
  useEffect(() => {
    if (!forbidPlay) return
    if (modeRef.current === 'play') resetToDemo()
    if (focusRef.current) closeFocus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forbidPlay, closeFocus])

  useEffect(() => {
    if (profile.valid && nameErr) setNameErr('')
  }, [profile.valid, nameErr])

  // Örök rekord szinkronja (PIN-es fiókváltás, másik fül)
  useEffect(() => {
    const sync = () => setBest(loadBest())
    window.addEventListener(ACCOUNT_SYNC_EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(ACCOUNT_SYNC_EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [])

  // Mai személyes csúcs: helyi tár + a szerver napi toplista sora (így más eszközről is látszik)
  useEffect(() => {
    setDayBest(loadDayBest(day, pid))
    if (!schoolId || !day || !pid) return
    let alive = true
    void (async () => {
      try {
        const { data, error } = await supabase
          .from('arena_scores')
          .select('score')
          .eq('school_id', schoolId)
          .eq('day', day)
          .eq('mode', 'dodge')
          .eq('player_id', pid)
          .maybeSingle()
        if (!alive || error || !data) return
        const s = Math.floor(Number((data as { score?: unknown }).score) || 0)
        if (s <= 0) return
        setDayBest(prev => {
          const next = Math.max(prev, s)
          saveDayBest(day, pid, next)
          return next
        })
      } catch { /* hálózati hiba: marad a helyi érték */ }
    })()
    return () => { alive = false }
  }, [schoolId, day, pid])

  const changeDiff = (d: DodgeDiff) => {
    if (modeRef.current === 'play') return
    setDiff(d)
    diffRef.current = d
    try { localStorage.setItem(DIFF_KEY, d) } catch { /* ignore */ }
    g.current = newDodge(d)
    particles.current = []
    if (modeRef.current === 'over') {
      setResult(null)
      setHudMs(0)
      setModeBoth('demo')
    }
  }

  const toggleTheme = () => {
    if (modeRef.current === 'play') return
    const next: DodgeTheme = themeRef.current === 'classic' ? 'neon' : 'classic'
    themeRef.current = next
    setTheme(next)
    try { localStorage.setItem(THEME_KEY, next) } catch { /* ignore */ }
  }

  const fieldPos = (clientX: number, clientY: number) => {
    const rect = fieldRect()
    if (!rect) return clampDodgePoint(DODGE_W / 2, DODGE_H / 2)
    if (rect.width <= 0 || rect.height <= 0) return clampDodgePoint(DODGE_W / 2, DODGE_H / 2)
    return clampDodgePoint(((clientX - rect.left) / rect.width) * DODGE_W, ((clientY - rect.top) / rect.height) * DODGE_H)
  }

  /** Kör indítása; igazat ad, ha a kör tényleg elindult (nem csak a Fókusz mód nyílt meg). */
  const start = (pos?: { x: number; y: number }): boolean => {
    if (forbidPlay) {
      setNameErr('Tanóra közben ez a játék nem indítható — a szünetben újra játszhatsz!')
      return false
    }
    if (locked) {
      setNameErr(lockMessage || 'Ebben a szünetben már elérted a játékszám-korlátot.')
      return false
    }
    if (!profile.valid) {
      setNameErr(profile.validationError || 'A játékhoz add meg a neved a Játékosprofil kártyán!')
      focusPlayerProfile()
      return false
    }
    setNameErr('')
    if (!focusRef.current) {
      if (modeRef.current === 'over') {
        setResult(null)
        resetToDemo()
      }
      openFocus()
      return false
    }
    onStartRef.current?.()
    const p = pos ?? lastPointer.current ?? { x: DODGE_W / 2, y: DODGE_H / 2 }
    const G = g.current
    G.diff = diffRef.current
    startDodgeRun(G, p.x, p.y)
    particles.current = []
    flash.current = 0
    pulse.current = 0
    lastMilestone.current = 0
    wave.current = { x: G.px, y: G.py, t: 0 }
    setResult(null)
    setHudMs(0)
    setModeBoth('play')
    wakeLoopRef.current()
    if (soundRef.current) fxSound('launch', 0)
    return true
  }

  // Egér: a pötty a mutatót követi (az ablak egészén figyelve, a pálya szélére szorítva)
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      const p = fieldPos(e.clientX, e.clientY)
      lastPointer.current = p
      if (modeRef.current === 'play' && !g.current.dead) {
        g.current.px = p.x
        g.current.py = p.y
      }
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    return () => window.removeEventListener('pointermove', onMove)
  }, [])

  const onCanvasDown = (e: PE<HTMLCanvasElement>) => {
    const p = fieldPos(e.clientX, e.clientY)
    lastPointer.current = p
    if (modeRef.current !== 'play') {
      if (e.pointerType === 'mouse' && e.button !== 0) return
      if (!start(p)) return
    }
    if (e.pointerType !== 'mouse') {
      // Érintés / toll: relatív húzás, hogy az ujj ne takarja el a pöttyöt
      try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* ignore */ }
      touchAnchor.current = { id: e.pointerId, cx: e.clientX, cy: e.clientY, px: g.current.px, py: g.current.py }
    }
  }

  const onCanvasMove = (e: PE<HTMLCanvasElement>) => {
    const a = touchAnchor.current
    if (!a || a.id !== e.pointerId || modeRef.current !== 'play' || g.current.dead) return
    const rect = fieldRect()
    if (!rect || rect.width <= 0 || rect.height <= 0) return
    const dx = ((e.clientX - a.cx) / rect.width) * DODGE_W * TOUCH_SENS
    const dy = ((e.clientY - a.cy) / rect.height) * DODGE_H * TOUCH_SENS
    const p = clampDodgePoint(a.px + dx, a.py + dy)
    g.current.px = p.x
    g.current.py = p.y
  }

  const onCanvasUp = (e: PE<HTMLCanvasElement>) => {
    if (touchAnchor.current?.id === e.pointerId) touchAnchor.current = null
  }

  // Fő ciklus: szimuláció + rajzolás requestAnimationFrame-mel
  useEffect(() => {
    let raf = 0
    let last = performance.now()
    let lastHud = 0
    let visible = true, parked = false, nap = 0
    let io: IntersectionObserver | null = null
    let cssW = 0
    const forgetRect = () => { rectRef.current = null }
    const measure = () => { forgetRect(); cssW = cv.current?.clientWidth || 600 }
    measure()
    const ro = typeof ResizeObserver !== 'undefined' && cv.current ? new ResizeObserver(measure) : null
    if (cv.current) ro?.observe(cv.current)
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', forgetRect, { passive: true, capture: true })
    const ctx = cv.current?.getContext('2d') ?? null
    const wakeLoop = () => {
      if (document.hidden || raf || nap) return
      parked = false
      last = performance.now()
      lastDraw = 0
      raf = requestAnimationFrame(frame)
    }
    wakeLoopRef.current = wakeLoop
    if (typeof IntersectionObserver !== 'undefined' && cv.current) {
      io = new IntersectionObserver(entries => {
        visible = entries.some(en => en.isIntersecting)
        if (visible && parked && modeRef.current === 'demo') { parked = false; last = performance.now(); raf = requestAnimationFrame(frame) }
      })
      io.observe(cv.current)
    }

    const burst = (x: number, y: number, count: number, tone: OrbTone, power: number) => {
      const colors = themeRef.current === 'classic' ? CLASSIC_PARTICLES : ['#5cf0ff', '#ffffff', tone.fill, '#2de2ff']
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2
        const sp = (50 + Math.random() * 230) * power
        const max = 0.45 + Math.random() * 0.5
        particles.current.push({
          x,
          y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          life: max,
          max,
          r: 1.2 + Math.random() * 2.2,
          color: colors[i % colors.length],
        })
      }
    }

    const handleDeath = () => {
      const G = g.current
      const hit = G.orbs[G.hitOrb]
      const tone = ORB_TONES[hit ? hit.tone : 0] ?? ORB_TONES[0]
      const potato = document.documentElement.dataset.potato === '1'
      if (modeRef.current === 'demo') {
        if (!potato) burst(G.px, G.py, 14, tone, 0.7)
        demoWait.current = 0
        return
      }
      if (!potato) burst(G.px, G.py, 34, tone, 1)
      flash.current = 1
      touchAnchor.current = null
      const ms = Math.round(G.t * 1000)
      const d = G.diff
      const pts = calcDodgePoints(ms, d)
      const prevDay = dayBestRef.current
      const prevBest = bestRef.current
      const newDayBest = pts > 0 && pts > prevDay
      const newBest = pts > 0 && pts > prevBest
      if (newDayBest) {
        dayBestRef.current = pts
        setDayBest(pts)
        saveDayBest(dayRef.current, pidRef.current, pts)
      }
      if (newBest) {
        bestRef.current = pts
        setBest(pts)
      }
      if (pts > 0) recordBestScore('dodge', pts)
      setHudMs(ms)
      setResult({ pts, ms, newDayBest, newBest })
      setModeBoth('over')
      if (soundRef.current) {
        fxSound('boom', 0)
        if (newDayBest) window.setTimeout(() => fxSound('fanfare', 0), 420)
      }
      if (pts > 0) onOverRef.current?.(pts, ms, d)
    }

    const draw = (now: number) => {
      const c = cv.current
      if (!c) return
      const dpr = resolveCanvasDpr(isPotatoActive(), 1.5)
      const tw = Math.max(1, Math.round(cssW * dpr))
      const th = Math.max(1, Math.round(((cssW * DODGE_H) / DODGE_W) * dpr))
      if (c.width !== tw || c.height !== th) {
        c.width = tw
        c.height = th
      }
      const k = c.width / DODGE_W
      if (!ctx) return
      const G = g.current
      const m = modeRef.current
      const classic = themeRef.current === 'classic'

      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.globalAlpha = 1
      ctx.setLineDash([])
      ctx.clearRect(0, 0, c.width, c.height)

      // Érkező gömbök jelzése a pálya szélén (vékony sáv, ragyogás nélkül)
      for (const o of G.orbs) {
        const out = Math.max(-o.x, o.x - DODGE_W, -o.y, o.y - DODGE_H)
        if (out <= 0) continue
        if (o.vx * (DODGE_W / 2 - o.x) + o.vy * (DODGE_H / 2 - o.y) <= 0) continue
        const sp = Math.hypot(o.vx, o.vy) || 1
        const tt = out / sp
        if (tt > 0.7) continue
        const a = 1 - tt / 0.7
        const tone = ORB_TONES[o.tone] ?? ORB_TONES[0]
        ctx.fillStyle = classic
          ? `rgba(0,0,0,${(0.12 + 0.38 * a).toFixed(3)})`
          : `rgba(${tone.rgb},${(0.2 + 0.6 * a).toFixed(3)})`
        const len = o.r * 2.4 * k
        const thick = Math.max(2, 3 * k)
        if (o.y < 0 || o.y > DODGE_H) {
          const ex = Math.min(DODGE_W, Math.max(0, o.x)) * k
          ctx.fillRect(ex - len / 2, o.y < 0 ? 0 : c.height - thick, len, thick)
        } else {
          const ey = Math.min(DODGE_H, Math.max(0, o.y)) * k
          ctx.fillRect(o.x < 0 ? 0 : c.width - thick, ey - len / 2, thick, len)
        }
      }

      // Gömbök: telt, éles szélű körök, a látható sugár pontosan a találati sugár (nincs körülöttük ragyogás)
      if (classic) {
        ctx.fillStyle = CLASSIC_ORB
        ctx.beginPath()
        for (const o of G.orbs) {
          const x = o.x * k
          const y = o.y * k
          const r = o.r * k
          ctx.moveTo(x + r, y)
          ctx.arc(x, y, r, 0, TAU)
        }
        ctx.fill()
      } else {
        const lw = Math.max(1, 1.5 * k)
        ctx.lineWidth = lw
        for (let t = 0; t < ORB_TONES.length; t++) {
          const tone = ORB_TONES[t]
          ctx.beginPath()
          for (const o of G.orbs) {
            if (o.tone !== t) continue
            const x = o.x * k
            const y = o.y * k
            const r = o.r * k
            ctx.moveTo(x + r, y)
            ctx.arc(x, y, r, 0, TAU)
          }
          ctx.fillStyle = tone.fill
          ctx.fill()
          // Sötétebb perem a körön belül: jól látszik a széle, de a kör nem lesz tőle nagyobb
          ctx.beginPath()
          for (const o of G.orbs) {
            if (o.tone !== t) continue
            const x = o.x * k
            const y = o.y * k
            const r = Math.max(0.5, o.r * k - lw / 2)
            ctx.moveTo(x + r, y)
            ctx.arc(x, y, r, 0, TAU)
          }
          ctx.strokeStyle = tone.edge
          ctx.stroke()
        }
        // Apró fényfolt a golyókon belül (a méretet nem változtatja)
        ctx.fillStyle = 'rgba(255,255,255,0.3)'
        ctx.beginPath()
        for (const o of G.orbs) {
          const r = o.r * k
          const x = o.x * k - r * 0.32
          const y = o.y * k - r * 0.34
          ctx.moveTo(x + r * 0.3, y)
          ctx.arc(x, y, r * 0.3, 0, TAU)
        }
        ctx.fill()
      }

      // Indító lökéshullám
      if (wave.current) {
        const w = wave.current
        const p = Math.min(1, w.t / 0.5)
        ctx.strokeStyle = classic
          ? `rgba(0,0,0,${(0.45 * (1 - p)).toFixed(3)})`
          : `rgba(92,240,255,${(0.7 * (1 - p)).toFixed(3)})`
        ctx.lineWidth = Math.max(1.5, 3 * k * (1 - p) + 1)
        ctx.beginPath()
        ctx.arc(w.x * k, w.y * k, (12 + 230 * p) * k, 0, TAU)
        ctx.stroke()
      }

      // Pötty (neonban fehér, cián peremmel; fekete-fehérben fekete) + védőpajzs
      if (!G.dead) {
        const x = G.px * k
        const y = G.py * k
        const r = DODGE_PLAYER_R * k
        ctx.fillStyle = classic ? CLASSIC_PLAYER : NEON_PLAYER_FILL
        ctx.beginPath()
        ctx.arc(x, y, r, 0, TAU)
        ctx.fill()
        if (!classic) {
          const lw = Math.max(1.5, 2.6 * k)
          ctx.lineWidth = lw
          ctx.strokeStyle = NEON_PLAYER_RING
          ctx.beginPath()
          ctx.arc(x, y, Math.max(0.5, r - lw / 2), 0, TAU)
          ctx.stroke()
        }
        if (G.shield > 0) {
          const a = Math.min(1, G.shield / DODGE_START_SHIELD)
          ctx.save()
          ctx.strokeStyle = classic
            ? `rgba(0,0,0,${(0.2 + 0.45 * a).toFixed(3)})`
            : `rgba(255,255,255,${(0.25 + 0.55 * a).toFixed(3)})`
          ctx.lineWidth = Math.max(1, 1.6 * k)
          ctx.setLineDash([4 * k, 4 * k])
          ctx.lineDashOffset = -now / 40
          ctx.beginPath()
          ctx.arc(x, y, (DODGE_PLAYER_R + 7) * k, 0, TAU)
          ctx.stroke()
          ctx.restore()
        }
      }

      // Szikrák
      for (const p of particles.current) {
        const a = Math.max(0, p.life / p.max)
        ctx.globalAlpha = a
        ctx.fillStyle = p.color
        ctx.beginPath()
        ctx.arc(p.x * k, p.y * k, p.r * k * (0.6 + 0.4 * a), 0, TAU)
        ctx.fill()
      }
      ctx.globalAlpha = 1

      // Időkijelző a bal felső sarokban
      const fs = Math.max(11, Math.round(17 * k))
      ctx.font = `700 ${fs}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`
      ctx.textBaseline = 'top'
      ctx.textAlign = 'left'
      if (m === 'demo') {
        ctx.fillStyle = classic ? 'rgba(0,0,0,0.32)' : 'rgba(200,210,255,0.38)'
        ctx.fillText('BEMUTATÓ', 12 * k, 10 * k)
      } else {
        // A kör vége után G.t már nem nő, így ez a végső túlélési idő
        const ms = G.t * 1000
        const glow = pulse.current
        ctx.fillStyle = classic
          ? `rgba(0,0,0,${(0.6 + 0.4 * glow).toFixed(3)})`
          : glow > 0
            ? `rgba(92,240,255,${(0.6 + 0.4 * glow).toFixed(3)})`
            : 'rgba(225,232,255,0.72)'
        ctx.fillText(`⏱ ${fmtSec(ms)} mp`, 12 * k, 10 * k)
      }

      // Találatkor felvillanás (neonban piros, fekete-fehérben szürke)
      if (flash.current > 0) {
        ctx.fillStyle = classic
          ? `rgba(0,0,0,${(0.14 * flash.current).toFixed(3)})`
          : `rgba(255,59,110,${(0.32 * flash.current).toFixed(3)})`
        ctx.fillRect(0, 0, c.width, c.height)
      }
    }

    let lastDraw = 0
    const onVis = () => {
      if (document.hidden) {
        cancelAnimationFrame(raf)
        raf = 0
        window.clearTimeout(nap)
        nap = 0
        return
      }
      if (!parked && !raf && !nap) {
        last = performance.now()
        raf = requestAnimationFrame(frame)
      }
    }
    document.addEventListener('visibilitychange', onVis)

    const frame = (now: number) => {
      raf = 0
      if (document.hidden) return
      const curMode = modeRef.current
      // Képernyőn kívül a bemutató tényleg megáll (nem csak a rajzolást hagyja ki), és nem ébreszti fel az oldalt
      if (curMode !== 'play' && !visible && !focusRef.current) { parked = true; return }
      if (curMode === 'over') {
        draw(now)
        parked = true
        return
      }
      const potato = isPotatoActive()
      const maxFps = curMode === 'demo' ? (potato ? 20 : 24) : (potato ? POTATO_MAX_FPS : 0)
      if (maxFps > 0 && !shouldRenderFrame(now, lastDraw, maxFps)) {
        const delay = computeSleepDelayMs(now, lastDraw, maxFps)
        if (delay > 1) {
          nap = window.setTimeout(() => { nap = 0; if (!document.hidden && !parked) raf = requestAnimationFrame(frame) }, delay)
        } else {
          raf = requestAnimationFrame(frame)
        }
        return
      }
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
      last = now
      lastDraw = now
      if (maxFps > 0) {
        const delay = computeSleepDelayMs(now, lastDraw, maxFps)
        if (delay > 1) {
          nap = window.setTimeout(() => { nap = 0; if (!document.hidden && !parked) raf = requestAnimationFrame(frame) }, delay)
        } else {
          raf = requestAnimationFrame(frame)
        }
      } else {
        raf = requestAnimationFrame(frame)
      }
      const m = curMode
      const G = g.current

      if (m === 'demo') {
        if (G.dead) {
          demoWait.current += dt
          if (demoWait.current > 1.1) {
            demoWait.current = 0
            G.dead = false
            G.hitOrb = -1
            G.px = DODGE_W / 2
            G.py = DODGE_H / 2
            G.shield = 1.4
          }
        } else {
          steerDodgeBot(G, dt)
        }
      }

      const wasDead = G.dead
      stepDodge(G, dt)
      if (!wasDead && G.dead) handleDeath()

      // Effektek léptetése
      if (particles.current.length) {
        const ps = particles.current
        for (let i = ps.length - 1; i >= 0; i--) {
          const p = ps[i]
          p.life -= dt
          if (p.life <= 0) {
            ps.splice(i, 1)
            continue
          }
          p.x += p.vx * dt
          p.y += p.vy * dt
          p.vx *= 0.955
          p.vy *= 0.955
        }
      }
      flash.current = Math.max(0, flash.current - dt * 2.4)
      pulse.current = Math.max(0, pulse.current - dt * 1.6)
      if (wave.current) {
        wave.current.t += dt
        if (wave.current.t > 0.5) wave.current = null
      }

      if (modeRef.current === 'play' && !G.dead) {
        const sec = Math.floor(G.t / MILESTONE_SEC)
        if (sec > lastMilestone.current) {
          lastMilestone.current = sec
          pulse.current = 1
          if (soundRef.current) fxSound('pop', 0)
        }
        if (now - lastHud > 100) {
          lastHud = now
          const ms = Math.round(G.t * 1000)
          if (hudTimeRef.current) hudTimeRef.current.textContent = `${fmtSec(ms)} mp`
          if (hudPtsRef.current) hudPtsRef.current.textContent = String(calcDodgePoints(ms, G.diff))
        }
      }

      draw(now)
    }

    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      window.clearTimeout(nap)
      wakeLoopRef.current = () => {}
      document.removeEventListener('visibilitychange', onVis)
      io?.disconnect()
      ro?.disconnect()
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', forgetRect, { capture: true })
    }
    // A ciklus refeken keresztül olvassa a friss állapotot, ezért csak egyszer indul el.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const inFocus = focusOpen
  const liveScore = mode === 'demo' ? 0 : calcDodgePoints(hudMs, diff)
  const diffCfg = DODGE_DIFFS.find(d => d.id === diff) ?? DODGE_DIFFS[1]

  return (
    <>
      {inFocus && <div className="game-focus-placeholder" aria-hidden="true" />}
      <div
        className={focusWrapClass}
        onClick={inFocus && !isCompactFocus && mode !== 'play' ? e => { if (e.target === e.currentTarget) closeFocus() } : undefined}
      >
        <div
          ref={inFocus ? shellRef : undefined}
          style={inFocus ? focusShellStyle : undefined}
          className={inFocus ? 'game-focus-shell' : 'game-focus-inline'}
        >
          {inFocus && (
            <div
              className="game-focus-head"
              onPointerDown={onDragPointerDown}
              onDoubleClick={onHeadDoubleClick}
              title={isCompactFocus ? 'Húzd a fejlécet az ablak mozgatásához' : undefined}
            >
              <div className="game-focus-title">
                <span>🌀 Kitérő</span>
                <small className="game-focus-pill">Fókusz mód • háttér-animációk szünetelve</small>
              </div>
              <div className="game-focus-actions">
                {canToggleSize && (
                  <button
                    type="button"
                    className="game-focus-size"
                    onClick={toggleFocusSize}
                    title={isCompactFocus ? 'Nagy, teljes képernyős fókusz nézet' : 'Kompakt, kis ablakos fókusz nézet'}
                  >
                    {isCompactFocus ? <><IconMaximize size={14} /> Nagy</> : <><IconMinimize size={14} /> Kicsi</>}
                  </button>
                )}
                <button type="button" className="game-focus-close" onClick={closeFocus}>
                  <IconX size={14} /> Kilépés
                </button>
              </div>
            </div>
          )}
          <div className="dodge">
            <div className="dodgehud">
              <span>⏱ Idő: <b key={mode} ref={hudTimeRef}>{mode === 'demo' ? '–' : `${fmtSec(hudMs)} mp`}</b></span>
              <span>Pont: <b key={mode} ref={hudPtsRef}>{liveScore}</b></span>
              <span title="A mai napon elért legjobb eredményed ebben a játékban">📅 Mai legjobbad: <b>{dayBest} p</b></span>
              <span title="Minden idők legjobb eredményed ebben a játékban">🏆 Rekord: <b>{best} p</b></span>
            </div>

            <div className="snakediff" role="group" aria-label="Neon Kitérő beállításai">
              <span>Nehézség:</span>
              {DODGE_DIFFS.map(d => (
                <button
                  key={d.id}
                  type="button"
                  className={diff === d.id ? 'on' : ''}
                  onClick={() => changeDiff(d.id)}
                  disabled={mode === 'play'}
                  title={`${d.startOrbs}→${d.maxOrbs}+ gömb • ${d.tag} pontszorzó`}
                >
                  {d.label} ({d.tag})
                </button>
              ))}
              <button
                type="button"
                className={`dodge-theme-btn${theme === 'classic' ? ' on' : ''}`}
                onClick={toggleTheme}
                disabled={mode === 'play'}
                aria-pressed={theme === 'classic'}
                title={theme === 'classic' ? 'Vissza a neon kinézetre' : 'Fekete-fehér, effektek nélküli kinézet (a pontozás ugyanaz)'}
              >
                ◐ Fekete-fehér
              </button>
            </div>

            <div className={`dodgescreen${mode === 'play' ? ' is-play' : ''}${theme === 'classic' ? ' is-classic' : ''}`}>
              <canvas
                ref={cv}
                onPointerDown={onCanvasDown}
                onPointerMove={onCanvasMove}
                onPointerUp={onCanvasUp}
                onPointerCancel={onCanvasUp}
                onContextMenu={e => { if (modeRef.current === 'play') e.preventDefault() }}
                aria-label="Neon Kitérő játék: kerüld a gömböket"
              />
              {mode !== 'play' && (
                <div className="dodgeover">
                  {mode === 'over' && result && (
                    <>
                      <b className="dodgeover-title">
                        Vége! {fmtSec(result.ms)} mp túlélés → {result.pts} pont
                      </b>
                      {(result.newDayBest || result.newBest) && (
                        <div className="dodgeover-badges">
                          {result.newDayBest && <span className="dodge-badge day">🎉 Új napi egyéni csúcs!</span>}
                          {result.newBest && <span className="dodge-badge best">🏆 Új örök rekord!</span>}
                        </div>
                      )}
                    </>
                  )}
                  {mode === 'demo' && (
                    <p className="dodgeover-intro">
                      Irányítsd a <b className="dodge-cyan">pöttyöt</b> és kerüld a pálya széleiről beúszó{' '}
                      <b className="dodge-pink">{theme === 'classic' ? 'szürke gömböket' : 'neon gömböket'}</b>!
                      Minden túlélt tized másodperc pontot ér ({diffCfg.label}: {diffCfg.tag}).
                    </p>
                  )}
                  <small className="dodgeover-record">
                    {schoolBest && schoolBest.score > 0
                      ? <>👑 Mai iskolai csúcs: <b>{schoolBest.score} p</b> — {schoolBest.name}</>
                      : <>👑 Ma még senki nem játszott — legyél te az első a napi toplistán!</>}
                  </small>
                  {!profile.valid && (
                    <div className="dodgeover-name">
                      <small className="dodgeover-warn">
                        🔒 {nameErr || 'A játékhoz előbb állítsd be a neved a Játékosprofil kártyán!'}
                      </small>
                      <button type="button" className="profile-chip-cta" onClick={() => focusPlayerProfile()}>
                        👤 Név megadása
                      </button>
                    </div>
                  )}
                  {profile.valid && nameErr && <small className="dodgeover-err">⚠️ {nameErr}</small>}
                  {playsHint && <p className={`dodgeover-hint${locked ? ' is-locked' : ''}`}>{playsHint}</p>}
                  <div className="game-over-actions">
                    <button type="button" className="cta" onClick={() => start()} disabled={locked || forbidPlay}>
                      {locked
                        ? lockButtonLabel || '⏸️ Elérted a szüneti limitet'
                        : forbidPlay
                          ? '📚 Tanóra alatt nem indítható'
                          : !inFocus
                            ? '⛶ Megnyitás Fókusz módban'
                            : mode === 'over'
                              ? playsLeftLabel
                                ? `🔄 Újra (még ${playsLeftLabel})`
                                : '🔄 Újra'
                              : playsLeftLabel
                                ? `▶ Játék indítása (${playsLeftLabel})`
                                : '▶ Játék indítása'}
                    </button>
                    {inFocus && (
                      <button type="button" className="game-exit-btn" onClick={closeFocus}>
                        ✕ Kilépés
                      </button>
                    )}
                  </div>
                  <small className="dodgeover-help">
                    🖱️ Egérrel: a pötty követi a mutatót • 📱 Telefonon: húzd az ujjad bárhol a pályán
                  </small>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  )
})
