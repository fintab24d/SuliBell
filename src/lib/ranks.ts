/** Discord-stílusú profilrangok és jogosultsági segédfüggvények (Node tesztekből is importálható). */

export type ProfileRoleId = 'owner' | 'dev' | 'admin' | 'mod' | 'dj' | 'og' | 'helper' | 'tester'

export interface ProfileRoleMeta {
  id: ProfileRoleId
  icon: string
  label: string
  shortLabel: string
  color: string
  bg: string
  border: string
  adminRole?: boolean
  allUnlock?: boolean
  staffQuick?: boolean
  hint?: string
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
    adminRole: true,
    staffQuick: true,
    hint: 'Tulajdonos: teljes Admin hozzáférés, Admin gyorsmenü és Tesztelő Labor (/teszteles) — 6 jegyű PIN + Email 2FA.',
  },
  {
    id: 'dev',
    icon: '💻',
    label: 'Fejlesztő',
    shortLabel: 'Dev',
    color: '#a855f7',
    bg: 'rgba(168, 85, 247, 0.18)',
    border: 'rgba(168, 85, 247, 0.52)',
    adminRole: true,
    allUnlock: true,
    staffQuick: true,
    hint: 'Fejlesztő: Admin menü, Tesztelő Labor (/teszteles) és minden extra feloldva (tulajdonosi élesítés nélkül) — 6 jegyű PIN + Email 2FA.',
  },
  {
    id: 'admin',
    icon: '🛡️',
    label: 'Admin',
    shortLabel: 'Admin',
    color: '#f43f5e',
    bg: 'rgba(244, 63, 94, 0.18)',
    border: 'rgba(244, 63, 94, 0.52)',
    adminRole: true,
    staffQuick: true,
    hint: 'Admin: Admin hozzáférés és Admin gyorsmenü (játékos extrák nélkül) — 6 jegyű PIN + Email 2FA.',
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
    hint: 'Moderátor: gyors moderációs menü elérése — 6 jegyű PIN + Email 2FA.',
  },
  {
    id: 'dj',
    icon: '🎧',
    label: 'SuliDJ',
    shortLabel: 'DJ',
    color: '#39ff7a',
    bg: 'rgba(57, 255, 122, 0.16)',
    border: 'rgba(57, 255, 122, 0.44)',
    hint: 'SuliDJ: élő zeneváltás, várólista kezelése és saját számok közvetlen berakása.',
  },
  {
    id: 'og',
    icon: '🔥',
    label: 'OG',
    shortLabel: 'OG',
    color: '#fb923c',
    bg: 'rgba(251, 146, 60, 0.16)',
    border: 'rgba(251, 146, 60, 0.44)',
    hint: 'OG: kozmetikai presztízs jelvény a profilon és a toplistákon.',
  },
  {
    id: 'helper',
    icon: '📚',
    label: 'Segítő',
    shortLabel: 'Segítő',
    color: '#60a5fa',
    bg: 'rgba(96, 165, 250, 0.16)',
    border: 'rgba(96, 165, 250, 0.44)',
    hint: 'Segítő: jóváhagyott tananyagot vagy jegyzetet beküldő diák presztízs jelvénye.',
  },
  {
    id: 'tester',
    icon: '🧪',
    label: 'Tesztelő',
    shortLabel: 'Teszt',
    color: '#2dd4bf',
    bg: 'rgba(45, 212, 191, 0.16)',
    border: 'rgba(45, 212, 191, 0.44)',
    allUnlock: true,
    hint: 'Tesztelő: minden extra feloldva + hozzáférés a Tesztelő Laborhoz (/teszteles) — 6 jegyű PIN + Email 2FA.',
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

export function hasAdminRole(roles: readonly ProfileRoleId[]): boolean {
  return roles.includes('owner') || roles.includes('dev') || roles.includes('admin')
}

export function hasAllUnlockRole(roles: readonly ProfileRoleId[]): boolean {
  return roles.includes('tester') || roles.includes('dev')
}

export function hasStaffQuickRole(roles: readonly ProfileRoleId[]): boolean {
  return roles.includes('owner') || roles.includes('dev') || roles.includes('admin') || roles.includes('mod')
}

export function hasDjRole(roles: readonly ProfileRoleId[]): boolean {
  return roles.includes('dj')
}

export function hasTestLabRole(roles: readonly ProfileRoleId[]): boolean {
  return roles.includes('tester') || roles.includes('dev') || roles.includes('owner')
}

export function has2faRole(roles: readonly ProfileRoleId[]): boolean {
  return roles.includes('owner') || roles.includes('dev') || roles.includes('admin') || roles.includes('mod') || roles.includes('tester')
}
