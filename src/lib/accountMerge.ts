/** Tiszta összefésülő segédfüggvények a PIN-kódos fiókadatok szinkronizálásához (Node tesztekből is futtatható). */

export type BestScoresMap = Record<string, number>

export interface SyncedAccountData {
  vipPrefs?: Record<string, unknown>
  mySchedule?: Record<string, unknown>
  advent?: Record<string, unknown>
  bestScores?: BestScoresMap
}

export function sanitizeBestScoreKey(raw: string): string | null {
  if (raw === 'snake') return raw
  if (/^weekend_[a-z0-9_]{1,24}$/.test(raw)) return raw
  if (/^catch_[a-z0-9_]{1,24}$/.test(raw)) return raw
  return null
}

export function sanitizeBestScoresMap(input: unknown): BestScoresMap {
  const out: BestScoresMap = {}
  if (!input || typeof input !== 'object') return out
  for (const [rawKey, rawVal] of Object.entries(input as Record<string, unknown>)) {
    const k = sanitizeBestScoreKey(rawKey)
    const v = Number(rawVal)
    if (k && Number.isFinite(v) && v > 0) {
      out[k] = Math.floor(v)
    }
  }
  return out
}

export function mergeBestScores(a: unknown, b: unknown): BestScoresMap {
  const ma = sanitizeBestScoresMap(a)
  const mb = sanitizeBestScoresMap(b)
  const out: BestScoresMap = { ...ma }
  for (const [k, v] of Object.entries(mb)) {
    out[k] = Math.max(out[k] ?? 0, v)
  }
  return out
}

export function mergeAdventOpenedDays(a: unknown, b: unknown): number[] {
  const set = new Set<number>()
  for (const list of [a, b]) {
    if (!Array.isArray(list)) continue
    for (const raw of list) {
      const n = Number(raw)
      if (Number.isInteger(n) && n >= 1 && n <= 26) {
        set.add(n)
      }
    }
  }
  return Array.from(set).sort((x, y) => x - y)
}
