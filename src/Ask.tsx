import { memo, useEffect, useRef, useState, type FormEvent } from 'react'
import HexCica, { HEX_MOOD_META, type HexMood } from './HexCica'
import { supabase, SCHOOL_SLUG } from './lib/supabase'

type Msg = { role: 'user' | 'model'; text: string }
const TIPS = ['Mikor van a következő csengetés?', 'Mi az ebéd ma?', 'Mikor lesz a következő szünet?', 'Elmarad ma valamelyik óra?']
const MOOD_ORDER: HexMood[] = ['wave', 'read', 'write', 'radio', 'soon', 'think', 'sleep']

export interface AskProps {
  hexEnabled?: boolean
  askEnabled?: boolean
  phase?: 'closed' | 'before' | 'lesson' | 'break' | 'after'
  soon?: boolean
  radioPlaying?: boolean
  radioTitle?: string
  currentLabel?: string
  sandbox?: boolean
  sandboxMood?: HexMood | null
  onSandboxMoodChange?: (mood: HexMood | null) => void
}

/**
 * Hex Cica – a SuliBell élő kabalája és AI-asszisztense.
 * Órarend, SuliRádió és az AI-válaszadás alapján automatikusan váltja az animációit.
 */
const Ask = memo(function Ask({
  hexEnabled = false,
  askEnabled = true,
  phase = 'closed',
  soon = false,
  radioPlaying = false,
  radioTitle,
  currentLabel,
  sandbox = false,
  sandboxMood,
  onSandboxMoodChange,
}: AskProps) {
  const [open, setOpen] = useState(false)
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [introWave, setIntroWave] = useState(true)
  const [lessonAlt, setLessonAlt] = useState(false)
  const [manualMood, setManualMood] = useState<HexMood | 'auto'>('auto')
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [msgs, busy, open])

  // Oldalra belépéskor ~5 másodpercig integet és köszön egyet
  useEffect(() => {
    if (!hexEnabled) return
    const t = window.setTimeout(() => setIntroWave(false), 5200)
    return () => window.clearTimeout(t)
  }, [hexEnabled])

  // Óra közben váltakozik a könyvolvasás és a füzetbe írás között
  useEffect(() => {
    if (!hexEnabled || phase !== 'lesson') return
    const iv = window.setInterval(() => setLessonAlt(a => !a), 20000)
    return () => window.clearInterval(iv)
  }, [hexEnabled, phase])

  const autoMood: HexMood = busy
    ? 'think'
    : introWave && !open
      ? 'wave'
      : soon
        ? 'soon'
        : radioPlaying
          ? 'radio'
          : phase === 'lesson'
            ? lessonAlt
              ? 'write'
              : 'read'
            : phase === 'break'
              ? 'wave'
              : phase === 'before'
                ? 'think'
                : 'sleep'

  const effectiveManual: HexMood | 'auto' = sandbox ? (sandboxMood ?? manualMood) : 'auto'
  const activeMood: HexMood = effectiveManual === 'auto' ? autoMood : effectiveManual
  const moodMeta = HEX_MOOD_META[activeMood]

  const statusText =
    effectiveManual !== 'auto'
      ? `${moodMeta.status} (teszt mód)`
      : activeMood === 'radio' && radioTitle
        ? `SuliDJ • ${radioTitle}`
        : (activeMood === 'read' || activeMood === 'write') && currentLabel
          ? `${currentLabel} • ${moodMeta.status}`
          : moodMeta.status

  const setMoodSelection = (next: HexMood | 'auto') => {
    if (!sandbox) return
    if (onSandboxMoodChange) onSandboxMoodChange(next === 'auto' ? null : next)
    else setManualMood(next)
  }

  const toggleOpen = () => {
    setIntroWave(false)
    setOpen(o => !o)
  }

  const send = async (text: string) => {
    const t = text.trim()
    if (!t || busy || !askEnabled) return
    const history = msgs.slice(-6)
    setMsgs(m => [...m, { role: 'user', text: t }])
    setQ('')
    setBusy(true)
    let answer = 'Most nem tudok válaszolni, próbáld később.'
    try {
      const { data, error } = await supabase.functions.invoke('ask', {
        body: { slug: SCHOOL_SLUG, question: t, history, persona: hexEnabled ? 'hex' : 'classic' },
      })
      if (data?.answer) answer = data.answer
      else if (data?.error) answer = data.error
      else if (error) {
        try {
          const j = await (error as { context?: { json?: () => Promise<{ error?: string; detail?: string }> } }).context?.json?.()
          if (j?.error) answer = j.error + (j.detail ? `\n(${j.detail})` : '')
        } catch {
          /* marad az általános üzenet */
        }
      }
    } catch {
      /* hálózati hiba: marad az általános üzenet */
    }
    setMsgs(m => [...m, { role: 'model', text: answer }])
    setBusy(false)
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    send(q)
  }

  if (!hexEnabled) {
    if (!askEnabled) return null
    return (
      <>
        <button className="askfab" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-label="Kérdezz az asszisztenstől">
          {open ? '✕' : '💬 Kérdezz'}
        </button>
        {open && (
          <section className="askbox" role="dialog" aria-label="Asszisztens">
            <header>
              <b>SuliBell asszisztens</b>
              <small>AI válaszol, tévedhet. Fontos dolgot ellenőrizz.</small>
            </header>
            <div className="askmsgs" aria-live="polite">
              {msgs.length === 0 && (
                <div className="askhint">
                  <p>Kérdezz az iskola csengetéséről, szüneteiről, az ebédről vagy a változásokról.</p>
                  {TIPS.map(t => (
                    <button key={t} type="button" onClick={() => send(t)}>
                      {t}
                    </button>
                  ))}
                </div>
              )}
              {msgs.map((m, i) => (
                <p key={i} className={`askm ${m.role}`}>
                  {m.text}
                </p>
              ))}
              {busy && (
                <p className="askm model askdots" aria-label="Gondolkodik">
                  <i />
                  <i />
                  <i />
                </p>
              )}
              <div ref={end} />
            </div>
            <form onSubmit={submit}>
              <input value={q} maxLength={400} onChange={e => setQ(e.target.value)} placeholder="Írd be a kérdésed…" aria-label="Kérdés" />
              <button className="cta" disabled={busy || !q.trim()}>
                Küldés
              </button>
            </form>
          </section>
        )}
      </>
    )
  }

  return (
    <>
      {introWave && !open && (
        <div className="hex-greet" role="status" onClick={toggleOpen}>
          Szia, Hex Cica vagyok
        </div>
      )}

      <button
        className={`askfab hex-fab hex-fab-${activeMood}`}
        onClick={toggleOpen}
        aria-expanded={open}
        title="Hex Cica — SuliBell asszisztens"
        aria-label={open ? 'Hex Cica bezárása' : 'Hex Cica megnyitása'}
      >
        {open ? (
          <span className="hex-fab-txt" aria-hidden="true">✕</span>
        ) : (
          <HexCica mood={activeMood} size={46} paused={open} className="hex-fab-svg" />
        )}
      </button>

      {open && (
        <section className="askbox hex-box" role="dialog" aria-label="Hex Cica asszisztens">
          <header className="hex-hdr">
            <div className="hex-hdr-top">
              <HexCica mood={activeMood} size={76} className="hex-hdr-svg" />
              <div className="hex-hdr-info">
                <b>Hex Cica</b>
                <small>{statusText}</small>
              </div>
              <button type="button" className="hex-close" onClick={() => setOpen(false)} aria-label="Bezárás">
                ✕
              </button>
            </div>
            {sandbox && (
              <div className="hex-moods" role="group" aria-label="Hex Cica hangulatok">
                <button
                  type="button"
                  className={`hex-mood-btn${effectiveManual === 'auto' ? ' on' : ''}`}
                  onClick={() => setMoodSelection('auto')}
                  title="Automatikus órarend- és SuliRádió-követés"
                >
                  Auto
                </button>
                {MOOD_ORDER.map(m => (
                  <button
                    key={m}
                    type="button"
                    className={`hex-mood-btn${effectiveManual === m ? ' on' : ''}`}
                    onClick={() => setMoodSelection(m)}
                    title={HEX_MOOD_META[m].label}
                    aria-label={HEX_MOOD_META[m].label}
                  >
                    {HEX_MOOD_META[m].icon}
                  </button>
                ))}
              </div>
            )}
          </header>

          {askEnabled ? (
            <>
              <div className="askmsgs" aria-live="polite">
                {msgs.length === 0 && (
                  <div className="askhint">
                    <p>Miau! Kérdezz a csengetésről, szünetekről, az ebédről vagy az órarendi változásokról.</p>
                    {TIPS.map(t => (
                      <button key={t} type="button" onClick={() => send(t)}>
                        {t}
                      </button>
                    ))}
                  </div>
                )}
                {msgs.map((m, i) => (
                  <p key={i} className={`askm ${m.role}`}>
                    {m.text}
                  </p>
                ))}
                {busy && (
                  <p className="askm model askdots" aria-label="Hex Cica gondolkodik">
                    <i />
                    <i />
                    <i />
                  </p>
                )}
                <div ref={end} />
              </div>
              <form onSubmit={submit}>
                <input
                  value={q}
                  maxLength={400}
                  onChange={e => setQ(e.target.value)}
                  placeholder="Kérdezz Hex Cicától…"
                  aria-label="Kérdés"
                />
                <button className="cta" disabled={busy || !q.trim()}>
                  Küldés
                </button>
              </form>
            </>
          ) : (
            <div className="askmsgs">
              <div className="askhint">
                <p>
                  Miau! Én vagyok <b>Hex Cica</b>, a SuliBell kabalája. Figyelem a csengetést, óra közben olvasok vagy
                  jegyzetekkel készülök, szünetben pedig a SuliRádiót hallgatom!
                </p>
                {sandbox && <p>Fent ki tudod próbálni az összes animációmat, vagy hagyd „Auto” módban.</p>}
              </div>
            </div>
          )}
        </section>
      )}
    </>
  )
})

export default Ask
