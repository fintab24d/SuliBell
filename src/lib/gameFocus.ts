import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { isActiveBetaFeature, subscribeActiveBeta, type BetaFeatureId } from './betaFeatures'
import { clampCompactWindowPos, sanitizeStoredWindowPos, type WindowPoint } from './focusWindow'

export const GAME_FOCUS_EVENT = 'sulibell:game-focus'
export const FOCUS_SIZE_EVENT = 'sulibell:focus-size'
export const FOCUS_POS_EVENT = 'sulibell:focus-pos'

const FOCUS_SIZE_KEY = 'sulibell-focus-size'
const FOCUS_POS_KEY = 'sulibell-focus-pos'
const ZEN_SIZE_KEY = 'sulibell-zen-size'
const ZEN_POS_KEY = 'sulibell-zen-pos'

export type FocusSize = 'large' | 'compact'
export type FocusKind = 'game' | 'zen'

const openInstances = new Map<number, { kind: FocusKind; size: FocusSize }>()
let nextInstanceId = 1

function sizeKeyFor(kind: FocusKind): string {
  return kind === 'zen' ? ZEN_SIZE_KEY : FOCUS_SIZE_KEY
}

function posKeyFor(kind: FocusKind): string {
  return kind === 'zen' ? ZEN_POS_KEY : FOCUS_POS_KEY
}

export function useBetaFeature(id: BetaFeatureId): boolean {
  const [on, setOn] = useState<boolean>(() => isActiveBetaFeature(id))

  useEffect(() => {
    setOn(isActiveBetaFeature(id))
    return subscribeActiveBeta(() => setOn(isActiveBetaFeature(id)))
  }, [id])

  return on
}

export function readFocusSize(kind: FocusKind = 'game'): FocusSize {
  try {
    return localStorage.getItem(sizeKeyFor(kind)) === 'compact' ? 'compact' : 'large'
  } catch {
    return 'large'
  }
}

export function writeFocusSize(size: FocusSize, kind: FocusKind = 'game') {
  try {
    localStorage.setItem(sizeKeyFor(kind), size)
  } catch { /* ignore */ }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(FOCUS_SIZE_EVENT))
  }
  if (openInstances.size > 0) {
    syncDocumentFocusState()
  }
}

export function toggleFocusSize(kind: FocusKind = 'game'): FocusSize {
  const next: FocusSize = readFocusSize(kind) === 'compact' ? 'large' : 'compact'
  writeFocusSize(next, kind)
  return next
}

function readStoredPos(kind: FocusKind): WindowPoint | null {
  try {
    const raw = localStorage.getItem(posKeyFor(kind))
    if (!raw) return null
    return sanitizeStoredWindowPos(JSON.parse(raw))
  } catch {
    return null
  }
}

function writeStoredPos(kind: FocusKind, pos: WindowPoint | null) {
  try {
    const key = posKeyFor(kind)
    if (pos) localStorage.setItem(key, JSON.stringify(pos))
    else localStorage.removeItem(key)
  } catch { /* ignore */ }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(FOCUS_POS_EVENT))
  }
}

export function isGameFocusActive(): boolean {
  return openInstances.size > 0
}

function syncDocumentFocusState() {
  const canCompact = isActiveBetaFeature('compact-focus-mode')
  let anyLarge = false
  let zenSize: FocusSize | null = null

  for (const inst of openInstances.values()) {
    const eff: FocusSize = canCompact ? inst.size : 'large'
    if (eff === 'large') anyLarge = true
    if (inst.kind === 'zen') zenSize = eff
  }

  if (typeof document !== 'undefined') {
    if (openInstances.size > 0) {
      document.documentElement.dataset.gameFocus = '1'
      document.documentElement.dataset.gameFocusSize = anyLarge ? 'large' : 'compact'
      if (zenSize) document.documentElement.dataset.zenFocus = zenSize
      else delete document.documentElement.dataset.zenFocus
      document.body.style.overflow = anyLarge ? 'hidden' : ''
    } else {
      delete document.documentElement.dataset.gameFocus
      delete document.documentElement.dataset.gameFocusSize
      delete document.documentElement.dataset.zenFocus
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
  if (openInstances.size > 0) syncDocumentFocusState()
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

export function useGameFocusModal(
  open: boolean,
  onClose: () => void,
  kind: FocusKind = 'game',
  size: FocusSize = 'large',
) {
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const idRef = useRef<number | null>(null)

  useEffect(() => {
    if (!open) return
    const id = nextInstanceId++
    idRef.current = id
    openInstances.set(id, { kind, size })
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
      openInstances.delete(id)
      if (idRef.current === id) idRef.current = null
      syncDocumentFocusState()
    }
  }, [open, kind])

  useEffect(() => {
    if (!open || idRef.current === null) return
    openInstances.set(idRef.current, { kind, size })
    syncDocumentFocusState()
  }, [open, kind, size])
}

/** Eseménynév: a nagy játékablak eltakarta, illetve szabaddá tette az oldalt. */
export const PAGE_COVER_EVENT = 'sulibell:page-cover'
let pageCovered = false
/** Igaz, ha egy nagy játékablak teljesen eltakarja az oldalt. (Ha a Zen Óra is nyitva van, akkor nem: azon látszik az idő.) */
export const isPageCovered = () => pageCovered && !document.documentElement.dataset.zenFocus
function setPageCovered(on: boolean) {
  if (pageCovered === on) return
  pageCovered = on
  window.dispatchEvent(new Event(PAGE_COVER_EVENT))
}

/**
 * A nagy Fókusz ablak mögötti, nem látszó oldalrészek pihentetése: a böngésző nem számolja, nem tördeli és nem festi őket.
 * A méretüket megjegyzi, így bezáráskor minden ugyanott van, a görgetés sem ugrik el.
 * Beágyazott lejátszóhoz nem nyúl (a zene szól tovább), és másik nyitott fókuszablakhoz sem (pl. a játék mellett nyitva hagyott kis Zen Óra).
 */
function restPageBehind(wrap: HTMLElement): () => void {
  if (typeof CSS === 'undefined' || !CSS.supports('content-visibility', 'hidden')) return () => {}
  const touched: HTMLElement[] = []
  const plan: { el: HTMLElement; w: number; h: number }[] = []
  for (let n: HTMLElement | null = wrap; n && n !== document.body; n = n.parentElement) {
    for (const sib of Array.from(n.parentElement?.children ?? [])) {
      if (sib === n || !(sib instanceof HTMLElement) || /^(SCRIPT|STYLE|LINK|CANVAS|TEMPLATE)$/.test(sib.tagName)) continue
      if (sib.matches('.game-focus-wrap.is-open') || sib.querySelector('iframe, .game-focus-wrap.is-open')) continue
      if (!sib.offsetHeight) continue
      const cs = getComputedStyle(sib)
      const sum = (...p: string[]) => p.reduce((n, k) => n + (parseFloat(cs.getPropertyValue(k)) || 0), 0)
      plan.push({
        el: sib,
        w: sib.offsetWidth - sum('padding-left', 'padding-right', 'border-left-width', 'border-right-width'),
        h: sib.offsetHeight - sum('padding-top', 'padding-bottom', 'border-top-width', 'border-bottom-width'),
      })
    }
  }
  for (const { el, w, h } of plan) {
    el.style.setProperty('contain-intrinsic-size', `${w}px ${h}px`)
    el.dataset.gfRest = '1'
    touched.push(el)
  }
  return () => {
    for (const el of touched) {
      delete el.dataset.gfRest
      el.style.removeProperty('contain-intrinsic-size')
    }
  }
}

export function useAnimatedGameFocus(
  enabled: boolean,
  onAbortPlay?: () => void,
  kind: FocusKind = 'game',
) {
  const [open, setOpen] = useState(false)
  const [closing, setClosing] = useState(false)
  const [rawSize, setRawSize] = useState<FocusSize>(() => readFocusSize(kind))
  const [compactPos, setCompactPos] = useState<WindowPoint | null>(() => readStoredPos(kind))
  const canToggleSize = useBetaFeature('compact-focus-mode')
  const closeTimerRef = useRef<number | null>(null)
  const settleTimerRef = useRef<number | null>(null)
  const abortRef = useRef(onAbortPlay)
  abortRef.current = onAbortPlay
  const shellRef = useRef<HTMLDivElement | null>(null)
  const dragCleanupRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    const syncSize = () => setRawSize(readFocusSize(kind))
    const syncPos = () => setCompactPos(readStoredPos(kind))
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === sizeKeyFor(kind)) syncSize()
      if (!e.key || e.key === posKeyFor(kind)) syncPos()
    }
    syncSize()
    syncPos()
    window.addEventListener(FOCUS_SIZE_EVENT, syncSize)
    window.addEventListener(FOCUS_POS_EVENT, syncPos)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(FOCUS_SIZE_EVENT, syncSize)
      window.removeEventListener(FOCUS_POS_EVENT, syncPos)
      window.removeEventListener('storage', onStorage)
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
      }
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current)
      }
      dragCleanupRef.current?.()
    }
  }, [kind])

  const openFocus = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current)
      settleTimerRef.current = null
    }
    shellRef.current?.classList.remove('is-settled')
    setClosing(false)
    setOpen(true)
    settleTimerRef.current = window.setTimeout(() => {
      settleTimerRef.current = null
      shellRef.current?.classList.add('is-settled')
    }, 280)
  }, [])

  const closeFocus = useCallback(() => {
    abortRef.current?.()
    dragCleanupRef.current?.()
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current)
      settleTimerRef.current = null
    }
    shellRef.current?.classList.remove('is-settled')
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

  const focusOpen = enabled && open
  const focusClosing = enabled && closing
  const focusSize: FocusSize = canToggleSize ? rawSize : 'large'
  const isCompactFocus = focusSize === 'compact'

  useGameFocusModal(focusOpen, closeFocus, kind, focusSize)

  // Nagy nézetben, a nyitó animáció után: a takart oldal pihen; bezáráskor (még a kiúszás előtt) visszajön
  const restBehind = focusOpen && !focusClosing && !isCompactFocus
  useEffect(() => {
    if (!restBehind) return
    let undo: (() => void) | null = null
    const t = window.setTimeout(() => {
      const wrap = shellRef.current?.closest('.game-focus-wrap') as HTMLElement | null
      if (!wrap) return
      undo = restPageBehind(wrap)
      if (kind === 'game') setPageCovered(true)
    }, 320)
    return () => {
      window.clearTimeout(t)
      undo?.()
      if (kind === 'game') setPageCovered(false)
    }
  }, [restBehind, kind])

  const handleToggleSize = useCallback(() => {
    toggleFocusSize(kind)
  }, [kind])

  const resetCompactPos = useCallback(() => {
    writeStoredPos(kind, null)
    setCompactPos(null)
  }, [kind])

  // Nagy nézetre váltáskor vagy pozíció-törléskor takarítsuk le az esetleges imperatív inline koordinátákat
  useEffect(() => {
    if (!focusOpen || isCompactFocus) return
    const shell = shellRef.current
    if (!shell) return
    shell.style.position = ''
    shell.style.left = ''
    shell.style.top = ''
    shell.style.right = ''
    shell.style.bottom = ''
    shell.style.margin = ''
  }, [focusOpen, isCompactFocus])

  // Képernyőn belül tartás ablak-átméretezéskor és kompakt módra váltáskor
  useEffect(() => {
    if (!focusOpen || !isCompactFocus || !compactPos) return
    const clampCurrent = () => {
      const shell = shellRef.current
      if (!shell) return
      const rect = shell.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      const next = clampCompactWindowPos(
        compactPos.x,
        compactPos.y,
        rect.width,
        rect.height,
        window.innerWidth,
        window.innerHeight,
      )
      if (next.x !== compactPos.x || next.y !== compactPos.y) {
        writeStoredPos(kind, next)
        setCompactPos(next)
      }
    }
    const raf = requestAnimationFrame(clampCurrent)
    window.addEventListener('resize', clampCurrent)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', clampCurrent)
    }
  }, [focusOpen, isCompactFocus, compactPos, kind])

  const onDragPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (!focusOpen || !isCompactFocus) return
      if (e.pointerType === 'mouse' && e.button !== 0) return
      const target = e.target as HTMLElement | null
      if (target?.closest('button, a, input, select, textarea, label, [role="button"]')) return
      const shell = shellRef.current
      if (!shell) return

      dragCleanupRef.current?.()
      e.preventDefault()

      const rect = shell.getBoundingClientRect()
      const startX = e.clientX
      const startY = e.clientY
      const origLeft = rect.left
      const origTop = rect.top
      const winW = rect.width
      const winH = rect.height
      let curX = Math.round(origLeft)
      let curY = Math.round(origTop)
      let dragged = false

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX
        const dy = ev.clientY - startY
        if (!dragged) {
          if (Math.hypot(dx, dy) < 2) return
          dragged = true
          shell.classList.add('is-settled')
          shell.style.position = 'fixed'
          shell.style.right = 'auto'
          shell.style.bottom = 'auto'
          shell.style.margin = '0'
          shell.classList.add('is-dragging')
          document.documentElement.dataset.draggingFocus = '1'
        }
        const clamped = clampCompactWindowPos(
          origLeft + dx,
          origTop + dy,
          winW,
          winH,
          window.innerWidth,
          window.innerHeight,
        )
        curX = clamped.x
        curY = clamped.y
        shell.style.left = `${curX}px`
        shell.style.top = `${curY}px`
      }

      const cleanup = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
        shell.classList.remove('is-dragging')
        delete document.documentElement.dataset.draggingFocus
        if (dragCleanupRef.current === cleanup) dragCleanupRef.current = null
      }

      const onUp = () => {
        cleanup()
        if (!dragged) return
        const finalPos: WindowPoint = { x: curX, y: curY }
        writeStoredPos(kind, finalPos)
        setCompactPos(finalPos)
      }

      dragCleanupRef.current = cleanup
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    },
    [focusOpen, isCompactFocus, kind],
  )

  const onHeadDoubleClick = useCallback(
    (e: ReactMouseEvent<HTMLElement>) => {
      if (!canToggleSize) return
      const target = e.target as HTMLElement | null
      if (target?.closest('button, a, input, select, textarea, label, [role="button"]')) return
      handleToggleSize()
    },
    [canToggleSize, handleToggleSize],
  )

  const focusShellStyle: CSSProperties | undefined =
    focusOpen && isCompactFocus && compactPos
      ? {
          position: 'fixed',
          left: `${compactPos.x}px`,
          top: `${compactPos.y}px`,
          right: 'auto',
          bottom: 'auto',
          margin: 0,
        }
      : undefined

  const focusWrapClass = !focusOpen
    ? 'game-focus-wrap'
    : `game-focus-wrap is-open${isCompactFocus ? ' is-compact' : ''}${focusClosing ? ' is-closing' : ''}`

  return {
    focusOpen,
    focusClosing,
    focusSize,
    isCompactFocus,
    canToggleSize,
    toggleFocusSize: handleToggleSize,
    focusWrapClass,
    shellRef,
    focusShellStyle,
    onDragPointerDown,
    onHeadDoubleClick,
    resetCompactPos,
    openFocus,
    closeFocus,
  }
}
