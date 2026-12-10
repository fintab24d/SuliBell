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

  return {
    id: String(input.id),
    text,
    images,
    author: typeof input.author === 'string' && input.author.trim() ? input.author.trim() : undefined,
    active_until: input.active_until ?? null,
  }
}
