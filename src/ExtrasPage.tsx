import { useCallback, useEffect, useState } from 'react'
import { APP_NAME, DEFAULT_LOGO_URL } from './lib/brand'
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

/** /extrak: központilag szerkeszthető Extrák oldal élő Supabase szinkronnal és admin jóváhagyással. */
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

  const approvedItems = cfg.items.filter(it => it.approved)
  const hasApproved = approvedItems.length > 0
  const hideSneak = hasApproved && cfg.hideSneakPeekWhenLive
  const hasImage = !hideSneak && Boolean(cfg.imageUrl) && !imgBroken
  const displayBadge =
    hideSneak && cfg.badge === DEFAULT_EXTRAS_CONFIG.badge ? '✨ Letölthető extrák' : cfg.badge
  const displaySubtitle =
    hideSneak && cfg.subtitle === DEFAULT_EXTRAS_CONFIG.subtitle
      ? 'Töltsd le vagy nyisd meg nyomtatáshoz A4-es méretben a SuliBell naptárakat és könyvjelzőt!'
      : cfg.subtitle

  return (
    <main className="extras-page">
      <header className="extras-hdr">
        <a className="brand" href="/" style={{ textDecoration: 'none', color: 'inherit' }}>
          <img src={DEFAULT_LOGO_URL} alt="" className="brand-logo" />
          <span>{APP_NAME}</span>
        </a>
        <a className="btn" href="/">← Vissza a főoldalra</a>
      </header>

      <section className="panel extras-card">
        {displayBadge && <span className="extras-badge">{displayBadge}</span>}
        <h1>{cfg.title}</h1>
        {displaySubtitle && (
          <p className="extras-lead" style={{ whiteSpace: 'pre-line' }}>
            {displaySubtitle}
          </p>
        )}

        {hasApproved && (
          <div className="extras-grid">
            {approvedItems.map(item => (
              <article key={item.id} className="extras-item">
                <span className="extras-item-cat">{item.category}</span>
                <h2>{item.title}</h2>
                <div className="extras-item-fmt">{item.format}</div>
                <p>{item.description}</p>
                <div className="extras-item-btns">
                  <a className="cta" href={item.fileUrl} download={item.fileName}>
                    ⬇ Letöltés
                  </a>
                  <a className="btn" href={item.fileUrl} target="_blank" rel="noopener noreferrer">
                    🖨️ Megnyitás / Nyomtatás
                  </a>
                </div>
              </article>
            ))}
          </div>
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
