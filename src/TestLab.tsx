import { useEffect, useState } from 'react'
import App from './App'
import { HEX_MOOD_META, type HexMood } from './HexCica'
import { PlayerProfileCard } from './PlayerProfileCard'
import { pullAccountState, readProfileFlags, readSessionToken } from './lib/accountSync'
import { useAdvent, type HolidayThemeMode } from './lib/advent'
import { BETA_FEATURES, isBetaFeatureEnabled, parseBetaLiveIds } from './lib/betaFeatures'
import { ownerSetLiveMaint, saveBetaLiveIds } from './lib/betaRelease'
import { toSec } from './lib/engine'
import { DEFAULT_MAINT, useMaintenance, type MaintState } from './lib/maintenance'
import { isPotatoActive, POTATO_MAX_FPS } from './lib/perfFrame'
import { hasTestLabRole } from './lib/ranks'
import { resetSandbox, updateSandbox, useSandbox } from './lib/sandbox'
import { enableAudio, ring, type BellSoundStyle } from './lib/sound'
import { usePlayerProfile } from './lib/usePlayerProfile'
import { useAdminBroadcaster, useSchool } from './lib/useSchool'
import { parseYouTubeId } from './lib/video'
import { useVip, VIP_THEMES } from './lib/vip'
import { WEEKEND_GAMES } from './lib/weekendGames'

const pad = (n: number) => String(n).padStart(2, '0')
const secToHMS = (s: number) => `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`

type DockTab = 'release' | 'time' | 'look' | 'fx' | 'school'

export default function TestLab() {
  const { data } = useSchool()
  const schoolId = data?.id
  const profile = usePlayerProfile(schoolId)
  const [verifying, setVerifying] = useState(true)
  const [verifiedAllowed, setVerifiedAllowed] = useState(false)

  const rolesKey = profile.roles.join(',')

  useEffect(() => {
    document.title = 'SuliBell – 🧪 Tesztelő Labor (/teszteles)'
  }, [])

  useEffect(() => {
    let cancelled = false
    if (!schoolId) {
      setVerifying(true)
      return
    }
    const token = readSessionToken()
    if (!profile.hasSession || !token) {
      setVerifiedAllowed(false)
      setVerifying(false)
      return
    }
    setVerifying(true)
    pullAccountState(schoolId, profile.playerId, token)
      .then(ok => {
        if (cancelled) return
        const freshRoles = readProfileFlags().roles
        setVerifiedAllowed(ok && hasTestLabRole(freshRoles))
        setVerifying(false)
      })
      .catch(() => {
        if (!cancelled) {
          setVerifiedAllowed(false)
          setVerifying(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [schoolId, profile.hasSession, profile.playerId, rolesKey])

  if (!schoolId || verifying) {
    return (
      <main className="admin testlab-gate">
        <div className="panel" style={{ maxWidth: 520, margin: '2rem auto', textAlign: 'center', padding: 24 }}>
          <div className="tag" style={{ justifyContent: 'center' }}>🧪 Tesztelő Labor (/teszteles)</div>
          <p className="meta" style={{ margin: 0 }}>Jogosultság ellenőrzése a szerverrel…</p>
        </div>
      </main>
    )
  }

  if (!verifiedAllowed) {
    return (
      <main className="admin testlab-gate">
        <div className="panel" style={{ maxWidth: 580, margin: '1.5rem auto', display: 'grid', gap: 14 }}>
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <h1 style={{ margin: 0, fontSize: '1.35rem' }}>🧪 Privát Tesztelő Labor</h1>
            <a className="btn" href="/" style={{ textDecoration: 'none' }}>← Vissza a főoldalra</a>
          </div>
          <p className="meta" style={{ margin: 0 }}>
            Ez az oldal kizárólag <b>🧪 Tesztelő</b>, <b>💻 Fejlesztő</b> és <b>👑 Tulajdonos</b> rangú, PIN-kóddal belépett fiókok számára érhető el.
            {profile.hasSession && (
              <>
                {' '}A jelenlegi fiókodhoz (<b>{profile.cleanName}</b>) nincs hozzárendelve Tesztelő, Fejlesztő vagy Tulajdonos rang — válts fiókot alább, vagy kérj rangot a tulajdonostól.
              </>
            )}
          </p>
          <PlayerProfileCard schoolId={schoolId} />
        </div>
      </main>
    )
  }

  return (
    <SandboxWorkspace
      schoolId={schoolId}
      playerName={profile.cleanName}
      roleLabel={profile.roles.includes('owner') ? '👑 Tulajdonos' : profile.roles.includes('dev') ? '💻 Fejlesztő' : '🧪 Tesztelő'}
      isOwner={profile.roles.includes('owner')}
      announcements={data?.announcements}
    />
  )
}

function SandboxWorkspace({
  schoolId,
  playerName,
  roleLabel,
  isOwner,
  announcements,
}: {
  schoolId: string
  playerName: string
  roleLabel: string
  isOwner: boolean
  announcements?: { id: string; text: string; active_until: string | null }[]
}) {
  const sb = useSandbox(true)
  const vip = useVip(schoolId)
  const advent = useAdvent(vip.status.active && vip.prefs.theme !== 'neon-green')
  const { maint: liveMaint } = useMaintenance(schoolId, announcements)
  const { notifyAllClients } = useAdminBroadcaster()

  const [open, setOpen] = useState(true)
  const [dockTab, setDockTab] = useState<DockTab>('release')
  const [fps, setFps] = useState<number | null>(null)
  const [potato, setPotato] = useState(() => document.documentElement.dataset.potato === '1')
  const [customLesson, setCustomLesson] = useState('2. óra')
  const [customKind, setCustomKind] = useState<'cancel' | 'substitute' | 'room' | 'info'>('cancel')
  const [customText, setCustomText] = useState('Elmarad (teszt)')
  const [breakYtInput, setBreakYtInput] = useState(sb.simBreakYtId ? `https://youtu.be/${sb.simBreakYtId}` : '')
  const [liveBetaIds, setLiveBetaIds] = useState<Set<string>>(() => parseBetaLiveIds(announcements))
  const [liveMaintText, setLiveMaintText] = useState(() => liveMaint.text || DEFAULT_MAINT.text)
  const [releaseBusy, setReleaseBusy] = useState(false)
  const [releaseMsg, setReleaseMsg] = useState('')

  useEffect(() => {
    setLiveBetaIds(parseBetaLiveIds(announcements))
  }, [announcements])

  useEffect(() => {
    if (liveMaint.text) setLiveMaintText(liveMaint.text)
  }, [liveMaint.text])

  const stagedCount = BETA_FEATURES.filter(f => !liveBetaIds.has(f.id) && !f.defaultLive).length
  const liveSiteUpdating = liveMaint.main || liveMaint.tv

  const toggleLiveBeta = async (id: string, enable: boolean) => {
    if (!isOwner || releaseBusy) return
    setReleaseBusy(true)
    setReleaseMsg('')
    const next = new Set(liveBetaIds)
    if (enable) next.add(id)
    else next.delete(id)
    const res = await saveBetaLiveIds(schoolId, Array.from(next))
    setReleaseBusy(false)
    if (!res.ok) {
      setReleaseMsg('❌ Hiba: ' + (res.error ?? 'sikertelen mentés'))
      return
    }
    setLiveBetaIds(next)
    notifyAllClients()
    setReleaseMsg(enable ? '🚀 Funkció élesítve a főoldalon mindenkinek!' : '⏪ Visszaállítva csak /teszteles módba.')
  }

  const updateRealMaint = async (patch: Partial<MaintState> & { forceReload?: boolean; immediate?: boolean }, okText: string) => {
    if (!isOwner || releaseBusy) return
    setReleaseBusy(true)
    setReleaseMsg('')
    const res = await ownerSetLiveMaint(schoolId, liveMaint, patch)
    setReleaseBusy(false)
    if (!res.ok) {
      setReleaseMsg('❌ Hiba: ' + (res.error ?? 'sikertelen művelet'))
      return
    }
    notifyAllClients()
    setReleaseMsg(okText)
  }

  useEffect(() => {
    let frames = 0
    let last = performance.now()
    let raf = 0
    const tick = (now: number) => {
      if (document.hidden) { raf = 0; return }
      frames += 1
      if (now - last >= 1000) {
        const measured = Math.round((frames * 1000) / (now - last))
        setFps(isPotatoActive() ? Math.min(measured, POTATO_MAX_FPS) : measured)
        frames = 0
        last = now
      }
      raf = requestAnimationFrame(tick)
    }
    const onVis = () => {
      if (document.hidden) {
        cancelAnimationFrame(raf)
        raf = 0
      } else if (!raf) {
        frames = 0
        last = performance.now()
        raf = requestAnimationFrame(tick)
      }
    }
    document.addEventListener('visibilitychange', onVis)
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && (sb.maintMain || sb.maintTv || sb.alertActive)) {
        updateSandbox({ maintMain: false, maintTv: false, alertActive: false })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sb.maintMain, sb.maintTv, sb.alertActive])

  const addQuickChange = (lesson_label: string, kind: 'cancel' | 'substitute' | 'room' | 'info', text: string) => {
    updateSandbox({
      extraChanges: [
        ...sb.extraChanges.filter(c => !(c.lesson_label === lesson_label && c.kind === kind)),
        { id: `sb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, kind, lesson_label, text },
      ],
    })
  }

  const removeChange = (id: string) => {
    updateSandbox({ extraChanges: sb.extraChanges.filter(c => c.id !== id) })
  }

  const setSimTime = (hms: string, opts?: { simDate?: string | null; closedReason?: string | null; forceBreakMedia?: boolean }) => {
    updateSandbox({
      simSecs: toSec(hms),
      ...(opts && 'simDate' in opts ? { simDate: opts.simDate } : {}),
      simClosedReason: opts?.closedReason ?? null,
      forceBreakMedia: opts?.forceBreakMedia ?? sb.forceBreakMedia,
    })
  }

  const stepSimTime = (deltaSec: number) => {
    const base = sb.simSecs ?? toSec('08:20:00')
    updateSandbox({ simSecs: ((base + deltaSec) % 86400 + 86400) % 86400 })
  }

  const togglePotatoMode = () => {
    const next = !potato
    setPotato(next)
    if (next) document.documentElement.dataset.potato = '1'
    else delete document.documentElement.dataset.potato
    try { localStorage.setItem('potato', next ? '1' : '0') } catch { /* ignore */ }
  }

  const toggleDarkLight = () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    try { localStorage.setItem('theme', next) } catch { /* ignore */ }
  }

  const triggerCelebrate = (kind: 'both' | 'fireworks' | 'confetti') => {
    window.dispatchEvent(new CustomEvent('sulibell:celebrate', { detail: { kind, power: 1.15 } }))
  }

  return (
    <div className="testlab-wrap">
      <aside className={`testlab-dock${open ? ' open' : ' collapsed'}`} aria-label="Tesztelő Labor vezérlőpult">
        <div className="testlab-bar">
          <div className="testlab-title">
            <span className="testlab-badge">🧪 TESZTELŐ LABOR (/teszteles)</span>
            <b>{roleLabel}: {playerName}</b>
            <small style={{ opacity: 0.78 }}>• Csak helyi szimuláció, az éles oldalt nem módosítja</small>
            {fps !== null && (
              <span className="testlab-fps" title={potato ? 'Potato PC mód: 30 FPS felső korlát aktív' : 'Élő képfrissítés (FPS)'}>
                {potato ? `${Math.min(fps, POTATO_MAX_FPS)} FPS • 🥔` : `${fps} FPS`}
              </span>
            )}
            <button
              type="button"
              className={`testlab-live-pill${liveSiteUpdating ? ' maint' : ''}`}
              onClick={() => { setOpen(true); setDockTab('release') }}
              title="Az éles főoldal (/) állapota — a /teszteles oldalon sosem blokkol a frissítési függöny"
            >
              {liveSiteUpdating ? '🟠 Éles főoldal: FRISSÍTÉS ALATT' : '🟢 Éles főoldal: Nyitva'}
            </button>
          </div>
          <div className="testlab-actions">
            <button
              type="button"
              className={!sb.simTv && sb.viewport === 'full' ? 'active' : ''}
              onClick={() => updateSandbox({ simTv: false, viewport: 'full' })}
            >
              💻 Teljes
            </button>
            <button
              type="button"
              className={!sb.simTv && sb.viewport === 'mobile' ? 'active' : ''}
              onClick={() => updateSandbox({ simTv: false, viewport: 'mobile' })}
            >
              📱 Mobil
            </button>
            <button
              type="button"
              className={!sb.simTv && sb.viewport === 'tablet' ? 'active' : ''}
              onClick={() => updateSandbox({ simTv: false, viewport: 'tablet' })}
            >
              📱 Tablet
            </button>
            <button
              type="button"
              className={sb.simTv ? 'active' : ''}
              onClick={() => updateSandbox({ simTv: true, viewport: 'full' })}
            >
              📺 Display TV
            </button>
            <button type="button" onClick={() => { resetSandbox(); setBreakYtInput('') }} title="Minden teszt beállítás alaphelyzetbe">
              ↺ Alaphelyzet
            </button>
            {(sb.maintMain || sb.maintTv) && (
              <button
                type="button"
                onClick={() => updateSandbox({ maintMain: false, maintTv: false })}
                style={{ background: '#ff4f6a', color: '#fff', borderColor: '#ff4f6a', fontWeight: 'bold' }}
              >
                ✕ Frissítés ki
              </button>
            )}
            <a className="btn" href="/">← Főoldal</a>
            <button type="button" className="testlab-toggle" onClick={() => setOpen(o => !o)}>
              {open ? '▲ Elrejtés' : '▼ Vezérlők'}
            </button>
          </div>
        </div>

        {open && (
          <>
            <div className="testlab-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={dockTab === 'release'} className={dockTab === 'release' ? 'active' : ''} onClick={() => setDockTab('release')}>
                🚀 Kiadás &amp; Béta{stagedCount > 0 ? ` (${stagedCount} új)` : ''}
              </button>
              <button type="button" role="tab" aria-selected={dockTab === 'time'} className={dockTab === 'time' ? 'active' : ''} onClick={() => setDockTab('time')}>
                ⏱️ Idő &amp; Dátum
              </button>
              <button type="button" role="tab" aria-selected={dockTab === 'look'} className={dockTab === 'look' ? 'active' : ''} onClick={() => setDockTab('look')}>
                🎨 Témák, Keretek &amp; Hangok
              </button>
              <button type="button" role="tab" aria-selected={dockTab === 'fx'} className={dockTab === 'fx' ? 'active' : ''} onClick={() => setDockTab('fx')}>
                🎆 Effektek &amp; Időjárás
              </button>
              <button type="button" role="tab" aria-selected={dockTab === 'school'} className={dockTab === 'school' ? 'active' : ''} onClick={() => setDockTab('school')}>
                📋 Órarend, Zene &amp; Riadó
              </button>
            </div>

            {dockTab === 'release' && (
              <div className="testlab-grid">
                <div className="testlab-card">
                  <h3>🧪 Béta Funkciók Kapuja (Először /teszteles → Főoldal)</h3>
                  <p className="testlab-note">
                    Az új funkciók először itt a <b>/teszteles</b> oldalon jelennek meg, az éles főoldalon rejtve maradnak az élesítésig.
                    {!isOwner && ' (A főoldali élesítést a 👑 Tulajdonos kapcsolhatja be.)'}
                  </p>
                  <div className="testlab-beta-list">
                    {BETA_FEATURES.map(f => {
                      const localOn = isBetaFeatureEnabled(f.id, {
                        sandbox: true,
                        sandboxOverrides: sb.betaOverrides,
                        liveIds: liveBetaIds,
                      })
                      const isLive = liveBetaIds.has(f.id) || f.defaultLive
                      return (
                        <div key={f.id} className="testlab-beta-item">
                          <div className="testlab-beta-info">
                            <div className="testlab-beta-top">
                              <b>{f.icon} {f.title}</b>
                              <span className={`beta-pill ${isLive ? 'live' : 'staged'}`}>
                                {isLive ? '🟢 Éles a főoldalon' : '🧪 Csak /teszteles'}
                              </span>
                            </div>
                            <small>{f.desc}</small>
                          </div>
                          <div className="testlab-btns">
                            <button
                              type="button"
                              className={localOn ? 'active' : ''}
                              onClick={() => updateSandbox({ betaOverrides: { ...sb.betaOverrides, [f.id]: !localOn } })}
                              title="Összehasonlításhoz kapcsold ki/be csak itt a tesztoldalon"
                            >
                              👁️ Itt: {localOn ? 'BE' : 'KI'}
                            </button>
                            {isOwner && (
                              <button
                                type="button"
                                disabled={releaseBusy}
                                className={isLive ? '' : 'beta-promote-btn'}
                                onClick={() => void toggleLiveBeta(f.id, !isLive)}
                              >
                                {isLive ? '⏪ Csak tesztre' : '🚀 Élesítés mindenkinek'}
                              </button>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>

                <div className="testlab-card">
                  <h3>🔄 Éles „Frissítés folyamatban” Vezérlő (/teszteles-t sosem zárja le)</h3>
                  <p className="testlab-note">
                    Amíg a diákoknak szóló frissítési függöny aktív a főoldalon vagy a TV-n, a <b>/teszteles</b> oldal nyitva marad, így nyugodtan tesztelhetsz és élesíthetsz.
                  </p>
                  <div className="testlab-btns">
                    <span className={`beta-pill ${liveMaint.main ? 'maint' : 'staged'}`}>
                      📱 Éles Főoldal: {liveMaint.main ? 'FRISSÍTÉS ALATT' : 'Nyitva'}
                    </span>
                    <span className={`beta-pill ${liveMaint.tv ? 'maint' : 'staged'}`}>
                      📺 Éles Display: {liveMaint.tv ? 'FRISSÍTÉS ALATT' : 'Nyitva'}
                    </span>
                  </div>
                  {isOwner ? (
                    <>
                      <div className="testlab-btns">
                        <button
                          type="button"
                          disabled={releaseBusy}
                          className={liveMaint.main ? 'active' : ''}
                          onClick={() => void updateRealMaint(
                            { main: !liveMaint.main, text: liveMaintText },
                            !liveMaint.main ? '🔒 Éles főoldal frissítési visszaszámlálás elindítva!' : '🔓 Éles főoldal feloldva.'
                          )}
                        >
                          {liveMaint.main ? '🔓 Főoldal feloldása' : '🔒 Főoldal Frissítés BE (10 mp)'}
                        </button>
                        <button
                          type="button"
                          disabled={releaseBusy}
                          className={liveMaint.tv ? 'active' : ''}
                          onClick={() => void updateRealMaint(
                            { tv: !liveMaint.tv, text: liveMaintText },
                            !liveMaint.tv ? '🔒 Display frissítési visszaszámlálás elindítva!' : '🔓 Display feloldva.'
                          )}
                        >
                          {liveMaint.tv ? '🔓 Display feloldása' : '🔒 Display Frissítés BE (10 mp)'}
                        </button>
                        <button
                          type="button"
                          disabled={releaseBusy}
                          className="beta-promote-btn"
                          onClick={() => void updateRealMaint(
                            { main: false, tv: false, text: liveMaintText, forceReload: true },
                            '🚀 Frissítés lezárva — a nyitott főoldalak automatikusan újratöltenek!'
                          )}
                        >
                          🚀 Frissítés vége &amp; Újratöltés mindenkinél
                        </button>
                      </div>
                      <div className="testlab-row">
                        <input
                          placeholder="Diákoknak megjelenő frissítési üzenet…"
                          value={liveMaintText}
                          onChange={e => setLiveMaintText(e.target.value)}
                          style={{ flex: 1 }}
                        />
                        <button
                          type="button"
                          disabled={releaseBusy}
                          onClick={() => void updateRealMaint({ text: liveMaintText }, '💬 Éles frissítési üzenet mentve.')}
                        >
                          Szöveg mentése
                        </button>
                      </div>
                    </>
                  ) : (
                    <p className="testlab-note" style={{ opacity: 0.78 }}>
                      ℹ️ Az éles főoldal lezárását és újratöltését csak a <b>👑 Tulajdonos</b> indíthatja el. A <b>📋 Órarend, Zene &amp; Riadó</b> fülön viszont továbbra is szimulálhatsz helyi frissítési képernyőt.
                    </p>
                  )}
                  {releaseMsg && <div className="testlab-release-msg">{releaseMsg}</div>}
                </div>
              </div>
            )}

            {dockTab === 'time' && (
              <div className="testlab-grid">
                <div className="testlab-card">
                  <h3>⏱️ Idő- és Fázis-szimulátor</h3>
                  <div className="testlab-btns">
                    <button
                      type="button"
                      className={sb.simSecs === null && !sb.simClosedReason && !sb.simDate ? 'active' : ''}
                      onClick={() => updateSandbox({ simSecs: null, simDate: null, simClosedReason: null, timeSpeed: 1 })}
                    >
                      🟢 Valós élő idő
                    </button>
                    <button type="button" onClick={() => setSimTime('07:40:00')}>🌅 Reggel (07:40)</button>
                    <button type="button" onClick={() => setSimTime('08:20:00')}>📚 1. óra (08:20)</button>
                    <button type="button" onClick={() => setSimTime('08:44:05')}>💎 VIP utolsó 1p (08:44:05)</button>
                    <button type="button" onClick={() => setSimTime('08:44:50')}>🔥 Utolsó 10 mp (08:44:50)</button>
                    <button type="button" onClick={() => setSimTime('08:50:00', { forceBreakMedia: true })}>🎵 Szünet + Zene (08:50)</button>
                    <button type="button" onClick={() => setSimTime('15:25:00')}>🏁 Tanítás után (15:25)</button>
                    <button
                      type="button"
                      className={!!sb.simClosedReason ? 'active' : ''}
                      onClick={() => updateSandbox({ simClosedReason: sb.simClosedReason ? null : 'Teszt szünnap / Tanítás nélküli nap' })}
                    >
                      🏖️ Pihenő / Szünnap
                    </button>
                  </div>
                  <div className="testlab-btns">
                    <button type="button" onClick={() => stepSimTime(-300)}>-5p</button>
                    <button type="button" onClick={() => stepSimTime(-60)}>-1p</button>
                    <button type="button" onClick={() => stepSimTime(-10)}>-10mp</button>
                    <button type="button" onClick={() => stepSimTime(10)}>+10mp</button>
                    <button type="button" onClick={() => stepSimTime(60)}>+1p</button>
                    <button type="button" onClick={() => stepSimTime(300)}>+5p</button>
                    {([0, 1, 5, 15, 60] as const).map(sp => (
                      <button
                        key={sp}
                        type="button"
                        className={sb.timeSpeed === sp ? 'active' : ''}
                        onClick={() => updateSandbox({ timeSpeed: sp, simSecs: sb.simSecs ?? toSec('08:20:00') })}
                      >
                        {sp === 0 ? '⏸ 0×' : `${sp}×`}
                      </button>
                    ))}
                  </div>
                  <div className="testlab-row">
                    <label>
                      Egyéni időpont:{' '}
                      <input
                        type="time"
                        step={1}
                        value={sb.simSecs !== null ? secToHMS(sb.simSecs) : '08:20:00'}
                        onChange={e => e.target.value && setSimTime(e.target.value.length === 5 ? `${e.target.value}:00` : e.target.value)}
                      />
                    </label>
                    <label>
                      Dátum:{' '}
                      <input
                        type="date"
                        value={sb.simDate ?? ''}
                        onChange={e => updateSandbox({ simDate: e.target.value || null })}
                      />
                    </label>
                    {sb.simDate && (
                      <button type="button" onClick={() => updateSandbox({ simDate: null })}>✕ Valós dátum</button>
                    )}
                  </div>
                </div>

                <div className="testlab-card">
                  <h3>📅 Szezon, Ünnep &amp; Hétvégi Játék Időutazás</h3>
                  <div className="testlab-btns">
                    <button type="button" className={sb.simDate === '2026-12-06' ? 'active' : ''} onClick={() => updateSandbox({ simDate: '2026-12-06', forceXmasAfterDec5: true })}>
                      🎅 Mikulás (dec. 6.)
                    </button>
                    <button type="button" className={sb.simDate === '2026-12-18' ? 'active' : ''} onClick={() => updateSandbox({ simDate: '2026-12-18' })}>
                      🎄 Téli szünet vége (dec. 18.)
                    </button>
                    <button type="button" className={sb.simDate === '2026-12-31' ? 'active' : ''} onClick={() => setSimTime('23:59:50', { simDate: '2026-12-31' })}>
                      🎆 Szilveszter (dec. 31. 23:59:50)
                    </button>
                    <button type="button" onClick={() => updateSandbox({ simDate: '2026-10-31', simClosedReason: 'Őszi szünet (Halloween)' })}>
                      🎃 Halloween fogó
                    </button>
                    <button type="button" onClick={() => updateSandbox({ simDate: '2026-12-23', simClosedReason: 'Téli szünet (Karácsony)' })}>
                      🎁 Karácsonyi fogó
                    </button>
                    <button type="button" onClick={() => updateSandbox({ simDate: '2026-04-05', simClosedReason: 'Tavaszi szünet (Húsvét)' })}>
                      🐰 Húsvéti fogó
                    </button>
                  </div>
                  <div className="testlab-btns">
                    {([
                      ['2026-11-28', WEEKEND_GAMES[0]],
                      ['2026-12-05', WEEKEND_GAMES[1]],
                      ['2026-12-12', WEEKEND_GAMES[2]],
                      ['2026-12-19', WEEKEND_GAMES[3]],
                      ['2026-12-26', WEEKEND_GAMES[4]],
                    ] as const).map(([dt, meta]) => (
                      <button
                        key={dt}
                        type="button"
                        className={sb.simDate === dt ? 'active' : ''}
                        onClick={() => updateSandbox({ simDate: dt, simClosedReason: 'Hétvége (teszt)' })}
                      >
                        {meta.icon} {meta.shortTitle}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {dockTab === 'look' && (
              <div className="testlab-grid">
                <div className="testlab-card">
                  <h3>🎨 VIP Témák &amp; Ünnepi Megjelenés</h3>
                  <div className="testlab-btns">
                    <button type="button" onClick={toggleDarkLight}>🌗 Sötét / Világos váltás</button>
                    {VIP_THEMES.map(th => (
                      <button
                        key={th.id}
                        type="button"
                        className={vip.prefs.theme === th.id ? 'active' : ''}
                        onClick={() => {
                          vip.updatePrefs({ theme: th.id })
                          if (th.id !== 'neon-green') advent.setThemeMode('off')
                        }}
                      >
                        {th.name}
                      </button>
                    ))}
                  </div>
                  <div className="testlab-btns">
                    {([
                      ['off', 'Alap'],
                      ['christmas', '🎄 Karácsony'],
                      ['aurora', '🌌 Aurora'],
                      ['gingerbread', '🍪 Mézeskalács'],
                    ] as [HolidayThemeMode, string][]).map(([m, lbl]) => (
                      <button
                        key={m}
                        type="button"
                        className={advent.activeTheme === m ? 'active' : ''}
                        onClick={() => {
                          advent.setThemeMode(m)
                          if (m !== 'off' && vip.prefs.theme !== 'neon-green') vip.updatePrefs({ theme: 'neon-green' })
                        }}
                      >
                        {lbl}
                      </button>
                    ))}
                    <button type="button" className={advent.santaFrameActive ? 'active' : ''} onClick={() => advent.toggleSantaFrame()}>
                      🎅 Mikulás keret
                    </button>
                    <button type="button" className={advent.state.snowEnabled ? 'active' : ''} onClick={() => advent.toggleSnow()}>
                      ❄️ Hóesés
                    </button>
                  </div>
                </div>

                <div className="testlab-card">
                  <h3>🏆 Bajnoki Keretek &amp; 🔔 Összes Csengőhang Teszt</h3>
                  <div className="testlab-btns">
                    <button type="button" className={!sb.simChampTier ? 'active' : ''} onClick={() => updateSandbox({ simChampTier: null })}>Valós rang</button>
                    <button type="button" className={sb.simChampTier === 'weekly' ? 'active' : ''} onClick={() => updateSandbox({ simChampTier: 'weekly' })}>🏆 Heti Bajnok keret</button>
                    <button type="button" className={sb.simChampTier === 'monthly' ? 'active' : ''} onClick={() => updateSandbox({ simChampTier: 'monthly' })}>💎 Havi Bajnok keret</button>
                  </div>
                  <div className="testlab-btns">
                    {([
                      ['default', 'in', '🔔 Alap Be'],
                      ['default', 'out', '🎉 Alap Ki'],
                      ['retro-8bit', 'in', '🕹️ 8-bit Be'],
                      ['soft-chord', 'out', '🎹 Lágy Akkord'],
                      ['sleigh-bells', 'out', '🛷 Száncsengő'],
                      ['jingle-8bit', 'out', '🎄 8-bit Jingle'],
                      ['hohoho', 'out', '🎅 Ho-ho-ho'],
                    ] as [BellSoundStyle, 'in' | 'out', string][]).map(([style, kind, label]) => (
                      <button
                        key={`${style}-${kind}`}
                        type="button"
                        onClick={async () => {
                          await enableAudio()
                          ring(null, style, kind)
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {dockTab === 'fx' && (
              <div className="testlab-grid">
                <div className="testlab-card">
                  <h3>🌤️ Időjárás &amp; Teljesítmény Teszt</h3>
                  <div className="testlab-btns">
                    {[
                      [0, '☀️ Derült'],
                      [3, '☁️ Borult'],
                      [45, '🌫️ Köd'],
                      [51, '🌦️ Szitálás'],
                      [61, '🌧️ Eső'],
                      [71, '❄️ Hó'],
                      [95, '⛈️ Vihar'],
                    ].map(([code, label]) => (
                      <button
                        key={code}
                        type="button"
                        className={sb.simWeatherCode === code ? 'active' : ''}
                        onClick={() => updateSandbox({ simWeatherCode: sb.simWeatherCode === code ? null : Number(code) })}
                      >
                        {label}
                      </button>
                    ))}
                    {sb.simWeatherCode !== null && (
                      <button type="button" onClick={() => updateSandbox({ simWeatherCode: null })}>✕ Valós időjárás</button>
                    )}
                    <button type="button" className={potato ? 'active' : ''} onClick={togglePotatoMode}>
                      🥔 Takarék mód ({potato ? 'BE' : 'KI'})
                    </button>
                  </div>
                </div>

                <div className="testlab-card">
                  <h3>🎆 Tűzijáték, Konfetti &amp; Ünnepi Animációk</h3>
                  <div className="testlab-btns">
                    <button type="button" onClick={() => triggerCelebrate('fireworks')}>🎇 Tűzijáték lövés</button>
                    <button type="button" onClick={() => triggerCelebrate('confetti')}>🎊 Konfetti eső</button>
                    <button type="button" onClick={() => triggerCelebrate('both')}>🥳 Nagy Ünneplés (Mindkettő)</button>
                    <button
                      type="button"
                      className={sb.forceXmasAfterDec5 ? 'active' : ''}
                      onClick={() => updateSandbox({ forceXmasAfterDec5: !sb.forceXmasAfterDec5 })}
                    >
                      🎅 Dec. 6+ Mikulás &amp; Szán
                    </button>
                    <button
                      type="button"
                      className={sb.forceNewYear ? 'active' : ''}
                      onClick={() => updateSandbox({ forceNewYear: !sb.forceNewYear })}
                    >
                      🎆 Újévi show
                    </button>
                  </div>
                </div>

                <div className="testlab-card">
                  <h3>🐱 Hex Cica Animáció Teszt</h3>
                  <div className="testlab-btns">
                    <button
                      type="button"
                      className={sb.simHexMood === null ? 'active' : ''}
                      onClick={() => updateSandbox({ simHexMood: null })}
                    >
                      ✨ Auto
                    </button>
                    {(['wave', 'read', 'write', 'radio', 'soon', 'think', 'sleep'] as HexMood[]).map(mood => (
                      <button
                        key={mood}
                        type="button"
                        className={sb.simHexMood === mood ? 'active' : ''}
                        onClick={() =>
                          updateSandbox({
                            simHexMood: mood,
                            betaOverrides: { ...sb.betaOverrides, 'hex-cica': true },
                          })
                        }
                      >
                        {HEX_MOOD_META[mood].icon} {HEX_MOOD_META[mood].label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {dockTab === 'school' && (
              <div className="testlab-grid">
                <div className="testlab-card">
                  <h3>🚫 Elmaradó órák &amp; Helyettesítések</h3>
                  <div className="testlab-btns">
                    <button type="button" onClick={() => addQuickChange('1. óra', 'cancel', 'Matematika elmarad')}>+ 1. óra Elmarad</button>
                    <button type="button" onClick={() => addQuickChange('2. óra', 'cancel', 'Történelem elmarad')}>+ 2. óra Elmarad</button>
                    <button type="button" onClick={() => addQuickChange('7. óra', 'cancel', 'Utolsó óra elmarad')}>+ 7. óra Elmarad</button>
                    <button type="button" onClick={() => addQuickChange('3. óra', 'substitute', 'Helyettesítés')}>+ 3. óra Helyettesítés</button>
                    <button type="button" onClick={() => addQuickChange('4. óra', 'room', '204-es terem')}>+ 4. óra Teremváltás</button>
                    {sb.extraChanges.length > 0 && (
                      <button type="button" onClick={() => updateSandbox({ extraChanges: [] })}>🗑️ Összes törlése ({sb.extraChanges.length})</button>
                    )}
                  </div>
                  <div className="testlab-row">
                    <input placeholder="pl. 5. óra" value={customLesson} onChange={e => setCustomLesson(e.target.value)} style={{ width: '5.5rem' }} />
                    <select value={customKind} onChange={e => setCustomKind(e.target.value as any)}>
                      <option value="cancel">Elmarad</option>
                      <option value="substitute">Helyettesítés</option>
                      <option value="room">Teremváltás</option>
                      <option value="info">Infó</option>
                    </select>
                    <input placeholder="Megjegyzés" value={customText} onChange={e => setCustomText(e.target.value)} style={{ flex: 1, minWidth: '7rem' }} />
                    <button type="button" onClick={() => customLesson.trim() && addQuickChange(customLesson.trim(), customKind, customText.trim())}>Hozzáad</button>
                  </div>
                  {sb.extraChanges.length > 0 && (
                    <div className="testlab-tags">
                      {sb.extraChanges.map(c => (
                        <span key={c.id} className="testlab-tag">
                          <b>{c.lesson_label}</b> ({c.kind}): {c.text}
                          <button type="button" onClick={() => removeChange(c.id)}>×</button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="testlab-card">
                  <h3>🎵 Szüneti Zene, 📊 Szavazás, 🔄 Frissítés &amp; 🚨 Riadó</h3>
                  <div className="testlab-btns">
                    <button type="button" className={sb.forceBreakMedia ? 'active' : ''} onClick={() => updateSandbox({ forceBreakMedia: !sb.forceBreakMedia })}>
                      🎵 Demó zene: {sb.forceBreakMedia ? 'BE' : 'KI'}
                    </button>
                    <button type="button" className={sb.simPoll ? 'active' : ''} onClick={() => updateSandbox({ simPoll: !sb.simPoll })}>
                      📊 Teszt szavazás: {sb.simPoll ? 'BE' : 'KI'}
                    </button>
                    <button type="button" className={sb.maintMain ? 'active' : ''} onClick={() => updateSandbox({ maintMain: !sb.maintMain })}>
                      {sb.maintMain ? '🟢 Főoldal Frissítés BE' : '⚪ Főoldal Frissítés'}
                    </button>
                    <button type="button" className={sb.maintTv ? 'active' : ''} onClick={() => updateSandbox({ maintTv: !sb.maintTv })}>
                      {sb.maintTv ? '🟢 Display Frissítés BE' : '⚪ Display Frissítés'}
                    </button>
                    {(sb.maintMain || sb.maintTv) && (
                      <button type="button" onClick={() => updateSandbox({ maintMainStartsAt: 1, maintTvStartsAt: 1 })}>⏩ 10 mp ugrás</button>
                    )}
                    <button type="button" className={sb.alertActive ? 'active' : ''} onClick={() => updateSandbox({ alertActive: !sb.alertActive })}>
                      {sb.alertActive ? '🚨 Riadó BE' : '🚨 Riadó teszt'}
                    </button>
                  </div>
                  <div className="testlab-row">
                    <input
                      placeholder="Egyedi szüneti YouTube-link…"
                      value={breakYtInput}
                      onChange={e => {
                        setBreakYtInput(e.target.value)
                        const id = parseYouTubeId(e.target.value.trim())
                        updateSandbox({ simBreakYtId: id || '' })
                      }}
                      style={{ flex: 1 }}
                    />
                    <input
                      placeholder="Teszt dal címe…"
                      value={sb.simBreakTitle}
                      onChange={e => updateSandbox({ simBreakTitle: e.target.value })}
                      style={{ flex: 1 }}
                    />
                  </div>
                  <div className="testlab-row">
                    <input placeholder="Teszt közlemény…" value={sb.testAnnouncement} onChange={e => updateSandbox({ testAnnouncement: e.target.value })} style={{ flex: 1 }} />
                    <input placeholder="Teszt ebéd…" value={sb.testMenu} onChange={e => updateSandbox({ testMenu: e.target.value })} style={{ flex: 1 }} />
                  </div>
                  <div className="testlab-row">
                    <input placeholder="Frissítés szövege…" value={sb.maintText} onChange={e => updateSandbox({ maintText: e.target.value })} style={{ flex: 1 }} />
                    <input placeholder="Riadó szövege…" value={sb.alertText} onChange={e => updateSandbox({ alertText: e.target.value })} style={{ flex: 1 }} />
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </aside>

      <div className={`testlab-stage vp-${sb.viewport}`}>
        <App sandbox />
      </div>
    </div>
  )
}
