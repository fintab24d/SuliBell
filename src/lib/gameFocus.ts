import { useCallback, useEffect, useRef, useState } from 'react'
import { isActiveBetaFeature, subscribeActiveBeta, type BetaFeatureId } from './betaFeatures'

export const GAME_FOCUS_EVENT = 'sulibell:game-focus'
export const FOCUS_SIZE_EVENT = 'sulibell:focus-size'
const FOCUS_SIZE_KEY = 'sulibell-focus-size'

export type FocusSize = 'large' | 'compact'

let activeFocusCount = 0

export function useBetaFeature(id: BetaFeatureId): boolean {
  const [on, setOn] = useState<boolean>(() => isActiveBetaFeature(id))

  useEffect(() => {
    setOn(isActiveBetaFeature(id))
    return subscribeActiveBeta(() => setOn(isActiveBetaFeature(id)))
  }, [id])

  return on
}

export function readFocusSize(): FocusSize {
  try {
    return localStorage.getItem(FOCUS_SIZE_KEY) === 'compact' ? 'compact' : 'large'
  } catch {
    return 'large'
  }
}

export function writeFocusSize(size: FocusSize) {
  try {
    localStorage.setItem(FOCUS_SIZE_KEY, size)
  } catch { /* ignore */ }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(FOCUS_SIZE_EVENT))
  }
  if (activeFocusCount > 0) {
    syncDocumentFocusState()
  }
}

export function toggleFocusSize(): FocusSize {
  const next: FocusSize = readFocusSize() === 'compact' ? 'large' : 'compact'
  writeFocusSize(next)
  return next
}

export function isGameFocusActive(): boolean {
  return activeFocusCount > 0
}

function syncDocumentFocusState() {
  const effectiveSize: FocusSize = isActiveBetaFeature('compact-focus-mode') ? readFocusSize() : 'large'
  if (typeof document !== 'undefined') {
    if (activeFocusCount > 0) {
      document.documentElement.dataset.gameFocus = '1'
      document.documentElement.dataset.gameFocusSize = effectiveSize
      document.body.style.overflow = effectiveSize === 'large' ? 'hidden' : ''
    } else {
      delete document.documentElement.dataset.gameFocus
      delete document.documentElement.dataset.gameFocusSize
      document.body.style.overflow = ''
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(GAME_FOCUS_EVENT))
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')))
    window.setTimeout(() => window.dispatchEvent(new Event('resize')), 60)
    window.setTimeout(() => window.dispatchEvent(new Event('resize')), 260)
  }
}

subscribeActiveBeta(() => {
  if (activeFocusCount > 0) syncDocumentFocusState()
})

export function useGameFocusActive(): boolean {
  const [active, setActive] = useState<boolean>(() => isGameFocusActive())

  useEffect(() => {
    const sync = () => setActive(isGameFocusActive())
    sync()
    window.addEventListener(GAME_FOCUS_EVENT, sync)
    return () => window.removeEventListener(GAME_FOCUS_EVENT, sync)
  }, [])

  return active
}

export function useGameFocusModal(open: boolean, onClose: () => void) {
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return
    activeFocusCount += 1
    syncDocumentFocusState()

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onCloseRef.current()
      }
    }
    window.addEventListener('keydown', onKeyDown)

    return () => {
      window.removeEventListener('keydown', onKeyDown)
      activeFocusCount = Math.max(0, activeFocusCount - 1)
      syncDocumentFocusState()
    }
  }, [open])
}

export function useAnimatedGameFocus(enabled: boolean, onAbortPlay?: () => void) {
  const [open, setOpen] = useState(false)
  const [closing, setClosing] = useState(false)
  const [rawSize, setRawSize] = useState<FocusSize>(() => readFocusSize())
  const canToggleSize = useBetaFeature('compact-focus-mode')
  const closeTimerRef = useRef<number | null>(null)
  const abortRef = useRef(onAbortPlay)
  abortRef.current = onAbortPlay

  useEffect(() => {
    const syncSize = () => setRawSize(readFocusSize())
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === FOCUS_SIZE_KEY) syncSize()
    }
    window.addEventListener(FOCUS_SIZE_EVENT, syncSize)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(FOCUS_SIZE_EVENT, syncSize)
      window.removeEventListener('storage', onStorage)
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
      }
    }
  }, [])

  const openFocus = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    setClosing(false)
    setOpen(true)
  }, [])

  const closeFocus = useCallback(() => {
    abortRef.current?.()
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced || (typeof document !== 'undefined' && document.documentElement.dataset.potato === '1')) {
      setClosing(false)
      setOpen(false)
      return
    }
    setClosing(true)
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current)
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      setClosing(false)
      setOpen(false)
    }, 210)
  }, [])

  useGameFocusModal(enabled && open, closeFocus)

  const focusOpen = enabled && open
  const focusClosing = enabled && closing
  const focusSize: FocusSize = canToggleSize ? rawSize : 'large'
  const isCompactFocus = focusSize === 'compact'
  const focusWrapClass = !focusOpen
    ? 'game-focus-wrap'
    : `game-focus-wrap is-open${isCompactFocus ? ' is-compact' : ''}${focusClosing ? ' is-closing' : ''}`

  return {
    focusOpen,
    focusClosing,
    focusSize,
    isCompactFocus,
    canToggleSize,
    toggleFocusSize,
    focusWrapClass,
    openFocus,
    closeFocus,
  }
}
