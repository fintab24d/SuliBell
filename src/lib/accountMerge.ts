/** Tiszta összefésülő segédfüggvények a PIN-kódos fiókadatok szinkronizálásához (Node tesztekből is futtatható). */

export type BestScoresMap = Record<string, number>

export interface SyncedAccountData {
  vipPrefs?: Record<string, unknown>
  mySchedule?: Record<string, unknown>
  advent?: Record<string, unknown>
  bestScores?: BestScoresMap
}

export function sanitizeBestScoreKey(raw: string): string | null {
  if (raw === 'snake' || raw === 'dodge') return raw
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

export const ADVENT_STORAGE_KEY = 'sulibell_advent_2026_v1'
export const LEGACY_ADVENT_SYNC_KEY = 'sulibell-advent-v1'

export type SyncedHolidayThemeMode = 'auto' | 'off' | 'christmas' | 'aurora' | 'gingerbread'
export type SyncedAdventBellId = 'sleigh-bells' | 'jingle-8bit' | 'hohoho'

export interface SyncedAdventState {
  openedDays: number[]
  themeMode: SyncedHolidayThemeMode
  snowEnabled: boolean
  santaFrameEnabled: boolean
  snakeSkinEnabled: boolean
  bellSound: SyncedAdventBellId | null
}

const VALID_HOLIDAY_MODES: ReadonlyArray<SyncedHolidayThemeMode> = ['auto', 'off', 'christmas', 'aurora', 'gingerbread']
const VALID_ADVENT_BELLS: ReadonlyArray<SyncedAdventBellId> = ['sleigh-bells', 'jingle-8bit', 'hohoho']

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

export function sanitizeAdventData(input: unknown): SyncedAdventState | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const p = input as Record<string, unknown>
  const themeMode: SyncedHolidayThemeMode = VALID_HOLIDAY_MODES.includes(p.themeMode as SyncedHolidayThemeMode)
    ? (p.themeMode as SyncedHolidayThemeMode)
    : 'auto'
  const bellSound: SyncedAdventBellId | null = VALID_ADVENT_BELLS.includes(p.bellSound as SyncedAdventBellId)
    ? (p.bellSound as SyncedAdventBellId)
    : null
  return {
    openedDays: mergeAdventOpenedDays(p.openedDays, []),
    themeMode,
    snowEnabled: p.snowEnabled === true,
    santaFrameEnabled: p.santaFrameEnabled === true,
    snakeSkinEnabled: p.snakeSkinEnabled === true,
    bellSound,
  }
}

export function mergeAdventData(primary: unknown, secondary: unknown): SyncedAdventState | null {
  const p = sanitizeAdventData(primary)
  const s = sanitizeAdventData(secondary)
  if (!p && !s) return null
  if (!p) return s
  if (!s) return p
  return {
    ...p,
    openedDays: mergeAdventOpenedDays(p.openedDays, s.openedDays),
  }
}
