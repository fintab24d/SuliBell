import { supabase } from './supabase'

export interface TwoFaStartResult {
  ok: boolean
  challengeId?: string
  maskedEmail?: string
  playerName?: string
  needsPinUpgrade?: boolean
  error?: string
  rawError?: string
  attemptsLeft?: number
  retrySec?: number
}

export interface AdminVerifyResult {
  ok: boolean
  accessToken?: string
  refreshToken?: string
  error?: string
  rawError?: string
}

export function translate2faError(
  code?: string,
  extra?: { attempts_left?: number; retry_sec?: number }
): string {
  switch (code) {
    case 'wrong_pin': {
      const left = extra?.attempts_left ?? 1
      return `Hibás PIN-kód! Még ${left} próbálkozásod maradt.`
    }
    case 'wrong_code': {
      const left = extra?.attempts_left ?? 1
      return `Hibás 6 jegyű ellenőrző kód! Még ${left} próbálkozásod maradt.`
    }
    case 'expired':
      return 'A 2FA ellenőrző kód lejárt (10 perc). Kérj egy újat!'
    case 'locked': {
      const mins = Math.max(1, Math.ceil((extra?.retry_sec ?? 300) / 60))
      return `Túl sok hibás próbálkozás! Próbáld újra kb. ${mins} perc múlva.`
    }
    case 'cooldown': {
      const sec = extra?.retry_sec ?? 20
      return `Nemrég már küldtünk kódot — várj még ${sec} másodpercet!`
    }
    case 'missing_2fa_email':
      return 'Ehhez a stáb / tesztelő fiókhoz még nincs beállítva 2FA e-mail cím az /admin felületen!'
    case 'smtp_not_configured':
      return 'A 2FA e-mail küldő kulcs (RESEND_API_KEY) még nincs beállítva a Supabase Edge Function Secrets-ben.'
    case 'resend_domain_not_verified':
      return 'A sulibell.com domain még nincs hitelesítve a Resend fiókodban (DNS rekordok szükségesek a noreply@sulibell.com küldéshez).'
    case 'email_send_failed':
      return 'Nem sikerült elküldeni a 2FA e-mailt. Ellenőrizd a RESEND_API_KEY és a sulibell.com domain beállításait!'
    case 'pin_must_be_6':
      return 'Admin, Moderátor, Tesztelő és Tulajdonos ranghoz pontosan 6 számjegyű PIN-kód kötelező!'
    case 'invalid_credentials':
      return 'Hibás e-mail cím vagy jelszó.'
    case 'not_admin':
      return 'Ehhez az e-mail címhez nem tartozik adminisztrátori jogosultság.'
    case 'not_found':
      return 'Nem található ilyen nevű mentett profil.'
    case 'no_pin':
      return 'Ehhez a profilhoz nullázták a PIN-t — válaszd a Mentés nézetet, és állíts be egy új 6 jegyű PIN-t!'
    case 'invalid_challenge':
      return 'Érvénytelen vagy már felhasznált ellenőrzési folyamat — kezdd újra a belépést!'
    default:
      return 'Hiba történt a kétlépcsős hitelesítés (2FA) közben. Próbáld újra!'
  }
}

async function invokeAuth2fa<T = Record<string, any>>(body: Record<string, unknown>): Promise<{ data: T | null; errorMsg?: string }> {
  if (!supabase) return { data: null, errorMsg: 'Hálózati hiba' }
  const { data, error } = await supabase.functions.invoke('auth-2fa', { body })
  if (error) {
    return { data: null, errorMsg: error.message }
  }
  if (!data || typeof data !== 'object') {
    return { data: null, errorMsg: 'Érvénytelen válasz a 2FA szervertől.' }
  }
  return { data: data as T }
}

export async function startProfileLogin2fa(
  schoolId: string,
  name: string,
  pin: string
): Promise<TwoFaStartResult> {
  const { data, errorMsg } = await invokeAuth2fa({
    action: 'profile_login_start',
    school_id: schoolId,
    name,
    pin,
  })
  if (!data) return { ok: false, error: errorMsg || 'Hálózati hiba a 2FA indításakor.' }
  if (data.ok !== true) {
    return {
      ok: false,
      rawError: String(data.error ?? ''),
      attemptsLeft: typeof data.attempts_left === 'number' ? data.attempts_left : undefined,
      retrySec: typeof data.retry_sec === 'number' ? data.retry_sec : undefined,
      error: translate2faError(data.error, data),
    }
  }
  return {
    ok: true,
    challengeId: String(data.challenge_id ?? ''),
    maskedEmail: String(data.masked_email ?? '***'),
    playerName: String(data.player_name ?? name),
    needsPinUpgrade: Boolean(data.needs_pin_upgrade),
  }
}

export async function startProfileAdopt2fa(
  schoolId: string,
  name: string,
  newPin: string
): Promise<TwoFaStartResult> {
  const { data, errorMsg } = await invokeAuth2fa({
    action: 'profile_adopt_start',
    school_id: schoolId,
    name,
    pin: newPin,
  })
  if (!data) return { ok: false, error: errorMsg || 'Hálózati hiba a 2FA indításakor.' }
  if (data.ok !== true) {
    return {
      ok: false,
      rawError: String(data.error ?? ''),
      retrySec: typeof data.retry_sec === 'number' ? data.retry_sec : undefined,
      error: translate2faError(data.error, data),
    }
  }
  return {
    ok: true,
    challengeId: String(data.challenge_id ?? ''),
    maskedEmail: String(data.masked_email ?? '***'),
    playerName: String(data.player_name ?? name),
    needsPinUpgrade: true,
  }
}

export async function verifyProfile2fa(
  challengeId: string,
  code: string,
  newPin?: string
): Promise<Record<string, any> | null> {
  const { data } = await invokeAuth2fa({
    action: 'profile_verify',
    challenge_id: challengeId,
    code,
    ...(newPin ? { new_pin: newPin } : {}),
  })
  return data
}

export async function startAdminLogin2fa(
  email: string,
  password: string
): Promise<TwoFaStartResult> {
  const { data, errorMsg } = await invokeAuth2fa({
    action: 'admin_login_start',
    email,
    password,
  })
  if (!data) return { ok: false, error: errorMsg || 'Hálózati hiba az Admin 2FA indításakor.' }
  if (data.ok !== true) {
    return {
      ok: false,
      rawError: String(data.error ?? ''),
      retrySec: typeof data.retry_sec === 'number' ? data.retry_sec : undefined,
      error: translate2faError(data.error, data),
    }
  }
  return {
    ok: true,
    challengeId: String(data.challenge_id ?? ''),
    maskedEmail: String(data.masked_email ?? '***'),
  }
}

export async function startAdminSession2fa(): Promise<TwoFaStartResult> {
  const { data, errorMsg } = await invokeAuth2fa({
    action: 'admin_session_start',
  })
  if (!data) return { ok: false, error: errorMsg || 'Hálózati hiba az Admin 2FA indításakor.' }
  if (data.ok !== true) {
    return {
      ok: false,
      rawError: String(data.error ?? ''),
      retrySec: typeof data.retry_sec === 'number' ? data.retry_sec : undefined,
      error: translate2faError(data.error, data),
    }
  }
  return {
    ok: true,
    challengeId: String(data.challenge_id ?? ''),
    maskedEmail: String(data.masked_email ?? '***'),
  }
}

export async function verifyAdmin2fa(
  challengeId: string,
  code: string
): Promise<AdminVerifyResult> {
  const { data, errorMsg } = await invokeAuth2fa({
    action: 'admin_verify',
    challenge_id: challengeId,
    code,
  })
  if (!data) return { ok: false, error: errorMsg || 'Hálózati hiba a 2FA ellenőrzésekor.' }
  if (data.ok !== true) {
    return {
      ok: false,
      rawError: String(data.error ?? ''),
      error: translate2faError(data.error, data),
    }
  }
  return {
    ok: true,
    accessToken: data.access_token ? String(data.access_token) : undefined,
    refreshToken: data.refresh_token ? String(data.refresh_token) : undefined,
  }
}

export async function resend2faCode(challengeId: string): Promise<TwoFaStartResult> {
  const { data, errorMsg } = await invokeAuth2fa({
    action: 'resend',
    challenge_id: challengeId,
  })
  if (!data) return { ok: false, error: errorMsg || 'Hálózati hiba az újraküldéskor.' }
  if (data.ok !== true) {
    return {
      ok: false,
      rawError: String(data.error ?? ''),
      retrySec: typeof data.retry_sec === 'number' ? data.retry_sec : undefined,
      error: translate2faError(data.error, data),
    }
  }
  return {
    ok: true,
    maskedEmail: String(data.masked_email ?? '***'),
  }
}
