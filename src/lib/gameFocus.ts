import { useCallback, useEffect, useRef, useState } from 'react'

export const GAME_FOCUS_EVENT = 'sulibell:game-focus'

let activeFocusCount = 0

export function isGameFocusActive(): boolean {
  return activeFocusCount > 0
}

function syncDocumentFocusState() {
  if (typeof document !== 'undefined') {
    if (activeFocusCount > 0) {
      document.documentElement.dataset.gameFocus = '1'
      document.body.style.overflow = 'hidden'
    } else {
      delete document.documentElement.dataset.gameFocus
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
  const closeTimerRef = useRef<number | null>(null)
  const abortRef = useRef(onAbortPlay)
  abortRef.current = onAbortPlay

  useEffect(() => {
    return () => {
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
  const focusWrapClass = !focusOpen
    ? 'game-focus-wrap'
    : focusClosing
      ? 'game-focus-wrap is-open is-closing'
      : 'game-focus-wrap is-open'

  return { focusOpen, focusClosing, focusWrapClass, openFocus, closeFocus }
}
