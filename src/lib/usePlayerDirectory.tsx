import { useCallback, useEffect, useState, type CSSProperties } from 'react'
import { normalizePlayerNameKey } from './playerProfile'
import { getRoleMeta, normalizeRoles, type ProfileRoleId } from './ranks'
import { supabase } from './supabase'

export const ROLES_CHANGE_EVENT = 'sulibell:roles-change'

export interface DirectoryEntry {
  playerId: string
  name: string
  roles: ProfileRoleId[]
  vipTier: 'standard' | 'top' | null
}

const dirCache = new Map<string, { byId: Map<string, DirectoryEntry>; byName: Map<string, DirectoryEntry>; at: number }>()
const dirInflight = new Map<string, Promise<{ byId: Map<string, DirectoryEntry>; byName: Map<string, DirectoryEntry> }>>()
const DIR_TTL_MS = 20_000

async function fetchDirectoryShared(schoolId: string, force = false) {
  const existing = dirCache.get(schoolId)
  if (!force && existing && Date.now() - existing.at < DIR_TTL_MS) {
    return existing
  }
  const inflight = dirInflight.get(schoolId)
  if (inflight) return inflight

  const p = (async () => {
    const byId = new Map<string, DirectoryEntry>()
    const byName = new Map<string, DirectoryEntry>()
    try {
      const { data, error } = await supabase
        .from('player_profiles')
        .select('player_id, player_name, roles, vip_tier')
        .eq('school_id', schoolId)
        .limit(300)
      if (!error && Array.isArray(data)) {
        for (const r of data as any[]) {
          const pid = String(r.player_id ?? '').trim()
          const name = String(r.player_name ?? '').trim()
          if (!pid || !name) continue
          const entry: DirectoryEntry = {
            playerId: pid,
            name,
            roles: normalizeRoles(r.roles),
            vipTier: r.vip_tier === 'top' ? 'top' : r.vip_tier === 'standard' ? 'standard' : null,
          }
          byId.set(pid, entry)
          const nk = normalizePlayerNameKey(name)
          if (nk) byName.set(nk, entry)
        }
        dirCache.set(schoolId, { byId, byName, at: Date.now() })
      }
    } catch { /* ignore */ }
    return { byId, byName }
  })().finally(() => {
    dirInflight.delete(schoolId)
  })

  dirInflight.set(schoolId, p)
  return p
}

export function invalidateDirectoryCache(schoolId?: string) {
  if (schoolId) dirCache.delete(schoolId)
  else dirCache.clear()
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(ROLES_CHANGE_EVENT))
  }
}

export function usePlayerDirectory(schoolId?: string) {
  const [maps, setMaps] = useState<{ byId: Map<string, DirectoryEntry>; byName: Map<string, DirectoryEntry> }>(() => {
    if (schoolId && dirCache.has(schoolId)) {
      const hit = dirCache.get(schoolId)!
      return { byId: hit.byId, byName: hit.byName }
    }
    return { byId: new Map(), byName: new Map() }
  })

  const refreshDirectory = useCallback(async (force = true) => {
    if (!schoolId) return
    const next = await fetchDirectoryShared(schoolId, force)
    setMaps({ byId: next.byId, byName: next.byName })
  }, [schoolId])

  useEffect(() => {
    if (!schoolId) return
    let cancelled = false
    void fetchDirectoryShared(schoolId, false).then(res => {
      if (!cancelled) setMaps({ byId: res.byId, byName: res.byName })
    })
    const onChange = () => {
      void fetchDirectoryShared(schoolId, true).then(res => {
        if (!cancelled) setMaps({ byId: res.byId, byName: res.byName })
      })
    }
    window.addEventListener(ROLES_CHANGE_EVENT, onChange)
    window.addEventListener('sulibell:refresh', onChange)
    return () => {
      cancelled = true
      window.removeEventListener(ROLES_CHANGE_EVENT, onChange)
      window.removeEventListener('sulibell:refresh', onChange)
    }
  }, [schoolId])

  const getRolesById = useCallback((playerId?: string): ProfileRoleId[] => {
    if (!playerId) return []
    return maps.byId.get(playerId)?.roles ?? []
  }, [maps])

  const getRolesByName = useCallback((name?: string): ProfileRoleId[] => {
    if (!name) return []
    const nk = normalizePlayerNameKey(name)
    return (nk ? maps.byName.get(nk)?.roles : undefined) ?? []
  }, [maps])

  return { getRolesById, getRolesByName, refreshDirectory }
}

/** Discord-stílusú rang-jelvények megjelenítése profilokon, toplistákon és a Zenegépben. */
export function RoleBadges({
  roles,
  compact = false,
  max,
}: {
  roles: readonly ProfileRoleId[]
  compact?: boolean
  max?: number
}) {
  if (!roles || roles.length === 0) return null
  const list = typeof max === 'number' ? roles.slice(0, max) : roles
  return (
    <span className={`dc-role-list${compact ? ' compact' : ''}`}>
      {list.map(id => {
        const meta = getRoleMeta(id)
        return (
          <span
            key={id}
            className={`dc-role-pill${compact ? ' compact' : ''}`}
            title={meta.label}
            style={{
              '--rc': meta.color,
              '--rbg': meta.bg,
              '--rbd': meta.border,
            } as CSSProperties}
          >
            <i className="dc-role-dot" aria-hidden="true" />
            <span aria-hidden="true">{meta.icon}</span>
            <b>{compact ? meta.shortLabel : meta.label}</b>
          </span>
        )
      })}
    </span>
  )
}
