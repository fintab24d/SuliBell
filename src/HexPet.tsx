import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { HexMood } from './HexCica'
import type { CatToy, HexStage, StageLayout } from './hex3d/stage'
import { canUseHex3D, markHex3DFailed, wantsHex3D } from './hex3d/support'
import './hex3d/hex3d.css'

/** Az oldal betöltése után, nyugodt pillanatban indít, hogy a cica ne lassítsa a megnyitást. Háttérben lévő lapon megvárja, amíg előkerül. */
function whenQuiet(f: () => void): () => void {
  let id = 0
  let off = false
  const go = () => {
    if (off) return
    if (document.hidden) {
      document.addEventListener('visibilitychange', go, { once: true })
      return
    }
    if (typeof window.requestIdleCallback === 'function') id = window.requestIdleCallback(() => { if (!off) f() }, { timeout: 2500 })
    else id = window.setTimeout(f, 700)
  }
  if (document.readyState === 'complete') go()
  else window.addEventListener('load', go, { once: true })
  return () => {
    off = true
    window.removeEventListener('load', go)
    document.removeEventListener('visibilitychange', go)
    if (typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(id)
    else window.clearTimeout(id)
  }
}

function subscribeWants(cb: () => void) {
  const mq = matchMedia('(prefers-reduced-motion: reduce)')
  const obs = new MutationObserver(cb)
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-potato'] })
  mq.addEventListener('change', cb)
  return () => {
    obs.disconnect()
    mq.removeEventListener('change', cb)
  }
}

/** Ha a böngésző elveszi a videokártyát (alvás után, háttérbe tett lapon), legfeljebb ennyiszer indul újra a 3D-s cica. */
const RESTARTS = 5

/** A 3D-s cica színpada, ha a gép bírja és már be is töltött. Addig (és minden más gépen) null: ott a rajzolt cica látszik. */
export function useHexStage(enabled: boolean): HexStage | null {
  const [stage, setStage] = useState<HexStage | null>(null)
  const [round, setRound] = useState(0)
  const want = useSyncExternalStore(subscribeWants, wantsHex3D) && enabled

  useEffect(() => {
    if (!want) return
    let gone = false
    let made: HexStage | null = null
    let again = 0
    const cancel = whenQuiet(async () => {
      if (!canUseHex3D()) return
      try {
        const m = await import('./hex3d/stage')
        const s = await m.HexStage.create()
        if (gone) {
          s.dispose()
          return
        }
        made = s
        s.ev.onFail = lost => {
          setStage(null)
          s.dispose()
          if (lost && round < RESTARTS) again = window.setTimeout(() => setRound(round + 1), 1200 * (round + 1))
          else markHex3DFailed()
        }
        setStage(s)
      } catch (e) {
        console.warn('A 3D-s Hex Cica nem indult el, marad a rajzolt változat.', e)
      }
    })
    return () => {
      gone = true
      cancel()
      window.clearTimeout(again)
      made?.dispose()
      setStage(null)
    }
  }, [want, round])

  return stage
}

/** Az a doboz, amelyben a cica épp ül: a közös vászon ide költözik. */
function HexSlot({ stage, layout, className }: { stage: HexStage; layout: StageLayout; className: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (ref.current) stage.mount(ref.current, layout)
  }, [stage, layout])
  return <div ref={ref} className={className} style={{ width: layout.w, height: layout.h }} />
}

const HEADER: StageLayout = { w: 124, h: 136, k: 38, x: 58, y: 129 }

/** A cica a megnyitott chat fejlécében (a füle kilóg a panel fölé). Ha épp aludt, a chat nyitására felébred. */
export function HexHeaderPet({ stage }: { stage: HexStage }) {
  useEffect(() => stage.watch(), [stage])
  return (
    <div className="hex3d-head">
      <HexSlot stage={stage} layout={HEADER} className="hex3d-slot" />
    </div>
  )
}

const SIZE_KEY = 'sulibell-hex-size'
const readSmall = () => {
  try {
    return localStorage.getItem(SIZE_KEY) === 'small'
  } catch {
    return false
  }
}

function dockLayout(width: number, small: boolean, play: boolean): StageLayout {
  const phone = width <= 480
  const k = small ? (phone ? 25 : 32) : phone ? 39 : 60
  const w = Math.round(k * 2.9) + 34
  const h = Math.round(k * 3.1) + 40
  const x = Math.round(Math.max(phone ? 84 : 104, w / 2))
  if (!play) return { w: Math.max(w, x * 2), h, k, x, y: h - 7 }
  const pw = Math.min(width - (phone ? 8 : 24), phone ? 420 : 620)
  // alul is marad egy kis hely: a tál közelebb van, ezért lejjebb látszik
  return { w: pw, h: h + (phone ? 50 : 74), k, x: pw - x, y: h + (phone ? 33 : 53) }
}

const TOYS: { id: CatToy; icon: string; label: string; tip: string; score(n: number): string }[] = [
  { id: 'food', icon: '🥣', label: 'Kajás tál', tip: 'A tál fölött tartsd nyomva!', score: n => `😋 ${n} falat` },
  { id: 'yarn', icon: '🧶', label: 'Gombolyag', tip: 'Fogd meg és dobd el!', score: n => `🐾 ${n}×` },
  { id: 'feather', icon: '🪶', label: 'Tollas pálca', tip: 'Húzogasd az orra előtt!', score: n => `🐾 ${n}×` },
]

export interface HexSay {
  t: string
  n: number
}

/** Amit a cica épp mond (simogatásra, csiklandozásra, játék közben…); magától elhalványul. */
export function useHexSay(stage: HexStage | null): [HexSay | null, (t: string) => void] {
  const [say, setSay] = useState<HexSay | null>(null)
  const talk = useCallback((t: string) => setSay(s => ({ t, n: (s?.n ?? 0) + 1 })), [])
  useEffect(() => {
    if (!stage) return
    stage.ev.onSay = talk
    return () => { stage.ev.onSay = undefined }
  }, [stage, talk])
  useEffect(() => {
    if (!say) return
    const t = window.setTimeout(() => setSay(null), 2600 + say.t.length * 25)
    return () => window.clearTimeout(t)
  }, [say])
  return [say, talk]
}

/** Tényleg alszik-e épp (tanítás után is felébred, ha simogatják vagy írnak neki). */
export function useHexAsleep(stage: HexStage | null): boolean {
  const [asleep, setAsleep] = useState(false)
  useEffect(() => {
    if (!stage) return
    stage.ev.onAsleep = setAsleep
    return () => {
      stage.ev.onAsleep = undefined
      setAsleep(false)
    }
  }, [stage])
  return asleep
}

interface HexDockProps {
  stage: HexStage
  say: HexSay | null
  talk(t: string): void
  mood: HexMood
  open: boolean
  /** óra közben nincs játék, csak simogatás */
  lesson: boolean
  greet: boolean
  onToggle(): void
}

/** A jobb alsó sarok: a cica, a szövegbuboréka, a játékos doboza és a chatet nyitó gomb. */
export function HexDock({ stage, say, talk, mood, open, lesson, greet, onToggle }: HexDockProps) {
  const [small, setSmall] = useState(readSmall)
  const [toy, setToy] = useState<CatToy | null>(null)
  /** széles játéktér: a játék végén is megmarad, amíg a cica haza nem sétál */
  const [wide, setWide] = useState(false)
  const [menu, setMenu] = useState(false)
  const [hits, setHits] = useState(0)
  const [width, setWidth] = useState(() => window.innerWidth)
  const [layout, setLayout] = useState(() => dockLayout(window.innerWidth, small, false))
  const root = useRef<HTMLDivElement>(null)
  const greeted = useRef(false)

  useEffect(() => {
    const f = () => setWidth(window.innerWidth)
    window.addEventListener('resize', f, { passive: true })
    // az alsó lebegő gombok telefonon arrébb húzódnak a cica elől
    document.documentElement.dataset.hex3d = '1'
    return () => {
      window.removeEventListener('resize', f)
      delete document.documentElement.dataset.hex3d
    }
  }, [])

  useEffect(() => setLayout(dockLayout(width, small, wide)), [width, small, wide])

  useEffect(() => {
    stage.ev.onCaught = () => setHits(n => n + 1)
    stage.ev.onBored = () => setToy(null)
    stage.ev.onHome = () => setWide(false)
    // a szövegbuborék a cicával együtt megy
    stage.ev.onShift = px => root.current?.style.setProperty('--hex-x', `${px.toFixed(1)}px`)
    return () => {
      stage.ev.onCaught = stage.ev.onBored = stage.ev.onHome = stage.ev.onShift = undefined
    }
  }, [stage])

  useEffect(() => stage.setMood(mood), [stage, mood])
  useEffect(() => stage.setToy(toy), [stage, toy])

  // Csengetéskor vagy a chat megnyitásakor elteszi a játékot
  useEffect(() => {
    if (!lesson && !open) return
    setToy(null)
    if (open) {
      setMenu(false)
      setWide(false)
    }
  }, [lesson, open])

  useEffect(() => {
    if (!greet || greeted.current) return
    greeted.current = true
    talk('Szia! Hex Cica vagyok 🔔')
  }, [greet, talk])

  // A játékos doboz bezárul, ha máshová kattintanak; az Esc a játékot is befejezi
  useEffect(() => {
    if (!menu && !toy) return
    const out = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setMenu(false)
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setMenu(false)
      setToy(null)
    }
    window.addEventListener('pointerdown', out)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('pointerdown', out)
      window.removeEventListener('keydown', esc)
    }
  }, [menu, toy])

  const pickToy = (t: CatToy) => {
    setHits(0)
    setMenu(false)
    setWide(true)
    setToy(t)
  }
  const resize = () => {
    const v = !small
    setSmall(v)
    setMenu(false)
    try {
      localStorage.setItem(SIZE_KEY, v ? 'small' : 'big')
    } catch { /* nem baj */ }
  }
  const active = TOYS.find(t => t.id === toy)

  return (
    <div ref={root} className={`hex3d-dock${small ? ' is-small' : ''}${toy ? ' is-playing' : ''}`} style={{ ['--hex-k' as string]: `${layout.k}px`, ['--hex-r' as string]: `${layout.w - layout.x}px` }}>
      {!open && (
        <div className="hex3d-seat" style={{ marginBottom: layout.y + 2 - layout.h }}>
          <HexSlot stage={stage} layout={layout} className="hex3d-slot" />
          {active && (
            <div className="hex3d-score" aria-live="polite">
              <b>{active.icon} {active.label}</b>
              <span>{hits > 0 ? active.score(hits) : active.tip}</span>
            </div>
          )}
          {say && !menu && (
            <div key={say.n} className="hex3d-say" role="status">
              {say.t}
            </div>
          )}
        </div>
      )}
      {menu && !open && (
        <div className="hex3d-toys" role="group" aria-label="Játék Hex Cicával">
          {lesson && <small>Órán pihen a játékdoboz – szünetben játszunk!</small>}
          <button type="button" disabled={lesson} onClick={() => { setMenu(false); stage.feed() }}>
            <i>🐟</i> Halacska
          </button>
          {TOYS.map(t => (
            <button key={t.id} type="button" disabled={lesson} onClick={() => pickToy(t.id)}>
              <i>{t.icon}</i> {t.label}
            </button>
          ))}
          <button type="button" onClick={() => { setMenu(false); stage.stroke() }}>
            <i>🤚</i> Simogatás
          </button>
          <button type="button" onClick={resize}>
            <i>{small ? '🔍' : '🐭'}</i> {small ? 'Nagyobb cica' : 'Kisebb cica'}
          </button>
        </div>
      )}
      <div className="hex3d-bar">
        {!open && (
          <button
            type="button"
            className="hex3d-toggle"
            aria-expanded={menu}
            aria-label={toy ? 'Játék vége' : 'Játék Hex Cicával'}
            title={toy ? 'Játék vége' : 'Játék Hex Cicával'}
            onClick={() => (toy ? setToy(null) : setMenu(m => !m))}
          >
            {toy ? '✕' : '🧶'}
          </button>
        )}
        <button
          type="button"
          className={`askfab hex-fab hex-fab-${mood} hex3d-pill`}
          onClick={onToggle}
          aria-expanded={open}
          aria-label={open ? 'Hex Cica bezárása' : 'Beszélgetés Hex Cicával'}
        >
          <span className="hex-fab-txt">{open ? '✕ Bezárás' : '💬 Hex Cica'}</span>
        </button>
      </div>
    </div>
  )
}
