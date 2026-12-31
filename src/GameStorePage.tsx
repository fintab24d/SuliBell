import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react'
import {
  DEFAULT_APP_CONFIG,
  normalizeAppConfig,
  parseAppConfigFromAnnouncements,
  type AppRemoteConfig,
} from './lib/appConfig'
import { APP_NAME, DEFAULT_LOGO_URL } from './lib/brand'
import {
  GAME_CATALOG,
  filterGameCatalog,
  findGameBySlug,
  getFeaturedGame,
  normalizeGameStorePath,
  parseGameStoreSlug,
  type GameCatalogItem,
  type GameFilter,
  type GameStatus,
} from './lib/gameCatalog'
import { readProfileFlags } from './lib/accountSync'
import { hasTestLabRole } from './lib/ranks'
import { SCHOOL_SLUG, supabase } from './lib/supabase'
import { trackPageVisit } from './lib/visits'

const APP_CONFIG_CACHE_KEY = 'sulibell-app-config-cache'
const HYPE_STORAGE_KEY = 'sulibell-game-hype-v2'
const LEGACY_HYPE_STORAGE_KEY = 'sulibell-game-hype-v1'

function loadCachedAppConfig(): AppRemoteConfig {
  try {
    const raw = localStorage.getItem(APP_CONFIG_CACHE_KEY)
    if (raw) return normalizeAppConfig(JSON.parse(raw))
  } catch { /* ignore */ }
  return { ...DEFAULT_APP_CONFIG }
}

function loadHypeSet(): Set<string> {
  try {
    localStorage.removeItem(LEGACY_HYPE_STORAGE_KEY)
    const raw = localStorage.getItem(HYPE_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return new Set(parsed.filter(x => typeof x === 'string'))
    }
  } catch { /* ignore */ }
  return new Set()
}

function saveHypeSet(next: Set<string>) {
  try {
    localStorage.setItem(HYPE_STORAGE_KEY, JSON.stringify(Array.from(next)))
  } catch { /* ignore */ }
}

function statusLabel(status: GameStatus): string {
  if (status === 'live') return 'JÁTSZHATÓ'
  if (status === 'beta') return 'BÉTA'
  return 'HAMAROSAN'
}

function useIsMobileDevice(): boolean {
  const [isMobile, setIsMobile] = useState(() => {
    if (typeof window === 'undefined') return false
    const uaMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
    const coarse = window.matchMedia?.('(pointer: coarse) and (max-width: 900px)').matches ?? false
    return uaMobile || coarse
  })

  useEffect(() => {
    const mq = window.matchMedia?.('(pointer: coarse) and (max-width: 900px)')
    if (!mq) return
    const update = () => {
      const uaMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
      setIsMobile(uaMobile || mq.matches)
    }
    mq.addEventListener?.('change', update)
    return () => mq.removeEventListener?.('change', update)
  }, [])

  return isMobile
}

function useInstallQr(url: string, active: boolean): string {
  const [src, setSrc] = useState('')
  useEffect(() => {
    if (!active || !url) return
    let alive = true
    import('qrcode')
      .then(m => m.default.toDataURL(url, { margin: 1, width: 300 }))
      .then(dataUrl => {
        if (alive) setSrc(dataUrl)
      })
      .catch(() => {
        if (alive) setSrc('')
      })
    return () => {
      alive = false
    }
  }, [url, active])
  return active ? src : ''
}

function GameArtSvg({ game }: { game: GameCatalogItem }) {
  const uid = `ga-${game.slug}`
  return (
    <svg className="gamestore-art-svg" viewBox="0 0 640 360" aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={game.accent} stopOpacity="0.28" />
          <stop offset="55%" stopColor="#0b1028" stopOpacity="0.92" />
          <stop offset="100%" stopColor={game.accentSecondary} stopOpacity="0.28" />
        </linearGradient>
        <radialGradient id={`${uid}-glow`} cx="50%" cy="48%" r="48%">
          <stop offset="0%" stopColor={game.accent} stopOpacity="0.44" />
          <stop offset="100%" stopColor={game.accent} stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="640" height="360" fill={`url(#${uid}-bg)`} />
      <circle cx="320" cy="176" r="170" fill={`url(#${uid}-glow)`} />
      {/* Perspektivikus neon padlórács */}
      <g stroke={game.accent} strokeOpacity="0.22" strokeWidth="1.2">
        <line x1="0" y1="240" x2="640" y2="240" />
        <line x1="0" y1="268" x2="640" y2="268" />
        <line x1="0" y1="304" x2="640" y2="304" />
        <line x1="0" y1="344" x2="640" y2="344" />
        <line x1="320" y1="220" x2="40" y2="360" />
        <line x1="320" y1="220" x2="170" y2="360" />
        <line x1="320" y1="220" x2="320" y2="360" />
        <line x1="320" y1="220" x2="470" y2="360" />
        <line x1="320" y1="220" x2="600" y2="360" />
      </g>

      {game.artPattern === 'tactical' && (
        <g fill="none" strokeWidth="2.5">
          {/* Iskolaépület sziluettje cián és rózsaszín zászlókkal */}
          <path stroke="#6071a0" d="M126 62V114 M514 62V114" />
          <path fill="#2de2ff" fillOpacity="0.72" stroke="none" d="M127 62h42l-9 10 9 10h-42z" />
          <path fill="#ff4fc3" fillOpacity="0.72" stroke="none" d="M515 62h40l-9 10 9 10h-40z" />
          <rect x="96" y="114" width="448" height="120" rx="6" stroke="#7186bd" fill="#111a3b" fillOpacity="0.65" />
          <path stroke="#98addd" fill="#25356a" fillOpacity="0.75" d="M254 234V112l66-46 66 46v122Z" />
          <path stroke="#2de2ff" strokeWidth="4" d="M238 118l82-58 82 58" />
          <circle cx="320" cy="134" r="20" fill="#0b102b" stroke="#ffb02e" />
          <path stroke="#ffffff" d="M320 120v14l9 5" />
          <rect x="120" y="136" width="22" height="16" rx="2" fill="#2de2ff" fillOpacity="0.45" stroke="none" />
          <rect x="156" y="136" width="22" height="16" rx="2" fill="#2de2ff" fillOpacity="0.45" stroke="none" />
          <rect x="462" y="136" width="22" height="16" rx="2" fill="#ff4fc3" fillOpacity="0.45" stroke="none" />
          <rect x="498" y="136" width="22" height="16" rx="2" fill="#ff4fc3" fillOpacity="0.45" stroke="none" />
        </g>
      )}

      {game.artPattern === 'tycoon' && (
        <g stroke={game.accent} strokeOpacity="0.48" fill="none" strokeWidth="2">
          {/* Büfépult, automaták és kerek folyosói asztalok */}
          <rect x="88" y="82" width="210" height="44" rx="8" fill={game.accent} fillOpacity="0.1" />
          <rect x="330" y="76" width="44" height="58" rx="6" stroke={game.accentSecondary} fill={game.accentSecondary} fillOpacity="0.12" />
          <rect x="386" y="76" width="44" height="58" rx="6" stroke={game.accentSecondary} fill={game.accentSecondary} fillOpacity="0.12" />
          <circle cx="150" cy="212" r="24" />
          <circle cx="118" cy="212" r="7" strokeOpacity="0.35" />
          <circle cx="182" cy="212" r="7" strokeOpacity="0.35" />
          <circle cx="486" cy="204" r="26" />
          <circle cx="452" cy="204" r="7" strokeOpacity="0.35" />
          <circle cx="520" cy="204" r="7" strokeOpacity="0.35" />
          <path d="M126 154 H 268 Q 292 154 292 178 V 256" stroke={game.accentSecondary} strokeDasharray="8 7" />
        </g>
      )}

      {game.artPattern === 'stealth' && (
        <g fill="none" strokeWidth="2">
          {/* Sötét folyosó falakkal, szekrényekkel, zseblámpa-látókúppal és hanghullámokkal */}
          <line x1="60" y1="84" x2="580" y2="84" stroke="#6071a0" strokeOpacity="0.55" strokeWidth="3" />
          <line x1="60" y1="258" x2="580" y2="258" stroke="#6071a0" strokeOpacity="0.55" strokeWidth="3" />
          <rect x="92" y="88" width="42" height="20" rx="3" stroke={game.accent} strokeOpacity="0.45" />
          <rect x="140" y="88" width="42" height="20" rx="3" stroke={game.accent} strokeOpacity="0.45" />
          <rect x="448" y="234" width="44" height="20" rx="3" stroke={game.accent} strokeOpacity="0.45" />
          <polygon points="184,174 432,116 432,232" fill={game.accentSecondary} fillOpacity="0.16" stroke={game.accentSecondary} strokeOpacity="0.5" />
          <circle cx="176" cy="174" r="28" stroke={game.accent} strokeOpacity="0.45" strokeDasharray="5 5" />
          <circle cx="176" cy="174" r="54" stroke={game.accent} strokeOpacity="0.28" strokeDasharray="6 6" />
        </g>
      )}

      {game.artPattern === 'cards' && (
        <g fill="none" strokeWidth="2.2">
          {/* Dönthető döntéshozó kártyák balra/jobbra ívelő nyilakkal és 4 mutatóval */}
          <rect x="210" y="96" width="128" height="164" rx="14" transform="rotate(-8 274 178)" stroke={game.accentSecondary} strokeOpacity="0.4" />
          <rect x="258" y="88" width="128" height="164" rx="14" transform="rotate(6 322 170)" stroke={game.accent} strokeOpacity="0.6" fill={game.accent} fillOpacity="0.08" />
          <path d="M168 170 Q 124 170 108 198" stroke={game.accentSecondary} strokeOpacity="0.55" strokeDasharray="6 5" />
          <path d="M472 170 Q 516 170 532 198" stroke={game.accent} strokeOpacity="0.55" strokeDasharray="6 5" />
          <circle cx="246" cy="60" r="8" stroke={game.accent} strokeOpacity="0.55" />
          <circle cx="295" cy="60" r="8" stroke={game.accentSecondary} strokeOpacity="0.55" />
          <circle cx="345" cy="60" r="8" stroke={game.accent} strokeOpacity="0.55" />
          <circle cx="394" cy="60" r="8" stroke={game.accentSecondary} strokeOpacity="0.55" />
        </g>
      )}

      {game.artPattern === 'puzzle' && (
        <g stroke={game.accent} strokeOpacity="0.34" fill="none" strokeWidth="1.8">
          {/* 8x8-as táskarács színes L/T alakú iskolai tárgyblokkokkal */}
          <rect x="224" y="66" width="192" height="192" rx="10" strokeOpacity="0.55" />
          <line x1="272" y1="66" x2="272" y2="258" />
          <line x1="320" y1="66" x2="320" y2="258" />
          <line x1="368" y1="66" x2="368" y2="258" />
          <line x1="224" y1="114" x2="416" y2="114" />
          <line x1="224" y1="162" x2="416" y2="162" />
          <line x1="224" y1="210" x2="416" y2="210" />
          <rect x="228" y="70" width="88" height="40" rx="5" fill={game.accent} fillOpacity="0.24" />
          <rect x="228" y="118" width="40" height="88" rx="5" fill={game.accent} fillOpacity="0.24" />
          <rect x="324" y="166" width="88" height="40" rx="5" stroke={game.accentSecondary} fill={game.accentSecondary} fillOpacity="0.22" />
        </g>
      )}

      {game.artPattern === 'stairs' && (
        <g fill="none" strokeWidth="2.6" strokeLinecap="round">
          {/* Emelkedő lépcsőfokok és függőleges sávok oldalirányú kitérő nyíllal */}
          <line x1="210" y1="60" x2="150" y2="300" stroke={game.accent} strokeOpacity="0.28" />
          <line x1="430" y1="60" x2="490" y2="300" stroke={game.accent} strokeOpacity="0.28" />
          <line x1="210" y1="108" x2="430" y2="108" stroke={game.accent} strokeOpacity="0.5" />
          <line x1="196" y1="156" x2="444" y2="156" stroke={game.accentSecondary} strokeOpacity="0.55" />
          <line x1="182" y1="204" x2="458" y2="204" stroke={game.accent} strokeOpacity="0.5" />
          <path d="M268 232 L 320 176 L 372 204" stroke={game.accentSecondary} strokeDasharray="7 6" />
        </g>
      )}

      {game.artPattern === 'toss' && (
        <g fill="none" strokeWidth="2.4" strokeLinecap="round">
          {/* Parabolikus dobásív, szélörvény és papírkosár sziluett */}
          <path d="M126 244 Q 290 66 472 184" stroke={game.accent} strokeOpacity="0.65" strokeDasharray="9 7" />
          <path d="M250 102 Q 290 92 330 102" stroke={game.accentSecondary} strokeOpacity="0.55" />
          <path d="M266 122 Q 306 112 346 122" stroke={game.accentSecondary} strokeOpacity="0.4" />
          <polygon points="444,188 504,188 494,256 454,256" stroke={game.accent} strokeOpacity="0.6" fill={game.accent} fillOpacity="0.1" />
          <circle cx="126" cy="244" r="10" stroke={game.accentSecondary} fill={game.accentSecondary} fillOpacity="0.28" />
        </g>
      )}
    </svg>
  )
}

function GameCoverArt({ game, large = false }: { game: GameCatalogItem; large?: boolean }) {
  const [imgBroken, setImgBroken] = useState(false)
  const hasImg = Boolean(game.coverUrl) && !imgBroken

  return (
    <div
      className={`gamestore-cover${large ? ' is-large' : ''}`}
      style={
        {
          '--gs-accent': game.accent,
          '--gs-accent-2': game.accentSecondary,
        } as CSSProperties
      }
    >
      {hasImg ? (
        <img
          className="gamestore-cover-img"
          src={game.coverUrl}
          alt={`${game.title} ízelítő`}
          loading="lazy"
          onError={() => setImgBroken(true)}
        />
      ) : (
        <div className="gamestore-art-wrap">
          <GameArtSvg game={game} />
          <div className="gamestore-art-center">
            <span className="gamestore-art-icon" aria-hidden="true">
              {game.icon}
            </span>
            <span className="gamestore-art-title">{game.title}</span>
            <span className="gamestore-art-sub">{game.genre}</span>
          </div>
        </div>
      )}

      <div className="gamestore-cover-badges">
        <span className={`gamestore-badge platform ${game.platform}`}>
          {game.platform === 'pc' ? '💻 PC' : '📱 App'}
        </span>
        <span className={`gamestore-badge status ${game.status}`}>{statusLabel(game.status)}</span>
      </div>
    </div>
  )
}

function GameCard({
  game,
  isMobileDevice,
  hypeCount,
  hyped,
  onOpen,
  onToggleHype,
}: {
  game: GameCatalogItem
  isMobileDevice: boolean
  hypeCount: number
  hyped: boolean
  onOpen: (slug: string, e: MouseEvent<HTMLAnchorElement>) => void
  onToggleHype: (slug: string) => void
}) {
  const ctaLabel =
    game.platform === 'mobile'
      ? game.status === 'live'
        ? '📱 Elérhető az appban • Képek →'
        : '📲 Hamarosan az appban →'
      : isMobileDevice
        ? '💻 Gépen játszható • Részletek →'
        : game.status === 'live' && game.playUrl
          ? 'Játék indítása →'
          : game.status === 'beta' && game.playUrl
            ? 'Béta kipróbálása →'
            : 'Játékoldal →'

  return (
    <article
      className={`panel gamestore-card ${game.platform}`}
      style={{ '--gs-accent': game.accent } as CSSProperties}
    >
      <a
        href={`/jatektar/${game.slug}`}
        className="gamestore-card-link"
        onClick={e => onOpen(game.slug, e)}
      >
        <GameCoverArt game={game} />
        <div className="gamestore-card-body">
          <div className="gamestore-card-meta">
            <span>{game.genre}</span>
            <span>•</span>
            <span>⏱️ {game.estSession}</span>
          </div>
          <h2>{game.title}</h2>
          <p>{game.tagline}</p>
        </div>
      </a>

      <div className="gamestore-card-foot">
        <a
          href={`/jatektar/${game.slug}`}
          className={`gamestore-card-cta ${game.platform}`}
          onClick={e => onOpen(game.slug, e)}
        >
          {ctaLabel}
        </a>
        {game.status === 'coming_soon' && (
          <button
            type="button"
            className={`gamestore-hype-btn${hyped ? ' on' : ''}`}
            onClick={() => onToggleHype(game.slug)}
            title="Jelöld be, ha várod ezt a játékot"
            aria-pressed={hyped}
          >
            🔥 {hypeCount}
          </button>
        )}
      </div>
    </article>
  )
}

export default function GameStorePage() {
  const [slug, setSlug] = useState<string | null>(() => parseGameStoreSlug(location.pathname))
  const [filter, setFilter] = useState<GameFilter>('all')
  const [query, setQuery] = useState('')
  const [hypeSet, setHypeSet] = useState<Set<string>>(loadHypeSet)
  const [appCfg, setAppCfg] = useState<AppRemoteConfig>(loadCachedAppConfig)
  const [copied, setCopied] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [lightboxShot, setLightboxShot] = useState<{ src: string; caption: string } | null>(null)
  const stageRef = useRef<HTMLDivElement>(null)

  const isMobileDevice = useIsMobileDevice()
  const standalone =
    typeof window !== 'undefined' &&
    (matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true)

  const loadConfig = useCallback(async (trackVisit = false) => {
    try {
      const { data } = await supabase
        .from('schools')
        .select('id, announcements(id, text)')
        .eq('slug', SCHOOL_SLUG)
        .maybeSingle()
      if (!data) return
      if (trackVisit && data.id) {
        void trackPageVisit(data.id, '/jatektar')
      }
      const next = parseAppConfigFromAnnouncements((data as any).announcements)
      setAppCfg(next)
      try {
        localStorage.setItem(APP_CONFIG_CACHE_KEY, JSON.stringify(next))
      } catch { /* ignore */ }
    } catch { /* offline vagy nincs kapcsolat */ }
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = localStorage.getItem('theme') ?? 'dark'
    document.documentElement.dataset.style = 'neon'
    if (localStorage.getItem('potato') === '1') {
      document.documentElement.dataset.potato = '1'
      try {
        if (!localStorage.getItem('suli-front.graphics')) {
          localStorage.setItem('suli-front.graphics', 'eco')
        }
      } catch { /* ignore */ }
    } else {
      delete document.documentElement.dataset.potato
    }

    void loadConfig(true)

    const ch = supabase
      .channel(`sulibell-gamestore-${Math.random().toString(36).slice(2, 8)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'announcements' }, () => {
        void loadConfig(false)
      })
      .subscribe()

    const onWake = () => {
      if (!document.hidden) void loadConfig(false)
    }
    const onPop = () => {
      const norm = normalizeGameStorePath(location.pathname)
      if (!norm) {
        location.reload()
        return
      }
      setSlug(parseGameStoreSlug(norm))
    }
    const onFs = () => setIsFullscreen(document.fullscreenElement === stageRef.current)

    window.addEventListener('focus', onWake)
    document.addEventListener('visibilitychange', onWake)
    window.addEventListener('popstate', onPop)
    document.addEventListener('fullscreenchange', onFs)

    return () => {
      void supabase.removeChannel(ch)
      window.removeEventListener('focus', onWake)
      document.removeEventListener('visibilitychange', onWake)
      window.removeEventListener('popstate', onPop)
      document.removeEventListener('fullscreenchange', onFs)
    }
  }, [loadConfig])

  useEffect(() => {
    if (!lightboxShot) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxShot(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lightboxShot])

  const selectedGame = useMemo(() => findGameBySlug(slug), [slug])

  useEffect(() => {
    if (selectedGame) {
      document.title = `${selectedGame.title} – Játéktár – ${APP_NAME}`
    } else if (slug) {
      document.title = `Játék nem található – Játéktár – ${APP_NAME}`
    } else {
      document.title = `Játéktár – ${APP_NAME}`
    }
  }, [selectedGame, slug])

  const navigateTo = useCallback((nextSlug: string | null, e?: MouseEvent<HTMLAnchorElement>) => {
    if (e && (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)) return
    e?.preventDefault()
    const nextPath = nextSlug ? `/jatektar/${nextSlug}` : '/jatektar'
    if (location.pathname !== nextPath) {
      history.pushState(null, '', nextPath)
    }
    setSlug(nextSlug)
    setCopied(false)
    setLightboxShot(null)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

  const toggleHype = useCallback((gameSlug: string) => {
    setHypeSet(prev => {
      const next = new Set(prev)
      if (next.has(gameSlug)) next.delete(gameSlug)
      else next.add(gameSlug)
      saveHypeSet(next)
      return next
    })
  }, [])

  const getHypeCount = useCallback(
    (game: GameCatalogItem) => game.baseHype + (hypeSet.has(game.slug) ? 1 : 0),
    [hypeSet],
  )

  const featured = useMemo(() => getFeaturedGame(), [])
  const filteredGames = useMemo(
    () => filterGameCatalog(GAME_CATALOG, filter, query),
    [filter, query],
  )
  const counts = useMemo(
    () => ({
      all: GAME_CATALOG.length,
      playable: GAME_CATALOG.filter(g => g.status !== 'coming_soon').length,
      pc: GAME_CATALOG.filter(g => g.platform === 'pc').length,
      mobile: GAME_CATALOG.filter(g => g.platform === 'mobile').length,
      coming_soon: GAME_CATALOG.filter(g => g.status === 'coming_soon').length,
    }),
    [],
  )

  const installUrl = typeof window !== 'undefined' ? `${location.origin}/telepites` : 'https://sulibell.com/telepites'
  const showDesktopQr = Boolean(selectedGame && selectedGame.platform === 'mobile' && !isMobileDevice)
  const qrSrc = useInstallQr(installUrl, showDesktopQr)

  const otherGames = useMemo(() => {
    if (!selectedGame) return []
    return GAME_CATALOG.filter(g => g.slug !== selectedGame.slug).slice(0, 3)
  }, [selectedGame])

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(location.href)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch { /* ignore */ }
  }

  const toggleFullscreen = async () => {
    const el = stageRef.current
    if (!el) return
    try {
      if (document.fullscreenElement === el) {
        await document.exitFullscreen()
      } else {
        await el.requestFullscreen()
      }
    } catch { /* ignore */ }
  }

  return (
    <main className={`gamestore-page${selectedGame ? ' is-detail' : ''}`}>
      <header className="extras-hdr">
        <div className="gamestore-hdr-left">
          <a className="brand" href="/" style={{ textDecoration: 'none', color: 'inherit' }}>
            <img src={DEFAULT_LOGO_URL} alt="" className="brand-logo" />
            <span>{APP_NAME}</span>
          </a>
          <span className="gamestore-hdr-pill">🕹️ Játéktár</span>
        </div>
        <div className="gamestore-hdr-actions">
          {hasTestLabRole(readProfileFlags().roles) && (
            <a className="btn" href="/jatektar/teszteles">🧪 Tesztelés</a>
          )}
          <a className="btn" href="/jatek">⚡ Mini-Aréna</a>
          <a className="btn" href="/">← Főoldal</a>
        </div>
      </header>

      {!slug ? (
        /* ==================== FŐ JÁTÉKTÁR LISTÁZÓ NÉZET ==================== */
        <>
          <section
            className="panel gamestore-hero"
            style={{ '--gs-accent': featured.accent } as CSSProperties}
          >
            <a
              href={`/jatektar/${featured.slug}`}
              className="gamestore-hero-media"
              onClick={e => navigateTo(featured.slug, e)}
            >
              <GameCoverArt game={featured} large />
            </a>

            <div className="gamestore-hero-info">
              <div className="gamestore-hero-tags">
                <span className="gamestore-hero-pill">🔥 KIEMELT JÁTÉK</span>
                <span className="gamestore-badge platform pc">💻 PC</span>
                <span className={`gamestore-badge status ${featured.status}`}>{statusLabel(featured.status)}</span>
              </div>
              <h1>{featured.title}</h1>
              <p className="gamestore-hero-desc">{featured.tagline}</p>
              <div className="gamestore-hero-specs">
                <span>🎯 {featured.genre}</span>
                <span>•</span>
                <span>👤 {featured.playersLabel}</span>
                <span>•</span>
                <span>⏱️ {featured.estSession}</span>
              </div>
              <div className="gamestore-hero-actions">
                <a
                  href={`/jatektar/${featured.slug}`}
                  className="cta"
                  onClick={e => navigateTo(featured.slug, e)}
                >
                  {featured.status === 'live'
                    ? '🎮 Játék indítása →'
                    : featured.status === 'beta' && featured.playUrl
                      ? '🎮 Béta kipróbálása →'
                      : 'Játékoldal megnyitása →'}
                </a>
                {featured.status === 'coming_soon' && (
                  <button
                    type="button"
                    className={`btn gamestore-hype-btn${hypeSet.has(featured.slug) ? ' on' : ''}`}
                    onClick={() => toggleHype(featured.slug)}
                    aria-pressed={hypeSet.has(featured.slug)}
                  >
                    🔥 Várom! ({getHypeCount(featured)})
                  </button>
                )}
              </div>
            </div>
          </section>

          <section className="panel gamestore-toolbar">
            <div className="gamestore-filter-row" role="tablist" aria-label="Játékok szűrése">
              <button
                type="button"
                role="tab"
                aria-selected={filter === 'all'}
                className={`study-chip${filter === 'all' ? ' on' : ''}`}
                onClick={() => setFilter('all')}
              >
                🕹️ Összes ({counts.all})
              </button>
              {counts.playable > 0 && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={filter === 'playable'}
                  className={`study-chip${filter === 'playable' ? ' on' : ''}`}
                  onClick={() => setFilter('playable')}
                >
                  ✅ Játszható ({counts.playable})
                </button>
              )}
              <button
                type="button"
                role="tab"
                aria-selected={filter === 'pc'}
                className={`study-chip${filter === 'pc' ? ' on' : ''}`}
                onClick={() => setFilter('pc')}
              >
                💻 PC játékok ({counts.pc})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={filter === 'mobile'}
                className={`study-chip${filter === 'mobile' ? ' on' : ''}`}
                onClick={() => setFilter('mobile')}
              >
                📱 Mobil (App) ({counts.mobile})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={filter === 'coming_soon'}
                className={`study-chip${filter === 'coming_soon' ? ' on' : ''}`}
                onClick={() => setFilter('coming_soon')}
              >
                ⏳ Hamarosan ({counts.coming_soon})
              </button>
            </div>

            <input
              type="search"
              className="study-search gamestore-search"
              placeholder="Keresés címre vagy műfajra…"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          </section>

          {filteredGames.length > 0 ? (
            <section className="gamestore-grid" aria-label="Játékok listája">
              {filteredGames.map(game => (
                <GameCard
                  key={game.slug}
                  game={game}
                  isMobileDevice={isMobileDevice}
                  hypeCount={getHypeCount(game)}
                  hyped={hypeSet.has(game.slug)}
                  onOpen={(s, e) => navigateTo(s, e)}
                  onToggleHype={toggleHype}
                />
              ))}
            </section>
          ) : (
            <section className="panel gamestore-empty">
              <p>Nincs a szűrésnek megfelelő játék.</p>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setFilter('all')
                  setQuery('')
                }}
              >
                Szűrők törlése
              </button>
            </section>
          )}

          <section className="gamestore-bottom-links">
            <a href="/jatek" className="panel gamestore-mini-link">
              <span>⚡</span>
              <div>
                <b>Mini-Aréna (Szüneti játékok)</b>
                <small>Gyors Snake, Kitérő, Kvíz és Reflex napi toplistával →</small>
              </div>
            </a>
            <a href="/telepites" className="panel gamestore-mini-link">
              <span>📲</span>
              <div>
                <b>SuliBell Mobilapp</b>
                <small>Töltsd le telefonra a mobilos játékokhoz és widgetekhez →</small>
              </div>
            </a>
          </section>
        </>
      ) : !selectedGame ? (
        /* ==================== ISMERETLEN JÁTÉK SLUG ==================== */
        <section className="panel gamestore-notfound">
          <div className="tag">🕹️ Játéktár</div>
          <h1>Ez a játékoldal nem található</h1>
          <p className="meta">Lehet, hogy elgépelted a címet, vagy a játék még nem került fel a listára.</p>
          <a href="/jatektar" className="cta" onClick={e => navigateTo(null, e)}>
            ← Vissza a Játéktárhoz
          </a>
        </section>
      ) : (
        /* ==================== EGYEDI JÁTÉKOLDAL (/jatektar/<slug>) ==================== */
        <>
          <div className="gamestore-detail-nav">
            <a href="/jatektar" className="btn" onClick={e => navigateTo(null, e)}>
              ← Vissza a Játéktárhoz
            </a>
            <div className="gamestore-detail-pills">
              <span className={`gamestore-badge platform ${selectedGame.platform}`}>
                {selectedGame.platform === 'pc' ? '💻 Csak PC' : '📱 Csak Mobilapp'}
              </span>
              <span className={`gamestore-badge status ${selectedGame.status}`}>
                {statusLabel(selectedGame.status)}
              </span>
              {selectedGame.status === 'coming_soon' && (
                <button
                  type="button"
                  className={`btn gamestore-hype-btn${hypeSet.has(selectedGame.slug) ? ' on' : ''}`}
                  onClick={() => toggleHype(selectedGame.slug)}
                  aria-pressed={hypeSet.has(selectedGame.slug)}
                >
                  🔥 Várom! ({getHypeCount(selectedGame)})
                </button>
              )}
              <button type="button" className="btn" onClick={handleCopyLink}>
                {copied ? '✅ Másolva!' : '🔗 Link másolása'}
              </button>
            </div>
          </div>

          {selectedGame.platform === 'pc' ? (
            <>
              <section
                ref={stageRef}
                className="panel gamestore-stage"
                style={{ '--gs-accent': selectedGame.accent } as CSSProperties}
              >
                <div className="gamestore-stage-head">
                  <div className="gamestore-stage-title">
                    {selectedGame.logoUrl ? (
                      <img src={selectedGame.logoUrl} alt="" className="gamestore-stage-logo" />
                    ) : (
                      <span>{selectedGame.icon}</span>
                    )}
                    <b>{selectedGame.title}</b>
                    <small>{selectedGame.genre}</small>
                  </div>
                  {!isMobileDevice && (
                    <div className="gamestore-stage-actions">
                      {selectedGame.playUrl && selectedGame.status !== 'coming_soon' && (
                        <a
                          className="btn"
                          href={selectedGame.playUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          ↗ Új lapon
                        </a>
                      )}
                      <button type="button" className="btn" onClick={toggleFullscreen}>
                        {isFullscreen ? '🗗 Kilépés' : '⛶ Teljes képernyő'}
                      </button>
                    </div>
                  )}
                </div>

                <div
                  className={`gamestore-stage-frame${!isMobileDevice && selectedGame.playUrl && selectedGame.status !== 'coming_soon' ? ' is-live' : ''}`}
                >
                  {isMobileDevice ? (
                    <div className="gamestore-stage-overlay-wrap">
                      <GameCoverArt game={selectedGame} large />
                      <div className="gamestore-stage-overlay">
                        <div className="gamestore-stage-card">
                          <h3>💻 Ez a játék számítógépre készült</h3>
                          <p>
                            Nyisd meg a SuliBellt PC-n vagy laptopon a billentyűzetes, teljes képernyős játékhoz!
                          </p>
                          <button type="button" className="btn" onClick={handleCopyLink}>
                            {copied ? '✅ Link kimásolva!' : '🔗 Link másolása gépre'}
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : selectedGame.playUrl && selectedGame.status !== 'coming_soon' ? (
                    <iframe
                      className="gamestore-iframe"
                      src={selectedGame.playUrl}
                      title={selectedGame.title}
                      allow="fullscreen; autoplay"
                    />
                  ) : (
                    <div className="gamestore-stage-overlay-wrap">
                      <GameCoverArt game={selectedGame} large />
                      <div className="gamestore-stage-overlay">
                        <div className="gamestore-stage-card">
                          <h3>🚧 Fejlesztés alatt — hamarosan játszható!</h3>
                          <p>{selectedGame.tagline}</p>
                          <button
                            type="button"
                            className={`cta gamestore-hype-btn${hypeSet.has(selectedGame.slug) ? ' on' : ''}`}
                            onClick={() => toggleHype(selectedGame.slug)}
                          >
                            🔥 Várom a megjelenést! ({getHypeCount(selectedGame)})
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </section>

              <div className="gamestore-detail-grid">
                <section className="panel gamestore-info-box">
                  <div className="tag">📖 A játékról</div>
                  <h2>{selectedGame.title}</h2>
                  <p className="gamestore-info-desc">{selectedGame.description}</p>
                  <div className="gamestore-spec-row">
                    <span>🎯 {selectedGame.genre}</span>
                    <span>👤 {selectedGame.playersLabel}</span>
                    <span>⏱️ {selectedGame.estSession}</span>
                  </div>
                  <ul className="gamestore-feature-list">
                    {selectedGame.features.map(f => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                </section>

                <section className="panel gamestore-controls-box">
                  <div className="tag">🎮 Irányítás puskája</div>
                  {selectedGame.controls && selectedGame.controls.length > 0 ? (
                    <ul className="gamestore-controls-list">
                      {selectedGame.controls.map(c => (
                        <li key={c.keys}>
                          <kbd className="gamestore-kbd">{c.keys}</kbd>
                          <span>{c.action}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="meta">Az irányítás hamarosan felkerül.</p>
                  )}
                </section>
              </div>
            </>
          ) : (
            /* ==================== MOBILOS / APP-EXKLUZÍV JÁTÉKOLDAL ==================== */
            <>
              <div className="gamestore-mobile-grid">
                <section className="panel gamestore-info-box">
                  <GameCoverArt game={selectedGame} large />
                  <div className="tag" style={{ marginTop: 6 }}>📱 Csak a SuliBell appban</div>
                  <h1>{selectedGame.title}</h1>
                  <p className="gamestore-info-desc">{selectedGame.description}</p>
                  <div className="gamestore-spec-row">
                    <span>🎯 {selectedGame.genre}</span>
                    <span>👤 {selectedGame.playersLabel}</span>
                    <span>⏱️ {selectedGame.estSession}</span>
                  </div>
                  <ul className="gamestore-feature-list">
                    {selectedGame.features.map(f => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                </section>

                <section className="panel gamestore-app-box">
                  <div className="tag">📲 Töltsd le az appot és játssz!</div>
                  <h2>Indítsd el telefonon</h2>
                  <p className="gamestore-info-desc">
                    Ez a játék kifejezetten érintőképernyőre és gyors mobilos menetekre készült — gépen nem indul, csak a SuliBell alkalmazásban érhető el.
                  </p>

                  {!isMobileDevice ? (
                    <div className="gamestore-qr-wrap">
                      {qrSrc && (
                        <img
                          className="gamestore-qr-img"
                          src={qrSrc}
                          alt="QR-kód a SuliBell app telepítéséhez"
                        />
                      )}
                      <p className="meta" style={{ margin: 0 }}>
                        Olvasd be a telefonoddal, vagy nyisd meg a telepítő oldalt:
                      </p>
                      <a className="cta" href="/telepites">
                        📲 SuliBell App letöltése →
                      </a>
                    </div>
                  ) : standalone ? (
                    <div className="gamestore-app-status">
                      <b>✅ Már a telepített SuliBell appból nézed!</b>
                      <p className="meta" style={{ margin: 0 }}>
                        {selectedGame.status === 'live'
                          ? 'Ez a játék már elérhető a SuliBell Android alkalmazásban — a Ranglista fülről rögtön elindíthatod.'
                          : 'Amint megjelenik a játék, itt egyetlen érintéssel elindíthatod.'}
                      </p>
                    </div>
                  ) : (
                    <div className="gamestore-app-actions">
                      <a className="cta" href="/telepites">
                        📲 SuliBell App beszerzése →
                      </a>
                      {appCfg.status === 'live' && (
                        <a
                          className="btn"
                          href={appCfg.apkUrl}
                          download={appCfg.apkUrl.startsWith('/') ? 'SuliBell.apk' : undefined}
                        >
                          ⬇ Közvetlen APK letöltés
                        </a>
                      )}
                    </div>
                  )}
                </section>
              </div>

              {selectedGame.screenshots && selectedGame.screenshots.length > 0 && (
                <section className="panel gamestore-shots-panel">
                  <div className="tag">📸 Képek a játékból</div>
                  <div className="gamestore-shots-grid">
                    {selectedGame.screenshots.map(shot => (
                      <button
                        key={shot.src}
                        type="button"
                        className="gamestore-shot-btn"
                        onClick={() => setLightboxShot(shot)}
                        aria-label={`Nagyítás: ${shot.caption}`}
                      >
                        <img
                          className="gamestore-shot-img"
                          src={shot.src}
                          alt={shot.caption}
                          loading="lazy"
                        />
                        <span className="gamestore-shot-cap">{shot.caption}</span>
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}

          {lightboxShot && (
            <div
              className="gamestore-lightbox"
              role="dialog"
              aria-modal="true"
              aria-label={lightboxShot.caption}
              onClick={() => setLightboxShot(null)}
            >
              <div className="gamestore-lightbox-inner" onClick={e => e.stopPropagation()}>
                <button
                  type="button"
                  className="btn gamestore-lightbox-close"
                  onClick={() => setLightboxShot(null)}
                >
                  ✕ Bezárás
                </button>
                <img
                  className="gamestore-lightbox-img"
                  src={lightboxShot.src}
                  alt={lightboxShot.caption}
                />
                <p className="gamestore-lightbox-cap">{lightboxShot.caption}</p>
              </div>
            </div>
          )}

          {otherGames.length > 0 && (
            <section className="gamestore-more">
              <div className="tag">🕹️ További játékok a Játéktárban</div>
              <div className="gamestore-grid">
                {otherGames.map(game => (
                  <GameCard
                    key={game.slug}
                    game={game}
                    isMobileDevice={isMobileDevice}
                    hypeCount={getHypeCount(game)}
                    hyped={hypeSet.has(game.slug)}
                    onOpen={(s, e) => navigateTo(s, e)}
                    onToggleHype={toggleHype}
                  />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </main>
  )
}
