/** Az oldal központi neve (minden iskolánál ez látszik; az iskola saját neve csak az adminban szerepel). */
export const APP_NAME = 'SuliBell'

/** Alapértelmezett vektoros SuliBell logó. */
export const DEFAULT_LOGO_URL = '/logo.svg'

/** Régi alapértelmezett raszteres logók (beleértve a korábbi Supabase Storage másolatot), amelyek helyett a HD SVG jelenik meg. */
export function isLegacyDefaultLogoUrl(logoUrl?: string | null): boolean {
  const s = (logoUrl ?? '').trim()
  if (!s) return true
  return /(?:^|\/)logo\.png(?:\?|$)/i.test(s) || /\/logo-1791313863682\.png(?:\?|$)/i.test(s)
}

/** A megjelenítendő logó URL-je: ha nincs egyedi feltöltött logó (vagy csak a régi alapértelmezett), az új SVG-t adja vissza. */
export function resolveBrandLogoUrl(logoUrl?: string | null): string {
  const s = (logoUrl ?? '').trim()
  if (!s || isLegacyDefaultLogoUrl(s)) return DEFAULT_LOGO_URL
  return s
}
