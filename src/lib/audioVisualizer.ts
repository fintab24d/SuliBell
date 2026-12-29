export interface LiveAudioMetrics {
  bass: number
  mid: number
  high: number
  energy: number
  hasSignal: boolean
}

let sharedCtx: AudioContext | null = null
const attachedMap = new WeakMap<
  HTMLAudioElement,
  { source: MediaElementAudioSourceNode; analyser: AnalyserNode; gain: GainNode }
>()

/**
 * Visszaadja egy YouTube-azonosítóhoz tartozó MP3 fájl URL-jét,
 * ha be van állítva a `VITE_MUSIC_BASE_URL` környezeti változó.
 */
export function getMp3Url(ytId?: string): string | null {
  if (!ytId) return null
  const rawBase = (import.meta.env.VITE_MUSIC_BASE_URL as string | undefined)?.trim() || ''
  if (!rawBase) return null
  const cleanId = ytId.trim()
  if (!/^[\w-]{11}$/.test(cleanId)) return null
  const base = rawBase.replace(/\/+$/, '')
  return `${base}/${cleanId}.mp3`
}

function getOrCreateAudioContext(): AudioContext | null {
  if (sharedCtx) return sharedCtx
  if (typeof window === 'undefined') return null
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  try {
    sharedCtx = new Ctor()
    return sharedCtx
  } catch {
    return null
  }
}

/**
 * Web Audio API `AnalyserNode` csatolása egy HTMLAudioElement-hez.
 * Egy elemhez biztonságosan csak egyszer csatlakozik (WeakMap cache).
 */
export function attachAudioAnalyser(audioEl: HTMLAudioElement): AnalyserNode | null {
  const existing = attachedMap.get(audioEl)
  if (existing) return existing.analyser

  const ctx = getOrCreateAudioContext()
  if (!ctx) return null

  try {
    const source = ctx.createMediaElementSource(audioEl)
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 128
    analyser.smoothingTimeConstant = 0.78
    const gain = ctx.createGain()
    // Párhuzamos bekötés: a visualizer mindig 100%-os jelet kap, a hangerőt a GainNode szabályozza
    source.connect(analyser)
    source.connect(gain)
    gain.connect(ctx.destination)
    audioEl.volume = 1
    attachedMap.set(audioEl, { source, analyser, gain })
    return analyser
  } catch {
    return null
  }
}

/**
 * Kimeneti hangerő beállítása úgy, hogy az analyser mindig teljes jelerősségből dolgozzon.
 */
export function setAudioOutputVolume(audioEl: HTMLAudioElement, volume01: number): void {
  const v = Math.max(0, Math.min(1, volume01))
  const entry = attachedMap.get(audioEl)
  if (entry) {
    audioEl.volume = 1
    entry.gain.gain.value = v
  } else {
    audioEl.volume = v
  }
}

/** AudioContext felébresztése felhasználói interakció / lejátszás után. */
export function resumeAudioContext(): void {
  if (!sharedCtx) return
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {})
  }
}

function avgRange(buf: Uint8Array, start: number, end: number): number {
  const s = Math.max(0, start)
  const e = Math.min(buf.length - 1, end)
  if (e < s) return 0
  let sum = 0
  for (let i = s; i <= e; i++) sum += buf[i]
  return sum / ((e - s + 1) * 255)
}

/**
 * Frekvencia- és időtartomány-adatok kiolvasása előre lefoglalt pufferekbe
 * (nincs frame-enkénti memóriafoglalás).
 */
export function readAudioMetrics(
  analyser: AnalyserNode,
  freqBuf: Uint8Array<ArrayBuffer>,
  timeBuf: Uint8Array<ArrayBuffer>
): LiveAudioMetrics {
  analyser.getByteFrequencyData(freqBuf)
  analyser.getByteTimeDomainData(timeBuf)

  const bass = avgRange(freqBuf, 0, 5)
  const mid = avgRange(freqBuf, 6, 20)
  const high = avgRange(freqBuf, 21, 45)
  const energy = avgRange(freqBuf, 0, freqBuf.length - 1)
  return {
    bass,
    mid,
    high,
    energy,
    hasSignal: energy > 0.004,
  }
}
