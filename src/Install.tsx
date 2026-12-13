import { useCallback, useEffect, useState } from 'react'
import {
  DEFAULT_APP_CONFIG,
  normalizeAppConfig,
  parseAppConfigFromAnnouncements,
  type AppRemoteConfig,
} from './lib/appConfig'
import { APP_NAME } from './lib/brand'
import { SCHOOL_SLUG, supabase } from './lib/supabase'
import { trackPageVisit } from './lib/visits'

const APP_CONFIG_CACHE_KEY = 'sulibell-app-config-cache'

function loadCachedAppConfig(): AppRemoteConfig {
  try {
    const raw = localStorage.getItem(APP_CONFIG_CACHE_KEY)
    if (raw) return normalizeAppConfig(JSON.parse(raw))
  } catch { /* ignore */ }
  return { ...DEFAULT_APP_CONFIG }
}

/** Telepítési oldal (/telepites): a központi Applikáció beállítások alapján mutatja az APK letöltést vagy PWA útmutatót. */
export default function Install() {
  const [ev, setEv] = useState<any>(null)
  const [done, setDone] = useState(false)
  const [cfg, setCfg] = useState<AppRemoteConfig>(loadCachedAppConfig)

  const loadConfig = useCallback(async (trackVisit = false) => {
    const { data } = await supabase
      .from('schools')
      .select('id, announcements(id, text)')
      .eq('slug', SCHOOL_SLUG)
      .maybeSingle()
    if (!data) return
    if (trackVisit && data.id) {
      void trackPageVisit(data.id, '/telepites')
    }
    const next = parseAppConfigFromAnnouncements((data as any).announcements)
    setCfg(next)
    try {
      localStorage.setItem(APP_CONFIG_CACHE_KEY, JSON.stringify(next))
    } catch { /* ignore */ }
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = localStorage.getItem('theme') ?? 'dark'
    document.documentElement.dataset.style = localStorage.getItem('style') ?? 'neon'
    document.title = `Telepítés – ${APP_NAME}`

    void loadConfig(true)

    const ch = supabase
      .channel(`sulibell-install-${Math.random().toString(36).slice(2, 8)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'announcements' }, () => {
        void loadConfig(false)
      })
      .subscribe()

    const onWake = () => {
      if (!document.hidden) void loadConfig(false)
    }
    window.addEventListener('focus', onWake)
    document.addEventListener('visibilitychange', onWake)

    const on = (e: Event) => {
      e.preventDefault()
      setEv(e)
      try {
        Promise.resolve((e as any).prompt()).catch(() => {})
      } catch {
        /* marad a koppintás */
      }
    }
    const ok = () => setDone(true)
    window.addEventListener('beforeinstallprompt', on)
    window.addEventListener('appinstalled', ok)
    return () => {
      void supabase.removeChannel(ch)
      window.removeEventListener('focus', onWake)
      document.removeEventListener('visibilitychange', onWake)
      window.removeEventListener('beforeinstallprompt', on)
      window.removeEventListener('appinstalled', ok)
    }
  }, [loadConfig])

  const ios =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const android = /Android/i.test(navigator.userAgent)
  const install = async () => {
    if (!ev) return
    ev.prompt()
    await ev.userChoice
    setEv(null)
  }
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true
  const showAndroidSection = !standalone && (android || cfg.showDesktopApk)

  return (
    <main
      className="install"
      onClick={e => {
        if (cfg.pwaEnabled && ev && !(e.target as HTMLElement).closest('a,button')) {
          void install()
        }
      }}
    >
      <section className="panel">
        <img className="appicon" src="/icon-192.png" alt="" />
        <h1>Telepítsd a {APP_NAME} alkalmazást</h1>

        {showAndroidSection && (
          <>
            {cfg.status === 'live' && (
              <>
                <a
                  className="cta"
                  href={cfg.apkUrl}
                  download={cfg.apkUrl.startsWith('/') ? 'SuliBell.apk' : undefined}
                  style={{ textDecoration: 'none' }}
                >
                  Android alkalmazás letöltése (APK)
                </a>
                {(cfg.latestVersion || cfg.apkSizeLabel) && (
                  <p>
                    <small>
                      {cfg.latestVersion ? `Verzió: v${cfg.latestVersion}` : ''}
                      {cfg.latestVersion && cfg.apkSizeLabel ? ' • ' : ''}
                      {cfg.apkSizeLabel || ''}
                    </small>
                  </p>
                )}
                {cfg.releaseNotes && (
                  <div
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      padding: '10px 14px',
                      borderRadius: 12,
                      border: '1px solid var(--line)',
                      background: 'rgba(255,255,255,0.03)',
                      fontSize: '0.92rem',
                      whiteSpace: 'pre-line',
                    }}
                  >
                    <b>Újdonságok:</b>
                    <div style={{ marginTop: 4 }}>{cfg.releaseNotes}</div>
                  </div>
                )}
                {cfg.installHint && <p>{cfg.installHint}</p>}
                {cfg.pwaEnabled && (
                  <p>
                    <small>Vagy telepítsd böngészős alkalmazásként:</small>
                  </p>
                )}
              </>
            )}

            {cfg.status === 'maintenance' && (
              <p>
                <b>{cfg.maintenanceText}</b>
              </p>
            )}

            {cfg.status === 'coming_soon' && (
              <p>
                <b>{cfg.comingSoonText}</b>
              </p>
            )}
          </>
        )}

        {cfg.pwaEnabled && (
          <>
            {standalone || done ? (
              <p>Kész, az alkalmazás már telepítve van.</p>
            ) : ev ? (
              <>
                <p>
                  Koppints bárhová a képernyőn, és a telefon felajánlja a telepítést. A kezdőképernyőre kerül, és onnan
                  indul.
                </p>
                <button className="cta" onClick={install}>
                  Telepítés most
                </button>
              </>
            ) : ios ? (
              <ol>
                <li>
                  Nyisd meg ezt az oldalt a <b>Safariban</b>.
                </li>
                <li>
                  Koppints a <b>Megosztás</b> ikonra (a nyilas négyzet).
                </li>
                <li>
                  Válaszd a <b>Főképernyőhöz adás</b> lehetőséget.
                </li>
                <li>
                  Koppints a <b>Hozzáadás</b> gombra.
                </li>
              </ol>
            ) : (
              <ol>
                <li>Koppints a böngésző menüjére (a három pont).</li>
                <li>
                  Válaszd az <b>Alkalmazás telepítése</b> vagy a <b>Hozzáadás a kezdőképernyőhöz</b> pontot.
                </li>
                <li>Erősítsd meg a telepítést.</li>
              </ol>
            )}
          </>
        )}

        <a className="btn" href="/">
          Tovább az oldalra
        </a>
      </section>
    </main>
  )
}
