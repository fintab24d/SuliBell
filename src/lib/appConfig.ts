/**
 * Tiszta (DOM-mentes) Applikáció és /telepites konfigurációs segédfüggvények + Supabase mentés.
 * Node tesztekből és böngészőből egyaránt futtatható.
 */

export const APP_CONFIG_PREFIX = '__APP_CONFIG__:'

export type AppReleaseStatus = 'coming_soon' | 'live' | 'maintenance'

export interface AppRemoteConfig {
  status: AppReleaseStatus
  apkUrl: string
  latestVersion: string
  minVersion: string
  apkSizeLabel: string
  releaseNotes: string
  comingSoonText: string
  installHint: string
  maintenanceText: string
  pwaEnabled: boolean
  showDesktopApk: boolean
  inAppBannerEnabled: boolean
  inAppBannerText: string
  forceUpdate: boolean
}

export const DEFAULT_APP_CONFIG: AppRemoteConfig = {
  status: 'coming_soon',
  apkUrl: '/sulibell.apk',
  latestVersion: '1.0.0',
  minVersion: '1.0.0',
  apkSizeLabel: '',
  releaseNotes: '',
  comingSoonText: 'Hamarosan: natív Android alkalmazás csengetés-widgettel. Addig telepítsd böngészős alkalmazásként:',
  installHint:
    'Letöltés után nyisd meg a fájlt. Ha a telefon kéri, engedélyezd a telepítést az ismeretlen forrásból (böngészőnként egyszer kell). Az alkalmazás saját csengetés-widgetet is tartalmaz.',
  maintenanceText: 'Az Android alkalmazás letöltése jelenleg frissítés alatt áll. Addig használd a böngészős verziót:',
  pwaEnabled: true,
  showDesktopApk: false,
  inAppBannerEnabled: false,
  inAppBannerText: '',
  forceUpdate: false,
}

export function isAppConfigAnnouncement(text?: string | null): boolean {
  return typeof text === 'string' && text.startsWith(APP_CONFIG_PREFIX)
}

export function normalizeApkUrl(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_APP_CONFIG.apkUrl
  const s = raw.trim()
  if (!s) return DEFAULT_APP_CONFIG.apkUrl
  if (s.startsWith('/') && !s.startsWith('//')) return s
  if (s.startsWith('https://')) {
    try {
      if (new URL(s).protocol === 'https:') return s
    } catch {
      return DEFAULT_APP_CONFIG.apkUrl
    }
  }
  return DEFAULT_APP_CONFIG.apkUrl
}

export function normalizeVersionString(raw: unknown, fallback = '1.0.0'): string {
  if (typeof raw !== 'string') return fallback
  const cleaned = raw.trim().replace(/^v/i, '')
  if (!cleaned) return fallback
  return cleaned.slice(0, 24)
}

export function compareAppVersions(a: string, b: string): number {
  const pa = normalizeVersionString(a, '0.0.0')
    .split(/[^0-9]+/)
    .filter(Boolean)
    .map(n => Number(n) || 0)
  const pb = normalizeVersionString(b, '0.0.0')
    .split(/[^0-9]+/)
    .filter(Boolean)
    .map(n => Number(n) || 0)
  const len = Math.max(pa.length, pb.length, 3)
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0
    const vb = pb[i] ?? 0
    if (va < vb) return -1
    if (va > vb) return 1
  }
  return 0
}

export function isAppVersionOlder(current: string, target: string): boolean {
  return compareAppVersions(current, target) < 0
}

export function normalizeAppConfig(raw: unknown): AppRemoteConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_APP_CONFIG }
  const r = raw as Record<string, unknown>
  const status: AppReleaseStatus =
    r.status === 'live' || r.status === 'maintenance' || r.status === 'coming_soon'
      ? r.status
      : DEFAULT_APP_CONFIG.status
  return {
    status,
    apkUrl: normalizeApkUrl(r.apkUrl),
    latestVersion: normalizeVersionString(r.latestVersion, DEFAULT_APP_CONFIG.latestVersion),
    minVersion: normalizeVersionString(r.minVersion, DEFAULT_APP_CONFIG.minVersion),
    apkSizeLabel: typeof r.apkSizeLabel === 'string' ? r.apkSizeLabel.trim().slice(0, 32) : DEFAULT_APP_CONFIG.apkSizeLabel,
    releaseNotes: typeof r.releaseNotes === 'string' ? r.releaseNotes.trim() : DEFAULT_APP_CONFIG.releaseNotes,
    comingSoonText:
      typeof r.comingSoonText === 'string' && r.comingSoonText.trim()
        ? r.comingSoonText.trim()
        : DEFAULT_APP_CONFIG.comingSoonText,
    installHint:
      typeof r.installHint === 'string' && r.installHint.trim()
        ? r.installHint.trim()
        : DEFAULT_APP_CONFIG.installHint,
    maintenanceText:
      typeof r.maintenanceText === 'string' && r.maintenanceText.trim()
        ? r.maintenanceText.trim()
        : DEFAULT_APP_CONFIG.maintenanceText,
    pwaEnabled: typeof r.pwaEnabled === 'boolean' ? r.pwaEnabled : DEFAULT_APP_CONFIG.pwaEnabled,
    showDesktopApk: typeof r.showDesktopApk === 'boolean' ? r.showDesktopApk : DEFAULT_APP_CONFIG.showDesktopApk,
    inAppBannerEnabled:
      typeof r.inAppBannerEnabled === 'boolean' ? r.inAppBannerEnabled : DEFAULT_APP_CONFIG.inAppBannerEnabled,
    inAppBannerText:
      typeof r.inAppBannerText === 'string' ? r.inAppBannerText.trim() : DEFAULT_APP_CONFIG.inAppBannerText,
    forceUpdate: typeof r.forceUpdate === 'boolean' ? r.forceUpdate : DEFAULT_APP_CONFIG.forceUpdate,
  }
}

export function parseAppConfigFromAnnouncements(
  announcements?: { id?: string; text: string; active_until?: string | null }[] | null,
): AppRemoteConfig {
  if (!Array.isArray(announcements)) return { ...DEFAULT_APP_CONFIG }
  const row = announcements.find(a => isAppConfigAnnouncement(a?.text))
  if (!row) return { ...DEFAULT_APP_CONFIG }
  try {
    return normalizeAppConfig(JSON.parse(row.text.slice(APP_CONFIG_PREFIX.length)))
  } catch {
    return { ...DEFAULT_APP_CONFIG }
  }
}

export async function saveAppConfigToDb(schoolId: string, cfg: AppRemoteConfig) {
  const { supabase } = await import('./supabase')
  const clean = normalizeAppConfig(cfg)
  const payload = APP_CONFIG_PREFIX + JSON.stringify(clean)

  const { data: existing } = await supabase
    .from('announcements')
    .select('id')
    .eq('school_id', schoolId)
    .like('text', `${APP_CONFIG_PREFIX}%`)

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
