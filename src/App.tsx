import { Fragment, Suspense, lazy, memo, useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { audioReady, enableAudio, isBellRinging, preload, ring, subscribeBellRinging, type BellKind, type BellSoundStyle } from './lib/sound'
import { useSupporters, useVip, type VipPrefs } from './lib/vip'
import { SupporterTicker, type VipModalTab } from './SupporterTicker'
import { applyHolidayDom, isAfterDec5, useAdvent, WINTER_BREAK_DATE, type HolidayThemeMode } from './lib/advent'
import { AdventWreathIcon, ChristmasStockingSvg, SantaHatSvg, WinterBreakStrip, type AdventModalTab } from './AdventIcons'
import NotifyButton from './Notify'
import Fx, { BellFlash, Celebrate, FinalCount } from './Fx'
import { PollCard, usePoll } from './Poll'
import Jukebox, { useJukebox, type SongWish } from './Jukebox'
import Daily from './Daily'

const BreakVideo = lazy(() => import('./BreakVideo'))
const FeedbackPanel = lazy(() => import('./FeedbackPanel'))

import { formatMyLesson, useMySchedule, type MyLessonEntry } from './lib/mySchedule'
import { VibeOverlay, VibePanel, useVibe } from './Vibe'
const RestMode = lazy(() => import('./Rest'))
const Ask = lazy(() => import('./Ask'))
const Arena = lazy(() => import('./Arena'))
const GamesPage = lazy(() => import('./pages/GamesPage'))
const MediaPage = lazy(() => import('./pages/MediaPage'))
const VipModal = lazy(() => import('./VipModal'))
const QuickAdminModal = lazy(() => import('./QuickAdminModal'))
const AdventModal = lazy(() => import('./AdventModal'))
const MyScheduleModal = lazy(() => import('./MySchedule'))
const NewYearEffect = lazy(() => import('./NewYearEffect'))
const FlyingSleighTop = lazy(() => import('./ChristmasDecor').then(m => ({ default: m.FlyingSleighTop })))
const PeekingSantaBg = lazy(() => import('./ChristmasDecor').then(m => ({ default: m.PeekingSantaBg })))

type AppTab = 'home' | 'schedule' | 'games' | 'media'
type LayoutMode = 'classic' | 'tabbed'
const LAYOUT_KEY = 'sulibell_layout_v1'
const TAB_PATH: Record<AppTab, string> = {
  home: '/',
  schedule: '/orarend',
  games: '/jatek',
  media: '/zene',
}
function tabFromPath(pathname: string): AppTab {
  if (pathname.startsWith('/orarend')) return 'schedule'
  if (pathname === '/jatek' || pathname.startsWith('/jatek/')) return 'games'
  if (pathname.startsWith('/zene')) return 'media'
  return 'home'
}
function loadLayoutMode(pathname: string): LayoutMode {
  if (tabFromPath(pathname) !== 'home') return 'tabbed'
  try {
    return localStorage.getItem(LAYOUT_KEY) === 'tabbed' ? 'tabbed' : 'classic'
  } catch {
    return 'classic'
  }
}
import { isMaintAnnouncement, isMaintExpired, useMaintenance } from './lib/maintenance'
import { useAutoUpdate } from './lib/useAutoUpdate'
import { isPartnersAnnouncement, parsePartnersFromAnnouncements } from './lib/partners'
import { isKofiAnnouncement, parseKofiFromAnnouncements, formatDonationAmount } from './lib/kofi'
import { trackPageVisit, useOnlinePresence } from './lib/visits'
import { isBannedWordsAnnouncement, parseBannedWordsFromAnnouncements } from './lib/moderation'
import { isDjNowAnnouncement, isRadioAnnouncement, parseCustomRadioFromAnnouncements, parseDjNowFromAnnouncements, type DjNowOverride, type RadioTrack } from './lib/radio'
import { buildMusicWindows, MUSIC_AFTER_END, MUSIC_MORNING_START, type MusicWindow } from './lib/musicSync'
import { useMusicSync } from './lib/useMusicSync'
import { useChampions } from './lib/useChampions'
import { FOCUS_PROFILE_EVENT, focusPlayerProfile, usePlayerProfile } from './lib/usePlayerProfile'
import { isBetaAnnouncement, isBetaFeatureEnabled, parseBetaLiveIds, setActiveBetaContext } from './lib/betaFeatures'
import { DEFAULT_TV_DISPLAY, isTvDisplayAnnouncement, parseTvDisplayFromAnnouncements, resolveTvDisplayAppearance, type TvDisplayConfig } from './lib/tvDisplay'
import { isExtrasAnnouncement } from './lib/extras'
import { isAppConfigAnnouncement } from './lib/appConfig'
import { subscribeBackgroundSecondTick } from './lib/tabTimer'
import { isPageCovered, PAGE_COVER_EVENT, useAnimatedGameFocus, useGameFocusActive } from './lib/gameFocus'
import { OPEN_QUICK_ADMIN_EVENT } from './lib/accountSync'
import { PlayerProfileCard } from './PlayerProfileCard'
import { DISCORD_INVITE_URL, fetchDiscordSync, type DiscordAnnouncementItem } from './lib/discord'
import { isFestiveVibeSeason } from './lib/vibeSeason'
import { TvMarquee, TvVerticalMarquee } from './TvMarquee'
import { flattenTickerText, pickActiveTvNote } from './lib/tvTicker'
import { mergeSiteAndDiscordAnnouncements, type AnnouncementNote } from './lib/announcements'
import { updateSandbox, useSandbox, type SandboxConfig } from './lib/sandbox'
import { useSchool } from './lib/useSchool'
import { serverNowMs, startServerTimeSync, subscribeServerTime } from './lib/serverTime'
import { resolveEventStyle } from './lib/kinds'
import { APP_NAME, resolveBrandLogoUrl } from './lib/brand'
import { computeState, fmtCount, fmtHM, addDays, instantOf, isLessonCancelled, nextSchoolDay, scheduleFor, schoolDaysBetween, toSec, weekdayOf, zoned, type BellState, type Lesson } from './lib/engine'

const pad = (n: number) => String(n).padStart(2, '0')
const hms = (s: number) => `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`
const fmtRoom = (r: string) => (/^\d+$/.test(r.trim()) ? `${r.trim()}. terem` : r.trim())
/** Saját órarend: ha a látogató az adott napra kitöltött legalább egy órát, a kitöltetlen órák nem látszanak (és nem számolnak). */
const onlyMyLessons = <T extends { position: number }>(lessons: T[], weekday: number, get?: (weekday: number, pos?: number) => MyLessonEntry | undefined): T[] => {
  if (!get) return lessons
  const mine = lessons.filter(l => get(weekday, l.position))
  return mine.length ? mine : lessons
}
const TITLE: Record<BellState['phase'], string> = { closed: '', before: 'Tanítás előtt', lesson: '', break: 'Szünet', after: 'Vége a tanításnak' }
const CHIP: Record<string, string> = { past: 'vége', now: 'most', upnext: 'következő', cancelled: 'elmarad' }

/** Neon számjegyek: világító, egyenletes szélességű számok, váltáskor finom beúszással. */
const huFmtCache = new Map<string, Intl.DateTimeFormat>()
function formatHuDate(d: string, o: Intl.DateTimeFormatOptions): string {
  const key = JSON.stringify(o)
  let fmt = huFmtCache.get(key)
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('hu-HU', { timeZone: 'UTC', ...o })
    huFmtCache.set(key, fmt)
  }
  return fmt.format(new Date(d + 'T12:00:00Z'))
}

const Digits = memo(function Digits({ text }: { text: string }) {
  return <span className="digits neon" role="img" aria-label={text}>
    {text.split('').map((c, i) => c === ':' ? <i key={i} className="dg-sep">:</i> : <span key={`${i}${c}`} className="dg">{c}</span>)}</span>
})

/** A fejléc-óra színköre: cián → lila → pink → borostyán → zöld → cián. */
const CLOCK_HUES = [[45, 226, 255], [138, 92, 255], [255, 63, 184], [255, 176, 46], [57, 255, 122], [45, 226, 255]]

/** Központi óra: a színe másodpercenként 8 apró lépésben vált, nem minden képkockán (a szem nem lát különbséget, a gép igen). */
const HeaderClock = memo(function HeaderClock({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let step = 0
    const t = window.setInterval(() => {
      const d = ref.current?.firstElementChild as HTMLElement | null
      const ds = document.documentElement.dataset
      if (!d || document.hidden || ds.gameFocusSize === 'large') return
      if (ds.potato === '1' || ds.perf === 'lite') { d.style.removeProperty('--dc'); return } // gyenge gépen állandó cián
      step = (step + 1) % 96 // egy teljes kör: 96 × 125 ms = 12 mp
      const p = (step / 96) * 5
      const i = Math.floor(p), k = p - i, a = CLOCK_HUES[i], b = CLOCK_HUES[i + 1]
      d.style.setProperty('--dc', `rgb(${a.map((v, j) => Math.round(v + (b[j] - v) * k)).join(' ')})`)
    }, 125)
    return () => window.clearInterval(t)
  }, [])
  return <div className="timebox" ref={ref}><Digits text={text} /></div>
})

/** Másodperc-határra igazított időzítéssel számolja újra az állapotot az időzóna szerint (minimális CPU-ébredéssel). */
function useBell(tv: boolean, getMyEntry?: (weekday: number, pos?: number) => MyLessonEntry | undefined, sb?: SandboxConfig | null, _potato?: boolean) {
  const { data, offline } = useSchool()
  const [nowSec, setNowSec] = useState(() => Math.floor(serverNowMs() / 1000))
  const syncNowRef = useRef<() => void>(() => {})
  /** Nagy játékablak mögött eddig a másodpercig nincs mit frissíteni (a következő csengetésig, de legfeljebb fél percig). */
  const holdUntilRef = useRef(0)
  useEffect(() => {
    startServerTimeSync()
    let lastSec = Math.floor(serverNowMs() / 1000)
    let timer = 0
    const syncNow = () => {
      const s = Math.floor(serverNowMs() / 1000)
      if (s === lastSec) return
      if (s > lastSec && s < holdUntilRef.current && !document.hidden && isPageCovered()) return
      lastSec = s
      setNowSec(s)
    }
    syncNowRef.current = syncNow
    const arm = () => {
      window.clearTimeout(timer)
      if (document.hidden) return
      const msInSec = ((serverNowMs() % 1000) + 1000) % 1000
      const delay = 1000 - msInSec + 18
      timer = window.setTimeout(() => {
        syncNow()
        arm()
      }, delay)
    }
    const onWake = () => {
      if (document.hidden) {
        window.clearTimeout(timer)
        return
      }
      syncNow()
      arm()
    }
    const unsubTime = subscribeServerTime(syncNow)
    arm()
    document.addEventListener('visibilitychange', onWake)
    document.addEventListener('resume', onWake)
    window.addEventListener('focus', onWake)
    window.addEventListener('pageshow', onWake)
    window.addEventListener(PAGE_COVER_EVENT, syncNow)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener(PAGE_COVER_EVENT, syncNow)
      unsubTime()
      document.removeEventListener('visibilitychange', onWake)
      document.removeEventListener('resume', onWake)
      window.removeEventListener('focus', onWake)
      window.removeEventListener('pageshow', onWake)
    }
  }, [])
  const now = new Date(nowSec * 1000)
  const rawZ = data ? zoned(now, data.settings.timezone) : null
  const simDate = sb?.simDate && /^\d{4}-\d{2}-\d{2}$/.test(sb.simDate) ? sb.simDate : null
  const dayDate = simDate ?? rawZ?.date ?? ''
  const dayWeekday = simDate ? weekdayOf(simDate) : (rawZ?.weekday ?? 1)
  const dayPrep = useMemo(() => {
    if (!data || !dayDate) return null
    const ov = Object.fromEntries((data.schedule_dates ?? []).map((x: any) => [x.day, x.schedule_id])) as Record<string, string>
    const baseSchedule = scheduleFor(dayDate, data.schedules, ov)
    const allLessons: Lesson[] = onlyMyLessons([...(baseSchedule?.lessons ?? [])].sort((a, b) => a.position - b.position), dayWeekday, tv ? undefined : getMyEntry)
    const schedule = baseSchedule ? { ...baseSchedule, lessons: allLessons } : baseSchedule
    const maxPos = allLessons.length ? Math.max(...allLessons.map(l => l.position)) : 0
    const baseChanges = ((data.changes ?? []) as any[]).filter(c => c.day === dayDate)
    const dayChanges = sb ? [...baseChanges, ...sb.extraChanges.map(c => ({ ...c, day: dayDate }))] : baseChanges
    const cancelledIds = new Set<string>()
    for (const l of allLessons) {
      const myEntry = !tv ? getMyEntry?.(dayWeekday, l.position) : undefined
      const isMyFree = !!formatMyLesson(l, myEntry).isFree
      if (isLessonCancelled(l, dayChanges, isMyFree, maxPos)) {
        cancelledIds.add(l.id)
      }
    }
    const activeLessons = allLessons.filter(l => !cancelledIds.has(l.id))
    const cancelledLessons = allLessons.filter(l => cancelledIds.has(l.id))
    let closed = sb?.simClosedReason ?? data.closed.find((c: any) => c.day === dayDate)?.reason
    if (!closed && allLessons.length > 0 && activeLessons.length === 0) {
      closed = 'Minden mai óra elmarad.'
    }
    const effData = sb ? {
      ...data,
      changes: dayChanges,
      menus: sb.testMenu.trim() ? [{ id: 'sb-m', day: dayDate, text: sb.testMenu.trim() }, ...(data.menus ?? []).filter((m: any) => m.day !== dayDate)] : data.menus,
      announcements: sb.testAnnouncement.trim() ? [{ id: 'sb-a', text: sb.testAnnouncement.trim(), active_until: null, created_at: new Date().toISOString() }, ...(data.announcements ?? [])] : data.announcements,
      settings: {
        ...data.settings,
        alert_active: sb.alertActive ? true : data.settings.alert_active,
        alert_text: sb.alertActive ? sb.alertText : data.settings.alert_text,
      },
    } : data
    const byPos = (x: any[]) => [...x].sort((p: any, q: any) => p.position - q.position)
    const monday = addDays(dayDate, 1 - dayWeekday)
    const week = [0, 1, 2, 3, 4, 5, 6].map(i => {
      const date = addDays(monday, i), sch = scheduleFor(date, effData.schedules, ov), ls = sch ? byPos(sch.lessons) : []
      const off = (effData.closed as { day: string; reason: string }[]).find(c => c.day === date)?.reason
      return { date, i, dim: !!off || !ls.length, info: off ?? '' }
    }).filter(w => w.i < 5 || !w.dim)
    const upcoming = (effData.closed as { day: string; reason: string }[]).filter(c => c.day > dayDate).sort((x, y) => x.day.localeCompare(y.day)).slice(0, 4)
    parseBannedWordsFromAnnouncements(effData.announcements)
    const partners = parsePartnersFromAnnouncements(effData.announcements)
    const kofi = parseKofiFromAnnouncements(effData.announcements)
    const customRadio = parseCustomRadioFromAnnouncements(effData.announcements)
    const djNow = parseDjNowFromAnnouncements(effData.announcements)
    const betaLiveIds = parseBetaLiveIds(effData.announcements)
    const tvDisplay = parseTvDisplayFromAnnouncements(effData.announcements)
    const centralAllLessons = [...(baseSchedule?.lessons ?? [])].sort((a, b) => a.position - b.position)
    const maxPosAll = centralAllLessons.length ? Math.max(...centralAllLessons.map(l => l.position)) : 0
    const centralActiveLessons = centralAllLessons.filter(l => !isLessonCancelled(l, dayChanges, false, maxPosAll))
    const musicWindows = closed ? [] : buildMusicWindows(centralActiveLessons)
    return { effData, ov, schedule, activeLessons, cancelledLessons, cancelledIds, closed, week, upcoming, partners, kofi, customRadio, djNow, betaLiveIds, tvDisplay, musicWindows }
  }, [data, dayDate, dayWeekday, tv, getMyEntry, sb])

  const wantBgTick = !tv && isBetaFeatureEnabled('live-tab-timer', {
    sandbox: !!sb,
    sandboxOverrides: sb?.betaOverrides,
    liveIds: dayPrep?.betaLiveIds ?? new Set<string>(),
  })
  useEffect(() => {
    if (!wantBgTick) return
    return subscribeBackgroundSecondTick(() => {
      if (document.hidden) syncNowRef.current()
    })
  }, [wantBgTick])

  return useMemo(() => {
    const now = new Date(nowSec * 1000)
    if (!data || !dayPrep || !rawZ) return { data, offline, cancelledIds: new Set<string>(), betaLiveIds: new Set<string>(), tvDisplay: DEFAULT_TV_DISPLAY, musicWindows: [] as MusicWindow[] }

    const z = {
      ...(rawZ as NonNullable<typeof rawZ>),
      ...(simDate ? { date: simDate, weekday: dayWeekday } : {}),
      ...(sb && sb.simSecs !== null ? { secs: sb.simSecs } : {}),
    }
    const st = computeState(z.secs, dayPrep.activeLessons, dayPrep.closed, !dayPrep.schedule, dayPrep.cancelledLessons)
    holdUntilRef.current = nowSec + Math.min(30, st.remaining > 0 ? Math.ceil(st.remaining) : 30)
    return {
      data: dayPrep.effData,
      offline,
      z,
      schedule: dayPrep.schedule,
      state: st,
      now,
      cancelledIds: dayPrep.cancelledIds,
      ovMap: dayPrep.ov,
      week: dayPrep.week,
      upcoming: dayPrep.upcoming,
      partners: dayPrep.partners,
      kofi: dayPrep.kofi,
      customRadio: dayPrep.customRadio,
      djNow: dayPrep.djNow,
      betaLiveIds: dayPrep.betaLiveIds,
      tvDisplay: dayPrep.tvDisplay,
      musicWindows: dayPrep.musicWindows,
    }
  }, [nowSec, data, offline, dayPrep, rawZ, sb])
}

/** Számlap: 60 osztás, az ív az aktuális óra/szünet előrehaladása, közepén a visszaszámláló. */
const Ring = memo(function Ring({ s, my, lastMin, christmas }: { s: BellState; my?: MyLessonEntry; lastMin?: boolean; christmas?: boolean }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const R = 86, C = 2 * Math.PI * R
  const live = s.phase === 'lesson' || s.phase === 'break' || s.phase === 'before'
  const custom = s.phase === 'lesson' ? formatMyLesson(s.current, my) : null
  const title = s.phase === 'lesson' ? (custom?.title || s.current!.label) : (s.reason || TITLE[s.phase])
  // Az ív másodpercenként egy hajszálnyit lép; csak nagy ugrásnál (csengetéskor) csúszik át animálva,
  // különben a böngésző az árnyékos kört minden képkockán újrarajzolná.
  const prevProgress = useRef(s.progress)
  const sweep = Math.abs(s.progress - prevProgress.current) > 0.02
  useEffect(() => { prevProgress.current = s.progress }, [s.progress])
  return <div className={`ring ${s.phase}${lastMin ? ' vip-last-min' : ''}`}>
    {/* A forgó osztásgyűrű külön rétegen, pontosan a számlap alatt: így a videokártya forgatja, nem kell képkockánként újrarajzolni az egészet. */}
    <svg className="ring-ticks" viewBox="0 0 200 200" aria-hidden="true">
      <defs>
        <linearGradient id={`ledg${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ff3fb8" /><stop offset="28%" stopColor="#ffb02e" />
          <stop offset="55%" stopColor="#39ff7a" /><stop offset="80%" stopColor="#2de2ff" />
          <stop offset="100%" stopColor="#8a5cff" />
        </linearGradient>
      </defs>
      <circle className="ticks" cx="100" cy="100" r="96" stroke={`url(#ledg${uid})`} />
    </svg>
    <svg className="ring-dial" viewBox="0 0 200 200" aria-hidden="true">
      <defs>
        <pattern id={`candycane${uid}`} width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(42)">
          <rect width="7" height="14" fill="#e63946" />
          <rect x="7" width="7" height="14" fill="#f8fafc" />
        </pattern>
      </defs>
      <circle className="track" cx="100" cy="100" r={R} />
      {live && <circle className={sweep ? 'arc sweep' : 'arc'} cx="100" cy="100" r={R} strokeDasharray={C} strokeDashoffset={C * (1 - s.progress)} style={christmas ? { stroke: `url(#candycane${uid})` } : undefined} />}
    </svg>
    <span key={`${s.phase}-${s.current?.id ?? s.next?.id}`} className="bell-fx" aria-hidden="true" />
    <div className="inner">
      <div className="title">{title}</div>
      {custom && (custom.sub || custom.room) && (
        <div className="ring-my">
          {custom.sub && <span>{custom.sub}</span>}
          {custom.room && <b>📍 {fmtRoom(custom.room)}</b>}
        </div>
      )}
      {live && <>
        <div key={`${s.phase}-${s.current?.id ?? s.next?.id}`} className={`count flash ${s.soon ? 'soon' : ''} ${s.remaining >= 3600 ? 'long' : ''}`}><Digits text={fmtCount(s.remaining)} /></div>
        <div className="sub">{s.soon ? 'Hamarosan csengetés' : s.phase === 'before' ? 'az első csengetésig' : 'a csengetésig'}</div>
        {s.phase !== 'before' && <div className="pct">{Math.round(s.progress * 100)}%</div>}
      </>}
    </div>
  </div>
})

const Next = memo(function Next({ s, secs, my }: { s: BellState; secs: number; my?: MyLessonEntry }) {
  if (!s.next) return null
  const m = Math.ceil((toSec(s.next.start_time) - secs) / 60)
  const custom = formatMyLesson(s.next, my)
  return <div className="next"><span>Következő</span><b>{custom.title}</b>
    {custom.sub && <span className="my-sub">({custom.sub})</span>}
    {custom.room && <span className="room-pill">📍 {fmtRoom(custom.room)}</span>}
    <span>{fmtHM(s.next.start_time)}{m > 0 && m < 120 ? `, ${m} perc múlva` : ''}</span></div>
})

/** Zárva (hétvége, ünnep) vagy tanítás után: mikor kezdődik legközelebb a tanítás. */
const NextDay = memo(function NextDay({ label, time, until }: { label: string; time: string; until: number }) {
  const d = Math.floor(until / 86400), h = Math.floor((until % 86400) / 3600), m = Math.floor((until % 3600) / 60)
  const left = [d ? `${d} nap` : '', h ? `${h} óra` : '', `${m} perc`].filter(Boolean).join(' ')
  return <div className="next nextday"><span>Legközelebb</span><b>{label}, {time}</b><span>még {left}</span></div>
})

/** QR-kód az oldal címéről (a TV-n a telefonos megnyitáshoz); csak TV-módban tölti be dinamikusan a generátort. */
function useQr(text: string, on: boolean) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    if (!on) return
    let alive = true
    import('qrcode')
      .then(m => m.default.toDataURL(text, { margin: 1, width: 360 }))
      .then(url => { if (alive) setSrc(url) })
      .catch(() => { if (alive) setSrc('') })
    return () => { alive = false }
  }, [text, on])
  return on ? src : ''
}

/** WMO időjárási kód → ikon és magyar leírás */
const WX = (c: number, night?: boolean): [string, string] => c === 0 ? [night ? '🌙' : '☀️', 'Derült'] : c <= 2 ? [night ? '🌙' : '🌤️', 'Részben felhős'] : c === 3 ? ['☁️', 'Borult'] : c <= 48 ? ['🌫️', 'Ködös']
  : c <= 57 ? ['🌦️', 'Szitálás'] : c <= 67 ? ['🌧️', 'Eső'] : c <= 77 ? ['❄️', 'Havazás'] : c <= 82 ? ['🌦️', 'Zápor'] : c <= 86 ? ['🌨️', 'Hózápor'] : ['⛈️', 'Zivatar']

/** Aktuális időjárás az Open-Meteo-ból (30 percenként frissül; offline esetén az utolsó adat marad). */
function useWeather(lat: number | null, lon: number | null, tz: string | undefined, on: boolean) {
  const [w, setW] = useState<any>(() => { try { return JSON.parse(localStorage.getItem('csengeto-weather') ?? 'null') } catch { return null } })
  useEffect(() => {
    if (!on || lat == null || lon == null || !tz) return
    let alive = true
    const load = async () => {
      try {
        const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=${encodeURIComponent(tz)}&forecast_days=1`)
        if (!r.ok || !alive) return
        const j = await r.json()
        const v = { t: Math.round(j.current.temperature_2m), c: j.current.weather_code, min: Math.round(j.daily.temperature_2m_min[0]), max: Math.round(j.daily.temperature_2m_max[0]), p: j.daily.precipitation_probability_max[0] ?? 0, lat, lon }
        localStorage.setItem('csengeto-weather', JSON.stringify(v)); if (alive) setW(v)
      } catch { /* nincs net: marad a legutóbbi adat */ }
    }
    load(); const t = setInterval(load, 30 * 60_000)
    return () => { alive = false; clearInterval(t) }
  }, [lat, lon, tz, on])
  return on && w && w.lat === lat && w.lon === lon ? w : null
}

/** A tanítási nap sávja: az órák és szünetek arányosan, a pillanatnyi időt jelző vonallal. */
const DayStrip = memo(function DayStrip({ L, secs, phase, cancelledIds }: { L: any[]; secs: number; phase: BellState['phase']; cancelledIds?: Set<string> }) {
  const a = toSec(L[0].start_time), b = toSec(L[L.length - 1].end_time), span = b - a
  const live = phase === 'lesson' || phase === 'break'
  return <div className="strip">
    <div className="bar">
      {L.map((l, i) => {
        const s0 = toSec(l.start_time), e0 = toSec(l.end_time)
        const isCanc = cancelledIds?.has(l.id)
        const cls = isCanc ? 'cancelled' : secs >= e0 ? 'past' : secs >= s0 ? 'on' : ''
        return <i key={l.id} className={`seg ${cls}`}
          style={{ left: `${((s0 - a) / span) * 100}%`, width: `${((e0 - s0) / span) * 100}%` }}>{i + 1}</i>
      })}
      {live && <span className="mark" style={{ left: `${Math.min(1, Math.max(0, (secs - a) / span)) * 100}%` }} />}
    </div>
    <div className="ends"><span>{fmtHM(L[0].start_time)}</span><span>{fmtHM(L[L.length - 1].end_time)}</span></div>
  </div>
})

const ScrollCue = memo(function ScrollCue({ layoutKey }: { layoutKey: string }) {
  const [showMedia, setShowMedia] = useState(false)
  const [showFeedback, setShowFeedback] = useState(false)

  useEffect(() => {
    let mediaEl: HTMLElement | null = null
    let fbEl: HTMLElement | null = null
    let raf = 0
    const queryEls = () => {
      mediaEl = document.querySelector('.jukebox, .arena') as HTMLElement | null
      fbEl = document.querySelector('.feedback-panel') as HTMLElement | null
    }
    const check = () => {
      raf = 0
      if (!mediaEl || !mediaEl.isConnected) mediaEl = document.querySelector('.jukebox, .arena') as HTMLElement | null
      if (!fbEl || !fbEl.isConnected) fbEl = document.querySelector('.feedback-panel') as HTMLElement | null
      const fold = window.innerHeight - 90
      setShowMedia(!!mediaEl && mediaEl.getBoundingClientRect().top > fold)
      setShowFeedback(!!fbEl && fbEl.getBoundingClientRect().top > fold)
    }
    const schedule = () => {
      if (raf) return
      raf = requestAnimationFrame(check)
    }
    queryEls()
    check()
    const t1 = window.setTimeout(() => { queryEls(); check() }, 250)
    const t2 = window.setTimeout(() => { queryEls(); check() }, 900)
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule, { passive: true })
    return () => {
      cancelAnimationFrame(raf)
      window.clearTimeout(t1)
      window.clearTimeout(t2)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
    }
  }, [layoutKey])

  if (!showMedia && !showFeedback) return null

  const scrollTo = (sel: string) => {
    const target = document.querySelector(sel) as HTMLElement | null
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="scroll-cue-dock" role="navigation" aria-label="Gyors görgetés">
      {showMedia && (
        <button
          type="button"
          className="scroll-cue"
          onClick={() => scrollTo('.jukebox, .arena')}
          title="Ugrás a zenebeküldéshez és a szüneti játékhoz"
        >
          <span className="scroll-cue-txt">🎵 Zene beküldés &amp; játék</span>
          <span className="scroll-cue-arr" aria-hidden="true">↓</span>
        </button>
      )}
      {showFeedback && (
        <button
          type="button"
          className="scroll-cue scroll-cue-fb"
          onClick={() => scrollTo('.feedback-panel')}
          title="Ugrás a hibajelentéshez és ötletbeküldéshez"
        >
          <span className="scroll-cue-txt">💬 Hibajelentés &amp; ötlet</span>
          <span className="scroll-cue-arr" aria-hidden="true">↓</span>
        </button>
      )}
    </div>
  )
})

export default function App({ sandbox }: { sandbox?: boolean } = {}) {
  const sb = useSandbox(!!sandbox)
  const tv = sandbox ? sb.simTv : location.pathname.startsWith('/display')
  const [layoutMode, setLayoutMode] = useState<LayoutMode>(() => loadLayoutMode(location.pathname))
  const [activeTab, setActiveTab] = useState<AppTab>(() => tabFromPath(location.pathname))
  useEffect(() => {
    if (tv || sandbox) return
    const onPop = () => {
      const t = tabFromPath(location.pathname)
      setActiveTab(t)
      if (t !== 'home') setLayoutMode('tabbed')
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key === LAYOUT_KEY) {
        setLayoutMode(e.newValue === 'tabbed' ? 'tabbed' : 'classic')
      }
    }
    window.addEventListener('popstate', onPop)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener('popstate', onPop)
      window.removeEventListener('storage', onStorage)
    }
  }, [tv, sandbox])
  const toggleLayoutMode = useCallback(() => {
    setLayoutMode(prev => {
      const next: LayoutMode = prev === 'tabbed' ? 'classic' : 'tabbed'
      try { localStorage.setItem(LAYOUT_KEY, next) } catch { /* ignore */ }
      if (next === 'classic' && !tv && !sandbox && location.pathname !== '/') {
        try { window.history.pushState(null, '', '/') } catch { /* ignore */ }
      }
      if (next === 'tabbed') setActiveTab('home')
      window.scrollTo({ top: 0, behavior: 'auto' })
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize')))
      return next
    })
  }, [tv, sandbox])
  const navigateTab = useCallback((next: AppTab) => {
    setActiveTab(next)
    if (!tv && !sandbox) {
      const targetPath = TAB_PATH[next]
      if (location.pathname !== targetPath) {
        try { window.history.pushState(null, '', targetPath) } catch { /* ignore */ }
      }
    }
    window.scrollTo({ top: 0, behavior: 'auto' })
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')))
  }, [tv, sandbox])
  const { map: myMap, update: updateMyMap, getEntry, hasAny: hasMySchedule } = useMySchedule()
  const [potato, setPotato] = useState(() => { try { return localStorage.getItem('potato') === '1' } catch { return false } })
  const togglePotato = useCallback(() => {
    setPotato(prev => {
      const v = !prev
      try { localStorage.setItem('potato', v ? '1' : '0') } catch { /* nem baj */ }
      return v
    })
  }, [])
  const { data, offline, z, schedule, state, now, cancelledIds, ovMap, week: weekFromBell, upcoming: upcomingFromBell, partners: partnersFromBell, kofi: kofiFromBell, customRadio: customRadioFromBell, djNow: djNowFromBell, betaLiveIds: betaLiveIdsFromBell, tvDisplay: tvDisplayFromBell, musicWindows: musicWindowsFromBell } = useBell(tv, getEntry, sandbox ? sb : null) as any
  const tvDisplay: TvDisplayConfig = tvDisplayFromBell ?? DEFAULT_TV_DISPLAY
  const effectivePotato = tv ? tvDisplay.potato : potato
  useEffect(() => { if (effectivePotato) document.documentElement.dataset.potato = '1'; else delete document.documentElement.dataset.potato }, [effectivePotato])
  const upcoming: { day: string; reason: string }[] = upcomingFromBell ?? []
  const partners: ReturnType<typeof parsePartnersFromAnnouncements> = partnersFromBell ?? []
  const kofi: ReturnType<typeof parseKofiFromAnnouncements> = kofiFromBell ?? { url: '', donors: [] }
  const customRadio: RadioTrack[] = customRadioFromBell ?? []
  const djNow: DjNowOverride | null = djNowFromBell ?? null
  const betaLiveIds: Set<string> = betaLiveIdsFromBell ?? new Set<string>()
  const musicWindows: MusicWindow[] = musicWindowsFromBell ?? []
  const betaOpts = { sandbox: !!sandbox, sandboxOverrides: sandbox ? sb.betaOverrides : undefined, liveIds: betaLiveIds }
  const betaTabTimer = isBetaFeatureEnabled('live-tab-timer', betaOpts)
  const betaZenClock = isBetaFeatureEnabled('zen-clock-mode', betaOpts)
  const betaHexCica = isBetaFeatureEnabled('hex-cica', betaOpts)
  useEffect(() => {
    setActiveBetaContext({
      sandbox: !!sandbox,
      sandboxOverrides: sandbox ? sb.betaOverrides : undefined,
      liveIds: betaLiveIds,
    })
  }, [sandbox, sb.betaOverrides, betaLiveIds])
  const zenAnim = useAnimatedGameFocus(betaZenClock && !tv, undefined, 'zen')
  const [testerMaintBypass, setTesterMaintBypass] = useState(false)
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') ?? '')
  const style = 'neon'
  useEffect(() => { document.documentElement.dataset.style = 'neon'; try { localStorage.setItem('style', 'neon') } catch { /* nem baj */ } }, [])
  const effectiveTheme = tv
    ? (tvDisplay.theme === 'inherit' ? (data?.settings.theme || 'dark') : tvDisplay.theme)
    : (theme || data?.settings.theme || 'dark')
  useEffect(() => { document.documentElement.dataset.theme = effectiveTheme }, [effectiveTheme])
  useEffect(() => { document.documentElement.dataset.phase = state?.phase ?? '' }, [state?.phase])
  useEffect(() => {
    if (!betaTabTimer || !state) {
      document.title = sandbox
        ? `${APP_NAME} – 🧪 Tesztelő Labor (/teszteles)`
        : `${APP_NAME} – Élő iskolai csengetési rend, visszaszámláló és szüneti zenegép`
      return
    }
    const pfx = sandbox ? '🧪 ' : ''
    let title: (left: number) => string
    if (state.phase === 'lesson' && state.current) {
      const custom = !tv ? formatMyLesson(state.current, z ? getEntry(z.weekday, state.current.position) : undefined) : null
      const lbl = custom?.title || state.current.label
      title = left => `${pfx}⏳ ${fmtCount(left)} • ${lbl} | ${APP_NAME}`
    } else if (state.phase === 'break') {
      title = left => `${pfx}🎉 ${fmtCount(left)} • Szünet | ${APP_NAME}`
    } else if (state.phase === 'before') {
      title = left => `${pfx}🌅 ${fmtCount(left)} • 1. óráig | ${APP_NAME}`
    } else {
      const phaseTitle = TITLE[state.phase as BellState['phase']]
      document.title = `${pfx}${APP_NAME} – ${state.reason || phaseTitle || 'Pihenő'}`
      return
    }
    document.title = title(state.remaining)
    if (sandbox && sb.simSecs !== null) return
    // Nagy játékablak mögött az oldal órája csak ritkán lép (lásd useBell), a fül címében viszont ekkor is másodpercre pontosan pereg az idő.
    const t = window.setInterval(() => {
      if (isPageCovered()) document.title = title(Math.max(0, state.remaining - Math.floor((serverNowMs() - now.getTime()) / 1000)))
    }, 1000)
    return () => window.clearInterval(t)
  }, [betaTabTimer, sandbox, tv, state?.phase, state?.remaining, state?.current?.label, state?.current?.position, state?.reason, z?.weekday, getEntry])
  useEffect(() => {
    document.documentElement.classList.toggle('tv-lock', tv)
    return () => document.documentElement.classList.remove('tv-lock')
  }, [tv])
  const [fxOn, setFxOn] = useState(() => localStorage.getItem('fx') !== '0')
  const gameFocusActive = useGameFocusActive()
  const fx = !effectivePotato && (tv ? true : fxOn) && data?.settings.particles !== false && style === 'neon'
  const isTvWeekend = tv && !!z && (z.weekday === 6 || z.weekday === 7) && state?.phase === 'closed'
  const tvActive = tv && !isTvWeekend
  const needAll = tvActive || (!tv && layoutMode === 'classic')
  const { poll: realPoll, counts: realCounts } = usePoll(needAll ? data?.id : undefined)
  const poll = sandbox && sb.simPoll
    ? {
        id: 'sb-poll',
        question: '🧪 Teszt szavazás: Melyik új SuliBell funkció a kedvenced?',
        options: ['🎮 Fókusz játékablak', '🎧 SuliDJ élő pult', '🎄 Adventi naptár & témák', '📊 Saját órarend'],
      }
    : realPoll
  const counts = sandbox && sb.simPoll ? [24, 19, 15, 11] : realCounts
  const pollQr = useQr(location.origin + '/szavazas', tv && !!poll)
  const [myModalOpen, setMyModalOpen] = useState(false)
  useOnlinePresence(sandbox ? undefined : data?.id, tv ? 'tv' : 'web')
  useEffect(() => { if (data?.id && !sandbox) void trackPageVisit(data.id, location.pathname) }, [data?.id, sandbox])

  // Csengetési hang: állapotváltáskor szól, ha az admin bekapcsolta és a hang engedélyezve van.
  // Hang alapból bekapcsolva: a böngésző az első érintésnél/kattintásnál/billentyűnél automatikusan feloldja; a látogató letilthatja.
  const [muted, setMuted] = useState(() => {
    if (tv) return false
    try { return localStorage.getItem('sound-muted') === '1' } catch { return false }
  })
  const [ctxOn, setCtxOn] = useState(audioReady())
  useEffect(() => {
    if (muted || ctxOn) return
    let done = false
    const unlock = () => { if (done) return; enableAudio().then(ok => { if (ok) { done = true; setCtxOn(true) } }).catch(() => {}) }
    unlock()   // ha a böngésző már engedi (pl. kioszk / korábbi interakció), azonnal indul
    const evs = ['pointerdown', 'keydown', 'touchstart'] as const
    evs.forEach(e => window.addEventListener(e, unlock, { passive: true }))
    return () => evs.forEach(e => window.removeEventListener(e, unlock))
  }, [muted, ctxOn])
  const toggleMute = async () => {
    const next = !muted
    setMuted(next)
    try { localStorage.setItem('sound-muted', next ? '1' : '0') } catch { /* nem baj */ }
    if (!next) setCtxOn(await enableAudio())
  }
  const audioOn = !muted && ctxOn
  const vip = useVip(data?.id, !tv)
  const hasCustomVipTheme = !tv && vip.status.active && vip.prefs.theme !== 'neon-green'
  const advent = useAdvent(hasCustomVipTheme, !tv)
  const devXmasPreview = import.meta.env.DEV && typeof location !== 'undefined' && /[?&]xmaspreview=1\b/.test(location.search)
  const sandboxXmasPreview = !!sandbox && sb.forceXmasAfterDec5
  const xmasPreviewActive = devXmasPreview || sandboxXmasPreview
  const devNyePreview = import.meta.env.DEV && typeof location !== 'undefined' && /[?&]nye=1\b/.test(location.search)
  const sandboxNyePreview = !!sandbox && sb.forceNewYear
  const nyePreviewActive = devNyePreview || sandboxNyePreview
  const tvApp = useMemo(() => resolveTvDisplayAppearance(tvDisplay, advent.serverDate), [tvDisplay, advent.serverDate])
  useEffect(() => {
    if (!tv) return
    if (tvApp.vipTheme) {
      document.documentElement.dataset.vipTheme = tvApp.vipTheme
    } else {
      delete document.documentElement.dataset.vipTheme
    }
    applyHolidayDom(xmasPreviewActive ? 'christmas' : tvApp.holidayTheme, tvApp.santaFrame)
  }, [tv, tvApp.vipTheme, tvApp.holidayTheme, tvApp.santaFrame, xmasPreviewActive])
  const isXmasSkin = tv ? (tvApp.isXmasSkin || xmasPreviewActive) : (advent.activeTheme === 'christmas' || xmasPreviewActive)
  const isFestiveVibes = isFestiveVibeSeason(sandbox && z?.date ? z.date : advent.serverDate) || xmasPreviewActive
  const showBrandHoliday = tv ? (tvApp.brandHoliday || xmasPreviewActive) : (isXmasSkin || advent.santaFrameActive)
  const showXmasAfterDec5 = tv
    ? (!effectivePotato && (tvApp.xmasDecorAfterDec5 || (xmasPreviewActive && tvDisplay.holidayDecor)))
    : (!effectivePotato && !gameFocusActive && isXmasSkin && (isAfterDec5(advent.serverDate) || xmasPreviewActive))
  const effectiveSnow = tv ? tvApp.snowOn : (advent.state.snowEnabled && !effectivePotato)
  useEffect(() => {
    if (tv || !xmasPreviewActive) return
    document.documentElement.dataset.holidayTheme = 'christmas'
    return () => {
      applyHolidayDom(advent.activeTheme, advent.santaFrameActive)
    }
  }, [tv, xmasPreviewActive, advent.activeTheme, advent.santaFrameActive])
  const [adventModal, setAdventModal] = useState<{ open: boolean; tab: AdventModalTab }>({ open: false, tab: 'calendar' })
  const openAdventCalendar = useCallback(() => setAdventModal({ open: true, tab: 'calendar' }), [])
  const handleUpdateVipPrefs = (patch: Partial<VipPrefs>) => {
    vip.updatePrefs(patch)
    if (patch.theme && patch.theme !== 'neon-green') advent.setThemeMode('off')
    if (patch.bellSound) advent.setHolidayBell(null)
  }
  const handleSetHolidayTheme = (mode: HolidayThemeMode) => {
    advent.setThemeMode(mode)
    if (mode !== 'off' && vip.status.active && vip.prefs.theme !== 'neon-green') {
      vip.updatePrefs({ theme: 'neon-green' })
    }
  }
  const handleToggleSnow = (force?: boolean) => {
    const next = typeof force === 'boolean' ? force : !advent.state.snowEnabled
    advent.toggleSnow(next)
    if (next && !fxOn) {
      try { localStorage.setItem('fx', '1') } catch { /* ignore */ }
      setFxOn(true)
    }
  }
  const { counts: vibeCounts, floats: vibeFloats, sendVibe, cooldown: vibeCooldown } = useVibe(
    needAll || (!tv && activeTab === 'home') ? data?.id : undefined,
    z?.date ?? '',
    !!data?.settings.sound_enabled && audioOn,
    isFestiveVibes
  )
  const isWeekendDay = !!z && (z.weekday === 6 || z.weekday === 7)
  const isMorningMusic = !!state && state.phase === 'before' && !!z && z.secs >= MUSIC_MORNING_START
  const isAfterSchoolMusic = !!state && state.phase === 'after' && !!z && z.secs < MUSIC_AFTER_END
  const musicEnabled =
    !!data &&
    !!z &&
    !!state &&
    !isWeekendDay &&
    (state.phase === 'break' || isMorningMusic || isAfterSchoolMusic) &&
    data.settings.break_videos !== false
  const shouldSyncJukebox = tvActive || (!tv && (layoutMode === 'classic' || activeTab === 'media' || musicEnabled))
  const { songs: jbWishes, ghosts: jbGhosts } = useJukebox(shouldSyncJukebox ? data?.id : undefined, z?.date ?? '', false)
  const sbDemoDay = z?.date ?? ''
  const effectiveWishes = useMemo<SongWish[]>(() => {
    if (sandbox && sb.forceBreakMedia && sbDemoDay) {
      return [
        {
          id: 'sb-demo',
          day: sbDemoDay,
          kind: 'music',
          title: sb.simBreakTitle.trim() || 'Cartoon – On & On (Szüneti Zene Mix)',
          by: 'Tesztelő Labor',
          ytId: sb.simBreakYtId.trim() || 'K4DyBUG242c',
          votes: 99,
          at: 0,
        },
        ...jbWishes,
      ]
    }
    return jbWishes
  }, [sandbox, sb.forceBreakMedia, sb.simBreakTitle, sb.simBreakYtId, sbDemoDay, jbWishes])
  const mediaSandboxDemo = useMemo(
    () =>
      sandbox
        ? {
            forceBreakMedia: sb.forceBreakMedia,
            simBreakTitle: sb.simBreakTitle,
            simBreakYtId: sb.simBreakYtId,
          }
        : undefined,
    [sandbox, sb.forceBreakMedia, sb.simBreakTitle, sb.simBreakYtId]
  )
  const musicSync = useMusicSync({
    day: z?.date ?? '',
    tz: data?.settings.timezone ?? 'Europe/Budapest',
    secs: z?.secs ?? 0,
    windows: musicWindows,
    wishes: effectiveWishes,
    ghosts: jbGhosts,
    customRadio,
    djNow,
    enabled: musicEnabled,
    liveSync: !sandbox,
  })
  const { myTier: champTier } = useChampions(data?.id, z?.date ?? '', !tv && !(sandbox && sb.simChampTier))
  const effectiveChampTier = sandbox && sb.simChampTier ? sb.simChampTier : champTier
  useEffect(() => {
    if (!sandbox || !sb.simChampTier) return
    document.documentElement.dataset.champion = sb.simChampTier
    return () => {
      delete document.documentElement.dataset.champion
    }
  }, [sandbox, sb.simChampTier])
  const profile = usePlayerProfile(data?.id)
  const [profileModalOpen, setProfileModalOpen] = useState(false)
  const [quickAdminOpen, setQuickAdminOpen] = useState(false)

  useEffect(() => {
    const onOpenQa = () => setQuickAdminOpen(true)
    window.addEventListener(OPEN_QUICK_ADMIN_EVENT, onOpenQa)
    return () => window.removeEventListener(OPEN_QUICK_ADMIN_EVENT, onOpenQa)
  }, [])

  useEffect(() => {
    const onFocusProfile = (ev: Event) => {
      queueMicrotask(() => {
        if (!ev.defaultPrevented) {
          setProfileModalOpen(true)
        }
      })
    }
    window.addEventListener(FOCUS_PROFILE_EVENT, onFocusProfile)
    return () => window.removeEventListener(FOCUS_PROFILE_EVENT, onFocusProfile)
  }, [])
  const { maint: liveMaint } = useMaintenance(sandbox ? undefined : data?.id, sandbox ? null : data?.announcements)
  const maint = sandbox
    ? { main: sb.maintMain, tv: sb.maintTv, text: sb.maintText, mainStartsAt: sb.maintMainStartsAt, tvStartsAt: sb.maintTvStartsAt }
    : liveMaint
  const maintSeenRef = useRef<{ on: boolean; startsAt: number; deadline: number }>({ on: false, startsAt: 0, deadline: 0 })
  const [discordNotes, setDiscordNotes] = useState<DiscordAnnouncementItem[]>([])
  const [previewNoticeImg, setPreviewNoticeImg] = useState<string | null>(null)
  const [brokenNoticeImgs, setBrokenNoticeImgs] = useState<Record<string, boolean>>({})
  useEffect(() => {
    if (!previewNoticeImg) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewNoticeImg(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [previewNoticeImg])
  useEffect(() => {
    let alive = true
    let lastWakeAt = 0
    let lastJson = ''
    const loadDc = async (force = false) => {
      if (!force && document.hidden) return
      const res = await fetchDiscordSync()
      if (!alive) return
      const nextJson = JSON.stringify(res.announcements)
      if (nextJson === lastJson) return
      lastJson = nextJson
      setDiscordNotes(res.announcements)
    }
    const onWake = () => {
      if (document.hidden) return
      const ts = Date.now()
      if (ts - lastWakeAt < 5000) return
      lastWakeAt = ts
      void loadDc(true)
    }
    const onRefresh = () => { void loadDc(true) }
    void loadDc(true)
    const t = setInterval(() => { void loadDc(false) }, 120_000)
    window.addEventListener('sulibell:refresh', onRefresh)
    document.addEventListener('visibilitychange', onWake)
    document.addEventListener('resume', onWake)
    window.addEventListener('focus', onWake)
    window.addEventListener('pageshow', onWake)
    return () => {
      alive = false
      clearInterval(t)
      window.removeEventListener('sulibell:refresh', onRefresh)
      document.removeEventListener('visibilitychange', onWake)
      document.removeEventListener('resume', onWake)
      window.removeEventListener('focus', onWake)
      window.removeEventListener('pageshow', onWake)
    }
  }, [])
  const [dismissed, setDismissed] = useState('')   // a kiemelt közleményt a látogató bezárhatja (a TV-n nem)
  useEffect(() => { if (audioOn) preload(data?.settings.bell_sound_url) }, [audioOn, data?.settings.bell_sound_url])   // saját csengőhang előtöltése
  // Telepítés gomb (Chrome, Edge, Android): a böngésző jelzi, ha az oldal telepíthető
  const [installEv, setInstallEv] = useState<any>(null)
  useEffect(() => {
    const on = (e: Event) => { e.preventDefault(); setInstallEv(e) }, done = () => setInstallEv(null)
    window.addEventListener('beforeinstallprompt', on); window.addEventListener('appinstalled', done)
    return () => { window.removeEventListener('beforeinstallprompt', on); window.removeEventListener('appinstalled', done) }
  }, [])
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true
  const showTvInstallLink = tv && data?.settings.tv_show_qr !== false
  const tvInstallUrlLabel =
    typeof location !== 'undefined' &&
    location.hostname &&
    location.hostname !== 'localhost' &&
    location.hostname !== '127.0.0.1'
      ? `${location.host.replace(/^www\./i, '')}/telepites`
      : 'sulibell.com/telepites'
  const rawWx = useWeather(data?.settings.weather_lat ?? null, data?.settings.weather_lon ?? null, data?.settings.timezone, !!data?.settings.weather_enabled)
  const wx = sandbox && sb.simWeatherCode !== null
    ? { t: 14, c: sb.simWeatherCode, min: 10, max: 18, p: 90, lat: 0, lon: 0 }
    : rawWx
  const isNight = !!z && (z.secs >= 18 * 3600 || z.secs < 6 * 3600)
  const sup = useSupporters()
  const [vipModal, setVipModal] = useState<{ open: boolean; tab: VipModalTab }>({ open: false, tab: 'vip' })
  const openSupporterWall = useCallback(() => setVipModal({ open: true, tab: 'supporters' }), [])
  const openVipCode = useCallback(() => setVipModal({ open: true, tab: 'vip' }), [])
  const bellStyleRef = useRef<BellSoundStyle>('default')
  bellStyleRef.current = tv ? 'default' : (advent.effectiveBell ?? (vip.status.active ? vip.prefs.bellSound : 'default'))
  const [bellRinging, setBellRinging] = useState(() => isBellRinging())
  useEffect(() => subscribeBellRinging(setBellRinging), [])
  const key = state ? `${state.phase}-${state.current?.id ?? state.next?.id}` : ''
  const prev = useRef('')
  const liveBell = typeof state?.elapsed === 'number' && state.elapsed >= 0 && state.elapsed <= 3
  const bellPendingTransition = Boolean(prev.current && key !== prev.current && state?.phase !== 'closed' && liveBell && data?.settings.sound_enabled && audioOn)
  useEffect(() => {
    const isLiveBell = typeof state?.elapsed === 'number' && state.elapsed >= 0 && state.elapsed <= 3
    if (prev.current && key !== prev.current && state?.phase !== 'closed' && isLiveBell && data?.settings.sound_enabled && !muted) {
      const bellKind: BellKind = state?.phase === 'lesson' || state?.phase === 'before' ? 'in' : 'out'
      ring(data.settings.bell_sound_url, bellStyleRef.current, bellKind)
    }
    prev.current = key
  }, [key])
  // TV-mód méretezése az admin beállítása szerint.
  useEffect(() => {
    if (!tv) return
    const pct = data?.settings.tv_scale ?? 100
    const scaleNum = Math.max(0.75, Math.min(1.4, pct / 100))
    document.documentElement.style.fontSize = `${pct}%`
    document.documentElement.style.setProperty('--tvs', String(scaleNum))
    return () => {
      document.documentElement.style.fontSize = ''
      document.documentElement.style.removeProperty('--tvs')
    }
  }, [tv, data?.settings.tv_scale])

  // Napi / fázisszintű nehéz számítások gyorsítótárazása, hogy ne fussanak le másodpercenként!
  const curDate = z?.date ?? ''
  const curWeekday = z?.weekday ?? 1
  const curPhase = state?.phase ?? 'closed'
  const dayDerived = useMemo(() => {
    if (!data || !curDate) return null
    const byPos = (x: any[]) => [...x].sort((p: any, q: any) => p.position - q.position)
    const tms = (d: string) => Date.parse(d + 'T00:00:00Z')
    const sett = data.settings
    const pvRaw = curPhase === 'closed' || curPhase === 'after' ? nextSchoolDay(curDate, data.schedules, data.closed, ovMap) : undefined
    const pv = pvRaw
      ? {
          ...pvRaw,
          schedule: {
            ...pvRaw.schedule,
            lessons: onlyMyLessons(pvRaw.schedule.lessons, new Date(pvRaw.date + 'T12:00:00Z').getUTCDay() || 7, tv ? undefined : getEntry),
          },
        }
      : undefined
    const tl = curPhase === 'closed' ? pv?.schedule : schedule
    const L = tl ? byPos(tl.lessons) : []
    const boardWeekday = curPhase === 'closed' && pv ? (new Date(pv.date + 'T12:00:00Z').getUTCDay() || 7) : curWeekday
    const first = pv && byPos(pv.schedule.lessons)[0]
    const pvStartInstant = pv && first ? instantOf(pv.date, toSec(first.start_time), sett.timezone) : 0
    const pvWeekdayLabel = pv ? formatHuDate(pv.date, { weekday: 'long' }) : ''
    const pvFullLabel = pv ? formatHuDate(pv.date, { weekday: 'long', month: 'long', day: 'numeric' }) : ''
    const awayDays = pv ? Math.round((tms(pv.date) - tms(curDate)) / 86400000) : 0
    const dateText = formatHuDate(curDate, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })

    const T_all = schedule && curPhase !== 'closed' ? byPos(schedule.lessons) : []
    const T = T_all.filter((l: any) => !cancelledIds.has(l.id))
    const allBellPoints = T.flatMap((l: any) => {
      const custom = formatMyLesson(l, !tv ? getEntry(curWeekday, l.position) : undefined)
      const lbl = custom.sub ? `${custom.title} (${custom.sub})` : custom.title
      return [
        { t: toSec(l.start_time), txt: `${lbl} kezdete` },
        { t: toSec(l.end_time), txt: `${lbl} vége` },
      ]
    }).sort((x: any, y: any) => x.t - y.t)

    const filteredSiteAnnouncements = ((data.announcements ?? []) as { id: string; text: string; active_until: string | null; created_at?: string }[])
      .filter(n => !isMaintAnnouncement(n.text) && !isPartnersAnnouncement(n.text) && !isKofiAnnouncement(n.text) && !isBannedWordsAnnouncement(n.text) && !isRadioAnnouncement(n.text) && !isDjNowAnnouncement(n.text) && !isBetaAnnouncement(n.text) && !isTvDisplayAnnouncement(n.text) && !isExtrasAnnouncement(n.text) && !isAppConfigAnnouncement(n.text) && (!n.active_until || n.active_until >= curDate))

    const notes: AnnouncementNote[] = mergeSiteAndDiscordAnnouncements(filteredSiteAnnouncements, discordNotes)

    const startDay = curPhase === 'after' || curPhase === 'closed' ? addDays(curDate, 1) : curDate
    const isClosedOnWinterTarget = (data.closed as { day: string }[]).some(c => c.day === WINTER_BREAK_DATE)
    const winterSch = !isClosedOnWinterTarget ? scheduleFor(WINTER_BREAK_DATE, data.schedules, ovMap) : undefined
    const winterLessons = winterSch?.lessons?.length ? byPos(winterSch.lessons) : []
    const winterEndSec = winterLessons.length ? toSec(winterLessons[winterLessons.length - 1].end_time) : 0
    const winterEndMs = instantOf(WINTER_BREAK_DATE, winterEndSec, sett.timezone)
    const winterIsLastDayCandidate = !isClosedOnWinterTarget && winterLessons.length > 0 && curDate === WINTER_BREAK_DATE
    const winterSchoolDaysLeft = curDate > WINTER_BREAK_DATE ? 0 : schoolDaysBetween(startDay, WINTER_BREAK_DATE, data.schedules, data.closed, ovMap)

    const countdownMeta = ((data.countdowns ?? []) as any[]).map(c => ({
      ...c,
      targetMs: instantOf(c.target_date, toSec(c.target_time), sett.timezone),
      nd: schoolDaysBetween(startDay, c.target_date, data.schedules, data.closed, ovMap),
      dateLabel: formatHuDate(c.target_date, { weekday: 'long', month: 'long', day: 'numeric' }),
    }))

    const chgs = ((data.changes ?? []) as any[]).filter(c => c.day === curDate)
    const menu = ((data.menus ?? []) as any[]).find(m => m.day === curDate)
    const SL = schedule ? byPos(schedule.lessons) : []
    const li = sett.lunch_after ? SL.findIndex((l: any) => l.position === sett.lunch_after) : -1
    const lunchTime = li >= 0 && SL[li + 1] ? `${fmtHM(SL[li].end_time)} – ${fmtHM(SL[li + 1].start_time)}` : ''
    const yp = sett.year_start && sett.year_end ? Math.round(Math.min(1, Math.max(0, (tms(curDate) - tms(sett.year_start)) / (tms(sett.year_end) - tms(sett.year_start)) || 0)) * 100) : 0
    const yearDaysLeft = sett.year_start && sett.year_end
      ? schoolDaysBetween(startDay, sett.year_end, data.schedules, data.closed, ovMap)
      : 0

    return {
      pv,
      tl,
      L,
      boardWeekday,
      first,
      pvStartInstant,
      pvWeekdayLabel,
      pvFullLabel,
      awayDays,
      dateText,
      T_all,
      T,
      allBellPoints,
      notes,
      winterEndMs,
      winterIsLastDayCandidate,
      winterSchoolDaysLeft,
      countdownMeta,
      chgs,
      menu,
      lunchTime,
      yp,
      yearDaysLeft,
    }
  }, [data, curDate, curWeekday, curPhase, ovMap, schedule, cancelledIds, tv, getEntry, discordNotes])

  // Ezek a horgok a korai visszatérés előtt vannak: különben az első (gyorsítótár nélküli) látogatáskor React #310 hibával leáll az oldal.
  const kofiHref = kofi.url && !/^https?:\/\/(www\.)?ko-fi\.com\/?$/i.test(kofi.url) ? kofi.url : 'https://ko-fi.com/sulibell'
  const kofiBox = useMemo(() => !tv && kofi.enabled !== false && (
    <section className="panel kofi-panel">
      <div className="kofi-head">
        <div className="tag" style={{ marginBottom: 0 }}>☕ Ko-fi Támogatás & 💎 VIP Toplista</div>
        <span className="kofi-vip-pill">💎 Discord VIP</span>
      </div>
      <p className="kofi-sub">
        Tetszik a SuliBell? Támogasd az oldal fejlesztését Ko-fi-n! A támogatók felkerülnek a <b>🏆 Támogatói Toplistára</b>, és ha az üzenetbe beírod a Discord nevedet, automatikusan megkapod a <b>💎 VIP Támogató</b> rangot, a privát VIP szobákat (<b>#💎-vip-társalgó</b>, <b>#👑-vip-zenekérés</b> — <b>2 zene/szünet</b>, soron kívüli lejátszás és 👑 VIP jelvény)!
      </p>
      <div className="kofi-actions">
        <a href={kofiHref} target="_blank" rel="noopener noreferrer" className="kofi-cta">
          <span className="kofi-cup" aria-hidden="true">☕</span>
          <span>Támogatás Ko-fi-n</span>
          <span aria-hidden="true">↗</span>
        </a>
        <a href={DISCORD_INVITE_URL} target="_blank" rel="noopener noreferrer" className="kofi-dc-btn" title="Csatlakozz a Discord szerverhez a VIP szobákért!">
          💎 VIP Szobák (Discord)
        </a>
        <button type="button" className="kofi-sup-btn" onClick={openSupporterWall}>
          🏆 Támogatók fala{sup.supporters.length > 0 ? ` (${sup.supporters.length})` : ''}
        </button>
        <button type="button" className="kofi-vip-open-btn" onClick={openVipCode}>
          {vip.status.active ? '👑 VIP Extrák' : '🔑 VIP kód beváltása'}
        </button>
      </div>
      {sup.topClass && (
        <button type="button" className="kofi-topclass-bar" onClick={openSupporterWall}>
          <span>🏆 Legtámogatóbb osztály: <b>{sup.topClass.className}</b></span>
          <small>{sup.topClass.count} támogatás ↗</small>
        </button>
      )}
      <div className="kofi-board">
        <div className="kofi-board-title">
          <span>🏆 Támogatói Toplista</span>
          <small>
            {kofi.donors.length > 0
              ? `${kofi.donors.length} támogató`
              : sup.supporters.length > 0
                ? `${sup.supporters.length} támogató`
                : 'Legyél te az első!'}
          </small>
        </div>
        {kofi.donors.length > 0 ? (
          <div className="kofi-list">
            {kofi.donors.slice(0, 10).map((d, idx) => {
              const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`
              return (
                <div key={d.id} className={`kofi-item ${idx < 3 ? `kofi-top-${idx + 1}` : ''}`}>
                  <span className="kofi-rank">{medal}</span>
                  <div className="kofi-donor-main">
                    <div className="kofi-donor-row">
                      <b className="kofi-donor-name">{d.name}</b>
                      <span className="kofi-donor-badge" title="Discord VIP Támogató">💎 VIP</span>
                    </div>
                    {d.message && <small className="kofi-donor-msg">„{d.message}”</small>}
                  </div>
                  <span className="kofi-donor-amt">{formatDonationAmount(d.amount, d.currency)}</span>
                </div>
              )
            })}
          </div>
        ) : sup.supporters.length > 0 ? (
          <div className="kofi-list">
            {sup.supporters.slice(0, 6).map((sp, idx) => (
              <div key={sp.id} className={`kofi-item ${sp.is_top_tier ? 'kofi-top-1' : idx < 3 ? `kofi-top-${idx + 1}` : ''}`}>
                <span className="kofi-rank">{sp.is_top_tier ? '👑' : '💚'}</span>
                <div className="kofi-donor-main">
                  <div className="kofi-donor-row">
                    <b className="kofi-donor-name">{sp.name}</b>
                    {sp.class_name && <span className="sup-class-pill">{sp.class_name}</span>}
                    <span className="kofi-donor-badge">{sp.is_top_tier ? '⭐ Top' : '💎 VIP'}</span>
                  </div>
                  {sp.message && <small className="kofi-donor-msg">„{sp.message}”</small>}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="kofi-empty">
            🌟 Még senki sem került fel a toplistára — támogasd az oldalt Ko-fi-n, és szerezd meg elsőként a <b>💎 VIP Támogató</b> rangot!
          </div>
        )}
      </div>
    </section>
  ), [tv, kofi, kofiHref, sup.supporters, sup.topClass, vip.status.active, openSupporterWall, openVipCode])
  const offCard = useMemo(() => upcoming.length > 0 && <article key="off" className="ev" style={{ '--k': 'var(--mut)' } as CSSProperties}>
    <div className="ev-top"><span className="ico" aria-hidden="true">📅</span><h3>Tanítás nélküli napok</h3></div>
    <ul className="offl">{upcoming.map(c => {
      const st = resolveEventStyle(c.reason, 'other')
      return (
        <li
          key={c.day}
          className={st.isHoliday ? `offl-holiday ${st.themeClass}` : undefined}
          style={st.isHoliday ? ({ '--k': st.color, '--k2': st.color2 } as CSSProperties) : undefined}
        >
          <b>
            {st.isHoliday && <span className="offl-ico" aria-hidden="true">{st.icon}</span>}
            {formatHuDate(c.day, { month: 'long', day: 'numeric' })}
            {st.isHoliday && st.badge && <em className="offl-badge">{st.badge}</em>}
          </b>
          <span>{formatHuDate(c.day, { weekday: 'long' })}, {c.reason}</span>
        </li>
      )
    })}</ul>
  </article>, [upcoming])
  const maintExpired = isMaintExpired(maint.expiresAt, serverNowMs())
  const maintTargetOn = !maintExpired && (tv ? maint.tv : maint.main)
  const autoUpdate = useAutoUpdate({
    sandbox: !!sandbox,
    gameFocusActive,
    phase: state?.phase ?? 'closed',
    remainingSec: state?.remaining ?? 999,
    maintActive: maintTargetOn,
  })
  useEffect(() => {
    if (!maintTargetOn) setTesterMaintBypass(false)
  }, [maintTargetOn])

  if (!data || !dayDerived) return <main><div className="panel"><div className="title">{offline ? 'Nincs kapcsolat és nincs mentett adat.' : 'Betöltés…'}</div></div></main>
  const s: BellState = state
  const lastMinuteGlow = !tv && vip.status.active && vip.prefs.lastMinuteEffect && s.phase === 'lesson' && s.remaining > 0 && s.remaining <= 60 && !effectivePotato
  const isNewYearWindow = nyePreviewActive || z.date.endsWith('-12-31') || z.date.endsWith('-01-01')
  const {
    pv,
    tl,
    L,
    boardWeekday,
    first,
    pvStartInstant,
    pvWeekdayLabel,
    pvFullLabel,
    awayDays,
    dateText,
    T_all,
    T,
    allBellPoints,
    notes,
    winterEndMs,
    winterIsLastDayCandidate,
    winterSchoolDaysLeft,
    countdownMeta,
    chgs,
    menu,
    lunchTime,
    yp,
    yearDaysLeft,
  } = dayDerived
  const myCur = !tv ? getEntry(z.weekday, s.current?.position) : undefined
  const myNext = !tv ? getEntry(z.weekday, s.next?.position) : undefined
  const until = pv && first ? Math.round((pvStartInstant - now.getTime()) / 1000) : 0
  const dayName = formatHuDate
  const nowMs = now.getTime()
  const events = countdownMeta
    .map(c => ({ ...c, left: Math.round((c.targetMs - nowMs) / 1000) }))
    .filter(c => c.left > 0)
    .sort((x, y) => x.left - y.left)
    .slice(0, 4)

  const p = (on: boolean) => (on ? ({ '--p': `${s.progress * 100}%` } as CSSProperties) : undefined)

  // ---- A mai nap adatai (csak tanítási napon, az elmaradó órákat kihagyva a számolóból) ----
  const hm = (t: number) => `${pad(Math.floor(t / 3600))}:${pad(Math.floor(t / 60) % 60)}`
  const away = (t: number) => { const m = Math.ceil((t - z.secs) / 60); return m < 120 ? `${m} perc múlva` : `${Math.floor(m / 60)} óra ${m % 60} perc múlva` }
  const bellList = allBellPoints.filter((b: any) => b.t > z.secs).slice(0, tv ? 3 : 4)
  const leftSecs = T.reduce((n: number, l: any) => n + Math.max(0, toSec(l.end_time) - Math.max(toSec(l.start_time), z.secs)), 0)
  const dayPct = T.length ? Math.round(Math.min(1, Math.max(0, (z.secs - toSec(T[0].start_time)) / (toSec(T[T.length - 1].end_time) - toSec(T[0].start_time)))) * 100) : 0
  const nb = T.findIndex((l: any, i: number) => toSec(l.end_time) > z.secs && T[i + 1])
  const stats = T.length > 0 && <div className="stats">
    <div className="stat"><b>{T.filter((l: any) => toSec(l.end_time) <= z.secs).length}/{T.length}</b><span>óra kész</span></div>
    <div className="stat"><b>{Math.floor(leftSecs / 3600) ? `${Math.floor(leftSecs / 3600)} ó ` : ''}{Math.floor(leftSecs / 60) % 60} p</b><span>tanítás van hátra</span></div>
    <div className="stat"><b>{dayPct}%</b><span>a napból</span></div>
    {nb >= 0 && <div className="stat"><b>{Math.round((toSec(T[nb + 1].start_time) - toSec(T[nb].end_time)) / 60)} perc</b><span>köv. szünet ({fmtHM(T[nb].end_time)})</span></div>}
  </div>
  const strip = T_all.length > 0 && <DayStrip L={T_all} secs={z.secs} phase={s.phase} cancelledIds={cancelledIds} />
  const bells = bellList.length > 0 && <div className="bells"><div className="tag">Következő csengetések</div>
    <ul>{bellList.map((b: any) => <li key={b.t + b.txt}><b>{hm(b.t)}</b><span>{b.txt}</span><span>{away(b.t)}</span></li>)}</ul></div>

  // ---- E heti rend (hétfő–péntek, plusz a hétvége, ha van rendje) ----
  const week: { date: string; i: number; dim: boolean; info: string }[] = weekFromBell ?? []

  const partnersBox = !tv && partners.length > 0 && <section className="panel partners-panel"><div className="tag">🤝 Társoldalak és hasznos linkek</div><div className="partners-grid">{partners.map(p => <a key={p.id} href={p.url} target="_blank" rel="noopener noreferrer" className="partner-card"><span className="p-ico" aria-hidden="true">{p.icon || '🌐'}</span><div className="p-info"><b>{p.name}</b>{p.desc && <small>{p.desc}</small>}</div><span className="p-arr" aria-hidden="true">↗</span></a>)}</div></section>

  const note = tv
    ? pickActiveTvNote(notes, nowMs)
    : (notes.length ? notes[Math.floor(nowMs / 10000) % notes.length] : null)

  // ---- Visszaszámláló kártyák ----
  // Téli szünet visszaszámláló (december 18-ig, a napi órarend mellett)
  const winterStarted = nowMs >= winterEndMs || z.date > WINTER_BREAK_DATE
  const winterBreak = {
    started: winterStarted,
    isLastDay: !winterStarted && winterIsLastDayCandidate,
    schoolDaysLeft: winterStarted ? 0 : winterSchoolDaysLeft,
    hoursLeft: winterStarted ? 0 : Math.max(0, Math.ceil((winterEndMs - nowMs) / 3600000)),
  }
  const evCard = (e: any, i: number) => {
    const st = resolveEventStyle(e.title, e.kind)
    const d = Math.floor(e.left / 86400), h = Math.floor((e.left % 86400) / 3600), m = Math.floor((e.left % 3600) / 60), sec = e.left % 60
    const nd = e.nd ?? 0
    return (
      <article
        key={e.id}
        className={`ev ${i === 0 ? 'big' : ''} ${st.isHoliday ? `ev-holiday ${st.themeClass}` : ''}`}
        style={{ '--k': st.color, '--k2': st.color2 } as CSSProperties}
      >
        {st.isHoliday && <div className="ev-hol-sparkles" aria-hidden="true"><i /><i /><i /></div>}
        <div className="ev-top">
          <span className="ico" aria-hidden="true">{st.icon}</span>
          <h3>{e.title}</h3>
          {st.isHoliday && st.badge && <span className="ev-hol-badge">{st.badge}</span>}
        </div>
        {i === 0
          ? <div className="units">{([[d, 'nap'], [h, 'óra'], [m, 'perc'], [sec, 'mp']] as [number, string][]).map(([v, l]) => <div key={l}><Digits text={pad(v)} /><span>{l}</span></div>)}</div>
          : <div className="days"><b>{d}</b><span>nap{h > 0 || d === 0 ? `, ${h} óra` : ''}</span></div>}
        <div className="ev-date">{e.dateLabel}{nd > 0 ? `, még ${nd} tanítási nap` : ''}</div>
      </article>
    )
  }

  // ---- Mai változások, ebéd, tanév haladása, kiemelt közlemény ----
  const sett = data.settings
  const KCH: Record<string, string> = { cancel: 'Elmarad', substitute: 'Helyettesítés', room: 'Teremváltás', info: 'Info' }
  const changesBox = chgs.length > 0 && <section className="panel chg"><div className="tag">Mai változások</div>
    <ul>{chgs.map(c => <li key={c.id}><b>{c.lesson_label}</b><span className={`chip k-${c.kind}`}>{KCH[c.kind]}</span>{tv && c.text ? <TvMarquee className="chg-mq" measureKey={c.text} speedPxPerSec={64} gapPx={48}><em>{flattenTickerText(c.text)}</em></TvMarquee> : <em>{c.text}</em>}</li>)}</ul></section>
  const lunchBox = menu && s.phase !== 'closed' && <section className="panel lunch"><div className="tag">Mai ebéd{lunchTime ? ` (${lunchTime})` : ''}</div>{tv ? <TvVerticalMarquee measureKey={menu.text}><p>{menu.text}</p></TvVerticalMarquee> : <p>{menu.text}</p>}</section>
  const yearBox = sett.year_start && sett.year_end && <div className="year-inline"><div className="tag">Tanév haladása</div>
    <div className="yearbar"><i style={{ width: `${yp}%` }} /></div>
    <p className="meta" style={{ marginBottom: 0 }}>{yp}%, még {yearDaysLeft} tanítási nap a tanév végéig</p></div>
  const tvInfoCard = tv && (
    <section className="panel tv-info-card">
      <div className="tag">📅 Közelgő &amp; Tanév</div>
      {events.length > 0 ? (
        <ul className="tv-info-list">
          {events.slice(0, 2).map((e: any) => {
            const st = resolveEventStyle(e.title, e.kind)
            const d = Math.floor(e.left / 86400)
            const h = Math.floor((e.left % 86400) / 3600)
            return (
              <li
                key={e.id}
                className={st.isHoliday ? `tv-info-holiday ${st.themeClass}` : undefined}
                style={st.isHoliday ? ({ '--k': st.color, '--k2': st.color2 } as CSSProperties) : undefined}
              >
                <span aria-hidden="true">{st.icon}</span>
                <b><TvMarquee measureKey={e.title} speedPxPerSec={60} gapPx={44}>{e.title}</TvMarquee></b>
                <small>{d > 0 ? `${d} nap` : `${Math.max(1, h)} óra`}</small>
              </li>
            )
          })}
        </ul>
      ) : upcoming.length > 0 ? (
        <ul className="tv-info-list">
          {upcoming.slice(0, 2).map((c: { day: string; reason: string }) => {
            const st = resolveEventStyle(c.reason, 'other')
            return (
              <li
                key={c.day}
                className={st.isHoliday ? `tv-info-holiday ${st.themeClass}` : undefined}
                style={st.isHoliday ? ({ '--k': st.color, '--k2': st.color2 } as CSSProperties) : undefined}
              >
                <span aria-hidden="true">{st.isHoliday ? st.icon : '🗓️'}</span>
                <b><TvMarquee measureKey={c.reason} speedPxPerSec={60} gapPx={44}>{c.reason}</TvMarquee></b>
                <small>{dayName(c.day, { month: 'short', day: 'numeric' })}</small>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="tv-info-fallback">
          <b>{schedule?.name || 'Normál csengetési rend'}</b>
          <span>{T.length > 0 ? `${T.length} tanítási óra ma` : 'Nincs tanítás ma'}</span>
        </p>
      )}
      {sett.year_start && sett.year_end && (
        <div className="tv-info-year">
          <div className="tv-info-year-head">
            <span>Tanév haladása</span>
            <b>{yp}% · még {yearDaysLeft} nap</b>
          </div>
          <div className="yearbar"><i style={{ width: `${yp}%` }} /></div>
        </div>
      )}
    </section>
  )
  const overlay = sett.alert_active && sett.alert_text && dismissed !== sett.alert_text && <div className="alertfs" role="alertdialog" aria-live="assertive">
    <div className="alertbox"><div className="tag">Fontos közlemény</div><p>{sett.alert_text}</p>{!tv && <button onClick={() => setDismissed(sett.alert_text)}>Értettem</button>}</div></div>

  const effectiveMaintBypass = !sandbox && testerMaintBypass && profile.canTestLab && maintTargetOn
  const rawStartsAt = tv ? maint.tvStartsAt : maint.mainStartsAt
  const maintDlKey = 'csengeto-maint-dl-' + (tv ? 'tv' : 'main')
  if (!maintTargetOn) {
    if (maintSeenRef.current.on) {
      try { localStorage.removeItem(maintDlKey) } catch { /* ignore */ }
    }
    maintSeenRef.current = { on: false, startsAt: 0, deadline: 0 }
  } else {
    const startsKey = typeof rawStartsAt === 'number' && rawStartsAt > 0 ? rawStartsAt : 0
    if (!maintSeenRef.current.on || maintSeenRef.current.startsAt !== startsKey) {
      const nowMs = serverNowMs()
      let deadline = 0
      try {
        const saved = JSON.parse(localStorage.getItem(maintDlKey) ?? 'null')
        if (saved && saved.startsAt === startsKey && typeof saved.deadline === 'number') {
          deadline = saved.deadline
        }
      } catch { /* ignore */ }
      if (!deadline) {
        deadline = startsKey > 0 && startsKey <= nowMs + 15_000 ? startsKey : nowMs + 10_000
        try { localStorage.setItem(maintDlKey, JSON.stringify({ startsAt: startsKey, deadline })) } catch { /* ignore */ }
      }
      maintSeenRef.current = { on: true, startsAt: startsKey, deadline }
    }
  }
  const prepLeftSec = maintTargetOn ? Math.max(0, Math.ceil((maintSeenRef.current.deadline - serverNowMs()) / 1000)) : 0
  const isPrepCountdown = maintTargetOn && prepLeftSec > 0 && !effectiveMaintBypass
  const isUpdating = maintTargetOn && prepLeftSec <= 0 && !effectiveMaintBypass
  const maintPrepBanner = isPrepCountdown && (
    <div className="maint-prep-banner" role="alert" aria-live="polite">
      <div className="maint-prep-inner">
        <span className="maint-prep-badge">⏳ Rendszerfrissítés hamarosan</span>
        <div className="maint-prep-main">
          <b>Készülj fel! A frissítési képernyő {prepLeftSec} másodperc múlva aktiválódik…</b>
          <span>{maint.text}</span>
        </div>
        <div className="maint-prep-timer">{prepLeftSec} mp</div>
        {sandbox && (
          <button
            type="button"
            className="maint-test-exit-btn"
            onClick={() => updateSandbox({ maintMain: false, maintTv: false })}
            title="Teszt leállítása"
          >
            ✕ Mégse / Kilépés
          </button>
        )}
        {!sandbox && profile.canTestLab && (
          <div className="maint-test-actions">
            <a className="maint-tester-link" href="/teszteles">🧪 /teszteles</a>
            <button
              type="button"
              className="maint-test-exit-btn"
              onClick={() => setTesterMaintBypass(true)}
            >
              👁️ Átlépés tesztelőként
            </button>
          </div>
        )}
      </div>
      <div className="maint-prep-progress"><i style={{ width: `${Math.min(100, (prepLeftSec / 10) * 100)}%` }} /></div>
    </div>
  )
  const maintOverlay = isUpdating && (
    <div className="maint-overlay" role="status" aria-live="assertive">
      <div className="maint-card">
        <div className="maint-spinner" aria-hidden="true">🔄</div>
        <div className="tag">Rendszerfrissítés</div>
        <h2>Frissítés folyamatban…</h2>
        <p>{maint.text}</p>
        <div className="maint-bar"><i /></div>
        {sandbox && (
          <div className="maint-test-actions">
            <button
              type="button"
              className="cta maint-test-exit-btn"
              onClick={() => updateSandbox({ maintMain: false, maintTv: false })}
            >
              ✕ Kilépés a tesztből (Frissítés kikapcsolása)
            </button>
          </div>
        )}
        {!sandbox && profile.canTestLab && (
          <div className="maint-test-actions">
            <a className="maint-tester-link" href="/teszteles">
              🧪 Ugrás a Tesztelő Laborba (/teszteles)
            </a>
            <button
              type="button"
              className="maint-test-exit-btn"
              onClick={() => setTesterMaintBypass(true)}
            >
              👁️ Átlépés tesztelőként (csak nekem)
            </button>
          </div>
        )}
      </div>
    </div>
  )
  const maintBypassPill = effectiveMaintBypass && (
    <div className="maint-bypass-pill" role="status">
      <span>🔄 Frissítési képernyő aktív a diákoknak</span>
      <a href="/teszteles">🧪 /teszteles</a>
      <button type="button" onClick={() => setTesterMaintBypass(false)}>Függöny vissza</button>
    </div>
  )

  const curBreakKey =
    s.phase === 'break'
      ? `${z.date}-break-${s.next?.id ?? s.next?.position ?? key}`
      : s.phase === 'lesson'
        ? `${z.date}-lesson-${s.current?.id ?? s.current?.position ?? key}`
        : undefined
  const curJukeboxBreakKey = `${z.date}-${s.phase}-${s.current?.id ?? s.next?.id ?? '0'}`
  const breakTotalSec = s.phase === 'break' ? s.total : undefined
  const vid = musicEnabled && (
    <Suspense fallback={null}>
      <BreakVideo
        sync={musicSync}
        tv={tv}
        soundOn={!!data.settings.sound_enabled && audioOn}
        userMuted={muted}
        audioUnlocked={ctxOn}
        waitForBell={bellRinging || bellPendingTransition}
        schoolId={data.id}
        day={z.date}
        isDj={!tv && profile.isDj}
        djNow={djNow}
        djName={profile.valid ? profile.cleanName : undefined}
      />
    </Suspense>
  )
  const e0 = events[0]
  const restEv = pv && first && until > 0
    ? { icon: /ősz/i.test(s.reason ?? '') ? '🍂' : /tél/i.test(s.reason ?? '') ? '❄️' : /nyár/i.test(s.reason ?? '') ? '☀️' : /tavasz/i.test(s.reason ?? '') ? '🌷' : '😴',
        days: Math.floor(until / 86400), hours: Math.floor((until % 86400) / 3600), mins: Math.floor((until % 3600) / 60),
        note: `Ennyi van még hátra a pihenésből! Tanítás újra: ${pvWeekdayLabel}, ${fmtHM(first.start_time)}` }
    : e0 ? { icon: resolveEventStyle(e0.title, e0.kind).icon, days: Math.floor(e0.left / 86400), hours: Math.floor((e0.left % 86400) / 3600), mins: Math.floor((e0.left % 3600) / 60), note: e0.title } : undefined
  const restBox = (tv || layoutMode === 'classic') && s.phase === 'closed' && data.settings.rest_mode !== false && <Suspense fallback={null}><RestMode tv={tv} schoolId={data.id} reason={s.reason} day={z.date} ev={restEv} sound={!!data.settings.sound_enabled && audioOn} /></Suspense>
  const pollCard = poll && <PollCard poll={poll} counts={counts} tv={tv} qr={tv ? pollQr : undefined} />
  const brandLogoContent = (
    <>
      <span className="brand-logo-wrap">
        <img
          className="logo"
          src={resolveBrandLogoUrl(data.settings.logo_url)}
          alt=""
          decoding="async"
          onError={e => {
            const wrap = e.currentTarget.parentElement
            if (wrap) wrap.style.display = 'none'
            else e.currentTarget.style.display = 'none'
          }}
        />
        {showBrandHoliday && <SantaHatSvg />}
      </span>
      <span className="brand-word">
        {showBrandHoliday && APP_NAME.endsWith('l') ? (
          <>
            {APP_NAME.slice(0, -1)}
            <span className="brand-stocking-letter">
              {APP_NAME.slice(-1)}
              <ChristmasStockingSvg />
            </span>
          </>
        ) : (
          APP_NAME
        )}
      </span>
    </>
  )

  // ==================== TV / DISPLAY NÉZET (FIX 100SVH, GÖRGETÉS NÉLKÜL) ====================
  if (tv) {
    if (isTvWeekend) {
      return (
        <>
          <main className={`tv tv-weekend-mode${isUpdating ? ' is-updating' : ''}`}>
            <header className="tv-hdr">
              <div className="tv-hdr-left">
                <span className="brand">
                  {brandLogoContent}
                  {advent.litCandles > 0 && <AdventWreathIcon litCount={advent.litCandles} size="sm" />}
                </span>
                <div className="date">{dateText}</div>
                {wx && (
                  <div className="wx">
                    <span>{WX(wx.c, isNight)[0]}</span>
                    <b>{wx.t}°C, {WX(wx.c, isNight)[1]}</b>
                    <small>{data.settings.weather_city} ({wx.min}–{wx.max}°C, 💧{wx.p}%)</small>
                  </div>
                )}
              </div>

              <HeaderClock text={!data.settings.tv_show_seconds ? hms(z.secs).slice(0, 5) : hms(z.secs)} />

              <div className="tv-hdr-right">
                <div className="tools">
                  {offline && <span className="pill">Offline mód</span>}
                </div>
              </div>
            </header>

            <section className="tv-weekend">
              <div className="panel tv-weekend-card">
                <h1>Hétvége van</h1>
              </div>
            </section>

            {overlay}
          </main>
          {maintPrepBanner}
          {maintOverlay}
          {maintBypassPill}
          {fx && <Fx phase={s.phase} bellKey={key} elapsed={s.elapsed} day={z.date} tv={tv} wx={wx?.c} night={isNight} sound={false} festiveSnow={advent.state.snowEnabled && !potato} />}
          {isNewYearWindow && (
            <Suspense fallback={null}>
              <NewYearEffect date={z.date} secs={z.secs} tv={tv} enabled={fx && !potato} sound={false} preview={nyePreviewActive} />
            </Suspense>
          )}
        </>
      )
    }

    return (
      <>
        {showXmasAfterDec5 && (
          <Suspense fallback={null}>
            <PeekingSantaBg enabled={showXmasAfterDec5} fastPreview={xmasPreviewActive} />
          </Suspense>
        )}
        <main className={`tv${isUpdating ? ' is-updating' : ''}`}>
          <header className="tv-hdr">
            <div className="tv-hdr-left">
              <span className="brand">
                {brandLogoContent}
                {advent.litCandles > 0 && <AdventWreathIcon litCount={advent.litCandles} size="sm" />}
              </span>
              <div className="date">{dateText}</div>
              {wx && (
                <div className="wx">
                  <span>{WX(wx.c, isNight)[0]}</span>
                  <b>{wx.t}°C, {WX(wx.c, isNight)[1]}</b>
                  <small>{data.settings.weather_city} ({wx.min}–{wx.max}°C, 💧{wx.p}%)</small>
                </div>
              )}
            </div>

            <HeaderClock text={!data.settings.tv_show_seconds ? hms(z.secs).slice(0, 5) : hms(z.secs)} />

            <div className="tv-hdr-right">
              {offline && (
                <div className="tools">
                  <span className="pill">Offline mód</span>
                </div>
              )}
              {showTvInstallLink && (
                <a href="/telepites" className="tv-install-box">
                  <small>📲 Telepítsd telefonra</small>
                  <b>{tvInstallUrlLabel}</b>
                </a>
              )}
            </div>
          </header>

          <div className="tv-main">
            <section className={`panel now ${s.phase}${lastMinuteGlow ? ' vip-last-min' : ''}`}>
              <Ring s={s} lastMin={lastMinuteGlow} christmas={isXmasSkin} />
              {isXmasSkin && (s.phase === 'lesson' || s.phase === 'break' || s.phase === 'before') && (
                <div className="xmas-bar" aria-hidden="true"><i style={{ width: `${Math.round(s.progress * 100)}%` }} /></div>
              )}
              {data.settings.tv_show_next && (
                pv && first
                  ? <NextDay label={pvWeekdayLabel} time={fmtHM(first.start_time)} until={until} />
                  : <Next s={s} secs={z.secs} />
              )}
            </section>

            <section className="tvside">
              {changesBox}
              {T.length > 0 ? (
                <>
                  {vid ? (
                    <div className="tv-vid-row">
                      {vid}
                      {pollCard || bells}
                    </div>
                  ) : (
                    (bells || pollCard || stats) && (
                      <div className={`tv-top-row${(!bells || !(pollCard || stats)) ? ' single' : ''}`}>
                        {bells}
                        {pollCard || stats}
                      </div>
                    )
                  )}
                  <div className="tv-subgrid">
                    {!vid && lunchBox}
                    <VibePanel counts={vibeCounts} onSend={sendVibe} cooldown={vibeCooldown} tv christmas={isFestiveVibes} />
                    <Jukebox schoolId={data.id} day={z.date} breakKey={curJukeboxBreakKey} tv playedIds={musicSync.startedWishIds} nowPlayingId={musicSync.nowPlayingWishId} />
                    {tvInfoCard}
                  </div>
                </>
              ) : (
                <>
                  {pollCard}
                  {partnersBox}
                  {restBox || (events[0] && evCard(events[0], 0))}
                  <div className="tv-subgrid">
                    {offCard}
                    <VibePanel counts={vibeCounts} onSend={sendVibe} cooldown={vibeCooldown} tv christmas={isFestiveVibes} />
                    <Jukebox schoolId={data.id} day={z.date} breakKey={curJukeboxBreakKey} tv playedIds={musicSync.startedWishIds} nowPlayingId={musicSync.nowPlayingWishId} />
                    {tvInfoCard}
                  </div>
                </>
              )}
            </section>
          </div>

          <div className="tv-bottom">
            {strip && <div className="stripbox">{strip}</div>}
            {note && (
              <section className="ticker">
                <span>Közlemény</span>
                {note.images[0] && !brokenNoticeImgs[note.images[0]] && (
                  <img
                    className="ticker-thumb"
                    src={note.images[0]}
                    alt=""
                    referrerPolicy="no-referrer"
                    onError={() => setBrokenNoticeImgs(prev => ({ ...prev, [note.images[0]]: true }))}
                  />
                )}
                <div key={note.id} className="ticker-body flash">
                  <TvMarquee
                    measureKey={`${note.id}:${note.text}`}
                    speedPxPerSec={84}
                    gapPx={76}
                    separator="•"
                  >
                    {flattenTickerText(note.text || (note.author ? `💬 ${note.author} képes közleménye` : '💬 Képes közlemény'))}
                  </TvMarquee>
                </div>
              </section>
            )}
          </div>

          {overlay}
        </main>
        {showXmasAfterDec5 && (
          <Suspense fallback={null}>
            <FlyingSleighTop enabled={showXmasAfterDec5} fastPreview={xmasPreviewActive} />
          </Suspense>
        )}
        {autoUpdate.countdownSec !== null && (
        <div className="auto-update-banner" role="status" aria-live="polite">
          <span>🔄 Új SuliBell verzió érkezett – frissítés {autoUpdate.countdownSec} mp múlva…</span>
          {!tv && (
            <button type="button" onClick={autoUpdate.reloadNow}>
              Frissítés most
            </button>
          )}
        </div>
      )}
      {maintPrepBanner}
      {maintOverlay}
      {maintBypassPill}
        {!effectivePotato && <VibeOverlay floats={vibeFloats} />}
        {fx && <Fx phase={s.phase} bellKey={key} elapsed={s.elapsed} day={z.date} tv={tv} wx={wx?.c} night={isNight} sound={!!data.settings.sound_enabled && audioOn} festiveSnow={effectiveSnow} />}
        <Celebrate enabled={fx} sound={!!data.settings.sound_enabled && audioOn} phase={s.phase} elapsed={s.elapsed} day={z.date} awayDays={awayDays} events={events} allowEasterEggs={false} />
        {isNewYearWindow && (
          <Suspense fallback={null}>
            <NewYearEffect date={z.date} secs={z.secs} tv={tv} enabled={fx && !effectivePotato} sound={!!data.settings.sound_enabled && audioOn} preview={nyePreviewActive} />
          </Suspense>
        )}
        {fx && <FinalCount phase={s.phase} remaining={Math.ceil(s.remaining)} />}
        {fx && <BellFlash bellKey={key} elapsed={s.elapsed} day={z.date} phase={s.phase} label={s.current?.label} />}
      </>
    )
  }

  // ==================== NORMÁL (BENTO DASHBOARD) NÉZET ====================
  return (
    <>
      {showXmasAfterDec5 && (
        <Suspense fallback={null}>
          <PeekingSantaBg enabled={showXmasAfterDec5} fastPreview={xmasPreviewActive} />
        </Suspense>
      )}
      <main className={`bento-app${isUpdating ? ' is-updating' : ''}`}>
        <header className="bento-hdr">
          <div className="hdr-brand-col">
            <span className="brand">
              {brandLogoContent}
              {advent.unlocked.hasSurvivorBadge && (
                <span className="survivor-pill" title="2026. dec. 24. — Exkluzív adventi jelvény">
                  🏅 Téli Túlélő ’26
                </span>
              )}
            </span>
            <div className="hdr-meta">
              <div className="date">{dateText}</div>
              {wx && (
                <div className="wx">
                  <span>{WX(wx.c, isNight)[0]}</span>
                  <b>{wx.t}°C, {WX(wx.c, isNight)[1]}</b>
                  <small>{data.settings.weather_city} ({wx.min}–{wx.max}°C, 💧{wx.p}%)</small>
                </div>
              )}
            </div>
          </div>

          <HeaderClock text={hms(z.secs)} />

          <div className="tools">
            {offline && <span className="pill">Offline mód</span>}
            {data.settings.sound_enabled && (
              <button className={muted ? 'cta' : ''} onClick={toggleMute}>{muted ? '🔊 Hang bekapcsolása' : '🔇 Hang letiltása'}</button>
            )}
            <button className={hasMySchedule ? 'on' : ''} onClick={() => setMyModalOpen(true)} title="Saját tantárgyak és termek beállítása">📚 Saját óráim</button>
            <NotifyButton schoolId={data.id} />
            {data.settings.particles !== false && (
              <button className={fxOn && !potato ? 'on' : ''} onClick={() => { const v = !fxOn; localStorage.setItem('fx', v ? '1' : '0'); setFxOn(v) }} title="Háttéreffektek">✨</button>
            )}
            <button type="button" className={`potato-btn${potato ? ' on' : ''}`} onClick={togglePotato} title={potato ? 'Potato / Ratyi PC mód kikapcsolása' : 'Potato / Ratyi PC mód: minden nehéz effekt, átlátszóság és animáció kikapcsolása a maximális sebességért'}>🥔 {potato ? 'Potato: BE' : 'Potato PC'}</button>
            <button
              type="button"
              className={`adv-hdr-btn${advent.availableCount > 0 ? ' has-new' : ''}${advent.activeTheme !== 'off' ? ' on' : ''}`}
              onClick={() => setAdventModal({ open: true, tab: 'calendar' })}
              title={`Adventi Kalendárium (Nov. 29. – Dec. 24.) • ${advent.litCandles}/4 gyertya ég`}
            >
              <span aria-hidden="true">🎁</span>
              <span>Advent</span>
              <AdventWreathIcon litCount={advent.litCandles} size="sm" />
              {advent.availableCount > 0 && <b className="adv-dot">{advent.availableCount}</b>}
            </button>
            {data.settings.particles !== false && !potato && (
              <button
                type="button"
                className={`snow-hdr-btn${advent.state.snowEnabled ? ' on' : ''}`}
                onClick={() => handleToggleSnow()}
                title={advent.state.snowEnabled ? 'Hóesés effekt kikapcsolása' : 'Hóesés háttéreffekt bekapcsolása'}
                aria-label="Hóesés háttéreffekt kapcsolása"
              >
                ❄️
              </button>
            )}
            <button
              type="button"
              className={`layout-btn${layoutMode === 'tabbed' ? ' on' : ''}`}
              onClick={toggleLayoutMode}
              title={
                layoutMode === 'tabbed'
                  ? 'Visszaváltás a klasszikus, egyoldalas nézetre (elmentve a böngészőben)'
                  : 'Váltás a gyorsabb, többmenüs nézetre (elmentve a böngészőben)'
              }
            >
              {layoutMode === 'tabbed' ? '🧩 Sima nézet' : '📑 Menüs nézet'}
            </button>
            <button onClick={() => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; localStorage.setItem('theme', t); setTheme(t) }}>Téma</button>
            {effectiveChampTier && (
              <span
                className={`champ-badge hdr ${effectiveChampTier}`}
                title={effectiveChampTier === 'monthly' ? 'Aktív Havi Nagy Győztes jutalomkeret' : 'Aktív Heti Nagy Győztes jutalomkeret'}
              >
                {effectiveChampTier === 'monthly' ? '💎 Havi Bajnok' : '🏆 Heti Bajnok'}
              </span>
            )}
            {profile.hasStaffAccess && (
              <button
                type="button"
                className="staff-hdr-btn"
                onClick={() => setQuickAdminOpen(true)}
                title={profile.isAdmin ? 'Admin Gyorsmenü megnyitása' : 'Moderátor gyorsmenü megnyitása'}
              >
                {profile.isAdmin ? '🛡️ Admin' : '⚔️ Moderátor'}
              </button>
            )}
            <button
              type="button"
              className={`profile-hdr-btn${profile.valid ? ' on' : ''}`}
              onClick={() => setProfileModalOpen(true)}
              title={profile.valid ? `Játékosprofil: ${profile.cleanName} (kattints a módosításhoz)` : 'Központi játékosprofil beállítása'}
            >
              {profile.valid ? `👤 ${profile.cleanName}` : '👤 Név megadása'}
            </button>
            <button
              type="button"
              className={`vip-hdr-btn${vip.status.active ? ' on' : ''}`}
              onClick={openVipCode}
              title={vip.status.active ? 'VIP Extrák & Támogatók fala' : 'VIP kód feloldása & Támogatók fala'}
              aria-label={vip.status.active ? 'VIP Extrák megnyitása' : 'VIP feloldás megnyitása'}
            >
              {vip.status.active ? '👑' : '🔑'}
            </button>
          </div>
        </header>

        {layoutMode === 'classic' ? (
          /* KLASSZIKUS (SIMA) 3 OSZLOPOS BENTO MŰSZERFAL — MENÜK NÉLKÜL */
          <div className="dash-grid">
            {/* 1. OSZLOP (BAL): Fő visszaszámláló + Napsáv + Gyors statisztika + Következő csengetések */}
            <div className="dash-col col-hero">
              <section className={`panel now ${s.phase}${lastMinuteGlow ? ' vip-last-min' : ''}`}>
                <div className="now-head">
                  <div className="tag" style={{ marginBottom: 0 }}>Most</div>
                  {betaZenClock && (
                    <button
                      type="button"
                      className="zen-clock-btn"
                      onClick={zenAnim.openFocus}
                      title="Teljes képernyős, zavaró panelektől mentes Zen óra megnyitása"
                    >
                      🧘 Zen óra{sandbox && !betaLiveIds.has('zen-clock-mode') ? ' • BÉTA' : ''}
                    </button>
                  )}
                </div>
                <Ring s={s} my={myCur} lastMin={lastMinuteGlow} christmas={isXmasSkin} />
                {isXmasSkin && (s.phase === 'lesson' || s.phase === 'break' || s.phase === 'before') && (
                  <div className="xmas-bar" aria-hidden="true"><i style={{ width: `${Math.round(s.progress * 100)}%` }} /></div>
                )}
                {pv && first
                  ? <NextDay label={pvWeekdayLabel} time={fmtHM(first.start_time)} until={until} />
                  : <Next s={s} secs={z.secs} my={myNext} />}
                <SupporterTicker supporters={sup.withMessages} onOpenWall={openSupporterWall} />
                {strip && <div className="hero-strip">{strip}</div>}
                {stats && <div className="hero-stats">{stats}</div>}
                {bells}
              </section>
            </div>

            {/* 2. OSZLOP (KÖZÉP): Mai napirend, változások, szüneti zene / pihenő mód, heti áttekintés */}
            <div className="dash-col col-schedule">
              {changesBox}
              {vid}
              {restBox}

              <WinterBreakStrip
                serverDate={advent.serverDate}
                schoolDaysLeft={winterBreak.schoolDaysLeft}
                hoursLeft={winterBreak.hoursLeft}
                isLastDay={winterBreak.isLastDay}
                started={winterBreak.started}
                onOpenAdvent={openAdventCalendar}
              />

              {L.length > 0 && (
                <section className="panel board">
                  <div className="board-top">
                    <div>
                      <div className="tag" style={{ marginBottom: 4 }}>{s.phase === 'closed' ? 'Következő tanítási nap' : 'Mai napirend'}</div>
                      <h2>{tl.name}</h2>
                    </div>
                    <button type="button" className="my-btn" onClick={() => setMyModalOpen(true)}>
                      ✏️ {hasMySchedule ? 'Óráim szerkesztése' : 'Saját órák megadása'}
                    </button>
                  </div>
                  <p className="meta">
                    {s.phase === 'closed' && pv ? `${pvFullLabel}, ` : ''}
                    {L.length} óra ({fmtHM(L[0].start_time)} – {fmtHM(L[L.length - 1].end_time)})
                  </p>
                  <ol>
                    {L.map((l: any, i: number) => {
                      const nx = L[i + 1]
                      const isCanc = s.phase !== 'closed' && cancelledIds.has(l.id)
                      const cls = isCanc ? 'cancelled' : s.current?.id === l.id ? 'now' : s.next?.id === l.id ? 'upnext' : s.phase !== 'closed' && z.secs >= toSec(l.end_time) ? 'past' : ''
                      const gap = nx ? Math.round((toSec(nx.start_time) - toSec(l.end_time)) / 60) : 0
                      const inBreak = s.phase === 'break' && s.next?.id === nx?.id
                      const custom = formatMyLesson(l, getEntry(boardWeekday, l.position))
                      return (
                        <Fragment key={l.id}>
                          <li className={`l ${cls} ${custom.isFree || isCanc ? 'free' : ''}`} style={p(cls === 'now')}>
                            <div className="l-main">
                              <b>{custom.title}</b>
                              {custom.sub && <small className="l-orig">{custom.sub}</small>}
                              {custom.room && <span className="room-pill">📍 {fmtRoom(custom.room)}</span>}
                            </div>
                            <span className="t">{fmtHM(l.start_time)} – {fmtHM(l.end_time)}</span>
                            <span className="chip">{CHIP[cls] ?? (custom.isFree ? 'elmarad' : '')}</span>
                          </li>
                          {gap > 0 && <li className={`g ${inBreak ? 'nowb' : ''}`} style={p(inBreak)}>{gap} perc szünet</li>}
                        </Fragment>
                      )
                    })}
                  </ol>
                </section>
              )}

              <section className="panel week-panel">
                <div className="tag">E heti naptár</div>
                <div className="week">
                  {week.map(w => (
                    <div key={w.date} className={`wd ${w.date === z.date ? 'today' : ''} ${w.dim ? 'off' : ''}`}>
                      <b>{dayName(w.date, { weekday: 'long' })}</b>
                      <small>{dayName(w.date, { month: 'long', day: 'numeric' })}</small>
                      {w.info && <span>{w.info}</span>}
                    </div>
                  ))}
                </div>
                {yearBox}
              </section>

              {lunchBox}

              {notes.length > 0 && (
                <section className="panel">
                  <div className="tag">Közlemények</div>
                  {notes.slice(0, 4).map(n => {
                    const imgs = n.images.filter(u => !brokenNoticeImgs[u])
                    return (
                      <div className="notice" key={n.id}>
                        {n.text && <p className="notice-text">{n.text}</p>}
                        {!n.text && n.author && <div className="notice-meta">💬 {n.author}</div>}
                        {imgs.length > 0 && (
                          <div className={`notice-media${imgs.length > 1 ? ' multi' : ''}`}>
                            {imgs.map(url => (
                              <button
                                key={url}
                                type="button"
                                className="notice-img-btn"
                                onClick={() => setPreviewNoticeImg(url)}
                                title="Kattints a nagyításhoz"
                              >
                                <img
                                  src={url}
                                  alt={n.text || 'Közlemény képe'}
                                  loading="lazy"
                                  referrerPolicy="no-referrer"
                                  onError={() => setBrokenNoticeImgs(prev => ({ ...prev, [url]: true }))}
                                />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </section>
              )}

              <Daily day={z.date} />

              {(events.length > 0 || offCard) && (
                <section className="events-side">
                  <div className="tag wide">Közelgő szünetek és ünnepek</div>
                  <div className="events">
                    {events.map(evCard)}
                    {offCard}
                  </div>
                </section>
              )}
            </div>

            {/* 3. OSZLOP (JOBB): Ko-fi Támogatás, Élő Hangulatfal, Zenegép, Mini-Aréna, Szavazás */}
            <div className="dash-col col-side">
              {kofiBox}
              <VibePanel counts={vibeCounts} onSend={sendVibe} cooldown={vibeCooldown} christmas={isFestiveVibes} />
              <PlayerProfileCard schoolId={data.id} compact />

              <Jukebox schoolId={data.id} day={z.date} breakKey={curJukeboxBreakKey} sound={!!data.settings.sound_enabled && audioOn} christmas={isXmasSkin} playedIds={musicSync.startedWishIds} nowPlayingId={musicSync.nowPlayingWishId} djNow={djNow} />

              <Suspense fallback={null}>
                <Arena schoolId={data.id} day={z.date} phase={s.phase} breakKey={curBreakKey} breakTotalSec={breakTotalSec} sound={!!data.settings.sound_enabled && audioOn} />
              </Suspense>

              <a className="panel gamestore-home-cta" href="/jatektar">
                <span>🕹️</span>
                <div>
                  <b>SuliBell Játéktár</b>
                  <small>Nagyobb PC-s és mobilos játékok külön oldalakon →</small>
                </div>
              </a>

              {pollCard}
              {partnersBox}
              <Suspense fallback={null}><FeedbackPanel /></Suspense>
            </div>
          </div>
        ) : (
          <>
        {/* Felső menüsáv: külön oldalakra bontva a gyorsabb, lagg-mentes működésért */}
        <nav className="app-nav" aria-label="Oldal menü">
          <button
            type="button"
            className={`nav-tab${activeTab === 'home' ? ' on' : ''}`}
            aria-current={activeTab === 'home' ? 'page' : undefined}
            onClick={() => navigateTab('home')}
          >
            <span className="nav-ico" aria-hidden="true">⏱️</span>
            <span>Főoldal</span>
          </button>
          <button
            type="button"
            className={`nav-tab${activeTab === 'schedule' ? ' on' : ''}`}
            aria-current={activeTab === 'schedule' ? 'page' : undefined}
            onClick={() => navigateTab('schedule')}
          >
            <span className="nav-ico" aria-hidden="true">📅</span>
            <span>Órarend</span>
            {chgs.length > 0 && <b className="nav-badge warn">{chgs.length}</b>}
          </button>
          <button
            type="button"
            className={`nav-tab${activeTab === 'games' ? ' on' : ''}`}
            aria-current={activeTab === 'games' ? 'page' : undefined}
            onClick={() => navigateTab('games')}
          >
            <span className="nav-ico" aria-hidden="true">🎮</span>
            <span>Játékok</span>
            {(s.phase === 'break' || s.phase === 'closed') && (
              <b className="nav-badge live">{s.phase === 'closed' ? 'Pihi' : 'Szünet'}</b>
            )}
          </button>
          <button
            type="button"
            className={`nav-tab${activeTab === 'media' ? ' on' : ''}`}
            aria-current={activeTab === 'media' ? 'page' : undefined}
            onClick={() => navigateTab('media')}
          >
            <span className="nav-ico" aria-hidden="true">🎵</span>
            <span>Zenegép</span>
            {s.phase === 'break' && <b className="nav-badge live">ÉLŐ</b>}
          </button>
        </nav>

        {/* Kompakt élő visszaszámláló sáv az aloldalakon, hogy minden menüben látszódjon a csengő */}
        {activeTab !== 'home' && (() => {
          const curCustom = s.phase === 'lesson' ? formatMyLesson(s.current, myCur) : null
          const miniTitle = s.phase === 'lesson' ? (curCustom?.title || s.current!.label) : (s.reason || TITLE[s.phase])
          const isLive = s.phase === 'lesson' || s.phase === 'break' || s.phase === 'before'
          return (
            <div className={`mini-bell-bar ${s.phase}`}>
              <div className="mini-bell-left">
                <i className="mini-dot" aria-hidden="true" />
                <b>{miniTitle}</b>
                {isLive && (
                  <span className="mini-count">
                    {fmtCount(s.remaining)} <small>{s.phase === 'before' ? 'az 1. óráig' : 'a csengetésig'}</small>
                  </span>
                )}
              </div>
              <button type="button" className="mini-home-btn" onClick={() => navigateTab('home')}>
                ← Nagy óra
              </button>
            </div>
          )
        })()}

        {/* 1. MENÜ: FŐOLDAL (Ultragyors: Visszaszámláló + Téli szünet + Változások/Ebéd/Közlemény + Ko-fi) */}
        {activeTab === 'home' && (
          <div className="home-grid">
            <div className="dash-col col-hero">
              <section className={`panel now ${s.phase}${lastMinuteGlow ? ' vip-last-min' : ''}`}>
                <div className="now-head">
                  <div className="tag" style={{ marginBottom: 0 }}>Most</div>
                  {betaZenClock && (
                    <button
                      type="button"
                      className="zen-clock-btn"
                      onClick={zenAnim.openFocus}
                      title="Teljes képernyős, zavaró panelektől mentes Zen óra megnyitása"
                    >
                      🧘 Zen óra{sandbox && !betaLiveIds.has('zen-clock-mode') ? ' • BÉTA' : ''}
                    </button>
                  )}
                </div>
                <Ring s={s} my={myCur} lastMin={lastMinuteGlow} christmas={isXmasSkin} />
                {isXmasSkin && (s.phase === 'lesson' || s.phase === 'break' || s.phase === 'before') && (
                  <div className="xmas-bar" aria-hidden="true"><i style={{ width: `${Math.round(s.progress * 100)}%` }} /></div>
                )}
                {pv && first
                  ? <NextDay label={pvWeekdayLabel} time={fmtHM(first.start_time)} until={until} />
                  : <Next s={s} secs={z.secs} my={myNext} />}
                <SupporterTicker supporters={sup.withMessages} onOpenWall={openSupporterWall} />
                {strip && <div className="hero-strip">{strip}</div>}
                {stats && <div className="hero-stats">{stats}</div>}
                {bells}
              </section>
            </div>

            <div className="dash-col col-home-side">
              <WinterBreakStrip
                serverDate={advent.serverDate}
                schoolDaysLeft={winterBreak.schoolDaysLeft}
                hoursLeft={winterBreak.hoursLeft}
                isLastDay={winterBreak.isLastDay}
                started={winterBreak.started}
                onOpenAdvent={openAdventCalendar}
              />

              {changesBox}
              {lunchBox}

              {notes.length > 0 && (
                <section className="panel">
                  <div className="tag">Közlemények</div>
                  {notes.slice(0, 4).map(n => {
                    const imgs = n.images.filter(u => !brokenNoticeImgs[u])
                    return (
                      <div className="notice" key={n.id}>
                        {n.text && <p className="notice-text">{n.text}</p>}
                        {!n.text && n.author && <div className="notice-meta">💬 {n.author}</div>}
                        {imgs.length > 0 && (
                          <div className={`notice-media${imgs.length > 1 ? ' multi' : ''}`}>
                            {imgs.map(url => (
                              <button
                                key={url}
                                type="button"
                                className="notice-img-btn"
                                onClick={() => setPreviewNoticeImg(url)}
                                title="Kattints a nagyításhoz"
                              >
                                <img
                                  src={url}
                                  alt={n.text || 'Közlemény képe'}
                                  loading="lazy"
                                  referrerPolicy="no-referrer"
                                  onError={() => setBrokenNoticeImgs(prev => ({ ...prev, [url]: true }))}
                                />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </section>
              )}

              {/* Ko-fi marad a főoldalon, hogy rögtön felkeltse a figyelmet */}
              {kofiBox}

              {/* Élő Hangulat- és Reakciófal a főoldalon */}
              <VibePanel counts={vibeCounts} onSend={sendVibe} cooldown={vibeCooldown} christmas={isFestiveVibes} />

              {/* A nap gondolata / érdekesség a főoldalon */}
              <Daily day={z.date} />

              {/* Közelgő szünetek és ünnepek a főoldalon */}
              {(events.length > 0 || offCard) && (
                <section className="events-side">
                  <div className="tag wide">Közelgő szünetek és ünnepek</div>
                  <div className="events">
                    {events.map(evCard)}
                    {offCard}
                  </div>
                </section>
              )}

              {/* Társoldalak és hasznos linkek a főoldalon */}
              {partnersBox}

              {/* Hibajelentés & Ötletek a főoldalon */}
              <Suspense fallback={null}><FeedbackPanel /></Suspense>

              <section className="panel quick-nav-card">
                <div className="tag" style={{ marginBottom: 8 }}>🚀 Gyors ugrás más menükre</div>
                <div className="quick-nav-btns">
                  <button type="button" onClick={() => navigateTab('schedule')}>
                    <span>📅</span>
                    <div>
                      <b>Órarend &amp; Naptár</b>
                      <small>{L.length > 0 ? `${L.length} óra • vízszintes órarend & heti rend` : 'Vízszintes heti naptár'}</small>
                    </div>
                    <i>→</i>
                  </button>
                  <button type="button" onClick={() => navigateTab('games')}>
                    <span>🎮</span>
                    <div>
                      <b>Játékok &amp; Szavazás</b>
                      <small>{s.phase === 'closed' ? 'Snake / ünnepi játék + Mini-Aréna' : 'Szüneti Mini-Aréna & Szavazás'}</small>
                    </div>
                    <i>→</i>
                  </button>
                  <button type="button" onClick={() => navigateTab('media')}>
                    <span>🎵</span>
                    <div>
                      <b>Szüneti Zenegép</b>
                      <small>{s.phase === 'break' ? 'Szünet van — nyisd meg a lejátszót!' : 'Kívánságlista & szavazás'}</small>
                    </div>
                    <i>→</i>
                  </button>
                  <a className="quick-nav-link" href="/jatektar">
                    <span>🕹️</span>
                    <div>
                      <b>SuliBell Játéktár</b>
                      <small>Nagyobb PC-s és mobilos játékok külön oldalakon</small>
                    </div>
                    <i>→</i>
                  </a>
                </div>
              </section>
            </div>
          </div>
        )}

        {/* 2. MENÜ: VÍZSZINTES ÓRAREND & NAPTÁR */}
        {activeTab === 'schedule' && (
          <div className="page-schedule-h">
            <WinterBreakStrip
              serverDate={advent.serverDate}
              schoolDaysLeft={winterBreak.schoolDaysLeft}
              hoursLeft={winterBreak.hoursLeft}
              isLastDay={winterBreak.isLastDay}
              started={winterBreak.started}
              onOpenAdvent={openAdventCalendar}
            />

            {changesBox}

            {L.length > 0 && (
              <section className="panel board board-horiz">
                <div className="board-top">
                  <div>
                    <div className="tag" style={{ marginBottom: 4 }}>{s.phase === 'closed' ? 'Következő tanítási nap' : 'Mai napirend'}</div>
                    <h2>{tl.name}</h2>
                  </div>
                  <button type="button" className="my-btn" onClick={() => setMyModalOpen(true)}>
                    ✏️ {hasMySchedule ? 'Óráim szerkesztése' : 'Saját órák megadása'}
                  </button>
                </div>
                <p className="meta">
                  {s.phase === 'closed' && pv ? `${pvFullLabel}, ` : ''}
                  {L.length} óra ({fmtHM(L[0].start_time)} – {fmtHM(L[L.length - 1].end_time)})
                </p>
                <ol className="horiz-lessons">
                  {L.map((l: any, i: number) => {
                    const nx = L[i + 1]
                    const isCanc = s.phase !== 'closed' && cancelledIds.has(l.id)
                    const cls = isCanc ? 'cancelled' : s.current?.id === l.id ? 'now' : s.next?.id === l.id ? 'upnext' : s.phase !== 'closed' && z.secs >= toSec(l.end_time) ? 'past' : ''
                    const gap = nx ? Math.round((toSec(nx.start_time) - toSec(l.end_time)) / 60) : 0
                    const inBreak = s.phase === 'break' && s.next?.id === nx?.id
                    const custom = formatMyLesson(l, getEntry(boardWeekday, l.position))
                    return (
                      <Fragment key={l.id}>
                        <li className={`l ${cls} ${custom.isFree || isCanc ? 'free' : ''}`} style={p(cls === 'now')}>
                          <div className="lh-top">
                            <span className="t">{fmtHM(l.start_time)} – {fmtHM(l.end_time)}</span>
                            <span className="chip">{CHIP[cls] ?? (custom.isFree ? 'elmarad' : '')}</span>
                          </div>
                          <div className="l-main">
                            <b>{custom.title}</b>
                            {custom.sub && <small className="l-orig">{custom.sub}</small>}
                            {custom.room && <span className="room-pill">📍 {fmtRoom(custom.room)}</span>}
                          </div>
                        </li>
                        {gap > 0 && (
                          <li className={`g ${inBreak ? 'nowb' : ''}`} style={p(inBreak)} title={`${gap} perc szünet`}>
                            <span>{gap}p</span>
                          </li>
                        )}
                      </Fragment>
                    )
                  })}
                </ol>
              </section>
            )}

            <section className="panel week-panel week-horiz">
              <div className="tag">E heti naptár</div>
              <div className="week">
                {week.map(w => (
                  <div key={w.date} className={`wd ${w.date === z.date ? 'today' : ''} ${w.dim ? 'off' : ''}`}>
                    <b>{dayName(w.date, { weekday: 'long' })}</b>
                    <small>{dayName(w.date, { month: 'long', day: 'numeric' })}</small>
                    {w.info && <span>{w.info}</span>}
                  </div>
                ))}
              </div>
              {yearBox}
            </section>

            {lunchBox}
          </div>
        )}

        {/* 3. MENÜ: JÁTÉKOK (Lazy-loaded, csak itt fut az Aréna, Snake és Szavazás) */}
        {activeTab === 'games' && (
          <Suspense fallback={<section className="panel page-loading">🎮 Játékok betöltése…</section>}>
            <GamesPage
              schoolId={data.id}
              day={z.date}
              phase={s.phase}
              reason={s.reason}
              breakKey={curBreakKey}
              breakTotalSec={breakTotalSec}
              sound={!!data.settings.sound_enabled && audioOn}
              restEnabled={data.settings.rest_mode !== false}
              restEv={restEv}
            />
          </Suspense>
        )}

        {/* 4. MENÜ: ZENEGÉP (Lazy-loaded, csak itt fut a Jukebox és a BreakVideo zenelejátszó) */}
        {activeTab === 'media' && (
          <Suspense fallback={<section className="panel page-loading">🎵 Zenegép betöltése…</section>}>
            <MediaPage
              schoolId={data.id}
              day={z.date}
              tz={data.settings.timezone}
              phase={s.phase}
              secs={z.secs}
              breakKey={curJukeboxBreakKey}
              musicWindows={musicWindows}
              breakMusicEnabled={data.settings.break_videos !== false}
              sound={!!data.settings.sound_enabled && audioOn}
              userMuted={muted}
              audioUnlocked={ctxOn}
              waitForBell={bellRinging || bellPendingTransition}
              liveSync={!sandbox}
              christmas={isXmasSkin}
              extraRadioTracks={customRadio}
              djNow={djNow}
              isDj={profile.isDj}
              djName={profile.valid ? profile.cleanName : undefined}
              sandboxDemo={mediaSandboxDemo}
            />
          </Suspense>
        )}
          </>
        )}

        <footer className="foot">
          <nav className="foot-links" aria-label="Oldallinkek">
            {!standalone && (
              <a
                href="/telepites"
                onClick={installEv ? async e => { e.preventDefault(); installEv.prompt(); await installEv.userChoice; setInstallEv(null) } : undefined}
              >
                Telepítés
              </a>
            )}
            <a href="/extrak">Extrák</a>
            <a href="/jatektar">Játéktár</a>
            <a href="/tananyagok">Tananyagok</a>
            <a href={DISCORD_INVITE_URL} target="_blank" rel="noopener noreferrer">
              Discord
            </a>
            {poll && <a href="/szavazas">Szavazás</a>}
            {!sandbox && profile.canTestLab && <a href="/teszteles">Tesztlabor</a>}
            {sandbox && <a href="/">Főoldal</a>}
            {profile.isAdmin && <a href="/admin">Adminisztráció</a>}
          </nav>
          <nav className="foot-legal" aria-label="Jogi információk">
            <a href="/aszf">ÁSZF</a>
            <a href="/adatvedelem">Adatkezelés</a>
            <a href="/impresszum">Impresszum</a>
          </nav>
          <div className="foot-meta">
            {data.settings.site_version && <span className="ver">Verzió {data.settings.site_version}</span>}
            {data.settings.version_note && <span>{data.settings.version_note}</span>}
            <span className="copy">© 2026 Finta Benjámin • SuliBell • Minden jog fenntartva (All Rights Reserved)</span>
          </div>
        </footer>
        {(betaHexCica || data.settings.ask_enabled) && (
          <Suspense fallback={null}>
            <Ask
              hexEnabled={betaHexCica}
              askEnabled={!!data.settings.ask_enabled}
              phase={s.phase}
              soon={!!s.soon}
              radioPlaying={Boolean(musicEnabled && musicSync.current)}
              radioTitle={musicSync.current?.track.title}
              currentLabel={s.phase === 'lesson' ? s.current?.label : undefined}
              sandbox={!!sandbox}
              sandboxMood={sandbox ? sb.simHexMood : null}
              onSandboxMoodChange={sandbox ? mood => updateSandbox({ simHexMood: mood }) : undefined}
            />
          </Suspense>
        )}
        {vipModal.open && (
          <Suspense fallback={null}>
            <VipModal
              open={vipModal.open}
              initialTab={vipModal.tab}
              onClose={() => setVipModal(prev => ({ ...prev, open: false }))}
              kofiUrl={kofiHref}
              customBellUrl={data.settings.bell_sound_url}
              muted={muted}
              vipStatus={vip.status}
              vipPrefs={vip.prefs}
              profileName={profile.valid ? profile.cleanName : ''}
              hasPinSession={profile.hasSession}
              onOpenProfile={() => {
                setVipModal(prev => ({ ...prev, open: false }))
                focusPlayerProfile()
              }}
              onUnlock={vip.unlockWithCode}
              onUpdatePrefs={handleUpdateVipPrefs}
              onResetVip={vip.resetVip}
              supporters={sup.supporters}
              topClass={sup.topClass}
              supportersLoading={sup.loading}
            />
          </Suspense>
        )}
        {adventModal.open && (
          <Suspense fallback={null}>
            <AdventModal
              open={adventModal.open}
              initialTab={adventModal.tab}
              onClose={() => setAdventModal(prev => ({ ...prev, open: false }))}
              state={advent.state}
              unlocked={advent.unlocked}
              activeTheme={advent.activeTheme}
              santaFrameActive={advent.santaFrameActive}
              effectiveBell={advent.effectiveBell}
              serverDate={advent.serverDate}
              serverSynced={advent.serverSynced}
              litCandles={advent.litCandles}
              potato={potato}
              muted={muted}
              customBellUrl={data.settings.bell_sound_url}
              onOpenDoor={advent.openDoor}
              onSetThemeMode={handleSetHolidayTheme}
              onToggleSnow={handleToggleSnow}
              onToggleSantaFrame={advent.toggleSantaFrame}
              onToggleSnakeSkin={advent.toggleSnakeSkin}
              onSetHolidayBell={advent.setHolidayBell}
            />
          </Suspense>
        )}
        {myModalOpen && (
          <Suspense fallback={null}>
            <MyScheduleModal
              open={myModalOpen}
              onClose={() => setMyModalOpen(false)}
              lessons={L}
              defaultWeekday={boardWeekday}
              map={myMap}
              onSave={updateMyMap}
            />
          </Suspense>
        )}
        {profileModalOpen && (
          <div className="profile-modal-backdrop" onClick={() => setProfileModalOpen(false)}>
            <div className="profile-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Játékosprofil">
              <button
                type="button"
                className="profile-modal-close"
                onClick={() => setProfileModalOpen(false)}
                aria-label="Bezárás"
              >
                ✕
              </button>
              <PlayerProfileCard schoolId={data.id} modal onSaved={() => setProfileModalOpen(false)} />
            </div>
          </div>
        )}
        {quickAdminOpen && (
          <Suspense fallback={null}>
            <QuickAdminModal
              open={quickAdminOpen}
              schoolId={data.id}
              schoolName={data.name}
              day={z.date}
              onClose={() => setQuickAdminOpen(false)}
            />
          </Suspense>
        )}
        {overlay}
      </main>
      {showXmasAfterDec5 && (
        <Suspense fallback={null}>
          <FlyingSleighTop enabled={showXmasAfterDec5} fastPreview={xmasPreviewActive} />
        </Suspense>
      )}
      {autoUpdate.countdownSec !== null && (
        <div className="auto-update-banner" role="status" aria-live="polite">
          <span>🔄 Új SuliBell verzió érkezett – frissítés {autoUpdate.countdownSec} mp múlva…</span>
          {!tv && (
            <button type="button" onClick={autoUpdate.reloadNow}>
              Frissítés most
            </button>
          )}
        </div>
      )}
      {maintPrepBanner}
      {maintOverlay}
      {maintBypassPill}
      {zenAnim.focusOpen && typeof document !== 'undefined' && createPortal(
        <div
          className={zenAnim.focusWrapClass}
          onClick={!zenAnim.isCompactFocus ? e => { if (e.target === e.currentTarget) zenAnim.closeFocus() } : undefined}
          role="dialog"
          aria-modal={!zenAnim.isCompactFocus}
          aria-label="Zen Óra Fókusz"
        >
          <div
            ref={zenAnim.shellRef}
            style={zenAnim.focusShellStyle}
            className="game-focus-shell zen-clock-shell"
          >
            <div
              className="game-focus-head"
              onPointerDown={zenAnim.onDragPointerDown}
              onDoubleClick={zenAnim.onHeadDoubleClick}
              title={zenAnim.isCompactFocus ? 'Húzd az ablak mozgatásához (dupla kattintás: nagy méret)' : undefined}
            >
              <div className="game-focus-title">
                <span>🧘 Zen Óra Fókusz</span>
                <small className="game-focus-pill">⚡ Fókusz mód • 🕒 {hms(z.secs)} • háttér elrejtve</small>
              </div>
              <div className="game-focus-actions">
                {zenAnim.canToggleSize && (
                  <button
                    type="button"
                    className="game-focus-size"
                    onClick={zenAnim.toggleFocusSize}
                    title={zenAnim.isCompactFocus ? 'Nagy, teljes képernyős fókusz nézet' : 'Kompakt, kis ablakos fókusz nézet'}
                  >
                    {zenAnim.isCompactFocus ? '⛶ Nagy' : '🗗 Kicsi'}
                  </button>
                )}
                <button type="button" className="game-focus-close" onClick={zenAnim.closeFocus}>
                  ✕ Kilépés
                </button>
              </div>
            </div>
            <div
              className={`zen-clock-body ${s.phase}`}
              onPointerDown={zenAnim.isCompactFocus ? zenAnim.onDragPointerDown : undefined}
            >
              <Ring s={s} my={myCur} lastMin={lastMinuteGlow} christmas={isXmasSkin} />
              {pv && first
                ? <NextDay label={pvWeekdayLabel} time={fmtHM(first.start_time)} until={until} />
                : <Next s={s} secs={z.secs} my={myNext} />}
              {strip && <div className="zen-clock-strip">{strip}</div>}
            </div>
          </div>
        </div>,
        document.body
      )}
      {!effectivePotato && !gameFocusActive && (layoutMode === 'classic' || activeTab === 'home') && <VibeOverlay floats={vibeFloats} />}
      {fx && <Fx phase={s.phase} bellKey={key} elapsed={s.elapsed} day={z.date} tv={tv} wx={wx?.c} night={isNight} sound={!!data.settings.sound_enabled && audioOn} festiveSnow={effectiveSnow} />}
      <Celebrate enabled={fx} sound={!!data.settings.sound_enabled && audioOn} phase={s.phase} elapsed={s.elapsed} day={z.date} awayDays={awayDays} events={events} />
      {isNewYearWindow && (
        <Suspense fallback={null}>
          <NewYearEffect date={z.date} secs={z.secs} tv={tv} enabled={fx && !effectivePotato && !gameFocusActive} sound={!!data.settings.sound_enabled && audioOn} preview={nyePreviewActive} />
        </Suspense>
      )}
      {fx && <FinalCount phase={s.phase} remaining={Math.ceil(s.remaining)} />}
      {fx && <BellFlash bellKey={key} elapsed={s.elapsed} day={z.date} phase={s.phase} label={s.current?.label} />}
      {!tv && previewNoticeImg && (
        <div
          className="notice-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="Közlemény kép előnézet"
          onClick={() => setPreviewNoticeImg(null)}
        >
          <div className="notice-lightbox-inner" onClick={e => e.stopPropagation()}>
            <img src={previewNoticeImg} alt="Közlemény nagyított képe" referrerPolicy="no-referrer" />
            <div className="notice-lightbox-actions">
              <a href={previewNoticeImg} target="_blank" rel="noopener noreferrer">
                ↗ Eredeti kép
              </a>
              <button type="button" onClick={() => setPreviewNoticeImg(null)}>
                ✕ Bezárás
              </button>
            </div>
          </div>
        </div>
      )}
      {!isUpdating && !overlay && !gameFocusActive && !adventModal.open && !vipModal.open && !myModalOpen && !profileModalOpen && (
        <ScrollCue layoutKey={`${layoutMode}:${activeTab}`} />
      )}
    </>
  )
}
