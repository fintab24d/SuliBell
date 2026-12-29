import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { attachAudioAnalyser, getMp3Url, resumeAudioContext, setAudioOutputVolume } from './lib/audioVisualizer'
import { currentLyricIndex, useLyrics } from './lib/lyrics'
import { fetchYouTubeTitle } from './lib/moderation'
import { MusicCanvasVisualizer } from './MusicCanvasVisualizer'
import { callDjMusicAction, CORE_RADIO_TRACKS, type DjNowOverride } from './lib/radio'
import { serverNowMs } from './lib/serverTime'
import { enableAudio, isBellRinging, subscribeBellRinging } from './lib/sound'
import { evaluateLiveSlotSync, type MusicSlot } from './lib/musicSync'
import type { MusicSyncResult } from './lib/useMusicSync'
import { useAdminBroadcaster } from './lib/useSchool'
import { cleanSongTitle, parseYouTubeId } from './lib/video'

/**
 * Háttérben szóló zenelejátszó + Neon Spektrum Visualizer.
 * A YouTube lejátszó 240x200px méretben a visualizer réteg mögött fut (így a YouTube és a böngésző
 * nem tiltja le a hangot), miközben a felhasználó csak a Neon Visualizert látja.
 */
export const MusicVisualizer = memo(function MusicVisualizer({
  title,
  by,
  ytId,
  vip = false,
  radioMode = false,
  initialMuted = false,
  compact = false,
  tv = false,
  waitForBell = false,
  audioUnlocked,
  slotStartMs,
  slotEndMs,
  upcoming,
  onClose,
}: {
  title: string
  by?: string
  ytId?: string
  vip?: boolean
  radioMode?: boolean
  initialMuted?: boolean
  compact?: boolean
  tv?: boolean
  waitForBell?: boolean
  audioUnlocked?: boolean
  slotStartMs?: number
  slotEndMs?: number
  upcoming?: MusicSlot[]
  onClose?: () => void
}) {
  const [playing, setPlaying] = useState(true)
  const [muted, setMuted] = useState(initialMuted)
  const mutedRef = useRef(muted)
  mutedRef.current = muted
  const [soundBellActive, setSoundBellActive] = useState(() => isBellRinging())
  useEffect(() => subscribeBellRinging(setSoundBellActive), [])
  const holdingForBell = Boolean(waitForBell || soundBellActive)
  const [volume, setVolume] = useState(50)
  const volumeRef = useRef(50)
  volumeRef.current = volume
  const [reloadNonce, setReloadNonce] = useState(0)
  const [waitingNext, setWaitingNext] = useState(false)
  const [waitRemSec, setWaitRemSec] = useState(0)
  const [autoplayBlocked, setAutoplayBlocked] = useState(false)
  const [failedYtIds, setFailedYtIds] = useState<Record<string, true>>({})
  const [mp3FailedIds, setMp3FailedIds] = useState<Record<string, true>>({})
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null)
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const lastSeekAtRef = useRef(0)
  const ytPlayerStateRef = useRef<number>(-1)
  const ytDurationRef = useRef<number>(0)
  const slotStartMsRef = useRef(slotStartMs)
  slotStartMsRef.current = slotStartMs
  const slotEndMsRef = useRef(slotEndMs)
  slotEndMsRef.current = slotEndMs
  const audioUnlockedRef = useRef(audioUnlocked)
  audioUnlockedRef.current = audioUnlocked
  const watchdogTimersRef = useRef<number[]>([])

  const fallbackTrack = useMemo(() => {
    if (!ytId || !failedYtIds[ytId]) return null
    const radioCand = upcoming?.find(s => s.kind === 'radio' && s.track.ytId && !failedYtIds[s.track.ytId])?.track
    if (radioCand) return { id: radioCand.ytId, title: radioCand.title }
    const backup = CORE_RADIO_TRACKS.find(t => t.ytId !== ytId && !failedYtIds[t.ytId]) ?? CORE_RADIO_TRACKS[0]
    return backup ? { id: backup.ytId, title: backup.title } : null
  }, [ytId, failedYtIds, upcoming])

  const isFallback = Boolean(fallbackTrack)
  const activeYtId = fallbackTrack ? fallbackTrack.id : ytId
  const activeTitle = fallbackTrack ? fallbackTrack.title : title
  const activeBy = fallbackTrack ? undefined : by
  const activeRadioMode = fallbackTrack ? true : radioMode
  const mp3Url = activeYtId && !mp3FailedIds[activeYtId] ? getMp3Url(activeYtId) : null
  const useMp3 = Boolean(mp3Url)

  const sendYtCmd = useCallback((func: string, args: unknown[] = []) => {
    const win = iframeRef.current?.contentWindow
    if (!win) return
    win.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*')
    win.postMessage(JSON.stringify({ event: 'command', func, args }), '*')
  }, [])

  const forceUnmuteAndPlay = useCallback(() => {
    const v = volumeRef.current
    if (useMp3) {
      const audio = audioRef.current
      if (!audio) return
      audio.muted = false
      setAudioOutputVolume(audio, v / 100)
      resumeAudioContext()
      audio.play().then(() => setAutoplayBlocked(false)).catch(() => setAutoplayBlocked(true))
      return
    }
    if (activeYtId) {
      sendYtCmd('unMute')
      sendYtCmd('setVolume', [v])
      sendYtCmd('playVideo')
    }
  }, [useMp3, activeYtId, sendYtCmd])

  // Fejléc-némítás (különösen TV nézetben, ahol nincs saját gomb a zenelejátszón) szinkronizálása
  useEffect(() => {
    setMuted(initialMuted)
    if (!activeYtId || holdingForBell) return
    if (initialMuted) {
      if (useMp3) {
        if (audioRef.current) audioRef.current.muted = true
      } else {
        sendYtCmd('mute')
      }
      setAutoplayBlocked(false)
    } else if (audioUnlocked !== false) {
      forceUnmuteAndPlay()
    }
  }, [initialMuted, audioUnlocked, activeYtId, holdingForBell, useMp3, sendYtCmd, forceUnmuteAndPlay])

  const clearWatchdogs = useCallback(() => {
    watchdogTimersRef.current.forEach(id => window.clearTimeout(id))
    watchdogTimersRef.current = []
  }, [])

  useEffect(() => clearWatchdogs, [clearWatchdogs])

  // Amikor az iframe betöltődik, feliratkozunk az időadatokra, és ha a böngésző engedi, elindítjuk a hangot
  const handleIframeLoad = useCallback(() => {
    const win = iframeRef.current?.contentWindow
    win?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*')
    clearWatchdogs()
    if (!muted && audioUnlockedRef.current !== false) {
      forceUnmuteAndPlay()
    }
    const t1 = window.setTimeout(() => {
      if (!iframeRef.current) return
      const st = ytPlayerStateRef.current
      if (st === -1 || st === 2 || st === 5) {
        sendYtCmd('playVideo')
        if (!muted && audioUnlockedRef.current !== false) {
          forceUnmuteAndPlay()
        }
      }
    }, 3500)
    const t2 = window.setTimeout(() => {
      if (!iframeRef.current) return
      const st = ytPlayerStateRef.current
      if (!muted && audioUnlockedRef.current !== false && st !== 1 && st !== 3) {
        setAutoplayBlocked(true)
      }
    }, 4800)
    watchdogTimersRef.current.push(t1, t2)
  }, [muted, clearWatchdogs, forceUnmuteAndPlay, sendYtCmd])

  // Lejátszási idő követése és drift-korrekció a központi szerveridő alapján
  const displayTitle = useMemo(() => cleanSongTitle(activeTitle), [activeTitle])
  const [time, setTime] = useState(0)
  const lyrics = useLyrics(displayTitle)

  useEffect(() => {
    setWaitingNext(false)
    setAutoplayBlocked(false)
    lastSeekAtRef.current = 0
    ytPlayerStateRef.current = -1
    ytDurationRef.current = 0
    clearWatchdogs()
  }, [activeYtId, reloadNonce, clearWatchdogs])

  useEffect(() => {
    setWaitingNext(false)
  }, [ytId])

  useEffect(() => {
    if (!waitingNext || slotEndMs === undefined) {
      setWaitRemSec(0)
      return
    }
    const tick = () => {
      setWaitRemSec(Math.max(0, Math.ceil((slotEndMs - serverNowMs()) / 1000)))
    }
    tick()
    const id = window.setInterval(tick, 500)
    return () => window.clearInterval(id)
  }, [waitingNext, slotEndMs])

  useEffect(() => {
    if (!activeYtId) return
    const onMsg = (ev: MessageEvent) => {
      if (ev.source !== iframeRef.current?.contentWindow) return
      if (!/^https:\/\/(www\.)?youtube(-nocookie)?\.com$/.test(String(ev.origin))) return
      try {
        const d = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data
        if (d?.event === 'onError') {
          setFailedYtIds(prev => (prev[activeYtId] ? prev : { ...prev, [activeYtId]: true }))
          return
        }

        const st = d?.info?.playerState ?? (d?.event === 'onStateChange' && typeof d?.info === 'number' ? d.info : undefined)
        if (typeof st === 'number') {
          ytPlayerStateRef.current = st
          if (st === 1) setAutoplayBlocked(false)
          if (st === 0 && (slotEndMsRef.current === undefined || serverNowMs() < slotEndMsRef.current - 500)) {
            setWaitingNext(true)
            return
          }
        }

        const dur = d?.info?.duration
        if (typeof dur === 'number' && Number.isFinite(dur) && dur > 1) {
          ytDurationRef.current = dur
        }

        const t = d?.info?.currentTime
        if (typeof t === 'number' && Number.isFinite(t)) {
          setTime(t)
          const syncEval = evaluateLiveSlotSync({
            slotStartMs: isFallback ? undefined : slotStartMsRef.current,
            nowMs: serverNowMs(),
            currentSec: t,
            durationSec: ytDurationRef.current,
            toleranceSec: 6,
            endMarginSec: 1.2,
            seekMarginSec: 4,
            lastSeekAtMs: lastSeekAtRef.current,
            realNowMs: Date.now(),
          })
          if (syncEval.ended) {
            setWaitingNext(true)
            return
          }
          if (ytPlayerStateRef.current === 1 && syncEval.seekToSec !== null) {
            lastSeekAtRef.current = Date.now()
            sendYtCmd('seekTo', [syncEval.seekToSec, true])
          }
        }
      } catch { /* nem JSON */ }
    }
    window.addEventListener('message', onMsg)
    return () => window.removeEventListener('message', onMsg)
  }, [activeYtId, isFallback, sendYtCmd])

  const lyricIdx = currentLyricIndex(lyrics, time)
  const lyricPrev = lyricIdx > 0 ? lyrics[lyricIdx - 1]?.text ?? '' : ''
  const lyricNow = lyricIdx >= 0 ? lyrics[lyricIdx]?.text ?? '' : ''
  const lyricNext = lyrics[lyricIdx + 1]?.text ?? ''
  const lyricDurSec =
    lyricIdx >= 0 && lyrics[lyricIdx + 1]
      ? Math.max(1.2, Math.min(12, lyrics[lyricIdx + 1].t - lyrics[lyricIdx].t))
      : 4

  // Ha a böngésző az első kattintásig visszafogná a hangot, az oldal bárhol történő első érintésére felhangosítjuk
  useEffect(() => {
    if (muted || !playing || waitingNext || holdingForBell) return
    const unlock = () => {
      forceUnmuteAndPlay()
    }
    window.addEventListener('pointerdown', unlock, { once: true })
    window.addEventListener('keydown', unlock, { once: true })
    return () => {
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('keydown', unlock)
    }
  }, [muted, playing, waitingNext, holdingForBell, forceUnmuteAndPlay])

  const togglePlay = () => {
    const next = !playing
    setPlaying(next)
  }

  const toggleMute = () => {
    const next = !muted
    setMuted(next)
    if (activeYtId) {
      if (next) {
        if (useMp3) {
          if (audioRef.current) audioRef.current.muted = true
        } else {
          sendYtCmd('mute')
        }
        setAutoplayBlocked(false)
      } else {
        void enableAudio()
        setPlaying(true)
        setAutoplayBlocked(false)
        if (useMp3) {
          if (audioRef.current) {
            forceUnmuteAndPlay()
          } else {
            setReloadNonce(n => n + 1)
          }
        } else if (iframeRef.current) {
          forceUnmuteAndPlay()
        } else {
          setReloadNonce(n => n + 1)
        }
      }
    }
  }

  const changeVolume = (nextVol: number) => {
    const v = Math.max(0, Math.min(100, nextVol))
    setVolume(v)
    if (v === 0) {
      setMuted(true)
      if (useMp3) {
        if (audioRef.current) audioRef.current.muted = true
      } else if (activeYtId) {
        sendYtCmd('mute')
      }
    } else {
      if (muted) setMuted(false)
      if (useMp3) {
        if (audioRef.current) {
          audioRef.current.muted = false
          setAudioOutputVolume(audioRef.current, v / 100)
          resumeAudioContext()
        }
      } else if (activeYtId) {
        sendYtCmd('unMute')
        sendYtCmd('setVolume', [v])
      }
    }
  }

  const shouldMountPlayer = Boolean(activeYtId) && playing && !holdingForBell && !waitingNext

  // Közvetlen MP3 lejátszás + Web Audio API analyser csatolása (Cloudflare R2)
  useEffect(() => {
    if (!useMp3 || !shouldMountPlayer || !mp3Url || !activeYtId) {
      setAnalyser(null)
      return
    }
    const audio = audioRef.current
    if (!audio) return

    audio.crossOrigin = 'anonymous'
    audio.src = mp3Url
    audio.muted = mutedRef.current || audioUnlockedRef.current === false
    setAnalyser(attachAudioAnalyser(audio))
    setAudioOutputVolume(audio, volumeRef.current / 100)

    const onLoadedMeta = () => {
      const syncEval = evaluateLiveSlotSync({
        slotStartMs: isFallback ? undefined : slotStartMsRef.current,
        nowMs: serverNowMs(),
        currentSec: 0,
        durationSec: audio.duration,
        toleranceSec: 4,
        endMarginSec: 1.5,
        seekMarginSec: 2,
        lastSeekAtMs: 0,
        realNowMs: 0,
      })
      if (syncEval.ended) {
        setWaitingNext(true)
        return
      }
      if (syncEval.initialSec > 0) {
        try {
          audio.currentTime = syncEval.initialSec
        } catch { /* ignore */ }
      }
    }

    const onTimeUpdate = () => {
      setTime(audio.currentTime)
      if (audio.paused) return
      const nowMs = Date.now()
      const syncEval = evaluateLiveSlotSync({
        slotStartMs: isFallback ? undefined : slotStartMsRef.current,
        nowMs: serverNowMs(),
        currentSec: audio.currentTime,
        durationSec: audio.duration,
        toleranceSec: 4,
        endMarginSec: 1.5,
        seekMarginSec: 2,
        lastSeekAtMs: lastSeekAtRef.current,
        realNowMs: nowMs,
      })
      if (syncEval.ended) {
        setWaitingNext(true)
        return
      }
      if (syncEval.seekToSec !== null) {
        lastSeekAtRef.current = nowMs
        try {
          audio.currentTime = syncEval.seekToSec
        } catch { /* ignore */ }
      }
    }

    const onEnded = () => {
      if (slotEndMsRef.current === undefined || serverNowMs() < slotEndMsRef.current - 500) {
        setWaitingNext(true)
      }
    }

    const onError = () => {
      setMp3FailedIds(prev => (prev[activeYtId] ? prev : { ...prev, [activeYtId]: true }))
    }

    audio.addEventListener('loadedmetadata', onLoadedMeta)
    audio.addEventListener('timeupdate', onTimeUpdate)
    audio.addEventListener('ended', onEnded)
    audio.addEventListener('error', onError)

    audio
      .play()
      .then(() => {
        setAutoplayBlocked(false)
        resumeAudioContext()
      })
      .catch(() => {
        if (!mutedRef.current) setAutoplayBlocked(true)
      })

    return () => {
      audio.removeEventListener('loadedmetadata', onLoadedMeta)
      audio.removeEventListener('timeupdate', onTimeUpdate)
      audio.removeEventListener('ended', onEnded)
      audio.removeEventListener('error', onError)
      audio.pause()
    }
  }, [useMp3, shouldMountPlayer, mp3Url, activeYtId, reloadNonce, isFallback])

  // Indítási másodperc és kezdeti némítás: kizárólag váltáskor / újracsatoláskor számolódik újra, hogy ne induljon újra az iframe drift miatt
  const { startSec, embedStartMuted } = useMemo(() => {
    if (!shouldMountPlayer) return { startSec: 0, embedStartMuted: true }
    const syncEval = evaluateLiveSlotSync({
      slotStartMs: isFallback ? undefined : slotStartMsRef.current,
      nowMs: serverNowMs(),
      currentSec: 0,
      durationSec: 0,
      toleranceSec: 6,
      endMarginSec: 1.2,
      seekMarginSec: 4,
      lastSeekAtMs: 0,
      realNowMs: 0,
    })
    return {
      startSec: syncEval.initialSec,
      embedStartMuted: mutedRef.current || audioUnlockedRef.current === false,
    }
  }, [activeYtId, reloadNonce, shouldMountPlayer, isFallback])

  const origin = typeof window !== 'undefined' ? encodeURIComponent(window.location.origin) : ''
  const startParam = startSec > 0 ? `&start=${startSec}` : ''
  const ytSrc = activeYtId
    ? `https://www.youtube.com/embed/${activeYtId}?autoplay=1&mute=${embedStartMuted ? 1 : 0}&controls=1&rel=0&playsinline=1&enablejsapi=1${startParam}&origin=${origin}`
    : undefined

  const thumbUrl = activeYtId ? `https://i.ytimg.com/vi/${activeYtId}/hqdefault.jpg` : undefined
  const active = playing && !muted && !waitingNext && !holdingForBell

  const vipWish = vip && !activeRadioMode
  const showAutoplayUnlock = !muted && shouldMountPlayer && (audioUnlocked === false || autoplayBlocked)

  return (
    <div className={`music-viz ${compact ? 'compact' : ''} ${tv ? 'is-tv' : ''} ${playing && !waitingNext && !holdingForBell ? 'is-playing' : 'is-paused'} ${vipWish ? 'is-vip' : ''}`}>
      {/* Háttérben futó audio motor (MP3 ha elérhető, különben YouTube iframe a visualizer mögött) */}
      <div className="bg-audio-engine" aria-hidden="true">
        {useMp3 && shouldMountPlayer ? (
          <audio
            ref={audioRef}
            crossOrigin="anonymous"
            preload="auto"
            playsInline
            style={{ display: 'none' }}
          />
        ) : ytSrc && shouldMountPlayer ? (
            <iframe
            ref={iframeRef}
            key={`${activeYtId}-${reloadNonce}`}
            src={ytSrc}
            title={displayTitle}
            allow="autoplay; encrypted-media; picture-in-picture"
            referrerPolicy="strict-origin-when-cross-origin"
            onLoad={handleIframeLoad}
            tabIndex={-1}
          />
        ) : null}
      </div>

      <div className="viz-foreground">
        <div className="viz-top">
          {/* Forgó neon bakelit korong + pulzáló hanghullám gyűrűk */}
          <div className="viz-disc-wrap">
            <div className="viz-ring r1" />
            <div className="viz-ring r2" />
            <div className={`viz-disc ${playing && !waitingNext && !holdingForBell ? 'spin' : ''}`}>
              {thumbUrl ? (
                <img src={thumbUrl} alt="" className="viz-thumb" loading="lazy" />
              ) : (
                <span className="viz-note">🎵</span>
              )}
              <span className="viz-hole" />
            </div>
          </div>

          {/* Szám adatai és vezérlőgombok */}
          <div className="viz-meta">
            <div className="viz-status-row">
              <span className="viz-badge">
                <span className="eq" aria-hidden="true"><i /><i /><i /></span>
                {holdingForBell
                  ? '🔔 CSENGŐHANG SZÓL — ZENE UTÁNA INDUL'
                  : waitingNext
                    ? `⏳ Következő szám hamarosan…${waitRemSec > 0 ? ` (${waitRemSec} mp)` : ''}`
                    : playing
                      ? (muted ? 'NÉMÍTVA MEGY A HÁTTÉRBEN' : 'KÖZPONTI ÉLŐ LEJÁTSZÁS')
                      : 'SZÜNETELTETVE (HELYI)'}
              </span>
              {activeRadioMode ? (
                <span className="pill viz-radio-pill">📻 SULIRÁDIÓ • AUTO-DJ</span>
              ) : vipWish ? (
                <span className="pill viz-vip-pill">👑 VIP KÍVÁNSÁG</span>
              ) : (
                <span className="pill">🎵 DIÁKKÍVÁNSÁG</span>
              )}
            </div>
            <h3 key={`t-${activeYtId ?? displayTitle}`} className="viz-title" title={displayTitle}>{displayTitle}</h3>
            <div key={`s-${activeYtId ?? displayTitle}-${activeBy ?? ''}`} className="viz-sub">
              {fallbackTrack ? (
                <span>⚠️ A kért klip beágyazását a YouTube korlátozza — tartalék szüneti zene szól</span>
              ) : activeRadioMode ? (
                activeBy ? (
                  <span>SuliRádió • Diákajánlás: <b>{activeBy}</b> (ha beküldesz egy számot, az szól következőnek!)</span>
                ) : (
                  <span>SuliRádió • Központi szüneti műsor (mindenkinél egyszerre szól)</span>
                )
              ) : activeBy ? (
                <span>Küldi: <b>{activeBy}</b></span>
              ) : (
                <span>Szüneti Zenegép</span>
              )}
            </div>

            {showAutoplayUnlock && (
              <button
                type="button"
                className="viz-unlock-banner"
                onClick={() => {
                  void enableAudio()
                  setMuted(false)
                  setPlaying(true)
                  setAutoplayBlocked(false)
                  forceUnmuteAndPlay()
                }}
              >
                🔊 Hang engedélyezésre vár a böngészőben — kattints ide a hangos lejátszáshoz!
              </button>
            )}

            {!tv && (
              <div className="viz-controls">
                <button type="button" className="viz-btn" onClick={togglePlay}>
                  {playing ? '⏸ Szünet' : '▶ Csatlakozás élőhöz'}
                </button>
                <button
                  type="button"
                  className={`viz-btn ${muted ? 'warn' : 'on'}`}
                  onClick={toggleMute}
                >
                  {muted ? '🔇 Némítva' : '🔊 Hang'}
                </button>
                <label className="viz-vol" title="Hangerő szabályzó">
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={muted ? 0 : volume}
                    onChange={e => changeVolume(Number(e.target.value))}
                  />
                  <span>{muted ? 0 : volume}%</span>
                </label>
                {activeYtId && (
                  <button
                    type="button"
                    className="viz-btn"
                    onClick={() => {
                      void enableAudio()
                      setMuted(false)
                      setPlaying(true)
                      setWaitingNext(false)
                      setAutoplayBlocked(false)
                      setReloadNonce(n => n + 1)
                    }}
                    title="Ha a böngésző letiltotta az automatikus hangot, kattints ide a hangos újraindításhoz"
                  >
                    🔄 Szinkron / Hang
                  </button>
                )}
                {onClose && (
                  <button type="button" className="viz-btn" onClick={onClose}>
                    ⏹ Bezárás
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Időzített dalszöveg (csak ha elérhető) */}
        {lyrics.length > 0 && !waitingNext && !holdingForBell && (
          <div className="viz-lyrics" aria-live="polite">
            {lyricPrev && <p key={`p-${lyricIdx}`} className="prev">{lyricPrev}</p>}
            <p
              key={`n-${lyricIdx}`}
              className="now"
              style={{ '--ldur': `${lyricDurSec.toFixed(2)}s` } as CSSProperties}
            >
              {(lyricNow || '♪')
                .split(/\s+/)
                .filter(Boolean)
                .map((word, wi) => (
                  <Fragment key={wi}>
                    {wi > 0 ? ' ' : ''}
                    <span className="lword" style={{ '--wi': wi } as CSSProperties}>
                      {word}
                    </span>
                  </Fragment>
                ))}
            </p>
            {lyricNext && <p key={`x-${lyricIdx}`} className="next">{lyricNext}</p>}
            <span
              key={`bar-${lyricIdx}`}
              className="viz-lyric-bar"
              style={{ '--ldur': `${lyricDurSec.toFixed(2)}s` } as CSSProperties}
              aria-hidden="true"
            />
          </div>
        )}

        {/* Canvas Visualizer (csak MP3-as daloknál, élő hangra; YouTube-nál csak a forgó lemezkép látszik) */}
        {useMp3 && (
          <MusicCanvasVisualizer
            trackKey={activeYtId || displayTitle}
            state={active ? 'live' : playing && !waitingNext && !holdingForBell ? 'soft' : 'idle'}
            vip={vipWish}
            compact={compact}
            tv={tv}
            analyser={active ? analyser : null}
          />
        )}

        {/* Következő 3 szám előnézet (csak sima nézetben; TV-n a Zenegép kártya mutatja) */}
        {!tv && upcoming && upcoming.length > 0 && (
          <div className="viz-upnext" aria-label="Következő számok">
            <span className="viz-upnext-head">⏭️ Következő számok</span>
            <ol className="viz-upnext-list">
              {upcoming.slice(0, 3).map((slot, idx) => {
                const upTitle = cleanSongTitle(slot.track.title)
                const srcLabel =
                  slot.kind === 'wish'
                    ? slot.track.vip
                      ? `👑 VIP${slot.track.by ? ` • ${slot.track.by}` : ''}`
                      : `🎵 ${slot.track.by || 'Kívánság'}`
                    : slot.track.by
                      ? `📻 ${slot.track.by}`
                      : '📻 SuliRádió'
                return (
                  <li key={`${slot.track.id}-${slot.start}-${idx}`} className={`viz-upnext-item${slot.track.vip ? ' vip' : ''}`}>
                    <span className="viz-upnext-idx">{idx + 1}.</span>
                    <span className="viz-upnext-title" title={upTitle}>{upTitle}</span>
                    <small className="viz-upnext-src">{srcLabel}</small>
                  </li>
                )
              })}
            </ol>
          </div>
        )}
      </div>
    </div>
  )
})

/**
 * Szünetben szóló központi zenelejátszó:
 * Szerveridőhöz szinkronizált idővonalon játssza le a diák-kívánságokat és a SuliRádiót,
 * így minden kijelzőn és telefonon ugyanaz a dal, ugyanannál a másodpercnél szól.
 */
export default memo(function BreakVideo({
  sync,
  tv = false,
  soundOn: _soundOn,
  userMuted = false,
  audioUnlocked,
  waitForBell = false,
  schoolId,
  day,
  isDj = false,
  djNow: _djNow,
  djName,
}: {
  sync: MusicSyncResult
  tv?: boolean
  soundOn?: boolean
  userMuted?: boolean
  audioUnlocked?: boolean
  waitForBell?: boolean
  schoolId?: string
  day?: string
  isDj?: boolean
  djNow?: DjNowOverride | null
  djName?: string
}) {
  const { notifyAllClients } = useAdminBroadcaster()
  const [djBusy, setDjBusy] = useState(false)
  const [djSwapOpen, setDjSwapOpen] = useState(false)
  const [djUrl, setDjUrl] = useState('')
  const [djTitle, setDjTitle] = useState('')
  const [djMsg, setDjMsg] = useState('')

  if (!sync.current) return null
  const { kind, track } = sync.current
  const radioMode = kind !== 'wish'
  const showDjControls = Boolean(isDj && !tv && schoolId && day)

  const triggerRefresh = () => {
    notifyAllClients()
    window.dispatchEvent(new Event('sulibell:refresh'))
  }

  const handleSkipNext = async () => {
    if (!schoolId || !day || !sync.upcoming[0] || djBusy) return
    const nextSlot = sync.upcoming[0]
    setDjBusy(true)
    setDjMsg('')
    try {
      const consumeId =
        sync.current?.kind === 'wish' && sync.current.windowKey !== 'dj-live'
          ? sync.current.wishId
          : undefined
      const res = await callDjMusicAction(schoolId, 'play_now', {
        day,
        title: cleanSongTitle(nextSlot.track.title),
        yt_id: nextSlot.track.ytId,
        by: nextSlot.track.by || djName || 'SuliDJ',
        dur: nextSlot.track.dur ?? 240,
        ...(consumeId ? { consume_wish_id: consumeId } : {}),
      })
      if (!res.ok) {
        setDjMsg(`Hiba: ${res.error || 'sikertelen ugrás'}`)
        return
      }
      setDjMsg(`▶ Következő indítva: ${cleanSongTitle(nextSlot.track.title)}`)
      triggerRefresh()
    } finally {
      setDjBusy(false)
    }
  }

  const handleClearLive = async () => {
    if (!schoolId || !day || djBusy) return
    setDjBusy(true)
    setDjMsg('')
    try {
      const res = await callDjMusicAction(schoolId, 'clear_now', { day })
      if (!res.ok) {
        setDjMsg(`Hiba: ${res.error || 'sikertelen visszaállítás'}`)
        return
      }
      setDjMsg('⏹️ Visszaállítva az automatikus műsorrendre.')
      triggerRefresh()
    } finally {
      setDjBusy(false)
    }
  }

  const handleSwapSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!schoolId || !day || djBusy) return
    const ytId = parseYouTubeId(djUrl.trim())
    if (!ytId) {
      setDjMsg('Adj meg egy érvényes YouTube-linket!')
      return
    }
    setDjBusy(true)
    setDjMsg('')
    try {
      let cleanTitle = cleanSongTitle(djTitle.trim()).slice(0, 100)
      if (!cleanTitle) {
        const fetched = await fetchYouTubeTitle(ytId)
        if (fetched.ok && fetched.title) {
          cleanTitle = cleanSongTitle(fetched.title).slice(0, 100)
        } else {
          setDjMsg(fetched.error ? `${fetched.error} Írd be a címet kézzel!` : 'Írd be a szám címét kézzel!')
          return
        }
      }
      const consumeId =
        sync.current?.kind === 'wish' && sync.current.windowKey !== 'dj-live'
          ? sync.current.wishId
          : undefined
      const res = await callDjMusicAction(schoolId, 'play_now', {
        day,
        title: cleanTitle,
        yt_id: ytId,
        by: djName || 'SuliDJ',
        dur: 240,
        ...(consumeId ? { consume_wish_id: consumeId } : {}),
      })
      if (!res.ok) {
        setDjMsg(`Hiba: ${res.error || 'sikertelen zeneváltás'}`)
        return
      }
      setDjUrl('')
      setDjTitle('')
      setDjSwapOpen(false)
      setDjMsg(`🎧 Most ez szól: ${cleanTitle}`)
      triggerRefresh()
    } finally {
      setDjBusy(false)
    }
  }

  return (
    <section className="panel full vid music-panel">
      <MusicVisualizer
        title={track.title}
        by={track.by}
        ytId={track.ytId}
        vip={Boolean(track.vip)}
        radioMode={radioMode}
        initialMuted={userMuted}
        audioUnlocked={audioUnlocked}
        tv={tv}
        waitForBell={waitForBell}
        slotStartMs={sync.slotStartMs}
        slotEndMs={sync.slotEndMs}
        upcoming={sync.upcoming}
      />

      {showDjControls && (
        <div className="dj-bar" aria-label="SuliDJ élő zenevezérlés">
          <div className="dj-bar-row">
            <span className="dj-badge">🎧 SuliDJ Élő pult</span>
            {sync.isDjLive && (
              <span className="dj-live-pill">🔴 Élő DJ szám szól</span>
            )}
            <div className="dj-actions">
              {sync.upcoming[0] && (
                <button
                  type="button"
                  className="dj-btn"
                  disabled={djBusy}
                  onClick={handleSkipNext}
                  title={`Azonnali ugrás erre: ${cleanSongTitle(sync.upcoming[0].track.title)}`}
                >
                  ⏭️ Következő szám
                </button>
              )}
              <button
                type="button"
                className={`dj-btn${djSwapOpen ? ' on' : ''}`}
                disabled={djBusy}
                onClick={() => { setDjSwapOpen(v => !v); setDjMsg('') }}
              >
                {djSwapOpen ? '✕ Bezárás' : '✏️ Aktuális szám cseréje'}
              </button>
              {sync.isDjLive && (
                <button
                  type="button"
                  className="dj-btn warn"
                  disabled={djBusy}
                  onClick={handleClearLive}
                >
                  ⏹️ Vissza az auto sorra
                </button>
              )}
            </div>
          </div>

          {djSwapOpen && (
            <form className="dj-inline-form" onSubmit={handleSwapSubmit}>
              <input
                type="url"
                placeholder="YouTube-link (watch, youtu.be, shorts) *"
                value={djUrl}
                onChange={e => setDjUrl(e.target.value)}
                required
                disabled={djBusy}
              />
              <input
                type="text"
                placeholder="Szám címe (üresen hagyva lekéri)"
                value={djTitle}
                onChange={e => setDjTitle(e.target.value)}
                maxLength={100}
                disabled={djBusy}
              />
              <button type="submit" className="dj-btn primary" disabled={djBusy}>
                {djBusy ? '⏳…' : '▶ Most szóljon!'}
              </button>
            </form>
          )}

          {djMsg && <small className="dj-status">{djMsg}</small>}
        </div>
      )}
    </section>
  )
})
