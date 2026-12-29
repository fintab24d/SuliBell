/**
 * Központi képkocka-időzítő és DPR-segédfüggvények:
 * - Normál módban 60+ FPS cél
 * - Potato PC módban (data-potato="1") szigorú 30 FPS felső korlát és DPR = 1
 *
 * Szándékosan DOM-független alaplogikával, hogy Node-tesztből is futtatható legyen.
 */

export const POTATO_MAX_FPS = 30
export const NORMAL_TARGET_FPS = 60

export function isPotatoActive(): boolean {
  return typeof document !== 'undefined' && document.documentElement.dataset.potato === '1'
}

export function resolveTargetFps(opts: {
  potato: boolean
  tv?: boolean
  lowSpec?: boolean
  normalFps?: number
}): number {
  if (opts.potato || opts.tv) return POTATO_MAX_FPS
  const base = opts.normalFps ?? NORMAL_TARGET_FPS
  if (opts.lowSpec) return Math.min(base, 45)
  return base
}

export function shouldRenderFrame(nowMs: number, lastDrawMs: number, maxFps: number): boolean {
  if (maxFps <= 0 || !Number.isFinite(maxFps) || lastDrawMs <= 0) return true
  const minStep = 1000 / maxFps - 1.2
  return nowMs - lastDrawMs >= minStep
}

export function computeSleepDelayMs(nowMs: number, lastDrawMs: number, maxFps: number): number {
  if (maxFps <= 0 || !Number.isFinite(maxFps) || lastDrawMs <= 0) return 0
  return Math.max(0, Math.floor(lastDrawMs + 1000 / maxFps - nowMs - 6))
}

export function resolveCanvasDpr(potato: boolean, normalCap = 1.5): number {
  if (potato) return 1
  const raw = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
  return Math.min(raw, normalCap)
}
