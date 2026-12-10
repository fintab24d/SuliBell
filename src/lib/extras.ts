/**
 * Tiszta (DOM-mentes) /extrak konfigurációs segédfüggvények + Supabase mentés.
 * Node tesztekből és böngészőből egyaránt futtatható.
 */

export const EXTRAS_PREFIX = '__EXTRAS__:'
export const DEFAULT_EXTRAS_IMAGE = '/extrak-sneak-peek.jpg'

export interface ExtrasConfig {
  badge: string
  title: string
  subtitle: string
  imageUrl: string
  imageCaption: string
}

export const DEFAULT_EXTRAS_CONFIG: ExtrasConfig = {
  badge: '⏳ Hamarosan',
  title: 'SuliBell Extrák',
  subtitle:
    'Valami készül a háttérben… Hamarosan nem csak a kijelzőn lesz ott a SuliBell — ezen az oldalon érkeznek az első kézzelfogható, nyomtatható SuliBell extrák!',
  imageUrl: DEFAULT_EXTRAS_IMAGE,
  imageCaption: '🔍 Kattints a teljes mérethez',
}

export function isExtrasAnnouncement(text?: string | null): boolean {
  return typeof text === 'string' && text.startsWith(EXTRAS_PREFIX)
}

function normalizeImageUrl(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_EXTRAS_IMAGE
  const s = raw.trim()
  if (s === '') return ''
  if (s.startsWith('/') && !s.startsWith('//')) return s
  if (s.startsWith('https://')) {
    try {
      if (new URL(s).protocol === 'https:') return s
    } catch {
      return DEFAULT_EXTRAS_IMAGE
    }
  }
  return DEFAULT_EXTRAS_IMAGE
}

export function normalizeExtrasConfig(raw: unknown): ExtrasConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_EXTRAS_CONFIG }
  const r = raw as Record<string, unknown>
  const title = typeof r.title === 'string' && r.title.trim() ? r.title.trim() : DEFAULT_EXTRAS_CONFIG.title
  const badge = typeof r.badge === 'string' ? r.badge.trim() : DEFAULT_EXTRAS_CONFIG.badge
  const subtitle = typeof r.subtitle === 'string' ? r.subtitle.trim() : DEFAULT_EXTRAS_CONFIG.subtitle
  const imageCaption = typeof r.imageCaption === 'string' ? r.imageCaption.trim() : DEFAULT_EXTRAS_CONFIG.imageCaption
  const imageUrl = normalizeImageUrl(r.imageUrl)
  return { badge, title, subtitle, imageUrl, imageCaption }
}

export function parseExtrasFromAnnouncements(
  announcements?: { id?: string; text: string; active_until?: string | null }[] | null,
): ExtrasConfig {
  if (!Array.isArray(announcements)) return { ...DEFAULT_EXTRAS_CONFIG }
  const row = announcements.find(a => isExtrasAnnouncement(a?.text))
  if (!row) return { ...DEFAULT_EXTRAS_CONFIG }
  try {
    return normalizeExtrasConfig(JSON.parse(row.text.slice(EXTRAS_PREFIX.length)))
  } catch {
    return { ...DEFAULT_EXTRAS_CONFIG }
  }
}

export async function saveExtrasToDb(schoolId: string, cfg: ExtrasConfig) {
  const { supabase } = await import('./supabase')
  const clean = normalizeExtrasConfig(cfg)
  const payload = EXTRAS_PREFIX + JSON.stringify(clean)

  const { data: existing } = await supabase
    .from('announcements')
    .select('id')
    .eq('school_id', schoolId)
    .like('text', `${EXTRAS_PREFIX}%`)

  if (existing && existing.length > 0) {
    const primaryId = existing[0].id
    const res = await supabase.from('announcements').update({ text: payload, active_until: null }).eq('id', primaryId)
    if (existing.length > 1) {
      await supabase
        .from('announcements')
        .delete()
        .in('id', existing.slice(1).map((r: { id: string }) => r.id))
    }
    return res
  }

  return supabase.from('announcements').insert({
    school_id: schoolId,
    text: payload,
    active_until: null,
  })
}
