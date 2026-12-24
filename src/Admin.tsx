import { useCallback, useEffect, useState, type FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, SCHOOL_SLUG } from './lib/supabase'
import { enableAudio, ring } from './lib/sound'
import { addDays, fmtHM, toSec, type Schedule } from './lib/engine'
import { loadAllLocalSongs, useJukebox, type SongWish } from './Jukebox'
import { useArenaLeaderboard } from './Arena'
import { DEFAULT_MAINT, isMaintAnnouncement, useMaintenance } from './lib/maintenance'
import { BETA_FEATURES, isBetaAnnouncement, parseBetaLiveIds } from './lib/betaFeatures'
import { DEFAULT_TV_DISPLAY, isTvDisplayAnnouncement, parseTvDisplayFromAnnouncements, saveTvDisplayToDb, type TvDisplayConfig, type TvSkinMode, type TvSnowMode, type TvThemeOverride } from './lib/tvDisplay'
import { DEFAULT_EXTRAS_CONFIG, DEFAULT_EXTRAS_IMAGE, isExtrasAnnouncement, parseExtrasFromAnnouncements, saveExtrasToDb, type ExtrasConfig } from './lib/extras'
import { DEFAULT_APP_CONFIG, isAppConfigAnnouncement, parseAppConfigFromAnnouncements, saveAppConfigToDb, type AppReleaseStatus, type AppRemoteConfig } from './lib/appConfig'
import { saveBetaLiveIds } from './lib/betaRelease'
import { isPartnersAnnouncement, PARTNER_ICON_OPTIONS, parsePartnersFromAnnouncements, savePartnersToDb, type PartnerSite } from './lib/partners'
import { isKofiAnnouncement, parseKofiFromAnnouncements, saveKofiToDb, formatDonationAmount, grantDiscordVipRole } from './lib/kofi'
import { loadVisitStats, useOnlinePresence, type VisitStatRow } from './lib/visits'
import { checkProfanity, fetchYouTubeTitle, isBannedWordsAnnouncement, parseBannedWordsFromAnnouncements, saveBannedWordsToDb } from './lib/moderation'
import { useAdminBroadcaster } from './lib/useSchool'
import Members from './Members'
import AdminAi from './AdminAi'
import AdminStudy from './AdminStudy'
import { loadStudyCatalog, STUDY_CHANGE_EVENT } from './lib/studyStore'
import type { StudyMaterialItem } from './lib/studyMaterials'
import { KIND, type Countdown } from './lib/kinds'
import { CORE_RADIO_TRACKS, DEFAULT_RADIO_TRACKS, ROTATING_RADIO_TRACKS, XMAS_RADIO_TRACKS, getDailyRadioPlaylist, isDjNowAnnouncement, isRadioAnnouncement, isTrackInRadio, parseCustomRadioFromAnnouncements, saveCustomRadioTracksToDb, type RadioTrack } from './lib/radio'
import { DISCORD_INVITE_URL, postToDiscord } from './lib/discord'
import { cleanSongTitle, parseYouTubeId } from './lib/video'
import { PROFILE_ROLES, has2faRole, normalizeRoles, type ProfileRoleId } from './lib/ranks'
import { isEffectiveTestLab, readSessionToken, refreshAdminStatusNow } from './lib/accountSync'
import { sanitizePinInput } from './lib/playerProfile'
import { resend2faCode, startAdminLogin2fa, startAdminSession2fa, verifyAdmin2fa } from './lib/twoFactorClient'
import { invalidateDirectoryCache } from './lib/usePlayerDirectory'
import { isLegacyDefaultLogoUrl, resolveBrandLogoUrl } from './lib/brand'
import { voterId } from './lib/voter'

interface Full {
  id: string; name: string
  settings: { timezone: string; theme: string; sound_enabled: boolean; logo_url: string | null; tv_show_seconds: boolean; tv_show_next: boolean; tv_scale: number; site_version: string; version_note: string; alert_text: string; alert_active: boolean; lunch_after: number | null; year_start: string | null; year_end: string | null; weather_enabled: boolean; weather_city: string; weather_lat: number | null; weather_lon: number | null; tv_show_qr: boolean; bell_sound_url: string | null; break_videos?: boolean; rest_mode?: boolean; ask_enabled?: boolean; preview_disabled?: boolean }
  countdowns: Countdown[]; announcements: { id: string; text: string; active_until: string | null }[]; schedule_dates: { id: string; day: string; schedule_id: string }[]; changes: { id: string; day: string; kind: string; lesson_label: string; text: string }[]; menus: { id: string; day: string; text: string }[]; schedules: Schedule[]; closed_days: { id: string; day: string; reason: string }[]
}
type Res = PromiseLike<{ error: { message: string } | null }>
const DAYS = ['H', 'K', 'Sze', 'Cs', 'P', 'Szo', 'V']
const ZONES = ['Europe/Budapest', 'Europe/Bratislava', 'Europe/Vienna', 'Europe/Bucharest', 'Europe/Belgrade']
const p2 = (n: number) => String(n).padStart(2, '0')
const plus = (t: string, m: number) => { const s = Math.min(86340, toSec(t) + m * 60); return `${p2(Math.floor(s / 3600))}:${p2(Math.floor(s / 60) % 60)}` }

const DEFAULT_LESSONS: [number, string, string][] = [
  [1, '08:00', '08:45'], [2, '08:55', '09:40'], [3, '09:50', '10:35'], [4, '10:45', '11:30'],
  [5, '11:40', '12:25'], [6, '12:35', '13:20'], [7, '13:30', '14:15'], [8, '14:25', '15:10'],
]

const TABLE: Record<string, string> = { schools: 'Iskola', settings: 'Beállítások', schedules: 'Csengetési rend', lessons: 'Óra', closed_days: 'Tanítás nélküli nap', countdowns: 'Visszaszámláló', announcements: 'Közlemény', school_members: 'Admin jogosultság', schedule_dates: 'Különleges nap', changes: 'Változás', menus: 'Étlap', polls: 'Szavazás', jukebox_songs: 'Zenegép' }
const ACT: Record<string, string> = { INSERT: 'létrehozott', UPDATE: 'módosított', DELETE: 'törölt' }
const FIELD: Record<string, string> = { name: 'név', label: 'megnevezés', start_time: 'kezdés', end_time: 'vége', title: 'cím', text: 'szöveg', day: 'nap', reason: 'indok', target_date: 'dátum', target_time: 'időpont', weekdays: 'napok', is_default: 'alapértelmezett', timezone: 'időzóna', theme: 'téma', sound_enabled: 'hang', logo_url: 'logó', tv_show_seconds: 'TV másodperc', tv_show_next: 'TV következő', tv_scale: 'TV méret', site_version: 'verzió', version_note: 'verzió megjegyzés', kind: 'fajta', active_until: 'eddig', position: 'sorrend', bell_sound_url: 'csengőhang' }
const show = (v: unknown) => (v === null || v === undefined || v === '' ? '(üres)' : typeof v === 'boolean' ? (v ? 'be' : 'ki') : String(v).slice(0, 40))
/** Rövid, olvasható leírás egy naplósorról (módosításnál: mező: régi → új). */
const describe = (r: any) => {
  const d = r.new_data ?? r.old_data ?? {}
  const name = d.title ?? d.name ?? d.label ?? d.text ?? d.reason ?? d.day ?? ''
  if (r.action !== 'UPDATE') return String(name)
  const ch = Object.keys(r.new_data).filter(k => k !== 'created_at' && JSON.stringify(r.new_data[k]) !== JSON.stringify(r.old_data[k]))
  return (name ? `${name}: ` : '') + ch.slice(0, 3).map(k => `${FIELD[k] ?? k}: ${show(r.old_data[k])} → ${show(r.new_data[k])}`).join('; ')
}

const todayStr = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Budapest' })
const CHG: Record<string, string> = { cancel: 'Elmarad', substitute: 'Helyettesítés', room: 'Teremváltás', info: 'Info' }

export default function Admin() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [twofaStatus, setTwofaStatus] = useState<'idle' | 'checking' | 'unverified' | 'verified'>('idle')
  const [twofaInfo, setTwofaInfo] = useState<{ maskedEmail: string; isMember: boolean }>({ maskedEmail: '***', isMember: false })

  useEffect(() => {
    document.title = 'SuliBell – Adminisztráció'
    document.documentElement.dataset.adminSimple = '1'
    return () => {
      delete document.documentElement.dataset.adminSimple
    }
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!session) {
      setTwofaStatus('idle')
      return
    }
    let cancelled = false
    setTwofaStatus('checking')
    void (async () => {
      try {
        const { data, error } = await supabase.rpc('check_my_admin_2fa')
        if (cancelled) return
        if (error || !data || typeof data !== 'object') {
          setTwofaStatus('unverified')
          return
        }
        const res = data as { verified?: boolean; is_member?: boolean; masked_email?: string }
        setTwofaInfo({
          maskedEmail: String(res.masked_email || '***'),
          isMember: Boolean(res.is_member),
        })
        setTwofaStatus(res.verified ? 'verified' : 'unverified')
      } catch {
        if (!cancelled) setTwofaStatus('unverified')
      }
    })()
    return () => { cancelled = true }
  }, [session?.access_token])

  if (session === undefined) return <main className="admin-auth">Betöltés…</main>
  if (!session) return <Login />
  if (twofaStatus === 'checking' || twofaStatus === 'idle') return <main className="admin-auth">2FA jogosultság ellenőrzése…</main>
  if (twofaStatus === 'unverified') {
    return (
      <AdminSession2faGate
        maskedEmail={twofaInfo.maskedEmail}
        onVerified={async () => {
          await refreshAdminStatusNow()
          setTwofaStatus('verified')
        }}
      />
    )
  }
  return <Panel />
}

function AdminSession2faGate({
  maskedEmail,
  onVerified,
}: {
  maskedEmail: string
  onVerified: () => Promise<void> | void
}) {
  const [challengeId, setChallengeId] = useState('')
  const [sentTo, setSentTo] = useState(maskedEmail)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [cooldown, setCooldown] = useState(0)

  useEffect(() => {
    if (cooldown <= 0) return
    const t = window.setTimeout(() => setCooldown(c => Math.max(0, c - 1)), 1000)
    return () => window.clearTimeout(t)
  }, [cooldown])

  const sendCode = async () => {
    if (busy) return
    setBusy(true)
    setMsg('')
    try {
      const res = await startAdminSession2fa()
      if (!res.ok || !res.challengeId) {
        setMsg(res.error || 'Nem sikerült elküldeni a 2FA kódot.')
        return
      }
      setChallengeId(res.challengeId)
      setSentTo(res.maskedEmail || maskedEmail)
      setCooldown(25)
      setMsg(`6 jegyű biztonsági kód elküldve a(z) ${res.maskedEmail || maskedEmail} címre.`)
    } finally {
      setBusy(false)
    }
  }

  const submitVerify = async (e: FormEvent) => {
    e.preventDefault()
    if (!challengeId || busy) return
    setBusy(true)
    setMsg('')
    try {
      const res = await verifyAdmin2fa(challengeId, code)
      if (!res.ok) {
        setMsg(res.error || 'Hibás kód.')
        return
      }
      await onVerified()
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="admin-auth">
      <h1>Admin 2FA ellenőrzés</h1>
      <p style={{ marginTop: 0 }}>
        Az adminisztrációs felület használatához kötelező az e-mailes kétlépcsős megerősítés (<b>{sentTo}</b>).
      </p>
      {!challengeId ? (
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="cta" disabled={busy} onClick={() => void sendCode()}>
            {busy ? 'Küldés…' : '6 jegyű 2FA kód küldése'}
          </button>
          <button type="button" disabled={busy} onClick={() => void supabase.auth.signOut()}>
            Kijelentkezés
          </button>
        </div>
      ) : (
        <form onSubmit={submitVerify} className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="6 jegyű email kód *"
            maxLength={6}
            value={code}
            onChange={e => setCode(sanitizePinInput(e.target.value, 6))}
            required
            disabled={busy}
          />
          <button type="submit" className="cta" disabled={busy || code.length !== 6}>
            {busy ? 'Ellenőrzés…' : 'Megerősítés'}
          </button>
          <button
            type="button"
            disabled={busy || cooldown > 0}
            onClick={async () => {
              setBusy(true)
              try {
                const res = await resend2faCode(challengeId)
                if (res.ok) {
                  setCooldown(25)
                  setMsg(`Új 2FA kód elküldve: ${res.maskedEmail || sentTo}`)
                } else {
                  setMsg(res.error || 'Sikertelen újraküldés.')
                }
              } finally {
                setBusy(false)
              }
            }}
          >
            {cooldown > 0 ? `Újraküldés (${cooldown} mp)` : 'Újraküldés'}
          </button>
          <button type="button" disabled={busy} onClick={() => void supabase.auth.signOut()}>
            Kijelentkezés
          </button>
        </form>
      )}
      {msg && <p style={{ marginBottom: 0 }}>{msg}</p>}
    </main>
  )
}

function Login() {
  const [email, setEmail] = useState(''), [pw, setPw] = useState(''), [err, setErr] = useState('')
  const [quickPw, setQuickPw] = useState('')
  const [quickMsg, setQuickMsg] = useState('')
  const [linked, setLinked] = useState<{ profileName: string; email: string } | null>(null)
  const [twofa, setTwofa] = useState<{ challengeId: string; maskedEmail: string } | null>(null)
  const [otpCode, setOtpCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [cooldown, setCooldown] = useState(0)

  useEffect(() => {
    if (cooldown <= 0) return
    const t = window.setTimeout(() => setCooldown(c => Math.max(0, c - 1)), 1000)
    return () => window.clearTimeout(t)
  }, [cooldown])

  useEffect(() => {
    const token = readSessionToken()
    const pid = voterId()
    if (!token || !pid || !supabase) return
    let cancelled = false
    void (async () => {
      try {
        const { data: sch } = await supabase.from('schools').select('id').eq('slug', SCHOOL_SLUG).maybeSingle()
        if (cancelled || !sch?.id) return
        const { data: res } = await supabase.rpc('resolve_linked_admin_login', {
          p_school: sch.id,
          p_player: pid,
          p_token: token,
        })
        if (!cancelled && res && (res as any).ok && (res as any).has_linked_admin && (res as any).email) {
          setLinked({
            profileName: String((res as any).profile_name || ''),
            email: String((res as any).email),
          })
        }
      } catch { /* ignore */ }
    })()
    return () => { cancelled = true }
  }, [])

  const start2fa = async (targetEmail: string, password: string, isQuick: boolean) => {
    setBusy(true)
    setErr('')
    setQuickMsg('')
    try {
      const res = await startAdminLogin2fa(targetEmail, password)
      if (!res.ok || !res.challengeId) {
        const msg = res.error || 'Hibás email vagy jelszó.'
        if (isQuick) setQuickMsg(msg)
        else setErr(msg)
        return
      }
      setTwofa({ challengeId: res.challengeId, maskedEmail: res.maskedEmail || '***' })
      setOtpCode('')
      setCooldown(25)
    } finally {
      setBusy(false)
    }
  }

  const go = async (e: FormEvent) => {
    e.preventDefault()
    await start2fa(email, pw, false)
  }

  const goQuick = async (e: FormEvent) => {
    e.preventDefault()
    if (!linked) return
    await start2fa(linked.email, quickPw, true)
  }

  const verifyCode = async (e: FormEvent) => {
    e.preventDefault()
    if (!twofa || busy) return
    setBusy(true)
    setErr('')
    try {
      const res = await verifyAdmin2fa(twofa.challengeId, otpCode)
      if (!res.ok || !res.accessToken || !res.refreshToken) {
        setErr(res.error || 'Hibás 2FA kód.')
        return
      }
      const { error: sessErr } = await supabase.auth.setSession({
        access_token: res.accessToken,
        refresh_token: res.refreshToken,
      })
      if (sessErr) {
        setErr('Nem sikerült aktiválni a munkamenetet: ' + sessErr.message)
        return
      }
      await refreshAdminStatusNow()
    } finally {
      setBusy(false)
    }
  }

  if (twofa) {
    return (
      <main className="admin-auth">
        <h1>Admin 2FA ellenőrzés</h1>
        <p style={{ marginTop: 0 }}>
          6 jegyű biztonsági kódot küldtünk a(z) <b>{twofa.maskedEmail}</b> e-mail címre.
        </p>
        <form onSubmit={verifyCode} className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="6 jegyű email kód *"
            maxLength={6}
            value={otpCode}
            onChange={e => setOtpCode(sanitizePinInput(e.target.value, 6))}
            required
            disabled={busy}
            autoFocus
          />
          <button type="submit" className="cta" disabled={busy || otpCode.length !== 6}>
            {busy ? 'Ellenőrzés…' : 'Belépés'}
          </button>
          <button
            type="button"
            disabled={busy || cooldown > 0}
            onClick={async () => {
              setBusy(true)
              setErr('')
              try {
                const res = await resend2faCode(twofa.challengeId)
                if (res.ok) {
                  setCooldown(25)
                  setErr(`Új 2FA kód elküldve: ${res.maskedEmail || twofa.maskedEmail}`)
                } else {
                  setErr(res.error || 'Sikertelen újraküldés.')
                }
              } finally {
                setBusy(false)
              }
            }}
          >
            {cooldown > 0 ? `Újraküldés (${cooldown} mp)` : 'Újraküldés'}
          </button>
          <button type="button" disabled={busy} onClick={() => { setTwofa(null); setOtpCode(''); setErr('') }}>
            Vissza
          </button>
        </form>
        {err && <p style={{ marginBottom: 0 }}>{err}</p>}
      </main>
    )
  }

  return (
    <main className="admin-auth">
      <h1>Admin belépés</h1>
      {linked && (
        <section className="card">
          <h3 style={{ marginTop: 0 }}>Gyorsbelépés a profiloddal ({linked.profileName || 'Kapcsolt profil'})</h3>
          <p style={{ margin: '0 0 8px', opacity: 0.85, fontSize: '0.88rem' }}>
            Ez a játékosprofil össze van kapcsolva egy admin fiókkal. A jelszó megadása után e-mailes 2FA kódot küldünk.
          </p>
          <form onSubmit={goQuick} className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <input type="password" placeholder="Admin jelszó" value={quickPw} onChange={e => setQuickPw(e.target.value)} required disabled={busy} />
            <button type="submit" className="cta" disabled={busy}>{busy ? 'Küldés…' : 'Tovább a 2FA-hoz'}</button>
          </form>
          {quickMsg && <p style={{ marginBottom: 0 }}>{quickMsg}</p>}
        </section>
      )}
      <form onSubmit={go} className="row">
        <input type="email" placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} required disabled={busy} style={{ flex: '1 1 180px' }} />
        <input type="password" placeholder="Jelszó" value={pw} onChange={e => setPw(e.target.value)} required disabled={busy} style={{ flex: '1 1 150px' }} />
        <button type="submit" className="cta" disabled={busy}>{busy ? 'Küldés…' : 'Belépés (2FA)'}</button>
      </form>
      {err && <p style={{ marginBottom: 0 }}>{err}</p>}
    </main>
  )
}

type AdminMenuId = 'overview' | 'daily' | 'schedules' | 'music' | 'users' | 'study' | 'community' | 'app' | 'settings' | 'system'
const ADMIN_TAB_KEY = 'sulibell-admin-tab'

function Panel() {
  const [activeMenu, setActiveMenu] = useState<AdminMenuId>(() => {
    try {
      const saved = sessionStorage.getItem(ADMIN_TAB_KEY) as AdminMenuId | null
      return saved || 'overview'
    } catch {
      return 'overview'
    }
  })
  const selectMenu = (id: AdminMenuId) => {
    setActiveMenu(id)
    try { sessionStorage.setItem(ADMIN_TAB_KEY, id) } catch { /* ignore */ }
  }
  const [d, setD] = useState<Full | null>(null)
  const [admin, setAdmin] = useState(true)
  const [sel, setSel] = useState('')
  const [msg, setMsg] = useState('')
  const [cd, setCd] = useState({ day: '', reason: '' })
  const [cdTo, setCdTo] = useState('')   // ha meg van adva, az egész időszak (tól–ig) felvételre kerül
  const [ev, setEv] = useState({ title: '', kind: 'other', date: '', time: '00:00' })
  const [an, setAn] = useState({ text: '', until: '' })
  const [pt, setPt] = useState({ icon: PARTNER_ICON_OPTIONS[0].value, name: '', url: '', desc: '' })
  const [kf, setKf] = useState({ name: '', amount: '1000', currency: 'HUF', discord: '', message: '' })
  const [kfUrl, setKfUrl] = useState('')
  const [sd, setSd] = useState({ day: '', schedule_id: '' })
  const [chg, setChg] = useState({ day: todayStr, kind: 'cancel', lesson_label: '', text: '' })
  const [mn, setMn] = useState({ day: todayStr, text: '' })
  const [pm, setPm] = useState({ title: '', body: '' })
  const [chgNotify, setChgNotify] = useState(true)
  const [subs, setSubs] = useState<number | null>(null)
  const [perms, setPerms] = useState<string[] | null | undefined>(undefined)   // null = teljes jogú; undefined = még töltődik
  const [dbWishes, setDbWishes] = useState<SongWish[]>([])
  const [archivedWishes, setArchivedWishes] = useState<SongWish[]>([])
  const [radioForm, setRadioForm] = useState({ url: '', title: '' })
  const [radioBusy, setRadioBusy] = useState(false)
  const { songs: jbSongs, pendingSongs: jbPending, approveSong, removeSong, clearAllSongs } = useJukebox(d?.id, todayStr, false)
  const { board: arenaBoard, removeLeaderEntry, clearLeaderboard } = useArenaLeaderboard(d?.id, todayStr)
  const [playerProfiles, setPlayerProfiles] = useState<{ player_id: string; player_name: string; has_pin: boolean; vip_tier?: 'standard' | 'top' | null; vip_unlocked_at?: string | null; roles?: ProfileRoleId[]; updated_at: string }[]>([])
  const [profileLinks, setProfileLinks] = useState<Record<string, { admin_user_id: string | null; admin_email: string | null; twofa_email: string | null; effective_2fa_email: string | null; pin_digits: number; has_staff_pw: boolean; staff_perms: string[] | null }>>({})
  const [staffEditPlayer, setStaffEditPlayer] = useState<string | null>(null)
  const [staffPwInput, setStaffPwInput] = useState('')
  const [staffPermsInput, setStaffPermsInput] = useState<string[]>(['videos', 'changes', 'announcements', 'menu'])
  const [twofaEditPlayer, setTwofaEditPlayer] = useState<string | null>(null)
  const [twofaEmailInput, setTwofaEmailInput] = useState('')
  const [pinResetRequests, setPinResetRequests] = useState<{ id: string; player_id: string; player_name: string; note: string; created_at: string }[]>([])
  const [profileFilter, setProfileFilter] = useState('')
  const [profileBusy, setProfileBusy] = useState(false)
  const [extrasDraft, setExtrasDraft] = useState<ExtrasConfig | null>(null)
  const [extrasBusy, setExtrasBusy] = useState(false)
  const [appDraft, setAppDraft] = useState<AppRemoteConfig | null>(null)
  const [appBusy, setAppBusy] = useState(false)
  const [appPush, setAppPush] = useState({ title: 'SuliBell frissítés', body: '' })
  const [studyState, setStudyState] = useState<{ items: StudyMaterialItem[]; dbReady: boolean }>({ items: [], dbReady: true })
  const loadStudy = useCallback(async () => {
    if (!d?.id) return
    setStudyState(await loadStudyCatalog(d.id))
  }, [d?.id])
  useEffect(() => {
    void loadStudy()
    const onStudyLocal = () => void loadStudy()
    window.addEventListener(STUDY_CHANGE_EVENT, onStudyLocal)
    return () => window.removeEventListener(STUDY_CHANGE_EVENT, onStudyLocal)
  }, [loadStudy])
  const pendingStudyCount = studyState.items.filter(i => !i.approved).length
  const loadProfiles = useCallback(async () => {
    if (!d?.id) return
    const [profRes, reqRes, linkRes] = await Promise.all([
      supabase
        .from('player_profiles')
        .select('player_id, player_name, has_pin, vip_tier, vip_unlocked_at, roles, updated_at')
        .eq('school_id', d.id)
        .order('updated_at', { ascending: false })
        .limit(200),
      supabase
        .from('pin_reset_requests')
        .select('id, player_id, player_name, note, created_at')
        .eq('school_id', d.id)
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
        .limit(50),
      supabase.rpc('admin_list_profile_links', { p_school: d.id }),
    ])
    if (!profRes.error && Array.isArray(profRes.data)) {
      setPlayerProfiles((profRes.data as any[]).map(p => ({ ...p, roles: normalizeRoles(p.roles) })))
    }
    if (!reqRes.error && Array.isArray(reqRes.data)) {
      setPinResetRequests(reqRes.data as any[])
    }
    if (!linkRes.error && Array.isArray(linkRes.data)) {
      const map: Record<string, { admin_user_id: string | null; admin_email: string | null; twofa_email: string | null; effective_2fa_email: string | null; pin_digits: number; has_staff_pw: boolean; staff_perms: string[] | null }> = {}
      for (const row of linkRes.data as any[]) {
        if (row?.player_id) {
          map[String(row.player_id)] = {
            admin_user_id: row.admin_user_id ? String(row.admin_user_id) : null,
            admin_email: row.admin_email ? String(row.admin_email) : null,
            twofa_email: row.twofa_email ? String(row.twofa_email) : null,
            effective_2fa_email: row.effective_2fa_email ? String(row.effective_2fa_email) : null,
            pin_digits: Number(row.pin_digits) === 6 ? 6 : 4,
            has_staff_pw: Boolean(row.has_staff_pw),
            staff_perms: Array.isArray(row.staff_perms) ? (row.staff_perms as string[]) : null,
          }
        }
      }
      setProfileLinks(map)
    }
  }, [d?.id])
  useEffect(() => { void loadProfiles() }, [loadProfiles])
  const [previewWishId, setPreviewWishId] = useState<string | null>(null)
  const [newBannedWord, setNewBannedWord] = useState('')
  const [testWordInput, setTestWordInput] = useState('')
  const { maint, updateMaint } = useMaintenance(d?.id, d?.announcements)
  const { notifyAllClients } = useAdminBroadcaster()
  const [pl, setPl] = useState({ q: '', opts: ['', '', '', ''] })
  const [polls, setPolls] = useState<any[] | null>(null)   // null: az update11.sql még nem futott le
  const [pcounts, setPcounts] = useState<Record<string, number[]>>({})
  const [wq, setWq] = useState('')
  const [wres, setWres] = useState<any[]>([])
  const online = useOnlinePresence(d?.id, 'admin')
  const [visitStats, setVisitStats] = useState<{ missing: boolean; rows: VisitStatRow[] }>({ missing: false, rows: [] })
  const refreshVisits = useCallback(async () => {
    if (!d?.id) return
    setVisitStats(await loadVisitStats(d.id))
  }, [d?.id])
  useEffect(() => { void refreshVisits() }, [refreshVisits])

  const load = useCallback(async (broadcast = true) => {
    const m = await supabase.from('school_members').select('school_id')
    setAdmin(!!m.data?.length)
    const { data, error } = await supabase.from('schools')
      .select('id, name, settings(*), schedules(*, lessons(*)), closed_days(*), countdowns(*), announcements(*), schedule_dates(*), changes(*), menus(*)').eq('slug', SCHOOL_SLUG).single()
    if (error || !data) return setMsg('Hiba: ' + (error?.message ?? 'nincs adat'))
    const r = data as any
    setD({ ...r, settings: Array.isArray(r.settings) ? r.settings[0] : r.settings })
    if (broadcast) notifyAllClients(r)
  }, [notifyAllClients])
  useEffect(() => { load(false) }, [load])
  useEffect(() => {   // saját jogosultságok (ha az update15.sql még nem futott le, teljes jogúként kezeljük)
    if (!d) return
    supabase.from('school_members').select('perms').eq('school_id', d.id).maybeSingle().then(({ data, error }) => setPerms(error ? null : (data?.perms ?? null)))
  }, [d?.id])
  useEffect(() => {   // hány eszköz iratkozott fel az értesítésekre
    if (!d) return
    supabase.from('push_subscriptions').select('id', { count: 'exact', head: true }).eq('school_id', d.id)
      .then(({ count, error }) => setSubs(error ? null : count ?? 0))
  }, [d])
  const [deletedWishIds, setDeletedWishIds] = useState<Set<string>>(() => new Set())
  useEffect(() => {   // beküldött szüneti zenék
    if (!d) return
    supabase.from('jukebox_songs').select('*').eq('school_id', d.id).order('created_at', { ascending: false }).limit(100).then(({ data, error }: any) => {
      if (error || !Array.isArray(data)) return
      const delIds = new Set<string>()
      const active: any[] = []
      const archived: SongWish[] = []
      const seenArchivedYt = new Set<string>()
      for (const r of data) {
        if (r.deleted) {
          delIds.add(String(r.song_id))
          const yid = r.yt_id ? String(r.yt_id).trim() : ''
          const ttl = String(r.title ?? '').trim()
          if (
            r.kind !== 'video' &&
            /^[\w-]{11}$/.test(yid) &&
            ttl &&
            ttl !== '(törölve)' &&
            ttl !== '(lejátszva)' &&
            !seenArchivedYt.has(yid) &&
            archived.length < 40
          ) {
            seenArchivedYt.add(yid)
            archived.push({
              id: String(r.song_id),
              day: String(r.day),
              kind: 'music' as const,
              title: cleanSongTitle(ttl),
              by: String(r.requester ?? ''),
              ytId: yid,
              votes: Number(r.votes) || 1,
              at: Date.parse(r.created_at) || Date.now(),
            })
          }
        } else if (r.kind !== 'video') active.push(r)
      }
      setDeletedWishIds(delIds)
      setArchivedWishes(archived)
      setDbWishes(active.map((r: any) => {
        const isApproved = r.approved !== false
        const createdMs = Date.parse(r.created_at) || Date.now()
        const approvedMs = r.approved_at ? Date.parse(r.approved_at) || createdMs : createdMs
        return {
          id: String(r.song_id),
          day: String(r.day),
          kind: 'music' as const,
          title: cleanSongTitle(String(r.title)),
          by: String(r.requester ?? ''),
          ytId: r.yt_id ? String(r.yt_id) : undefined,
          votes: Number(r.votes) || 1,
          at: isApproved ? approvedMs : createdMs,
          approved: isApproved,
          approvedAt: r.approved_at ? approvedMs : undefined,
          vip: Boolean(r.is_vip),
        }
      }))
    })
  }, [d, jbSongs.length, jbPending.length])
  useEffect(() => {   // szavazások és állásuk
    if (!d) return
    supabase.from('polls').select('*').eq('school_id', d.id).order('created_at', { ascending: false }).limit(10).then(async ({ data, error }) => {
      if (error) return setPolls(null)
      setPolls(data ?? [])
      const c: Record<string, number[]> = {}
      for (const p of data ?? []) { const r = await supabase.rpc('poll_counts', { p_poll: p.id }); c[p.id] = (r.data as number[]) ?? [] }
      setPcounts(c)
    })
  }, [d])
  // Módosítási napló: minden mentés után újratöltődik (a d állapot ilyenkor frissül)
  const [log, setLog] = useState<any[] | null | undefined>(undefined)
  useEffect(() => {
    if (!d) return
    supabase.from('audit_log').select('*').eq('school_id', d.id).order('created_at', { ascending: false }).limit(100)
      .then(({ data, error }) => setLog(error ? null : data ?? []))
  }, [d])

  if (!d) return <main className="admin-auth">{msg || 'Betöltés…'}</main>
  if (!admin) return <main className="admin-auth"><p>Ehhez a fiókhoz nincs admin jogosultság rendelve.</p>
    <button onClick={() => supabase.auth.signOut()}>Kilépés</button></main>

  const can = (area: string) => perms === undefined || perms === null || (area !== 'full' && perms.includes(area))
  const isMusicDeleteOnly = Array.isArray(perms) && perms.length > 0 && perms.every(p => p === 'music_mod')
  const run = async (p: Res) => { const { error } = await p; setMsg(error ? 'Hiba: ' + error.message : 'Mentve'); await load() }
  const setS = (patch: object) => run(supabase.from('settings').update(patch).eq('school_id', d.id))
  const cur = d.schedules.find(s => s.id === (sel || d.schedules[0]?.id))
  const lessons = cur ? [...cur.lessons].sort((a, b) => a.position - b.position) : []

  // Naplóból való egykattintásos visszaállítás
  const revertAudit = async (r: any) => {
    const tbl = r.table_name
    if (r.action === 'INSERT') {
      const id = r.new_data?.id
      if (!id) return setMsg('Nem állítható vissza.')
      await run(supabase.from(tbl).delete().eq('id', id))
    } else if (r.action === 'DELETE') {
      if (!r.old_data) return setMsg('Nincs mentett régi adat.')
      await run(supabase.from(tbl).upsert(r.old_data))
    } else if (r.action === 'UPDATE') {
      if (!r.old_data) return setMsg('Nincs mentett régi adat.')
      const key = tbl === 'settings' ? 'school_id' : 'id'
      await run(supabase.from(tbl).update(r.old_data).eq(key, r.old_data[key]))
    }
  }

  // Aktuális csengetési rend visszaállítása az alap 8 órás rendre
  const resetScheduleToDefault = async () => {
    if (!cur || !confirm(`Biztosan visszaállítod a(z) "${cur.name}" rendet az alapértelmezett 8 órás (08:00–15:10, 45 perces órák) csengetési rendre?`)) return
    await supabase.from('lessons').delete().eq('schedule_id', cur.id)
    const rows = DEFAULT_LESSONS.map(([n, a, b]) => ({ schedule_id: cur.id, label: `${n}. óra`, start_time: a, end_time: b, position: n }))
    await run(supabase.from('lessons').insert(rows))
  }

  const addSchedule = async () => {
    const { data, error } = await supabase.from('schedules').insert({ school_id: d.id, name: 'Új csengetési rend' }).select('id').single()
    if (error) return setMsg('Hiba: ' + error.message)
    setSel(data.id); await load()
  }
  const makeDefault = async (id: string) => {
    await supabase.from('schedules').update({ is_default: false }).eq('school_id', d.id)   // max. egy alapértelmezett lehet
    run(supabase.from('schedules').update({ is_default: true }).eq('id', id))
  }
  const addLesson = () => {
    const last = lessons[lessons.length - 1]
    const start = last ? plus(last.end_time, 10) : '08:00'
    run(supabase.from('lessons').insert({ schedule_id: cur!.id, label: `${lessons.length + 1}. óra`, start_time: start, end_time: plus(start, 45), position: (last?.position ?? 0) + 1 }))
  }

  // Rövidített rend: a kiválasztott rendből új rendet készít, megadott óra- és szünethosszal
  const makeShort = async () => {
    if (!cur || !lessons.length) return
    const len = Number(prompt('Hány perces legyen egy óra?', '35')), br = Number(prompt('Hány perces legyen a szünet?', '5'))
    if (!len || !br) return
    const { data, error } = await supabase.from('schedules').insert({ school_id: d.id, name: `${cur.name} – rövidített` }).select('id').single()
    if (error) return setMsg('Hiba: ' + error.message)
    let t = toSec(lessons[0].start_time)
    const hm = (s: number) => `${p2(Math.floor(s / 3600))}:${p2(Math.floor(s / 60) % 60)}`
    const rows = lessons.map(l => { const s = t; t += len * 60; const r = { schedule_id: data.id, label: l.label, position: l.position, start_time: hm(s), end_time: hm(t) }; t += br * 60; return r })
    await run(supabase.from('lessons').insert(rows)); setSel(data.id)
  }

  // Város keresése (Open-Meteo geokódoló): a találatra kattintva mentődik a hely
  // Saját csengőhang feltöltése (a régi fájlt törli, hogy ne gyűljenek a feleslegesek)
  const dropOldSound = () => { const p = d.settings.bell_sound_url?.split('/sounds/')[1]; if (p) supabase.storage.from('sounds').remove([decodeURIComponent(p)]) }
  const uploadSound = async (f: File) => {
    if (f.size > 2 * 1024 * 1024) return setMsg('A hangfájl legfeljebb 2 MB lehet.')
    const path = `${d.id}/bell-${Date.now()}.${f.name.split('.').pop()}`   // mappa = iskola azonosító (RLS ezt ellenőrzi)
    const { error } = await supabase.storage.from('sounds').upload(path, f, { contentType: f.type })
    if (error) return setMsg('Hiba: ' + error.message)
    dropOldSound()
    await setS({ bell_sound_url: supabase.storage.from('sounds').getPublicUrl(path).data.publicUrl })
  }

  // Értesítés küldése a feliratkozott eszközökre (Supabase Edge Function, csak admin hívhatja)
  const sendPush = async (title: string, body: string) => {
    const { data: subRows, error: se } = await supabase.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('school_id', d.id)
    if (se) return setMsg('Feliratkozók lekérése nem sikerült: ' + se.message)
    if (!subRows?.length) return setMsg('Nincs feliratkozott eszköz. Nyisd meg az oldalt a telefonon, és nyomd meg az Értesítések gombot.')
    const { data, error } = await supabase.functions.invoke('send-push', { body: { school_id: d.id, title, body, url: '/', subs: subRows } })
    let detail = error?.message ?? ''
    if (error) { try { const b = await (error as any).context?.json?.(); if (b?.error) detail = b.error } catch { /* marad az általános üzenet */ } }
    const r: any = data ?? {}
    setMsg(error ? 'Értesítés hiba: ' + detail
      : r.v !== 4 && !r.sent ? 'A Supabase függvény régi verziója fut. Másold be újra a supabase/functions/send-push/index.ts tartalmát, és nyomj Deploy-t.'
      : `Értesítés elküldve: ${r.sent} / ${r.total} eszközre.` + (r.failed ? ` Sikertelen: ${r.failed} (kód: ${(r.codes ?? []).join(', ')}), ellenőrizd a VAPID kulcsokat.` : ''))
  }

  // ---- Biztonsági mentés: az iskola összes adata egy JSON fájlban ----
  const downloadBackup = () => {
    const { schedules, closed_days, countdowns, announcements, schedule_dates, changes, menus, settings } = d
    const out = {
      app: 'SuliBell', version: 1, saved_at: new Date().toISOString(), school: { id: d.id, name: d.name }, settings,
      schedules: schedules.map(({ lessons: _l, ...r }: any) => r), lessons: schedules.flatMap((s: any) => s.lessons),
      closed_days, countdowns, announcements, schedule_dates, changes, menus,
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }))
    const a = document.createElement('a'); a.href = url; a.download = `sulibell-mentes-${todayStr}.json`; a.click(); URL.revokeObjectURL(url)
    setMsg('A mentés letöltődött.')
  }
  // Visszaállítás: a mentésben lévő elemeket visszaírja/felülírja; a mentés után létrehozott elemeket NEM törli.
  const restoreBackup = async (f: File) => {
    try {
      if (f.size > 5 * 1024 * 1024) return setMsg('A mentés fájl túl nagy.')
      const b = JSON.parse(await f.text())
      if (b?.app !== 'SuliBell' || b.version !== 1 || !Array.isArray(b.schedules)) return setMsg('Ez nem SuliBell mentés.')
      if (b.school?.id !== d.id) return setMsg('Ez a mentés egy másik iskolához tartozik.')
      if (!confirm(`Visszaállítod a ${b.saved_at?.slice(0, 16).replace('T', ' ')} körüli mentést? A mentésben lévő adatok felülíródnak.`)) return
      const own = (rows: any[] = []) => rows.map(r => ({ ...r, school_id: d.id }))
      const byDay = (rows: any[] = []) => own(rows).map(({ id: _i, ...r }: any) => r)     // egyedi (iskola, nap) kulcs: az azonosító újra generálódik
      const steps: [string, any[], string][] = [
        ['schedules', own(b.schedules).map(({ lessons: _l, ...r }: any) => r), 'id'],
        ['lessons', b.lessons ?? [], 'id'], ['closed_days', byDay(b.closed_days), 'school_id,day'],
        ['countdowns', own(b.countdowns), 'id'], ['announcements', own(b.announcements), 'id'],
        ['schedule_dates', byDay(b.schedule_dates), 'school_id,day'], ['changes', own(b.changes), 'id'], ['menus', byDay(b.menus), 'school_id,day'],
      ]
      if (b.settings) {
        const { error } = await supabase.from('settings').upsert({ ...b.settings, school_id: d.id }, { onConflict: 'school_id' })
        if (error) return setMsg('Hiba (settings): ' + error.message)
      }
      if (b.school?.name) await supabase.from('schools').update({ name: b.school.name }).eq('id', d.id)
      if (b.schedules.some((s: any) => s.is_default)) await supabase.from('schedules').update({ is_default: false }).eq('school_id', d.id)   // csak egy alapértelmezett lehet
      for (const [table, rows, conflict] of steps) {
        if (!rows.length) continue
        const { error } = await supabase.from(table).upsert(rows, { onConflict: conflict })
        if (error) return setMsg(`Hiba (${table}): ${error.message}`)
      }
      setMsg('A mentés visszaállítva.'); await load()
    } catch { setMsg('A fájl nem olvasható.') }
  }

  const searchCity = async () => {
    try {
      const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(wq.trim())}&count=5&language=hu&format=json`)
      const j = await r.json(); setWres(j.results ?? []); if (!j.results) setMsg('Nincs találat.')
    } catch { setMsg('A városkeresés most nem érhető el.') }
  }

  const upload = async (f: File) => {
    const path = `${d.id}/logo-${Date.now()}.${f.name.split('.').pop()}`   // mappa = iskola azonosító (RLS ezt ellenőrzi)
    const { error } = await supabase.storage.from('logos').upload(path, f, { contentType: f.type })
    if (error) return setMsg('Hiba: ' + error.message)
    await setS({ logo_url: supabase.storage.from('logos').getPublicUrl(path).data.publicUrl })
  }

  const mergedMap = new Map<string, SongWish>()
  for (const w of [...dbWishes, ...jbPending, ...jbSongs, ...loadAllLocalSongs()]) {
    if (!w?.id || deletedWishIds.has(w.id)) continue
    const cleanTitle = cleanSongTitle(w.title)
    const prev = mergedMap.get(w.id)
    if (!prev) {
      mergedMap.set(w.id, { ...w, title: cleanTitle })
    } else {
      const isApproved = prev.approved === true || w.approved === true
      mergedMap.set(w.id, {
        ...prev,
        ...w,
        title: cleanTitle || prev.title,
        approved: isApproved,
      })
    }
  }
  const mergedWishes = Array.from(mergedMap.values()).sort((a, b) => a.at - b.at)
  const pendingWishes = mergedWishes.filter(w => w.approved === false)
  const approvedWishes = mergedWishes.filter(w => w.approved !== false)

  const menus: { id: AdminMenuId; label: string; visible: boolean; badge?: number }[] = [
    { id: 'overview', label: 'Áttekintés', visible: !isMusicDeleteOnly },
    { id: 'daily', label: 'Napi ügyek', visible: can('changes') || can('menu') || can('announcements') || can('polls') || can('push') || can('settings') },
    { id: 'schedules', label: 'Órarend és naptár', visible: can('schedules') || can('calendar') || can('settings') },
    { id: 'music', label: 'Zenegép és rádió', visible: can('videos') || can('music_mod'), badge: pendingWishes.length },
    { id: 'users', label: 'Profilok és moderáció', visible: can('videos') || can('settings'), badge: pinResetRequests.length },
    { id: 'study', label: 'Tananyagok', visible: can('announcements') || can('settings'), badge: pendingStudyCount },
    { id: 'community', label: 'Támogatók és linkek', visible: can('announcements') },
    { id: 'app', label: 'Applikáció', visible: can('settings') },
    { id: 'settings', label: 'Beállítások és kiadás', visible: can('settings') },
    { id: 'system', label: 'Jogosultságok és napló', visible: can('full') },
  ]
  const visibleMenus = menus.filter(m => m.visible)
  const curMenu = visibleMenus.find(m => m.id === activeMenu) ?? visibleMenus[0]
  const curMenuId = curMenu?.id ?? 'overview'

  return (
    <div className="admin-app">
      <aside className="admin-sidebar" aria-label="Admin menü">
        <div className="admin-brand">
          <b>Adminisztráció</b>
          <small>{d.name}</small>
          <small>Online: {online.total} fő (Web: {online.web}, TV: {online.tv})</small>
        </div>
        <nav className="admin-nav">
          {visibleMenus.map(m => (
            <button
              key={m.id}
              type="button"
              className={curMenuId === m.id ? 'active' : ''}
              onClick={() => selectMenu(m.id)}
            >
              <span>{m.label}</span>
              {typeof m.badge === 'number' && m.badge > 0 && (
                <span className="admin-nav-badge">{m.badge}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="admin-sidebar-foot">
          <a href="/">Főoldal megnyitása</a>
          {isEffectiveTestLab() && (
            <a href="/teszteles" target="_blank" rel="noreferrer">Tesztelő Labor (/teszteles)</a>
          )}
          <button type="button" onClick={() => supabase.auth.signOut()}>Kijelentkezés</button>
        </div>
      </aside>

      <main className="admin-main">
        <div className="admin-main-head">
          <h1>{curMenu?.label ?? 'Adminisztráció'}</h1>
          {perms && <span className="adm-badge warn">Korlátozott jogosultság</span>}
        </div>

        {msg && (
          <div className="admin-status" role="status">
            <span>{msg}</span>
            <button type="button" onClick={() => setMsg('')}>Bezárás</button>
          </div>
        )}

        {curMenuId === 'overview' && !isMusicDeleteOnly && (() => {
          const byDay = new Map<string, { webViews: number; webUniq: number; tvViews: number }>()
          let totalViews = 0
          let weekViews = 0
          let weekUniq = 0
          const weekAgo = addDays(todayStr, -6)
          for (const r of visitStats.rows) {
            const curRow = byDay.get(r.day) ?? { webViews: 0, webUniq: 0, tvViews: 0 }
            if (r.path === '/display') curRow.tvViews += r.views
            else { curRow.webViews += r.views; curRow.webUniq += r.unique_visitors }
            byDay.set(r.day, curRow)
            totalViews += r.views
            if (r.day >= weekAgo) { weekViews += r.views; if (r.path !== '/display') weekUniq += r.unique_visitors }
          }
          const todayRow = byDay.get(todayStr) ?? { webViews: 0, webUniq: 0, tvViews: 0 }
          const days = [...byDay.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 14)
          const pendingExtrasCount = can('settings')
            ? parseExtrasFromAnnouncements(d.announcements).items.filter(it => !it.approved).length
            : 0
          return (
            <>
              <section>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <h2>Gyors áttekintés</h2>
                  <button type="button" onClick={() => void refreshVisits()}>Frissítés</button>
                </div>
                <div className="adm-kpi-grid">
                  <div className="adm-kpi">
                    <small>Éppen online</small>
                    <b>{online.total} fő</b>
                    <small>Főoldal: {online.web} • TV: {online.tv}</small>
                  </div>
                  {!visitStats.missing && (
                    <>
                      <div className="adm-kpi">
                        <small>Mai látogatók</small>
                        <b>{todayRow.webUniq} egyedi</b>
                        <small>{todayRow.webViews} megnyitás • {todayRow.tvViews} TV</small>
                      </div>
                      <div className="adm-kpi">
                        <small>Elmúlt 7 nap</small>
                        <b>{weekUniq} egyedi</b>
                        <small>{weekViews} összes megnyitás</small>
                      </div>
                      <div className="adm-kpi">
                        <small>Rögzített összes</small>
                        <b>{totalViews} megnyitás</b>
                        <small>utolsó {byDay.size} nap</small>
                      </div>
                    </>
                  )}
                </div>
                {(pendingWishes.length > 0 || pinResetRequests.length > 0 || pendingExtrasCount > 0 || pendingStudyCount > 0 || maint.main || maint.tv) && (
                  <div className="row" style={{ gap: 8 }}>
                    {pendingWishes.length > 0 && (
                      <button type="button" onClick={() => selectMenu('music')}>
                        Jóváhagyásra váró zenék: {pendingWishes.length} db
                      </button>
                    )}
                    {pinResetRequests.length > 0 && (
                      <button type="button" onClick={() => selectMenu('users')}>
                        Függőben lévő PIN-kérelmek: {pinResetRequests.length} db
                      </button>
                    )}
                    {pendingStudyCount > 0 && (
                      <button type="button" onClick={() => selectMenu('study')}>
                        Jóváhagyásra váró tananyagok: {pendingStudyCount} db
                      </button>
                    )}
                    {pendingExtrasCount > 0 && (
                      <button type="button" onClick={() => selectMenu('settings')}>
                        Jóváhagyásra váró extrák (/extrak): {pendingExtrasCount} db
                      </button>
                    )}
                    {(maint.main || maint.tv) && (
                      <button type="button" onClick={() => selectMenu('settings')}>
                        Karbantartási képernyő aktív ({maint.main ? 'Főoldal' : ''}{maint.main && maint.tv ? ', ' : ''}{maint.tv ? 'TV' : ''})
                      </button>
                    )}
                  </div>
                )}
              </section>

              {can('ai') && <AdminAi schoolId={d.id} onDone={load} />}

              <section>
                <h2>Látogatottság (utolsó 14 nap)</h2>
                {visitStats.missing ? (
                  <p className="hint" style={{ margin: 0 }}>
                    Az élő online számláló működik. A napi statisztikához futtasd le a <code>supabase/update22.sql</code> fájlt a Supabase SQL Editorban.
                  </p>
                ) : days.length > 0 ? (
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem' }}>
                      <thead>
                        <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--adm-border)', opacity: 0.8 }}>
                          <th style={{ padding: '6px 8px' }}>Dátum</th>
                          <th style={{ padding: '6px 8px' }}>Egyedi eszköz</th>
                          <th style={{ padding: '6px 8px' }}>Főoldal megnyitás</th>
                          <th style={{ padding: '6px 8px' }}>TV (/display)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {days.map(([day, row]) => (
                          <tr key={day} style={{ borderBottom: '1px solid var(--adm-border)' }}>
                            <td style={{ padding: '6px 8px', fontWeight: day === todayStr ? 700 : 400 }}>{day === todayStr ? `${day} (ma)` : day}</td>
                            <td style={{ padding: '6px 8px' }}><b>{row.webUniq}</b></td>
                            <td style={{ padding: '6px 8px' }}>{row.webViews}</td>
                            <td style={{ padding: '6px 8px' }}>{row.tvViews}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="hint" style={{ margin: 0 }}>Még nincs rögzített napi adat.</p>
                )}
              </section>
            </>
          )
        })()}

        {curMenuId === 'daily' && (
          <>
            {can('changes') && (
              <section>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <h2>Mai változások (elmaradó órák, helyettesítés, teremváltás)</h2>
                  {(d.changes ?? []).length > 0 && (
                    <button type="button" onClick={() => confirm('Biztosan törlöd az összes rögzített változást?') && run(supabase.from('changes').delete().eq('school_id', d.id))}>
                      Összes változás törlése
                    </button>
                  )}
                </div>
                {[...(d.changes ?? [])].sort((a, b) => b.day.localeCompare(a.day)).slice(0, 20).map(c => (
                  <div className="row" key={c.id}>
                    <span>{c.day}: {c.lesson_label} – {CHG[c.kind]} {c.text}</span>
                    <button onClick={() => setChg({ day: c.day, kind: c.kind, lesson_label: c.lesson_label, text: c.text })}>Szerkesztés</button>
                    <button onClick={() => run(supabase.from('changes').delete().eq('id', c.id))}>Törlés</button>
                  </div>
                ))}
                <div className="row">
                  <input type="date" value={chg.day} onChange={e => setChg({ ...chg, day: e.target.value })} />
                  <select value={chg.kind} onChange={e => setChg({ ...chg, kind: e.target.value })}>{Object.entries(CHG).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                  <input size={8} placeholder="pl. 7. óra" value={chg.lesson_label} onChange={e => setChg({ ...chg, lesson_label: e.target.value })} />
                  <input style={{ minWidth: '14rem' }} placeholder="pl. terem 12 -> 15" value={chg.text} onChange={e => setChg({ ...chg, text: e.target.value })} />
                  <label title="Csak a mai napra szóló változásnál megy ki"><input type="checkbox" checked={chgNotify} onChange={e => setChgNotify(e.target.checked)} /> Értesítés is</label>
                  <button className="adm-btn-primary" disabled={!chg.day || !(chg.lesson_label || chg.text)} onClick={async () => {
                    await run(supabase.from('changes').insert({ school_id: d.id, ...chg }))
                    postToDiscord({
                      kind: 'change',
                      day: chg.day,
                      lesson_label: chg.lesson_label,
                      typeLabel: CHG[chg.kind] || chg.kind,
                      text: chg.text,
                    })
                    if (chgNotify && chg.day === todayStr) await sendPush(`${CHG[chg.kind]}: ${chg.lesson_label}`.replace(/: $/, ''), chg.text || chg.lesson_label)
                    setChg({ ...chg, lesson_label: '', text: '' })
                  }}>Hozzáadás</button>
                  {(chg.lesson_label || chg.text || chg.day !== todayStr) && <button type="button" onClick={() => setChg({ day: todayStr, kind: 'cancel', lesson_label: '', text: '' })}>Alaphelyzet</button>}
                </div>
              </section>
            )}

            {can('menu') && (
              <section>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <h2>Étlap (a kijelzőn az adott napon látszik)</h2>
                  {(d.menus ?? []).length > 0 && <button type="button" onClick={() => confirm('Biztosan törlöd az összes étlapot?') && run(supabase.from('menus').delete().eq('school_id', d.id))}>Összes étlap törlése</button>}
                </div>
                {[...(d.menus ?? [])].sort((a, b) => b.day.localeCompare(a.day)).slice(0, 14).map(m => (
                  <div className="row" key={m.id}>
                    <span>{m.day}: {m.text}</span>
                    <button onClick={() => setMn({ day: m.day, text: m.text })}>Szerkesztés</button>
                    <button onClick={() => run(supabase.from('menus').delete().eq('id', m.id))}>Törlés</button>
                  </div>
                ))}
                <div className="row">
                  <input type="date" value={mn.day} onChange={e => setMn({ ...mn, day: e.target.value })} />
                  <input style={{ minWidth: '18rem' }} placeholder="pl. Húsleves, rántott csirke, rizs" value={mn.text} onChange={e => setMn({ ...mn, text: e.target.value })} />
                  <button className="adm-btn-primary" disabled={!mn.day || !mn.text} onClick={async () => {
                    const day = mn.day
                    const txt = mn.text.trim()
                    await run(supabase.from('menus').upsert({ school_id: d.id, day, text: txt }, { onConflict: 'school_id,day' }))
                    postToDiscord({ kind: 'menu', day, text: txt })
                    setMn({ ...mn, text: '' })
                  }}>Mentés</button>
                  {(mn.text || mn.day !== todayStr) && <button type="button" onClick={() => setMn({ day: todayStr, text: '' })}>Alaphelyzet</button>}
                </div>
                <div className="row">
                  Ebédszünet: a(z) <input type="number" min={1} max={12} style={{ width: '4rem' }} defaultValue={d.settings.lunch_after ?? ''} key={'l' + d.settings.lunch_after}
                    onBlur={e => setS({ lunch_after: e.target.value ? Number(e.target.value) : null })} />. óra után
                  {d.settings.lunch_after !== null && <button type="button" onClick={() => setS({ lunch_after: null })}>Ebédszünet visszaállítása</button>}
                </div>
              </section>
            )}

            {can('announcements') && (
              <section>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <h2>Közlemények (főoldal és TV)</h2>
                  {(d.announcements ?? []).filter(n => !isMaintAnnouncement(n.text) && !isPartnersAnnouncement(n.text) && !isKofiAnnouncement(n.text) && !isBannedWordsAnnouncement(n.text) && !isRadioAnnouncement(n.text) && !isDjNowAnnouncement(n.text) && !isBetaAnnouncement(n.text) && !isTvDisplayAnnouncement(n.text) && !isExtrasAnnouncement(n.text) && !isAppConfigAnnouncement(n.text)).length > 0 && (
                    <button type="button" onClick={() => confirm('Biztosan törlöd az összes közleményt?') && run(supabase.from('announcements').delete().eq('school_id', d.id).not('text', 'like', '__MAINT__:%').not('text', 'like', '__PARTNERS__:%').not('text', 'like', '__KOFI__:%').not('text', 'like', '__BANNED_WORDS__:%').not('text', 'like', '__RADIO__:%').not('text', 'like', '__DJ_NOW__:%').not('text', 'like', '__BETA__:%').not('text', 'like', '__TV_DISPLAY__:%').not('text', 'like', '__EXTRAS__:%').not('text', 'like', '__APP_CONFIG__:%'))}>
                      Összes közlemény törlése
                    </button>
                  )}
                </div>
                {(d.announcements ?? []).filter(n => !isMaintAnnouncement(n.text) && !isPartnersAnnouncement(n.text) && !isKofiAnnouncement(n.text) && !isBannedWordsAnnouncement(n.text) && !isRadioAnnouncement(n.text) && !isDjNowAnnouncement(n.text) && !isBetaAnnouncement(n.text) && !isTvDisplayAnnouncement(n.text) && !isExtrasAnnouncement(n.text) && !isAppConfigAnnouncement(n.text)).map(n => (
                  <div className="row" key={n.id}>
                    <span>{n.text}{n.active_until ? ` (eddig: ${n.active_until})` : ''}</span>
                    <button onClick={() => setAn({ text: n.text, until: n.active_until ?? '' })}>Szerkesztés</button>
                    <button onClick={() => run(supabase.from('announcements').delete().eq('id', n.id))}>Törlés</button>
                  </div>
                ))}
                <div className="row">
                  <input style={{ minWidth: '18rem' }} placeholder="Közlemény szövege" value={an.text} onChange={e => setAn({ ...an, text: e.target.value })} />
                  <input type="date" title="Meddig látszódjon (üres = amíg törlöd)" value={an.until} onChange={e => setAn({ ...an, until: e.target.value })} />
                  <button className="adm-btn-primary" disabled={!an.text} onClick={async () => {
                    const txt = an.text.trim()
                    const until = an.until || null
                    await run(supabase.from('announcements').insert({ school_id: d.id, text: txt, active_until: until }))
                    postToDiscord({ kind: 'announcement', text: txt, until: until || '' })
                    setAn({ text: '', until: '' })
                  }}>Hozzáadás</button>
                  {(an.text || an.until) && <button type="button" onClick={() => setAn({ text: '', until: '' })}>Alaphelyzet</button>}
                </div>
              </section>
            )}

            {can('settings') && (
              <section>
                <h2>Kiemelt közlemény (teljes képernyős)</h2>
                <div className="row">
                  <input style={{ minWidth: '22rem' }} placeholder="pl. Tűzriadó-gyakorlat 10:00-kor" defaultValue={d.settings.alert_text} key={'a' + d.settings.alert_text} onBlur={e => e.target.value !== d.settings.alert_text && setS({ alert_text: e.target.value })} />
                  <label><input type="checkbox" checked={d.settings.alert_active} onChange={e => {
                    setS({ alert_active: e.target.checked })
                    if (e.target.checked && d.settings.alert_text) postToDiscord({ kind: 'alert', text: d.settings.alert_text })
                  }} /> Megjelenítés az egész képernyőn</label>
                  <button disabled={!d.settings.alert_text} onClick={() => {
                    sendPush('Fontos közlemény', d.settings.alert_text)
                    postToDiscord({ kind: 'alert', text: d.settings.alert_text })
                  }}>Értesítés küldése</button>
                  {(d.settings.alert_text || d.settings.alert_active) && <button type="button" onClick={() => setS({ alert_text: '', alert_active: false })}>Kikapcsolás és törlés</button>}
                </div>
              </section>
            )}

            {can('polls') && (
              <section>
                <h2>Szavazás (TV-n eredmény és QR-kód, telefonról szavaznak)</h2>
                {polls === null && <p>A szavazás még nincs bekapcsolva: futtasd le a <code>supabase/update11.sql</code> fájlt.</p>}
                {(polls ?? []).map(p => (
                  <div className="polladm" key={p.id}>
                    <b>{p.question}</b> {p.active ? '(aktív)' : '(lezárt)'}
                    <ul>{p.options.map((o: string, i: number) => <li key={i}>{o}: {pcounts[p.id]?.[i] ?? 0} szavazat</li>)}</ul>
                    <div className="row">
                      {p.active
                        ? <button onClick={() => run(supabase.from('polls').update({ active: false }).eq('id', p.id))}>Lezárás</button>
                        : <button onClick={async () => { await supabase.from('polls').update({ active: false }).eq('school_id', d.id).eq('active', true); await run(supabase.from('polls').update({ active: true }).eq('id', p.id)) }}>Újraaktiválás</button>}
                      <button onClick={() => run(supabase.from('polls').delete().eq('id', p.id))}>Törlés</button>
                    </div>
                  </div>
                ))}
                {polls !== null && (
                  <div className="row">
                    <input style={{ minWidth: '18rem' }} placeholder="Kérdés (pl. Mi legyen a pénteki szünetben?)" value={pl.q} onChange={e => setPl({ ...pl, q: e.target.value })} />
                    {pl.opts.map((o, i) => <input key={i} placeholder={`${i + 1}. válasz${i < 2 ? '' : ' (nem kötelező)'}`} value={o} onChange={e => setPl({ ...pl, opts: pl.opts.map((x, j) => j === i ? e.target.value : x) })} />)}
                    <button className="adm-btn-primary" disabled={!pl.q.trim() || pl.opts.filter(o => o.trim()).length < 2} onClick={async () => {
                      const q = pl.q.trim()
                      const opts = pl.opts.map(o => o.trim()).filter(Boolean)
                      await supabase.from('polls').update({ active: false }).eq('school_id', d.id).eq('active', true)
                      await run(supabase.from('polls').insert({ school_id: d.id, question: q, options: opts }))
                      postToDiscord({ kind: 'poll', question: q, options: opts })
                      setPl({ q: '', opts: ['', '', '', ''] })
                    }}>Új szavazás indítása</button>
                    {(pl.q || pl.opts.some(Boolean)) && <button type="button" onClick={() => setPl({ q: '', opts: ['', '', '', ''] })}>Alaphelyzet</button>}
                  </div>
                )}
              </section>
            )}

            {can('push') && (
              <section>
                <h2>Értesítések (telepített alkalmazás)</h2>
                <p>Feliratkozott eszközök: <b>{subs ?? '–'}</b>{subs === null && ' (futtasd le a supabase/update10.sql fájlt)'}</p>
                <div className="row">
                  <input placeholder="Cím (pl. Fontos)" value={pm.title} onChange={e => setPm({ ...pm, title: e.target.value })} />
                  <input style={{ minWidth: '18rem' }} placeholder="Szöveg" value={pm.body} onChange={e => setPm({ ...pm, body: e.target.value })} />
                  <button className="adm-btn-primary" disabled={!pm.title} onClick={async () => { await sendPush(pm.title, pm.body); setPm({ title: '', body: '' }) }}>Küldés mindenkinek</button>
                  {(pm.title || pm.body) && <button type="button" onClick={() => setPm({ title: '', body: '' })}>Alaphelyzet</button>}
                </div>
              </section>
            )}
          </>
        )}

        {curMenuId === 'schedules' && (
          <>
            {can('schedules') && (
              <section>
                <h2>Csengetési rendek</h2>
                <div className="row">
                  {d.schedules.map(s => <button key={s.id} className={s.id === cur?.id ? 'on' : ''} onClick={() => setSel(s.id)}>{s.name}{s.is_default ? ' (alap)' : ''}</button>)}
                  <button onClick={addSchedule}>+ Új rend</button>
                </div>
                {cur && (
                  <>
                    <div className="row">
                      <input defaultValue={cur.name} key={cur.id + cur.name} onBlur={e => e.target.value !== cur.name && run(supabase.from('schedules').update({ name: e.target.value }).eq('id', cur.id))} />
                      <button onClick={() => makeDefault(cur.id)} disabled={cur.is_default}>{cur.is_default ? 'Alapértelmezett' : 'Legyen alapértelmezett'}</button>
                      <button type="button" onClick={resetScheduleToDefault}>Alap 8 órás rend visszaállítása</button>
                      <button className="adm-btn-danger" onClick={() => confirm('Biztosan törlöd a rendet az óráival együtt?') && run(supabase.from('schedules').delete().eq('id', cur.id))}>Rend törlése</button>
                    </div>
                    <div className="row">
                      Ezeken a napokon él (üres = csak alapértelmezettként):
                      {DAYS.map((n, i) => (
                        <label key={n}>
                          <input type="checkbox" checked={cur.weekdays.includes(i + 1)}
                            onChange={e => run(supabase.from('schedules').update({ weekdays: e.target.checked ? [...cur.weekdays, i + 1].sort() : cur.weekdays.filter(x => x !== i + 1) }).eq('id', cur.id))} /> {n}
                        </label>
                      ))}
                      {cur.weekdays.length > 0 && <button type="button" onClick={() => run(supabase.from('schedules').update({ weekdays: [] }).eq('id', cur.id))}>Napok alaphelyzetbe</button>}
                    </div>
                    {lessons.map((l, i) => {
                      const def = DEFAULT_LESSONS[i]
                      return (
                        <div className="row" key={l.id}>
                          <input defaultValue={l.label} key={l.id + l.label} size={10} onBlur={e => e.target.value !== l.label && run(supabase.from('lessons').update({ label: e.target.value }).eq('id', l.id))} />
                          <input type="time" defaultValue={fmtHM(l.start_time)} key={l.id + l.start_time} onBlur={e => e.target.value !== fmtHM(l.start_time) && run(supabase.from('lessons').update({ start_time: e.target.value }).eq('id', l.id))} />
                          –<input type="time" defaultValue={fmtHM(l.end_time)} key={l.id + l.end_time} onBlur={e => e.target.value !== fmtHM(l.end_time) && run(supabase.from('lessons').update({ end_time: e.target.value }).eq('id', l.id))} />
                          {def && (l.label !== `${def[0]}. óra` || fmtHM(l.start_time) !== def[1] || fmtHM(l.end_time) !== def[2]) && (
                            <button type="button" title={`Visszaállítás: ${def[0]}. óra (${def[1]}–${def[2]})`} onClick={() => run(supabase.from('lessons').update({ label: `${def[0]}. óra`, start_time: def[1], end_time: def[2] }).eq('id', l.id))}>Alap</button>
                          )}
                          <button onClick={() => run(supabase.from('lessons').delete().eq('id', l.id))}>Törlés</button>
                          {lessons[i + 1] && <em>szünet: {Math.round((toSec(lessons[i + 1].start_time) - toSec(l.end_time)) / 60)} perc</em>}
                        </div>
                      )
                    })}
                    <div className="row">
                      <button onClick={addLesson}>+ Új óra</button>
                      <button onClick={makeShort} disabled={!lessons.length}>Rövidített rend készítése ebből</button>
                    </div>
                  </>
                )}
              </section>
            )}

            {can('calendar') && (
              <>
                <section>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <h2>Különleges napok (adott napra más csengetési rend)</h2>
                    {(d.schedule_dates ?? []).length > 0 && <button type="button" onClick={() => confirm('Biztosan visszaállítod az összes különleges napot a normál rendre?') && run(supabase.from('schedule_dates').delete().eq('school_id', d.id))}>Összes visszaállítása</button>}
                  </div>
                  {[...(d.schedule_dates ?? [])].sort((a, b) => a.day.localeCompare(b.day)).map(x => (
                    <div className="row" key={x.id}>
                      <span>{x.day}: {d.schedules.find(s => s.id === x.schedule_id)?.name ?? '?'}</span>
                      <button onClick={() => run(supabase.from('schedule_dates').delete().eq('id', x.id))}>Visszaállítás normál rendre</button>
                    </div>
                  ))}
                  <div className="row">
                    <input type="date" value={sd.day} onChange={e => setSd({ ...sd, day: e.target.value })} />
                    <select value={sd.schedule_id} onChange={e => setSd({ ...sd, schedule_id: e.target.value })}><option value="">Válassz rendet…</option>{d.schedules.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
                    <button className="adm-btn-primary" disabled={!sd.day || !sd.schedule_id} onClick={async () => { await run(supabase.from('schedule_dates').upsert({ school_id: d.id, ...sd }, { onConflict: 'school_id,day' })); setSd({ day: '', schedule_id: '' }) }}>Mentés</button>
                    {(sd.day || sd.schedule_id) && <button type="button" onClick={() => setSd({ day: '', schedule_id: '' })}>Alaphelyzet</button>}
                  </div>
                </section>

                <section>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <h2>Ünnepnapok, tanítás nélküli napok</h2>
                    {d.closed_days.length > 0 && <button type="button" onClick={() => confirm('Biztosan törlöd az összes tanítás nélküli napot?') && run(supabase.from('closed_days').delete().eq('school_id', d.id))}>Összes törlése</button>}
                  </div>
                  {d.closed_days.sort((a, b) => a.day.localeCompare(b.day)).map(c => (
                    <div className="row" key={c.id}>
                      <span>{c.day} – {c.reason}</span>
                      <button onClick={() => { setCd({ day: c.day, reason: c.reason }); setCdTo('') }}>Szerkesztés</button>
                      <button onClick={() => run(supabase.from('closed_days').delete().eq('id', c.id))}>Törlés</button>
                    </div>
                  ))}
                  <div className="row">
                    <input type="date" value={cd.day} onChange={e => setCd({ ...cd, day: e.target.value })} />
                    <input placeholder="Megnevezés" value={cd.reason} onChange={e => setCd({ ...cd, reason: e.target.value })} />
                    <label>Ig (nem kötelező) <input type="date" value={cdTo} min={cd.day} onChange={e => setCdTo(e.target.value)} /></label>
                    <button className="adm-btn-primary" disabled={!cd.day || !cd.reason} onClick={async () => {
                      const rows: { school_id: string; day: string; reason: string }[] = []
                      for (let x = cd.day, i = 0; x <= (cdTo || cd.day) && i < 120; x = addDays(x, 1), i++) rows.push({ school_id: d.id, day: x, reason: cd.reason })
                      await run(supabase.from('closed_days').upsert(rows, { onConflict: 'school_id,day' }))
                      setCd({ day: '', reason: '' }); setCdTo('')
                    }}>{cdTo && cdTo > cd.day ? 'Időszak mentése' : 'Mentés'}</button>
                    {(cd.day || cd.reason || cdTo) && <button type="button" onClick={() => { setCd({ day: '', reason: '' }); setCdTo('') }}>Mezők alaphelyzetbe</button>}
                  </div>
                  <p className="hint" style={{ marginBottom: 0 }}>Szünethez add meg az első napot, az „Ig” mezőben az utolsót (pl. Őszi szünet).</p>
                </section>

                <section>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <h2>Visszaszámlálók (szünetek, ünnepek)</h2>
                    {(d.countdowns ?? []).length > 0 && <button type="button" onClick={() => confirm('Biztosan törlöd az összes visszaszámlálót?') && run(supabase.from('countdowns').delete().eq('school_id', d.id))}>Összes törlése</button>}
                  </div>
                  {[...(d.countdowns ?? [])].sort((a, b) => (a.target_date + a.target_time).localeCompare(b.target_date + b.target_time)).map(c => (
                    <div className="row" key={c.id}>
                      <span>{c.title} ({KIND[c.kind]?.label ?? c.kind}) – {c.target_date} {c.target_time.slice(0, 5)}</span>
                      <button onClick={() => setEv({ title: c.title, kind: c.kind, date: c.target_date, time: c.target_time.slice(0, 5) })}>Szerkesztés</button>
                      <button onClick={() => run(supabase.from('countdowns').delete().eq('id', c.id))}>Törlés</button>
                    </div>
                  ))}
                  <div className="row">
                    <input placeholder="Megnevezés (pl. Nyári szünet)" value={ev.title} onChange={e => setEv({ ...ev, title: e.target.value })} />
                    <select value={ev.kind} onChange={e => setEv({ ...ev, kind: e.target.value })}>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
                    <input type="date" value={ev.date} onChange={e => setEv({ ...ev, date: e.target.value })} />
                    <input type="time" value={ev.time} onChange={e => setEv({ ...ev, time: e.target.value })} />
                    <button className="adm-btn-primary" disabled={!ev.title || !ev.date} onClick={async () => { await run(supabase.from('countdowns').insert({ school_id: d.id, title: ev.title, kind: ev.kind, target_date: ev.date, target_time: ev.time })); setEv({ title: '', kind: 'other', date: '', time: '00:00' }) }}>Hozzáadás</button>
                    {(ev.title || ev.date || ev.kind !== 'other' || ev.time !== '00:00') && <button type="button" onClick={() => setEv({ title: '', kind: 'other', date: '', time: '00:00' })}>Alaphelyzet</button>}
                  </div>
                </section>
              </>
            )}

            {can('settings') && (
              <section>
                <h2>Tanév határai</h2>
                <div className="row">
                  Tanév kezdete <input type="date" value={d.settings.year_start ?? ''} onChange={e => setS({ year_start: e.target.value || null })} />
                  vége <input type="date" value={d.settings.year_end ?? ''} onChange={e => setS({ year_end: e.target.value || null })} />
                  {(d.settings.year_start || d.settings.year_end) && <button type="button" onClick={() => setS({ year_start: null, year_end: null })}>Tanév alaphelyzetbe</button>}
                </div>
              </section>
            )}
          </>
        )}

        {curMenuId === 'music' && (can('videos') || can('music_mod')) && (() => {
          const canManageRadio = can('videos')
          const customRadioTracks = parseCustomRadioFromAnnouncements(d.announcements)
          const saveCustomRadio = async (next: RadioTrack[], okMsg: string) => {
            const res: any = await saveCustomRadioTracksToDb(d.id, next)
            if (res?.error) {
              setMsg('Hiba: ' + res.error.message)
              return false
            }
            setMsg(okMsg)
            await load()
            return true
          }
          const addWishToRadio = async (w: SongWish) => {
            if (!w.ytId) return
            const cleanTitle = cleanSongTitle(w.title)
            if (isTrackInRadio(w.ytId, customRadioTracks)) {
              setMsg(`Már szerepel a SuliRádió listájában: ${cleanTitle}`)
              return
            }
            const nextTrack: RadioTrack = {
              id: `r-custom-${w.ytId}`,
              title: cleanTitle,
              ytId: w.ytId,
              tier: 'custom',
              addedBy: w.by || undefined,
              addedAt: Date.now(),
            }
            await saveCustomRadio(
              [...customRadioTracks, nextTrack],
              `Felvéve a SuliRádió listájába: ${cleanTitle}`
            )
          }
          const addManualRadioTrack = async (e?: FormEvent) => {
            e?.preventDefault()
            const ytId = parseYouTubeId(radioForm.url)
            if (!ytId) {
              setMsg('Érvénytelen YouTube-link! Adj meg egy érvénytes YouTube URL-t.')
              return
            }
            if (isTrackInRadio(ytId, customRadioTracks)) {
              setMsg('Ez a dal már szerepel a SuliRádió listájában.')
              return
            }
            let cleanTitle = cleanSongTitle(radioForm.title.trim()).slice(0, 100)
            if (!cleanTitle) {
              setRadioBusy(true)
              try {
                const res = await fetchYouTubeTitle(ytId)
                if (res.ok && res.title) {
                  cleanTitle = cleanSongTitle(res.title)
                } else {
                  setMsg((res.error ? `${res.error} ` : '') + 'Add meg a zene címét kézzel.')
                  return
                }
              } finally {
                setRadioBusy(false)
              }
            }
            const nextTrack: RadioTrack = {
              id: `r-custom-${ytId}`,
              title: cleanTitle,
              ytId,
              tier: 'custom',
              addedAt: Date.now(),
            }
            const ok = await saveCustomRadio(
              [...customRadioTracks, nextTrack],
              `Hozzáadva a SuliRádióhoz: ${cleanTitle}`
            )
            if (ok) setRadioForm({ url: '', title: '' })
          }
          const activeYtIds = new Set(mergedWishes.map(w => w.ytId).filter(Boolean))
          const pastWishes = archivedWishes.filter(w => w.ytId && !activeYtIds.has(w.ytId))

          const approveWishItem = async (w: SongWish, alsoAddToRadio = false) => {
            const res = await approveSong(w.id, w.day)
            if (res?.error) {
              setMsg(`Elfogadási hiba: ${res.error}`)
              return
            }
            setDbWishes(prev => {
              const exists = prev.some(x => x.id === w.id)
              if (!exists) return [{ ...w, approved: true, approvedAt: Date.now(), at: Date.now() }, ...prev]
              return prev.map(x => (x.id === w.id ? { ...x, approved: true, approvedAt: Date.now(), at: Date.now() } : x))
            })
            if (alsoAddToRadio && canManageRadio && w.ytId) {
              await addWishToRadio(w)
            } else {
              setMsg(`Elfogadva a szüneti sorba: ${cleanSongTitle(w.title)}`)
            }
            notifyAllClients()
          }

          const rejectOrDeleteWish = async (w: SongWish) => {
            const res = await removeSong(w.id, w.day)
            if (res?.error) {
              setMsg(`Törlési hiba: ${res.error}`)
              return
            }
            setDeletedWishIds(prev => new Set(prev).add(w.id))
            setDbWishes(prev => prev.filter(x => x.id !== w.id))
            if (previewWishId === w.id) setPreviewWishId(null)
            setMsg(`Törölve: ${cleanSongTitle(w.title)}`)
            notifyAllClients()
          }

          const renderPreviewPlayer = (keyId: string, titleText: string, ytId: string) =>
            previewWishId === keyId ? (
              <div style={{ marginTop: 8, padding: 10, background: 'var(--adm-surface-2)', borderRadius: 8, border: '1px solid var(--adm-border)', maxWidth: 500 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <b>Előnézet: {titleText}</b>
                  <button type="button" onClick={() => setPreviewWishId(null)}>Bezárás</button>
                </div>
                <iframe
                  width="100%"
                  height="240"
                  src={`https://www.youtube-nocookie.com/embed/${ytId}?autoplay=1&controls=1&rel=0`}
                  title={titleText}
                  allow="autoplay; encrypted-media; picture-in-picture"
                  sandbox="allow-scripts allow-same-origin allow-presentation"
                  referrerPolicy="strict-origin-when-cross-origin"
                  style={{ borderRadius: 6, border: 0 }}
                />
              </div>
            ) : null

          const todayRadio = canManageRadio ? getDailyRadioPlaylist(todayStr, undefined, customRadioTracks) : []
          const allCatalog = canManageRadio ? [...customRadioTracks, ...DEFAULT_RADIO_TRACKS, ...XMAS_RADIO_TRACKS] : []

          return (
            <>
              <section>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <h2>Szüneti Zenegép moderálása</h2>
                  {mergedWishes.length > 0 && (
                    <button
                      type="button"
                      className="adm-btn-danger"
                      onClick={async () => {
                        if (!confirm('Biztosan törlöd az összes beküldött szüneti zenét?')) return
                        const res = await clearAllSongs(todayStr)
                        if (res?.error) {
                          setMsg(`Törlési hiba: ${res.error}`)
                          return
                        }
                        setDeletedWishIds(prev => {
                          const next = new Set(prev)
                          for (const w of mergedWishes) next.add(w.id)
                          return next
                        })
                        setDbWishes([])
                        setMsg('Összes zene-kívánság törölve.')
                        notifyAllClients()
                      }}
                    >
                      Összes zene törlése
                    </button>
                  )}
                </div>
                {can('settings') && (
                  <div className="row">
                    <label>
                      <input
                        type="checkbox"
                        checked={d.settings.break_videos !== false}
                        onChange={e => setS({ break_videos: e.target.checked })}
                      />{' '}
                      Szüneti zenelejátszó engedélyezése a szünetekben
                    </label>
                  </div>
                )}
                <p className="hint">
                  A főoldalon a belehallgatás le van tiltva, itt ellenőrizheted a beküldött számokat jóváhagyás előtt.
                </p>

                <div style={{ marginBottom: 14, padding: 12, borderRadius: 8, border: pendingWishes.length > 0 ? '1px solid rgba(245, 158, 11, 0.5)' : '1px solid var(--adm-border)', background: pendingWishes.length > 0 ? 'rgba(245, 158, 11, 0.06)' : 'transparent' }}>
                  <h3>Jóváhagyásra váró zenék ({pendingWishes.length} db)</h3>
                  {pendingWishes.length === 0 ? (
                    <p className="hint" style={{ margin: 0 }}>Nincs jóváhagyásra váró zene.</p>
                  ) : (
                    pendingWishes.map(w => {
                      const mediaLink = w.ytId ? `https://youtu.be/${w.ytId}` : undefined
                      const isPreviewing = previewWishId === w.id
                      const displayTitle = cleanSongTitle(w.title)
                      return (
                        <div key={`pend-${w.id}`} style={{ borderBottom: '1px solid var(--adm-border)', paddingBottom: 8, marginBottom: 8 }}>
                          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                            <div>
                              <b>{displayTitle}</b>
                              {w.vip && <span className="adm-badge warn" style={{ marginLeft: 6 }}>VIP</span>}
                              {w.by ? ` — küldte: ${w.by}` : ' — (névtelen)'}
                              {' '}• <small>{w.day}</small>
                              {mediaLink && (
                                <>
                                  {' '}• <a href={mediaLink} target="_blank" rel="noopener noreferrer">YouTube link</a>
                                </>
                              )}
                            </div>
                            <div className="row" style={{ margin: 0 }}>
                              {w.ytId && (
                                <button type="button" className={isPreviewing ? 'on' : ''} onClick={() => setPreviewWishId(isPreviewing ? null : w.id)}>
                                  {isPreviewing ? 'Előnézet bezárása' : 'Belehallgatás'}
                                </button>
                              )}
                              <button type="button" className="adm-btn-primary" onClick={() => void approveWishItem(w, false)}>
                                Elfogadás
                              </button>
                              {canManageRadio && w.ytId && (
                                <button type="button" onClick={() => void approveWishItem(w, true)}>
                                  Elfogadás + Rádióba
                                </button>
                              )}
                              <button type="button" className="adm-btn-danger" onClick={() => void rejectOrDeleteWish(w)}>
                                Elutasítás
                              </button>
                            </div>
                          </div>
                          {w.ytId && renderPreviewPlayer(w.id, displayTitle, w.ytId)}
                        </div>
                      )
                    })
                  )}
                </div>

                <h3>Elfogadott szüneti sor ({approvedWishes.length} db)</h3>
                {approvedWishes.length === 0 ? (
                  <p className="hint">Jelenleg nincs elfogadott szüneti zene a sorban.</p>
                ) : (
                  approvedWishes.map(w => {
                    const mediaLink = w.ytId ? `https://youtu.be/${w.ytId}` : undefined
                    const isPreviewing = previewWishId === w.id
                    const inRadio = isTrackInRadio(w.ytId, customRadioTracks)
                    const displayTitle = cleanSongTitle(w.title)
                    return (
                      <div key={w.id} style={{ borderBottom: '1px solid var(--adm-border)', paddingBottom: 8, marginBottom: 8 }}>
                        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                          <div>
                            <b>{displayTitle}</b>
                            {w.vip && <span className="adm-badge warn" style={{ marginLeft: 6 }}>VIP</span>}
                            {w.by ? ` — küldte: ${w.by}` : ' — (névtelen)'}
                            {' '}• <small>{w.day}</small>
                            {mediaLink && (
                              <>
                                {' '}• <a href={mediaLink} target="_blank" rel="noopener noreferrer">YouTube link</a>
                              </>
                            )}
                          </div>
                          <div className="row" style={{ margin: 0 }}>
                            {w.ytId && (
                              <button type="button" className={isPreviewing ? 'on' : ''} onClick={() => setPreviewWishId(isPreviewing ? null : w.id)}>
                                {isPreviewing ? 'Előnézet bezárása' : 'Belehallgatás'}
                              </button>
                            )}
                            {canManageRadio && w.ytId && (
                              inRadio ? (
                                <button type="button" disabled>Rádióban</button>
                              ) : (
                                <button type="button" onClick={() => void addWishToRadio(w)}>+ Rádióba</button>
                              )
                            )}
                            <button type="button" className="adm-btn-danger" onClick={() => void rejectOrDeleteWish(w)}>Törlés</button>
                          </div>
                        </div>
                        {w.ytId && renderPreviewPlayer(w.id, displayTitle, w.ytId)}
                      </div>
                    )
                  })
                )}

                {canManageRadio && pastWishes.length > 0 && (
                  <details style={{ marginTop: 10 }}>
                    <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
                      Korábban beküldött zenék ({pastWishes.length} db)
                    </summary>
                    <div style={{ maxHeight: 300, overflowY: 'auto', marginTop: 8, display: 'grid', gap: 8 }}>
                      {pastWishes.map(w => {
                        const mediaLink = w.ytId ? `https://youtu.be/${w.ytId}` : undefined
                        const isPreviewing = previewWishId === w.id
                        const inRadio = isTrackInRadio(w.ytId, customRadioTracks)
                        return (
                          <div key={`past-${w.id}-${w.ytId}`} style={{ borderBottom: '1px solid var(--adm-border)', paddingBottom: 8 }}>
                            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                              <div>
                                <b>{w.title}</b>
                                {w.by ? ` — küldte: ${w.by}` : ''}
                                {' '}• <small>{w.day}</small>
                                {mediaLink && <> • <a href={mediaLink} target="_blank" rel="noopener noreferrer">Link</a></>}
                              </div>
                              <div className="row" style={{ margin: 0 }}>
                                {w.ytId && (
                                  <button type="button" className={isPreviewing ? 'on' : ''} onClick={() => setPreviewWishId(isPreviewing ? null : w.id)}>
                                    {isPreviewing ? 'Bezárás' : 'Belehallgatás'}
                                  </button>
                                )}
                                {w.ytId && (
                                  inRadio ? <button type="button" disabled>Rádióban</button> : <button type="button" onClick={() => void addWishToRadio(w)}>+ Rádióba</button>
                                )}
                              </div>
                            </div>
                            {w.ytId && renderPreviewPlayer(w.id, w.title, w.ytId)}
                          </div>
                        )
                      })}
                    </div>
                  </details>
                )}
              </section>

              {canManageRadio && (
                <section>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <h2>SuliRádió (Auto-DJ) — {todayRadio.length} aktív dal</h2>
                    {customRadioTracks.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          confirm('Biztosan eltávolítod az összes saját felvett dalt a SuliRádióból?') &&
                          void saveCustomRadio([], 'Saját SuliRádió dalok ürítve.')
                        }
                      >
                        Saját dalok ürítése
                      </button>
                    )}
                  </div>
                  <p className="hint">
                    Ha épp nincs diák-kívánság, reggel 07:40-től, a szünetekben és 15:30-ig innen szól a zene ({todayRadio.length - customRadioTracks.length} beépített + {customRadioTracks.length} saját).
                  </p>

                  {customRadioTracks.length === 0 ? (
                    <p className="hint">Még nincs saját dal felvéve.</p>
                  ) : (
                    <div style={{ display: 'grid', gap: 6, marginBottom: 12 }}>
                      {customRadioTracks.map((tr, i) => {
                        const isPreviewing = previewWishId === tr.id
                        return (
                          <div key={tr.id} style={{ borderBottom: '1px solid var(--adm-border)', paddingBottom: 6 }}>
                            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', fontSize: '0.9rem' }}>
                              <span>
                                <b>{i + 1}.</b> {tr.title}{' '}
                                <small className="hint" style={{ margin: 0 }}>
                                  ({tr.addedBy ? `Diákajánlás: ${tr.addedBy}` : 'Admin'})
                                </small>
                              </span>
                              <div className="row" style={{ margin: 0 }}>
                                <a className="btn" href={`https://youtu.be/${tr.ytId}`} target="_blank" rel="noopener noreferrer">YouTube</a>
                                <button type="button" className={isPreviewing ? 'on' : ''} onClick={() => setPreviewWishId(isPreviewing ? null : tr.id)}>
                                  {isPreviewing ? 'Bezárás' : 'Belehallgatás'}
                                </button>
                                <button type="button" className="adm-btn-danger" onClick={() => void saveCustomRadio(customRadioTracks.filter(x => x.ytId !== tr.ytId), `Eltávolítva a SuliRádióból: ${tr.title}`)}>
                                  Eltávolítás
                                </button>
                              </div>
                            </div>
                            {renderPreviewPlayer(tr.id, tr.title, tr.ytId)}
                          </div>
                        )
                      })}
                    </div>
                  )}

                  <form className="row" onSubmit={e => void addManualRadioTrack(e)} style={{ marginBottom: 12 }}>
                    <input
                      style={{ minWidth: '15rem', flex: 1 }}
                      placeholder="YouTube-link hozzáadása (https://...)"
                      value={radioForm.url}
                      onChange={e => setRadioForm(f => ({ ...f, url: e.target.value }))}
                      disabled={radioBusy}
                    />
                    <input
                      style={{ minWidth: '14rem' }}
                      placeholder="Cím (opcionális – üresen automatikus)"
                      value={radioForm.title}
                      onChange={e => setRadioForm(f => ({ ...f, title: e.target.value }))}
                      disabled={radioBusy}
                    />
                    <button type="submit" className="adm-btn-primary" disabled={radioBusy || !radioForm.url.trim()}>
                      {radioBusy ? 'Betöltés…' : 'Hozzáadás a Rádióhoz'}
                    </button>
                  </form>

                  <details style={{ marginBottom: 8 }}>
                    <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
                      Mai aktív SuliRádió műsor ({todayRadio.length} szám — {todayStr})
                    </summary>
                    <div style={{ maxHeight: 260, overflowY: 'auto', marginTop: 8, display: 'grid', gap: 6 }}>
                      {todayRadio.map((tr, i) => (
                        <div key={tr.id} className="row" style={{ justifyContent: 'space-between', alignItems: 'center', fontSize: '0.88rem', borderBottom: '1px solid var(--adm-border)', paddingBottom: 4 }}>
                          <span>
                            <b>{i + 1}.</b> {tr.title}{' '}
                            <small className="hint" style={{ margin: 0 }}>
                              ({tr.tier === 'custom' ? `Saját${tr.addedBy ? ` • ${tr.addedBy}` : ''}` : tr.tier === 'core' ? 'Állandó' : 'Mai rotáció'})
                            </small>
                          </span>
                          <a href={`https://youtu.be/${tr.ytId}`} target="_blank" rel="noopener noreferrer">YouTube</a>
                        </div>
                      ))}
                    </div>
                  </details>

                  <details>
                    <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
                      Teljes katalógus ({DEFAULT_RADIO_TRACKS.length} alap + {XMAS_RADIO_TRACKS.length} ünnepi + {customRadioTracks.length} saját)
                    </summary>
                    <div style={{ maxHeight: 260, overflowY: 'auto', marginTop: 8, display: 'grid', gap: 6 }}>
                      {allCatalog.map((tr, i) => (
                        <div key={tr.id} className="row" style={{ justifyContent: 'space-between', alignItems: 'center', fontSize: '0.88rem', borderBottom: '1px solid var(--adm-border)', paddingBottom: 4 }}>
                          <span>
                            <b>{i + 1}.</b> {tr.title}{' '}
                            <small className="hint" style={{ margin: 0 }}>
                              ({tr.tier === 'custom' ? 'Saját' : tr.tier === 'core' ? 'Állandó' : tr.tier === 'xmas' ? 'Ünnepi' : 'Rotáló'})
                            </small>
                          </span>
                          <a href={`https://youtu.be/${tr.ytId}`} target="_blank" rel="noopener noreferrer">YouTube</a>
                        </div>
                      ))}
                    </div>
                  </details>
                </section>
              )}
            </>
          )
        })()}

        {curMenuId === 'users' && (can('videos') || can('settings')) && (
          <>
            <section>
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <div className="row" style={{ alignItems: 'center', gap: 8 }}>
                  <h2 style={{ margin: 0 }}>Játékosprofilok, rangok és 2FA / PIN kezelés</h2>
                  {pinResetRequests.length > 0 && (
                    <span className="adm-badge err">{pinResetRequests.length} PIN-kérelem</span>
                  )}
                </div>
                <div className="row" style={{ gap: 8 }}>
                  <button type="button" onClick={() => void loadProfiles()} disabled={profileBusy}>Frissítés</button>
                  {can('settings') && (
                    <button
                      type="button"
                      className="adm-btn-danger"
                      disabled={profileBusy}
                      onClick={async () => {
                        if (!confirm('Biztosan törlöd az ÖSSZES játékosprofilt, PIN-kódot és az összes napi/heti/havi aréna eredményt?')) return
                        if (!confirm('Utolsó megerősítés: minden eddigi név és pontszám véglegesen törlődik az adatbázisból!')) return
                        setProfileBusy(true)
                        try {
                          const { data, error } = await supabase.rpc('admin_reset_all_arena_and_profiles', { p_school: d.id })
                          if (error || (data as any)?.ok === false) {
                            setMsg('Hiba a nullázáskor: ' + (error?.message || (data as any)?.error || 'ismeretlen'))
                            return
                          }
                          await clearLeaderboard()
                          await loadProfiles()
                          setMsg('Minden játékosprofil és toplista nullázva.')
                        } finally {
                          setProfileBusy(false)
                        }
                      }}
                    >
                      Összes profil és toplista nullázása
                    </button>
                  )}
                </div>
              </div>
              <p className="hint">
                Diákok 4 jegyű PIN-t használnak; Admin, Moderátor, Tesztelő és Tulajdonos rangokhoz 6 jegyű PIN és e-mailes 2FA kötelező.
              </p>

              <div style={{ marginBottom: 14, padding: 12, borderRadius: 8, border: pinResetRequests.length > 0 ? '1px solid rgba(239,68,68,0.45)' : '1px solid var(--adm-border)', background: pinResetRequests.length > 0 ? 'rgba(239,68,68,0.06)' : 'transparent' }}>
                <h3>Elfelejtett PIN-kód kérelmek ({pinResetRequests.length} db)</h3>
                {pinResetRequests.length === 0 ? (
                  <p className="hint" style={{ margin: 0 }}>Nincs függőben lévő PIN-nullázási kérelem.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {pinResetRequests.map(req => (
                      <div className="row" key={req.id} style={{ justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--adm-border)', paddingBottom: 6 }}>
                        <div>
                          <b>{req.player_name}</b> • <small>{new Date(req.created_at).toLocaleString('hu-HU')}</small>
                          {req.note && <div style={{ fontSize: '0.85rem', opacity: 0.85, marginTop: 2 }}>Megjegyzés: „{req.note}”</div>}
                        </div>
                        <div className="row" style={{ margin: 0 }}>
                          <button
                            type="button"
                            className="adm-btn-primary"
                            disabled={profileBusy}
                            onClick={async () => {
                              setProfileBusy(true)
                              try {
                                const { data, error } = await supabase.rpc('admin_reset_player_pin', { p_school: d.id, p_player: req.player_id })
                                if (error || (data as any)?.ok === false) {
                                  setMsg('Hiba a PIN nullázásakor: ' + (error?.message || (data as any)?.error || 'ismeretlen'))
                                  return
                                }
                                await loadProfiles()
                                setMsg(`PIN nullázva (kérelem teljesítve): ${req.player_name}`)
                              } finally {
                                setProfileBusy(false)
                              }
                            }}
                          >
                            PIN nullázása
                          </button>
                          <button
                            type="button"
                            disabled={profileBusy}
                            onClick={async () => {
                              setProfileBusy(true)
                              try {
                                const { data, error } = await supabase.rpc('admin_dismiss_pin_reset', { p_school: d.id, p_request_id: req.id })
                                if (error || (data as any)?.ok === false) {
                                  setMsg('Hiba a kérelem elutasításakor: ' + (error?.message || (data as any)?.error || 'ismeretlen'))
                                  return
                                }
                                await loadProfiles()
                                setMsg(`PIN-kérelem elutasítva: ${req.player_name}`)
                              } finally {
                                setProfileBusy(false)
                              }
                            }}
                          >
                            Elutasítás
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="row" style={{ marginBottom: 10 }}>
                <input
                  type="text"
                  placeholder="Keresés név vagy osztály alapján..."
                  value={profileFilter}
                  onChange={e => setProfileFilter(e.target.value)}
                  style={{ maxWidth: 320, flex: '1 1 220px' }}
                />
                {(() => {
                  const myId = voterId()
                  const myProf = myId ? playerProfiles.find(p => p.player_id === myId) : undefined
                  if (!myProf || profileLinks[myProf.player_id]?.admin_user_id) return null
                  return (
                    <button
                      type="button"
                      className="adm-btn-primary"
                      disabled={profileBusy}
                      onClick={async () => {
                        setProfileBusy(true)
                        try {
                          const { data, error } = await supabase.rpc('admin_link_my_profile', { p_school: d.id, p_player: myProf.player_id, p_unlink: false })
                          if (error || (data as any)?.ok === false) {
                            setMsg('Hiba az összekapcsoláskor: ' + (error?.message || (data as any)?.error || 'ismeretlen'))
                            return
                          }
                          invalidateDirectoryCache(d.id)
                          await loadProfiles()
                          setMsg(`Profil összekapcsolva az Admin fiókoddal: ${myProf.player_name}`)
                        } finally {
                          setProfileBusy(false)
                        }
                      }}
                    >
                      Saját profilom ({myProf.player_name}) összekapcsolása
                    </button>
                  )
                })()}
              </div>

              {(() => {
                const q = profileFilter.trim().toLowerCase()
                const filtered = q ? playerProfiles.filter(p => p.player_name.toLowerCase().includes(q)) : playerProfiles
                if (filtered.length === 0) {
                  return <p className="hint">{playerProfiles.length === 0 ? 'Jelenleg még nincs mentett játékosprofil.' : 'Nincs a keresésnek megfelelő profil.'}</p>
                }
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {filtered.map(p => {
                      const pRoles = normalizeRoles(p.roles)
                      const link = profileLinks[p.player_id]
                      const isEditingStaff = staffEditPlayer === p.player_id
                      return (
                        <div key={p.player_id} style={{ borderBottom: '1px solid var(--adm-border)', paddingBottom: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                            <div className="row" style={{ margin: 0, gap: 6 }}>
                              <b>{p.player_name}</b>
                              {p.vip_tier === 'top' && <span className="adm-badge warn">Top VIP</span>}
                              {p.vip_tier === 'standard' && <span className="adm-badge">VIP</span>}
                              {link?.admin_user_id && <span className="adm-badge ok">Admin: {link.admin_email || 'fiók'}</span>}
                              {link?.has_staff_pw && !link?.admin_user_id && <span className="adm-badge">Moderátor jelszó</span>}
                              <span className={`adm-badge ${!p.has_pin ? 'warn' : has2faRole(pRoles) && link?.pin_digits !== 6 ? 'warn' : ''}`}>
                                {!p.has_pin ? 'PIN nullázva' : has2faRole(pRoles) ? (link?.pin_digits === 6 ? '6 jegyű PIN' : '4 jegyű PIN (frissül)') : '4 jegyű PIN'}
                              </span>
                              {has2faRole(pRoles) && (
                                <span className={`adm-badge ${link?.effective_2fa_email ? 'ok' : 'err'}`}>
                                  {link?.effective_2fa_email ? `2FA: ${link.effective_2fa_email}` : 'Hiányzik a 2FA email'}
                                </span>
                              )}
                              <small className="hint" style={{ margin: 0 }}>{new Date(p.updated_at).toLocaleDateString('hu-HU')}</small>
                            </div>
                            <div className="row" style={{ margin: 0, gap: 6 }}>
                              <button
                                type="button"
                                disabled={profileBusy}
                                onClick={async () => {
                                  const unlink = Boolean(link?.admin_user_id)
                                  if (unlink && !confirm(`Leválasztod az Admin fiókot "${p.player_name}" profiljáról?`)) return
                                  setProfileBusy(true)
                                  try {
                                    const { data, error } = await supabase.rpc('admin_link_my_profile', { p_school: d.id, p_player: p.player_id, p_unlink: unlink })
                                    if (error || (data as any)?.ok === false) {
                                      setMsg('Hiba: ' + (error?.message || (data as any)?.error || 'ismeretlen'))
                                      return
                                    }
                                    invalidateDirectoryCache(d.id)
                                    await loadProfiles()
                                    setMsg(unlink ? `Admin leválasztva: ${p.player_name}` : `Admin összekapcsolva: ${p.player_name}`)
                                  } finally {
                                    setProfileBusy(false)
                                  }
                                }}
                              >
                                {link?.admin_user_id ? 'Admin leválasztása' : 'Saját Admin'}
                              </button>
                              <button
                                type="button"
                                disabled={profileBusy}
                                onClick={() => {
                                  if (isEditingStaff) setStaffEditPlayer(null)
                                  else {
                                    setStaffEditPlayer(p.player_id)
                                    setStaffPwInput('')
                                    setStaffPermsInput(link?.staff_perms ?? ['videos', 'changes', 'announcements', 'menu'])
                                  }
                                }}
                              >
                                Moderátor jelszó
                              </button>
                              <button
                                type="button"
                                disabled={profileBusy}
                                onClick={() => {
                                  if (twofaEditPlayer === p.player_id) setTwofaEditPlayer(null)
                                  else {
                                    setTwofaEditPlayer(p.player_id)
                                    setTwofaEmailInput(link?.twofa_email || link?.effective_2fa_email || '')
                                  }
                                }}
                              >
                                2FA Email
                              </button>
                              <select
                                aria-label={`VIP rang: ${p.player_name}`}
                                disabled={profileBusy}
                                value={p.vip_tier || ''}
                                onChange={async e => {
                                  const nextTier = e.target.value || null
                                  setProfileBusy(true)
                                  try {
                                    const { data, error } = await supabase.rpc('admin_set_player_vip', {
                                      p_school: d.id,
                                      p_player: p.player_id,
                                      p_tier: nextTier,
                                    })
                                    if (error || (data as any)?.ok === false) {
                                      setMsg('Hiba a VIP beállításakor: ' + (error?.message || (data as any)?.error || 'ismeretlen'))
                                      return
                                    }
                                    await loadProfiles()
                                    setMsg(`VIP rang frissítve (${p.player_name}): ${nextTier === 'top' ? 'Top VIP' : nextTier === 'standard' ? 'Standard VIP' : 'Nincs VIP'}`)
                                  } finally {
                                    setProfileBusy(false)
                                  }
                                }}
                              >
                                <option value="">VIP: Nincs</option>
                                <option value="standard">Standard VIP</option>
                                <option value="top">Top VIP</option>
                              </select>
                              {p.has_pin && (
                                <button
                                  type="button"
                                  disabled={profileBusy}
                                  onClick={async () => {
                                    if (!confirm(`Nullázod "${p.player_name}" PIN-kódját?`)) return
                                    setProfileBusy(true)
                                    try {
                                      const { data, error } = await supabase.rpc('admin_reset_player_pin', { p_school: d.id, p_player: p.player_id })
                                      if (error || (data as any)?.ok === false) {
                                        setMsg('Hiba a PIN nullázásakor: ' + (error?.message || (data as any)?.error || 'ismeretlen'))
                                        return
                                      }
                                      await loadProfiles()
                                      setMsg(`PIN nullázva: ${p.player_name}`)
                                    } finally {
                                      setProfileBusy(false)
                                    }
                                  }}
                                >
                                  PIN nullázása
                                </button>
                              )}
                              <button
                                type="button"
                                className="adm-btn-danger"
                                disabled={profileBusy}
                                onClick={async () => {
                                  if (!confirm(`Biztosan törlöd "${p.player_name}" profilját ÉS az összes pontszámát a toplistákról?`)) return
                                  setProfileBusy(true)
                                  try {
                                    const { data, error } = await supabase.rpc('admin_delete_player_profile', {
                                      p_school: d.id,
                                      p_player: p.player_id,
                                      p_delete_scores: true,
                                    })
                                    if (error || (data as any)?.ok === false) {
                                      setMsg('Hiba a profil törlésekor: ' + (error?.message || (data as any)?.error || 'ismeretlen'))
                                      return
                                    }
                                    await removeLeaderEntry(p.player_id, undefined, p.player_name)
                                    await loadProfiles()
                                    setMsg(`Profil és pontszámok törölve: ${p.player_name}`)
                                  } finally {
                                    setProfileBusy(false)
                                  }
                                }}
                              >
                                Törlés
                              </button>
                            </div>
                          </div>
                          <div className="row" style={{ gap: 5, margin: 0 }}>
                            <small className="hint" style={{ margin: '0 4px 0 0' }}>Rangok:</small>
                            {PROFILE_ROLES.map(r => {
                              const has = pRoles.includes(r.id)
                              return (
                                <button
                                  key={r.id}
                                  type="button"
                                  disabled={profileBusy}
                                  className={has ? 'on' : ''}
                                  title={r.hint}
                                  style={{ padding: '3px 9px', fontSize: '0.8rem', opacity: has ? 1 : 0.6 }}
                                  onClick={async () => {
                                    const nextRoles = has ? pRoles.filter(x => x !== r.id) : [...pRoles, r.id]
                                    setProfileBusy(true)
                                    try {
                                      const { data, error } = await supabase.rpc('admin_set_player_roles', {
                                        p_school: d.id,
                                        p_player: p.player_id,
                                        p_roles: nextRoles,
                                      })
                                      if (error || (data as any)?.ok === false) {
                                        setMsg('Hiba a rang módosításakor: ' + (error?.message || (data as any)?.error || 'ismeretlen'))
                                        return
                                      }
                                      invalidateDirectoryCache(d.id)
                                      await loadProfiles()
                                      if (!has && has2faRole(nextRoles) && !link?.effective_2fa_email) {
                                        setTwofaEditPlayer(p.player_id)
                                        setTwofaEmailInput('')
                                        setMsg(`${p.player_name} stáb/tesztelő rangot kapott — add meg a 2FA e-mail címet is.`)
                                      }
                                    } finally {
                                      setProfileBusy(false)
                                    }
                                  }}
                                >
                                  {r.label}
                                </button>
                              )
                            })}
                          </div>
                          {twofaEditPlayer === p.player_id && (
                            <div className="row" style={{ padding: 8, borderRadius: 8, background: 'var(--adm-surface-2)', border: '1px solid var(--adm-border)' }}>
                              <input
                                type="email"
                                placeholder="2FA e-mail cím (pl. nev@iskola.hu)"
                                value={twofaEmailInput}
                                onChange={e => setTwofaEmailInput(e.target.value)}
                                style={{ minWidth: 240 }}
                              />
                              <button
                                type="button"
                                className="adm-btn-primary"
                                disabled={profileBusy}
                                onClick={async () => {
                                  setProfileBusy(true)
                                  try {
                                    const { data, error } = await supabase.rpc('admin_set_profile_2fa_email', {
                                      p_school: d.id,
                                      p_player: p.player_id,
                                      p_email: twofaEmailInput.trim(),
                                    })
                                    if (error || (data as any)?.ok === false) {
                                      setMsg('Hiba a 2FA email mentésekor: ' + (error?.message || (data as any)?.error || 'ismeretlen'))
                                      return
                                    }
                                    setTwofaEditPlayer(null)
                                    await loadProfiles()
                                    setMsg(twofaEmailInput.trim() ? `2FA email mentve (${p.player_name}): ${twofaEmailInput.trim()}` : `2FA egyedi email törölve (${p.player_name})`)
                                  } finally {
                                    setProfileBusy(false)
                                  }
                                }}
                              >
                                2FA Email mentése
                              </button>
                              <button type="button" onClick={() => setTwofaEditPlayer(null)}>Mégse</button>
                            </div>
                          )}
                          {isEditingStaff && (
                            <div className="row" style={{ padding: 8, borderRadius: 8, background: 'var(--adm-surface-2)', border: '1px solid var(--adm-border)' }}>
                              <input
                                type="password"
                                placeholder="Új Moderátor jelszó (min. 6 karakter)"
                                value={staffPwInput}
                                onChange={e => setStaffPwInput(e.target.value)}
                                style={{ minWidth: 220 }}
                              />
                              {([
                                ['videos', 'Zenegép + PIN'],
                                ['changes', 'Helyettesítés'],
                                ['announcements', 'Sáv'],
                                ['menu', 'Menza'],
                              ] as const).map(([area, label]) => (
                                <label key={area} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.82rem' }}>
                                  <input
                                    type="checkbox"
                                    checked={staffPermsInput.includes(area)}
                                    onChange={e => setStaffPermsInput(prev => e.target.checked ? [...prev, area] : prev.filter(x => x !== area))}
                                  />
                                  {label}
                                </label>
                              ))}
                              <button
                                type="button"
                                className="adm-btn-primary"
                                disabled={profileBusy || staffPwInput.trim().length < 6}
                                onClick={async () => {
                                  setProfileBusy(true)
                                  try {
                                    const { data, error } = await supabase.rpc('admin_set_staff_access', {
                                      p_school: d.id,
                                      p_player: p.player_id,
                                      p_staff_password: staffPwInput.trim(),
                                      p_perms: staffPermsInput,
                                      p_clear: false,
                                    })
                                    if (error || (data as any)?.ok === false) {
                                      setMsg('Hiba a moderátor jelszó mentésekor: ' + (error?.message || (data as any)?.error || 'ismeretlen'))
                                      return
                                    }
                                    setStaffEditPlayer(null)
                                    await loadProfiles()
                                    setMsg(`Moderátor gyorsjelszó beállítva: ${p.player_name}`)
                                  } finally {
                                    setProfileBusy(false)
                                  }
                                }}
                              >
                                Mentés
                              </button>
                              {link?.has_staff_pw && (
                                <button
                                  type="button"
                                  className="adm-btn-danger"
                                  disabled={profileBusy}
                                  onClick={async () => {
                                    setProfileBusy(true)
                                    try {
                                      const { data, error } = await supabase.rpc('admin_set_staff_access', {
                                        p_school: d.id,
                                        p_player: p.player_id,
                                        p_staff_password: '',
                                        p_perms: null,
                                        p_clear: true,
                                      })
                                      if (error || (data as any)?.ok === false) {
                                        setMsg('Hiba a törléskor: ' + (error?.message || (data as any)?.error || 'ismeretlen'))
                                        return
                                      }
                                      setStaffEditPlayer(null)
                                      await loadProfiles()
                                      setMsg(`Moderátor hozzáférés törölve: ${p.player_name}`)
                                    } finally {
                                      setProfileBusy(false)
                                    }
                                  }}
                                >
                                  Törlés
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )
              })()}
            </section>

            <section>
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                <h2>Szüneti Aréna és toplista moderálása</h2>
                {arenaBoard.length > 0 && (
                  <button
                    type="button"
                    className="adm-btn-danger"
                    onClick={async () => {
                      if (!confirm('Biztosan törlöd a teljes mai napi toplistát?')) return
                      await clearLeaderboard()
                      setMsg('A mai napi toplista kiürítve.')
                    }}
                  >
                    Teljes napi toplista ürítése
                  </button>
                )}
              </div>
              {arenaBoard.length === 0 ? (
                <p className="hint">Jelenleg nincs bejegyzés a mai toplistán.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {arenaBoard.map((entry, idx) => {
                    const modeShort = entry.mode === 'quiz' ? 'Kvíz' : entry.mode === 'snake' ? 'Snake' : entry.mode === 'dodge' ? 'Kitérő' : 'Reflex'
                    return (
                      <div className="row" key={`${entry.playerId}-${entry.mode}-${idx}`} style={{ justifyContent: 'space-between', borderBottom: '1px solid var(--adm-border)', paddingBottom: 6 }}>
                        <div>
                          <b>#{idx + 1} {modeShort}: {entry.name}</b> • <span>{entry.score} pont</span> • <small>{new Date(entry.at).toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' })}</small>
                        </div>
                        <button
                          type="button"
                          className="adm-btn-danger"
                          onClick={async () => {
                            if (!confirm(`Biztosan törlöd "${entry.name}" (${entry.score} pont, ${modeShort}) eredményét a toplistáról?`)) return
                            await removeLeaderEntry(entry.playerId, entry.mode, entry.name)
                            setMsg(`Törölve a toplistáról: ${entry.name}`)
                          }}
                        >
                          Törlés
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}
            </section>

            {(() => {
              const bannedWords = parseBannedWordsFromAnnouncements(d.announcements)
              const saveBanned = async (next: string[]) => {
                await run(saveBannedWordsToDb(d.id, next) as any)
              }
              const addWords = async () => {
                const parts = newBannedWord.split(/[,;\n]+/).map(s => s.trim().toLowerCase()).filter(s => s.length >= 2)
                if (parts.length === 0) return
                const merged = Array.from(new Set([...bannedWords, ...parts]))
                await saveBanned(merged)
                setNewBannedWord('')
                setMsg(`Hozzáadva ${parts.length} tiltott szó a szűrőhöz.`)
              }
              const testRes = testWordInput.trim() ? checkProfanity(testWordInput) : null
              return (
                <section>
                  <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                    <h2>Tiltott szavak szűrője (AutoMod)</h2>
                    {bannedWords.length > 0 && (
                      <button type="button" onClick={() => confirm('Biztosan törlöd az összes egyéni tiltott szót?') && saveBanned([])}>
                        Összes egyéni szó törlése
                      </button>
                    )}
                  </div>
                  <p className="hint">
                    Az ide beírt szavakat a rendszer automatikusan tiltja a beküldésekben és a toplistákon (leetspeak és *minta* támogatással).
                  </p>
                  <div className="row" style={{ marginBottom: 10 }}>
                    <input
                      style={{ minWidth: '20rem', flex: 1 }}
                      placeholder="Tiltott szavak (vesszővel elválasztva, pl. szo1, *minta*)"
                      value={newBannedWord}
                      onChange={e => setNewBannedWord(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addWords() } }}
                    />
                    <button type="button" className="adm-btn-primary" disabled={!newBannedWord.trim()} onClick={addWords}>Hozzáadás</button>
                    {newBannedWord && <button type="button" onClick={() => setNewBannedWord('')}>Törlés</button>}
                  </div>
                  {bannedWords.length === 0 ? (
                    <p className="hint">Jelenleg csak a beépített alapértelmezett szótár aktív.</p>
                  ) : (
                    <div className="row" style={{ marginBottom: 12 }}>
                      {bannedWords.map(w => (
                        <span key={w} className="adm-badge err" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          {w}
                          <button type="button" style={{ padding: '0 4px', border: 0, background: 'transparent' }} onClick={() => saveBanned(bannedWords.filter(x => x !== w))}>x</button>
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="row" style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--adm-border)' }}>
                    <input style={{ minWidth: '16rem' }} placeholder="Szűrő tesztelése (próbacím vagy név)..." value={testWordInput} onChange={e => setTestWordInput(e.target.value)} />
                    {testRes && (
                      <span className={`adm-badge ${testRes.clean ? 'ok' : 'err'}`}>
                        {testRes.clean ? 'Engedélyezett' : `Letiltva (egyezés: "${testRes.matchedWord}")`}
                      </span>
                    )}
                  </div>
                </section>
              )
            })()}
          </>
        )}

        {curMenuId === 'study' && (can('announcements') || can('settings')) && (
          <AdminStudy
            schoolId={d.id}
            items={studyState.items}
            dbReady={studyState.dbReady}
            onRefresh={loadStudy}
            setMsg={setMsg}
          />
        )}

        {curMenuId === 'community' && can('announcements') && (
          <>
            {(() => {
              const kofiCfg = parseKofiFromAnnouncements(d.announcements)
              const webhookUrl = `${import.meta.env.VITE_SUPABASE_URL || 'https://rqetnqxlkwqrrhoqlptc.supabase.co'}/functions/v1/discord-bridge`
              return (
                <section>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <h2>Ko-fi támogatás, Webhook és Discord VIP toplista</h2>
                    {kofiCfg.donors.length > 0 && (
                      <button type="button" onClick={async () => {
                        if (!confirm('Biztosan törlöd az összes támogatót a toplistáról?')) return
                        await saveKofiToDb(d.id, d.announcements ?? [], { ...kofiCfg, donors: [] })
                        setMsg('Ko-fi toplista ürítve.')
                        load()
                      }}>Toplista ürítése</button>
                    )}
                  </div>
                  <div className="row">
                    <label>
                      <input type="checkbox" checked={kofiCfg.enabled !== false} onChange={async e => {
                        const val = e.target.checked
                        await saveKofiToDb(d.id, d.announcements ?? [], { ...kofiCfg, enabled: val })
                        setMsg(val ? 'Ko-fi doboz megjelenítve a főoldalon.' : 'Ko-fi doboz elrejtve a főoldalról.')
                        load()
                      }} /> Megjelenítés a főoldalon
                    </label>
                  </div>
                  <div className="row">
                    <label>Ko-fi profil URL{' '}
                      <input placeholder="https://ko-fi.com/..." value={kfUrl || kofiCfg.url} onChange={e => setKfUrl(e.target.value)} style={{ minWidth: 260 }} />
                    </label>
                    <button type="button" onClick={async () => {
                      const nextUrl = (kfUrl || kofiCfg.url).trim() || 'https://ko-fi.com/sulibell'
                      await saveKofiToDb(d.id, d.announcements ?? [], { ...kofiCfg, url: nextUrl })
                      setMsg('Ko-fi profil URL elmentve.')
                      load()
                    }}>URL mentése</button>
                    <button type="button" onClick={() => { navigator.clipboard?.writeText(webhookUrl); setMsg('Ko-fi Webhook URL vágólapra másolva.') }}>Webhook URL másolása</button>
                  </div>
                  <div className="row" style={{ fontSize: 12, opacity: 0.85 }}>
                    <span><b>Ko-fi Webhook URL:</b> <code>{webhookUrl}</code></span>
                  </div>
                  {kofiCfg.donors.map((dn, idx) => (
                    <div className="row" key={dn.id} style={{ justifyContent: 'space-between', borderBottom: '1px solid var(--adm-border)', padding: '6px 0' }}>
                      <span>
                        <b>#{idx + 1} {dn.name}</b> — <b>{formatDonationAmount(dn.amount, dn.currency)}</b>
                        {dn.discord && <span style={{ marginLeft: 8 }}>• Discord: <code>@{dn.discord}</code></span>}
                        {dn.vip_granted && <span className="adm-badge ok" style={{ marginLeft: 8 }}>VIP kiosztva</span>}
                        {dn.message && <span style={{ marginLeft: 8, opacity: 0.75 }}>„{dn.message}”</span>}
                      </span>
                      <div className="row" style={{ margin: 0 }}>
                        <button type="button" onClick={async () => {
                          setMsg('Discord VIP rang kiosztása folyamatban…')
                          const res = await grantDiscordVipRole({ discord: dn.discord || dn.name, name: dn.name, amount: dn.amount, currency: dn.currency, message: dn.message, announce: false })
                          if (res.vipGranted) {
                            const updated = kofiCfg.donors.map(x => x.id === dn.id ? { ...x, vip_granted: true, discord: res.discordUsername || x.discord, discord_user_id: res.discordUserId || x.discord_user_id } : x)
                            await saveKofiToDb(d.id, d.announcements ?? [], { ...kofiCfg, donors: updated })
                            setMsg(`VIP Támogató rang kiosztva (@${res.discordUsername || dn.name}).`)
                            load()
                          } else {
                            setMsg('Nem található ilyen Discord tag a szerveren.')
                          }
                        }}>VIP rang kiosztása</button>
                        <button type="button" className="adm-btn-danger" onClick={async () => {
                          const updated = kofiCfg.donors.filter(x => x.id !== dn.id)
                          await saveKofiToDb(d.id, d.announcements ?? [], { ...kofiCfg, donors: updated })
                          setMsg('Támogató eltávolítva.')
                          load()
                        }}>Törlés</button>
                      </div>
                    </div>
                  ))}
                  <form className="row" style={{ marginTop: 10 }} onSubmit={async e => {
                    e.preventDefault()
                    if (!kf.name.trim()) return
                    setMsg('Támogató mentése…')
                    const amt = Math.max(0, Number(kf.amount) || 0)
                    const vipRes = await grantDiscordVipRole({ name: kf.name.trim(), amount: amt, currency: kf.currency, discord: kf.discord.trim() || undefined, message: kf.message.trim() || undefined, announce: true })
                    if (!vipRes.ok) {
                      const nextDonors = [...kofiCfg.donors, { id: `kofi_${Date.now().toString(36)}`, name: kf.name.trim(), amount: amt, currency: kf.currency, discord: kf.discord.trim() || undefined, vip_granted: !!vipRes.vipGranted, message: kf.message.trim() || undefined, date: todayStr, at: Date.now() }]
                      await saveKofiToDb(d.id, d.announcements ?? [], { ...kofiCfg, donors: nextDonors })
                    }
                    setKf({ name: '', amount: '1000', currency: 'HUF', discord: '', message: '' })
                    setMsg(vipRes.vipGranted ? 'Támogató hozzáadva + Discord VIP rang kiosztva.' : 'Támogató hozzáadva a toplistához.')
                    load()
                  }}>
                    <input placeholder="Támogató neve" value={kf.name} onChange={e => setKf({ ...kf, name: e.target.value })} required />
                    <input type="number" min="0" step="any" placeholder="Összeg" value={kf.amount} onChange={e => setKf({ ...kf, amount: e.target.value })} style={{ width: 95 }} required />
                    <select value={kf.currency} onChange={e => setKf({ ...kf, currency: e.target.value })}>
                      <option value="HUF">Ft (HUF)</option>
                      <option value="EUR">EUR</option>
                      <option value="USD">USD</option>
                    </select>
                    <input placeholder="Discord név (pl. @user)" value={kf.discord} onChange={e => setKf({ ...kf, discord: e.target.value })} />
                    <input placeholder="Rövid üzenet (opcionális)" value={kf.message} onChange={e => setKf({ ...kf, message: e.target.value })} />
                    <button className="adm-btn-primary">Támogató felvétele</button>
                  </form>
                </section>
              )
            })()}

            {(() => {
              const partners = parsePartnersFromAnnouncements(d.announcements)
              const savePartners = async (next: PartnerSite[]) => { await run(savePartnersToDb(d.id, next) as any) }
              return (
                <section>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <h2>Társoldalak és hasznos linkek</h2>
                    {partners.length > 0 && <button type="button" onClick={() => confirm('Biztosan törlöd az összes társoldalt?') && savePartners([])}>Összes törlése</button>}
                  </div>
                  {partners.map(p => (
                    <div className="row" key={p.id}>
                      <span><b>{p.name}</b> — <a href={p.url} target="_blank" rel="noopener noreferrer">{p.url}</a>{p.desc ? ` (${p.desc})` : ''}</span>
                      <button type="button" onClick={() => setPt({ icon: p.icon || PARTNER_ICON_OPTIONS[0].value, name: p.name, url: p.url, desc: p.desc || '' })}>Szerkesztés</button>
                      <button type="button" className="adm-btn-danger" onClick={() => savePartners(partners.filter(x => x.id !== p.id))}>Törlés</button>
                    </div>
                  ))}
                  <div className="row">
                    <select value={pt.icon} onChange={e => setPt({ ...pt, icon: e.target.value })} title="Kategória">
                      {PARTNER_ICON_OPTIONS.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                    </select>
                    <input placeholder="Oldal neve *" value={pt.name} onChange={e => setPt({ ...pt, name: e.target.value })} />
                    <input style={{ minWidth: '14rem' }} placeholder="Link (https://...) *" value={pt.url} onChange={e => setPt({ ...pt, url: e.target.value })} />
                    <input placeholder="Rövid leírás (opcionális)" value={pt.desc} onChange={e => setPt({ ...pt, desc: e.target.value })} />
                    <button
                      type="button"
                      className="adm-btn-primary"
                      disabled={!pt.name.trim() || !pt.url.trim()}
                      onClick={async () => {
                        const cleanUrl = /^https?:\/\//i.test(pt.url.trim()) ? pt.url.trim() : `https://${pt.url.trim()}`
                        const filtered = partners.filter(x => x.name.toLowerCase() !== pt.name.trim().toLowerCase())
                        await savePartners([...filtered, { id: `p-${Date.now().toString(36)}`, icon: pt.icon || PARTNER_ICON_OPTIONS[0].value, name: pt.name.trim(), url: cleanUrl, desc: pt.desc.trim() || undefined }])
                        setPt({ icon: PARTNER_ICON_OPTIONS[0].value, name: '', url: '', desc: '' })
                      }}
                    >
                      Mentés
                    </button>
                    {(pt.name || pt.url || pt.desc) && <button type="button" onClick={() => setPt({ icon: PARTNER_ICON_OPTIONS[0].value, name: '', url: '', desc: '' })}>Alaphelyzet</button>}
                  </div>
                </section>
              )
            })()}
          </>
        )}

        {curMenuId === 'app' && can('settings') && (() => {
          const savedApp = parseAppConfigFromAnnouncements(d.announcements)
          const curApp = appDraft ?? savedApp
          const statusLabel =
            curApp.status === 'live'
              ? 'Elérhető (APK aktív)'
              : curApp.status === 'maintenance'
                ? 'Frissítés / karbantartás'
                : 'Fejlesztés alatt (Hamarosan)'
          const saveApp = async (next: AppRemoteConfig, okText = 'Applikáció beállítások mentve.') => {
            setAppBusy(true)
            try {
              const res = await saveAppConfigToDb(d.id, next)
              if (res?.error) {
                setMsg('Hiba: ' + res.error.message)
                return
              }
              setAppDraft(null)
              setMsg(okText)
              await load()
            } finally {
              setAppBusy(false)
            }
          }
          const uploadApkFile = async (file: File) => {
            if (file.size > 50 * 1024 * 1024) {
              setMsg('Az APK fájl legfeljebb 50 MB lehet.')
              return
            }
            setAppBusy(true)
            try {
              const path = `${d.id}/sulibell-${Date.now()}.apk`
              const { error } = await supabase.storage
                .from('apps')
                .upload(path, file, { contentType: 'application/vnd.android.package-archive' })
              if (error) {
                setMsg('Hiba az APK feltöltésnél (ha hiányzik a tárhely, futtasd a supabase/update40.sql fájlt, vagy adj meg közvetlen URL-t): ' + error.message)
                return
              }
              const publicUrl = supabase.storage.from('apps').getPublicUrl(path).data.publicUrl
              const sizeMb = Math.max(1, Math.round(file.size / (1024 * 1024)))
              const next: AppRemoteConfig = {
                ...curApp,
                apkUrl: publicUrl,
                apkSizeLabel: `${sizeMb} MB`,
              }
              setAppDraft(next)
              await saveApp(next, 'APK feltöltve és link elmentve.')
            } finally {
              setAppBusy(false)
            }
          }
          return (
            <>
              <section>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <h2>Android alkalmazás kiadása és APK</h2>
                  <div className="row" style={{ margin: 0 }}>
                    <span className={`adm-badge ${curApp.status === 'live' ? 'ok' : curApp.status === 'maintenance' ? 'warn' : ''}`}>
                      {statusLabel}
                    </span>
                    <button
                      type="button"
                      disabled={appBusy}
                      onClick={() => void saveApp(DEFAULT_APP_CONFIG, 'Applikáció beállítások visszaállítva az alapértelmezettre.')}
                    >
                      Alaphelyzet visszaállítása
                    </button>
                  </div>
                </div>
                <p className="hint">
                  Itt tudod commit és újradeploy nélkül vezérelni a /telepites oldalt, az APK letöltést, valamint a natív Android app verzió- és üzenetsávját.
                </p>
                <div className="row">
                  Kiadási állapot
                  <select
                    value={curApp.status}
                    onChange={e => setAppDraft({ ...curApp, status: e.target.value as AppReleaseStatus })}
                  >
                    <option value="coming_soon">Fejlesztés alatt (Hamarosan)</option>
                    <option value="live">Elérhető (APK letöltés aktív)</option>
                    <option value="maintenance">Frissítés / karbantartás alatt</option>
                  </select>
                  Legújabb verzió
                  <input
                    size={8}
                    placeholder="1.0.0"
                    value={curApp.latestVersion}
                    onChange={e => setAppDraft({ ...curApp, latestVersion: e.target.value })}
                  />
                  Minimum verzió
                  <input
                    size={8}
                    placeholder="1.0.0"
                    value={curApp.minVersion}
                    onChange={e => setAppDraft({ ...curApp, minVersion: e.target.value })}
                  />
                  Méret
                  <input
                    size={8}
                    placeholder="pl. 24 MB"
                    value={curApp.apkSizeLabel}
                    onChange={e => setAppDraft({ ...curApp, apkSizeLabel: e.target.value })}
                  />
                </div>
                <div className="row">
                  <label>
                    <input
                      type="checkbox"
                      checked={curApp.forceUpdate}
                      onChange={e => setAppDraft({ ...curApp, forceUpdate: e.target.checked })}
                    />{' '}
                    Kötelező frissítés jelzése régi verzióknál
                  </label>
                </div>
                <div className="row">
                  APK letöltési URL
                  <input
                    style={{ minWidth: '18rem', flex: 1 }}
                    placeholder="/sulibell.apk vagy https://..."
                    value={curApp.apkUrl}
                    onChange={e => setAppDraft({ ...curApp, apkUrl: e.target.value })}
                  />
                  <label>
                    APK fájl feltöltése
                    <input
                      type="file"
                      accept=".apk,application/vnd.android.package-archive"
                      disabled={appBusy}
                      onChange={e => {
                        const f = e.target.files?.[0]
                        if (f) void uploadApkFile(f)
                        e.target.value = ''
                      }}
                    />
                  </label>
                </div>
                <div className="row">
                  <textarea
                    rows={3}
                    style={{ width: '100%', minWidth: '18rem' }}
                    placeholder="Kiadási megjegyzés / újdonságok (a /telepites oldalon és az alkalmazásban is megjelenhet)"
                    value={curApp.releaseNotes}
                    onChange={e => setAppDraft({ ...curApp, releaseNotes: e.target.value })}
                  />
                </div>
                <div className="row">
                  <button
                    type="button"
                    className="adm-btn-primary"
                    disabled={appBusy}
                    onClick={() => void saveApp(curApp)}
                  >
                    Beállítások mentése
                  </button>
                </div>
              </section>

              <section>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <h2>Telepítési oldal (/telepites) megjelenése</h2>
                  <a className="btn" href="/telepites" target="_blank" rel="noopener noreferrer">
                    Oldal megnyitása (/telepites)
                  </a>
                </div>
                <div className="row">
                  Hamarosan szöveg
                  <input
                    style={{ minWidth: '20rem', flex: 1 }}
                    value={curApp.comingSoonText}
                    onChange={e => setAppDraft({ ...curApp, comingSoonText: e.target.value })}
                  />
                </div>
                <div className="row">
                  Telepítési segédszöveg
                  <input
                    style={{ minWidth: '20rem', flex: 1 }}
                    value={curApp.installHint}
                    onChange={e => setAppDraft({ ...curApp, installHint: e.target.value })}
                  />
                </div>
                <div className="row">
                  Karbantartási szöveg
                  <input
                    style={{ minWidth: '20rem', flex: 1 }}
                    value={curApp.maintenanceText}
                    onChange={e => setAppDraft({ ...curApp, maintenanceText: e.target.value })}
                  />
                </div>
                <div className="row">
                  <label>
                    <input
                      type="checkbox"
                      checked={curApp.pwaEnabled}
                      onChange={e => setAppDraft({ ...curApp, pwaEnabled: e.target.checked })}
                    />{' '}
                    Böngészős (PWA) telepítési útmutató megjelenítése
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={curApp.showDesktopApk}
                      onChange={e => setAppDraft({ ...curApp, showDesktopApk: e.target.checked })}
                    />{' '}
                    Android APK doboz megjelenítése asztali gépen is
                  </label>
                </div>
                <div className="row">
                  <button
                    type="button"
                    className="adm-btn-primary"
                    disabled={appBusy}
                    onClick={() => void saveApp(curApp)}
                  >
                    Mentés
                  </button>
                </div>
              </section>

              <section>
                <h2>Alkalmazáson belüli üzenetsáv és push értesítés</h2>
                <div className="row">
                  <label>
                    <input
                      type="checkbox"
                      checked={curApp.inAppBannerEnabled}
                      onChange={e => setAppDraft({ ...curApp, inAppBannerEnabled: e.target.checked })}
                    />{' '}
                    Üzenetsáv megjelenítése a natív Android app főképernyőjén
                  </label>
                </div>
                <div className="row">
                  Üzenet szövege
                  <input
                    style={{ minWidth: '20rem', flex: 1 }}
                    placeholder="pl. Elérhető az új SuliBell Android frissítés."
                    value={curApp.inAppBannerText}
                    onChange={e => setAppDraft({ ...curApp, inAppBannerText: e.target.value })}
                  />
                  <button
                    type="button"
                    className="adm-btn-primary"
                    disabled={appBusy}
                    onClick={() => void saveApp(curApp)}
                  >
                    Mentés
                  </button>
                </div>
                <div className="row">
                  <span>Feliratkozott Web Push eszközök: <b>{subs === null ? '…' : `${subs} db`}</b></span>
                </div>
                <div className="row">
                  <input
                    placeholder="Értesítés címe"
                    value={appPush.title}
                    onChange={e => setAppPush({ ...appPush, title: e.target.value })}
                  />
                  <input
                    style={{ minWidth: '18rem', flex: 1 }}
                    placeholder="Értesítés szövege (pl. Megjelent a SuliBell v1.1)"
                    value={appPush.body}
                    onChange={e => setAppPush({ ...appPush, body: e.target.value })}
                  />
                  <button
                    type="button"
                    disabled={!appPush.title.trim() || !appPush.body.trim()}
                    onClick={async () => {
                      await sendPush(appPush.title.trim(), appPush.body.trim())
                      setAppPush({ ...appPush, body: '' })
                    }}
                  >
                    Értesítés küldése
                  </button>
                </div>
              </section>
            </>
          )
        })()}

        {curMenuId === 'settings' && can('settings') && (
          <>
            <section>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <h2>Általános beállítások</h2>
                <button type="button" onClick={() => confirm('Visszaállítod az általános beállításokat az alapértelmezettre?') && setS({ timezone: 'Europe/Budapest', theme: 'dark', sound_enabled: false, tv_show_seconds: false, tv_show_next: true, tv_show_qr: true, tv_scale: 100, rest_mode: true, ask_enabled: false })}>
                  Alapbeállítások visszaállítása
                </button>
              </div>
              <div className="row">Iskola neve (csak adminban) <input defaultValue={d.name} key={d.name} onBlur={e => e.target.value !== d.name && run(supabase.from('schools').update({ name: e.target.value }).eq('id', d.id))} /></div>
              <div className="row">
                Időzóna <select value={d.settings.timezone} onChange={e => setS({ timezone: e.target.value })}>{ZONES.map(z => <option key={z}>{z}</option>)}</select>
                Téma <select value={d.settings.theme} onChange={e => setS({ theme: e.target.value })}><option value="dark">Sötét</option><option value="light">Világos</option></select>
              </div>
              <div className="row">
                <label><input type="checkbox" checked={d.settings.sound_enabled} onChange={e => setS({ sound_enabled: e.target.checked })} /> Csengetési hang</label>
                <label><input type="checkbox" checked={!!d.settings.ask_enabled} onChange={e => setS({ ask_enabled: e.target.checked })} /> AI-asszisztens az oldalon</label>
                <label><input type="checkbox" checked={d.settings.rest_mode !== false} onChange={e => setS({ rest_mode: e.target.checked })} /> Pihenő mód</label>
                <button onClick={async () => { await enableAudio(); ring(d.settings.bell_sound_url, 'default', 'in') }}>Becsengő próba</button>
                <button onClick={async () => { await enableAudio(); ring(d.settings.bell_sound_url, 'default', 'out') }}>Kicsengő próba</button>
              </div>
              <div className="row">
                Csengőhang: <b>{d.settings.bell_sound_url ? 'saját fájl' : 'alapértelmezett'}</b>
                <input type="file" accept="audio/mpeg,audio/ogg,audio/wav,audio/mp4,audio/aac,audio/webm,.mp3,.ogg,.wav,.m4a" onChange={e => e.target.files?.[0] && uploadSound(e.target.files[0])} />
                {d.settings.bell_sound_url && <button onClick={() => { dropOldSound(); setS({ bell_sound_url: null }) }}>Alapértelmezett hang</button>}
              </div>
              <div className="row">
                Logó <img className="logo" src={resolveBrandLogoUrl(d.settings.logo_url)} alt="" />
                <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg" onChange={e => e.target.files?.[0] && upload(e.target.files[0])} />
                {d.settings.logo_url && !isLegacyDefaultLogoUrl(d.settings.logo_url) && <button onClick={() => setS({ logo_url: null })}>Alapértelmezett logó</button>}
              </div>
              <div className="row">
                TV-mód:
                <label><input type="checkbox" checked={d.settings.tv_show_seconds} onChange={e => setS({ tv_show_seconds: e.target.checked })} /> másodperc az órán</label>
                <label><input type="checkbox" checked={d.settings.tv_show_next} onChange={e => setS({ tv_show_next: e.target.checked })} /> következő óra</label>
                <label><input type="checkbox" checked={d.settings.tv_show_qr !== false} onChange={e => setS({ tv_show_qr: e.target.checked })} /> telepítési link (/telepites)</label>
                <label>méret <input type="number" min={50} max={150} step={10} defaultValue={d.settings.tv_scale} key={d.settings.tv_scale} onBlur={e => setS({ tv_scale: Math.min(150, Math.max(50, +e.target.value || 100)) })} /> %</label>
                {d.settings.tv_scale !== 100 && <button type="button" onClick={() => setS({ tv_scale: 100 })}>100%</button>}
              </div>
              <div className="row">
                Oldal verziója <input size={8} placeholder="pl. 5.15" defaultValue={d.settings.site_version ?? ''} key={'v' + d.settings.site_version}
                  onBlur={async e => {
                    const newVer = e.target.value.trim()
                    if (newVer !== (d.settings.site_version ?? '')) {
                      await setS({ site_version: newVer })
                      if (newVer) {
                        postToDiscord({ kind: 'version', version: newVer, note: d.settings.version_note || '' })
                        setMsg('Verziófrissítés (v' + newVer + ') elküldve a Discord csatornába.')
                      }
                    }
                  }} />
                Megjegyzés <input style={{ minWidth: '18rem' }} placeholder="Rövid leírás a láblécben" defaultValue={d.settings.version_note ?? ''} key={'n' + d.settings.version_note}
                  onBlur={e => e.target.value !== (d.settings.version_note ?? '') && setS({ version_note: e.target.value })} />
                <button type="button" onClick={async () => {
                  const ver = d.settings.site_version || '1.0.0'
                  const note = d.settings.version_note || ''
                  const ok = await postToDiscord({ kind: 'version', version: ver, note })
                  setMsg(ok ? 'Verziófrissítés (v' + ver + ') közzétéve Discordon.' : 'Nem sikerült elküldeni a Discordra.')
                }}>Közzététel Discordon</button>
                {d.settings.version_note && <button type="button" onClick={() => setS({ version_note: '' })}>Megjegyzés törlése</button>}
              </div>
            </section>

            {(() => {
              const tvCfg = parseTvDisplayFromAnnouncements(d.announcements)
              const patchTv = async (patch: Partial<TvDisplayConfig>) => {
                await run(saveTvDisplayToDb(d.id, { ...tvCfg, ...patch }) as any)
              }
              const isDefaultTv =
                tvCfg.skin === DEFAULT_TV_DISPLAY.skin &&
                tvCfg.theme === DEFAULT_TV_DISPLAY.theme &&
                tvCfg.snow === DEFAULT_TV_DISPLAY.snow &&
                tvCfg.holidayDecor === DEFAULT_TV_DISPLAY.holidayDecor &&
                tvCfg.santaFrame === DEFAULT_TV_DISPLAY.santaFrame &&
                tvCfg.potato === DEFAULT_TV_DISPLAY.potato
              return (
                <section>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <h2>Folyosói kijelző (/display) megjelenése</h2>
                    {!isDefaultTv && (
                      <button type="button" onClick={() => patchTv(DEFAULT_TV_DISPLAY)}>
                        Alapértelmezett TV-megjelenés
                      </button>
                    )}
                  </div>
                  <p className="hint">
                    A folyosói kijelző kizárólag ezeket a központi beállításokat használja, és figyelmen kívül hagyja a helyi böngészőben beállított egyéni vagy VIP témákat.
                  </p>
                  <div className="row">
                    Színpaletta (skin)
                    <select value={tvCfg.skin} onChange={e => patchTv({ skin: e.target.value as TvSkinMode })}>
                      <option value="auto">Automatikus (ünnepi időszakban karácsonyi, amúgy neonzöld)</option>
                      <option value="neon">Klasszikus neonzöld</option>
                      <option value="christmas">Karácsonyi</option>
                      <option value="aurora">Északi fény (Aurora)</option>
                      <option value="gingerbread">Mézeskalács</option>
                      <option value="cyberpunk-purple">Cyberpunk lila</option>
                      <option value="blood-red">Vérvörös</option>
                      <option value="oled-black">Tiszta OLED fekete</option>
                      <option value="gold-vip">Arany VIP</option>
                    </select>
                    Fényerő mód
                    <select value={tvCfg.theme} onChange={e => patchTv({ theme: e.target.value as TvThemeOverride })}>
                      <option value="inherit">Általános téma követése</option>
                      <option value="dark">Mindig sötét</option>
                      <option value="light">Mindig világos</option>
                    </select>
                    Hóesés
                    <select value={tvCfg.snow} onChange={e => patchTv({ snow: e.target.value as TvSnowMode })}>
                      <option value="auto">Automatikus (nov. 29. – dec. 26.)</option>
                      <option value="on">Bekapcsolva</option>
                      <option value="off">Kikapcsolva</option>
                    </select>
                  </div>
                  <div className="row">
                    <label>
                      <input type="checkbox" checked={tvCfg.holidayDecor} onChange={e => patchTv({ holidayDecor: e.target.checked })} />
                      Ünnepi díszek karácsonyi skinben (sapka, zokni, figurák, szán)
                    </label>
                    <label>
                      <input type="checkbox" checked={tvCfg.santaFrame} onChange={e => patchTv({ santaFrame: e.target.checked })} />
                      Ünnepi piros-arany keret a visszaszámláló körül
                    </label>
                    <label>
                      <input type="checkbox" checked={tvCfg.potato} onChange={e => patchTv({ potato: e.target.checked })} />
                      Gyenge TV / Mini-PC mód (nehéz animációk és effektek kikapcsolása)
                    </label>
                  </div>
                  <div className="row">
                    <a className="btn" href="/display" target="_blank" rel="noopener noreferrer">Kijelző megnyitása (/display)</a>
                  </div>
                </section>
              )
            })()}

            {(() => {
              const savedExtras = parseExtrasFromAnnouncements(d.announcements)
              const curExtras = extrasDraft ?? savedExtras
              const saveExtras = async (next: ExtrasConfig, okText = 'Extrák oldal mentve.') => {
                setExtrasBusy(true)
                try {
                  const res = await saveExtrasToDb(d.id, next)
                  if (res?.error) {
                    setMsg('Hiba: ' + res.error.message)
                    return
                  }
                  setExtrasDraft(null)
                  setMsg(okText)
                  await load()
                } finally {
                  setExtrasBusy(false)
                }
              }
              const uploadExtrasImage = async (file: File) => {
                setExtrasBusy(true)
                try {
                  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg'
                  const path = `${d.id}/extras-${Date.now()}.${ext}`
                  const { error } = await supabase.storage.from('extras').upload(path, file, { contentType: file.type })
                  if (error) {
                    setMsg('Hiba a képfeltöltésnél: ' + error.message)
                    return
                  }
                  const publicUrl = supabase.storage.from('extras').getPublicUrl(path).data.publicUrl
                  const next = { ...curExtras, imageUrl: publicUrl }
                  setExtrasDraft(next)
                  await saveExtras(next, 'Extrák kép feltöltve és mentve.')
                } finally {
                  setExtrasBusy(false)
                }
              }
              return (
                <section>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <h2>Extrák oldal (/extrak) tartalma</h2>
                    <button
                      type="button"
                      disabled={extrasBusy}
                      onClick={() => void saveExtras(DEFAULT_EXTRAS_CONFIG, 'Extrák oldal visszaállítva az alapértelmezettre.')}
                    >
                      Alaphelyzet visszaállítása
                    </button>
                  </div>
                  <p className="hint">
                    Itt tudod commit és újratelepítés nélkül azonnal módosítani a /extrak oldal feliratait és képét.
                  </p>
                  <div className="row">
                    Felső jelvény
                    <input
                      placeholder="Üresen hagyva rejtve marad"
                      value={curExtras.badge}
                      onChange={e => setExtrasDraft({ ...curExtras, badge: e.target.value })}
                    />
                    Főcím
                    <input
                      value={curExtras.title}
                      onChange={e => setExtrasDraft({ ...curExtras, title: e.target.value })}
                    />
                  </div>
                  <div className="row">
                    <textarea
                      rows={3}
                      style={{ width: '100%', minWidth: '18rem' }}
                      placeholder="Leírás / felirat"
                      value={curExtras.subtitle}
                      onChange={e => setExtrasDraft({ ...curExtras, subtitle: e.target.value })}
                    />
                  </div>
                  <div className="row">
                    Kép URL
                    <input
                      style={{ minWidth: '18rem', flex: 1 }}
                      placeholder="https://... vagy /extrak-sneak-peek.jpg (üres = nincs kép)"
                      value={curExtras.imageUrl}
                      onChange={e => setExtrasDraft({ ...curExtras, imageUrl: e.target.value })}
                    />
                    <label>
                      Kép feltöltése
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        disabled={extrasBusy}
                        onChange={e => {
                          const f = e.target.files?.[0]
                          if (f) void uploadExtrasImage(f)
                          e.target.value = ''
                        }}
                      />
                    </label>
                  </div>
                  <div className="row">
                    Kép alatti segédszöveg
                    <input
                      style={{ minWidth: '16rem', flex: 1 }}
                      placeholder="Üresen hagyva rejtve marad"
                      value={curExtras.imageCaption}
                      onChange={e => setExtrasDraft({ ...curExtras, imageCaption: e.target.value })}
                    />
                  </div>
                  {curExtras.imageUrl && (
                    <div className="row">
                      <img
                        src={curExtras.imageUrl}
                        alt="Extrák előnézet"
                        style={{ maxHeight: 110, borderRadius: 8, border: '1px solid var(--adm-border)' }}
                      />
                    </div>
                  )}
                  <div className="row">
                    <button
                      type="button"
                      className="adm-btn-primary"
                      disabled={extrasBusy}
                      onClick={() => void saveExtras(curExtras)}
                    >
                      Mentés
                    </button>
                    {curExtras.imageUrl !== DEFAULT_EXTRAS_IMAGE && (
                      <button
                        type="button"
                        disabled={extrasBusy}
                        onClick={() => setExtrasDraft({ ...curExtras, imageUrl: DEFAULT_EXTRAS_IMAGE })}
                      >
                        Alapértelmezett kép
                      </button>
                    )}
                    {curExtras.imageUrl !== '' && (
                      <button
                        type="button"
                        disabled={extrasBusy}
                        onClick={() => setExtrasDraft({ ...curExtras, imageUrl: '' })}
                      >
                        Kép elrejtése
                      </button>
                    )}
                    <a className="btn" href="/extrak" target="_blank" rel="noopener noreferrer">
                      Oldal megnyitása (/extrak)
                    </a>
                  </div>
                  <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--adm-border)', display: 'grid', gap: 10 }}>
                    <div className="row" style={{ justifyContent: 'space-between', margin: 0 }}>
                      <b>Feltöltött nyomtatható fájlok és jóváhagyás</b>
                      <div className="row" style={{ gap: 8, margin: 0 }}>
                        {curExtras.items.some(it => !it.approved) && (
                          <button
                            type="button"
                            className="adm-btn-primary"
                            disabled={extrasBusy}
                            onClick={() => void saveExtras({
                              ...curExtras,
                              items: curExtras.items.map(it => ({ ...it, approved: true })),
                            }, 'Minden extra fájl jóváhagyva és közzétéve.')}
                          >
                            Összes jóváhagyása
                          </button>
                        )}
                        {curExtras.items.some(it => it.approved) && (
                          <button
                            type="button"
                            disabled={extrasBusy}
                            onClick={() => void saveExtras({
                              ...curExtras,
                              items: curExtras.items.map(it => ({ ...it, approved: false })),
                            }, 'Minden extra fájl elrejtve a /extrak oldalról.')}
                          >
                            Összes elrejtése
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="row" style={{ margin: 0 }}>
                      <label>
                        <input
                          type="checkbox"
                          checked={curExtras.hideSneakPeekWhenLive}
                          disabled={extrasBusy}
                          onChange={e => setExtrasDraft({ ...curExtras, hideSneakPeekWhenLive: e.target.checked })}
                        />{' '}
                        Előzetes (sneak peek) kép és Hamarosan felirat automatikus elrejtése, ha van jóváhagyott fájl
                      </label>
                    </div>
                    <div style={{ display: 'grid', gap: 8 }}>
                      {curExtras.items.map(item => (
                        <div
                          key={item.id}
                          className="row"
                          style={{
                            justifyContent: 'space-between',
                            padding: '10px 12px',
                            borderRadius: 8,
                            border: '1px solid var(--adm-border)',
                            background: 'var(--adm-surface-2)',
                            margin: 0,
                          }}
                        >
                          <div style={{ display: 'grid', gap: 2, minWidth: 220, flex: 1 }}>
                            <b>{item.title}</b>
                            <small className="hint" style={{ margin: 0 }}>{item.category} • {item.format}</small>
                            <small className="hint" style={{ margin: 0 }}>{item.description}</small>
                          </div>
                          <div className="row" style={{ gap: 8, margin: 0 }}>
                            <span className={`adm-badge ${item.approved ? 'ok' : 'warn'}`}>
                              {item.approved ? 'Jóváhagyva (éles)' : 'Jóváhagyásra vár (rejtett)'}
                            </span>
                            <a className="btn" href={item.fileUrl} target="_blank" rel="noopener noreferrer">
                              Előnézet
                            </a>
                            <button
                              type="button"
                              className={item.approved ? '' : 'adm-btn-primary'}
                              disabled={extrasBusy}
                              onClick={() => void saveExtras({
                                ...curExtras,
                                items: curExtras.items.map(it => it.id === item.id ? { ...it, approved: !it.approved } : it),
                              }, !item.approved ? `${item.title} jóváhagyva és közzétéve.` : `${item.title} elrejtve a /extrak oldalról.`)}
                            >
                              {item.approved ? 'Elrejtés az oldalról' : 'Jóváhagyás és közzététel'}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </section>
              )
            })()}

            <section>
              <h2>Időjárás a kijelzőn</h2>
              <div className="row">
                <label><input type="checkbox" checked={d.settings.weather_enabled} onChange={e => setS({ weather_enabled: e.target.checked })} /> Megjelenítés</label>
                Jelenlegi hely: <b>{d.settings.weather_city}</b>
                {d.settings.weather_city !== 'Budapest' && <button type="button" onClick={() => setS({ weather_city: 'Budapest', weather_lat: 47.4979, weather_lon: 19.0402 })}>Alaphelyzet (Budapest)</button>}
              </div>
              <div className="row">
                <input placeholder="Város keresése (pl. Szekszárd)" value={wq} onChange={e => setWq(e.target.value)} />
                <button disabled={!wq.trim()} onClick={searchCity}>Keresés</button>
              </div>
              <div className="row">{wres.map((r, i) => <button key={i} onClick={() => { setS({ weather_city: r.name, weather_lat: r.latitude, weather_lon: r.longitude }); setWres([]); setWq('') }}>{r.name}{r.admin1 ? `, ${r.admin1}` : ''} ({r.country})</button>)}</div>
            </section>

            <section>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <h2>Frissítés / Karbantartás képernyő</h2>
                {(maint.main || maint.tv) && (
                  <button type="button" onClick={async () => {
                    const { error } = await updateMaint({ main: false, tv: false })
                    setMsg(error ? 'Hiba: ' + error.message : 'Frissítés képernyő kikapcsolva mindenhol.')
                    await load()
                  }}>Kikapcsolás mindenhol</button>
                )}
              </div>
              <p className="hint">
                Bekapcsoláskor a felhasználóknál 10 másodperces visszaszámláló után megjelenik a „Frissítés folyamatban…” ablak.
              </p>
              <div className="row">
                <label>
                  <input type="checkbox" checked={maint.main} onChange={async e => {
                    const val = e.target.checked
                    const { error } = await updateMaint({ main: val })
                    setMsg(error ? 'Hiba: ' + error.message : val ? 'Főoldal frissítés elindítva.' : 'Főoldal frissítés kikapcsolva.')
                    await load(!val)
                  }} /> Főoldal (/)
                </label>
                <label>
                  <input type="checkbox" checked={maint.tv} onChange={async e => {
                    const val = e.target.checked
                    const { error } = await updateMaint({ tv: val })
                    setMsg(error ? 'Hiba: ' + error.message : val ? 'Display (/display) frissítés elindítva.' : 'Display frissítés kikapcsolva.')
                    await load(!val)
                  }} /> Display (/display)
                </label>
                {(!maint.main || !maint.tv) && (
                  <button type="button" onClick={async () => {
                    const { error } = await updateMaint({ main: true, tv: true })
                    setMsg(error ? 'Hiba: ' + error.message : 'Frissítés elindítva a főoldalon és a Display-en.')
                    await load(false)
                  }}>Mindkettő bekapcsolása</button>
                )}
              </div>
              <div className="row">
                Megjelenő üzenet:{' '}
                <input style={{ minWidth: '24rem' }} placeholder={DEFAULT_MAINT.text} defaultValue={maint.text} key={'mt-' + maint.text}
                  onBlur={async e => {
                    const txt = e.target.value.trim() || DEFAULT_MAINT.text
                    if (txt !== maint.text) {
                      const { error } = await updateMaint({ text: txt })
                      setMsg(error ? 'Hiba: ' + error.message : 'Frissítési üzenet mentve.')
                      await load(false)
                    }
                  }} />
                {maint.text !== DEFAULT_MAINT.text && <button type="button" onClick={async () => { await updateMaint({ text: DEFAULT_MAINT.text }); setMsg('Alapértelmezett üzenet visszaállítva.'); await load(false) }}>Alapértelmezett szöveg</button>}
              </div>
            </section>

            {(() => {
              const liveBetaIds = parseBetaLiveIds(d.announcements)
              const toggleBetaLive = async (id: string, enable: boolean) => {
                const nextSet = new Set(liveBetaIds)
                if (enable) nextSet.add(id)
                else nextSet.delete(id)
                const res = await saveBetaLiveIds(d.id, Array.from(nextSet))
                if (!res.ok) {
                  setMsg('Hiba a béta mentésekor: ' + (res.error ?? 'ismeretlen hiba'))
                  return
                }
                setMsg(enable ? 'Funkció élesítve a főoldalon mindenkinek.' : 'Funkció visszaállítva csak /teszteles módba.')
                await load(true)
              }
              return (
                <section>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <h2>Béta funkciók és fokozatos élesítés</h2>
                    <a className="btn" href="/teszteles">Tesztelő Labor (/teszteles)</a>
                  </div>
                  <p className="hint">
                    Az új fejlesztések alapból először csak a <code>/teszteles</code> oldalon jelennek meg. Ha készen állnak, itt 1 kattintással élesíthetők a főoldalon is.
                  </p>
                  <div style={{ display: 'grid', gap: 10 }}>
                    {BETA_FEATURES.map(f => {
                      const isLive = liveBetaIds.has(f.id) || f.defaultLive
                      return (
                        <div key={f.id} className="row" style={{ justifyContent: 'space-between', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'var(--adm-surface-2)' }}>
                          <div style={{ display: 'grid', gap: 2 }}>
                            <b>{f.title} <small style={{ opacity: 0.7 }}>({f.id})</small></b>
                            <small className="hint" style={{ margin: 0 }}>{f.desc}</small>
                          </div>
                          <div className="row" style={{ gap: 8, margin: 0 }}>
                            <span className={`adm-badge ${isLive ? 'ok' : ''}`}>
                              {isLive ? 'Éles a főoldalon' : 'Csak /teszteles'}
                            </span>
                            <button type="button" onClick={() => toggleBetaLive(f.id, !isLive)}>
                              {isLive ? 'Vissza csak tesztre' : 'Élesítés a főoldalra'}
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </section>
              )
            })()}
          </>
        )}

        {curMenuId === 'system' && can('full') && (
          <>
            <Members sid={d.id} />

            <section>
              <h2>Biztonsági mentés</h2>
              <p className="hint">
                Az iskola összes adata (rendek, órák, ünnepnapok, visszaszámlálók, közlemények, étlap, beállítások) egy JSON fájlban.
              </p>
              <div className="row">
                <button onClick={downloadBackup}>Mentés letöltése</button>
                <label className="btn">Visszaállítás fájlból<input type="file" accept="application/json,.json" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) restoreBackup(f) }} /></label>
              </div>
            </section>

            <section>
              <h2>Módosítási napló (utolsó 100)</h2>
              {log === null && <p>A napló még nincs bekapcsolva: futtasd le a <code>supabase/update5.sql</code> fájlt.</p>}
              {log && log.length === 0 && <p className="hint">Még nincs bejegyzés.</p>}
              <ul className="audit">
                {(log ?? []).map(r => (
                  <li key={r.id}>
                    <time>{new Date(r.created_at).toLocaleString('hu-HU', { timeZone: 'Europe/Budapest', dateStyle: 'short', timeStyle: 'medium' })}</time>
                    <b>{r.user_email ?? 'SQL / rendszer'}</b>
                    <span>{ACT[r.action]} ({TABLE[r.table_name] ?? r.table_name})</span>
                    <em>{describe(r)}</em>
                    {r.table_name !== 'school_members' && (
                      <button type="button" style={{ padding: '2px 10px', fontSize: '.8rem', marginLeft: 'auto' }} onClick={() => revertAudit(r)}>Visszaállítás</button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </main>
    </div>
  )
}
