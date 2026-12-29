/**
 * Tiszta (DOM- és Supabase-mentes) segédfüggvények az automatikus verzió-frissítéshez
 * és a beragadás elleni karbantartási lejárathoz (`expiresAt`).
 */

export interface BuildVersionInfo {
  buildId: string
  builtAt: number
}

const VALID_BUILD_ID = /^[A-Za-z0-9._-]{4,40}$/

export function parseVersionPayload(raw: unknown): BuildVersionInfo | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as { buildId?: unknown; builtAt?: unknown }
  const buildId = typeof r.buildId === 'string' ? r.buildId.trim() : ''
  if (!VALID_BUILD_ID.test(buildId)) return null
  const builtAt = Number(r.builtAt)
  return {
    buildId,
    builtAt: Number.isFinite(builtAt) && builtAt > 0 ? builtAt : 0,
  }
}

export function isNewerBuild(
  currentBuildId: string,
  remoteBuildId: string,
  lastReloadedBuildId?: string | null
): boolean {
  const cur = (currentBuildId || '').trim()
  const rem = (remoteBuildId || '').trim()
  if (!VALID_BUILD_ID.test(cur) || !VALID_BUILD_ID.test(rem)) return false
  if (cur === rem) return false
  if (lastReloadedBuildId && lastReloadedBuildId.trim() === rem) return false
  return true
}

export function canApplyAutoUpdateNow(opts: {
  sandbox: boolean
  pathname: string
  gameFocusActive: boolean
  phase: string
  remainingSec: number
  maintActive: boolean
}): boolean {
  if (opts.sandbox || opts.maintActive || opts.gameFocusActive) return false
  const p = (opts.pathname || '').toLowerCase()
  if (p.startsWith('/admin') || p.startsWith('/teszt')) return false
  const livePhase = opts.phase === 'lesson' || opts.phase === 'break' || opts.phase === 'before'
  if (livePhase && opts.remainingSec > 0 && opts.remainingSec <= 30) return false
  return true
}

export function isMaintExpired(expiresAt: number | undefined, nowMs: number): boolean {
  return Boolean(expiresAt && Number.isFinite(expiresAt) && nowMs >= expiresAt)
}

export interface VersionSnapshot {
  site_version: string
  version_note: string
}

export function lockDisplayedVersion(
  snapshot: VersionSnapshot | null,
  incoming: { site_version?: string | null; version_note?: string | null }
): VersionSnapshot {
  if (snapshot !== null) return snapshot
  return {
    site_version: String(incoming.site_version ?? ''),
    version_note: String(incoming.version_note ?? ''),
  }
}
