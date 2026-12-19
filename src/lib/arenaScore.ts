/**
 * Tiszta (DOM-mentes) Aréna, Snake és Neon Kitérő pontszám-számítási / korlátozási segédfüggvények.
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

export type DodgeDiffId = 'easy' | 'normal' | 'hard' | 'extreme'

/** Neon Kitérő pontszorzók nehézségi szintenként. */
export const DODGE_PTS_MULT: Record<DodgeDiffId, number> = {
  easy: 0.8,
  normal: 1,
  hard: 1.4,
  extreme: 1.8,
}

/** Neon Kitérő pontszám: minden túlélt tized másodperc 1 alappont, a nehézségi szorzóval (pl. Normál 30,0 mp = 300 p). */
export function calcDodgePoints(survivedMs: number, diff: DodgeDiffId): number {
  if (!Number.isFinite(survivedMs) || survivedMs <= 0) return 0
  const tenths = Math.floor(survivedMs / 100)
  const mult = DODGE_PTS_MULT[diff] ?? 1
  return Math.min(ARENA_MAX_SCORE, Math.floor(tenths * mult + 1e-9))
}

/** Normalizálja és biztonságos felső korlát közé szorítja a beküldött Aréna pontszámot. */
export function sanitizeArenaScore(rawScore: number): number {
  if (!Number.isFinite(rawScore)) return 0
  const s = Math.floor(rawScore)
  if (s <= 0) return 0
  return Math.min(ARENA_MAX_SCORE, s)
}
