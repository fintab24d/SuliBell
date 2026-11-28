export type WeekendGameId = 'dino' | 'flappy' | 'breakout' | 'jumper' | 'invaders'

export interface WeekendGameMeta {
  id: WeekendGameId
  icon: string
  title: string
  shortTitle: string
  hint: string
  accent: string
  accent2: string
}

/** Hétvégénként rotálódó minijátékok (hétfőtől vasárnapig tartó heti ciklusokban váltakoznak). */
export const WEEKEND_GAMES: readonly WeekendGameMeta[] = [
  {
    id: 'dino',
    icon: '🦖',
    title: 'SuliDínó',
    shortTitle: 'Dínó',
    hint: 'Ugorj át az akadályokon, bukj a repülő dolgok alatt! Space / Fel / Koppintás, Le: guggolás',
    accent: '#39ff7a',
    accent2: '#5cf0ff',
  },
  {
    id: 'flappy',
    icon: '🔔',
    title: 'Flappy Bell',
    shortTitle: 'Flappy',
    hint: 'Reptesd át a csengőt a neon kapuk között! Space / Koppintás',
    accent: '#ffd166',
    accent2: '#ff6b9d',
  },
  {
    id: 'breakout',
    icon: '🧱',
    title: 'Neon Falbontó',
    shortTitle: 'Falbontó',
    hint: 'Törd össze a neon téglákat és kapd el a bónuszokat! Egér / ujj / nyilak',
    accent: '#5cf0ff',
    accent2: '#a855f7',
  },
  {
    id: 'jumper',
    icon: '🦘',
    title: 'Felhő-ugró',
    shortTitle: 'Ugró',
    hint: 'Ugorj egyre feljebb a platformokon! Egér / ujj / nyilak',
    accent: '#a78bfa',
    accent2: '#39ff7a',
  },
  {
    id: 'invaders',
    icon: '👾',
    title: 'Neon Űrvédő',
    shortTitle: 'Űrvédő',
    hint: 'Védd meg a sulit az űrhullámoktól! Egér / ujj / nyilak (automata lövés)',
    accent: '#ff5c8a',
    accent2: '#5cf0ff',
  },
] as const

/** Hétfőhöz igazított UTC heti sorszám, így egy hétvége szombatja és vasárnapja mindig ugyanarra a játékra esik. */
export function weekIndexFor(day: string): number {
  const parts = day.split('-').map(Number)
  const y = Number.isFinite(parts[0]) ? parts[0] : 2026
  const m = Number.isFinite(parts[1]) ? parts[1] : 1
  const d = Number.isFinite(parts[2]) ? parts[2] : 1
  const utcDayNum = Math.floor(Date.UTC(y, m - 1, d) / 86400000)
  return Math.floor((utcDayNum - 4) / 7)
}

export function getWeekendGameMeta(id: WeekendGameId): WeekendGameMeta {
  return WEEKEND_GAMES.find(g => g.id === id) ?? WEEKEND_GAMES[0]
}

export function weekendGameForDay(day: string): WeekendGameId {
  const n = WEEKEND_GAMES.length
  const w = weekIndexFor(day)
  return WEEKEND_GAMES[((w % n) + n) % n].id
}

export function nextWeekendGameForDay(day: string): WeekendGameMeta {
  const n = WEEKEND_GAMES.length
  const w = weekIndexFor(day) + 1
  return WEEKEND_GAMES[((w % n) + n) % n]
}
