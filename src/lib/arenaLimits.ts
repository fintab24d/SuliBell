export const BIG_BREAK_THRESHOLD_SEC = 720

export type ArenaGameKind = 'reflex' | 'quiz' | 'snake' | 'dodge'

export type ArenaLimitKind =
  | 'lesson_forbidden'
  | 'lesson_quiz'
  | 'short_break'
  | 'big_break'
  | 'unlimited'

export interface ArenaPlayAllowance {
  kind: ArenaLimitKind
  storageKey: string | null
  maxPlays: number | null
  played: number
  left: number | null
  locked: boolean
  statusHint: string | null
  lockError: string
  lockButtonLabel: string
}

export function computeArenaPlayAllowance(opts: {
  mode: ArenaGameKind
  phase: string
  periodKey?: string
  breakTotalSec?: number
  playMap: Record<string, number>
}): ArenaPlayAllowance {
  const { mode, phase, periodKey, breakTotalSec, playMap } = opts

  if (phase === 'lesson') {
    if (mode !== 'quiz') {
      return {
        kind: 'lesson_forbidden',
        storageKey: null,
        maxPlays: 0,
        played: 0,
        left: 0,
        locked: true,
        statusHint:
          '📚 Tanóra közben ezzel a játékkal nem lehet játszani — óra alatt csak a 🧠 Napi Villámkvíz indítható (óránként 1×)!',
        lockError:
          'Tanóra közben csak a Napi Villámkvízzel lehet játszani (óránként 1 alkalommal)!',
        lockButtonLabel: '📚 Tanóra alatt nem indítható',
      }
    }

    const storageKey = `${periodKey || 'lesson'}:quiz`
    const played = playMap[storageKey] ?? 0
    const maxPlays = 1
    const left = Math.max(0, maxPlays - played)
    const locked = played >= maxPlays

    return {
      kind: 'lesson_quiz',
      storageKey,
      maxPlays,
      played,
      left,
      locked,
      statusHint: locked
        ? '⏸️ Ezen a tanórán már lejátszottad az 1 engedélyezett Villámkvízt! A szünetben újra játszhatsz.'
        : '📚 Tanóra közben a Napi Villámkvíz ezen az órán 1 alkalommal indítható (még 1/1)!',
      lockError:
        'Ezen a tanórán már játszottál a Villámkvízzel! Óránként 1 játék engedélyezett.',
      lockButtonLabel: '⏸️ Órai limit elérve (1/1)',
    }
  }

  if (phase === 'break') {
    const totalSec = breakTotalSec ?? 600
    const isBigBreak = totalSec > BIG_BREAK_THRESHOLD_SEC
    const maxPlays = isBigBreak ? 5 : 2
    const breakLabel = isBigBreak ? 'Nagy szünet' : 'Szünet'
    const storageKey = `${periodKey || 'break'}:${mode}`
    const played = playMap[storageKey] ?? 0
    const left = Math.max(0, maxPlays - played)
    const locked = played >= maxPlays

    return {
      kind: isBigBreak ? 'big_break' : 'short_break',
      storageKey,
      maxPlays,
      played,
      left,
      locked,
      statusHint: locked
        ? `⏸️ Ebben a szünetben már lejátszottad mind a(z) ${maxPlays} engedélyezett kört! A következő szünetben újra játszhatsz.`
        : `⏱️ ${breakLabel}: ebben a szünetben még ${left} / ${maxPlays} kör indítható!`,
      lockError: `Ebben a szünetben már elérted a(z) ${maxPlays} játékos limitet!`,
      lockButtonLabel: `⏸️ Szüneti limit elérve (${maxPlays}/${maxPlays})`,
    }
  }

  return {
    kind: 'unlimited',
    storageKey: null,
    maxPlays: null,
    played: 0,
    left: null,
    locked: false,
    statusHint: '🎉 Tanítási időn kívül: korlátlan a játék!',
    lockError: '',
    lockButtonLabel: '',
  }
}
