/**
 * Tiszta (DOM- és React-mentes) kompakt fókusz-ablak pozíciókezelő segédfüggvények.
 * Node tesztekből és böngészőből egyaránt futtatható.
 */

export interface WindowPoint {
  x: number
  y: number
}

export const COMPACT_WIN_MARGIN = 6

/** A kompakt fókusz-ablak koordinátáit a látható képernyőn belül tartja (legalább `margin` px peremmel). */
export function clampCompactWindowPos(
  x: number,
  y: number,
  winW: number,
  winH: number,
  vpW: number,
  vpH: number,
  margin = COMPACT_WIN_MARGIN,
): WindowPoint {
  if (vpW <= 0 || vpH <= 0) {
    return { x: Math.round(x), y: Math.round(y) }
  }
  const safeW = Math.max(0, Math.min(winW, vpW))
  const safeH = Math.max(0, Math.min(winH, vpH))
  const maxX = Math.max(margin, vpW - safeW - margin)
  const maxY = Math.max(margin, vpH - safeH - margin)
  const minX = Math.min(margin, maxX)
  const minY = Math.min(margin, maxY)
  return {
    x: Math.round(Math.min(maxX, Math.max(minX, x))),
    y: Math.round(Math.min(maxY, Math.max(minY, y))),
  }
}

export function sanitizeStoredWindowPos(raw: unknown): WindowPoint | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.x === 'number' && Number.isFinite(r.x) && typeof r.y === 'number' && Number.isFinite(r.y)) {
    return { x: Math.round(r.x), y: Math.round(r.y) }
  }
  return null
}
