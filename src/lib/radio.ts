import { readSessionToken } from './accountSync'
import { isRadioChristmasSeason } from './musicSync'
import { supabase } from './supabase'
import { voterId } from './voter'

export { isRadioChristmasSeason }

/**
 * Beépített és admin által bővíthető szüneti „SuliRádió” (Auto-DJ) zenerotáció:
 * - 18 állandó alap-sláger (minden nap szerepel a műsorban, erős magyar túlsúllyal + nemzetközi kedvencek)
 * - 70 rotálódó sláger (magyar + külföldi), amelyből naponta 18 aktív és naponta 9 friss dal cserélődik be
 * - ünnepi időszakban extra karácsonyi slágerek
 * - admin által (akár diák-beküldésből) felvett állandó saját dalok
 */

export type RadioTier = 'core' | 'daily' | 'xmas' | 'custom'

export interface RadioTrack {
  id: string
  title: string
  ytId: string
  artist?: string
  tier?: RadioTier
  addedBy?: string
  addedAt?: number
  dur?: number
}

export const RADIO_PREFIX = '__RADIO__:'
export const DJ_NOW_PREFIX = '__DJ_NOW__:'
const LOCAL_KEY = 'csengeto-radio-custom-v1'
let cachedCustomTracks: RadioTrack[] | null = null

export interface DjNowOverride {
  id: string
  day: string
  title: string
  ytId: string
  by?: string
  startedAtMs: number
  dur: number
}

export function isRadioAnnouncement(text?: string | null): boolean {
  return typeof text === 'string' && text.startsWith(RADIO_PREFIX)
}

export function isDjNowAnnouncement(text?: string | null): boolean {
  return typeof text === 'string' && text.startsWith(DJ_NOW_PREFIX)
}

export function parseDjNowFromAnnouncements(
  announcements?: { id?: string; text: string; active_until?: string | null }[] | null
): DjNowOverride | null {
  if (!Array.isArray(announcements)) return null
  const row = announcements.find(a => isDjNowAnnouncement(a?.text))
  if (!row) return null
  try {
    const raw = JSON.parse(row.text.slice(DJ_NOW_PREFIX.length))
    if (!raw || typeof raw !== 'object') return null
    const day = typeof raw.day === 'string' ? raw.day.trim() : ''
    const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 100) : ''
    const ytId = typeof raw.ytId === 'string' ? raw.ytId.trim() : ''
    const startedAtMs = typeof raw.startedAtMs === 'number' && Number.isFinite(raw.startedAtMs) ? raw.startedAtMs : 0
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !title || !/^[\w-]{11}$/.test(ytId) || startedAtMs <= 0) {
      return null
    }
    const dur =
      typeof raw.dur === 'number' && Number.isFinite(raw.dur)
        ? Math.max(30, Math.min(900, Math.round(raw.dur)))
        : 240
    const by = typeof raw.by === 'string' && raw.by.trim() ? raw.by.trim().slice(0, 32) : undefined
    return {
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `dj-now-${ytId}`,
      day,
      title,
      ytId,
      ...(by ? { by } : {}),
      startedAtMs,
      dur,
    }
  } catch {
    return null
  }
}

export type DjMusicActionType =
  | 'play_now'
  | 'clear_now'
  | 'add_song'
  | 'edit_song'
  | 'approve_song'
  | 'delete_song'
  | 'add_radio'

export async function callDjMusicAction(
  schoolId: string,
  action: DjMusicActionType,
  payload: Record<string, unknown> = {}
): Promise<{ ok: boolean; error?: string; song_id?: string; dj_now?: DjNowOverride }> {
  if (!schoolId) return { ok: false, error: 'Hiányzó iskola azonosító.' }
  try {
    const { data, error } = await supabase.rpc('dj_music_action', {
      p_school: schoolId,
      p_player: voterId() || '',
      p_token: readSessionToken() || '',
      p_action: action,
      p_payload: payload,
    })
    if (error) return { ok: false, error: error.message }
    if (data && typeof data === 'object' && (data as any).ok === false) {
      return { ok: false, error: String((data as any).error || 'hiba') }
    }
    return (data as any) ?? { ok: true }
  } catch {
    return { ok: false, error: 'Hálózati hiba történt.' }
  }
}

function normalizeCustomTracks(raw: unknown): RadioTrack[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: RadioTrack[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const it = item as Record<string, unknown>
    const ytId = typeof it.ytId === 'string' ? it.ytId.trim() : ''
    const title = typeof it.title === 'string' ? it.title.trim().slice(0, 100) : ''
    if (!/^[\w-]{11}$/.test(ytId) || !title || seen.has(ytId)) continue
    seen.add(ytId)
    const addedBy =
      typeof it.addedBy === 'string' && it.addedBy.trim()
        ? it.addedBy.trim().slice(0, 40)
        : undefined
    const addedAt =
      typeof it.addedAt === 'number' && Number.isFinite(it.addedAt) && it.addedAt > 0
        ? it.addedAt
        : undefined
    const dur =
      typeof it.dur === 'number' && Number.isFinite(it.dur) && it.dur >= 30 && it.dur <= 900
        ? Math.round(it.dur)
        : undefined
    out.push({
      id: typeof it.id === 'string' && it.id.trim() ? it.id.trim() : `r-custom-${ytId}`,
      title,
      ytId,
      tier: 'custom',
      ...(addedBy ? { addedBy } : {}),
      ...(addedAt ? { addedAt } : {}),
      ...(dur !== undefined ? { dur } : {}),
    })
  }
  return out
}

export function getCustomRadioTracks(): RadioTrack[] {
  if (cachedCustomTracks !== null) return cachedCustomTracks
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '[]')
    cachedCustomTracks = normalizeCustomTracks(raw)
    return cachedCustomTracks
  } catch {
    cachedCustomTracks = []
    return []
  }
}

export function parseCustomRadioFromAnnouncements(
  announcements?: { id?: string; text: string; active_until?: string | null }[] | null
): RadioTrack[] {
  if (Array.isArray(announcements)) {
    const row = announcements.find(a => isRadioAnnouncement(a?.text))
    if (row) {
      try {
        const list = normalizeCustomTracks(JSON.parse(row.text.slice(RADIO_PREFIX.length)))
        cachedCustomTracks = list
        try { localStorage.setItem(LOCAL_KEY, JSON.stringify(list)) } catch { /* ignore */ }
        return list
      } catch {
        cachedCustomTracks = []
        return []
      }
    }
    cachedCustomTracks = []
    try { localStorage.setItem(LOCAL_KEY, '[]') } catch { /* ignore */ }
    return []
  }
  return getCustomRadioTracks()
}

export async function saveCustomRadioTracksToDb(schoolId: string, tracks: RadioTrack[]) {
  const clean = normalizeCustomTracks(tracks)
  cachedCustomTracks = clean
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(clean)) } catch { /* ignore */ }
  const payload = RADIO_PREFIX + JSON.stringify(clean)

  const { data: existing } = await supabase
    .from('announcements')
    .select('id')
    .eq('school_id', schoolId)
    .like('text', `${RADIO_PREFIX}%`)

  if (existing && existing.length > 0) {
    const firstId = existing[0].id
    if (existing.length > 1) {
      await supabase
        .from('announcements')
        .delete()
        .in('id', existing.slice(1).map((r: any) => r.id))
    }
    if (clean.length === 0) {
      return supabase.from('announcements').delete().eq('id', firstId)
    }
    return supabase.from('announcements').update({ text: payload, active_until: null }).eq('id', firstId)
  } else if (clean.length > 0) {
    return supabase.from('announcements').insert({ school_id: schoolId, text: payload, active_until: null })
  }
  return { error: null }
}

export function isTrackInRadio(
  ytId: string | undefined,
  customTracks: RadioTrack[] = getCustomRadioTracks()
): boolean {
  if (!ytId) return false
  return (
    DEFAULT_RADIO_TRACKS.some(t => t.ytId === ytId) ||
    XMAS_RADIO_TRACKS.some(t => t.ytId === ytId) ||
    customTracks.some(t => t.ytId === ytId)
  )
}

/** Állandó kedvencek: minden tanítási napon szerepelnek a SuliRádió műsorában (18 sláger). */
export const CORE_RADIO_TRACKS: RadioTrack[] = [
  { id: 'r-olyan-o', title: 'Bagossy Brothers Company – Olyan Ő', ytId: 'lEU011dGjbk', artist: 'Bagossy Brothers Company', tier: 'core', dur: 231 },
  { id: 'r-nem-tudja', title: 'Follow The Flow – Nem tudja senki', ytId: 'lLZ-sHGcgjo', artist: 'Follow The Flow', tier: 'core', dur: 219 },
  { id: 'r-valami-van', title: 'Halott Pénz – Valami van a levegőben', ytId: 'ArTbyFQpQ_8', artist: 'Halott Pénz', tier: 'core', dur: 212 },
  { id: 'r-rakpart', title: 'Wellhello – Rakpart', ytId: 'KoViCHyvZLk', artist: 'Wellhello', tier: 'core', dur: 228 },
  { id: 'r-uristen', title: 'VALMAR ft. Szikora Robi – Úristen', ytId: 'HOF3PYjKxm0', artist: 'VALMAR', tier: 'core', dur: 200 },
  { id: 'r-elvezd', title: 'Punnany Massif – Élvezd', ytId: 'UrGS9EARHRc', artist: 'Punnany Massif', tier: 'core', dur: 237 },
  { id: 'r-introvertalt', title: 'Azahriah – Introvertált dal', ytId: 'L99hpL5rLrs', artist: 'Azahriah', tier: 'core', dur: 198 },
  { id: 'r-pok', title: 'Carson Coma – Pók', ytId: '1CLqEgTHrDM', artist: 'Carson Coma', tier: 'core', dur: 188 },
  { id: 'r-aprilis', title: 'Rúzsa Magdi – Április', ytId: 'cu7ft2Z2v3c', artist: 'Rúzsa Magdi', tier: 'core', dur: 202 },
  { id: 'r-3korty', title: 'Azahriah – 3korty (Clean Version)', ytId: 'rPDhFKvTO7o', artist: 'Azahriah', tier: 'core', dur: 196 },
  { id: 'r-meselek', title: '4S Street – Mesélek a bornak', ytId: '0ElyzQ5TeCA', artist: '4S Street', tier: 'core', dur: 217 },
  { id: 'r-kismadar', title: 'Republic – Szállj el kismadár', ytId: '2LkUu85JLAc', artist: 'Republic', tier: 'core', dur: 298 },
  { id: 'r-santamaria', title: 'Neoton Família – Santa Maria', ytId: 'DjRD1qmUkCw', artist: 'Neoton Família', tier: 'core', dur: 272 },
  { id: 'r-blinding', title: 'The Weeknd – Blinding Lights', ytId: 'fHI8X4OXluQ', artist: 'The Weeknd', tier: 'core', dur: 203 },
  { id: 'r-wakemeup', title: 'Avicii – Wake Me Up', ytId: 'IcrbM1l_BoI', artist: 'Avicii', tier: 'core', dur: 247 },
  { id: 'r-believer', title: 'Imagine Dragons – Believer', ytId: '7wtfhZwyrcc', artist: 'Imagine Dragons', tier: 'core', dur: 217 },
  { id: 'r-asitwas', title: 'Harry Styles – As It Was', ytId: 'H5v3kku4y6Q', artist: 'Harry Styles', tier: 'core', dur: 168 },
  { id: 'r-counting', title: 'OneRepublic – Counting Stars', ytId: 'hT_nvWreIhg', artist: 'OneRepublic', tier: 'core', dur: 284 },
]

/** Naponta részben cserélődő SuliRádió-katalógus (70 sláger — naponta 18 aktív, napi 9 új dallal). */
export const ROTATING_RADIO_TRACKS: RadioTrack[] = [
  { id: 'r-visszajovok', title: 'Bagossy Brothers Company – Visszajövök', ytId: 'Qjmj9aNqgG8', artist: 'Bagossy Brothers Company', tier: 'daily', dur: 267 },
  { id: 'r-van-ez-a-hely', title: 'Bagossy Brothers Company – Van ez a hely', ytId: 'ioPj_ziafQU', artist: 'Bagossy Brothers Company', tier: 'daily', dur: 240 },
  { id: 'r-csillag-az-egen', title: 'Bagossy Brothers Company – Csillag az égen', ytId: '0aNyq38AfYI', artist: 'Bagossy Brothers Company', tier: 'daily', dur: 241 },
  { id: 'r-maradok-tavol', title: 'Follow The Flow – Maradok távol', ytId: 'gcCiQXlNJh4', artist: 'Follow The Flow', tier: 'daily', dur: 186 },
  { id: 'r-szelcsend', title: 'Follow The Flow – Szélcsend', ytId: '5TuxKvorZOQ', artist: 'Follow The Flow', tier: 'daily', dur: 165 },
  { id: 'r-darabokra', title: 'Halott Pénz – Darabokra törted a szívem', ytId: 'yNnFGRXayS0', artist: 'Halott Pénz', tier: 'daily', dur: 207 },
  { id: 'r-elnunk-kellett', title: 'Halott Pénz – Élnünk kellett volna', ytId: 'xRGNzR34FKU', artist: 'Halott Pénz', tier: 'daily', dur: 311 },
  { id: 'r-amikor-feladnad', title: 'Halott Pénz – Amikor feladnád', ytId: 'avtsc6j0gns', artist: 'Halott Pénz', tier: 'daily', dur: 208 },
  { id: 'r-apuveddmeg', title: 'Wellhello – Apuveddmeg', ytId: 'gDAQ5hUUzRo', artist: 'Wellhello', tier: 'daily', dur: 210 },
  { id: 'r-sokszor', title: 'Wellhello – Sokszor volt már így', ytId: 'l5RjTu7l3zs', artist: 'Wellhello', tier: 'daily', dur: 226 },
  { id: 'r-kukasauto', title: 'DESH – Kukásautó', ytId: 'NT1wMengxQc', artist: 'DESH', tier: 'daily', dur: 191 },
  { id: 'r-mindenki-tancol', title: "Majka – Mindenki táncol /90'/", ytId: 'WfDdGWfVu0E', artist: 'Majka', tier: 'daily', dur: 329 },
  { id: 'r-meggyfa', title: 'Horváth Tamás – Meggyfa', ytId: 't58r0WXHQ5s', artist: 'Horváth Tamás', tier: 'daily', dur: 184 },
  { id: 'r-ajandek', title: 'Paulina – Ajándék', ytId: 'HVKLblxNpWI', artist: 'Paulina', tier: 'daily', dur: 207 },
  { id: 'r-immunissa', title: 'Carson Coma – Immunissá válunk', ytId: '4QSOTN45h_M', artist: 'Carson Coma', tier: 'daily', dur: 199 },
  { id: 'r-kek-hullam', title: 'Carson Coma – Kék Hullám Kemping', ytId: 'GN5FNPdfBmk', artist: 'Carson Coma', tier: 'daily', dur: 194 },
  { id: 'r-amilyen-hulye', title: 'Kowalsky meg a Vega – Amilyen hülye vagy, én úgy szeretlek', ytId: 'WA8j_b5WTys', artist: 'Kowalsky meg a Vega', tier: 'daily', dur: 268 },
  { id: 'r-mit-mondjak', title: 'Kowalsky meg a Vega – Mit mondjak még', ytId: 'VBDbbgUIE0I', artist: 'Kowalsky meg a Vega', tier: 'daily', dur: 267 },
  { id: 'r-meg-mindig', title: 'ByeAlex és a Slepp – Még mindig...', ytId: 'i8H1RqLoWwA', artist: 'ByeAlex és a Slepp', tier: 'daily', dur: 219 },
  { id: 'r-kedvesem', title: 'ByeAlex – Kedvesem', ytId: 'cBOmcnHMJ3E', artist: 'ByeAlex', tier: 'daily', dur: 204 },
  { id: 'r-ilyenek', title: 'Ákos – Ilyenek voltunk', ytId: 'URbYei513Y0', artist: 'Ákos', tier: 'daily', dur: 201 },
  { id: 'r-eso', title: 'Margaret Island – Eső', ytId: 'TNEJm6EoGCY', artist: 'Margaret Island', tier: 'daily', dur: 211 },
  { id: 'r-veled-minden', title: 'Margaret Island – Veled minden', ytId: 'Qe8I8Ovir7g', artist: 'Margaret Island', tier: 'daily', dur: 175 },
  { id: 'r-legnagyobb-hos', title: 'Honeybeast – A legnagyobb hős', ytId: '0ShzHUq_ejI', artist: 'Honeybeast', tier: 'daily', dur: 217 },
  { id: 'r-bodotta', title: 'Honeybeast – Bódottá', ytId: 'nsbPs5_V9os', artist: 'Honeybeast', tier: 'daily', dur: 219 },
  { id: 'r-lelekdonor', title: 'Caramel – Lélekdonor', ytId: 'Ed-KHp9MJ9o', artist: 'Caramel', tier: 'daily', dur: 259 },
  { id: 'r-kiralylany', title: 'Hooligans – Királylány', ytId: '89ikVC_Pbdo', artist: 'Hooligans', tier: 'daily', dur: 215 },
  { id: 'r-ahol-osszeer', title: 'Blahalouisiana – Ahol összeér', ytId: 'VExlAf6Rzyw', artist: 'Blahalouisiana', tier: 'daily', dur: 174 },
  { id: 'r-tul-tavol', title: 'Blahalouisiana – Túl távol, elég közel', ytId: 'D5LlxPCGMGY', artist: 'Blahalouisiana', tier: 'daily', dur: 203 },
  { id: 'r-valahol-itt', title: 'Bagossy Brothers Company – Valahol itt', ytId: 'BkPRZgk1LDs', artist: 'Bagossy Brothers Company', tier: 'daily', dur: 238 },
  { id: 'r-sound-of-hearts', title: 'Compact Disco – Sound of Our Hearts', ytId: 'qVXhElLlWb8', artist: 'Compact Disco', tier: 'daily', dur: 188 },
  { id: 'r-nem-tancolsz', title: 'Lóci játszik – Nem táncolsz jobban, mint én', ytId: 'ucaDb4878g4', artist: 'Lóci játszik', tier: 'daily', dur: 153 },
  { id: 'r-delibab', title: 'Aurevoir. – Délibáb', ytId: '1kq9BQ_nOYU', artist: 'Aurevoir.', tier: 'daily', dur: 198 },
  { id: 'r-ikarosz', title: 'Elefánt – Ikarosz', ytId: 'Mh_cp4zKIKo', artist: 'Elefánt', tier: 'daily', dur: 194 },
  { id: 'r-balatoni-nyar', title: 'KFT – Balatoni nyár', ytId: 'Qv5swJqhR7c', artist: 'KFT', tier: 'daily', dur: 365 },
  { id: 'r-titkos-uzenet', title: 'TNT – Titkos üzenet', ytId: 'j3198VyyQyA', artist: 'TNT', tier: 'daily', dur: 212 },
  { id: 'r-szabadsag-vandorai', title: 'Demjén Ferenc – Szabadság vándorai', ytId: '9LdoDDOFKu4', artist: 'Demjén Ferenc', tier: 'daily', dur: 198 },
  { id: 'r-egyszeru-dal', title: 'Tankcsapda – Egyszerű dal', ytId: 'OS07TNrrwjU', artist: 'Tankcsapda', tier: 'daily', dur: 182 },
  { id: 'r-a-kor', title: 'Edda Művek – A kör', ytId: 'xtOlSfGIkjc', artist: 'Edda Művek', tier: 'daily', dur: 275 },
  { id: 'r-jeg-dupla', title: 'Charlie – Jég dupla whiskyvel', ytId: 'B5Deno4mqpA', artist: 'Charlie', tier: 'daily', dur: 275 },
  { id: 'r-most-mulik', title: 'Quimby – Most múlik pontosan', ytId: 'bbF7VVsKYIw', artist: 'Quimby', tier: 'daily', dur: 206 },
  { id: 'r-videki-sanzon', title: 'Magna Cum Laude – Vidéki sanzon', ytId: '0ybB92b_iM0', artist: 'Magna Cum Laude', tier: 'daily', dur: 362 },
  { id: 'r-gabriel', title: 'Rúzsa Magdi – Gábriel', ytId: 'PvVVvi16ejU', artist: 'Rúzsa Magdi', tier: 'daily', dur: 238 },
  { id: 'r-egyszer', title: 'Rúzsa Magdi – Egyszer', ytId: 'WiK4zt5UVMI', artist: 'Rúzsa Magdi', tier: 'daily', dur: 231 },
  { id: 'r-lehetek', title: 'Vad Fruttik – Lehetek én is', ytId: 'SY4_HO1pNyA', artist: 'Vad Fruttik', tier: 'daily', dur: 240 },
  { id: 'r-zene-nelkul', title: 'Máté Péter – Zene nélkül mit érek én', ytId: 'kJUL_hwA5mY', artist: 'Máté Péter', tier: 'daily', dur: 174 },
  { id: 'r-hajolj-bele', title: 'Péterfy Bori & Love Band – Hajolj bele a hajamba', ytId: '9Qf6vmELIhI', artist: 'Péterfy Bori & Love Band', tier: 'daily', dur: 165 },
  { id: 'r-viva-la-vida', title: 'Coldplay – Viva La Vida', ytId: 'dvgZkm1xWPE', artist: 'Coldplay', tier: 'daily', dur: 242 },
  { id: 'r-levitating', title: 'Dua Lipa – Levitating', ytId: 'TUVcZfQe-Kw', artist: 'Dua Lipa', tier: 'daily', dur: 230 },
  { id: 'r-dont-stop', title: "Queen – Don't Stop Me Now", ytId: 'HgzGwKwLmgM', artist: 'Queen', tier: 'daily', dur: 215 },
  { id: 'r-levels', title: 'Avicii – Levels', ytId: '_ovdm2yX4MA', artist: 'Avicii', tier: 'daily', dur: 199 },
  { id: 'r-uptown-funk', title: 'Mark Ronson ft. Bruno Mars – Uptown Funk', ytId: 'OPf0YbXqDm0', artist: 'Mark Ronson', tier: 'daily', dur: 271 },
  { id: 'r-happy', title: 'Pharrell Williams – Happy', ytId: 'ZbZSe6N_BXs', artist: 'Pharrell Williams', tier: 'daily', dur: 241 },
  { id: 'r-get-lucky', title: 'Daft Punk – Get Lucky', ytId: '5NV6Rdv1a3I', artist: 'Daft Punk', tier: 'daily', dur: 248 },
  { id: 'r-shape-of-you', title: 'Ed Sheeran – Shape of You', ytId: 'JGwWNGJdvx8', artist: 'Ed Sheeran', tier: 'daily', dur: 264 },
  { id: 'r-bad-habits', title: 'Ed Sheeran – Bad Habits', ytId: 'orJSJGHjBLI', artist: 'Ed Sheeran', tier: 'daily', dur: 241 },
  { id: 'r-locked-out', title: 'Bruno Mars – Locked Out of Heaven', ytId: 'e-fA-gBCkj0', artist: 'Bruno Mars', tier: 'daily', dur: 234 },
  { id: 'r-summer', title: 'Calvin Harris – Summer', ytId: 'ebXbLfLACGM', artist: 'Calvin Harris', tier: 'daily', dur: 234 },
  { id: 'r-take-on-me', title: 'a-ha – Take On Me', ytId: 'djV11Xbc914', artist: 'a-ha', tier: 'daily', dur: 244 },
  { id: 'r-africa', title: 'Toto – Africa', ytId: 'FTQbiNvZqaY', artist: 'Toto', tier: 'daily', dur: 272 },
  { id: 'r-livin-on-a-prayer', title: "Bon Jovi – Livin' On A Prayer", ytId: 'lDK9QqIzhwk', artist: 'Bon Jovi', tier: 'daily', dur: 249 },
  { id: 'r-never-gonna', title: 'Rick Astley – Never Gonna Give You Up', ytId: 'dQw4w9WgXcQ', artist: 'Rick Astley', tier: 'daily', dur: 213 },
  { id: 'r-flowers', title: 'Miley Cyrus – Flowers', ytId: 'G7KNmW9a75Y', artist: 'Miley Cyrus', tier: 'daily', dur: 201 },
  { id: 'r-rolling', title: 'Adele – Rolling in the Deep', ytId: 'rYEDA3JcQqw', artist: 'Adele', tier: 'daily', dur: 234 },
  { id: 'r-cant-stop', title: "Justin Timberlake – Can't Stop the Feeling!", ytId: 'ru0K8uYEZWw', artist: 'Justin Timberlake', tier: 'daily', dur: 286 },
  { id: 'r-cheap-thrills', title: 'Sia – Cheap Thrills', ytId: 'nYh-n7EOtMA', artist: 'Sia', tier: 'daily', dur: 222 },
  { id: 'r-save-your-tears', title: 'The Weeknd – Save Your Tears', ytId: 'XXYlFuWEuKI', artist: 'The Weeknd', tier: 'daily', dur: 249 },
  { id: 'r-thunder', title: 'Imagine Dragons – Thunder', ytId: 'fKopy74weus', artist: 'Imagine Dragons', tier: 'daily', dur: 205 },
  { id: 'r-faded', title: 'Alan Walker – Faded', ytId: '60ItHLz5WEA', artist: 'Alan Walker', tier: 'daily', dur: 213 },
  { id: 'r-sugar', title: 'Maroon 5 – Sugar', ytId: '09R8_2nJtjg', artist: 'Maroon 5', tier: 'daily', dur: 301 },
]

/** Teljes beépített SuliRádió katalógus (88 ellenőrzött sláger: 60 magyar + 28 külföldi). */
export const DEFAULT_RADIO_TRACKS: RadioTrack[] = [...CORE_RADIO_TRACKS, ...ROTATING_RADIO_TRACKS]

/** Ünnepi / téli szüneti extra dalok a SuliRádió rotációjához (3 dal). */
export const XMAS_RADIO_TRACKS: RadioTrack[] = [
  { id: 'r-wham', title: 'Wham! – Last Christmas', ytId: 'E8gmARGvPlI', artist: 'Wham!', tier: 'xmas', dur: 278 },
  { id: 'r-mariah', title: 'Mariah Carey – All I Want For Christmas Is You', ytId: 'yXQViqx6GMY', artist: 'Mariah Carey', tier: 'xmas', dur: 235 },
  { id: 'r-shakin', title: 'Shakin’ Stevens – Merry Christmas Everyone', ytId: 'N-PyWfVkjZc', artist: 'Shakin’ Stevens', tier: 'xmas', dur: 221 },
]

const DAILY_ROTATING_COUNT = 18
const DAILY_ROTATION_STEP = 9

function fnv1a(str: string): number {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function dayNumber(day: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day.trim())
  if (m) {
    const utcDays = Math.floor(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000)
    return Math.max(0, utcDays)
  }
  return fnv1a(day)
}

/**
 * Összeállítja az adott nap determinisztikus SuliRádió műsorlistáját:
 * - mind a 18 állandó alap-sláger szerepel benne,
 * - a 70 rotálódó slágerből csúszóablakkal 18 aktív (naponta 9 friss dal lép be),
 * - ünnepi időszakban (nov. 29 – dec. 26., naptár alapján, témától függetlenül) +3 ünnepi dal,
 * - az admin által felvett állandó saját dalok is automatikusan bekerülnek,
 * - majd a nap alapján determinisztikusan összekeverve.
 */
export function getDailyRadioPlaylist(
  day: string,
  christmas?: boolean,
  customTracks: RadioTrack[] = getCustomRadioTracks()
): RadioTrack[] {
  const dIdx = dayNumber(day)
  const rotLen = ROTATING_RADIO_TRACKS.length
  const pickedRotating: RadioTrack[] = []
  for (let i = 0; i < DAILY_ROTATING_COUNT; i++) {
    const idx = (dIdx * DAILY_ROTATION_STEP + i) % rotLen
    pickedRotating.push(ROTATING_RADIO_TRACKS[idx])
  }

  const useXmas = christmas ?? isRadioChristmasSeason(day)
  const base = useXmas
    ? [...XMAS_RADIO_TRACKS, ...CORE_RADIO_TRACKS, ...pickedRotating]
    : [...CORE_RADIO_TRACKS, ...pickedRotating]

  const seenYt = new Set(base.map(t => t.ytId))
  for (const ct of normalizeCustomTracks(customTracks)) {
    if (!seenYt.has(ct.ytId)) {
      seenYt.add(ct.ytId)
      base.push(ct)
    }
  }

  // Determinisztikus Fisher–Yates keverés az adott napra (LCG PRNG)
  const shuffled = [...base]
  let seed = fnv1a(`suliradio-${day}`) || 1
  for (let i = shuffled.length - 1; i > 0; i--) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    const j = seed % (i + 1)
    const tmp = shuffled[i]
    shuffled[i] = shuffled[j]
    shuffled[j] = tmp
  }
  return shuffled
}

/**
 * Determinisztikusan választ egy rádiószámot a nap és a szünet kulcsa alapján,
 * hogy minden kijelzőn és telefonon ugyanaz a zene induljon el ugyanabban a szünetben.
 */
export function pickRadioTrack(
  day: string,
  breakKey: string,
  offset = 0,
  christmas?: boolean,
  customTracks: RadioTrack[] = getCustomRadioTracks()
): RadioTrack {
  const pool = getDailyRadioPlaylist(day, christmas, customTracks)
  const baseIdx = fnv1a(`${day}-${breakKey}`) % pool.length
  const step = Math.max(0, Math.floor(offset))
  return pool[(baseIdx + step) % pool.length] ?? CORE_RADIO_TRACKS[0]
}
