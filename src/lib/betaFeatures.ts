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

export type BetaFeatureId = 'live-tab-timer' | 'zen-clock-mode' | 'compact-focus-mode' | 'game-difficulties' | 'dodge-game' | 'hex-cica'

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
    desc: 'Egykattintásos, zavaró panelektől mentes óriás neon visszaszámláló ablak a „Most” kártyán (nagy és kompakt nézettel) — tanuláshoz, dolgozathoz vagy kivetítéshez.',
    addedVer: '5.14',
    defaultLive: false,
  },
  {
    id: 'compact-focus-mode',
    icon: '🗗',
    title: 'Kompakt (kis ablakos) fókusz mód',
    desc: 'A játékok és a Zen Óra fókusz ablaka egy kattintással lekicsinyíthető a sarokba, így közben is látszik a fő számláló és az oldal.',
    addedVer: '5.16',
    defaultLive: false,
  },
  {
    id: 'game-difficulties',
    icon: '🎚️',
    title: 'Nehézségi szintek minden játékban',
    desc: 'Könnyű, Normál, Nehéz és Extrém fokozat egyedi sebességgel és pontszorzóval a Reflex, Villámkvíz, Ünnepi fogó és mind az 5 Hétvégi Árkád játékban.',
    addedVer: '5.16',
    defaultLive: false,
  },
  {
    id: 'dodge-game',
    icon: '🌀',
    title: 'Neon Kitérő játék a Mini-Arénában',
    desc: 'Új, egérrel (telefonon ujjal) irányított kitérős játék: kerüld a pálya széleiről beúszó neon gömböket, minél tovább bírod, annál több pont. Mai személyes csúcs, örök rekord és saját napi iskolai toplista. Élesítés előtt futtasd le a supabase/update42.sql-t!',
    addedVer: '5.20',
    defaultLive: false,
  },
  {
    id: 'hex-cica',
    icon: '🐱',
    title: 'Hex Cica – élő kabala és AI-asszisztens',
    desc: 'Élő, szőrös 3D-s SuliBell kabalacica a jobb alsó sarokban: simogatható, játszani lehet vele, követi az órákat, a szünetet és a SuliRádiót, és AI-asszisztensként válaszol a kérdésekre. Gyenge gépen és Potato módban a rajzolt változata látszik.',
    addedVer: '5.22',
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

interface ActiveBetaContext {
  sandbox: boolean
  sandboxOverrides?: Record<string, boolean>
  liveIds: Set<string>
}

let activeCtx: ActiveBetaContext = { sandbox: false, liveIds: new Set() }
let activeCtxKey = ''
const betaListeners = new Set<() => void>()

export function setActiveBetaContext(opts: {
  sandbox: boolean
  sandboxOverrides?: Record<string, boolean>
  liveIds: ReadonlySet<string>
}): void {
  const sortedLive = Array.from(opts.liveIds).sort().join(',')
  const ovStr = opts.sandboxOverrides ? JSON.stringify(opts.sandboxOverrides) : ''
  const nextKey = `${opts.sandbox ? '1' : '0'}|${ovStr}|${sortedLive}`
  if (nextKey === activeCtxKey) return
  activeCtxKey = nextKey
  activeCtx = {
    sandbox: opts.sandbox,
    sandboxOverrides: opts.sandboxOverrides ? { ...opts.sandboxOverrides } : undefined,
    liveIds: new Set(opts.liveIds),
  }
  for (const fn of betaListeners) fn()
}

export function isActiveBetaFeature(id: BetaFeatureId): boolean {
  return isBetaFeatureEnabled(id, activeCtx)
}

export function subscribeActiveBeta(fn: () => void): () => void {
  betaListeners.add(fn)
  return () => {
    betaListeners.delete(fn)
  }
}
