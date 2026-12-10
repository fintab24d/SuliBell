/**
 * Tiszta (DOM-mentes) Aréna és Snake pontszám-számítási / korlátozási segédfüggvények.
 * Node tesztekből és böngészőből egyaránt futtatható.
 */

export const ARENA_MAX_SCORE = 250_000

export type SnakeDiffId = 'easy' | 'normal' | 'hard' | 'extreme'

export const SNAKE_PTS_PER_APPLE: Record<SnakeDiffId, number> = {
  easy: 10,
  normal: 15,
  hard: 25,
  extreme: 40,
}

/** Kiszámítja a Snake pontszámot az megevett almák száma és a nehézségi fok alapján. */
export function calcSnakePoints(appleCount: number, diff: SnakeDiffId): number {
  if (!Number.isFinite(appleCount) || appleCount <= 0) return 0
  const mult = SNAKE_PTS_PER_APPLE[diff] ?? 15
  return Math.min(ARENA_MAX_SCORE, Math.floor(appleCount) * mult)
}

/** Normalizálja és biztonságos felső korlát közé szorítja a beküldött Aréna pontszámot. */
export function sanitizeArenaScore(rawScore: number): number {
  if (!Number.isFinite(rawScore)) return 0
  const s = Math.floor(rawScore)
  if (s <= 0) return 0
  return Math.min(ARENA_MAX_SCORE, s)
}
