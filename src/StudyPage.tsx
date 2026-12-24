import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { APP_NAME, DEFAULT_LOGO_URL } from './lib/brand'
import {
  STUDY_GRADES,
  STUDY_SUBJECTS,
  extractYoutubeEmbedId,
  filterStudyMaterials,
  getSubjectMeta,
  type StudyCharacter,
  type StudyGrade,
  type StudyMaterialItem,
  type StudySubject,
} from './lib/studyMaterials'
import {
  STUDY_CHANGE_EVENT,
  downloadStudyHtmlSheet,
  loadOfflineStudyMap,
  loadStudyCatalog,
  submitStudentStudyItem,
  toggleOfflineStudyItem,
} from './lib/studyStore'
import { SCHOOL_SLUG, supabase } from './lib/supabase'
import { usePlayerProfile } from './lib/usePlayerProfile'
import { trackPageVisit } from './lib/visits'
import { PlayerProfileCard } from './PlayerProfileCard'

/** /tananyagok: Kötelező olvasmányok, filmadaptációk, vázlatok, offline mentés, mini-kvíz és diák-beküldés. */
export default function StudyPage() {
  const [schoolId, setSchoolId] = useState('')
  const [items, setItems] = useState<StudyMaterialItem[]>([])
  const [offlineMap, setOfflineMap] = useState<Record<string, StudyMaterialItem>>(loadOfflineStudyMap)
  const [loading, setLoading] = useState(true)

  const [grade, setGrade] = useState<StudyGrade | 'all' | 'saved'>('all')
  const [subject, setSubject] = useState<StudySubject | 'all'>('all')
  const [query, setQuery] = useState('')

  const [videoItem, setVideoItem] = useState<{ title: string; ytId: string } | null>(null)
  const [readerItem, setReaderItem] = useState<StudyMaterialItem | null>(null)
  const [quizItem, setQuizItem] = useState<StudyMaterialItem | null>(null)
  const [submitOpen, setSubmitOpen] = useState(false)

  const profile = usePlayerProfile(schoolId || undefined)

  const reload = useCallback(async (track = false) => {
    try {
      const { data: sch } = await supabase
        .from('schools')
        .select('id')
        .eq('slug', SCHOOL_SLUG)
        .maybeSingle()
      const sid = String((sch as { id?: string } | null)?.id ?? '')
      setSchoolId(sid)
      if (track && sid) void trackPageVisit(sid, '/tananyagok')
      const res = await loadStudyCatalog(sid)
      setItems(res.items)
    } catch {
      const off = Object.values(loadOfflineStudyMap())
      if (off.length > 0) setItems(off)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = localStorage.getItem('theme') ?? 'dark'
    document.documentElement.dataset.style = localStorage.getItem('style') ?? 'neon'
    document.title = `Tananyagok & Kötelezők – ${APP_NAME}`

    void reload(true)

    const onLocal = () => void reload(false)
    window.addEventListener(STUDY_CHANGE_EVENT, onLocal)

    const ch = supabase
      .channel(`sulibell-study-${Math.random().toString(36).slice(2, 8)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'study_materials' }, () => {
        void reload(false)
      })
      .subscribe()

    return () => {
      window.removeEventListener(STUDY_CHANGE_EVENT, onLocal)
      void supabase.removeChannel(ch)
    }
  }, [reload])

  useEffect(() => {
    const anyModal = Boolean(videoItem || readerItem || quizItem || submitOpen)
    if (!anyModal) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setVideoItem(null)
        setReaderItem(null)
        setQuizItem(null)
        setSubmitOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [videoItem, readerItem, quizItem, submitOpen])

  const mergedWithOffline = useMemo(() => {
    const byId = new Map<string, StudyMaterialItem>()
    for (const item of Object.values(offlineMap)) byId.set(item.id, item)
    for (const item of items) byId.set(item.id, item)
    return Array.from(byId.values())
  }, [items, offlineMap])

  const savedIds = useMemo(() => new Set(Object.keys(offlineMap)), [offlineMap])
  const filtered = useMemo(
    () =>
      filterStudyMaterials(mergedWithOffline, {
        grade,
        subject,
        query,
        savedIds,
      }),
    [mergedWithOffline, grade, subject, query, savedIds],
  )

  const handleToggleOffline = async (item: StudyMaterialItem) => {
    const res = await toggleOfflineStudyItem(item)
    setOfflineMap(res.map)
  }

  return (
    <main className="study-page">
      <header className="extras-hdr">
        <a className="brand" href="/" style={{ textDecoration: 'none', color: 'inherit' }}>
          <img src={DEFAULT_LOGO_URL} alt="" className="brand-logo" />
          <span>{APP_NAME}</span>
        </a>
        <a className="btn" href="/">← Vissza a főoldalra</a>
      </header>

      <section className="panel study-hero">
        <div className="study-hero-top">
          <div>
            <span className="extras-badge">📚 Kötelezők &amp; Tananyagok</span>
            <h1>Kötelező olvasmányok, videók és vázlatok</h1>
            <p className="study-lead">
              Minden egy helyen dolgozat és érettségi előtt: filmadaptációk, e-könyvek (PDF/EPUB), hangoskönyvek,
              szereplőtérképek, offline menthető vázlatok és gyors önellenőrző mini-kvízek.
            </p>
          </div>
          <div className="study-hero-actions">
            <button type="button" className="cta" onClick={() => setSubmitOpen(true)}>
              ➕ Jegyzet / link beküldése
            </button>
            <small className="study-helper-note">
              Jóváhagyott beküldésért <b>📚 Segítő</b> jelvény jár!
            </small>
          </div>
        </div>

        <div className="study-filters">
          <input
            type="search"
            className="study-search"
            placeholder="Keresés címre, szerzőre, szereplőre vagy fogalomra…"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />

          <div className="study-chip-row" role="group" aria-label="Évfolyam szűrő">
            <button type="button" className={`study-chip${grade === 'all' ? ' on' : ''}`} onClick={() => setGrade('all')}>
              Összes évfolyam
            </button>
            {STUDY_GRADES.map(g => (
              <button
                key={g.id}
                type="button"
                className={`study-chip${grade === g.id ? ' on' : ''}`}
                onClick={() => setGrade(g.id)}
              >
                {g.label}
              </button>
            ))}
            <button
              type="button"
              className={`study-chip${grade === 'saved' ? ' on' : ''}`}
              onClick={() => setGrade('saved')}
            >
              📌 Offline mentett ({savedIds.size})
            </button>
          </div>

          <div className="study-chip-row" role="group" aria-label="Tantárgy szűrő">
            <button type="button" className={`study-chip${subject === 'all' ? ' on' : ''}`} onClick={() => setSubject('all')}>
              Minden tantárgy
            </button>
            {STUDY_SUBJECTS.map(s => (
              <button
                key={s.id}
                type="button"
                className={`study-chip${subject === s.id ? ' on' : ''}`}
                onClick={() => setSubject(s.id)}
              >
                {s.icon} {s.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {loading && filtered.length === 0 ? (
        <section className="panel study-empty">
          <p>Tananyagok betöltése…</p>
        </section>
      ) : filtered.length === 0 ? (
        <section className="panel study-empty">
          <p>
            {grade === 'saved'
              ? 'Még nem mentettél el egyetlen tananyagot sem offline olvasásra. Kattints bármelyik kártyán a „📌 Mentés offline” gombra!'
              : 'Nincs a szűrésnek megfelelő tananyag.'}
          </p>
          {(grade !== 'all' || subject !== 'all' || query) && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                setGrade('all')
                setSubject('all')
                setQuery('')
              }}
            >
              Szűrők törlése
            </button>
          )}
        </section>
      ) : (
        <section className="study-grid">
          {filtered.map(item => {
            const subj = getSubjectMeta(item.subject)
            const ytId = item.videoUrl ? extractYoutubeEmbedId(item.videoUrl) : null
            const isSaved = savedIds.has(item.id)
            return (
              <article key={item.id} className="panel study-card">
                <div className="study-card-top">
                  <div className="study-tags">
                    <span className="study-tag-subj">
                      {subj.icon} {subj.label}
                    </span>
                    {item.grades.map(g => (
                      <span key={g} className="study-tag-grade">
                        {g}. évf.
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    className={`study-save-btn${isSaved ? ' saved' : ''}`}
                    onClick={() => void handleToggleOffline(item)}
                    title={isSaved ? 'Eltávolítás az offline mentések közül' : 'Mentés offline olvasásra (PWA)'}
                  >
                    {isSaved ? '✓ Offline mentve' : '📌 Mentés offline'}
                  </button>
                </div>

                <h2>{item.title}</h2>
                {item.authorOrTopic && <div className="study-author">{item.authorOrTopic}</div>}
                {item.summary && <p className="study-summary">{item.summary}</p>}

                {item.keyPoints.length > 0 && (
                  <ul className="study-points">
                    {item.keyPoints.slice(0, 3).map((pt, i) => (
                      <li key={i}>{pt}</li>
                    ))}
                  </ul>
                )}

                {item.characters.length > 0 && (
                  <div className="study-chars-preview">
                    {item.characters.slice(0, 4).map((c, i) => (
                      <span key={i} className="study-char-pill" title={c.role}>
                        {c.name}
                      </span>
                    ))}
                    {item.characters.length > 4 && (
                      <span className="study-char-pill more">+{item.characters.length - 4}</span>
                    )}
                  </div>
                )}

                {item.submittedByName && (
                  <div className="study-credit">📚 Beküldte: <b>{item.submittedByName}</b></div>
                )}

                <div className="study-card-actions">
                  {item.videoUrl && ytId && (
                    <button
                      type="button"
                      className="cta"
                      onClick={() => setVideoItem({ title: item.title, ytId })}
                    >
                      🎬 {item.videoLabel || 'Videó megnézése'}
                    </button>
                  )}
                  {item.videoUrl && !ytId && (
                    <a
                      className="cta"
                      href={item.videoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      🎬 {item.videoLabel || 'Film / Videó ↗'}
                    </a>
                  )}
                  {item.pdfUrl && (
                    <a className="btn" href={item.pdfUrl} target="_blank" rel="noopener noreferrer">
                      📖 PDF
                    </a>
                  )}
                  {item.epubUrl && (
                    <a className="btn" href={item.epubUrl} target="_blank" rel="noopener noreferrer">
                      📱 EPUB
                    </a>
                  )}
                  {item.audioUrl && (
                    <a className="btn" href={item.audioUrl} target="_blank" rel="noopener noreferrer">
                      🎧 Hangoskönyv
                    </a>
                  )}
                  {item.extraUrl && (
                    <a className="btn" href={item.extraUrl} target="_blank" rel="noopener noreferrer">
                      🔗 {item.extraLabel || 'Segédanyag'}
                    </a>
                  )}
                  <button type="button" className="btn" onClick={() => setReaderItem(item)}>
                    📝 Vázlat &amp; Szereplők
                  </button>
                  {item.quiz.length > 0 && (
                    <button type="button" className="btn study-quiz-btn" onClick={() => setQuizItem(item)}>
                      🧠 Mini-Kvíz ({item.quiz.length})
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn"
                    onClick={() => downloadStudyHtmlSheet(item)}
                    title="Nyomtatható, internet nélkül is megnyitható HTML vázlat letöltése"
                  >
                    ⬇ Vázlat (.html)
                  </button>
                </div>
              </article>
            )
          })}
        </section>
      )}

      {videoItem && (
        <div className="study-modal-bg" role="dialog" aria-modal="true" aria-label={videoItem.title} onClick={() => setVideoItem(null)}>
          <div className="panel study-modal study-modal-video" onClick={e => e.stopPropagation()}>
            <div className="study-modal-head">
              <h3>🎬 {videoItem.title} — Fókusz lejátszó</h3>
              <button type="button" className="btn" onClick={() => setVideoItem(null)}>✕ Bezárás</button>
            </div>
            <div className="study-video-frame">
              <iframe
                src={`https://www.youtube-nocookie.com/embed/${videoItem.ytId}?rel=0&modestbranding=1`}
                title={videoItem.title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          </div>
        </div>
      )}

      {readerItem && (
        <div className="study-modal-bg" role="dialog" aria-modal="true" aria-label={readerItem.title} onClick={() => setReaderItem(null)}>
          <div className="panel study-modal" onClick={e => e.stopPropagation()}>
            <div className="study-modal-head">
              <div>
                <small className="study-author">{readerItem.authorOrTopic}</small>
                <h3 style={{ margin: 0 }}>📝 {readerItem.title}</h3>
              </div>
              <button type="button" className="btn" onClick={() => setReaderItem(null)}>✕ Bezárás</button>
            </div>
            {readerItem.summary && <p style={{ lineHeight: 1.6 }}>{readerItem.summary}</p>}
            {readerItem.keyPoints.length > 0 && (
              <>
                <h4>Fő gondolatok &amp; cselekményvázlat</h4>
                <ul className="study-modal-list">
                  {readerItem.keyPoints.map((pt, i) => (
                    <li key={i}>{pt}</li>
                  ))}
                </ul>
              </>
            )}
            {readerItem.characters.length > 0 && (
              <>
                <h4>Szereplőtérkép / Kulcsfogalmak</h4>
                <div className="study-char-table">
                  {readerItem.characters.map((c, i) => (
                    <div key={i} className="study-char-row">
                      <strong>{c.name}</strong>
                      <span>{c.role}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
            <div className="study-modal-foot">
              <button type="button" className="cta" onClick={() => downloadStudyHtmlSheet(readerItem)}>
                ⬇ Offline vázlat letöltése (.html)
              </button>
              <button type="button" className="btn" onClick={() => window.print()}>
                🖨️ Nyomtatás
              </button>
            </div>
          </div>
        </div>
      )}

      {quizItem && (
        <StudyQuizModal item={quizItem} onClose={() => setQuizItem(null)} />
      )}

      {submitOpen && (
        <StudySubmitModal
          schoolId={schoolId}
          profile={profile}
          onClose={() => setSubmitOpen(false)}
          onSubmitted={() => void reload(false)}
        />
      )}
    </main>
  )
}

function StudyQuizModal({ item, onClose }: { item: StudyMaterialItem; onClose: () => void }) {
  const [idx, setIdx] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const [score, setScore] = useState(0)
  const [done, setDone] = useState(false)

  const q = item.quiz[idx]

  const choose = (optIdx: number) => {
    if (picked !== null) return
    setPicked(optIdx)
    if (optIdx === q.ans) setScore(s => s + 1)
  }

  const next = () => {
    if (idx + 1 >= item.quiz.length) {
      setDone(true)
    } else {
      setIdx(i => i + 1)
      setPicked(null)
    }
  }

  const restart = () => {
    setIdx(0)
    setPicked(null)
    setScore(0)
    setDone(false)
  }

  return (
    <div className="study-modal-bg" role="dialog" aria-modal="true" aria-label={`${item.title} kvíz`} onClick={onClose}>
      <div className="panel study-modal" onClick={e => e.stopPropagation()}>
        <div className="study-modal-head">
          <h3 style={{ margin: 0 }}>🧠 Mini-Kvíz: {item.title}</h3>
          <button type="button" className="btn" onClick={onClose}>✕ Bezárás</button>
        </div>

        {done ? (
          <div className="study-quiz-done">
            <div className="study-quiz-score">
              {score} / {item.quiz.length}
            </div>
            <p>
              {score === item.quiz.length
                ? 'Hibátlan! Teljesen készen állsz a felelésre vagy dolgozatra!'
                : score >= Math.ceil(item.quiz.length / 2)
                  ? 'Szép eredmény! Nézd át még egyszer a vázlatot a biztos 5-ösért.'
                  : 'Érdemes még egyszer átfutni a vázlatot és újra megpróbálni!'}
            </p>
            <div className="study-modal-foot">
              <button type="button" className="cta" onClick={restart}>🔄 Újrapróbálom</button>
              <button type="button" className="btn" onClick={onClose}>Bezárás</button>
            </div>
          </div>
        ) : (
          <div className="study-quiz-body">
            <small className="study-author">
              {idx + 1}. / {item.quiz.length}. kérdés • Eddigi pont: {score}
            </small>
            <h4 style={{ margin: '6px 0 12px', fontSize: '1.08rem' }}>{q.q}</h4>
            <div className="study-quiz-opts">
              {q.opts.map((o, i) => {
                let cls = 'study-quiz-opt'
                if (picked !== null) {
                  if (i === q.ans) cls += ' ok'
                  else if (i === picked) cls += ' bad'
                }
                return (
                  <button key={i} type="button" className={cls} onClick={() => choose(i)} disabled={picked !== null}>
                    {o}
                  </button>
                )
              })}
            </div>
            {picked !== null && (
              <div className="study-modal-foot">
                <button type="button" className="cta" onClick={next}>
                  {idx + 1 >= item.quiz.length ? 'Eredmény megtekintése →' : 'Következő kérdés →'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function StudySubmitModal({
  schoolId,
  profile,
  onClose,
  onSubmitted,
}: {
  schoolId: string
  profile: ReturnType<typeof usePlayerProfile>
  onClose: () => void
  onSubmitted: () => void
}) {
  const [title, setTitle] = useState('')
  const [author, setAuthor] = useState('')
  const [subject, setSubject] = useState<StudySubject>('literature')
  const [grades, setGrades] = useState<StudyGrade[]>(['9'])
  const [summary, setSummary] = useState('')
  const [pointsText, setPointsText] = useState('')
  const [charsText, setCharsText] = useState('')
  const [videoUrl, setVideoUrl] = useState('')
  const [pdfUrl, setPdfUrl] = useState('')
  const [extraUrl, setExtraUrl] = useState('')
  const [extraLabel, setExtraLabel] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [okDone, setOkDone] = useState(false)

  const toggleGrade = (g: StudyGrade) => {
    setGrades(prev => (prev.includes(g) ? (prev.length > 1 ? prev.filter(x => x !== g) : prev) : [...prev, g]))
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!profile.valid) {
      setMsg('Előbb állítsd be a játékosneved!')
      return
    }
    setBusy(true)
    setMsg('')
    try {
      const keyPoints = pointsText
        .split(/\r?\n/)
        .map(s => s.trim())
        .filter(Boolean)
      const characters: StudyCharacter[] = charsText
        .split(/\r?\n/)
        .map(s => s.trim())
        .filter(Boolean)
        .map(line => {
          const idx = line.indexOf('-')
          if (idx > 0) return { name: line.slice(0, idx).trim(), role: line.slice(idx + 1).trim() }
          return { name: line, role: '' }
        })

      const res = await submitStudentStudyItem(schoolId, {
        title,
        authorOrTopic: author,
        subject,
        grades,
        summary,
        keyPoints,
        characters,
        videoUrl,
        pdfUrl,
        extraUrl,
        extraLabel,
        submittedByName: profile.cleanName,
        submittedById: profile.playerId,
      })
      if (!res.ok) {
        setMsg(res.error || 'Nem sikerült beküldeni.')
        return
      }
      setOkDone(true)
      onSubmitted()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="study-modal-bg" role="dialog" aria-modal="true" aria-label="Tananyag beküldése" onClick={onClose}>
      <div className="panel study-modal" onClick={e => e.stopPropagation()}>
        <div className="study-modal-head">
          <h3 style={{ margin: 0 }}>➕ Jegyzet vagy hasznos link beküldése</h3>
          <button type="button" className="btn" onClick={onClose}>✕ Bezárás</button>
        </div>

        {!profile.valid ? (
          <div style={{ display: 'grid', gap: 10 }}>
            <p style={{ margin: 0 }}>
              A beküldéshez add meg a neved — így jóváhagyás után megjelenik a neved a kártyán, és megkaphatod a <b>📚 Segítő</b> jelvényt!
            </p>
            <PlayerProfileCard schoolId={schoolId || undefined} modal />
          </div>
        ) : okDone ? (
          <div style={{ display: 'grid', gap: 10 }}>
            <p style={{ margin: 0, color: '#4ade80', fontWeight: 600 }}>
              ✓ Köszönjük, {profile.cleanName}! A beküldésed megérkezett az adminisztrátori várólistára, jóváhagyás után kikerül az oldalra.
            </p>
            <div className="study-modal-foot">
              <button type="button" className="cta" onClick={onClose}>Rendben</button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="study-submit-form">
            <small className="study-author">Beküldő: <b>{profile.cleanName}</b> • Jóváhagyás után jelenik meg</small>
            <input
              type="text"
              placeholder="Cím * (pl. Kőszívű ember fiai – rövid vázlat)"
              value={title}
              onChange={e => setTitle(e.target.value)}
              maxLength={120}
              required
            />
            <div className="study-submit-row">
              <input
                type="text"
                placeholder="Szerző vagy témakör (pl. Jókai Mór)"
                value={author}
                onChange={e => setAuthor(e.target.value)}
                maxLength={100}
              />
              <select value={subject} onChange={e => setSubject(e.target.value as StudySubject)}>
                {STUDY_SUBJECTS.map(s => (
                  <option key={s.id} value={s.id}>{s.icon} {s.label}</option>
                ))}
              </select>
            </div>
            <div className="study-chip-row">
              <small style={{ opacity: 0.75, alignSelf: 'center' }}>Évfolyam:</small>
              {STUDY_GRADES.map(g => (
                <button
                  key={g.id}
                  type="button"
                  className={`study-chip${grades.includes(g.id) ? ' on' : ''}`}
                  onClick={() => toggleGrade(g.id)}
                >
                  {g.label}
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              placeholder="Rövid összefoglaló / cselekmény / tétel lényege…"
              value={summary}
              onChange={e => setSummary(e.target.value)}
              maxLength={2400}
            />
            <textarea
              rows={3}
              placeholder="Fő pontok (soronként 1 gondolat)…"
              value={pointsText}
              onChange={e => setPointsText(e.target.value)}
            />
            <textarea
              rows={2}
              placeholder="Szereplők vagy fogalmak (soronként: Név - rövid leírás)"
              value={charsText}
              onChange={e => setCharsText(e.target.value)}
            />
            <input
              type="url"
              placeholder="YouTube vagy Zanza.tv / NFI videó link (https://…)"
              value={videoUrl}
              onChange={e => setVideoUrl(e.target.value)}
            />
            <input
              type="url"
              placeholder="PDF / e-könyv link (pl. mek.oszk.hu, https://…)"
              value={pdfUrl}
              onChange={e => setPdfUrl(e.target.value)}
            />
            <div className="study-submit-row">
              <input
                type="url"
                placeholder="Egyéb hasznos link (https://…)"
                value={extraUrl}
                onChange={e => setExtraUrl(e.target.value)}
              />
              <input
                type="text"
                placeholder="Link felirata (pl. Quizlet)"
                value={extraLabel}
                onChange={e => setExtraLabel(e.target.value)}
                maxLength={50}
              />
            </div>
            {msg && <div style={{ color: '#ff4f6a', fontSize: '0.88rem', fontWeight: 600 }}>{msg}</div>}
            <div className="study-modal-foot">
              <button type="submit" className="cta" disabled={busy}>
                {busy ? 'Küldés…' : 'Beküldés jóváhagyásra'}
              </button>
              <button type="button" className="btn" onClick={onClose}>Mégse</button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
