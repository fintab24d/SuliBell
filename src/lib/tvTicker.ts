/**
 * Tiszta (DOM-mentes) TV-hírsáv szöveg-előkészítő és dinamikus időzítő segédfüggvények.
 * Node tesztekből és böngészőből egyaránt futtatható.
 */

/** Többsoros szöveg egysorosítása a vízszintes híradós sávhoz. */
export function flattenTickerText(raw: string): string {
  return String(raw || '')
    .replace(/\r?\n+/g, '  •  ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}

/** Kiszámítja, mennyi ideig legyen látható egy TV közlemény, hogy hosszú szöveg is végigpörögjön. */
export function calcTvNoteHoldMs(text: string): number {
  const flatLen = flattenTickerText(text).length
  if (flatLen <= 60) return 10_000
  return Math.min(45_000, 10_000 + Math.ceil((flatLen - 60) * 140))
}

/** Súlyozott időszeletek alapján determinisztikusan kiválasztja az aktuális TV közleményt. */
export function pickActiveTvNote<T extends { text: string }>(notes: readonly T[], nowMs: number): T | null {
  if (!Array.isArray(notes) || notes.length === 0) return null
  if (notes.length === 1) return notes[0]

  const durations = notes.map(n => calcTvNoteHoldMs(n?.text ?? ''))
  const totalMs = durations.reduce((acc, d) => acc + d, 0)
  if (totalMs <= 0) return notes[0]

  const safeNow = Number.isFinite(nowMs) ? Math.max(0, Math.floor(nowMs)) : 0
  const pos = safeNow % totalMs
  let acc = 0
  for (let i = 0; i < notes.length; i++) {
    acc += durations[i]
    if (pos < acc) return notes[i]
  }
  return notes[notes.length - 1]
}
