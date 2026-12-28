import { Component, Suspense, lazy, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import Cursor from './Cursor'
import { isGameStoreTestPath, normalizeGameStorePath } from './lib/gameCatalog'
import './index.css'

const Admin = lazy(() => import('./Admin'))
const TestLab = lazy(() => import('./TestLab'))
const Install = lazy(() => import('./Install'))
const Vote = lazy(() => import('./VotePage'))
const Extras = lazy(() => import('./ExtrasPage'))
const Study = lazy(() => import('./StudyPage'))
const GameStore = lazy(() => import('./GameStorePage'))
const GameStoreTest = lazy(() => import('./GameStoreTestPage'))
const LegalPage = lazy(() => import('./LegalPage'))

if (location.pathname === '/teszt' || location.pathname === '/teszt/') {
  history.replaceState(null, '', '/teszteles' + location.search + location.hash)
}
const decodedPath = decodeURIComponent(location.pathname).toLowerCase()
if (decodedPath.startsWith('/extrák')) {
  history.replaceState(null, '', '/extrak' + location.search + location.hash)
}
if (decodedPath.startsWith('/kotelezok') || decodedPath.startsWith('/kötelezők') || decodedPath === '/tananyag' || decodedPath === '/tananyag/') {
  history.replaceState(null, '', '/tananyagok' + location.search + location.hash)
}
if (decodedPath === '/ászf' || decodedPath === '/ászf/') {
  history.replaceState(null, '', '/aszf' + location.search + location.hash)
}
if (decodedPath === '/adatvédelem' || decodedPath === '/adatvédelem/') {
  history.replaceState(null, '', '/adatvedelem' + location.search + location.hash)
}
const canonicalGameStorePath = normalizeGameStorePath(location.pathname)
if (canonicalGameStorePath && canonicalGameStorePath !== location.pathname) {
  history.replaceState(null, '', canonicalGameStorePath + location.search + location.hash)
}

const page = location.pathname.startsWith('/admin')
  ? <Admin />
  : location.pathname.startsWith('/teszt')
    ? <TestLab />
    : location.pathname.startsWith('/telepites')
      ? <Install />
      : location.pathname.startsWith('/szavazas')
        ? <Vote />
        : location.pathname.startsWith('/extrak')
          ? <Extras />
          : location.pathname.startsWith('/tananyag')
            ? <Study />
            : isGameStoreTestPath(location.pathname)
              ? <GameStoreTest />
              : location.pathname === '/jatektar' || location.pathname.startsWith('/jatektar/')
                ? <GameStore />
              : location.pathname.startsWith('/aszf')
              ? <LegalPage initialDoc="aszf" />
              : location.pathname.startsWith('/adatvedelem')
                ? <LegalPage initialDoc="adatvedelem" />
                : location.pathname.startsWith('/impresszum')
                  ? <LegalPage initialDoc="impresszum" />
                  : <App />

class ErrorBoundary extends Component<{ children: ReactNode; fallbackNull?: boolean }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error) {
    console.error('SuliBell render hiba:', error)
    if (!this.props.fallbackNull && /dynamically imported module|Loading chunk|module script/i.test(error?.message ?? '')) {
      ;(window as any).__sbRecover?.()
    }
  }

  render() {
    if (this.state.error) {
      if (this.props.fallbackNull) return null
      return (
        <main style={{ padding: 24, display: 'grid', placeItems: 'center', minHeight: '100svh' }}>
          <div className="panel" style={{ maxWidth: 480, textAlign: 'center', padding: 24 }}>
            <div className="tag" style={{ marginBottom: 10 }}>⚠️ Váratlan hiba</div>
            <h2 style={{ marginTop: 0 }}>Az oldal megjelenítése megszakadt</h2>
            <p className="meta" style={{ wordBreak: 'break-word' }}>
              {this.state.error.message || 'Ismeretlen megjelenítési hiba.'}
            </p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', marginTop: 14 }}>
              <button
                type="button"
                className="cta"
                onClick={() => {
                  if (typeof (window as any).__sbHardReload === 'function') {
                    ;(window as any).__sbHardReload()
                  } else {
                    location.reload()
                  }
                }}
              >
                🔄 Oldal újratöltése
              </button>
              {location.pathname !== '/' && (
                <a className="btn" href="/" style={{ textDecoration: 'none' }}>
                  ← Főoldal
                </a>
              )}
            </div>
          </div>
        </main>
      )
    }
    return this.props.children
  }
}

window.addEventListener('vite:preloadError', ev => {
  ev.preventDefault()
  if (typeof (window as any).__sbRecover === 'function') {
    ;(window as any).__sbRecover()
  } else {
    location.reload()
  }
})

;(window as any).__sbMounted = true

const isAdminRoute = location.pathname.startsWith('/admin')

// A React minden létező eseményre feliratkozik, az „animationiteration”-re is. Emiatt a böngésző minden végtelenített
// CSS-animáció minden ismétlésénél felébreszti (és újraszámolja) az egész oldalt – az animációk maguk a videokártyán futnának.
// Az oldal sehol nem használja ezt az eseményt, ezért a feliratkozást kihagyjuk (a gyökérnél és a portálok tárolójánál).
const rootEl = document.getElementById('root')!
for (const el of [rootEl, document.body]) {
  const add = el.addEventListener
  el.addEventListener = function (this: HTMLElement, ...args: any[]) {
    if (args[0] !== 'animationiteration') (add as (...a: any[]) => void).apply(this, args)
  } as typeof el.addEventListener
}

createRoot(rootEl).render(
  <>
    {!isAdminRoute && (
      <ErrorBoundary fallbackNull>
        <Cursor />
      </ErrorBoundary>
    )}
    <ErrorBoundary>
      <Suspense fallback={<main><div className="panel"><div className="title">Betöltés…</div></div></main>}>
        {page}
      </Suspense>
    </ErrorBoundary>
  </>
)

// Alkalmazásként telepíthető + offline indulás (csak az élesített oldalon, HTTPS-en)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    let hadController = !!navigator.serviceWorker.controller
    let refreshing = false
    const onControllerChange = () => {
      if (!hadController) {
        hadController = true
        return
      }
      if (refreshing) return
      if (location.pathname.startsWith('/admin') || location.pathname.startsWith('/teszt') || isGameStoreTestPath(location.pathname)) return
      refreshing = true
      location.reload()
    }
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange)
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(reg => {
      const checkUpdate = () => {
        if (!document.hidden) reg.update().catch(() => {})
      }
      reg.update().catch(() => {})
      setInterval(checkUpdate, 5 * 60_000)
      document.addEventListener('visibilitychange', checkUpdate)
      window.addEventListener('focus', checkUpdate)
      window.addEventListener('pageshow', checkUpdate)
      window.addEventListener('online', checkUpdate)
    }).catch(() => {})
  })
}
