// Eldönti, hogy egy gépen a 3D-s Hex Cica mehet-e, vagy maradjon a könnyű, rajzolt (SVG) változat.

let failed = false
let webgl2: boolean | null = null

/** Ha menet közben derül ki, hogy a gép nem bírja (lassú, elveszett a WebGL), a lap újratöltéséig nem próbáljuk újra. */
export function markHex3DFailed() {
  failed = true
}

function hasWebGL2(): boolean {
  if (webgl2 !== null) return webgl2
  try {
    const c = document.createElement('canvas')
    // szoftveres (videokártya nélküli) rajzolásnál szándékosan nemet mond
    const gl = c.getContext('webgl2', { failIfMajorPerformanceCaveat: true })
    webgl2 = !!gl
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  } catch {
    webgl2 = false
  }
  return webgl2
}

/** A lap beállításai (Krumpli mód, gyenge gép, mozgáscsökkentés, adatkímélés) alapján mehet-e.
 *  A menet közben mért lassulást (data-perf) szándékosan nem nézi: arra a színpad maga reagál egyszerűbb bundával. */
export function wantsHex3D(): boolean {
  if (failed || typeof window === 'undefined') return false
  if (document.documentElement.dataset.potato === '1') return false
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } }
  if (nav.connection?.saveData) return false
  if ((nav.hardwareConcurrency || 4) <= 2 || (nav.deviceMemory ?? 8) <= 2) return false
  return typeof DecompressionStream === 'function' && 'WebGL2RenderingContext' in window
}

export function canUseHex3D(): boolean {
  return wantsHex3D() && hasWebGL2()
}
