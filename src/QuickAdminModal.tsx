import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  readSessionToken,
  readStaffToken,
  refreshAdminStatusNow,
  useAdminStatus,
  writeStaffToken,
} from './lib/accountSync'
import { sanitizePinInput } from './lib/playerProfile'
import { resend2faCode, startAdminLogin2fa, verifyAdmin2fa } from './lib/twoFactorClient'
import { supabase } from './lib/supabase'
import { usePlayerProfile } from './lib/usePlayerProfile'
import { useAdminBroadcaster } from './lib/useSchool'
import { voterId } from './lib/voter'

type QuickTab = 'music' | 'pins' | 'changes' | 'menu'

interface LinkedInfo {
  profileName: string
  hasLinkedAdmin: boolean
  email: string | null
  hasStaffPw: boolean
}

interface QuickOverview {
  day: string
  full: boolean
  perms: string[] | null
  pending_wishes: { song_id: string; title: string; requester: string; is_vip: boolean; created_at: string }[]
  today_wishes: { song_id: string; title: string; requester: string; is_vip: boolean; votes: number }[]
  pin_requests: { id: string; player_id: string; player_name: string; note: string; created_at: string }[]
  alert_active: boolean
  alert_text: string
  today_changes: { id: string; kind: string; lesson_label: string; text: string }[]
  today_menu: string
}

const CHG_LABELS: Record<string, string> = {
  cancel: 'Elmarad',
  substitute: 'Helyettesítés',
  room: 'Teremváltás',
  info: 'Info',
}

export default function QuickAdminModal({
  open,
  schoolId,
  schoolName,
  day,
  onClose,
}: {
  open: boolean
  schoolId?: string
  schoolName?: string
  day: string
  onClose: () => void
}) {
  const profile = usePlayerProfile(schoolId)
  const adminStatus = useAdminStatus(schoolId)
  const { notifyAllClients } = useAdminBroadcaster()

  const [tab, setTab] = useState<QuickTab>('music')
  const [linkedInfo, setLinkedInfo] = useState<LinkedInfo | null>(null)
  const [authMode, setAuthMode] = useState<'auto' | 'manual'>('auto')
  const [pw, setPw] = useState('')
  const [manualEmail, setManualEmail] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [authMsg, setAuthMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [twofa, setTwofa] = useState<{ challengeId: string; maskedEmail: string } | null>(null)
  const [otpCode, setOtpCode] = useState('')

  const [overview, setOverview] = useState<QuickOverview | null>(null)
  const [loadingOverview, setLoadingOverview] = useState(false)
  const [actionBusy, setActionBusy] = useState(false)
  const [actionMsg, setActionMsg] = useState('')

  const [alertActive, setAlertActive] = useState(false)
  const [alertText, setAlertText] = useState('')
  const [chgKind, setChgKind] = useState<'cancel' | 'substitute' | 'room' | 'info'>('cancel')
  const [chgLesson, setChgLesson] = useState('')
  const [chgText, setChgText] = useState('')
  const [menuDraft, setMenuDraft] = useState('')

  const unlocked = adminStatus.hasSupabaseAdminSession || adminStatus.hasStaffSession

  const callQuickRpc = useCallback(async (action: string, payload: Record<string, unknown> = {}) => {
    if (!schoolId || !supabase) return null
    const { data, error } = await supabase.rpc('staff_quick_action', {
      p_school: schoolId,
      p_player: voterId() || '',
      p_token: readSessionToken() || '',
      p_staff_token: readStaffToken() || '',
      p_action: action,
      p_payload: { day, ...payload },
    })
    if (error || !data || typeof data !== 'object') return null
    return data as Record<string, unknown>
  }, [schoolId, day])

  const loadOverview = useCallback(async () => {
    if (!schoolId || !open) return
    setLoadingOverview(true)
    try {
      const res = await callQuickRpc('get_overview')
      if (res && res.ok === true) {
        const ov = res as unknown as QuickOverview
        setOverview(ov)
        setAlertActive(Boolean(ov.alert_active))
        setAlertText(String(ov.alert_text ?? ''))
        setMenuDraft(String(ov.today_menu ?? ''))
      } else if (res && res.error === 'unauthorized' && readStaffToken()) {
        writeStaffToken('')
        setOverview(null)
      }
    } finally {
      setLoadingOverview(false)
    }
  }, [schoolId, open, callQuickRpc])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  useEffect(() => {
    if (!open || !schoolId) return
    setActionMsg('')
    setAuthMsg(null)
    setTwofa(null)
    setOtpCode('')

    if (unlocked) {
      void loadOverview()
      return
    }

    const token = readSessionToken()
    const pid = voterId()
    if (!token || !pid) {
      setLinkedInfo(null)
      return
    }

    let cancelled = false
    void (async () => {
      try {
        const { data, error } = await supabase.rpc('resolve_linked_admin_login', {
          p_school: schoolId,
          p_player: pid,
          p_token: token,
        })
        if (cancelled || error || !data || typeof data !== 'object') return
        const p = data as any
        if (p.ok) {
          setLinkedInfo({
            profileName: String(p.profile_name || profile.cleanName || ''),
            hasLinkedAdmin: Boolean(p.has_linked_admin),
            email: p.email ? String(p.email) : null,
            hasStaffPw: Boolean(p.has_staff_pw),
          })
        }
      } catch { /* ignore */ }
    })()

    return () => { cancelled = true }
  }, [open, schoolId, unlocked, loadOverview, profile.cleanName])

  if (!open) return null

  const canArea = (area: string) => {
    if (!overview) return false
    if (overview.full || overview.perms === null) return true
    return Array.isArray(overview.perms) && overview.perms.includes(area)
  }

  const handleUnlock = async (e: FormEvent) => {
    e.preventDefault()
    if (authBusy || !schoolId) return
    setAuthBusy(true)
    setAuthMsg(null)
    try {
      if (authMode === 'manual') {
        const res = await startAdminLogin2fa(manualEmail.trim(), pw)
        if (!res.ok || !res.challengeId) {
          setAuthMsg({ ok: false, text: res.error || 'Hibás admin e-mail vagy jelszó.' })
          return
        }
        setTwofa({ challengeId: res.challengeId, maskedEmail: res.maskedEmail || '***' })
        setOtpCode('')
        setPw('')
        return
      }

      if (linkedInfo?.hasLinkedAdmin && linkedInfo.email) {
        const res = await startAdminLogin2fa(linkedInfo.email, pw)
        if (res.ok && res.challengeId) {
          setTwofa({ challengeId: res.challengeId, maskedEmail: res.maskedEmail || '***' })
          setOtpCode('')
          setPw('')
          return
        }
        if (!linkedInfo.hasStaffPw || res.rawError !== 'invalid_credentials') {
          setAuthMsg({ ok: false, text: res.error || 'Hibás admin jelszó.' })
          return
        }
      }

      if (linkedInfo?.hasStaffPw) {
        const { data, error } = await supabase.rpc('verify_staff_password', {
          p_school: schoolId,
          p_player: voterId(),
          p_token: readSessionToken(),
          p_password: pw,
        })
        if (!error && (data as any)?.ok && (data as any)?.staff_token) {
          writeStaffToken(String((data as any).staff_token))
          setPw('')
          return
        }
        setAuthMsg({ ok: false, text: 'Hibás gyorsjelszó.' })
        return
      }

      setAuthMsg({ ok: false, text: 'Ehhez a profilhoz még nincs beállítva admin vagy moderátor jelszó. Használd az e-mailes belépést!' })
    } finally {
      setAuthBusy(false)
    }
  }

  const handleVerify2fa = async (e: FormEvent) => {
    e.preventDefault()
    if (!twofa || authBusy || !schoolId) return
    setAuthBusy(true)
    setAuthMsg(null)
    try {
      const res = await verifyAdmin2fa(twofa.challengeId, otpCode)
      if (!res.ok || !res.accessToken || !res.refreshToken) {
        setAuthMsg({ ok: false, text: res.error || 'Hibás 2FA kód.' })
        return
      }
      const { error: sessErr } = await supabase.auth.setSession({
        access_token: res.accessToken,
        refresh_token: res.refreshToken,
      })
      if (sessErr) {
        setAuthMsg({ ok: false, text: 'Munkamenet hiba: ' + sessErr.message })
        return
      }
      await refreshAdminStatusNow(schoolId)
      setTwofa(null)
      setOtpCode('')
    } finally {
      setAuthBusy(false)
    }
  }

  const runAction = async (action: string, payload: Record<string, unknown>, okText: string) => {
    setActionBusy(true)
    setActionMsg('')
    try {
      const res = await callQuickRpc(action, payload)
      if (!res || res.ok === false) {
        setActionMsg('⚠️ Hiba: ' + String(res?.error || 'jogosultság vagy hálózati hiba'))
        return
      }
      setActionMsg('✅ ' + okText)
      await loadOverview()
      notifyAllClients()
      window.dispatchEvent(new Event('sulibell:refresh'))
    } finally {
      setActionBusy(false)
    }
  }

  return (
    <div
      className="mymodal-bg quick-admin-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qa-title"
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="panel vip-modal quick-admin-modal">
        <div className="vip-modal-head">
          <div>
            <div className="tag" style={{ marginBottom: 4 }}>
              {adminStatus.isAdmin ? '🛡️ Admin Gyorsmenü' : '⚔️ Moderátor Menü'}
              {schoolName ? ` • ${schoolName}` : ''}
            </div>
            <h2 id="qa-title">
              {unlocked ? 'Gyors kezelőpult' : 'Admin / Moderátor hitelesítés'}
            </h2>
          </div>
          <div className="row" style={{ gap: 6, alignItems: 'center' }}>
            <a className="vip-mini-btn qa-full-link" href="/admin">
              🚀 Teljes Admin →
            </a>
            <button type="button" className="vip-close" onClick={onClose} aria-label="Bezárás">
              ✕
            </button>
          </div>
        </div>

        {!unlocked ? (
          <div className="qa-auth-box">
            {twofa ? (
              <>
                <p className="qa-auth-desc">
                  📧 6 jegyű biztonsági kódot küldtünk a(z) <b>{twofa.maskedEmail}</b> e-mail címre:
                </p>
                <form className="qa-auth-form" onSubmit={handleVerify2fa}>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    placeholder="6 jegyű email kód *"
                    maxLength={6}
                    value={otpCode}
                    onChange={e => setOtpCode(sanitizePinInput(e.target.value, 6))}
                    required
                    autoFocus
                    disabled={authBusy}
                  />
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <button type="submit" className="cta" disabled={authBusy || otpCode.length !== 6}>
                      {authBusy ? '⏳…' : '✅ Megerősítés'}
                    </button>
                    <button
                      type="button"
                      className="vip-mini-btn"
                      disabled={authBusy}
                      onClick={async () => {
                        setAuthBusy(true)
                        try {
                          const r = await resend2faCode(twofa.challengeId)
                          setAuthMsg(r.ok
                            ? { ok: true, text: `Új kód elküldve: ${r.maskedEmail || twofa.maskedEmail}` }
                            : { ok: false, text: r.error || 'Sikertelen újraküldés.' })
                        } finally {
                          setAuthBusy(false)
                        }
                      }}
                    >
                      🔄 Újraküldés
                    </button>
                    <button
                      type="button"
                      className="vip-mini-btn"
                      disabled={authBusy}
                      onClick={() => { setTwofa(null); setOtpCode(''); setAuthMsg(null) }}
                    >
                      ← Vissza
                    </button>
                  </div>
                </form>
              </>
            ) : (
              <>
            <p className="qa-auth-desc">
              {authMode === 'auto' && (linkedInfo?.hasLinkedAdmin || linkedInfo?.hasStaffPw)
                ? <>Üdv, <b>{linkedInfo.profileName || profile.cleanName}</b>! Írd be a {linkedInfo.hasLinkedAdmin ? 'fiókodhoz kapcsolt Admin' : 'Moderátor'} jelszavadat — az e-mail címedet már nem kell megadnod:</>
                : 'Add meg az iskolai Admin e-mail címed és jelszavad a gyorsmenü megnyitásához:'}
            </p>

            <form className="qa-auth-form" onSubmit={handleUnlock}>
              {(authMode === 'manual' || (!linkedInfo?.hasLinkedAdmin && !linkedInfo?.hasStaffPw)) && (
                <input
                  type="email"
                  placeholder="Admin e-mail cím"
                  value={manualEmail}
                  onChange={e => setManualEmail(e.target.value)}
                  required
                  disabled={authBusy}
                />
              )}
              <input
                type="password"
                placeholder={authMode === 'auto' && linkedInfo?.hasStaffPw && !linkedInfo.hasLinkedAdmin ? 'Moderátor gyorsjelszó' : 'Jelszó'}
                value={pw}
                onChange={e => setPw(e.target.value)}
                required
                autoFocus
                disabled={authBusy}
              />
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button type="submit" className="cta" disabled={authBusy}>
                  {authBusy ? '⏳ Belépés…' : '🔓 Megnyitás (2FA)'}
                </button>
                {(linkedInfo?.hasLinkedAdmin || linkedInfo?.hasStaffPw) && (
                  <button
                    type="button"
                    className="vip-mini-btn"
                    onClick={() => {
                      setAuthMode(m => (m === 'auto' ? 'manual' : 'auto'))
                      setAuthMsg(null)
                    }}
                  >
                    {authMode === 'auto' ? 'Másik e-mail' : 'Profilhoz kötött belépés'}
                  </button>
                )}
              </div>
            </form>
              </>
            )}

            {authMsg && (
              <div className={`vip-feedback ${authMsg.ok ? 'ok' : 'err'}`} role="status">
                {authMsg.ok ? '✅ ' : '⚠️ '}
                {authMsg.text}
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="vip-tabs" role="tablist">
              {canArea('videos') && (
                <button type="button" role="tab" aria-selected={tab === 'music'} className={tab === 'music' ? 'on' : ''} onClick={() => setTab('music')}>
                  🎵 Zenegép {overview?.pending_wishes?.length ? `(${overview.pending_wishes.length})` : ''}
                </button>
              )}
              {(canArea('videos') || canArea('settings')) && (
                <button type="button" role="tab" aria-selected={tab === 'pins'} className={tab === 'pins' ? 'on' : ''} onClick={() => setTab('pins')}>
                  🔑 PIN {overview?.pin_requests?.length ? `(${overview.pin_requests.length})` : ''}
                </button>
              )}
              {(canArea('changes') || canArea('announcements') || canArea('settings')) && (
                <button type="button" role="tab" aria-selected={tab === 'changes'} className={tab === 'changes' ? 'on' : ''} onClick={() => setTab('changes')}>
                  📢 Helyettesítés &amp; Sáv
                </button>
              )}
              {canArea('menu') && (
                <button type="button" role="tab" aria-selected={tab === 'menu'} className={tab === 'menu' ? 'on' : ''} onClick={() => setTab('menu')}>
                  🍽️ Menza
                </button>
              )}
            </div>

            {actionMsg && (
              <div className={`vip-feedback ${actionMsg.startsWith('✅') ? 'ok' : 'err'}`} role="status">
                {actionMsg}
              </div>
            )}

            <div className="qa-body">
              {loadingOverview && !overview ? (
                <p className="meta">⏳ Adatok betöltése…</p>
              ) : !overview ? (
                <p className="meta">Nincs megjeleníthető gyorsadmin jogosultság ehhez az iskolához.</p>
              ) : tab === 'music' && canArea('videos') ? (
                <div className="qa-sec">
                  <h4>⏳ Jóváhagyásra váró diák-kívánságok ({overview.pending_wishes.length})</h4>
                  {overview.pending_wishes.length === 0 ? (
                    <p className="meta">Nincs függőben lévő zenekérés mára.</p>
                  ) : (
                    <ul className="qa-list">
                      {overview.pending_wishes.map(w => (
                        <li key={w.song_id}>
                          <div>
                            <b>{w.is_vip ? '👑 ' : ''}{w.title}</b>
                            <small>Küldi: {w.requester || 'Névtelen'}</small>
                          </div>
                          <div className="row" style={{ gap: 6 }}>
                            <button type="button" className="cta" disabled={actionBusy} onClick={() => void runAction('approve_wish', { song_id: w.song_id }, `Jóváhagyva: ${w.title}`)}>
                              ✅ Elfogad
                            </button>
                            <button type="button" className="vip-mini-btn danger" disabled={actionBusy} onClick={() => void runAction('delete_wish', { song_id: w.song_id }, `Törölve: ${w.title}`)}>
                              🗑️
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}

                  {overview.today_wishes.length > 0 && (
                    <>
                      <h4 style={{ marginTop: 12 }}>▶ Mai elfogadott sor ({overview.today_wishes.length})</h4>
                      <ul className="qa-list">
                        {overview.today_wishes.slice(0, 8).map(w => (
                          <li key={w.song_id}>
                            <div>
                              <b>{w.is_vip ? '👑 ' : ''}{w.title}</b>
                              <small>{w.requester || 'Ismeretlen'} • 👍 {w.votes}</small>
                            </div>
                            <button type="button" className="vip-mini-btn danger" disabled={actionBusy} onClick={() => void runAction('delete_wish', { song_id: w.song_id }, `Eltávolítva: ${w.title}`)}>
                              🗑️ Törlés
                            </button>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              ) : tab === 'pins' && (canArea('videos') || canArea('settings')) ? (
                <div className="qa-sec">
                  <h4>🔑 Elfelejtett PIN-kód jelzések ({overview.pin_requests.length})</h4>
                  {overview.pin_requests.length === 0 ? (
                    <p className="meta">Nincs nyitott PIN-nullázási kérelem.</p>
                  ) : (
                    <ul className="qa-list">
                      {overview.pin_requests.map(r => (
                        <li key={r.id}>
                          <div>
                            <b>{r.player_name}</b>
                            <small>{new Date(r.created_at).toLocaleString('hu-HU')}{r.note ? ` • „${r.note}”` : ''}</small>
                          </div>
                          <div className="row" style={{ gap: 6 }}>
                            <button type="button" className="cta" disabled={actionBusy} onClick={() => void runAction('reset_pin', { target_player: r.player_id }, `PIN nullázva: ${r.player_name}`)}>
                              🔑 PIN nullázás
                            </button>
                            <button type="button" className="vip-mini-btn" disabled={actionBusy} onClick={() => void runAction('dismiss_pin_reset', { request_id: r.id }, `Elutasítva: ${r.player_name}`)}>
                              ✖️
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : tab === 'changes' && (canArea('changes') || canArea('announcements') || canArea('settings')) ? (
                <div className="qa-sec">
                  {(canArea('announcements') || canArea('settings')) && (
                    <div className="qa-block">
                      <h4>🚨 Felső figyelmeztető sáv</h4>
                      <label className="qa-check">
                        <input type="checkbox" checked={alertActive} onChange={e => setAlertActive(e.target.checked)} />
                        <span>Figyelmeztető sáv aktív a főoldalon</span>
                      </label>
                      <div className="row" style={{ gap: 6 }}>
                        <input
                          type="text"
                          placeholder="pl. Ma rövidített órák vannak!"
                          value={alertText}
                          onChange={e => setAlertText(e.target.value)}
                          style={{ flex: 1 }}
                        />
                        <button type="button" className="cta" disabled={actionBusy} onClick={() => void runAction('set_alert', { active: alertActive, text: alertText }, 'Figyelmeztető sáv frissítve')}>
                          💾 Mentés
                        </button>
                      </div>
                    </div>
                  )}

                  {canArea('changes') && (
                    <div className="qa-block">
                      <h4>📢 Mai helyettesítések / óraelmaradások</h4>
                      <form
                        className="row"
                        style={{ gap: 6, flexWrap: 'wrap' }}
                        onSubmit={e => {
                          e.preventDefault()
                          void runAction('add_change', { kind: chgKind, lesson_label: chgLesson, text: chgText }, 'Változás hozzáadva')
                          setChgLesson('')
                          setChgText('')
                        }}
                      >
                        <select value={chgKind} onChange={e => setChgKind(e.target.value as any)}>
                          <option value="cancel">Elmarad</option>
                          <option value="substitute">Helyettesítés</option>
                          <option value="room">Teremváltás</option>
                          <option value="info">Info</option>
                        </select>
                        <input type="text" placeholder="Óra / osztály (pl. 10.A 4. óra)" value={chgLesson} onChange={e => setChgLesson(e.target.value)} style={{ flex: '1 1 130px' }} />
                        <input type="text" placeholder="Részletek (pl. Kiss tanár úr)" value={chgText} onChange={e => setChgText(e.target.value)} style={{ flex: '1 1 150px' }} />
                        <button type="submit" className="cta" disabled={actionBusy || (!chgLesson.trim() && !chgText.trim())}>+ Hozzáadás</button>
                      </form>
                      {overview.today_changes.length > 0 && (
                        <ul className="qa-list" style={{ marginTop: 8 }}>
                          {overview.today_changes.map(c => (
                            <li key={c.id}>
                              <div>
                                <b>{c.lesson_label}</b> <span className="chip">{CHG_LABELS[c.kind] ?? c.kind}</span>
                                {c.text && <small>{c.text}</small>}
                              </div>
                              <button type="button" className="vip-mini-btn danger" disabled={actionBusy} onClick={() => void runAction('delete_change', { id: c.id }, 'Változás törölve')}>
                                🗑️
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              ) : tab === 'menu' && canArea('menu') ? (
                <div className="qa-sec">
                  <h4>🍽️ Mai ebédmenü ({overview.day})</h4>
                  <textarea
                    rows={4}
                    placeholder="Írd be a mai menüt (üresen hagyva törlődik)..."
                    value={menuDraft}
                    onChange={e => setMenuDraft(e.target.value)}
                    style={{ width: '100%' }}
                  />
                  <div className="row" style={{ gap: 8, marginTop: 8 }}>
                    <button type="button" className="cta" disabled={actionBusy} onClick={() => void runAction('set_menu', { text: menuDraft }, 'Mai menü mentve')}>
                      💾 Menza mentése
                    </button>
                  </div>
                </div>
              ) : null}

              <div className="qa-foot">
                <button type="button" className="vip-mini-btn" disabled={loadingOverview} onClick={() => void loadOverview()}>
                  {loadingOverview ? '⏳ Frissítés…' : '↻ Frissítés'}
                </button>
                <a className="vip-mini-btn" href="/admin">
                  ⚙️ Minden beállítás megnyitása az Adminban (/admin)
                </a>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
