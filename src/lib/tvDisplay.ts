import type { HolidayThemeId } from './advent'
import type { VipThemeId } from './vip'

export const TV_DISPLAY_PREFIX = '__TV_DISPLAY__:'

export type TvSkinMode =
  | 'auto'
  | 'neon'
  | 'christmas'
  | 'aurora'
  | 'gingerbread'
  | 'cyberpunk-purple'
  | 'blood-red'
  | 'oled-black'
  | 'gold-vip'

export type TvThemeOverride = 'inherit' | 'dark' | 'light'
export type TvSnowMode = 'auto' | 'on' | 'off'

export interface TvDisplayConfig {
  skin: TvSkinMode
  theme: TvThemeOverride
  snow: TvSnowMode
  holidayDecor: boolean
  santaFrame: boolean
  potato: boolean
}

export const DEFAULT_TV_DISPLAY: TvDisplayConfig = {
  skin: 'auto',
  theme: 'inherit',
  snow: 'auto',
  holidayDecor: true,
  santaFrame: false,
  potato: false,
}

const VALID_SKINS = new Set<TvSkinMode>([
  'auto',
  'neon',
  'christmas',
  'aurora',
  'gingerbread',
  'cyberpunk-purple',
  'blood-red',
  'oled-black',
  'gold-vip',
])

const VALID_THEMES = new Set<TvThemeOverride>(['inherit', 'dark', 'light'])
const VALID_SNOW = new Set<TvSnowMode>(['auto', 'on', 'off'])

export function isTvDisplayAnnouncement(text?: string | null): boolean {
  return typeof text === 'string' && text.startsWith(TV_DISPLAY_PREFIX)
}

export function normalizeTvDisplayConfig(raw: unknown): TvDisplayConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_TV_DISPLAY }
  const r = raw as Record<string, unknown>
  const skin: TvSkinMode = typeof r.skin === 'string' && VALID_SKINS.has(r.skin as TvSkinMode)
    ? (r.skin as TvSkinMode)
    : DEFAULT_TV_DISPLAY.skin
  const theme: TvThemeOverride = typeof r.theme === 'string' && VALID_THEMES.has(r.theme as TvThemeOverride)
    ? (r.theme as TvThemeOverride)
    : DEFAULT_TV_DISPLAY.theme
  const snow: TvSnowMode = typeof r.snow === 'string' && VALID_SNOW.has(r.snow as TvSnowMode)
    ? (r.snow as TvSnowMode)
    : DEFAULT_TV_DISPLAY.snow
  return {
    skin,
    theme,
    snow,
    holidayDecor: typeof r.holidayDecor === 'boolean' ? r.holidayDecor : DEFAULT_TV_DISPLAY.holidayDecor,
    santaFrame: typeof r.santaFrame === 'boolean' ? r.santaFrame : DEFAULT_TV_DISPLAY.santaFrame,
    potato: typeof r.potato === 'boolean' ? r.potato : DEFAULT_TV_DISPLAY.potato,
  }
}

export function parseTvDisplayFromAnnouncements(
  announcements?: { id?: string; text: string; active_until?: string | null }[] | null
): TvDisplayConfig {
  if (!Array.isArray(announcements)) return { ...DEFAULT_TV_DISPLAY }
  const row = announcements.find(a => isTvDisplayAnnouncement(a?.text))
  if (!row) return { ...DEFAULT_TV_DISPLAY }
  try {
    return normalizeTvDisplayConfig(JSON.parse(row.text.slice(TV_DISPLAY_PREFIX.length)))
  } catch {
    return { ...DEFAULT_TV_DISPLAY }
  }
}

export interface TvResolvedAppearance {
  holidayTheme: HolidayThemeId
  vipTheme: VipThemeId | null
  isXmasSkin: boolean
  snowOn: boolean
  santaFrame: boolean
  brandHoliday: boolean
  xmasDecorAfterDec5: boolean
}

export function resolveTvDisplayAppearance(
  cfg: TvDisplayConfig,
  serverDate: string
): TvResolvedAppearance {
  const inSeason = serverDate >= '2026-11-29' && serverDate <= '2026-12-26'
  let holidayTheme: HolidayThemeId = 'off'
  if (cfg.skin === 'auto') {
    holidayTheme = inSeason ? 'christmas' : 'off'
  } else if (cfg.skin === 'christmas' || cfg.skin === 'aurora' || cfg.skin === 'gingerbread') {
    holidayTheme = cfg.skin
  }

  const vipTheme: VipThemeId | null =
    cfg.skin === 'cyberpunk-purple' ||
    cfg.skin === 'blood-red' ||
    cfg.skin === 'oled-black' ||
    cfg.skin === 'gold-vip'
      ? cfg.skin
      : null

  const isXmasSkin = holidayTheme === 'christmas'
  const snowOn = !cfg.potato && (cfg.snow === 'on' || (cfg.snow === 'auto' && inSeason))
  const santaFrame = Boolean(cfg.santaFrame)
  const brandHoliday = (isXmasSkin && cfg.holidayDecor) || santaFrame
  const xmasDecorAfterDec5 = !cfg.potato && isXmasSkin && cfg.holidayDecor && serverDate >= '2026-12-06'

  return {
    holidayTheme,
    vipTheme,
    isXmasSkin,
    snowOn,
    santaFrame,
    brandHoliday,
    xmasDecorAfterDec5,
  }
}

export async function saveTvDisplayToDb(schoolId: string, cfg: TvDisplayConfig) {
  const { supabase } = await import('./supabase')
  const clean = normalizeTvDisplayConfig(cfg)
  const payload = TV_DISPLAY_PREFIX + JSON.stringify(clean)

  const { data: existing } = await supabase
    .from('announcements')
    .select('id')
    .eq('school_id', schoolId)
    .like('text', `${TV_DISPLAY_PREFIX}%`)

  if (existing && existing.length > 0) {
    const firstId = existing[0].id
    if (existing.length > 1) {
      await supabase
        .from('announcements')
        .delete()
        .in('id', existing.slice(1).map((r: any) => r.id))
    }
    return supabase.from('announcements').update({ text: payload, active_until: null }).eq('id', firstId)
  }

  return supabase.from('announcements').insert({ school_id: schoolId, text: payload, active_until: null })
}
