import { useEffect, useState } from 'react'
import {
  ADVENT_STORAGE_KEY,
  LEGACY_ADVENT_SYNC_KEY,
  mergeAdventData,
  mergeBestScores,
  sanitizeAdventData,
  type BestScoresMap,
  type SyncedAccountData,
  type SyncedAdventState,
} from './accountMerge'
import { has2faRole, hasAdminRole, hasAllUnlockRole, hasDjRole, hasStaffQuickRole, hasTestLabRole, normalizeRoles, type ProfileRoleId } from './ranks'
import { supabase } from './supabase'
import { voterId } from './voter'

export const ACCOUNT_SYNC_EVENT = 'sulibell:account-sync'
export const OPEN_QUICK_ADMIN_EVENT = 'sulibell:open-quick-admin'

const SESSION_TOKEN_KEY = 'sulibell-profile-session-v1'
const STAFF_TOKEN_KEY = 'sulibell-staff-token-v1'
const PROFILE_FLAGS_KEY = 'sulibell-profile-flags-v1'
const VIP_STATUS_KEY = 'sulibell_vip_status_v1'
const VIP_PREFS_KEY = 'sulibell_vip_prefs_v1'
const VIP_EVENT = 'sulibell:vip-change'
const SCHEDULE_KEY = 'csengeto-my-schedule-v1'
const SCHEDULE_EVENT = 'sulibell:myschedule'
const ADVENT_EVENT = 'sulibell:advent-change'
const ROLES_CHANGE_EVENT = 'sulibell:roles-change'

export interface ProfileFlags {
  roles: ProfileRoleId[]
  hasLinkedAdmin: boolean
  hasStaffPw: boolean
  isAdminUnlocked: boolean
  hasStaffAccess: boolean
  pinDigits: 4 | 6
}

const DEFAULT_FLAGS: ProfileFlags = {
  roles: [],
  hasLinkedAdmin: false,
  hasStaffPw: false,
  isAdminUnlocked: false,
  hasStaffAccess: false,
  pinDigits: 4,
}

const SCORE_STORAGE_MAP: Record<string, string> = {
  snake: 'snake-best',
  dodge: 'dodge-best',
  weekend_dino: 'weekend-best-dino',
  weekend_flappy: 'weekend-best-flappy',
  weekend_breakout: 'weekend-best-breakout',
  weekend_jumper: 'weekend-best-jumper',
  weekend_invaders: 'weekend-best-invaders',
  catch_halloween: 'catch-best-halloween',
  catch_christmas: 'catch-best-christmas',
  catch_easter: 'catch-best-easter',
}

let activeSchoolId = ''
let hydrating = false
let pendingPatch: SyncedAccountData = {}
let pushTimer: number | null = null
let supaAdminState: { schoolId: string; isMember: boolean; isFull: boolean; perms: string[] | null } | null = null
let authListenerStarted = false
let lastPullAt = 0
let pullInFlight: Promise<boolean> | null = null

function notifyEntitlementRefresh() {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new Event(VIP_EVENT))
  window.dispatchEvent(new Event(ADVENT_EVENT))
  window.dispatchEvent(new Event('sulibell:champion-change'))
  window.dispatchEvent(new Event(ROLES_CHANGE_EVENT))
  window.dispatchEvent(new Event(ACCOUNT_SYNC_EVENT))
}

async function refreshSupaAdminState(schoolId?: string) {
  const sid = (schoolId ?? activeSchoolId).trim()
  if (!sid || !supabase) return
  try {
    const { data: sessionRes } = await supabase.auth.getSession()
    if (!sessionRes.session) {
      if (supaAdminState !== null) {
        supaAdminState = null
        notifyEntitlementRefresh()
      }
      return
    }
    const { data, error } = await supabase.rpc('check_my_school_admin', { p_school: sid })
    if (!error && data && typeof data === 'object') {
      const next = {
        schoolId: sid,
        isMember: Boolean((data as any).is_member),
        isFull: Boolean((data as any).is_full),
        perms: Array.isArray((data as any).perms) ? ((data as any).perms as string[]) : null,
      }
      const changed = JSON.stringify(supaAdminState) !== JSON.stringify(next)
      supaAdminState = next
      if (changed) notifyEntitlementRefresh()
    }
  } catch { /* ignore */ }
}

function ensureAuthListener() {
  if (authListenerStarted || typeof window === 'undefined' || !supabase) return
  authListenerStarted = true
  void refreshSupaAdminState()
  supabase.auth.onAuthStateChange((_event, session) => {
    if (!session) {
      if (supaAdminState !== null) {
        supaAdminState = null
        notifyEntitlementRefresh()
      }
    } else {
      void refreshSupaAdminState()
    }
  })
  const onResume = () => {
    if (typeof document !== 'undefined' && document.hidden) return
    void refreshAccountStateOnResume()
  }
  window.addEventListener('focus', onResume)
  document.addEventListener('visibilitychange', onResume)
}

export async function refreshAdminStatusNow(schoolId?: string) {
  await refreshSupaAdminState(schoolId)
}

export function setAccountSchoolId(schoolId?: string) {
  const clean = (schoolId || '').trim()
  const changed = clean !== activeSchoolId
  activeSchoolId = clean
  if (typeof window !== 'undefined') {
    ensureAuthListener()
    if (changed && clean) void refreshSupaAdminState(clean)
  }
}

export function isHydratingAccount(): boolean {
  return hydrating
}

export function readSessionToken(): string {
  try {
    return (localStorage.getItem(SESSION_TOKEN_KEY) || '').trim()
  } catch {
    return ''
  }
}

export function writeSessionToken(token: string) {
  try {
    const clean = token.trim()
    if (clean) localStorage.setItem(SESSION_TOKEN_KEY, clean)
    else localStorage.removeItem(SESSION_TOKEN_KEY)
    window.dispatchEvent(new Event(ACCOUNT_SYNC_EVENT))
  } catch { /* ignore */ }
}

export function readStaffToken(): string {
  try {
    return (localStorage.getItem(STAFF_TOKEN_KEY) || '').trim()
  } catch {
    return ''
  }
}

export function writeStaffToken(token: string) {
  try {
    const clean = token.trim()
    if (clean) localStorage.setItem(STAFF_TOKEN_KEY, clean)
    else localStorage.removeItem(STAFF_TOKEN_KEY)
    window.dispatchEvent(new Event(ACCOUNT_SYNC_EVENT))
  } catch { /* ignore */ }
}

export function readProfileFlags(): ProfileFlags {
  try {
    const raw = localStorage.getItem(PROFILE_FLAGS_KEY)
    if (!raw) return DEFAULT_FLAGS
    const p = JSON.parse(raw)
    const roles = normalizeRoles(p?.roles)
    const isAdminUnlocked = Boolean(p?.isAdminUnlocked) || hasAdminRole(roles)
    const hasStaffAccess = isAdminUnlocked || Boolean(p?.hasStaffAccess) || Boolean(p?.hasStaffPw) || hasStaffQuickRole(roles)
    return {
      roles,
      hasLinkedAdmin: Boolean(p?.hasLinkedAdmin),
      hasStaffPw: Boolean(p?.hasStaffPw),
      isAdminUnlocked,
      hasStaffAccess,
      pinDigits: p?.pinDigits === 6 ? 6 : 4,
    }
  } catch {
    return DEFAULT_FLAGS
  }
}

export function writeProfileFlags(flags: Partial<ProfileFlags> | null) {
  try {
    if (!flags) {
      localStorage.removeItem(PROFILE_FLAGS_KEY)
    } else {
      const roles = normalizeRoles(flags.roles)
      const isAdminUnlocked = Boolean(flags.isAdminUnlocked) || hasAdminRole(roles)
      const hasStaffAccess = isAdminUnlocked || Boolean(flags.hasStaffAccess) || Boolean(flags.hasStaffPw) || hasStaffQuickRole(roles)
      localStorage.setItem(
        PROFILE_FLAGS_KEY,
        JSON.stringify({
          roles,
          hasLinkedAdmin: Boolean(flags.hasLinkedAdmin),
          hasStaffPw: Boolean(flags.hasStaffPw),
          isAdminUnlocked,
          hasStaffAccess,
          pinDigits: flags.pinDigits === 6 ? 6 : 4,
        }),
      )
    }
    notifyEntitlementRefresh()
  } catch { /* ignore */ }
}

export function isSupabaseAdminMember(schoolId?: string): boolean {
  const sid = (schoolId ?? activeSchoolId).trim()
  if (!supaAdminState || !supaAdminState.isMember) return false
  return !sid || supaAdminState.schoolId === sid
}

export function isEffectiveAdmin(schoolId?: string): boolean {
  if (isSupabaseAdminMember(schoolId)) return true
  if (!readSessionToken()) return false
  const f = readProfileFlags()
  return f.isAdminUnlocked || hasAdminRole(f.roles)
}

export function isEffectiveAllUnlocked(): boolean {
  if (!readSessionToken()) return false
  return hasAllUnlockRole(readProfileFlags().roles)
}

export function isEffectiveDj(): boolean {
  if (!readSessionToken()) return false
  return hasDjRole(readProfileFlags().roles)
}

export function isEffectiveTestLab(): boolean {
  if (!readSessionToken()) return false
  return hasTestLabRole(readProfileFlags().roles)
}

export function hasEffectiveStaffAccess(schoolId?: string): boolean {
  if (isEffectiveAdmin(schoolId)) return true
  if (!readSessionToken()) return false
  const f = readProfileFlags()
  return f.hasStaffAccess || f.hasStaffPw || hasStaffQuickRole(f.roles)
}

export function openQuickAdminModal() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(OPEN_QUICK_ADMIN_EVENT))
  }
}

export function useAdminStatus(schoolId?: string) {
  const compute = () => {
    const flags = readProfileFlags()
    const supaAdmin = isSupabaseAdminMember(schoolId)
    const hasToken = Boolean(readSessionToken())
    const isAdmin = supaAdmin || (hasToken && (flags.isAdminUnlocked || hasAdminRole(flags.roles)))
    const isAllUnlocked = hasToken && hasAllUnlockRole(flags.roles)
    const isDj = hasToken && hasDjRole(flags.roles)
    const canTestLab = hasToken && hasTestLabRole(flags.roles)
    const hasStaffAccess = isAdmin || (hasToken && (flags.hasStaffAccess || flags.hasStaffPw || hasStaffQuickRole(flags.roles)))
    return {
      isAdmin,
      isAllUnlocked,
      isDj,
      canTestLab,
      hasStaffAccess,
      roles: hasToken ? flags.roles : ([] as ProfileRoleId[]),
      pinDigits: (hasToken ? flags.pinDigits : 4) as 4 | 6,
      requires2fa: hasToken && has2faRole(flags.roles),
      hasLinkedAdmin: hasToken && flags.hasLinkedAdmin,
      hasStaffPw: hasToken && flags.hasStaffPw,
      hasSupabaseAdminSession: supaAdmin,
      hasStaffSession: Boolean(readStaffToken()),
    }
  }

  const [state, setState] = useState(compute)

  useEffect(() => {
    setAccountSchoolId(schoolId)
    setState(compute())
    const sync = () => setState(compute())
    window.addEventListener(ACCOUNT_SYNC_EVENT, sync)
    window.addEventListener(ROLES_CHANGE_EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(ACCOUNT_SYNC_EVENT, sync)
      window.removeEventListener(ROLES_CHANGE_EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [schoolId])

  return state
}

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function readLocalAdventMerged(): SyncedAdventState | null {
  const cur = readJson<unknown>(ADVENT_STORAGE_KEY)
  const legacy = readJson<unknown>(LEGACY_ADVENT_SYNC_KEY)
  const merged = mergeAdventData(cur, legacy)
  try {
    localStorage.removeItem(LEGACY_ADVENT_SYNC_KEY)
    if (merged && legacy !== null) {
      localStorage.setItem(ADVENT_STORAGE_KEY, JSON.stringify(merged))
    }
  } catch { /* ignore */ }
  return merged
}

function hasScheduleContent(map: unknown): boolean {
  if (!map || typeof map !== 'object') return false
  return Object.values(map as Record<string, unknown>).some(day =>
    day && typeof day === 'object' && Object.values(day as Record<string, unknown>).some(entry => {
      if (!entry || typeof entry !== 'object') return false
      const e = entry as { subject?: unknown; room?: unknown }
      return Boolean(String(e.subject ?? '').trim() || String(e.room ?? '').trim())
    }),
  )
}

export function collectLocalBestScores(): BestScoresMap {
  const raw: Record<string, number> = {}
  for (const [k, storageKey] of Object.entries(SCORE_STORAGE_MAP)) {
    try {
      const v = Number(localStorage.getItem(storageKey) ?? 0)
      if (Number.isFinite(v) && v > 0) raw[k] = Math.floor(v)
    } catch { /* ignore */ }
  }
  return raw
}

function writeBestScoresToStorage(scores: BestScoresMap) {
  for (const [k, storageKey] of Object.entries(SCORE_STORAGE_MAP)) {
    const v = scores[k]
    try {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        localStorage.setItem(storageKey, String(Math.floor(v)))
      } else {
        localStorage.removeItem(storageKey)
      }
    } catch { /* ignore */ }
  }
}

export function recordBestScore(scoreKey: string, score: number) {
  const storageKey = SCORE_STORAGE_MAP[scoreKey]
  if (!storageKey || !Number.isFinite(score) || score <= 0) return
  try {
    const prev = Number(localStorage.getItem(storageKey) ?? 0)
    const next = Math.max(Number.isFinite(prev) ? prev : 0, Math.floor(score))
    localStorage.setItem(storageKey, String(next))
  } catch { /* ignore */ }
  if (!hydrating) {
    queueAccountPatch({ bestScores: collectLocalBestScores() })
  }
}

function dispatchSyncEvents() {
  window.dispatchEvent(new Event(VIP_EVENT))
  window.dispatchEvent(new Event(SCHEDULE_EVENT))
  window.dispatchEvent(new Event(ADVENT_EVENT))
  window.dispatchEvent(new Event('sulibell:champion-change'))
  window.dispatchEvent(new Event(ROLES_CHANGE_EVENT))
  window.dispatchEvent(new Event(ACCOUNT_SYNC_EVENT))
}

export function syncVipStatusFromServer(tier: string | null | undefined, unlockedAt?: number | null) {
  try {
    if (tier === 'standard' || tier === 'top') {
      localStorage.setItem(
        VIP_STATUS_KEY,
        JSON.stringify({
          active: true,
          tier,
          unlockedAt: typeof unlockedAt === 'number' && Number.isFinite(unlockedAt) ? unlockedAt : Date.now(),
        }),
      )
    } else {
      localStorage.removeItem(VIP_STATUS_KEY)
    }
    window.dispatchEvent(new Event(VIP_EVENT))
  } catch { /* ignore */ }
}

export interface RemoteAccountPayload {
  vip_tier?: string | null
  vip_unlocked_at?: number | null
  account_data?: SyncedAccountData | null
  roles?: string[]
  pin_digits?: number
  has_linked_admin?: boolean
  has_staff_pw?: boolean
  is_admin_unlocked?: boolean
  has_staff_access?: boolean
}

/**
 * Távoli fiókadatok alkalmazása a helyi tárolóra.
 */
export function applyRemoteAccountState(
  payload: RemoteAccountPayload,
  opts: { isAccountSwitch?: boolean; schoolId?: string; playerId?: string; token?: string } = {},
) {
  const isSwitch = Boolean(opts.isAccountSwitch)
  const remote = (payload.account_data && typeof payload.account_data === 'object' ? payload.account_data : {}) as SyncedAccountData
  const patchBack: SyncedAccountData = {}

  hydrating = true
  try {
    if (
      payload.roles !== undefined ||
      payload.pin_digits !== undefined ||
      payload.has_linked_admin !== undefined ||
      payload.has_staff_pw !== undefined ||
      payload.is_admin_unlocked !== undefined ||
      payload.has_staff_access !== undefined
    ) {
      const prevFlags = readProfileFlags()
      writeProfileFlags({
        roles: payload.roles !== undefined ? normalizeRoles(payload.roles) : prevFlags.roles,
        pinDigits: payload.pin_digits !== undefined ? (payload.pin_digits === 6 ? 6 : 4) : prevFlags.pinDigits,
        hasLinkedAdmin: payload.has_linked_admin !== undefined ? Boolean(payload.has_linked_admin) : prevFlags.hasLinkedAdmin,
        hasStaffPw: payload.has_staff_pw !== undefined ? Boolean(payload.has_staff_pw) : prevFlags.hasStaffPw,
        isAdminUnlocked: payload.is_admin_unlocked !== undefined ? Boolean(payload.is_admin_unlocked) : prevFlags.isAdminUnlocked,
        hasStaffAccess: payload.has_staff_access !== undefined ? Boolean(payload.has_staff_access) : prevFlags.hasStaffAccess,
      })
    }

    syncVipStatusFromServer(payload.vip_tier ?? null, payload.vip_unlocked_at)

    // 1. VIP beállítások
    if (remote.vipPrefs && typeof remote.vipPrefs === 'object') {
      try { localStorage.setItem(VIP_PREFS_KEY, JSON.stringify(remote.vipPrefs)) } catch { /* ignore */ }
    } else if (isSwitch) {
      try { localStorage.removeItem(VIP_PREFS_KEY) } catch { /* ignore */ }
    } else {
      const localPrefs = readJson<Record<string, unknown>>(VIP_PREFS_KEY)
      if (localPrefs) patchBack.vipPrefs = localPrefs
    }

    // 2. Saját órarend
    if (hasScheduleContent(remote.mySchedule)) {
      try { localStorage.setItem(SCHEDULE_KEY, JSON.stringify(remote.mySchedule)) } catch { /* ignore */ }
    } else if (isSwitch) {
      try { localStorage.removeItem(SCHEDULE_KEY) } catch { /* ignore */ }
    } else {
      const localSched = readJson<Record<string, unknown>>(SCHEDULE_KEY)
      if (hasScheduleContent(localSched)) patchBack.mySchedule = localSched!
    }

    // 3. Adventi naptár & skinek
    const localAdvent = readLocalAdventMerged()
    const remoteAdvent = sanitizeAdventData(remote.advent)
    if (remoteAdvent) {
      if (isSwitch || !localAdvent) {
        try { localStorage.setItem(ADVENT_STORAGE_KEY, JSON.stringify(remoteAdvent)) } catch { /* ignore */ }
      } else {
        const mergedAdvent = mergeAdventData(remoteAdvent, localAdvent)!
        try { localStorage.setItem(ADVENT_STORAGE_KEY, JSON.stringify(mergedAdvent)) } catch { /* ignore */ }
        if (mergedAdvent.openedDays.length > remoteAdvent.openedDays.length) {
          patchBack.advent = mergedAdvent as unknown as Record<string, unknown>
        }
      }
    } else if (isSwitch) {
      try { localStorage.removeItem(ADVENT_STORAGE_KEY) } catch { /* ignore */ }
    } else if (localAdvent) {
      try { localStorage.setItem(ADVENT_STORAGE_KEY, JSON.stringify(localAdvent)) } catch { /* ignore */ }
      patchBack.advent = localAdvent as unknown as Record<string, unknown>
    }
    try { localStorage.removeItem(LEGACY_ADVENT_SYNC_KEY) } catch { /* ignore */ }

    // 4. Játék rekordok
    const localScores = collectLocalBestScores()
    if (isSwitch) {
      writeBestScoresToStorage(mergeBestScores(remote.bestScores, {}))
    } else {
      const mergedScores = mergeBestScores(remote.bestScores, localScores)
      writeBestScoresToStorage(mergedScores)
      if (JSON.stringify(mergedScores) !== JSON.stringify(mergeBestScores(remote.bestScores, {}))) {
        patchBack.bestScores = mergedScores
      }
    }
  } finally {
    hydrating = false
    dispatchSyncEvents()
  }

  if (Object.keys(patchBack).length > 0 && opts.schoolId && opts.playerId && opts.token) {
    void saveAccountPatchNow(opts.schoolId, opts.playerId, opts.token, patchBack)
  }
}

async function saveAccountPatchNow(schoolId: string, playerId: string, token: string, patch: SyncedAccountData) {
  if (!supabase || !schoolId || !playerId || !token || Object.keys(patch).length === 0) return
  try {
    const { data, error } = await supabase.rpc('save_player_account_data', {
      p_school: schoolId,
      p_player: playerId,
      p_token: token,
      p_patch: patch,
    })
    if (!error && data && (data as any).ok === false && (data as any).error === 'session_invalid') {
      writeSessionToken('')
      writeStaffToken('')
      writeProfileFlags(null)
      syncVipStatusFromServer(null)
    }
  } catch { /* ignore */ }
}

export function queueAccountPatch(patch: SyncedAccountData) {
  if (hydrating) return
  const token = readSessionToken()
  const schoolId = activeSchoolId
  const playerId = voterId()
  if (!token || !schoolId || !playerId) return

  pendingPatch = { ...pendingPatch, ...patch }
  if (pushTimer !== null) window.clearTimeout(pushTimer)
  pushTimer = window.setTimeout(() => {
    pushTimer = null
    const toSend = pendingPatch
    pendingPatch = {}
    const liveToken = readSessionToken()
    const liveSchool = activeSchoolId
    const livePlayer = voterId()
    if (liveToken && liveSchool && livePlayer) {
      void saveAccountPatchNow(liveSchool, livePlayer, liveToken, toSend)
    }
  }, 600)
}

export async function pushAllLocalAccountData(schoolId: string, playerId: string, token: string) {
  if (!schoolId || !playerId || !token) return
  const patch: SyncedAccountData = {}
  const vipPrefs = readJson<Record<string, unknown>>(VIP_PREFS_KEY)
  if (vipPrefs) patch.vipPrefs = vipPrefs
  const sched = readJson<Record<string, unknown>>(SCHEDULE_KEY)
  if (hasScheduleContent(sched)) patch.mySchedule = sched!
  const advent = readLocalAdventMerged()
  if (advent) patch.advent = advent as unknown as Record<string, unknown>
  const scores = collectLocalBestScores()
  if (Object.keys(scores).length > 0) patch.bestScores = scores
  if (Object.keys(patch).length > 0) {
    await saveAccountPatchNow(schoolId, playerId, token, patch)
  }
}

export async function pullAccountState(schoolId: string, playerId: string, token: string): Promise<boolean> {
  if (!supabase || !schoolId || !playerId || !token) return false
  lastPullAt = Date.now()
  try {
    const { data, error } = await supabase.rpc('get_player_account_state', {
      p_school: schoolId,
      p_player: playerId,
      p_token: token,
    })
    if (error || !data || typeof data !== 'object') return false
    const payload = data as ({ ok?: boolean; error?: string } & RemoteAccountPayload)
    if (payload.ok === false) {
      if (payload.error === 'session_invalid' || payload.error === 'not_found') {
        writeSessionToken('')
        writeStaffToken('')
        writeProfileFlags(null)
        syncVipStatusFromServer(null)
      }
      return false
    }
    applyRemoteAccountState(payload, { isAccountSwitch: false, schoolId, playerId, token })
    return true
  } catch {
    return false
  }
}

export async function refreshAccountStateOnResume(): Promise<boolean> {
  if (!supabase || !activeSchoolId) return false
  const token = readSessionToken()
  const playerId = voterId()
  if (!token || !playerId) return false
  if (pullInFlight) return pullInFlight
  if (Date.now() - lastPullAt < 25_000) return false

  const job = (async (): Promise<boolean> => {
    if (pushTimer !== null) {
      window.clearTimeout(pushTimer)
      pushTimer = null
      const toSend = pendingPatch
      pendingPatch = {}
      if (Object.keys(toSend).length > 0) {
        await saveAccountPatchNow(activeSchoolId, playerId, token, toSend)
      }
    }
    const liveToken = readSessionToken()
    const livePlayer = voterId()
    if (!liveToken || !livePlayer || !activeSchoolId) return false
    return pullAccountState(activeSchoolId, livePlayer, liveToken)
  })()

  pullInFlight = job
  try {
    return await job
  } finally {
    if (pullInFlight === job) pullInFlight = null
  }
}

export async function logoutAccountSession(schoolId?: string, playerId?: string) {
  if (pushTimer !== null) {
    window.clearTimeout(pushTimer)
    pushTimer = null
  }
  pendingPatch = {}
  const token = readSessionToken()
  if (token && schoolId && playerId && supabase) {
    try {
      await supabase.rpc('logout_player_session', {
        p_school: schoolId,
        p_player: playerId,
        p_token: token,
      })
    } catch { /* ignore */ }
  }

  hydrating = true
  try {
    writeSessionToken('')
    writeStaffToken('')
    writeProfileFlags(null)
    try { localStorage.removeItem(VIP_STATUS_KEY) } catch { /* ignore */ }
    try { localStorage.removeItem(VIP_PREFS_KEY) } catch { /* ignore */ }
    try { localStorage.removeItem(SCHEDULE_KEY) } catch { /* ignore */ }
    try { localStorage.removeItem(ADVENT_STORAGE_KEY) } catch { /* ignore */ }
    try { localStorage.removeItem(LEGACY_ADVENT_SYNC_KEY) } catch { /* ignore */ }
    writeBestScoresToStorage({})
  } finally {
    hydrating = false
    dispatchSyncEvents()
  }
}
