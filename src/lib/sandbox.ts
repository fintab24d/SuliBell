import { useEffect, useState } from 'react'
import type { HexMood } from '../HexCica'

export interface SandboxConfig {
  simTv: boolean
  /** Ha nem null, akkor a valós dátum helyett ez az YYYY-MM-DD nap szimulálódik */
  simDate: string | null
  /** Ha nem null, akkor a valós idő helyett ez a másodperc-érték (0..86399) ketyeg */
  simSecs: number | null
  /** Szimulált idő léptetési sebessége (0 = megállítva, 1 = valós, 5..60 = gyorsítás) */
  timeSpeed: 0 | 1 | 5 | 15 | 60
  /** Nézet mérete a Tesztelő Laborban */
  viewport: 'full' | 'mobile' | 'tablet'
  /** Ha meg van adva, szünnapot/hétvégét szimulál ezzel az indokkal */
  simClosedReason: string | null
  /** Szimulált bajnoki keret (heti / havi) tesztelése */
  simChampTier: 'weekly' | 'monthly' | null
  /** Szimulált szavazás kártya megjelenítése */
  simPoll: boolean
  /** Szüneti zene egyedi YouTube ID és cím */
  simBreakYtId: string
  simBreakTitle: string
  /** Frissítés/karbantartás képernyő tesztelése */
  maintMain: boolean
  maintTv: boolean
  maintText: string
  maintMainStartsAt?: number
  maintTvStartsAt?: number
  /** Kiemelt teljes képernyős riadó/közlemény tesztelése */
  alertActive: boolean
  alertText: string
  /** Teszt változások (elmaradó órák, helyettesítés, teremváltás) */
  extraChanges: { id: string; kind: string; lesson_label: string; text: string }[]
  /** Teszt ebédmenü */
  testMenu: string
  /** Teszt közlemény */
  testAnnouncement: string
  /** Szüneti zene kényszerített tesztelése */
  forceBreakMedia: boolean
  /** Teszt időjárási kód (pl. 61 = eső, 71 = hó, 95 = vihar, null = valós időjárás) */
  simWeatherCode: number | null
  /** Dec. 5. utáni karácsonyi extrák (kukucskáló Mikulás + repülő szán) erőltetett előnézete */
  forceXmasAfterDec5: boolean
  /** Szilveszter / Újév tűzijáték és ünneplés élő előnézete */
  forceNewYear: boolean
  /** Hex Cica szimulált animáció (/teszteles oldalon; null = automatikus) */
  simHexMood: HexMood | null
  /** Helyi béta funkció felülírások (/teszteles-en teszteléshez) */
  betaOverrides: Record<string, boolean>
}

export const DEFAULT_SANDBOX: SandboxConfig = {
  simTv: false,
  simDate: null,
  simSecs: null,
  timeSpeed: 1,
  viewport: 'full',
  simClosedReason: null,
  simChampTier: null,
  simPoll: false,
  simBreakYtId: '',
  simBreakTitle: '',
  maintMain: false,
  maintTv: false,
  maintText: 'Teszt frissítés folyamatban – ezt csak te látod a tesztoldalon!',
  alertActive: false,
  alertText: 'Teszt riadó / fontos közlemény az egész képernyőn!',
  extraChanges: [],
  testMenu: '',
  testAnnouncement: '',
  forceBreakMedia: true,
  simWeatherCode: null,
  forceXmasAfterDec5: false,
  forceNewYear: false,
  simHexMood: null,
  betaOverrides: {},
}

const EVT = 'sulibell:sandbox-change'
let currentSandbox: SandboxConfig = { ...DEFAULT_SANDBOX }

export function getSandbox(): SandboxConfig {
  return currentSandbox
}

export function updateSandbox(patch: Partial<SandboxConfig>) {
  const next: SandboxConfig = { ...currentSandbox, ...patch }
  if (patch.maintMain !== undefined) {
    next.maintMainStartsAt = patch.maintMain ? (!currentSandbox.maintMain ? Date.now() + 10_000 : currentSandbox.maintMainStartsAt) : undefined
  }
  if (patch.maintTv !== undefined) {
    next.maintTvStartsAt = patch.maintTv ? (!currentSandbox.maintTv ? Date.now() + 10_000 : currentSandbox.maintTvStartsAt) : undefined
  }
  currentSandbox = next
  window.dispatchEvent(new Event(EVT))
}

export function resetSandbox() {
  currentSandbox = { ...DEFAULT_SANDBOX }
  window.dispatchEvent(new Event(EVT))
}

export function useSandbox(enabled: boolean) {
  const [cfg, setCfg] = useState<SandboxConfig>(() => getSandbox())

  useEffect(() => {
    if (!enabled) return
    const sync = () => setCfg({ ...getSandbox() })
    window.addEventListener(EVT, sync)
    return () => window.removeEventListener(EVT, sync)
  }, [enabled])

  // Ha szimulált idő van beállítva, a megadott sebességgel léptetjük előre
  useEffect(() => {
    if (!enabled || cfg.simSecs === null || cfg.timeSpeed === 0) return
    const t = setInterval(() => {
      if (currentSandbox.simSecs !== null && currentSandbox.timeSpeed > 0) {
        currentSandbox = { ...currentSandbox, simSecs: (currentSandbox.simSecs + currentSandbox.timeSpeed) % 86400 }
        setCfg({ ...currentSandbox })
      }
    }, 1000)
    return () => clearInterval(t)
  }, [enabled, cfg.simSecs !== null, cfg.timeSpeed])

  return cfg
}
