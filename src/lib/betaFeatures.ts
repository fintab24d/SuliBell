/**
 * Béta / Előzetes funkciókapu (/teszteles → Főoldal fokozatos kiadás).
 *
 * FONTOS SZABÁLY ÚJ FUNKCIÓKHOZ:
 * Minden újonnan fejlesztett diák-funkciót ide vegyél fel `defaultLive: false` értékkel!
 * - A `/teszteles` (Tesztelő Labor) oldalon automatikusan AKTÍV alapból (és ki/be kapcsolható összehasonlításhoz).
 * - Az éles `/` és `/display` oldalakon REJTETT marad mindaddig, amíg a Tulajdonos 1 kattintással
 *   élesre nem kapcsolja a `/teszteles` („🚀 Kiadás & Béta”) vagy `/admin` felületen (`__BETA__:` közlemény).
 *
 * Megjegyzés: Ez a modul NEM importálhatja a Supabase klienst, hogy a `scripts/check-engine.ts` Node-ból is tesztelhesse.
 */

export const BETA_PREFIX = '__BETA__:'

export type BetaFeatureId = 'live-tab-timer' | 'zen-clock-mode'

export interface BetaFeatureDef {
  id: BetaFeatureId
  icon: string
  title: string
  desc: string
  addedVer: string
  defaultLive: boolean
}

export const BETA_FEATURES: readonly BetaFeatureDef[] = [
  {
    id: 'live-tab-timer',
    icon: '⏱️',
    title: 'Élő visszaszámláló a böngészőfül címében',
    desc: 'Másodpercenként mutatja a böngészőfül címében a hátralévő időt és az aktuális órát vagy szünetet, így másik fülön böngészve is látod.',
    addedVer: '5.14',
    defaultLive: false,
  },
  {
    id: 'zen-clock-mode',
    icon: '🧘',
    title: 'Zen Óra (Teljes képernyős fókusz számláló)',
    desc: 'Egykattintásos, zavaró panelektől mentes óriás neon visszaszámláló ablak a „Most” kártyán — tanuláshoz, dolgozathoz vagy kivetítéshez.',
    addedVer: '5.14',
    defaultLive: false,
  },
] as const

export function isBetaAnnouncement(text?: string | null): boolean {
  return typeof text === 'string' && text.startsWith(BETA_PREFIX)
}

export function parseBetaLiveIds(
  announcements?: { id?: string; text: string; active_until?: string | null }[] | null
): Set<string> {
  const res = new Set<string>()
  if (!Array.isArray(announcements)) return res
  const row = announcements.find(a => isBetaAnnouncement(a?.text))
  if (!row) return res
  try {
    const parsed = JSON.parse(row.text.slice(BETA_PREFIX.length))
    if (Array.isArray(parsed?.liveIds)) {
      for (const item of parsed.liveIds) {
        if (typeof item === 'string' && item.trim()) {
          res.add(item.trim())
        }
      }
    }
  } catch {
    /* ignore malformed payload */
  }
  return res
}

export function isBetaFeatureEnabled(
  id: BetaFeatureId,
  opts: {
    sandbox: boolean
    sandboxOverrides?: Record<string, boolean>
    liveIds: ReadonlySet<string>
  }
): boolean {
  const def = BETA_FEATURES.find(f => f.id === id)
  if (opts.sandbox) {
    if (opts.sandboxOverrides && typeof opts.sandboxOverrides[id] === 'boolean') {
      return opts.sandboxOverrides[id]
    }
    return true
  }
  return opts.liveIds.has(id) || Boolean(def?.defaultLive)
}
