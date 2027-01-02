import { memo, useCallback, useEffect, useRef, useState, type PointerEvent as PE } from 'react'
import { IconCalendar, IconLock, IconMaximize, IconMinimize, IconPlay, IconRotate, IconUser, IconX } from './components/Icons'
import { ACCOUNT_SYNC_EVENT, recordBestScore } from './lib/accountSync'
import { botTarget, CATCH_DIFFS, H, newCatch, stepCatch, W, type C, type CatchDiff } from './lib/catch'
import { computeSleepDelayMs, isPotatoActive, POTATO_MAX_FPS, resolveCanvasDpr, shouldRenderFrame } from './lib/perfFrame'
import { useAnimatedGameFocus, useBetaFeature } from './lib/gameFocus'
import WeekendArcade from './WeekendArcade'
import { WEEKEND_GAMES, nextWeekendGameForDay, weekendGameForDay } from './lib/weekendGames'
import { focusPlayerProfile, usePlayerProfile } from './lib/usePlayerProfile'


export type Game = 'weekend' | 'halloween' | 'easter' | 'none'
/** A szünet megnevezéséből dönti el, melyik játék jár hozzá (nyáron nincs játék). */
export function gameFor(reason?: string): Game {
  const r = reason ?? ''
  return /nyár/i.test(r) ? 'none' : /ősz|halloween|mindenszent/i.test(r) ? 'halloween' : /tavasz|húsvét/i.test(r) ? 'easter' : 'weekend'
}
const TH = {
  halloween: { title: 'Halloween: édességfogó', catcher: '🧙', good: ['🍬', '🍭', '🍫'], gold: '🎃', bad: '🕷️', bg: ['#150a26', '#3a1450'], glow: '#ff7a2e', hint: 'Kapd el az édességet, kerüld a pókokat' },
  easter: { title: 'Húsvét: tojásvadászat', catcher: '🐰', good: ['🥚', '🐣', '🌷'], gold: '🍫', bad: '🐛', bg: ['#1a1030', '#12304a'], glow: '#ff9ad5', hint: 'Kapd el a tojásokat, kerüld a hernyókat' },
} as const

const CATCH_DIFF_KEY = 'catch-diff'
function loadCatchDiff(): CatchDiff {
  try {
    const v = localStorage.getItem(CATCH_DIFF_KEY)
    if (v === 'easy' || v === 'normal' || v === 'hard' || v === 'extreme') return v
  } catch { /* ignore */ }
  return 'normal'
}

/** Ünnepi fogó-játék (Halloween, Húsvét). Egér / ujj / nyilak mozgatják a szereplőt; a TV-n és amíg senki nem játszik, a gép játszik. */
function Catch({ tv, theme, schoolId }: { tv: boolean; theme: 'halloween' | 'easter'; schoolId?: string }) {
  const T = TH[theme]
  const cv = useRef<HTMLCanvasElement>(null)
  const showGameDiffs = useBetaFeature('game-difficulties')
  const [diff, setDiff] = useState<CatchDiff>(loadCatchDiff)
  const effDiff: CatchDiff = !tv && showGameDiffs ? diff : 'normal'
  const effDiffRef = useRef<CatchDiff>(effDiff)
  effDiffRef.current = effDiff
  const diffCfg = CATCH_DIFFS.find(d => d.id === effDiff) ?? CATCH_DIFFS[1]
  const c = useRef<C>(newCatch(effDiff))
  const [mode, setMode] = useState<'demo' | 'play' | 'over'>('demo')
  const m = useRef(mode); m.current = mode
  const [hud, setHud] = useState({ score: 0, lives: diffCfg.lives })
  const bk = 'catch-best-' + theme
  const [best, setBest] = useState(() => { try { return +(localStorage.getItem(bk) ?? 0) } catch { return 0 } })
  const keys = useRef({ l: false, r: false })
  const wait = useRef(0)
  const profile = usePlayerProfile(schoolId)
  const playerName = profile.valid ? profile.cleanName : ''
  const [nameErr, setNameErr] = useState('')

  const changeDiff = (d: CatchDiff) => {
    setDiff(d)
    try { localStorage.setItem(CATCH_DIFF_KEY, d) } catch { /* ignore */ }
  }

  useEffect(() => {
    if (m.current !== 'play') {
      c.current = newCatch(effDiff)
      setHud({ score: 0, lives: diffCfg.lives })
    }
  }, [effDiff, diffCfg.lives])

  useEffect(() => {
    const syncBest = () => {
      try { setBest(+(localStorage.getItem(bk) ?? 0)) } catch { setBest(0) }
    }
    syncBest()
    window.addEventListener(ACCOUNT_SYNC_EVENT, syncBest)
    return () => window.removeEventListener(ACCOUNT_SYNC_EVENT, syncBest)
  }, [bk])

  useEffect(() => {
    if (profile.valid && nameErr) setNameErr('')
  }, [profile.valid, nameErr])

  const wakeLoopRef = useRef<() => void>(() => {})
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
      c.current = newCatch(effDiffRef.current)
      setMode('demo')
      wakeLoopRef.current()
    }
  })
  const focusRef = useRef(focusOpen)
  focusRef.current = focusOpen

  const start = () => {
    if (!profile.valid) {
      setNameErr(profile.validationError || 'A játékhoz előbb add meg a neved a Játékosprofil kártyán!')
      focusPlayerProfile()
      return
    }
    setNameErr('')
    if (!tv && !focusRef.current) {
      if (m.current === 'over') {
        c.current = newCatch(effDiff)
        setHud({ score: 0, lives: diffCfg.lives })
        setMode('demo')
      }
      openFocus()
      return
    }
    c.current = newCatch(effDiff)
    setHud({ score: 0, lives: diffCfg.lives })
    setMode('play')
    wakeLoopRef.current()
  }

  useEffect(() => {
    const canvasEl = cv.current
    const x = canvasEl?.getContext('2d') ?? null
    let raf = 0, last = performance.now(), lastDraw = 0
    let cssW = canvasEl?.clientWidth || 440
    let gradW = 0, gradH = 0
    let bgGrad: CanvasGradient | null = null
    let glowGrad: CanvasGradient | null = null
    const ro = typeof ResizeObserver !== 'undefined' && canvasEl
      ? new ResizeObserver(() => { cssW = canvasEl.clientWidth || 440 })
      : null
    if (canvasEl) ro?.observe(canvasEl)
    // Képernyőn kívül a bemutató pihen (kör közben mindig fut)
    let visible = true, parked = false, nap = 0
    const wakeLoop = () => {
      if (document.hidden || raf || nap) return
      parked = false
      last = performance.now()
      lastDraw = 0
      raf = requestAnimationFrame(loop)
    }
    wakeLoopRef.current = wakeLoop
    const io = typeof IntersectionObserver !== 'undefined' && canvasEl ? new IntersectionObserver(en => {
      visible = en.some(enItem => enItem.isIntersecting)
      if (visible && parked && m.current === 'demo') { parked = false; last = performance.now(); raf = requestAnimationFrame(loop) }
    }) : null
    if (canvasEl) io?.observe(canvasEl)
    const onVis = () => {
      if (document.hidden) {
        cancelAnimationFrame(raf); raf = 0
        window.clearTimeout(nap); nap = 0
        return
      }
      if (!parked && !raf && !nap) {
        last = performance.now()
        raf = requestAnimationFrame(loop)
      }
    }
    document.addEventListener('visibilitychange', onVis)
    const draw = () => {
      const el = cv.current; if (!el || !x) return
      const dpr = resolveCanvasDpr(isPotatoActive(), 1.35)
      const tw = Math.round(cssW * dpr), th = Math.round(cssW * (H / W) * dpr)
      if (el.width !== tw || el.height !== th) { el.width = tw; el.height = th }
      const k = el.width / W, C = c.current
      x.setTransform(1, 0, 0, 1, 0, 0)
      if (!bgGrad || !glowGrad || gradW !== el.width || gradH !== el.height) {
        gradW = el.width
        gradH = el.height
        bgGrad = x.createLinearGradient(0, 0, 0, el.height)
        bgGrad.addColorStop(0, T.bg[0]); bgGrad.addColorStop(1, T.bg[1])
        glowGrad = x.createRadialGradient(el.width / 2, el.height, 0, el.width / 2, el.height, el.width * .6)
        glowGrad.addColorStop(0, T.glow + '55'); glowGrad.addColorStop(1, T.glow + '00')
      }
      x.fillStyle = bgGrad; x.fillRect(0, 0, el.width, el.height)
      x.fillStyle = glowGrad; x.fillRect(0, 0, el.width, el.height)
      x.textAlign = 'center'; x.textBaseline = 'middle'
      for (const it of C.items) {
        x.save(); x.translate(it.x * k, it.y * k); if (it.kind !== 2) x.rotate(Math.sin(it.rot) * .4)
        x.font = `${(it.kind === 1 ? 17 : 14) * k}px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif`
        x.fillText(it.kind === 1 ? T.gold : it.kind === 2 ? T.bad : T.good[it.e], 0, 0); x.restore()
      }
      x.font = `${26 * k}px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif`
      x.fillText(T.catcher, C.cx * k, (H - 15) * k)
      x.fillStyle = T.glow; x.fillRect(0, (H - 2) * k, el.width, 2 * k)
      if (C.flash > 0) { x.fillStyle = `rgba(255,50,80,${C.flash * .35})`; x.fillRect(0, 0, el.width, el.height) }
    }
    const loop = (now: number) => {
      raf = 0
      if (document.hidden) return
      const curMode = m.current
      if (curMode === 'demo' && !visible) { parked = true; return }
      const potato = isPotatoActive()
      const maxFps = curMode === 'demo' ? (potato ? 20 : 24) : (potato ? POTATO_MAX_FPS : 0)
      if (maxFps > 0 && !shouldRenderFrame(now, lastDraw, maxFps)) {
        const delay = computeSleepDelayMs(now, lastDraw, maxFps)
        if (delay > 1) nap = window.setTimeout(() => { nap = 0; if (!document.hidden && !parked) raf = requestAnimationFrame(loop) }, delay)
        else raf = requestAnimationFrame(loop)
        return
      }
      const dt = Math.min(.05, (now - last) / 1000); last = now; lastDraw = now
      if (curMode === 'over') {
        draw()
        parked = true
        return
      }
      if (maxFps > 0) {
        const delay = computeSleepDelayMs(now, lastDraw, maxFps)
        if (delay > 1) nap = window.setTimeout(() => { nap = 0; if (!document.hidden && !parked) raf = requestAnimationFrame(loop) }, delay)
        else raf = requestAnimationFrame(loop)
      } else {
        raf = requestAnimationFrame(loop)
      }
      const C = c.current
      if (curMode === 'demo') {
        if (C.dead) { if ((wait.current += dt) > 1.2) { wait.current = 0; c.current = newCatch(effDiffRef.current) } }
        else { C.tx = botTarget(C); stepCatch(C, dt, Math.random, effDiffRef.current) }
      } else if (curMode === 'play') {
        if (keys.current.l || keys.current.r) C.tx = C.cx + (keys.current.r ? 1 : 0) * 120 - (keys.current.l ? 1 : 0) * 120
        stepCatch(C, dt, Math.random, effDiffRef.current)
        if (C.dead) { setMode('over'); setBest(b => Math.max(b, C.score)); recordBestScore(`catch_${theme}`, C.score) }
        setHud(h => h.score === C.score && h.lives === C.lives ? h : { score: C.score, lives: C.lives })
      }
      draw()
    }
    raf = requestAnimationFrame(loop)
    return () => { cancelAnimationFrame(raf); window.clearTimeout(nap); wakeLoopRef.current = () => {}; document.removeEventListener('visibilitychange', onVis); ro?.disconnect(); io?.disconnect() }
  }, [theme])

  useEffect(() => {
    if (tv) return
    const set = (e: KeyboardEvent, v: boolean) => {
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
      if (m.current !== 'play') return
      if (k === 'ArrowLeft' || k === 'a') { keys.current.l = v; e.preventDefault() }
      if (k === 'ArrowRight' || k === 'd') { keys.current.r = v; e.preventDefault() }
    }
    const dn = (e: KeyboardEvent) => set(e, true), up = (e: KeyboardEvent) => set(e, false)
    window.addEventListener('keydown', dn); window.addEventListener('keyup', up)
    return () => { window.removeEventListener('keydown', dn); window.removeEventListener('keyup', up) }
  }, [tv])

  const aim = (e: PE<HTMLCanvasElement>) => { if (m.current !== 'play' || tv) return; const r = e.currentTarget.getBoundingClientRect(); c.current.tx = (e.clientX - r.left) / r.width * W }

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
                <span>{T.title}</span>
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
              <span>{T.title}</span>
              {playerName && <span>Játékos: <b>{playerName}</b></span>}
              <span>{mode === 'demo' ? (tv ? 'Gépi játékos' : 'Bemutató') : 'Pont'}: <b>{hud.score}</b></span>
              <span>{'❤️'.repeat(Math.max(0, hud.lives))}</span>
              <span>Rekord: <b>{best}</b></span>
            </div>
            {!tv && showGameDiffs && (
              <div className="snakediff" role="group" aria-label="Nehézségi szint">
                <span>Nehézség:</span>
                {CATCH_DIFFS.map(d => (
                  <button
                    key={d.id}
                    type="button"
                    className={diff === d.id ? 'on' : ''}
                    onClick={() => changeDiff(d.id)}
                    disabled={mode === 'play'}
                    title={`${d.lives} élet • ${d.goodPts}p / ${d.goldPts}p`}
                  >
                    {d.label} ({d.tag})
                  </button>
                ))}
              </div>
            )}
            <div className="snakescreen">
              <canvas ref={cv} onPointerMove={aim} onPointerDown={e => { if (m.current !== 'play' && !tv) start(); else aim(e) }} aria-label={T.title} />
              {tv && <div className="tvplay">📱 Játssz te is! Menj fel a <b>{location.host}</b> oldalra, vagy nyisd meg az alkalmazást.</div>}
              {!tv && mode !== 'play' && <div className="snakeover">
                {mode === 'over' && <b>Vége! {hud.score} pont</b>}
                {!profile.valid && (
                  <div style={{ margin: '6px 0', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                    <small className="inline-lock-note">
                      <IconLock size={13} /> {nameErr || 'A játékhoz előbb állítsd be a neved a Játékosprofil kártyán.'}
                    </small>
                    <button type="button" className="profile-chip-cta" onClick={() => focusPlayerProfile()}>
                      <IconUser size={14} /> Név megadása
                    </button>
                  </div>
                )}
                <div className="game-over-actions">
                  <button className="cta" onClick={start}>
                    {!inFocus ? <><IconMaximize size={15} /> Megnyitás fókusz módban</> : mode === 'over' ? <><IconRotate size={15} /> Újra</> : <><IconPlay size={15} /> Játék indítása</>}
                  </button>
                  {inFocus && (
                    <button type="button" className="game-exit-btn" onClick={closeFocus}>
                      <IconX size={14} /> Kilépés
                    </button>
                  )}
                </div>
                <small>{T.hint}. Egér / ujj vagy nyilak</small></div>}
            </div>
          </div>
        </div>
      </div>
    </>
  )
}

const QUIPS = ['Pihenj egy nagyot', 'Ma nincs csengő, csak nyugi', 'Tölts fel, jön az új hét', 'Az ágy ma erősebb, mint a csengő', 'Játssz egyet, a házi úgyis ráér', 'Szünet van, a csengő is alszik']

/** Pihenő mód: ha nincs tanítás (hétvége, ünnep, szünet), vicces üzenet, visszaszámláló és hetente rotálódó hétvégi minijáték (/display nézeten változatlanul Snake toplistával). */
export default memo(function RestMode({
  tv,
  reason,
  day,
  ev,
  schoolId,
  sound,
}: {
  tv: boolean
  reason?: string
  day: string
  ev?: { icon: string; days: number; hours: number; mins: number; note: string }
  schoolId?: string
  sound?: boolean
}) {
  const game = gameFor(reason)
  const h = [...day].reduce((a, c) => a + c.charCodeAt(0), 0)
  const wkId = weekendGameForDay(day)
  const nextWk = nextWeekendGameForDay(day)

  return (
    <section className="panel full rest">
      <div className="tag">Pihenő mód{reason ? `: ${reason}` : ''}</div>
      <div className={`restgrid ${tv || game === 'none' ? 'solo' : ''}`}>
        <div className="restinfo">
          <h2>{QUIPS[h % QUIPS.length]}</h2>
          {ev && (
            <div className="restcount">
              <span className="ico" aria-hidden="true">{ev.icon}</span>
              <b>{ev.days}</b><span>nap<small>{ev.hours} óra {ev.mins} perc</small></span>
              <em>{ev.note}</em>
            </div>
          )}
          {game === 'weekend' && !tv && (
            <div className="weekend-rot">
              <div className="weekend-rot-head">
                <span className="inline-ico-lbl"><IconCalendar size={14} /> Heti rotáló hétvégi játék</span>
                <small>Jövő héten: {nextWk.shortTitle}</small>
              </div>
              <div className="weekend-rot-pills">
                {WEEKEND_GAMES.map(g => {
                  const isNow = g.id === wkId
                  const isNext = g.id === nextWk.id
                  return (
                    <span
                      key={g.id}
                      className={`weekend-rot-pill${isNow ? ' is-now' : ''}${isNext ? ' is-next' : ''}`}
                      title={g.title}
                    >
                      <span aria-hidden="true">{g.icon}</span>
                      <b>{g.shortTitle}</b>
                      {isNow && <em>Most</em>}
                    </span>
                  )
                })}
              </div>
            </div>
          )}
        </div>
        {game === 'weekend' && !tv && (
          <WeekendArcade gameId={wkId} tv={false} schoolId={schoolId} sound={sound} />
        )}
        {!tv && (game === 'halloween' || game === 'easter') && <Catch tv={false} theme={game} schoolId={schoolId} />}
      </div>
    </section>
  )
})
