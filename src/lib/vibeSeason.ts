/**
 * Tiszta (DOM-mentes) ünnepi reakció-időszak számító segédfüggvény.
 * Megegyezik az automata karácsonyi skin naptári időszakával (nov. 29. – dec. 26.).
 */
export function isFestiveVibeSeason(day: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day.trim())
  if (!m) return false
  const month = Number(m[2])
  const d = Number(m[3])
  return (month === 11 && d >= 29) || (month === 12 && d >= 1 && d <= 26)
}
