import { useCallback, useEffect, useRef, useState } from 'react'
import { canApplyAutoUpdateNow, isNewerBuild, parseVersionPayload } from './autoUpdate'

const RELOAD_GUARD_KEY = 'sulibell-auto-reloaded-build'
const POLL_MS = 90_000
const MIN_CHECK_GAP_MS = 20_000
const COUNTDOWN_SEC = 4

function readLastReloadedBuild(): string | null {
  try {
    return sessionStorage.getItem(RELOAD_GUARD_KEY)
  } catch {
    return null
  }
}

function writeLastReloadedBuild(buildId: string) {
  try {
    sessionStorage.setItem(RELOAD_GUARD_KEY, buildId)
  } catch { /* ignore */ }
}

/**
 * Csendes, automatikus verzió-figyelés (`/version.json`):
 * - Végtelen újratöltés elleni védelem `sessionStorage`-szel
 * - Nem szakít félbe játékot, Fókusz módot vagy az utolsó 30 mp-es csengetést
 * - Soha nem fut `/admin` vagy `/teszteles` oldalon
 */
export function useAutoUpdate(opts: {
  sandbox: boolean
  gameFocusActive: boolean
  phase: string
  remainingSec: number
  maintActive: boolean
}) {
  const currentBuildId = typeof __APP_BUILD_ID__ === 'string' ? __APP_BUILD_ID__ : ''
  const [pendingBuildId, setPendingBuildId] = useState<string | null>(null)
  const [countdownSec, setCountdownSec] = useState<number | null>(null)
  const lastCheckAtRef = useRef(0)
  const reloadingRef = useRef(false)

  const pathname = typeof location !== 'undefined' ? location.pathname : '/'
  const isIgnoredRoute =
    opts.sandbox ||
    pathname.toLowerCase().startsWith('/admin') ||
    pathname.toLowerCase().startsWith('/teszt')

  const triggerReload = useCallback((buildId: string) => {
    if (reloadingRef.current) return
    reloadingRef.current = true
    writeLastReloadedBuild(buildId)
    location.reload()
  }, [])

  const reloadNow = useCallback(() => {
    if (pendingBuildId) triggerReload(pendingBuildId)
  }, [pendingBuildId, triggerReload])

  useEffect(() => {
    if (isIgnoredRoute || !currentBuildId) return
    let alive = true

    const check = async (force = false) => {
      if (!force && document.hidden) return
      const now = Date.now()
      if (!force && now - lastCheckAtRef.current < MIN_CHECK_GAP_MS) return
      lastCheckAtRef.current = now
      try {
        const res = await fetch(`/version.json?t=${now}`, { cache: 'no-store' })
        if (!res.ok) return
        const info = parseVersionPayload(await res.json())
        if (!alive || !info) return
        if (isNewerBuild(currentBuildId, info.buildId, readLastReloadedBuild())) {
          setPendingBuildId(prev => (prev === info.buildId ? prev : info.buildId))
        }
      } catch {
        /* hálózati hiba vagy offline állapot: marad a jelenlegi verzió */
      }
    }

    const startTimer = window.setTimeout(() => { void check(true) }, 15_000)
    const interval = window.setInterval(() => { void check(false) }, POLL_MS)
    const onWake = () => {
      if (!document.hidden) void check(false)
    }
    document.addEventListener('visibilitychange', onWake)
    window.addEventListener('focus', onWake)

    return () => {
      alive = false
      window.clearTimeout(startTimer)
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', onWake)
      window.removeEventListener('focus', onWake)
    }
  }, [isIgnoredRoute, currentBuildId])

  const canApply =
    Boolean(pendingBuildId) &&
    canApplyAutoUpdateNow({
      sandbox: opts.sandbox,
      pathname,
      gameFocusActive: opts.gameFocusActive,
      phase: opts.phase,
      remainingSec: opts.remainingSec,
      maintActive: opts.maintActive,
    })

  useEffect(() => {
    if (!pendingBuildId || !canApply) {
      setCountdownSec(null)
      return
    }
    setCountdownSec(COUNTDOWN_SEC)
    const t = window.setInterval(() => {
      setCountdownSec(prev => {
        if (prev === null) return null
        if (prev <= 1) {
          window.clearInterval(t)
          triggerReload(pendingBuildId)
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => window.clearInterval(t)
  }, [pendingBuildId, canApply, triggerReload])

  return {
    pendingBuildId,
    countdownSec,
    reloadNow,
  }
}
