import { useCallback, useEffect, useState } from 'react'
import { APP_NAME } from './lib/brand'
import { DISCORD_INVITE_URL } from './lib/discord'
import { DEFAULT_EXTRAS_CONFIG, normalizeExtrasConfig, parseExtrasFromAnnouncements, type ExtrasConfig } from './lib/extras'
import { SCHOOL_SLUG, supabase } from './lib/supabase'
import { trackPageVisit } from './lib/visits'

const EXTRAS_CACHE_KEY = 'sulibell-extras-cache'

function loadCachedExtras(): ExtrasConfig {
  try {
    const raw = localStorage.getItem(EXTRAS_CACHE_KEY)
    if (raw) return normalizeExtrasConfig(JSON.parse(raw))
  } catch { /* ignore */ }
  return { ...DEFAULT_EXTRAS_CONFIG }
}

/** /extrak: központilag szerkeszthető Extrák oldal élő Supabase szinkronnal. */
export default function ExtrasPage() {
  const [cfg, setCfg] = useState<ExtrasConfig>(loadCachedExtras)
  const [zoomed, setZoomed] = useState(false)
  const [imgBroken, setImgBroken] = useState(false)

  const loadConfig = useCallback(async (trackVisit = false) => {
    const { data } = await supabase
      .from('schools')
      .select('id, announcements(id, text)')
      .eq('slug', SCHOOL_SLUG)
      .maybeSingle()
    if (!data) return
    if (trackVisit && data.id) {
      void trackPageVisit(data.id, '/extrak')
    }
    const next = parseExtrasFromAnnouncements((data as any).announcements)
    setCfg(next)
    setImgBroken(false)
    try {
      localStorage.setItem(EXTRAS_CACHE_KEY, JSON.stringify(next))
    } catch { /* ignore */ }
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = localStorage.getItem('theme') ?? 'dark'
    document.documentElement.dataset.style = localStorage.getItem('style') ?? 'neon'
    document.title = `Extrák – ${APP_NAME}`

    void loadConfig(true)

    const ch = supabase
      .channel(`sulibell-extras-${Math.random().toString(36).slice(2, 8)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'announcements' }, () => {
        void loadConfig(false)
      })
      .subscribe()

    const onWake = () => {
      if (!document.hidden) void loadConfig(false)
    }
    window.addEventListener('focus', onWake)
    document.addEventListener('visibilitychange', onWake)

    return () => {
      void supabase.removeChannel(ch)
      window.removeEventListener('focus', onWake)
      document.removeEventListener('visibilitychange', onWake)
    }
  }, [loadConfig])

  useEffect(() => {
    if (!zoomed) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZoomed(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [zoomed])

  const hasImage = Boolean(cfg.imageUrl) && !imgBroken

  return (
    <main className="extras-page">
      <header className="extras-hdr">
        <a className="brand" href="/" style={{ textDecoration: 'none', color: 'inherit' }}>
          <img src="/logo.png" alt="" className="brand-logo" />
          <span>{APP_NAME}</span>
        </a>
        <a className="btn" href="/">← Vissza a főoldalra</a>
      </header>

      <section className="panel extras-card">
        {cfg.badge && <span className="extras-badge">{cfg.badge}</span>}
        <h1>{cfg.title}</h1>
        {cfg.subtitle && (
          <p className="extras-lead" style={{ whiteSpace: 'pre-line' }}>
            {cfg.subtitle}
          </p>
        )}

        {hasImage && (
          <button
            type="button"
            className="extras-sneak-btn"
            onClick={() => setZoomed(true)}
            title="Kattints a nagyításhoz"
          >
            <img
              className="extras-sneak-img"
              src={cfg.imageUrl}
              alt={`${cfg.title} előnézet`}
              referrerPolicy="no-referrer"
              onError={() => setImgBroken(true)}
            />
            {cfg.imageCaption && <span className="extras-sneak-cap">{cfg.imageCaption}</span>}
          </button>
        )}

        <div className="extras-actions">
          <a className="btn" href="/">← Vissza a visszaszámlálóhoz</a>
          <a className="cta" href={DISCORD_INVITE_URL} target="_blank" rel="noopener noreferrer">
            💬 Irány a Discord
          </a>
        </div>
      </section>

      {zoomed && hasImage && (
        <div
          className="notice-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={`${cfg.title} előnézet`}
          onClick={() => setZoomed(false)}
        >
          <div className="notice-lightbox-inner" onClick={e => e.stopPropagation()}>
            <img src={cfg.imageUrl} alt={`${cfg.title} előnézet`} referrerPolicy="no-referrer" />
            <div className="notice-lightbox-actions">
              <button type="button" onClick={() => setZoomed(false)}>
                ✕ Bezárás
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  )
}
