import { useMemo, useState } from 'react'
import {
  STUDY_GRADES,
  STUDY_SUBJECTS,
  getSubjectMeta,
  type StudyCharacter,
  type StudyGrade,
  type StudyMaterialItem,
  type StudyQuizQuestion,
  type StudySubject,
} from './lib/studyMaterials'
import { deleteAdminStudyItem, saveAdminStudyItem, uploadStudyAsset } from './lib/studyStore'
import { invalidateDirectoryCache } from './lib/usePlayerDirectory'
import { supabase } from './lib/supabase'

interface AdminStudyProps {
  schoolId: string
  items: StudyMaterialItem[]
  dbReady: boolean
  onRefresh: () => Promise<void>
  setMsg: (msg: string) => void
}

function emptyDraft(): StudyMaterialItem {
  return {
    id: '',
    slug: null,
    title: '',
    authorOrTopic: '',
    subject: 'literature',
    grades: ['9'],
    summary: '',
    keyPoints: [],
    characters: [],
    videoUrl: '',
    videoLabel: '',
    pdfUrl: '',
    epubUrl: '',
    audioUrl: '',
    extraUrl: '',
    extraLabel: '',
    quiz: [],
    approved: true,
    hidden: false,
  }
}

/** Letisztult, emotikon-mentes Tananyagok adminisztrációs felület (/admin -> Tananyagok). */
export default function AdminStudy({ schoolId, items, dbReady, onRefresh, setMsg }: AdminStudyProps) {
  const [draft, setDraft] = useState<StudyMaterialItem>(emptyDraft)
  const [pointsRaw, setPointsRaw] = useState('')
  const [charsRaw, setCharsRaw] = useState('')
  const [quizRaw, setQuizRaw] = useState('')
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState(false)

  const pending = useMemo(() => items.filter(i => !i.approved), [items])
  const published = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return items
      .filter(i => i.approved)
      .filter(i => !q || i.title.toLowerCase().includes(q) || i.authorOrTopic.toLowerCase().includes(q))
  }, [items, filter])

  const loadForEdit = (item: StudyMaterialItem) => {
    setDraft({ ...item })
    setPointsRaw(item.keyPoints.join('\n'))
    setCharsRaw(item.characters.map(c => (c.role ? `${c.name} - ${c.role}` : c.name)).join('\n'))
    setQuizRaw(item.quiz.length ? JSON.stringify(item.quiz, null, 2) : '')
  }

  const resetForm = () => {
    setDraft(emptyDraft())
    setPointsRaw('')
    setCharsRaw('')
    setQuizRaw('')
  }

  const toggleGrade = (g: StudyGrade) => {
    setDraft(prev => {
      const next = prev.grades.includes(g)
        ? prev.grades.length > 1
          ? prev.grades.filter(x => x !== g)
          : prev.grades
        : [...prev.grades, g]
      return { ...prev, grades: next }
    })
  }

  const handleUpload = async (field: 'pdfUrl' | 'epubUrl' | 'audioUrl' | 'extraUrl', file: File) => {
    setBusy(true)
    try {
      const res = await uploadStudyAsset(schoolId, file)
      if (res.error || !res.url) {
        setMsg('Feltöltési hiba (futtasd le a supabase/update43.sql-t): ' + (res.error || 'ismeretlen hiba'))
        return
      }
      setDraft(prev => ({ ...prev, [field]: res.url ?? '' }))
      setMsg('Fájl feltöltve a Storage-ba, link beillesztve.')
    } finally {
      setBusy(false)
    }
  }

  const handleSave = async () => {
    if (!draft.title.trim()) {
      setMsg('A cím megadása kötelező.')
      return
    }
    let parsedQuiz: StudyQuizQuestion[] = draft.quiz
    if (quizRaw.trim()) {
      try {
        const arr = JSON.parse(quizRaw)
        if (!Array.isArray(arr)) throw new Error('A kvíz JSON-nek tömbnek kell lennie.')
        parsedQuiz = arr
      } catch (err) {
        setMsg('Hibás kvíz JSON: ' + (err instanceof Error ? err.message : 'formátumhiba'))
        return
      }
    } else {
      parsedQuiz = []
    }

    const keyPoints = pointsRaw
      .split(/\r?\n/)
      .map(s => s.trim())
      .filter(Boolean)
    const characters: StudyCharacter[] = charsRaw
      .split(/\r?\n/)
      .map(s => s.trim())
      .filter(Boolean)
      .map(line => {
        const idx = line.indexOf('-')
        if (idx > 0) return { name: line.slice(0, idx).trim(), role: line.slice(idx + 1).trim() }
        return { name: line, role: '' }
      })

    setBusy(true)
    try {
      const res = await saveAdminStudyItem(schoolId, {
        ...draft,
        title: draft.title.trim(),
        authorOrTopic: draft.authorOrTopic.trim(),
        summary: draft.summary.trim(),
        keyPoints,
        characters,
        quiz: parsedQuiz,
        approved: true,
      })
      if (!res.ok) {
        setMsg('Mentési hiba: ' + (res.error || 'ismeretlen hiba'))
        return
      }
      setMsg(res.dbReady ? 'Tananyag elmentve.' : 'Tananyag elmentve (helyi előnézet; élesítéshez futtasd a supabase/update43.sql-t).')
      resetForm()
      await onRefresh()
    } finally {
      setBusy(false)
    }
  }

  const approveSubmission = async (item: StudyMaterialItem, grantHelperRole: boolean) => {
    setBusy(true)
    try {
      const res = await saveAdminStudyItem(schoolId, { ...item, approved: true, hidden: false })
      if (!res.ok) {
        setMsg('Jóváhagyási hiba: ' + (res.error || 'ismeretlen'))
        return
      }

      if (grantHelperRole && item.submittedById) {
        const { data: prof } = await supabase
          .from('player_profiles')
          .select('roles')
          .eq('school_id', schoolId)
          .eq('player_id', item.submittedById)
          .maybeSingle()
        const curRoles = Array.isArray((prof as any)?.roles) ? ((prof as any).roles as string[]) : []
        if (!curRoles.includes('helper')) {
          const { error: rErr } = await supabase.rpc('admin_set_player_roles', {
            p_school: schoolId,
            p_player: item.submittedById,
            p_roles: [...curRoles, 'helper'],
          })
          if (rErr) {
            setMsg('Tananyag jóváhagyva, de a Segítő rang adása sikertelen (futtasd a supabase/update43.sql-t): ' + rErr.message)
          } else {
            invalidateDirectoryCache(schoolId)
            setMsg(`Tananyag jóváhagyva és Segítő rang kiosztva (${item.submittedByName || item.submittedById}).`)
          }
        } else {
          setMsg('Tananyag jóváhagyva (a beküldő már rendelkezik Segítő ranggal).')
        }
      } else {
        setMsg('Tananyag jóváhagyva és publikálva a /tananyagok oldalon.')
      }

      await onRefresh()
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {!dbReady && (
        <section>
          <p className="hint" style={{ margin: 0 }}>
            A <code>study_materials</code> tábla még nincs létrehozva az adatbázisban — a módosítások jelenleg helyi előnézetben tárolódnak. Élesítéshez futtasd le a <code>supabase/update43.sql</code> fájlt.
          </p>
        </section>
      )}

      <section>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2>Jóváhagyásra váró diák-beküldések ({pending.length})</h2>
          <a className="btn" href="/tananyagok" target="_blank" rel="noreferrer">
            Oldal megnyitása (/tananyagok)
          </a>
        </div>
        {pending.length === 0 ? (
          <p className="hint" style={{ margin: 0 }}>Nincs jóváhagyásra váró beküldés.</p>
        ) : (
          <div style={{ display: 'grid', gap: 10 }}>
            {pending.map(item => (
              <div
                key={item.id}
                style={{
                  padding: '10px 12px',
                  borderRadius: 8,
                  border: '1px solid var(--adm-border)',
                  background: 'var(--adm-surface-2)',
                  display: 'grid',
                  gap: 6,
                }}
              >
                <div className="row" style={{ justifyContent: 'space-between', margin: 0 }}>
                  <div>
                    <b>{item.title}</b>{' '}
                    <small className="hint">
                      ({getSubjectMeta(item.subject).label} • {item.grades.join(', ')}. évf. • Beküldő: {item.submittedByName || 'Ismeretlen'})
                    </small>
                  </div>
                  <span className="adm-badge warn">Jóváhagyásra vár</span>
                </div>
                {item.summary && <small>{item.summary}</small>}
                <div className="row" style={{ margin: 0 }}>
                  <button
                    type="button"
                    className="adm-btn-primary"
                    disabled={busy}
                    onClick={() => void approveSubmission(item, false)}
                  >
                    Jóváhagyás
                  </button>
                  {item.submittedById && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void approveSubmission(item, true)}
                    >
                      Jóváhagyás és Segítő rang adása
                    </button>
                  )}
                  <button type="button" disabled={busy} onClick={() => loadForEdit(item)}>
                    Szerkesztés
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      await deleteAdminStudyItem(schoolId, item)
                      setMsg('Beküldés elutasítva és törölve.')
                      await onRefresh()
                    }}
                  >
                    Elutasítás
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2>{draft.id ? 'Tananyag szerkesztése' : 'Új tananyag / kötelező olvasmány hozzáadása'}</h2>
          {draft.id && (
            <button type="button" onClick={resetForm}>
              Mégse (új felvétel)
            </button>
          )}
        </div>

        <div style={{ display: 'grid', gap: 10 }}>
          <div className="row" style={{ margin: 0 }}>
            <input
              style={{ flex: '2 1 240px' }}
              placeholder="Cím * (pl. Kőszívű ember fiai)"
              value={draft.title}
              onChange={e => setDraft({ ...draft, title: e.target.value })}
            />
            <input
              style={{ flex: '2 1 200px' }}
              placeholder="Szerző / témakör (pl. Jókai Mór)"
              value={draft.authorOrTopic}
              onChange={e => setDraft({ ...draft, authorOrTopic: e.target.value })}
            />
            <select
              value={draft.subject}
              onChange={e => setDraft({ ...draft, subject: e.target.value as StudySubject })}
            >
              {STUDY_SUBJECTS.map(s => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </select>
          </div>

          <div className="row" style={{ margin: 0 }}>
            <small className="hint" style={{ margin: '0 6px 0 0' }}>Évfolyamok:</small>
            {STUDY_GRADES.map(g => (
              <button
                key={g.id}
                type="button"
                className={draft.grades.includes(g.id) ? 'on' : ''}
                onClick={() => toggleGrade(g.id)}
              >
                {g.label}
              </button>
            ))}
          </div>

          <textarea
            rows={3}
            placeholder="Rövid összefoglaló / cselekmény / téma leírása…"
            value={draft.summary}
            onChange={e => setDraft({ ...draft, summary: e.target.value })}
          />

          <div className="row" style={{ margin: 0, alignItems: 'stretch' }}>
            <textarea
              rows={3}
              style={{ flex: '1 1 260px' }}
              placeholder="Fő gondolatok (soronként 1 pont)…"
              value={pointsRaw}
              onChange={e => setPointsRaw(e.target.value)}
            />
            <textarea
              rows={3}
              style={{ flex: '1 1 260px' }}
              placeholder="Szereplők / fogalmak (soronként: Név - leírás)…"
              value={charsRaw}
              onChange={e => setCharsRaw(e.target.value)}
            />
          </div>

          <div className="row" style={{ margin: 0 }}>
            <input
              style={{ flex: '2 1 260px' }}
              placeholder="Videó / filmadaptáció URL (YouTube, Zanza.tv, NFI — https://…)"
              value={draft.videoUrl}
              onChange={e => setDraft({ ...draft, videoUrl: e.target.value })}
            />
            <input
              style={{ flex: '1 1 160px' }}
              placeholder="Videó gomb felirata"
              value={draft.videoLabel}
              onChange={e => setDraft({ ...draft, videoLabel: e.target.value })}
            />
          </div>

          <div className="row" style={{ margin: 0 }}>
            <input
              style={{ flex: '2 1 260px' }}
              placeholder="PDF URL (https://… vagy feltöltés)"
              value={draft.pdfUrl}
              onChange={e => setDraft({ ...draft, pdfUrl: e.target.value })}
            />
            <label className="btn">
              PDF feltöltése
              <input
                type="file"
                accept=".pdf,application/pdf"
                hidden
                onChange={e => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (f) void handleUpload('pdfUrl', f)
                }}
              />
            </label>
          </div>

          <div className="row" style={{ margin: 0 }}>
            <input
              style={{ flex: '1 1 200px' }}
              placeholder="EPUB URL (https://…)"
              value={draft.epubUrl}
              onChange={e => setDraft({ ...draft, epubUrl: e.target.value })}
            />
            <input
              style={{ flex: '1 1 200px' }}
              placeholder="Hangoskönyv MP3 URL (https://…)"
              value={draft.audioUrl}
              onChange={e => setDraft({ ...draft, audioUrl: e.target.value })}
            />
            <label className="btn">
              MP3 feltöltése
              <input
                type="file"
                accept="audio/*"
                hidden
                onChange={e => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (f) void handleUpload('audioUrl', f)
                }}
              />
            </label>
          </div>

          <div className="row" style={{ margin: 0 }}>
            <input
              style={{ flex: '2 1 220px' }}
              placeholder="Egyéb segédanyag URL (https://…)"
              value={draft.extraUrl}
              onChange={e => setDraft({ ...draft, extraUrl: e.target.value })}
            />
            <input
              style={{ flex: '1 1 160px' }}
              placeholder="Egyéb gomb felirata"
              value={draft.extraLabel}
              onChange={e => setDraft({ ...draft, extraLabel: e.target.value })}
            />
          </div>

          <textarea
            rows={2}
            placeholder='Opcionális Mini-Kvíz JSON (pl. [{"q":"Kérdés?","opts":["A","B"],"ans":0}])'
            value={quizRaw}
            onChange={e => setQuizRaw(e.target.value)}
          />

          <div className="row" style={{ margin: 0 }}>
            <button type="button" className="adm-btn-primary" disabled={busy || !draft.title.trim()} onClick={() => void handleSave()}>
              {draft.id ? 'Változtatások mentése' : 'Tananyag közzététele'}
            </button>
          </div>
        </div>
      </section>

      <section>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2>Elérhető tananyagok ({published.length})</h2>
          <input
            type="search"
            placeholder="Szűrés cím vagy szerző alapján…"
            value={filter}
            onChange={e => setFilter(e.target.value)}
            style={{ minWidth: 220 }}
          />
        </div>
        <div style={{ display: 'grid', gap: 8 }}>
          {published.map(item => (
            <div
              key={item.id}
              className="row"
              style={{
                justifyContent: 'space-between',
                padding: '8px 10px',
                borderRadius: 8,
                border: '1px solid var(--adm-border)',
                background: 'var(--adm-surface-2)',
                margin: 0,
              }}
            >
              <div style={{ display: 'grid', gap: 2 }}>
                <b>
                  {item.title} <small className="hint">({getSubjectMeta(item.subject).label} • {item.grades.join(', ')}. évf.)</small>
                </b>
                <small className="hint" style={{ margin: 0 }}>
                  {item.authorOrTopic || 'Nincs szerző/témakör'}
                  {item.submittedByName ? ` • Beküldte: ${item.submittedByName}` : ''}
                </small>
              </div>
              <div className="row" style={{ margin: 0, gap: 6 }}>
                <span className={`adm-badge ${item.hidden ? 'warn' : 'ok'}`}>
                  {item.hidden ? 'Rejtett' : item.builtIn ? 'Alapértelmezett' : 'Egyéni'}
                </span>
                <button type="button" onClick={() => loadForEdit(item)}>
                  Szerkesztés
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    await saveAdminStudyItem(schoolId, { ...item, hidden: !item.hidden })
                    setMsg(item.hidden ? 'Tananyag megjelenítve.' : 'Tananyag elrejtve.')
                    await onRefresh()
                  }}
                >
                  {item.hidden ? 'Megjelenítés' : 'Elrejtés'}
                </button>
                {!item.builtIn && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      if (!confirm(`Biztosan törlöd: ${item.title}?`)) return
                      await deleteAdminStudyItem(schoolId, item)
                      setMsg('Tananyag törölve.')
                      await onRefresh()
                    }}
                  >
                    Törlés
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
    </>
  )
}
