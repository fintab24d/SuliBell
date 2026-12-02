/** Discord-stílusú profilrangok és jogosultsági segédfüggvények (Node tesztekből is importálható). */

export type ProfileRoleId = 'owner' | 'admin' | 'mod' | 'dj' | 'og' | 'tester'

export interface ProfileRoleMeta {
  id: ProfileRoleId
  icon: string
  label: string
  shortLabel: string
  color: string
  bg: string
  border: string
  adminUnlock?: boolean
  staffQuick?: boolean
}

export const PROFILE_ROLES: readonly ProfileRoleMeta[] = [
  {
    id: 'owner',
    icon: '👑',
    label: 'Tulajdonos',
    shortLabel: 'Tulaj',
    color: '#fbbf24',
    bg: 'rgba(251, 191, 36, 0.18)',
    border: 'rgba(251, 191, 36, 0.55)',
    adminUnlock: true,
    staffQuick: true,
  },
  {
    id: 'admin',
    icon: '🛡️',
    label: 'Admin',
    shortLabel: 'Admin',
    color: '#f43f5e',
    bg: 'rgba(244, 63, 94, 0.18)',
    border: 'rgba(244, 63, 94, 0.52)',
    adminUnlock: true,
    staffQuick: true,
  },
  {
    id: 'mod',
    icon: '⚔️',
    label: 'Moderátor',
    shortLabel: 'Mod',
    color: '#38bdf8',
    bg: 'rgba(56, 189, 248, 0.18)',
    border: 'rgba(56, 189, 248, 0.48)',
    staffQuick: true,
  },
  {
    id: 'dj',
    icon: '🎧',
    label: 'SuliDJ',
    shortLabel: 'DJ',
    color: '#39ff7a',
    bg: 'rgba(57, 255, 122, 0.16)',
    border: 'rgba(57, 255, 122, 0.44)',
  },
  {
    id: 'og',
    icon: '🔥',
    label: 'OG',
    shortLabel: 'OG',
    color: '#fb923c',
    bg: 'rgba(251, 146, 60, 0.16)',
    border: 'rgba(251, 146, 60, 0.44)',
  },
  {
    id: 'tester',
    icon: '🧪',
    label: 'Tesztelő',
    shortLabel: 'Teszt',
    color: '#2dd4bf',
    bg: 'rgba(45, 212, 191, 0.16)',
    border: 'rgba(45, 212, 191, 0.44)',
  },
] as const

const ROLE_ORDER = new Map<string, number>(PROFILE_ROLES.map((r, i) => [r.id, i]))
const ROLE_MAP = new Map<string, ProfileRoleMeta>(PROFILE_ROLES.map(r => [r.id, r]))

export function normalizeRoles(raw: unknown): ProfileRoleId[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<ProfileRoleId>()
  for (const item of raw) {
    const id = String(item ?? '').trim().toLowerCase()
    if (ROLE_MAP.has(id)) {
      seen.add(id as ProfileRoleId)
    }
  }
  return Array.from(seen).sort((a, b) => (ROLE_ORDER.get(a) ?? 99) - (ROLE_ORDER.get(b) ?? 99))
}

export function getRoleMeta(id: ProfileRoleId): ProfileRoleMeta {
  return ROLE_MAP.get(id) ?? PROFILE_ROLES[PROFILE_ROLES.length - 1]
}

export function hasAdminAllUnlockRole(roles: readonly ProfileRoleId[]): boolean {
  return roles.includes('owner') || roles.includes('admin')
}

export function hasStaffQuickRole(roles: readonly ProfileRoleId[]): boolean {
  return roles.includes('owner') || roles.includes('admin') || roles.includes('mod')
}
