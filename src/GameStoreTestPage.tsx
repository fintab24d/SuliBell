import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react'
import { PlayerProfileCard } from './PlayerProfileCard'
import { pullAccountState, readProfileFlags, readSessionToken } from './lib/accountSync'
import { APP_NAME, DEFAULT_LOGO_URL } from './lib/brand'
import {
  TEST_GAME_CATALOG,
  findTestGameBySlug,
  isGameStoreTestPath,
  normalizeGameStorePath,
  parseGameStoreTestSlug,
  type TestGameCatalogItem,
} from './lib/gameCatalog'
import { hasTestLabRole } from './lib/ranks'
import { usePlayerProfile } from './lib/usePlayerProfile'
import { useSchool } from './lib/useSchool'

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

export default function GameStoreTestPage() {
  const { data } = useSchool()
  const schoolId = data?.id
  const profile = usePlayerProfile(schoolId)
  const [verifying, setVerifying] = useState(true)
  const [verifiedAllowed, setVerifiedAllowed] = useState(false)

  const rolesKey = profile.roles.join(',')

  useEffect(() => {
    document.documentElement.dataset.theme = localStorage.getItem('theme') ?? 'dark'
    document.documentElement.dataset.style = 'neon'
    if (localStorage.getItem('potato') === '1') {
      document.documentElement.dataset.potato = '1'
    } else {
      delete document.documentElement.dataset.potato
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    if (!schoolId) {
      setVerifying(true)
      return
    }
    const token = readSessionToken()
    if (!profile.hasSession || !token) {
      setVerifiedAllowed(false)
      setVerifying(false)
      return
    }
    setVerifying(true)
    pullAccountState(schoolId, profile.playerId, token)
      .then(ok => {
        if (cancelled) return
        const freshRoles = readProfileFlags().roles
        setVerifiedAllowed(ok && hasTestLabRole(freshRoles))
        setVerifying(false)
      })
      .catch(() => {
        if (!cancelled) {
          setVerifiedAllowed(false)
          setVerifying(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [schoolId, profile.hasSession, profile.playerId, rolesKey])

  if (!schoolId || verifying) {
    return (
      <main className="admin testlab-gate">
        <div className="panel" style={{ maxWidth: 520, margin: '2rem auto', textAlign: 'center', padding: 24 }}>
          <div className="tag" style={{ justifyContent: 'center' }}>🧪 Játéktár Tesztelés (/jatektar/teszteles)</div>
          <p className="meta" style={{ margin: 0 }}>Jogosultság ellenőrzése a szerverrel…</p>
        </div>
      </main>
    )
  }

  if (!verifiedAllowed) {
    return (
      <main className="admin testlab-gate">
        <div className="panel" style={{ maxWidth: 580, margin: '1.5rem auto', display: 'grid', gap: 14 }}>
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h1 style={{ margin: 0, fontSize: '1.35rem' }}>🧪 Privát Játéktár Tesztelés</h1>
            <a className="btn" href="/jatektar" style={{ textDecoration: 'none' }}>← Vissza a Játéktárhoz</a>
          </div>
          <p className="meta" style={{ margin: 0 }}>
            Ez az oldal kizárólag <b>🧪 Tesztelő</b>, <b>💻 Fejlesztő</b> és <b>👑 Tulajdonos</b> rangú, PIN-kóddal belépett fiókok számára érhető el.
            {profile.hasSession && (
              <>
                {' '}A jelenlegi fiókodhoz (<b>{profile.cleanName}</b>) nincs hozzárendelve Tesztelő, Fejlesztő vagy Tulajdonos rang — válts fiókot alább, vagy kérj rangot a tulajdonostól.
              </>
            )}
          </p>
          <PlayerProfileCard schoolId={schoolId} />
        </div>
      </main>
    )
  }

  const roleLabel = profile.roles.includes('owner')
    ? '👑 Tulajdonos'
    : profile.roles.includes('dev')
      ? '💻 Fejlesztő'
      : '🧪 Tesztelő'

  return <GameStoreTestWorkspace playerName={profile.cleanName} roleLabel={roleLabel} />
}

function GameStoreTestWorkspace({
  playerName,
  roleLabel,
}: {
  playerName: string
  roleLabel: string
}) {
  const [slug, setSlug] = useState<string | null>(() => parseGameStoreTestSlug(location.pathname))
  const [copied, setCopied] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const stageRef = useRef<HTMLDivElement>(null)
  const isMobileDevice = useIsMobileDevice()

  const selectedGame = useMemo(() => findTestGameBySlug(slug), [slug])

  useEffect(() => {
    const onPop = () => {
      const norm = normalizeGameStorePath(location.pathname)
      if (!norm || !isGameStoreTestPath(norm)) {
        location.reload()
        return
      }
      setSlug(parseGameStoreTestSlug(norm))
    }
    const onFs = () => setIsFullscreen(document.fullscreenElement === stageRef.current)
    window.addEventListener('popstate', onPop)
    document.addEventListener('fullscreenchange', onFs)
    return () => {
      window.removeEventListener('popstate', onPop)
      document.removeEventListener('fullscreenchange', onFs)
    }
  }, [])

  useEffect(() => {
    if (selectedGame) {
      document.title = `🧪 ${selectedGame.title} – Tesztelés – ${APP_NAME}`
    } else if (slug) {
      document.title = `Tesztjáték nem található – ${APP_NAME}`
    } else {
      document.title = `🧪 Játéktár Tesztelés – ${APP_NAME}`
    }
  }, [selectedGame, slug])

  const navigateTo = useCallback((nextSlug: string | null, e?: MouseEvent<HTMLAnchorElement>) => {
    if (e && (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)) return
    e?.preventDefault()
    const nextPath = nextSlug ? `/jatektar/teszteles/${nextSlug}` : '/jatektar/teszteles'
    if (location.pathname !== nextPath) {
      history.pushState(null, '', nextPath)
    }
    setSlug(nextSlug)
    setCopied(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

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
          <span className="gamestore-hdr-pill">🕹️ Játéktár · 🧪 Tesztelés</span>
        </div>
        <div className="gamestore-hdr-actions">
          <span className="gamestore-badge status beta" title={`Belépve: ${playerName}`}>
            {roleLabel} · {playerName}
          </span>
          <a className="btn" href="/teszteles">🧪 Tesztlabor</a>
          <a className="btn" href="/jatektar">← Játéktár</a>
        </div>
      </header>

      {!slug ? (
        <>
          <section className="panel" style={{ padding: 20, display: 'grid', gap: 8 }}>
            <div className="tag">🧪 Privát tesztelői kiadások</div>
            <h1 style={{ margin: 0, fontSize: 'clamp(1.35rem, 2.6vw, 1.9rem)' }}>Játéktár Tesztelés</h1>
            <p className="meta" style={{ margin: 0 }}>
              Itt tudod kipróbálni a Játéktár játékainak új, még kiadás előtti változatait anélkül, hogy az éles verziót érintené.
              A játékállás a böngésződben mentődik.
            </p>
          </section>

          <section className="gamestore-grid" aria-label="Tesztelhető játékok listája">
            {TEST_GAME_CATALOG.map((game: TestGameCatalogItem) => (
              <article
                key={game.slug}
                className={`panel gamestore-card ${game.platform}`}
                style={{ '--gs-accent': game.accent } as CSSProperties}
              >
                <a
                  href={`/jatektar/teszteles/${game.slug}`}
                  className="gamestore-card-link"
                  onClick={e => navigateTo(game.slug, e)}
                >
                  <div
                    className="gamestore-cover"
                    style={
                      {
                        '--gs-accent': game.accent,
                        '--gs-accent-2': game.accentSecondary,
                      } as CSSProperties
                    }
                  >
                    {game.coverUrl && (
                      <img
                        className="gamestore-cover-img"
                        src={game.coverUrl}
                        alt={`${game.title} teszt előnézet`}
                        loading="lazy"
                      />
                    )}
                    <div className="gamestore-cover-badges">
                      <span className={`gamestore-badge platform ${game.platform}`}>
                        {game.platform === 'pc' ? '💻 PC' : '📱 App'}
                      </span>
                      <span className="gamestore-badge status beta">🧪 {game.versionLabel}</span>
                    </div>
                  </div>
                  <div className="gamestore-card-body">
                    <div className="gamestore-card-meta">
                      <span>{game.genre}</span>
                      <span>•</span>
                      <span>⏱️ {game.estSession}</span>
                    </div>
                    <h2>{game.title}</h2>
                    <p>{game.tagline}</p>
                    <ul className="gamestore-feature-list" style={{ marginTop: 8 }}>
                      {game.testNotes.map(note => (
                        <li key={note}>{note}</li>
                      ))}
                    </ul>
                  </div>
                </a>

                <div className="gamestore-card-foot">
                  <a
                    href={`/jatektar/teszteles/${game.slug}`}
                    className={`gamestore-card-cta ${game.platform}`}
                    onClick={e => navigateTo(game.slug, e)}
                  >
                    🧪 Teszt indítása →
                  </a>
                </div>
              </article>
            ))}
          </section>
        </>
      ) : !selectedGame ? (
        <section className="panel gamestore-notfound">
          <div className="tag">🧪 Játéktár Tesztelés</div>
          <h1>Ez a tesztjáték nem található</h1>
          <p className="meta">Lehet, hogy elgépelted a címet, vagy még nincs feltöltve tesztverzió ehhez a játékhoz.</p>
          <a href="/jatektar/teszteles" className="cta" onClick={e => navigateTo(null, e)}>
            ← Vissza a tesztjátékokhoz
          </a>
        </section>
      ) : (
        <>
          <div className="gamestore-detail-nav">
            <a href="/jatektar/teszteles" className="btn" onClick={e => navigateTo(null, e)}>
              ← Összes tesztjáték
            </a>
            <div className="gamestore-detail-pills">
              <span className={`gamestore-badge platform ${selectedGame.platform}`}>
                {selectedGame.platform === 'pc' ? '💻 Csak PC' : '📱 App'}
              </span>
              <span className="gamestore-badge status beta">🧪 {selectedGame.versionLabel}</span>
              <button type="button" className="btn" onClick={handleCopyLink}>
                {copied ? '✅ Másolva!' : '🔗 Tesztlink másolása'}
              </button>
            </div>
          </div>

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
                <small>{selectedGame.versionLabel}</small>
              </div>
              {!isMobileDevice && (
                <div className="gamestore-stage-actions">
                  {selectedGame.playUrl && (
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

            <div className={`gamestore-stage-frame${!isMobileDevice && selectedGame.playUrl ? ' is-live' : ''}`}>
              {isMobileDevice ? (
                <div className="gamestore-stage-overlay-wrap">
                  <div className="gamestore-cover is-large">
                    {selectedGame.coverUrl && (
                      <img
                        className="gamestore-cover-img"
                        src={selectedGame.coverUrl}
                        alt={`${selectedGame.title} előnézet`}
                      />
                    )}
                  </div>
                  <div className="gamestore-stage-overlay">
                    <div className="gamestore-stage-card">
                      <h3>💻 Ez a játék számítógépre készült</h3>
                      <p>
                        Nyisd meg a SuliBellt PC-n vagy laptopon a billentyűzetes, teljes képernyős teszteléshez!
                      </p>
                      <button type="button" className="btn" onClick={handleCopyLink}>
                        {copied ? '✅ Link kimásolva!' : '🔗 Link másolása gépre'}
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <iframe
                  className="gamestore-iframe"
                  src={selectedGame.playUrl}
                  title={`${selectedGame.title} (Tesztelés)`}
                  allow="fullscreen; autoplay"
                />
              )}
            </div>
          </section>

          <div className="gamestore-detail-grid">
            <section className="panel gamestore-info-box">
              <div className="tag">🧪 Mit érdemes tesztelni?</div>
              <h2>{selectedGame.title} — {selectedGame.versionLabel}</h2>
              <p className="gamestore-info-desc">{selectedGame.description}</p>
              <ul className="gamestore-feature-list">
                {selectedGame.testNotes.map(note => (
                  <li key={note}>{note}</li>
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
      )}
    </main>
  )
}
