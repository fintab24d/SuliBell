import { useCallback, useEffect, useState } from 'react'
import { resetVoterId, setVoterId, voterId } from './voter'
import { PLAYER_NAME_KEY, validatePlayerName } from './moderation'
import { isNameTakenByOther, isValidPin, normalizePlayerNameKey, sanitizePinInput } from './playerProfile'
import type { ProfileRoleId } from './ranks'
import {
  ACCOUNT_SYNC_EVENT,
  applyRemoteAccountState,
  logoutAccountSession,
  pullAccountState,
  pushAllLocalAccountData,
  readSessionToken,
  setAccountSchoolId,
  syncVipStatusFromServer,
  useAdminStatus,
  writeProfileFlags,
  writeSessionToken,
  type RemoteAccountPayload,
} from './accountSync'
import { startProfileAdopt2fa, startProfileLogin2fa, translate2faError, verifyProfile2fa } from './twoFactorClient'
import { supabase } from './supabase'

export const PROFILE_EVENT = 'sulibell-profile-changed'
export const FOCUS_PROFILE_EVENT = 'sulibell-focus-profile'

const HAS_PIN_KEY = 'sulibell-profile-haspin'
const PROFILE_EPOCH_KEY = 'sulibell-profile-epoch'
const CURRENT_EPOCH = 'pin-v1'

const syncedKeys = new Set<string>()
let epochChecked = false

function ensureProfileEpoch(): void {
  if (epochChecked || typeof window === 'undefined') return
  epochChecked = true
  try {
    if (localStorage.getItem(PROFILE_EPOCH_KEY) !== CURRENT_EPOCH) {
      localStorage.removeItem(PLAYER_NAME_KEY)
      localStorage.removeItem(HAS_PIN_KEY)
      const lbKeys: string[] = []
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i)
        if (k && k.startsWith('csengeto-arena-lb-')) lbKeys.push(k)
      }
      for (const k of lbKeys) localStorage.removeItem(k)
      resetVoterId()
      localStorage.setItem(PROFILE_EPOCH_KEY, CURRENT_EPOCH)
    }
  } catch { /* ignore */ }
}

function readStoredName(): string {
  ensureProfileEpoch()
  try {
    return (localStorage.getItem(PLAYER_NAME_KEY) || '').trim()
  } catch {
    return ''
  }
}

function readStoredHasPin(): boolean {
  ensureProfileEpoch()
  try {
    return localStorage.getItem(HAS_PIN_KEY) === '1'
  } catch {
    return false
  }
}

function writeStoredProfile(value: string, hasPinFlag: boolean): void {
  try {
    if (value) {
      localStorage.setItem(PLAYER_NAME_KEY, value)
      localStorage.setItem(HAS_PIN_KEY, hasPinFlag ? '1' : '0')
    } else {
      localStorage.removeItem(PLAYER_NAME_KEY)
      localStorage.removeItem(HAS_PIN_KEY)
    }
  } catch { /* ignore */ }
  window.dispatchEvent(new CustomEvent(PROFILE_EVENT, { detail: { name: value, hasPin: hasPinFlag } }))
}

function broadcastIdentityRefresh(): void {
  window.dispatchEvent(new Event('sulibell:champion-change'))
  window.dispatchEvent(new Event('sulibell:refresh'))
}

/**
 * Fókuszba hozza az aktív központi játékosprofil-kártyát,
 * vagy ha nincs látható kártya az oldalon, az App globális modalját nyitja meg.
 */
export function focusPlayerProfile(): void {
  window.dispatchEvent(new CustomEvent(FOCUS_PROFILE_EVENT, { cancelable: true }))
}

export interface SaveProfileResult {
  ok: boolean
  name?: string
  playerId?: string
  error?: string
  code?:
    | 'invalid_name'
    | 'pin_invalid'
    | 'pin_must_be_6'
    | 'pin_required'
    | 'twofa_challenge'
    | 'twofa_adopt_required'
    | 'session_required'
    | 'not_found'
    | 'no_pin'
    | 'wrong_pin'
    | 'locked'
    | 'network'
  existingName?: string
  challengeId?: string
  maskedEmail?: string
  needsPinUpgrade?: boolean
}

export interface PinResetRequestResult {
  ok: boolean
  alreadyPending?: boolean
  name?: string
  error?: string
  code?: 'not_found' | 'already_reset' | 'cooldown' | 'network'
}

export interface PlayerProfileState {
  name: string
  cleanName: string
  valid: boolean
  hasPin: boolean
  hasSession: boolean
  roles: ProfileRoleId[]
  hasStaffAccess: boolean
  isAdmin: boolean
  isAllUnlocked: boolean
  isDj: boolean
  canTestLab: boolean
  requires2fa: boolean
  pinDigits: 4 | 6
  needsPinUpgrade: boolean
  validationError?: string
  playerId: string
  saving: boolean
  saveError: string
  clearSaveError: () => void
  saveName: (rawName: string, pin?: string) => Promise<SaveProfileResult>
  loginWithPin: (rawName: string, pin: string) => Promise<SaveProfileResult>
  complete2faLogin: (challengeId: string, code: string, newPin?: string) => Promise<SaveProfileResult>
  requestPinReset: (rawName: string, note?: string) => Promise<PinResetRequestResult>
  logout: () => void
}

export function usePlayerProfile(schoolId?: string): PlayerProfileState {
  const [name, setName] = useState<string>(() => readStoredName())
  const [hasPin, setHasPin] = useState<boolean>(() => readStoredHasPin())
  const [hasSession, setHasSession] = useState<boolean>(() => Boolean(readSessionToken()))
  const adminStatus = useAdminStatus(schoolId)
  const [playerId, setPlayerId] = useState<string>(() => {
    ensureProfileEpoch()
    return voterId()
  })
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  useEffect(() => {
    setAccountSchoolId(schoolId)
  }, [schoolId])

  useEffect(() => {
    const sync = () => {
      setName(readStoredName())
      setHasPin(readStoredHasPin())
      setHasSession(Boolean(readSessionToken()))
      setPlayerId(voterId())
    }
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === PLAYER_NAME_KEY || e.key === HAS_PIN_KEY || e.key === 'voter' || e.key === 'sulibell-profile-session-v1') sync()
    }
    window.addEventListener(PROFILE_EVENT, sync)
    window.addEventListener(ACCOUNT_SYNC_EVENT, sync)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(PROFILE_EVENT, sync)
      window.removeEventListener(ACCOUNT_SYNC_EVENT, sync)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  // Profil, VIP és személyes adatok szinkronizálása Supabase-ből
  useEffect(() => {
    if (!schoolId || !playerId) return
    const token = readSessionToken()
    const syncKey = `${schoolId}:${playerId}:${token ? 's' : 'n'}`
    if (syncedKeys.has(syncKey)) return
    syncedKeys.add(syncKey)

    let cancelled = false
    void (async () => {
      try {
        if (token) {
          const ok = await pullAccountState(schoolId, playerId, token)
          if (cancelled) return
          if (!ok) setHasSession(Boolean(readSessionToken()))
        } else {
          syncVipStatusFromServer(null)
        }

        const { data, error } = await supabase
          .from('player_profiles')
          .select('player_name, has_pin')
          .eq('school_id', schoolId)
          .eq('player_id', playerId)
          .maybeSingle()
        if (cancelled || error) return
        if (!data) {
          if (readStoredName() && readStoredHasPin()) {
            writeSessionToken('')
            syncVipStatusFromServer(null)
            writeStoredProfile('', false)
          }
          return
        }
        const remoteName = String((data as any).player_name ?? '').trim()
        const remoteHasPin = Boolean((data as any).has_pin)
        if (!remoteName) return
        const local = readStoredName()
        const localPin = readStoredHasPin()
        if (!local || local !== remoteName || localPin !== remoteHasPin) {
          writeStoredProfile(remoteName, remoteHasPin)
        }
      } catch {
        // Tábla/oszlop még nem létezik vagy hálózati hiba
      }
    })()

    return () => { cancelled = true }
  }, [schoolId, playerId, hasSession])

  const validation = validatePlayerName(name, true)
  const cleanName = validation.valid && validation.cleanName ? validation.cleanName : name.trim()

  const clearSaveError = useCallback(() => setSaveError(''), [])

  const applyAuthenticatedProfile = useCallback((
    payload: {
      player_id?: string
      name?: string
      session_token?: string
    } & RemoteAccountPayload,
    fallbackName: string,
    isAccountSwitch: boolean,
  ): SaveProfileResult => {
    const prevId = voterId()
    const hadPrevAccount = Boolean(readSessionToken() || (readStoredName() && readStoredHasPin()))
    const targetId = String(payload.player_id || '').trim()
    const targetName = String(payload.name || fallbackName).trim()
    const sessionToken = String(payload.session_token || '').trim()
    const effectiveSwitch = Boolean(isAccountSwitch && hadPrevAccount && targetId && targetId !== prevId)
    if (sessionToken) {
      writeSessionToken(sessionToken)
      setHasSession(true)
    }
    if (targetId && schoolId) {
      setVoterId(targetId)
      setPlayerId(targetId)
      syncedKeys.add(`${schoolId}:${targetId}:${sessionToken ? 's' : 'n'}`)
    }
    writeStoredProfile(targetName, true)
    setName(targetName)
    setHasPin(true)
    applyRemoteAccountState(payload, {
      isAccountSwitch: effectiveSwitch,
      schoolId,
      playerId: targetId || voterId(),
      token: sessionToken || readSessionToken(),
    })
    broadcastIdentityRefresh()
    return { ok: true, name: targetName, playerId: targetId || voterId() }
  }, [schoolId])

  const saveName = useCallback(async (rawName: string, rawPin = ''): Promise<SaveProfileResult> => {
    const res = validatePlayerName(rawName, true)
    if (!res.valid || !res.cleanName) {
      const msg = res.error ?? 'Érvénytelen név.'
      setSaveError(msg)
      return { ok: false, code: 'invalid_name', error: msg }
    }

    const expectedDigits: 4 | 6 = adminStatus.requires2fa ? 6 : 4
    const cleanPin = sanitizePinInput(rawPin, 6)
    const needsPin = !validation.valid || !hasPin
    const allowedPinMode: 6 | '4or6' = adminStatus.requires2fa ? 6 : '4or6'
    const pinValid = isValidPin(cleanPin, allowedPinMode)
    if ((cleanPin && !pinValid) || (needsPin && !pinValid)) {
      const msg = expectedDigits === 6
        ? 'Admin, Moderátor, Tesztelő és Tulajdonos ranghoz pontosan 6 számjegyű PIN-kód kötelező!'
        : 'Adj meg egy pontosan 4 számjegyű PIN-kódot (pl. 4821)!'
      setSaveError(msg)
      return { ok: false, code: expectedDigits === 6 ? 'pin_must_be_6' : 'pin_invalid', error: msg }
    }

    const nextName = res.cleanName
    const curId = voterId()
    setSaving(true)
    setSaveError('')

    try {
      if (schoolId) {
        const { data, error } = await supabase.rpc('save_player_profile', {
          p_school: schoolId,
          p_player: curId,
          p_name: nextName,
          p_pin: cleanPin || null,
          p_name_key: normalizePlayerNameKey(nextName),
          p_token: readSessionToken() || null,
        })

        if (!error && data && typeof data === 'object') {
          const payload = data as {
            ok?: boolean
            error?: string
            name?: string
            player_id?: string
            existing_name?: string
            session_token?: string
            created?: boolean
            adopted?: boolean
          } & RemoteAccountPayload
          if (payload.ok === false) {
            if (payload.error === 'pin_required') {
              const existingName = payload.existing_name || nextName
              const msg = `A(z) ${existingName} név már foglalt! Ha ez a te profilod, lépj be a PIN-kódoddal.`
              setSaveError(msg)
              return { ok: false, code: 'pin_required', existingName, error: msg }
            }
            if (payload.error === 'twofa_adopt_required') {
              const existingName = payload.existing_name || nextName
              if (!isValidPin(cleanPin, 6)) {
                const msg = `A(z) ${existingName} egy védett stáb/tesztelő profil! Adj meg egy 6 számjegyű új PIN-kódot a 2FA belépéshez.`
                setSaveError(msg)
                return { ok: false, code: 'twofa_adopt_required', existingName, error: msg }
              }
              const startRes = await startProfileAdopt2fa(schoolId, existingName, cleanPin)
              if (!startRes.ok) {
                const msg = startRes.error || 'Nem sikerült elindítani az e-mailes 2FA-t.'
                setSaveError(msg)
                return { ok: false, error: msg }
              }
              return {
                ok: false,
                code: 'twofa_challenge',
                existingName: startRes.playerName || existingName,
                challengeId: startRes.challengeId,
                maskedEmail: startRes.maskedEmail,
                needsPinUpgrade: false,
              }
            }
            if (payload.error === 'pin_must_be_6') {
              const msg = 'Admin, Moderátor, Tesztelő és Tulajdonos ranghoz pontosan 6 számjegyű PIN-kód kötelező!'
              setSaveError(msg)
              return { ok: false, code: 'pin_must_be_6', error: msg }
            }
            if (payload.error === 'session_required') {
              const msg = adminStatus.requires2fa
                ? 'A profil módosításához jelentkezz be újra PIN-nel és 2FA kóddal!'
                : 'A profil módosításához előbb jelentkezz be a PIN-kódoddal!'
              setSaveError(msg)
              return { ok: false, code: 'session_required', error: msg }
            }
            if (payload.error === 'pin_invalid') {
              const msg = 'Adj meg egy 4 számjegyű PIN-kódot (pl. 4821)!'
              setSaveError(msg)
              return { ok: false, code: 'pin_invalid', error: msg }
            }
            const msg = 'Nem sikerült menteni a profilt. Próbáld újra!'
            setSaveError(msg)
            return { ok: false, error: msg }
          }

          const hadPrevAccount = Boolean(readSessionToken() || (readStoredName() && readStoredHasPin()))
          const finalId = (payload.player_id || curId).trim()
          const finalName = (payload.name || nextName).trim()
          const newToken = String(payload.session_token || '').trim()
          const activeToken = newToken || readSessionToken()
          if (newToken) {
            writeSessionToken(newToken)
            setHasSession(true)
          }
          if (finalId !== curId) {
            setVoterId(finalId)
            setPlayerId(finalId)
          }
          syncedKeys.add(`${schoolId}:${finalId}:${activeToken ? 's' : 'n'}`)
          writeStoredProfile(finalName, true)
          setName(finalName)
          setHasPin(true)
          if (payload.adopted && activeToken) {
            applyRemoteAccountState(payload, {
              isAccountSwitch: Boolean(hadPrevAccount && finalId !== curId),
              schoolId,
              playerId: finalId,
              token: activeToken,
            })
          } else if (payload.created && activeToken) {
            writeProfileFlags(null)
            syncVipStatusFromServer(null)
            void pushAllLocalAccountData(schoolId, finalId, activeToken)
          } else {
            applyRemoteAccountState(payload, { isAccountSwitch: false, schoolId, playerId: finalId, token: activeToken })
          }
          broadcastIdentityRefresh()
          return { ok: true, name: finalName, playerId: finalId }
        }

        // Fallback az update28.sql lefuttatása előtti környezethez
        const { data: recentScores } = await supabase
          .from('arena_scores')
          .select('player_id, player_name')
          .eq('school_id', schoolId)
          .order('updated_at', { ascending: false })
          .limit(300)

        if (recentScores && isNameTakenByOther(nextName, curId, recentScores.map(r => ({
          playerId: String(r.player_id ?? ''),
          name: String(r.player_name ?? ''),
        })))) {
          const msg = 'Ez a név már szerepel a toplistán másik játékosnál! Válassz másikat.'
          setSaveError(msg)
          return { ok: false, code: 'pin_required', error: msg }
        }
      }

      writeStoredProfile(nextName, true)
      setName(nextName)
      setHasPin(true)
      broadcastIdentityRefresh()
      return { ok: true, name: nextName, playerId: curId }
    } catch {
      const msg = 'Hálózati hiba történt mentés közben.'
      setSaveError(msg)
      return { ok: false, code: 'network', error: msg }
    } finally {
      setSaving(false)
    }
  }, [schoolId, validation.valid, hasPin, adminStatus.requires2fa])

  const loginWithPin = useCallback(async (rawName: string, rawPin: string): Promise<SaveProfileResult> => {
    const res = validatePlayerName(rawName, true)
    if (!res.valid || !res.cleanName) {
      const msg = res.error ?? 'Add meg az osztályod és neved!'
      setSaveError(msg)
      return { ok: false, code: 'invalid_name', error: msg }
    }
    const cleanPin = sanitizePinInput(rawPin, 6)
    if (!isValidPin(cleanPin, '4or6')) {
      const msg = 'Írd be a 4 (vagy stábtagként 6) számjegyű PIN-kódodat!'
      setSaveError(msg)
      return { ok: false, code: 'pin_invalid', error: msg }
    }
    if (!schoolId) {
      const msg = 'A többgépes belépéshez élő szerverkapcsolat szükséges.'
      setSaveError(msg)
      return { ok: false, code: 'network', error: msg }
    }

    setSaving(true)
    setSaveError('')
    try {
      const { data, error } = await supabase.rpc('login_player_profile', {
        p_school: schoolId,
        p_name: res.cleanName,
        p_pin: cleanPin,
      })

      if (error || !data || typeof data !== 'object') {
        const msg = 'A PIN-es belépés jelenleg nem elérhető.'
        setSaveError(msg)
        return { ok: false, code: 'network', error: msg }
      }

      const payload = data as {
        ok?: boolean
        error?: string
        player_id?: string
        name?: string
        attempts_left?: number
        retry_sec?: number
        session_token?: string
      } & RemoteAccountPayload

      if (payload.ok === false) {
        if (payload.error === 'twofa_required') {
          const startRes = await startProfileLogin2fa(schoolId, payload.name || res.cleanName, cleanPin)
          if (!startRes.ok) {
            const msg = startRes.error || 'Nem sikerült elindítani a 2FA belépést.'
            setSaveError(msg)
            return {
              ok: false,
              code: startRes.rawError === 'wrong_pin' ? 'wrong_pin' : startRes.rawError === 'locked' ? 'locked' : undefined,
              error: msg,
            }
          }
          return {
            ok: false,
            code: 'twofa_challenge',
            existingName: startRes.playerName || payload.name || res.cleanName,
            challengeId: startRes.challengeId,
            maskedEmail: startRes.maskedEmail,
            needsPinUpgrade: startRes.needsPinUpgrade,
          }
        }
        if (payload.error === 'not_found') {
          const msg = 'Még nincs ilyen névvel regisztrált profil — válaszd az új név létrehozását!'
          setSaveError(msg)
          return { ok: false, code: 'not_found', error: msg }
        }
        if (payload.error === 'no_pin') {
          const msg = (payload as any).requires_2fa
            ? 'Ehhez a stáb/tesztelő profilhoz nullázták a PIN-t — válaszd a Mentés nézetet, adj meg egy új 6 jegyű PIN-t, és erősítsd meg e-mailes 2FA-val!'
            : 'Ehhez a névhez nullázták a PIN-t — válaszd a Mentés nézetet, és adj meg egy új 4 jegyű PIN-t!'
          setSaveError(msg)
          return { ok: false, code: 'no_pin', error: msg }
        }
        if (payload.error === 'locked') {
          const mins = Math.max(1, Math.ceil((payload.retry_sec ?? 300) / 60))
          const msg = `Túl sok hibás PIN! Próbáld újra kb. ${mins} perc múlva.`
          setSaveError(msg)
          return { ok: false, code: 'locked', error: msg }
        }
        if (payload.error === 'wrong_pin') {
          const left = payload.attempts_left ?? 1
          const msg = `Hibás PIN-kód! Még ${left} próbálkozásod maradt.`
          setSaveError(msg)
          return { ok: false, code: 'wrong_pin', error: msg }
        }
        const msg = 'Sikertelen belépés. Próbáld újra!'
        setSaveError(msg)
        return { ok: false, error: msg }
      }

      return applyAuthenticatedProfile(payload, res.cleanName, true)
    } catch {
      const msg = 'Hálózati hiba történt belépés közben.'
      setSaveError(msg)
      return { ok: false, code: 'network', error: msg }
    } finally {
      setSaving(false)
    }
  }, [schoolId, applyAuthenticatedProfile])

  const complete2faLogin = useCallback(async (
    challengeId: string,
    rawCode: string,
    newPin?: string
  ): Promise<SaveProfileResult> => {
    const cleanCode = sanitizePinInput(rawCode, 6)
    if (!isValidPin(cleanCode, 6)) {
      const msg = 'Írd be az e-mailben kapott 6 jegyű biztonsági kódot!'
      setSaveError(msg)
      return { ok: false, error: msg }
    }
    const cleanNewPin = newPin ? sanitizePinInput(newPin, 6) : undefined
    if (cleanNewPin !== undefined && !isValidPin(cleanNewPin, 6)) {
      const msg = 'Az új PIN-kódnak pontosan 6 számjegyből kell állnia!'
      setSaveError(msg)
      return { ok: false, code: 'pin_must_be_6', error: msg }
    }

    setSaving(true)
    setSaveError('')
    try {
      const payload = await verifyProfile2fa(challengeId, cleanCode, cleanNewPin)
      if (!payload) {
        const msg = 'Hálózati hiba a 2FA ellenőrzésekor.'
        setSaveError(msg)
        return { ok: false, code: 'network', error: msg }
      }
      if (payload.ok !== true) {
        const msg = translate2faError(payload.error, payload)
        setSaveError(msg)
        return {
          ok: false,
          code: payload.error === 'pin_must_be_6' ? 'pin_must_be_6' : payload.error === 'locked' ? 'locked' : undefined,
          error: msg,
        }
      }
      return applyAuthenticatedProfile(payload as any, '', true)
    } catch {
      const msg = 'Hálózati hiba a 2FA ellenőrzésekor.'
      setSaveError(msg)
      return { ok: false, code: 'network', error: msg }
    } finally {
      setSaving(false)
    }
  }, [applyAuthenticatedProfile])

  const requestPinReset = useCallback(async (rawName: string, note = ''): Promise<PinResetRequestResult> => {
    const res = validatePlayerName(rawName, true)
    if (!res.valid || !res.cleanName) {
      const msg = res.error ?? 'Add meg vagy válaszd ki a neved!'
      setSaveError(msg)
      return { ok: false, code: 'not_found', error: msg }
    }
    if (!schoolId) {
      const msg = 'A jelzés küldéséhez élő szerverkapcsolat szükséges.'
      setSaveError(msg)
      return { ok: false, code: 'network', error: msg }
    }

    const nKey = normalizePlayerNameKey(res.cleanName)
    const cdKey = `sulibell-pin-reset-ts-${nKey}`
    try {
      const lastTs = Number(localStorage.getItem(cdKey) || '0')
      if (lastTs > 0 && Date.now() - lastTs < 60_000) {
        const msg = 'Nemrég már küldtél jelzést ehhez a névhez, várj egy picit!'
        setSaveError(msg)
        return { ok: false, code: 'cooldown', error: msg }
      }
    } catch { /* ignore */ }

    setSaving(true)
    setSaveError('')
    try {
      const { data, error } = await supabase.rpc('request_pin_reset', {
        p_school: schoolId,
        p_name: res.cleanName,
        p_note: note.trim().slice(0, 140),
      })

      if (error || !data || typeof data !== 'object') {
        const msg = 'Nem sikerült elküldeni a jelzést az adminnak. Próbáld meg újra!'
        setSaveError(msg)
        return { ok: false, code: 'network', error: msg }
      }

      const payload = data as {
        ok?: boolean
        error?: string
        already_pending?: boolean
        name?: string
      }

      if (payload.ok === false) {
        if (payload.error === 'already_reset') {
          const msg = 'Ennek a profilnak már nullázva van a PIN-kódja! Lépj vissza és adj meg egy új 4 jegyű PIN-t.'
          setSaveError(msg)
          return { ok: false, code: 'already_reset', name: payload.name || res.cleanName, error: msg }
        }
        const msg = 'Nem található ilyen nevű mentett profil. Válaszd ki a pontos neved a listából!'
        setSaveError(msg)
        return { ok: false, code: 'not_found', error: msg }
      }

      try {
        localStorage.setItem(cdKey, String(Date.now()))
      } catch { /* ignore */ }

      return {
        ok: true,
        alreadyPending: Boolean(payload.already_pending),
        name: String(payload.name || res.cleanName),
      }
    } catch {
      const msg = 'Hálózati hiba történt a jelzés küldésekor.'
      setSaveError(msg)
      return { ok: false, code: 'network', error: msg }
    } finally {
      setSaving(false)
    }
  }, [schoolId])

  const logout = useCallback(() => {
    const oldId = voterId()
    syncedKeys.clear()
    void logoutAccountSession(schoolId, oldId)
    const freshId = resetVoterId()
    setPlayerId(freshId)
    setName('')
    setHasPin(false)
    setHasSession(false)
    setSaveError('')
    writeStoredProfile('', false)
    broadcastIdentityRefresh()
  }, [schoolId])

  return {
    name,
    cleanName,
    valid: validation.valid,
    hasPin,
    hasSession: Boolean(hasSession && validation.valid && hasPin),
    roles: adminStatus.roles,
    hasStaffAccess: adminStatus.hasStaffAccess,
    isAdmin: adminStatus.isAdmin,
    isAllUnlocked: adminStatus.isAllUnlocked,
    isDj: adminStatus.isDj,
    canTestLab: adminStatus.canTestLab,
    requires2fa: adminStatus.requires2fa,
    pinDigits: adminStatus.pinDigits,
    needsPinUpgrade: Boolean(hasSession && adminStatus.requires2fa && adminStatus.pinDigits < 6),
    validationError: validation.error,
    playerId,
    saving,
    saveError,
    clearSaveError,
    saveName,
    loginWithPin,
    complete2faLogin,
    requestPinReset,
    logout,
  }
}
