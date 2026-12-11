/**
 * Tiszta (DOM-mentes) közlemény- és kép-URL feldolgozó segédfüggvények.
 * Node tesztekből és böngészőből egyaránt futtatható.
 */

export interface AnnouncementNote {
  id: string
  text: string
  images: string[]
  author?: string
  active_until: string | null
  at?: number
}

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i
const INLINE_URL_RE = /https:\/\/\S+/gi
const MAX_NOTICE_IMAGES = 6

function trimTrailingPunct(url: string): string {
  return url.replace(/[),.;!?]+$/, '')
}

/** Ellenőrzi, hogy az adott URL érvényes https:// közvetlen kép-URL-e (query paramétereket megőrizve). */
export function isDirectImageUrl(raw: string): boolean {
  if (typeof raw !== 'string') return false
  const candidate = raw.trim()
  if (!candidate.startsWith('https://')) return false
  try {
    const u = new URL(candidate)
    if (u.protocol !== 'https:') return false
    return IMAGE_EXT_RE.test(u.pathname)
  } catch {
    return false
  }
}

function isSafeHttpsUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false
  const s = raw.trim()
  if (!s.startsWith('https://')) return false
  try {
    const u = new URL(s)
    return u.protocol === 'https:'
  } catch {
    return false
  }
}

/** Egységesíti az adatbázisból vagy Discordról érkező közleményt (szöveg + képek). */
export function normalizeAnnouncementNote(input: {
  id: string
  text: string
  caption?: string
  images?: unknown
  author?: string
  active_until?: string | null
  created_at?: string | null
  at?: number
}): AnnouncementNote | null {
  const images: string[] = []
  const seen = new Set<string>()
  const pushImg = (url: string) => {
    if (images.length >= MAX_NOTICE_IMAGES) return
    if (seen.has(url)) return
    seen.add(url)
    images.push(url)
  }

  if (Array.isArray(input.images)) {
    for (const raw of input.images) {
      if (isSafeHttpsUrl(raw)) {
        pushImg(raw.trim())
      }
    }
  }

  let text =
    typeof input.caption === 'string'
      ? input.caption.trim()
        ? `💬 ${input.caption.trim()}`
        : ''
      : String(input.text ?? '').trim()

  if (text) {
    const matches = text.match(INLINE_URL_RE) ?? []
    const inlineImgUrls = new Set<string>()
    for (const m of matches) {
      const cleaned = trimTrailingPunct(m)
      if (isDirectImageUrl(cleaned)) {
        pushImg(cleaned)
        inlineImgUrls.add(cleaned)
      }
    }
    if (inlineImgUrls.size > 0) {
      text = text
        .split(/(\s+)/)
        .filter(tok => {
          if (!tok || /^\s+$/.test(tok)) return true
          const cleaned = trimTrailingPunct(tok)
          return !inlineImgUrls.has(cleaned)
        })
        .join('')
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
      if (text === '💬') text = ''
    }
  }

  if (!text && images.length === 0) return null

  const at =
    typeof input.at === 'number' && Number.isFinite(input.at)
      ? input.at
      : input.created_at
        ? Date.parse(input.created_at) || 0
        : 0

  return {
    id: String(input.id),
    text,
    images,
    author: typeof input.author === 'string' && input.author.trim() ? input.author.trim() : undefined,
    active_until: input.active_until ?? null,
    at,
  }
}

/**
 * Összefésüli a webes és Discord-közleményeket úgy, hogy minden Discord-közleményt
 * felülír bármely újabb közlemény (akár újabb Discord, akár újabb webes közlemény).
 */
export function mergeSiteAndDiscordAnnouncements(
  siteRows: ReadonlyArray<{ id: string; text: string; active_until?: string | null; created_at?: string | null; at?: number }>,
  discordRows: ReadonlyArray<{ id: string; text: string; caption?: string; images?: unknown; author?: string; at?: number }>,
): AnnouncementNote[] {
  const siteList = siteRows
    .map(r => normalizeAnnouncementNote({ id: r.id, text: r.text, active_until: r.active_until, created_at: r.created_at, at: r.at }))
    .filter((x): x is AnnouncementNote => x !== null)
    .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))

  const dcList = discordRows
    .map(dn =>
      normalizeAnnouncementNote({
        id: dn.id,
        text: dn.text,
        caption: dn.caption,
        images: dn.images,
        author: dn.author,
        active_until: null,
        at: dn.at,
      }),
    )
    .filter((x): x is AnnouncementNote => x !== null)
    .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))

  const latestDc = dcList[0] ?? null
  const newestSiteAt = siteList.reduce((max, n) => Math.max(max, n.at ?? 0), 0)

  if (latestDc && (siteList.length === 0 || (latestDc.at ?? 0) >= newestSiteAt)) {
    return [latestDc, ...siteList]
  }
  return siteList
}
