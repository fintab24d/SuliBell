/**
 * Tiszta (DOM-mentes) /extrak konfigurációs segédfüggvények + Supabase mentés.
 * Node tesztekből és böngészőből egyaránt futtatható.
 */

export const EXTRAS_PREFIX = '__EXTRAS__:'
export const DEFAULT_EXTRAS_IMAGE = '/extrak-sneak-peek.jpg'

export interface ExtraDownloadItem {
  id: string
  title: string
  category: string
  format: string
  description: string
  fileUrl: string
  fileName: string
  approved: boolean
}

export const BUILT_IN_EXTRAS_ITEMS: ReadonlyArray<ExtraDownloadItem> = [
  {
    id: 'mini-naptar',
    title: 'SuliBell Mini Naptár (2027)',
    category: 'Naptár',
    format: 'A4 álló • 10 db kártya / lap (85 × 55 mm, kétoldalas)',
    description:
      'Pénztárcába és diákigazolvány-tokba illő kétoldalas zsebnaptár a 2027-es tanítási szünetekkel, ünnepnapokkal és csengetési renddel.',
    fileUrl: '/extrak-fajlok/sulibell-mini-naptar.html',
    fileName: 'sulibell-mini-naptar-2027.html',
    approved: false,
  },
  {
    id: 'nagy-naptar',
    title: 'SuliBell Fali Naptár (2027)',
    category: 'Naptár',
    format: 'A4 fekvő • 1 oldalas fali / asztali naptár',
    description:
      'Egyoldalas, vágás nélkül azonnal kitűzhető 2027-es éves naptár színkódolt tanítási szünetekkel, ünnepnapokkal és az utolsó tanítási nappal.',
    fileUrl: '/extrak-fajlok/sulibell-nagy-naptar.html',
    fileName: 'sulibell-nagy-naptar-2027.html',
    approved: false,
  },
  {
    id: 'konyvjelzo',
    title: 'SuliBell Könyvjelző',
    category: 'Könyvjelző',
    format: 'A4 álló • 4 db könyvjelző / lap (48 × 180 mm, kétoldalas)',
    description:
      'Kétoldalas, kivágható könyvjelző beépített 15 cm-es vonalzóval, csengetési renddel, kitölthető órarenddel és jegyzetsávval.',
    fileUrl: '/extrak-fajlok/sulibell-konyvjelzo.html',
    fileName: 'sulibell-konyvjelzo.html',
    approved: false,
  },
]

export interface ExtrasConfig {
  badge: string
  title: string
  subtitle: string
  imageUrl: string
  imageCaption: string
  hideSneakPeekWhenLive: boolean
  items: ExtraDownloadItem[]
}

export const DEFAULT_EXTRAS_CONFIG: ExtrasConfig = {
  badge: '⏳ Hamarosan',
  title: 'SuliBell Extrák',
  subtitle:
    'Valami készül a háttérben… Hamarosan nem csak a kijelzőn lesz ott a SuliBell — ezen az oldalon érkeznek az első kézzelfogható, nyomtatható SuliBell extrák!',
  imageUrl: DEFAULT_EXTRAS_IMAGE,
  imageCaption: '🔍 Kattints a teljes mérethez',
  hideSneakPeekWhenLive: true,
  items: BUILT_IN_EXTRAS_ITEMS.map(item => ({ ...item })),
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

function normalizeFileUrl(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback
  const s = raw.trim()
  if (!s) return fallback
  if (s.startsWith('/') && !s.startsWith('//')) return s
  if (s.startsWith('https://')) {
    try {
      if (new URL(s).protocol === 'https:') return s
    } catch {
      return fallback
    }
  }
  return fallback
}

function mergeBuiltInItems(rawItems: unknown): ExtraDownloadItem[] {
  const byId = new Map<string, Record<string, unknown>>()
  if (Array.isArray(rawItems)) {
    for (const entry of rawItems) {
      if (entry && typeof entry === 'object' && typeof (entry as Record<string, unknown>).id === 'string') {
        byId.set(String((entry as Record<string, unknown>).id), entry as Record<string, unknown>)
      }
    }
  }

  return BUILT_IN_EXTRAS_ITEMS.map(base => {
    const saved = byId.get(base.id)
    if (!saved) return { ...base }
    return {
      id: base.id,
      title: typeof saved.title === 'string' && saved.title.trim() ? saved.title.trim() : base.title,
      category: typeof saved.category === 'string' && saved.category.trim() ? saved.category.trim() : base.category,
      format: typeof saved.format === 'string' && saved.format.trim() ? saved.format.trim() : base.format,
      description:
        typeof saved.description === 'string' && saved.description.trim()
          ? saved.description.trim()
          : base.description,
      fileUrl: normalizeFileUrl(saved.fileUrl, base.fileUrl),
      fileName: typeof saved.fileName === 'string' && saved.fileName.trim() ? saved.fileName.trim() : base.fileName,
      approved: typeof saved.approved === 'boolean' ? saved.approved : base.approved,
    }
  })
}

export function normalizeExtrasConfig(raw: unknown): ExtrasConfig {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_EXTRAS_CONFIG,
      items: BUILT_IN_EXTRAS_ITEMS.map(item => ({ ...item })),
    }
  }
  const r = raw as Record<string, unknown>
  const title = typeof r.title === 'string' && r.title.trim() ? r.title.trim() : DEFAULT_EXTRAS_CONFIG.title
  const badge = typeof r.badge === 'string' ? r.badge.trim() : DEFAULT_EXTRAS_CONFIG.badge
  const subtitle = typeof r.subtitle === 'string' ? r.subtitle.trim() : DEFAULT_EXTRAS_CONFIG.subtitle
  const imageCaption = typeof r.imageCaption === 'string' ? r.imageCaption.trim() : DEFAULT_EXTRAS_CONFIG.imageCaption
  const imageUrl = normalizeImageUrl(r.imageUrl)
  const hideSneakPeekWhenLive =
    typeof r.hideSneakPeekWhenLive === 'boolean' ? r.hideSneakPeekWhenLive : DEFAULT_EXTRAS_CONFIG.hideSneakPeekWhenLive
  const items = mergeBuiltInItems(r.items)
  return { badge, title, subtitle, imageUrl, imageCaption, hideSneakPeekWhenLive, items }
}

export function parseExtrasFromAnnouncements(
  announcements?: { id?: string; text: string; active_until?: string | null }[] | null,
): ExtrasConfig {
  if (!Array.isArray(announcements)) {
    return {
      ...DEFAULT_EXTRAS_CONFIG,
      items: BUILT_IN_EXTRAS_ITEMS.map(item => ({ ...item })),
    }
  }
  const row = announcements.find(a => isExtrasAnnouncement(a?.text))
  if (!row) {
    return {
      ...DEFAULT_EXTRAS_CONFIG,
      items: BUILT_IN_EXTRAS_ITEMS.map(item => ({ ...item })),
    }
  }
  try {
    return normalizeExtrasConfig(JSON.parse(row.text.slice(EXTRAS_PREFIX.length)))
  } catch {
    return {
      ...DEFAULT_EXTRAS_CONFIG,
      items: BUILT_IN_EXTRAS_ITEMS.map(item => ({ ...item })),
    }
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
