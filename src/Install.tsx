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
const ANDROID_GITHUB_REPO_URL = 'https://github.com/fintab24d/SuliBell-Android'
const ANDROID_GITHUB_RELEASES_URL = 'https://github.com/fintab24d/SuliBell-Android/releases/latest'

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
  const showAndroidSection = !standalone
  const releasesUrl = cfg.apkUrl.startsWith('https://github.com/')
    ? cfg.apkUrl
    : ANDROID_GITHUB_RELEASES_URL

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
            {cfg.status === 'maintenance' ? (
              <p>
                <b>{cfg.maintenanceText}</b>
              </p>
            ) : (
              <>
                <a
                  className="cta"
                  href={releasesUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ textDecoration: 'none' }}
                >
                  Letöltés GitHub Releases-ből
                </a>
                <a
                  className="btn"
                  href={ANDROID_GITHUB_REPO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ textDecoration: 'none' }}
                >
                  GitHub oldal megnyitása (SuliBell-Android)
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
                <div
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '12px 14px',
                    borderRadius: 12,
                    border: '1px solid var(--line)',
                    background: 'rgba(255,255,255,0.03)',
                    fontSize: '0.92rem',
                  }}
                >
                  <b>Android app letöltése és frissítése:</b>
                  <ol style={{ margin: '8px 0 0', paddingLeft: 20 }}>
                    <li>
                      Nyisd meg a <b>GitHub Releases</b> oldalt a fenti gombbal (vagy a GitHub repóban a <b>Releases</b> részt).
                    </li>
                    <li>
                      A legfrissebb kiadás alatt nyisd le az <b>Assets</b> részt, és töltsd le a <code>sulibell.apk</code> fájlt.
                    </li>
                    <li>
                      Nyisd meg a letöltött fájlt a telefonodon, és koppints a <b>Telepítés</b> vagy <b>Frissítés</b> gombra — ha már fent van az app, nem kell letörölni az előző verziót.
                    </li>
                    <li>
                      Ha a telefon első alkalommal kéri, engedélyezd a telepítést ebből a böngészőből (ismeretlen forrásból történő telepítés).
                    </li>
                  </ol>
                </div>
                {cfg.pwaEnabled && (
                  <p>
                    <small>Vagy telepítsd böngészős alkalmazásként:</small>
                  </p>
                )}
              </>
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
