import { memo, useCallback, useEffect, useRef, useState, type PointerEvent as PE } from 'react'
import { IconMaximize, IconMinimize, IconX } from './components/Icons'
import { ACCOUNT_SYNC_EVENT, recordBestScore } from './lib/accountSync'
import { calcSnakePoints, SNAKE_PTS_PER_APPLE } from './lib/arenaScore'
import { isPotatoActive } from './lib/perfFrame'
import { botDir, drawSnakeBoard, newGame, step, type G, type P, type SnakeSkin } from './lib/snake'
import type { ChampionTier } from './lib/champions'
import { useAnimatedGameFocus } from './lib/gameFocus'
import { focusPlayerProfile, usePlayerProfile } from './lib/usePlayerProfile'

const COLS = 22
const ROWS = 14

const KEYS: Record<string, P> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  w: { x: 0, y: -1 },
  s: { x: 0, y: 1 },
  a: { x: -1, y: 0 },
  d: { x: 1, y: 0 },
}

const bestGet = () => {
  try {
    return +(localStorage.getItem('snake-best') ?? 0)
  } catch {
    return 0
  }
}

export type SnakeDiff = 'easy' | 'normal' | 'hard' | 'extreme'

export const SNAKE_DIFFS: { id: SnakeDiff; label: string; ms: number; ptsPerApple: number }[] = [
  { id: 'easy', label: 'Könnyű', ms: 135, ptsPerApple: 10 },
  { id: 'normal', label: 'Normál', ms: 95, ptsPerApple: 15 },
  { id: 'hard', label: 'Nehéz', ms: 68, ptsPerApple: 25 },
  { id: 'extreme', label: 'Extrém', ms: 48, ptsPerApple: 40 },
]

const diffGet = (): SnakeDiff => {
  try {
    const v = localStorage.getItem('snake-diff')
    if (v === 'easy' || v === 'normal' || v === 'hard' || v === 'extreme') return v
  } catch { /* ignore */ }
  return 'normal'
}

const CHAMP_SKIN_KEY = 'snake-champ-skin'
const loadChampSkinPref = (): boolean => {
  try {
    return localStorage.getItem(CHAMP_SKIN_KEY) !== '0'
  } catch {
    return true
  }
}

export interface SnakeGameProps {
  tv?: boolean
  championTier?: ChampionTier | null
  forbidPlay?: boolean
  locked?: boolean
  lockMessage?: string
  lockButtonLabel?: string
  playsHint?: string | null
  playsLeftLabel?: string | null
  schoolId?: string
  sound?: boolean
  onStartPlay?: () => void
  onGameOver?: (score: number, apples: number, diff: SnakeDiff, name: string) => void
}

/** Neon Snake (bővített pontszorzós + Arany Bajnok skinnel és toplista beküldéssel). */
export default memo(function SnakeGame({
  tv = false,
  championTier = null,
  forbidPlay = false,
  locked = false,
  lockMessage,
  lockButtonLabel,
  playsHint,
  playsLeftLabel,
  schoolId,
  sound: _sound,
  onStartPlay,
  onGameOver,
}: SnakeGameProps) {
  const cv = useRef<HTMLCanvasElement>(null)
  const g = useRef<G>(newGame(COLS, ROWS))
  const q = useRef<P[]>([])
  const [mode, setMode] = useState<'demo' | 'play' | 'over'>('demo')
  const m = useRef(mode)
  m.current = mode
  const [apples, setApples] = useState(0)
  const [best, setBest] = useState(bestGet)
  const [diff, setDiff] = useState<SnakeDiff>(diffGet)
  const diffRef = useRef(diff)
  diffRef.current = diff
  const [champPref, setChampPref] = useState<boolean>(loadChampSkinPref)

  const skin: SnakeSkin = championTier && champPref ? 'champion' : 'neon'
  const skinRef = useRef<SnakeSkin>(skin)
  skinRef.current = skin

  useEffect(() => {
    const syncSkin = () => {
      setChampPref(loadChampSkinPref())
      setBest(bestGet())
    }
    window.addEventListener('sulibell:champion-change', syncSkin)
    window.addEventListener(ACCOUNT_SYNC_EVENT, syncSkin)
    window.addEventListener('storage', syncSkin)
    return () => {
      window.removeEventListener('sulibell:champion-change', syncSkin)
      window.removeEventListener(ACCOUNT_SYNC_EVENT, syncSkin)
      window.removeEventListener('storage', syncSkin)
    }
  }, [])

  const selectSkin = (target: SnakeSkin) => {
    if (target === 'champion') {
      if (!championTier) return
      setChampPref(true)
      try { localStorage.setItem(CHAMP_SKIN_KEY, '1') } catch { /* ignore */ }
      return
    }
    if (championTier) {
      setChampPref(false)
      try { localStorage.setItem(CHAMP_SKIN_KEY, '0') } catch { /* ignore */ }
    }
  }

  const wait = useRef(0)
  const profile = usePlayerProfile(schoolId)
  const playerName = profile.valid ? profile.cleanName : ''
  const playerNameRef = useRef(playerName)
  playerNameRef.current = playerName
  const [nameErr, setNameErr] = useState('')

  useEffect(() => {
    if (profile.valid && nameErr) setNameErr('')
  }, [profile.valid, nameErr])

  const changeDiff = (d: SnakeDiff) => {
    setDiff(d)
    try { localStorage.setItem('snake-diff', d) } catch { /* ignore */ }
  }

  const ptsPerApple = SNAKE_PTS_PER_APPLE[diff] ?? 15
  const calcPoints = (appleCount: number, d: SnakeDiff) => calcSnakePoints(appleCount, d)
  const score = calcPoints(apples, diff)

  const onStartRef = useRef(onStartPlay)
  onStartRef.current = onStartPlay
  const onOverRef = useRef(onGameOver)
  onOverRef.current = onGameOver
  const deadSentRef = useRef(false)
  /** Forduláskor előrehozza a következő lépést (legfeljebb az ütem feléig), hogy a gombnyomás azonnalinak érződjön. */
  const nudgeRef = useRef<() => void>(() => {})
  /** Csak a valódi kanyart veszi fel: a nyomva tartott vagy a haladással egy tengelyen lévő irány nem foglalja a helyet a következő elől. */
  const pushTurn = (d: P) => {
    const last = q.current[q.current.length - 1] ?? g.current.dir
    if (q.current.length >= 2 || (last.x === 0) === (d.x === 0)) return
    q.current.push(d)
    if (q.current.length === 1) nudgeRef.current()
  }
  const wakeRef = useRef<() => void>(() => {})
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
  } = useAnimatedGameFocus(!tv, () => {
    if (m.current === 'play') {
      g.current = newGame(COLS, ROWS)
      q.current = []
      setApples(0)
      setMode('demo')
      wakeRef.current()
    }
  })
  const focusRef = useRef(focusOpen)
  focusRef.current = focusOpen

  useEffect(() => {
    if (!forbidPlay) return
    if (m.current === 'play') {
      g.current = newGame(COLS, ROWS)
      q.current = []
      setApples(0)
      setMode('demo')
    }
    if (focusRef.current) closeFocus()
  }, [forbidPlay, closeFocus])

  const start = () => {
    if (locked) {
      setNameErr(lockMessage || 'Ebben a szünetben már elérted a játékszám-korlátot.')
      return
    }
    if (!profile.valid) {
      setNameErr(profile.validationError || 'A játékhoz add meg a neved a Játékosprofil kártyán!')
      focusPlayerProfile()
      return
    }
    setNameErr('')
    if (!tv && !focusRef.current) {
      if (m.current === 'over') {
        g.current = newGame(COLS, ROWS)
        q.current = []
        setApples(0)
        setMode('demo')
      }
      openFocus()
      return
    }
    deadSentRef.current = false
    onStartRef.current?.()
    g.current = newGame(COLS, ROWS)
    q.current = []
    setApples(0)
    setMode('play')
    wakeRef.current()
  }

  useEffect(() => {
    const el = cv.current
    const ctx = el?.getContext('2d') ?? null
    let cssW = el?.clientWidth || 440
    const ro = typeof ResizeObserver !== 'undefined' && el
      ? new ResizeObserver(() => { cssW = el.clientWidth || 440 })
      : null
    if (el) ro?.observe(el)

    let visible = true
    let parked = false
    let t = 0
    const speedMs = tv ? 85 : (SNAKE_DIFFS.find(d => d.id === diff)?.ms ?? 95)
    let last = performance.now()
    let due = last + speedMs

    const stepDelay = () => (m.current === 'demo' ? Math.max(speedMs, isPotatoActive() ? 220 : 170) : speedMs)

    const draw = () => {
      const c = cv.current
      if (!c || !ctx) return
      const dpr = Math.min(window.devicePixelRatio || 1, focusRef.current ? 1.35 : 1.5)
      const targetW = Math.round(cssW * dpr)
      const targetH = Math.round((cssW * ROWS / COLS) * dpr)
      if (c.width !== targetW || c.height !== targetH) {
        c.width = targetW
        c.height = targetH
      }
      drawSnakeBoard(ctx, c.width, c.height, g.current, skinRef.current, performance.now())
    }
    const tick = (): boolean => {
      if (document.hidden) return false
      const G = g.current
      if (m.current === 'over') {
        draw()
        parked = true
        return false
      }
      if (m.current === 'demo') {
        if (!visible && !focusRef.current) {
          parked = true
          return false
        }
        if (G.dead) {
          if (++wait.current > 6) {
            wait.current = 0
            g.current = newGame(COLS, ROWS)
          }
        } else {
          step(G, botDir(G))
        }
        draw()
        return true
      }
      step(G, q.current.shift())
      setApples(G.score)
      if (G.dead) {
        setMode('over')
        const pts = calcPoints(G.score, diffRef.current)
        setBest(b => Math.max(b, pts))
        recordBestScore('snake', pts)
        if (!deadSentRef.current) {
          deadSentRef.current = true
          if (pts > 0) onOverRef.current?.(pts, G.score, diffRef.current, playerNameRef.current)
        }
        draw()
        parked = true
        return false
      }
      draw()
      return true
    }
    const run = () => {
      t = 0
      const now = performance.now()
      last = now
      const curStep = stepDelay()
      due = Math.max(now, due + curStep)
      if (!tick()) return
      t = window.setTimeout(run, Math.max(0, due - performance.now()))
    }
    const wake = () => {
      if (document.hidden) return
      parked = false
      window.clearTimeout(t)
      last = performance.now()
      const d = stepDelay()
      due = last + d
      draw()
      t = window.setTimeout(run, d)
    }
    wakeRef.current = wake

    const io = typeof IntersectionObserver !== 'undefined' && el
      ? new IntersectionObserver(en => {
          visible = en.some(x => x.isIntersecting)
          if (visible && parked && m.current === 'demo') wake()
        })
      : null
    if (el) io?.observe(el)

    const onVis = () => {
      if (document.hidden) {
        window.clearTimeout(t)
        t = 0
      } else if (!t && (!parked || m.current === 'play')) {
        wake()
      }
    }
    document.addEventListener('visibilitychange', onVis)

    draw()
    t = window.setTimeout(run, stepDelay())
    nudgeRef.current = () => {
      if (m.current !== 'play') return
      const now = performance.now()
      const early = Math.max(now, last + speedMs * 0.5)
      if (early >= due) return
      window.clearTimeout(t)
      due = early
      t = window.setTimeout(run, early - now)
    }
    window.addEventListener('resize', draw)
    return () => {
      window.clearTimeout(t)
      nudgeRef.current = () => {}
      wakeRef.current = () => {}
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('resize', draw)
      ro?.disconnect()
      io?.disconnect()
    }
  }, [tv, diff])

  useEffect(() => {
    if (tv) return
    const on = (e: KeyboardEvent) => {
      const d = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key]
      if (m.current === 'play' && d) {
        e.preventDefault()
        pushTurn(d)
      }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [tv])

  const p0 = useRef<P | null>(null)
  const down = (e: PE<HTMLCanvasElement>) => {
    p0.current = { x: e.clientX, y: e.clientY }
  }
  const up = (e: PE<HTMLCanvasElement>) => {
    const a = p0.current
    p0.current = null
    if (!a || tv) return
    const dx = e.clientX - a.x
    const dy = e.clientY - a.y
    if (Math.hypot(dx, dy) < 24) {
      if (m.current !== 'play') start()
      return
    }
    if (m.current === 'play') {
      pushTurn(Math.abs(dx) > Math.abs(dy) ? { x: Math.sign(dx), y: 0 } : { x: 0, y: Math.sign(dy) })
    }
  }

  const inFocus = focusOpen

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
                <span>🐍 Snake</span>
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
          <div className="snake">
            <div className="snakehud">
              <span>🐍 Snake</span>
              {playerName && <span>Játékos: <b>{playerName}</b></span>}
              <span>
                {mode === 'demo' ? (tv ? 'Gépi játékos' : 'Bemutató') : 'Pont'}: <b>{score}</b>
                {mode !== 'demo' && <small style={{ opacity: 0.75 }}> ({apples} 🍎)</small>}
              </span>
              <span>Rekord: <b>{best} p</b></span>
            </div>

            {!tv && (
              <div className="snakediff" role="group" aria-label="Nehézségi szint és kinézet">
                <span>Nehézség:</span>
                {SNAKE_DIFFS.map(d => (
                  <button
                    key={d.id}
                    type="button"
                    className={diff === d.id ? 'on' : ''}
                    onClick={() => changeDiff(d.id)}
                    disabled={mode === 'play'}
                    title={`${d.ptsPerApple} pont / alma`}
                  >
                    {d.label} ({d.ptsPerApple}p)
                  </button>
                ))}
                {championTier && (
                  <>
                    <button
                      type="button"
                      className={skin === 'neon' ? 'on' : ''}
                      onClick={() => selectSkin('neon')}
                    >
                      ⚡ Alap
                    </button>
                    <button
                      type="button"
                      className={skin === 'champion' ? 'on champ-skin-btn' : 'champ-skin-btn'}
                      onClick={() => selectSkin(skin === 'champion' ? 'neon' : 'champion')}
                      title="Exkluzív arany Bajnok Snake kinézet"
                    >
                      👑 Bajnok skin
                    </button>
                  </>
                )}
              </div>
            )}

            <div className="snakescreen">
              <canvas ref={cv} onPointerDown={down} onPointerUp={up} aria-label="Snake játék" />
              {tv && (
                <div className="tvplay">
                  📱 Játssz te is! Menj fel a <b>{location.host}</b> oldalra, vagy nyisd meg az alkalmazást.
                </div>
              )}
              {!tv && mode !== 'play' && (
                <div className="snakeover">
                  {mode === 'over' && (
                    <b>
                      Vége! {score} pont ({apples} 🍎 × {ptsPerApple}p)
                    </b>
                  )}
                  {!profile.valid && (
                    <div style={{ margin: '6px 0', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                      <small style={{ color: '#ffb02e' }}>
                        🔒 {nameErr || 'A játékhoz előbb állítsd be a neved a Játékosprofil kártyán!'}
                      </small>
                      <button type="button" className="profile-chip-cta" onClick={() => focusPlayerProfile()}>
                        👤 Név megadása
                      </button>
                    </div>
                  )}
                  {profile.valid && nameErr && (
                    <small style={{ color: '#ff3b5c', display: 'block', margin: '4px 0' }}>⚠️ {nameErr}</small>
                  )}
                  {playsHint && (
                    <p style={{ color: locked ? '#facc15' : '#4ade80', fontSize: '0.82rem', margin: '4px 0', fontWeight: 600 }}>
                      {playsHint}
                    </p>
                  )}
                  <div className="game-over-actions">
                    <button type="button" className="cta" onClick={start} disabled={locked}>
                      {locked
                        ? lockButtonLabel || '⏸️ Elérted a szüneti limitet'
                        : !tv && !inFocus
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
                  <small>Nyilak / WASD, vagy húzd az ujjad</small>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  )
})
