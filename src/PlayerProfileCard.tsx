import { memo, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { IconEye, IconEyeOff, IconKey, IconLogOut, IconPencil, IconSave, IconShield, IconSwords, IconUser } from './components/Icons'
import { rankProfileSuggestions, sanitizePinInput } from './lib/playerProfile'
import { ACCOUNT_SYNC_EVENT, openQuickAdminModal } from './lib/accountSync'
import { resend2faCode } from './lib/twoFactorClient'
import { supabase } from './lib/supabase'
import { RoleBadges } from './lib/usePlayerDirectory'
import { FOCUS_PROFILE_EVENT, usePlayerProfile } from './lib/usePlayerProfile'
import { loadVipStatus, type VipStatus } from './lib/vip'

interface PlayerProfileCardProps {
  schoolId?: string
  compact?: boolean
  modal?: boolean
  onSaved?: () => void
}

type CardMode = 'view' | 'edit' | 'login' | 'forgot' | '2fa'

const knownNamesCache = new Map<string, { names: string[]; at: number }>()
const KNOWN_NAMES_TTL_MS = 30_000

export const PlayerProfileCard = memo(function PlayerProfileCard({ schoolId, compact = false, modal = false, onSaved }: PlayerProfileCardProps) {
  const { cleanName, valid, hasPin, hasSession, roles, hasStaffAccess, isAdmin, isAllUnlocked, canTestLab, requires2fa, needsPinUpgrade, saving, saveError, clearSaveError, saveName, loginWithPin, complete2faLogin, requestPinReset, logout } = usePlayerProfile(schoolId)
  const [vipStatus, setVipStatus] = useState<VipStatus>(() => loadVipStatus())
  useEffect(() => {
    const syncVip = () => setVipStatus(loadVipStatus())
    window.addEventListener('sulibell:vip-change', syncVip)
    window.addEventListener(ACCOUNT_SYNC_EVENT, syncVip)
    return () => {
      window.removeEventListener('sulibell:vip-change', syncVip)
      window.removeEventListener(ACCOUNT_SYNC_EVENT, syncVip)
    }
  }, [])
  const [mode, setMode] = useState<CardMode>(() => (!valid || !hasPin || modal ? 'edit' : 'view'))
  const [draft, setDraft] = useState(cleanName)
  const [pin, setPin] = useState('')
  const [forgotNote, setForgotNote] = useState('')
  const [forgotDone, setForgotDone] = useState<{ text: string; name: string } | null>(null)
  const [forgotCanResetNow, setForgotCanResetNow] = useState(false)
  const [showPin, setShowPin] = useState(false)
  const [loginHint, setLoginHint] = useState('')
  const [adopt6Required, setAdopt6Required] = useState(false)
  const [twofa, setTwofa] = useState<{
    challengeId: string
    maskedEmail: string
    needsPinUpgrade: boolean
    pendingAdoptPin: string
    targetName: string
  } | null>(null)
  const [otpCode, setOtpCode] = useState('')
  const [upgradePin, setUpgradePin] = useState('')
  const [twofaMsg, setTwofaMsg] = useState('')
  const [resendCooldown, setResendCooldown] = useState(0)
  const otpInputRef = useRef<HTMLInputElement>(null)
  const [knownNames, setKnownNames] = useState<string[]>(() => (schoolId ? knownNamesCache.get(schoolId)?.names ?? [] : []))
  const [showSuggest, setShowSuggest] = useState(false)
  const [activeSuggest, setActiveSuggest] = useState(0)
  const [pulse, setPulse] = useState(false)
  const cardRef = useRef<HTMLElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const pinInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if ((mode !== 'login' && mode !== 'forgot') || !schoolId) return
    const hit = knownNamesCache.get(schoolId)
    if (hit && Date.now() - hit.at < KNOWN_NAMES_TTL_MS) {
      setKnownNames(hit.names)
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const { data, error } = await supabase
          .from('player_profiles')
          .select('player_name')
          .eq('school_id', schoolId)
          .order('updated_at', { ascending: false })
          .limit(200)
        if (!cancelled && !error && Array.isArray(data)) {
          const names = data.map((r: any) => String(r.player_name ?? '').trim()).filter(Boolean)
          knownNamesCache.set(schoolId, { names, at: Date.now() })
          setKnownNames(names)
        }
      } catch { /* ignore */ }
    })()
    return () => { cancelled = true }
  }, [mode, schoolId])

  const suggestions = useMemo(
    () => (mode === 'login' || mode === 'forgot' ? rankProfileSuggestions(draft, knownNames, 5) : []),
    [mode, draft, knownNames],
  )

  useEffect(() => {
    setActiveSuggest(0)
  }, [draft, mode])

  const pickSuggestion = (picked: string) => {
    setDraft(picked)
    setShowSuggest(false)
    if (saveError) clearSaveError()
    if (mode === 'login') {
      window.setTimeout(() => pinInputRef.current?.focus(), 20)
    }
  }

  useEffect(() => {
    if (!valid && mode === 'view') {
      setMode('edit')
    }
  }, [valid, mode])

  useEffect(() => {
    if (resendCooldown <= 0) return
    const t = window.setTimeout(() => setResendCooldown(c => Math.max(0, c - 1)), 1000)
    return () => window.clearTimeout(t)
  }, [resendCooldown])

  useEffect(() => {
    if (mode === 'view') {
      setDraft(cleanName)
      setPin('')
      setLoginHint('')
      setAdopt6Required(false)
      setTwofa(null)
      setOtpCode('')
      setUpgradePin('')
      setTwofaMsg('')
    }
  }, [cleanName, mode])

  useEffect(() => {
    const onFocusRequest = (ev: Event) => {
      if (modal) return
      ev.preventDefault()
      setMode('edit')
      setDraft(cleanName)
      setPin('')
      setLoginHint('')
      clearSaveError()
      setPulse(true)
      cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      window.setTimeout(() => inputRef.current?.focus(), 140)
      window.setTimeout(() => setPulse(false), 1500)
    }
    window.addEventListener(FOCUS_PROFILE_EVENT, onFocusRequest)
    return () => window.removeEventListener(FOCUS_PROFILE_EVENT, onFocusRequest)
  }, [cleanName, clearSaveError, modal])

  const submitSave = async (e: FormEvent) => {
    e.preventDefault()
    const res = await saveName(draft, pin)
    if (res.ok) {
      setPin('')
      setLoginHint('')
      setAdopt6Required(false)
      setMode('view')
      onSaved?.()
      return
    }
    if (res.code === 'pin_required') {
      setDraft(res.existingName || draft)
      setPin('')
      setLoginHint(`A(z) ${res.existingName || draft} név már foglalt! Ha ez a te profilod, add meg a PIN-kódodat a belépéshez — ha más vagy, válassz másik nevet.`)
      setMode('login')
      window.setTimeout(() => pinInputRef.current?.focus(), 80)
      return
    }
    if (res.code === 'twofa_adopt_required' || res.code === 'pin_must_be_6') {
      if (res.existingName) setDraft(res.existingName)
      setAdopt6Required(true)
      setPin('')
      window.setTimeout(() => pinInputRef.current?.focus(), 80)
      return
    }
    if (res.code === 'twofa_challenge' && res.challengeId) {
      setTwofa({
        challengeId: res.challengeId,
        maskedEmail: res.maskedEmail || '***',
        needsPinUpgrade: Boolean(res.needsPinUpgrade),
        pendingAdoptPin: sanitizePinInput(pin, 6),
        targetName: res.existingName || draft,
      })
      setOtpCode('')
      setUpgradePin('')
      setTwofaMsg('')
      setResendCooldown(25)
      setMode('2fa')
      window.setTimeout(() => otpInputRef.current?.focus(), 80)
    }
  }

  const submitLogin = async (e: FormEvent) => {
    e.preventDefault()
    const res = await loginWithPin(draft, pin)
    if (res.ok) {
      setPin('')
      setLoginHint('')
      setMode('view')
      onSaved?.()
      return
    }
    if (res.code === 'twofa_challenge' && res.challengeId) {
      setTwofa({
        challengeId: res.challengeId,
        maskedEmail: res.maskedEmail || '***',
        needsPinUpgrade: Boolean(res.needsPinUpgrade),
        pendingAdoptPin: '',
        targetName: res.existingName || draft,
      })
      setOtpCode('')
      setUpgradePin('')
      setTwofaMsg('')
      setResendCooldown(25)
      setMode('2fa')
      window.setTimeout(() => otpInputRef.current?.focus(), 80)
    }
  }

  const submit2fa = async (e: FormEvent) => {
    e.preventDefault()
    if (!twofa) return
    setTwofaMsg('')
    const newPin = twofa.pendingAdoptPin || (twofa.needsPinUpgrade ? upgradePin : undefined)
    const res = await complete2faLogin(twofa.challengeId, otpCode, newPin)
    if (res.ok) {
      setPin('')
      setOtpCode('')
      setUpgradePin('')
      setTwofa(null)
      setLoginHint('')
      setAdopt6Required(false)
      setMode('view')
      onSaved?.()
    }
  }

  const handleResend2fa = async () => {
    if (!twofa || resendCooldown > 0) return
    setTwofaMsg('')
    clearSaveError()
    const res = await resend2faCode(twofa.challengeId)
    if (res.ok) {
      setResendCooldown(25)
      setTwofaMsg(`📧 Új 6 jegyű kód elküldve ide: ${res.maskedEmail || twofa.maskedEmail}`)
    } else {
      setTwofaMsg(`⚠️ ${res.error || 'Nem sikerült újraküldeni a kódot.'}`)
    }
  }

  const submitForgotPin = async (e: FormEvent) => {
    e.preventDefault()
    setForgotDone(null)
    setForgotCanResetNow(false)
    const res = await requestPinReset(draft, forgotNote)
    if (res.ok) {
      const targetName = res.name || draft.trim()
      setForgotNote('')
      setForgotDone({
        name: targetName,
        text: res.alreadyPending
          ? `⏳ Ehhez a profilhoz (${targetName}) már van függőben lévő PIN-nullázási kérelem — az admin hamarosan intézi!`
          : `✅ Jelzés elküldve az adminnak (${targetName})! Amint nullázza a PIN-kódod, új 4 jegyű PIN-nel vissza tudsz lépni.`,
      })
      return
    }
    if (res.code === 'already_reset') {
      setForgotCanResetNow(true)
    }
  }

  const pinRequired = !valid || !hasPin

  return (
    <section
      ref={cardRef}
      className={`panel profile-card${compact ? ' compact' : ''}${pulse ? ' profile-pulse' : ''}${pinRequired ? ' missing' : ''}`}
      aria-label="Központi játékosprofil"
    >
      <div className="panel-h">
        <h2><IconUser size={16} /> Játékosprofil</h2>
        <span className={`badge ${valid && hasPin ? 'ok' : 'warn'}`}>
          {valid && hasPin ? (hasSession ? 'PIN + Felhő' : 'PIN védve') : valid ? 'PIN hiányzik' : 'Nincs név'}
        </span>
      </div>

      {valid && hasPin && mode === 'view' ? (
        <div className="profile-saved">
          <div className="profile-identity">
            <span className="profile-avatar" aria-hidden="true">🪪</span>
            <div className="profile-meta">
              <strong className="profile-name">
                {cleanName}
                <RoleBadges roles={roles} />
                {vipStatus.active && (
                  <span className="profile-vip-pill">
                    {vipStatus.tier === 'top' ? '⭐ Top VIP' : '💎 VIP'}
                  </span>
                )}
                {isAllUnlocked && (
                  <span className="profile-god-pill" title="Fejlesztő / Tesztelő rang: minden prémium, VIP, bajnok és adventi extra feloldva">
                    🔓 Minden feloldva
                  </span>
                )}
                <span className={`profile-sync-pill${hasSession ? ' on' : ''}`}>
                  {hasSession ? '☁️ Szinkron aktív' : 'Helyi'}
                </span>
              </strong>
              <span className="profile-hint">
                {hasSession
                  ? 'A VIP rangod, saját órarended, adventi haladásod és rekordjaid is a PIN-eddel védett fiókodhoz vannak kötve.'
                  : 'Minden játékban és a zenekérésnél ez jelenik meg. Erősítsd meg egyszer a PIN-edet a felhő-szinkronhoz!'}
              </span>
            </div>
          </div>
          <div className="profile-actions">
            {hasStaffAccess && (
              <button
                type="button"
                className="profile-admin-btn"
                onClick={() => {
                  if (modal) onSaved?.()
                  openQuickAdminModal()
                }}
              >
                {isAdmin ? <><IconShield size={14} /> Admin menü</> : <><IconSwords size={14} /> Moderátor menü</>}
              </button>
            )}
            {canTestLab && (
              <a
                className="profile-testlab-btn"
                href="/teszteles"
                onClick={() => { if (modal) onSaved?.() }}
              >
                🧪 Tesztelő Labor
              </a>
            )}
            {!hasSession && (
              <button
                type="button"
                className="profile-chip-cta"
                onClick={() => {
                  setDraft(cleanName)
                  setPin('')
                  setLoginHint('Add meg a 4 jegyű PIN-kódodat, hogy a VIP státuszod és az órarended is összekapcsolódjon minden eszközöddel!')
                  clearSaveError()
                  setMode('login')
                  window.setTimeout(() => pinInputRef.current?.focus(), 60)
                }}
              >
                ☁️ Szinkron bekapcsolása
              </button>
            )}
            {needsPinUpgrade && (
              <button
                type="button"
                className="profile-chip-cta"
                onClick={() => {
                  setDraft(cleanName)
                  setPin('')
                  setLoginHint('')
                  clearSaveError()
                  setMode('edit')
                  window.setTimeout(() => pinInputRef.current?.focus(), 60)
                }}
              >
                🔐 Válts 6 jegyű PIN-re!
              </button>
            )}
            <button
              type="button"
              className="profile-edit-btn"
              onClick={() => {
                setDraft(cleanName)
                setPin('')
                setLoginHint('')
                clearSaveError()
                setMode('edit')
                window.setTimeout(() => inputRef.current?.focus(), 60)
              }}
            >
              <IconPencil size={14} /> Módosítás
            </button>
            <button
              type="button"
              className="profile-logout-btn"
              title="Kilépés ebből a böngészőből (pl. közös iskolai gépen)"
              onClick={() => {
                logout()
                setDraft('')
                setPin('')
                setLoginHint('')
                setMode('edit')
              }}
            >
              <IconLogOut size={14} /> Kilépés
            </button>
          </div>
        </div>
      ) : mode === '2fa' && twofa ? (
        <form className="profile-form" onSubmit={submit2fa}>
          <p className="profile-login-banner">
            📧 Kétlépcsős hitelesítés (2FA): 6 jegyű biztonsági kódot küldtünk a(z) <b>{twofa.maskedEmail}</b> címre ({twofa.targetName}).
          </p>
          {twofa.needsPinUpgrade && !twofa.pendingAdoptPin && (
            <p className="profile-desc" style={{ marginTop: 0 }}>
              🔐 Stáb / Tesztelő profilodhoz mostantól <b>6 számjegyű PIN-kód</b> szükséges — add meg alább az új 6 jegyű PIN-edet is!
            </p>
          )}
          <div className="profile-row">
            <input
              ref={otpInputRef}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="6 jegyű email kód *"
              maxLength={6}
              value={otpCode}
              onChange={e => {
                setOtpCode(sanitizePinInput(e.target.value, 6))
                if (saveError) clearSaveError()
                if (twofaMsg) setTwofaMsg('')
              }}
              disabled={saving}
              aria-label="6 jegyű e-mailes 2FA kód"
            />
            {twofa.needsPinUpgrade && !twofa.pendingAdoptPin && (
              <div className="profile-pin-wrap">
                <input
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  autoComplete="new-password"
                  placeholder="Új 6 jegyű PIN *"
                  maxLength={6}
                  value={upgradePin}
                  onChange={e => {
                    setUpgradePin(sanitizePinInput(e.target.value, 6))
                    if (saveError) clearSaveError()
                  }}
                  disabled={saving}
                  aria-label="Új 6 számjegyű PIN-kód"
                />
                <button
                  type="button"
                  className="profile-pin-toggle"
                  onClick={() => setShowPin(v => !v)}
                  tabIndex={-1}
                  title={showPin ? 'PIN elrejtése' : 'PIN mutatása'}
                  aria-label={showPin ? 'PIN elrejtése' : 'PIN mutatása'}
                >
                  {showPin ? <IconEyeOff size={15} /> : <IconEye size={15} />}
                </button>
              </div>
            )}
            <button
              type="submit"
              className="cta"
              disabled={
                saving ||
                otpCode.length !== 6 ||
                (twofa.needsPinUpgrade && !twofa.pendingAdoptPin && upgradePin.length !== 6)
              }
            >
              {saving ? '⏳…' : '✅ Ellenőrzés & Belépés'}
            </button>
            <button
              type="button"
              className="profile-cancel-btn"
              onClick={() => {
                clearSaveError()
                setTwofa(null)
                setOtpCode('')
                setUpgradePin('')
                setTwofaMsg('')
                setMode('login')
              }}
              disabled={saving}
            >
              ← Vissza
            </button>
          </div>
          <div className="profile-sub-links">
            <button
              type="button"
              className="profile-link-btn"
              disabled={saving || resendCooldown > 0}
              onClick={() => void handleResend2fa()}
            >
              {resendCooldown > 0 ? `🔄 Újraküldés (${resendCooldown} mp)` : '🔄 2FA kód újraküldése'}
            </button>
          </div>
          {twofaMsg && <p className="profile-ok" role="status">{twofaMsg}</p>}
          {saveError && <p className="profile-err" role="alert">{saveError}</p>}
        </form>
      ) : mode === 'login' ? (
        <form className="profile-form" onSubmit={submitLogin}>
          {loginHint ? (
            <p className="profile-login-banner">🔑 {loginHint}</p>
          ) : (
            <p className="profile-desc">
              Írd be a meglévő neved és a PIN-kódodat (diákoknak 4, stáb/tesztelőknek 6 számjegy + e-mailes 2FA)!
            </p>
          )}
          <div className="profile-row">
            <div className="profile-name-ac">
              <input
                ref={inputRef}
                type="text"
                placeholder="Osztály + név (pl. 10.A Dani) *"
                maxLength={24}
                autoComplete="off"
                role="combobox"
                aria-expanded={showSuggest && suggestions.length > 0}
                aria-autocomplete="list"
                value={draft}
                onFocus={() => setShowSuggest(true)}
                onBlur={() => window.setTimeout(() => setShowSuggest(false), 140)}
                onChange={e => {
                  setDraft(e.target.value)
                  setShowSuggest(true)
                  if (saveError) clearSaveError()
                }}
                onKeyDown={e => {
                  if (!showSuggest || suggestions.length === 0) return
                  if (e.key === 'ArrowDown') {
                    e.preventDefault()
                    setActiveSuggest(i => (i + 1) % suggestions.length)
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault()
                    setActiveSuggest(i => (i - 1 + suggestions.length) % suggestions.length)
                  } else if (e.key === 'Enter') {
                    e.preventDefault()
                    pickSuggestion(suggestions[activeSuggest] ?? suggestions[0])
                  } else if (e.key === 'Escape') {
                    setShowSuggest(false)
                  }
                }}
                disabled={saving}
              />
              {showSuggest && suggestions.length > 0 && (
                <ul className="profile-suggest-menu" role="listbox" aria-label="Meglévő játékosnevek">
                  {suggestions.map((sug, idx) => (
                    <li
                      key={sug}
                      role="option"
                      aria-selected={idx === activeSuggest}
                      className={`profile-suggest-item${idx === activeSuggest ? ' active' : ''}`}
                      onMouseDown={e => {
                        e.preventDefault()
                        pickSuggestion(sug)
                      }}
                    >
                      <span>👤 {sug}</span>
                      <small>Kattints a kiválasztáshoz</small>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="profile-pin-wrap">
              <input
                ref={pinInputRef}
                type={showPin ? 'text' : 'password'}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="PIN (4 vagy 6 jegy) *"
                maxLength={6}
                value={pin}
                onChange={e => {
                  setPin(sanitizePinInput(e.target.value, 6))
                  if (saveError) clearSaveError()
                }}
                disabled={saving}
                aria-label="4 vagy 6 jegyű PIN-kód"
              />
              <button
                type="button"
                className="profile-pin-toggle"
                onClick={() => setShowPin(v => !v)}
                tabIndex={-1}
                title={showPin ? 'PIN elrejtése' : 'PIN mutatása'}
                aria-label={showPin ? 'PIN elrejtése' : 'PIN mutatása'}
              >
                {showPin ? <IconEyeOff size={15} /> : <IconEye size={15} />}
              </button>
            </div>
            <button type="submit" className="cta" disabled={saving || !draft.trim() || (pin.length !== 4 && pin.length !== 6)}>
              {saving ? '⏳…' : '🔓 Belépés'}
            </button>
            <button
              type="button"
              className="profile-cancel-btn"
              onClick={() => {
                clearSaveError()
                setLoginHint('')
                setPin('')
                setMode(valid && hasPin && !modal ? 'view' : 'edit')
              }}
              disabled={saving}
            >
              ← Vissza
            </button>
          </div>
          <div className="profile-sub-links">
            <button
              type="button"
              className="profile-link-btn profile-forgot-btn"
              onClick={() => {
                clearSaveError()
                setForgotDone(null)
                setForgotCanResetNow(false)
                setMode('forgot')
                window.setTimeout(() => inputRef.current?.focus(), 60)
              }}
              disabled={saving}
            >
              🆘 Elfelejtettem a PIN-kódot → Jelzés az adminnak
            </button>
          </div>
          {saveError && <p className="profile-err" role="alert">{saveError}</p>}
        </form>
      ) : mode === 'forgot' ? (
        <form className="profile-form" onSubmit={submitForgotPin}>
          <p className="profile-desc">
            Válaszd ki vagy írd be a neved, és jelezd az adminnak, hogy nullázza a PIN-kódod. Amint elfogadja, ugyanazzal a névvel új 4 jegyű PIN-t állíthatsz be!
          </p>
          <div className="profile-row">
            <div className="profile-name-ac">
              <input
                ref={inputRef}
                type="text"
                placeholder="Osztály + név (pl. 10.A Dani) *"
                maxLength={24}
                autoComplete="off"
                role="combobox"
                aria-expanded={showSuggest && suggestions.length > 0}
                aria-autocomplete="list"
                value={draft}
                onFocus={() => setShowSuggest(true)}
                onBlur={() => window.setTimeout(() => setShowSuggest(false), 140)}
                onChange={e => {
                  setDraft(e.target.value)
                  setShowSuggest(true)
                  setForgotDone(null)
                  setForgotCanResetNow(false)
                  if (saveError) clearSaveError()
                }}
                onKeyDown={e => {
                  if (!showSuggest || suggestions.length === 0) return
                  if (e.key === 'ArrowDown') {
                    e.preventDefault()
                    setActiveSuggest(i => (i + 1) % suggestions.length)
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault()
                    setActiveSuggest(i => (i - 1 + suggestions.length) % suggestions.length)
                  } else if (e.key === 'Enter') {
                    e.preventDefault()
                    pickSuggestion(suggestions[activeSuggest] ?? suggestions[0])
                  } else if (e.key === 'Escape') {
                    setShowSuggest(false)
                  }
                }}
                disabled={saving}
              />
              {showSuggest && suggestions.length > 0 && (
                <ul className="profile-suggest-menu" role="listbox" aria-label="Meglévő játékosnevek">
                  {suggestions.map((sug, idx) => (
                    <li
                      key={sug}
                      role="option"
                      aria-selected={idx === activeSuggest}
                      className={`profile-suggest-item${idx === activeSuggest ? ' active' : ''}`}
                      onMouseDown={e => {
                        e.preventDefault()
                        pickSuggestion(sug)
                      }}
                    >
                      <span>👤 {sug}</span>
                      <small>Kattints a kiválasztáshoz</small>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <input
              type="text"
              className="profile-note-input"
              placeholder="Megjegyzés az adminnak (opcionális, pl. osztály / miért kell)"
              maxLength={140}
              value={forgotNote}
              onChange={e => setForgotNote(e.target.value)}
              disabled={saving}
            />
            <button type="submit" className="cta" disabled={saving || !draft.trim()}>
              {saving ? '⏳ Küldés…' : '📨 Jelzés küldése az adminnak'}
            </button>
            <button
              type="button"
              className="profile-cancel-btn"
              onClick={() => {
                clearSaveError()
                setForgotDone(null)
                setForgotCanResetNow(false)
                setMode('login')
                window.setTimeout(() => pinInputRef.current?.focus(), 60)
              }}
              disabled={saving}
            >
              ← Vissza a belépéshez
            </button>
          </div>
          {forgotDone && (
            <p className="profile-ok" role="status">{forgotDone.text}</p>
          )}
          {saveError && (
            <div className="profile-err-wrap">
              <p className="profile-err" role="alert">⚠️ {saveError}</p>
              {forgotCanResetNow && (
                <button
                  type="button"
                  className="cta"
                  onClick={() => {
                    clearSaveError()
                    setForgotCanResetNow(false)
                    setPin('')
                    setMode('edit')
                    window.setTimeout(() => pinInputRef.current?.focus(), 60)
                  }}
                >
                  🔓 Új PIN beállítása most
                </button>
              )}
            </div>
          )}
        </form>
      ) : (() => {
        const force6 = requires2fa || adopt6Required
        const reqLen = force6 ? 6 : 4
        return (
        <form className="profile-form" onSubmit={submitSave}>
          <p className="profile-desc">
            {force6
              ? 'Admin, Fejlesztő, Moderátor, Tesztelő és Tulajdonos ranghoz pontosan 6 számjegyű PIN-kód szükséges.'
              : valid && hasPin
                ? 'Itt módosíthatod a neved vagy adhatsz meg új 4 jegyű PIN-kódot (hagyd üresen a PIN-t, ha marad a régi).'
                : 'Add meg egyszer az osztályod, neved és egy 4 jegyű PIN-kódot, így bármilyen másik gépen vagy telefonon vissza tudsz lépni.'}
          </p>
          <div className="profile-row">
            <input
              ref={inputRef}
              type="text"
              placeholder="Osztály + név (pl. 10.A Dani) *"
              maxLength={24}
              autoFocus={modal}
              value={draft}
              onChange={e => {
                setDraft(e.target.value)
                if (saveError) clearSaveError()
              }}
              disabled={saving}
            />
            <div className="profile-pin-wrap">
              <input
                ref={pinInputRef}
                type={showPin ? 'text' : 'password'}
                inputMode="numeric"
                autoComplete="new-password"
                placeholder={valid && hasPin && !force6 ? 'Új PIN (opc.)' : `${reqLen} jegyű PIN *`}
                maxLength={reqLen}
                value={pin}
                onChange={e => {
                  setPin(sanitizePinInput(e.target.value, reqLen))
                  if (saveError) clearSaveError()
                }}
                disabled={saving}
                aria-label={`${reqLen} jegyű PIN-kód`}
              />
              <button
                type="button"
                className="profile-pin-toggle"
                onClick={() => setShowPin(v => !v)}
                tabIndex={-1}
                title={showPin ? 'PIN elrejtése' : 'PIN mutatása'}
                aria-label={showPin ? 'PIN elrejtése' : 'PIN mutatása'}
              >
                {showPin ? <IconEyeOff size={15} /> : <IconEye size={15} />}
              </button>
            </div>
            <button
              type="submit"
              className="cta"
              disabled={saving || !draft.trim() || ((pinRequired || force6) && pin.length !== reqLen && !(valid && hasPin && !needsPinUpgrade && pin.length === 0))}
            >
              {saving ? 'Mentés…' : <><IconSave size={14} /> Mentés</>}
            </button>
            {valid && hasPin && !modal && (
              <button
                type="button"
                className="profile-cancel-btn"
                onClick={() => {
                  setDraft(cleanName)
                  setPin('')
                  clearSaveError()
                  setMode('view')
                }}
                disabled={saving}
              >
                Mégse
              </button>
            )}
          </div>
          {!valid && (
            <div className="profile-sub-links">
              <button
                type="button"
                className="profile-link-btn"
                onClick={() => {
                  clearSaveError()
                  setLoginHint('')
                  setPin('')
                  setMode('login')
                  window.setTimeout(() => inputRef.current?.focus(), 60)
                }}
              >
                <IconKey size={14} /> Már van profilom másik gépen — Belépés PIN-nel
              </button>
            </div>
          )}
          {saveError && <p className="profile-err" role="alert">{saveError}</p>}
        </form>
        )
      })()}
    </section>
  )
})
