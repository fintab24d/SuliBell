/**
 * Tiszta (DOM-mentes) Tananyagok & Kötelező Olvasmányok adatmodell, szűrő, URL-védelem és beépített katalógus.
 * Node tesztekből (scripts/check-engine.ts) és böngészőből egyaránt futtatható.
 */

export type StudySubject = 'literature' | 'history' | 'math' | 'language' | 'other'
export type StudyGrade = '9' | '10' | '11' | '12'

export interface StudyCharacter {
  name: string
  role: string
}

export interface StudyQuizQuestion {
  q: string
  opts: string[]
  ans: number
}

export interface StudyMaterialItem {
  id: string
  slug?: string | null
  title: string
  authorOrTopic: string
  subject: StudySubject
  grades: StudyGrade[]
  summary: string
  keyPoints: string[]
  characters: StudyCharacter[]
  videoUrl: string
  videoLabel: string
  pdfUrl: string
  epubUrl: string
  audioUrl: string
  extraUrl: string
  extraLabel: string
  quiz: StudyQuizQuestion[]
  approved: boolean
  hidden: boolean
  builtIn?: boolean
  submittedByName?: string
  submittedById?: string
  createdAt?: string
}

export const STUDY_SUBJECTS: ReadonlyArray<{ id: StudySubject; label: string; icon: string }> = [
  { id: 'literature', label: 'Irodalom', icon: '📖' },
  { id: 'history', label: 'Történelem', icon: '🏛️' },
  { id: 'math', label: 'Matematika', icon: '📐' },
  { id: 'language', label: 'Nyelv', icon: '🗣️' },
  { id: 'other', label: 'Egyéb', icon: '🧩' },
]

export const STUDY_GRADES: ReadonlyArray<{ id: StudyGrade; label: string }> = [
  { id: '9', label: '9. évf.' },
  { id: '10', label: '10. évf.' },
  { id: '11', label: '11. évf.' },
  { id: '12', label: '12. / Érettségi' },
]

const VALID_SUBJECTS = new Set<string>(STUDY_SUBJECTS.map(s => s.id))
const VALID_GRADES = new Set<string>(STUDY_GRADES.map(g => g.id))

export function getSubjectMeta(id: StudySubject) {
  return STUDY_SUBJECTS.find(s => s.id === id) ?? STUDY_SUBJECTS[STUDY_SUBJECTS.length - 1]
}

export function normalizeSafeStudyUrl(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  const s = raw.trim()
  if (!s) return ''
  if (s.startsWith('/') && !s.startsWith('//')) return s.slice(0, 500)
  if (s.startsWith('https://')) {
    try {
      const u = new URL(s)
      if (u.protocol === 'https:') return u.toString().slice(0, 500)
    } catch {
      return ''
    }
  }
  return ''
}

export function extractYoutubeEmbedId(rawUrl: string): string | null {
  const safe = normalizeSafeStudyUrl(rawUrl)
  if (!safe || !safe.startsWith('https://')) return null
  try {
    const u = new URL(safe)
    const host = u.hostname.replace(/^www\./, '').toLowerCase()
    if (host === 'youtu.be') {
      const id = u.pathname.replace(/^\/+/, '').split('/')[0] ?? ''
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      const v = u.searchParams.get('v') ?? ''
      if (/^[A-Za-z0-9_-]{11}$/.test(v)) return v
      const parts = u.pathname.split('/').filter(Boolean)
      if (parts.length >= 2 && (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live')) {
        const id = parts[1]
        return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null
      }
    }
  } catch {
    return null
  }
  return null
}

function foldHu(s: string): string {
  return s
    .trim()
    .toLocaleLowerCase('hu')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
}

function normalizeQuiz(raw: unknown): StudyQuizQuestion[] {
  if (!Array.isArray(raw)) return []
  const out: StudyQuizQuestion[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const obj = item as Record<string, unknown>
    const q = typeof obj.q === 'string' ? obj.q.trim().slice(0, 260) : ''
    const opts = Array.isArray(obj.opts)
      ? obj.opts
          .map(x => (typeof x === 'string' ? x.trim().slice(0, 140) : ''))
          .filter(Boolean)
          .slice(0, 4)
      : []
    const ansNum = Number(obj.ans)
    if (!q || opts.length < 2 || !Number.isInteger(ansNum) || ansNum < 0 || ansNum >= opts.length) continue
    out.push({ q, opts, ans: ansNum })
    if (out.length >= 10) break
  }
  return out
}

function normalizeCharacters(raw: unknown): StudyCharacter[] {
  if (!Array.isArray(raw)) return []
  const out: StudyCharacter[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const obj = item as Record<string, unknown>
    const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 80) : ''
    const role = typeof obj.role === 'string' ? obj.role.trim().slice(0, 180) : ''
    if (!name) continue
    out.push({ name, role })
    if (out.length >= 16) break
  }
  return out
}

export function normalizeStudyItem(raw: unknown): StudyMaterialItem | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim().slice(0, 80) : ''
  const title = typeof r.title === 'string' ? r.title.trim().slice(0, 120) : ''
  if (!id || !title) return null

  const subject: StudySubject =
    typeof r.subject === 'string' && VALID_SUBJECTS.has(r.subject) ? (r.subject as StudySubject) : 'other'
  const gradesRaw = Array.isArray(r.grades)
    ? r.grades.map(g => String(g ?? '').trim()).filter(g => VALID_GRADES.has(g))
    : []
  const grades: StudyGrade[] = gradesRaw.length > 0 ? (Array.from(new Set(gradesRaw)) as StudyGrade[]) : ['9']

  const keyPoints = Array.isArray(r.keyPoints ?? r.key_points)
    ? ((r.keyPoints ?? r.key_points) as unknown[])
        .map(x => (typeof x === 'string' ? x.trim().slice(0, 220) : ''))
        .filter(Boolean)
        .slice(0, 12)
    : []

  return {
    id,
    slug: typeof r.slug === 'string' && r.slug.trim() ? r.slug.trim().slice(0, 80) : null,
    title,
    authorOrTopic:
      typeof (r.authorOrTopic ?? r.author_or_topic) === 'string'
        ? String(r.authorOrTopic ?? r.author_or_topic)
            .trim()
            .slice(0, 100)
        : '',
    subject,
    grades,
    summary: typeof r.summary === 'string' ? r.summary.trim().slice(0, 2400) : '',
    keyPoints,
    characters: normalizeCharacters(r.characters),
    videoUrl: normalizeSafeStudyUrl(r.videoUrl ?? r.video_url),
    videoLabel:
      typeof (r.videoLabel ?? r.video_label) === 'string'
        ? String(r.videoLabel ?? r.video_label)
            .trim()
            .slice(0, 60)
        : '',
    pdfUrl: normalizeSafeStudyUrl(r.pdfUrl ?? r.pdf_url),
    epubUrl: normalizeSafeStudyUrl(r.epubUrl ?? r.epub_url),
    audioUrl: normalizeSafeStudyUrl(r.audioUrl ?? r.audio_url),
    extraUrl: normalizeSafeStudyUrl(r.extraUrl ?? r.extra_url),
    extraLabel:
      typeof (r.extraLabel ?? r.extra_label) === 'string'
        ? String(r.extraLabel ?? r.extra_label)
            .trim()
            .slice(0, 50)
        : '',
    quiz: normalizeQuiz(r.quiz),
    approved: typeof r.approved === 'boolean' ? r.approved : true,
    hidden: typeof r.hidden === 'boolean' ? r.hidden : false,
    builtIn: Boolean(r.builtIn),
    submittedByName:
      typeof (r.submittedByName ?? r.submitted_by_name) === 'string'
        ? String(r.submittedByName ?? r.submitted_by_name)
            .trim()
            .slice(0, 40)
        : undefined,
    submittedById:
      typeof (r.submittedById ?? r.submitted_by_id) === 'string'
        ? String(r.submittedById ?? r.submitted_by_id)
            .trim()
            .slice(0, 80)
        : undefined,
    createdAt:
      typeof (r.createdAt ?? r.created_at) === 'string' ? String(r.createdAt ?? r.created_at) : undefined,
  }
}

export function filterStudyMaterials(
  items: readonly StudyMaterialItem[],
  opts: {
    grade?: StudyGrade | 'all' | 'saved'
    subject?: StudySubject | 'all'
    query?: string
    savedIds?: ReadonlySet<string>
    includePending?: boolean
  },
): StudyMaterialItem[] {
  const q = foldHu(opts.query ?? '')
  return items.filter(item => {
    if (!opts.includePending && (!item.approved || item.hidden)) return false
    if (opts.grade === 'saved') {
      if (!opts.savedIds?.has(item.id)) return false
    } else if (opts.grade && opts.grade !== 'all') {
      if (!item.grades.includes(opts.grade)) return false
    }
    if (opts.subject && opts.subject !== 'all' && item.subject !== opts.subject) return false
    if (!q) return true

    const haystack = foldHu(
      [
        item.title,
        item.authorOrTopic,
        item.summary,
        ...item.keyPoints,
        ...item.characters.map(c => `${c.name} ${c.role}`),
      ].join(' '),
    )
    return haystack.includes(q)
  })
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function buildPrintableStudyHtml(item: StudyMaterialItem): string {
  const subj = getSubjectMeta(item.subject)
  const gradesTxt = item.grades.map(g => `${g}. évf.`).join(', ')
  const keyPointsHtml = item.keyPoints.length
    ? `<h2>Fő gondolatok és vázlat</h2><ul>${item.keyPoints.map(p => `<li>${escapeHtml(p)}</li>`).join('')}</ul>`
    : ''
  const charsHtml = item.characters.length
    ? `<h2>Szereplők és kulcsfogalmak</h2><table><thead><tr><th>Név / Fogalom</th><th>Szerep / Jelentés</th></tr></thead><tbody>${item.characters
        .map(c => `<tr><td><strong>${escapeHtml(c.name)}</strong></td><td>${escapeHtml(c.role)}</td></tr>`)
        .join('')}</tbody></table>`
    : ''
  const quizHtml = item.quiz.length
    ? `<h2>Gyakorló mini-kvíz</h2><ol>${item.quiz
        .map(
          q =>
            `<li><p><strong>${escapeHtml(q.q)}</strong></p><ul>${q.opts
              .map((o, idx) => `<li>${idx === q.ans ? '✓ ' : ''}${escapeHtml(o)}</li>`)
              .join('')}</ul></li>`,
        )
        .join('')}</ol>`
    : ''

  return `<!doctype html>
<html lang="hu">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(item.title)} – SuliBell Tananyag</title>
<style>
  body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #111827; max-width: 780px; margin: 28px auto; padding: 0 20px; line-height: 1.55; }
  .meta { color: #4b5563; font-size: 0.9rem; margin-bottom: 14px; }
  h1 { margin: 0 0 6px; font-size: 1.65rem; }
  h2 { margin: 22px 0 8px; font-size: 1.15rem; border-bottom: 2px solid #e5e7eb; padding-bottom: 4px; }
  ul, ol { padding-left: 20px; }
  li { margin: 5px 0; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th, td { border: 1px solid #d1d5db; padding: 7px 10px; text-align: left; }
  th { background: #f3f4f6; }
  .foot { margin-top: 28px; font-size: 0.82rem; color: #6b7280; border-top: 1px solid #e5e7eb; padding-top: 10px; }
  @media print { body { margin: 0; } }
</style>
</head>
<body>
  <div class="meta">${escapeHtml(subj.label)} • ${escapeHtml(gradesTxt)}${item.authorOrTopic ? ` • ${escapeHtml(item.authorOrTopic)}` : ''}</div>
  <h1>${escapeHtml(item.title)}</h1>
  ${item.summary ? `<p>${escapeHtml(item.summary)}</p>` : ''}
  ${keyPointsHtml}
  ${charsHtml}
  ${quizHtml}
  <div class="foot">Készült a SuliBell Tananyagok oldalon (sulibell.com) • Nyomtatható offline vázlat</div>
</body>
</html>`
}

export const BUILT_IN_STUDY_ITEMS: ReadonlyArray<StudyMaterialItem> = [
  {
    id: 'builtin-antigone',
    slug: 'antigone',
    title: 'Antigoné',
    authorOrTopic: 'Szophoklész (ógörög dráma)',
    subject: 'literature',
    grades: ['9'],
    summary:
      'Thébai két fivére, Eteoklész és Polüneikész egymás kezétől esik el a trónharcban. Kreón király megtiltja Polüneikész eltemetését, húguk, Antigoné azonban az íratlan isteni törvényeknek engedelmeskedve mégis megadja neki a végtisztességet — ami végzetes láncreakciót indít el.',
    keyPoints: [
      'Központi konfliktus: Kreón állami törvénye vs. Antigoné íratlan erkölcsi/isteni kötelessége.',
      'Drámaszerkezet: prologosz, parodosz, 5 epeiszodion (jelenet) és sztaszimon (kardal), végül exodosz.',
      'Kreón jellemfejlődése: a makacs uralkodóból megtört apa és férj lesz, de már későn belátva hibáját.',
      'Hübrisz és katarzis: a gőg büntetése és a néző erkölcsi megtisztulása.',
    ],
    characters: [
      { name: 'Antigoné', role: 'Oidipusz lánya; eltökélt, bátor, az isteni törvényt választja az élete helyett.' },
      { name: 'Kreón', role: 'Thébai királya; rendet akar, de zsarnoki makacssága tragédiához vezet.' },
      { name: 'Iszméné', role: 'Antigoné óvatosabb testvére; eleinte fél, később osztozna a büntetésben.' },
      { name: 'Haimón', role: 'Kreón fia és Antigoné jegyese; apjával szembeszállva is kiáll az igazságért.' },
      { name: 'Teiresziasz', role: 'Vak jós, aki figyelmezteti Kreónt az istenek haragjára.' },
    ],
    videoUrl: 'https://zanza.tv/irodalom/okor/szophoklesz-antigone',
    videoLabel: 'Zanza.tv elemzés megnyitása',
    pdfUrl: 'https://mek.oszk.hu/00400/00487/00487.pdf',
    epubUrl: 'https://mek.oszk.hu/00400/00487/00487.epub',
    audioUrl: '',
    extraUrl: '',
    extraLabel: '',
    quiz: [
      { q: 'Miért tiltja meg Kreón Polüneikész eltemetését?', opts: ['Mert a város ellen támadt, így hazaárulónak tartja', 'Mert nem volt rá pénz a kincstárban', 'Mert Antigoné kérte tőle'], ans: 0 },
      { q: 'Mire hivatkozik Antigoné a tettének indoklásakor?', opts: ['A királyi rendeletre', 'Az örök, íratlan isteni törvényekre', 'A népgyűlés szavazatára'], ans: 1 },
      { q: 'Ki figyelmezteti Kreónt arra, hogy az istenek nem fogadják az áldozatokat?', opts: ['Haimón', 'Az őr', 'Teiresziasz, a vak jós'], ans: 2 },
      { q: 'Mi történik Haimónnal a dráma végén?', opts: ['Elmenekül Spártába', 'Öngyilkos lesz Antigoné sírkamrájában', 'Ő lesz Thébai új királya'], ans: 1 },
    ],
    approved: true,
    hidden: false,
    builtIn: true,
  },
  {
    id: 'builtin-egri-csillagok',
    slug: 'egri-csillagok',
    title: 'Egri csillagok',
    authorOrTopic: 'Gárdonyi Géza (történelmi regény)',
    subject: 'literature',
    grades: ['9'],
    summary:
      'Bornemissza Gergely és Cecey Éva gyermekkori barátságából születő szerelem és hősiesség története a 16. századi török hódoltság idején, amely az 1552-es egri várvédelem diadalában csúcsosodik ki.',
    keyPoints: [
      'Öt rész: Hol terem a magyar vitéz?, Oda Buda!, A rab oroszlán, Eger veszedelme, Holdfogyatkozás.',
      'Bornemissza Gergely nemcsak bátor harcos, hanem leleményes mérnök (tüzes kerék, puskaporos malom).',
      'Az egri nők hősies helytállása (pl. Baloghné, Cecey Éva) döntő szerepet kap az ostromban.',
      'Valós történelmi alap: Dobó István kb. 2000 védővel tartotta a várat a túlerővel szemben.',
    ],
    characters: [
      { name: 'Bornemissza Gergely', role: 'Árva fiúból lett egri hadnagy, a várvédelem találékony kulcsembere.' },
      { name: 'Cecey Éva (Vicuska)', role: 'Gergely szerelme és felesége; elrabolt kisfiát kutatva Egerbe szökik.' },
      { name: 'Dobó István', role: 'Eger várkapitánya; szigorú, igazságos és rendíthetetlen parancsnok.' },
      { name: 'Jumurdzsák', role: 'Félszemű török janicsár, akinek talizmángyűrűje többször gazdát cserél.' },
      { name: 'Török Bálint', role: 'Magyar főúr, aki a konstantinápolyi Héttorony fogságában raboskodik.' },
    ],
    videoUrl: 'https://nfi.hu/alapfilmek-1/alapfilmek/jatekfilmek/egri-csillagok.html',
    videoLabel: 'NFI Filmarchívum (Egri csillagok)',
    pdfUrl: 'https://mek.oszk.hu/00600/00656/00656.pdf',
    epubUrl: 'https://mek.oszk.hu/00600/00656/00656.epub',
    audioUrl: 'https://mek.oszk.hu/02200/02272/',
    extraUrl: 'https://zanza.tv/irodalom/szazadfordulo/gardonyi-geza-egri-csillagok',
    extraLabel: 'Zanza.tv videóelemzés',
    quiz: [
      { q: 'Melyik évben zajlott a regényben megörökített egri ostrom?', opts: ['1526', '1552', '1686'], ans: 1 },
      { q: 'Mi volt Jumurdzsák féltett kincse, amelyet Gergelyék elvettek tőle?', opts: ['Egy aranytőr', 'Egy zafírköves talizmángyűrű', 'Egy ezüstpecsét'], ans: 1 },
      { q: 'Hol raboskodott Török Bálint?', opts: ['A budai várban', 'A konstantinápolyi Héttoronyban', 'Bécsben'], ans: 1 },
      { q: 'Mivel segítette Gergely különösen az ostrom visszaverését?', opts: ['Tüzes kerékkel és robbanó szerkezetekkel', 'Titkos tengeri flottával', 'Békekövetek küldésével'], ans: 0 },
    ],
    approved: true,
    hidden: false,
    builtIn: true,
  },
  {
    id: 'builtin-az-arany-ember',
    slug: 'az-arany-ember',
    title: 'Az arany ember',
    authorOrTopic: 'Jókai Mór (romantikus regény)',
    subject: 'literature',
    grades: ['10'],
    summary:
      'Tímár Mihály hajóbiztos véletlenül hatalmas kincsre tesz szert a Szent Borbála elsüllyedésekor, és minden vállalkozása arannyá válik. A látszólagos gazdagság és Tímeával kötött házassága azonban nem hoz boldogságot, így a kettős élet és a Senki szigetének nyugalma között őrlődik.',
    keyPoints: [
      'Romantikus ellentétpárok: fényűző komáromi világ vs. az idilli, pénz nélküli Senki szigete.',
      'Tímár belső vívódása: társadalmi siker és becstelenségből fakadó bűntudat.',
      'Tímea (hálából hűséges, de érzelemmentes feleség) és Noémi (önzetlen, igaz szerelem) kontrasztja.',
      'A Balaton-parti halálhír teszi lehetővé, hogy Tímár újjászületve a szigeten maradjon.',
    ],
    characters: [
      { name: 'Tímár Mihály', role: 'Tehetséges hajósból milliomos „arany ember”, aki belső békéjét keresi.' },
      { name: 'Noémi', role: 'A Senki szigetének tiszta lelkű, dolgos lakója, Tímár igaz szerelme.' },
      { name: 'Tímea', role: 'Török származású árva lány; hálából megy feleségül Tímárhoz.' },
      { name: 'Athalie', role: 'Brazovics lánya; féltékeny, bosszúszomjas intrikus.' },
      { name: 'Krisztyán Tódor', role: 'Zsaroló kalandor, aki megpróbálja tönkretenni Tímárt.' },
    ],
    videoUrl: 'https://nfi.hu/alapfilmek-1/alapfilmek/jatekfilmek/az-arany-ember.html',
    videoLabel: 'NFI Filmarchívum (Az arany ember)',
    pdfUrl: 'https://mek.oszk.hu/00700/00740/00740.pdf',
    epubUrl: 'https://mek.oszk.hu/00700/00740/00740.epub',
    audioUrl: 'https://mek.oszk.hu/03100/03103/',
    extraUrl: 'https://zanza.tv/irodalom/romantika/jokai-mor-az-arany-ember',
    extraLabel: 'Zanza.tv elemzés',
    quiz: [
      { q: 'Hogyan hívták a hajót, amelyen a török kincs utazott?', opts: ['Szent Borbála', 'Tisza királynő', 'Vaskapu'], ans: 0 },
      { q: 'Mi jellemzi a Senki szigetének gazdaságát?', opts: ['Aranypénzzel fizetnek', 'Pénz nélküli cserekereskedelem és önellátás', 'Állami adózás'], ans: 1 },
      { q: 'Miért megy feleségül Tímea Tímár Mihályhoz?', opts: ['Hálából és kötelességtudatból', 'A pénzéért', 'Apja kényszerítette'], ans: 0 },
      { q: 'Ki próbálja megzsarolni Tímárt a regényben?', opts: ['Kacsuka Imre', 'Krisztyán Tódor', 'Ali Csorbadzsi'], ans: 1 },
    ],
    approved: true,
    hidden: false,
    builtIn: true,
  },
  {
    id: 'builtin-szent-peter-esernyoje',
    slug: 'szent-peter-esernyoje',
    title: 'Szent Péter esernyője',
    authorOrTopic: 'Mikszáth Kálmán (szatirikus regény)',
    subject: 'literature',
    grades: ['10'],
    summary:
      'Két szálon futó, humoros és érzelmes történet: a kis Bélyi Veronika fölé tett piros esernyőről a falu azt hiszi, Szent Péter hozta, miközben a gazdag Gregorics Pál fia, Gyuri az esernyő nyelében rejtett örökséget keresi — és rátalál az igaz szerelemre.',
    keyPoints: [
      'Kettős cselekményszál (Glogova legendája + a besztercebányai örökségkeresés), amely félúton összeér.',
      'Mikszáth kedves iróniája: a falusiak babonás hite és a kisvárosi kapzsiság kifigurázása.',
      'A piros esernyő kettős jelentése: a falu számára csodatévő ereklye, Gyuri számára vagyoni nyom.',
      'Boldog befejezés: az igazi kincs nem a nyélben lévő papír, hanem Veronika és a megtalált szerelem.',
    ],
    characters: [
      { name: 'Bélyi János', role: 'Fiatal glogovai pap, Veronika bátyja; jószívű, szerény ember.' },
      { name: 'Bélyi Veronika', role: 'Az esernyő alatt felnőtt kedves, okos lány.' },
      { name: 'Wibra György', role: 'Fiatal ügyvéd, Gregorics Pál törvénytelen fia; az örökségét keresi.' },
      { name: 'Gregorics Pál', role: 'Különc, gazdag úr, aki piros esernyőjében rejtette el fia vagyonát.' },
      { name: 'Müncz Jónásné', role: 'A bábaszéki boltosné, akinek fiai kicserélték az esernyő nyelét.' },
    ],
    videoUrl: 'https://zanza.tv/irodalom/realizmus/mikszath-kalman-szent-peter-esernyoje',
    videoLabel: 'Zanza.tv elemzés megnyitása',
    pdfUrl: 'https://mek.oszk.hu/00900/00948/00948.pdf',
    epubUrl: 'https://mek.oszk.hu/00900/00948/00948.epub',
    audioUrl: 'https://mek.oszk.hu/02900/02922/',
    extraUrl: '',
    extraLabel: '',
    quiz: [
      { q: 'Mit hittek a glogovaiak a piros esernyőről?', opts: ['Hogy Szent Péter tette a kis Veronika fölé', 'Hogy aranyból van', 'Hogy elátkozott tárgy'], ans: 0 },
      { q: 'Mi volt elrejtve az eredeti esernyő ezüst nyelében?', opts: ['Egy gyémántgyűrű', 'Gregorics Pál végrendelete és bankjegyei / utalványa', 'Egy titkos térkép'], ans: 1 },
      { q: 'Mi a foglalkozása Wibra Györgynek?', opts: ['Orvos', 'Ügyvéd', 'Tanító'], ans: 1 },
      { q: 'Mi lett végül az esernyő eredeti nyelével?', opts: ['Elégették', 'A Müncz fiúk elcserélték egy közönséges nyélre', 'A múzeumba került'], ans: 1 },
    ],
    approved: true,
    hidden: false,
    builtIn: true,
  },
  {
    id: 'builtin-ember-tragediaja',
    slug: 'az-ember-tragediaja',
    title: 'Az ember tragédiája',
    authorOrTopic: 'Madách Imre (drámai költemény)',
    subject: 'literature',
    grades: ['11'],
    summary:
      'Lucifer álmot bocsát a Paradicsomból kiűzött Ádámra és Évára, hogy az emberiség történelmének nagy korszakain át (Egyiptomtól a falanszteren át az űrig és a jégvilágig) próbára tegye hitüket. A kilátástalan jövőkép után az Úr „küzdj, és bízva bízzál” parancsa ad értelmet az életnek.',
    keyPoints: [
      '15 szín: keretszínek (1–3. és 15.) + 11 történelmi és jövőbeli álomszín (4–14.).',
      'Az eszmék ismétlődő torzulása: minden nagy eszme (szabadság, hit, tudomány) megvalósulásakor elkorcsosul.',
      'A 15. szín fordulata: az anyaság híre megállítja Ádám öngyilkossági szándékát.',
      'Fő üzenet: a cél nem biztos, de maga a küzdelem és a hit az ember méltósága.',
    ],
    characters: [
      { name: 'Ádám', role: 'Az örök kereső, tettre kész emberiség jelképe (fáraó, Danton, Kepler stb.).' },
      { name: 'Éva', role: 'A szeretet, a szépség és az élet folytonosságának megtestesítője.' },
      { name: 'Lucifer', role: 'A tagadás és kételkedés hideg szelleme, aki Ádámot kiábrándítani akarja.' },
      { name: 'Az Úr', role: 'A teremtő, aki a végén reményt és feladatot ad Ádámnak.' },
    ],
    videoUrl: 'https://zanza.tv/irodalom/romantika/madach-imre-az-ember-tragediaja',
    videoLabel: 'Zanza.tv összefoglaló',
    pdfUrl: 'https://mek.oszk.hu/00800/00849/00849.pdf',
    epubUrl: 'https://mek.oszk.hu/00800/00849/00849.epub',
    audioUrl: 'https://mek.oszk.hu/02500/02532/',
    extraUrl: 'https://nfi.hu/alapfilmek-1/alapfilmek/animacios-filmek/az-ember-tragediaja.html',
    extraLabel: 'NFI Jankovics Marcell filmadatlap',
    quiz: [
      { q: 'Hány színből áll Az ember tragédiája?', opts: ['10', '12', '15'], ans: 2 },
      { q: 'Melyik történelmi helyszínen szólal fel Ádám Dantonként?', opts: ['Párizs (IX. szín)', 'Athén (V. szín)', 'London (XI. szín)'], ans: 0 },
      { q: 'Mi történik a XII. (Falanszter) színben?', opts: ['Minden egyéniséget eltörölnek, számokkal azonosítanak', 'Ádám fáraóként piramist épít', 'Ádám az űrbe repül'], ans: 0 },
      { q: 'Hogyan hangzik a mű híres zárómondata?', opts: ['„Ember, küzdj és bízva bízzál!”', '„Minden hiábavalóság!”', '„Az ész győzedelmeskedik.”'], ans: 0 },
    ],
    approved: true,
    hidden: false,
    builtIn: true,
  },
  {
    id: 'builtin-edes-anna',
    slug: 'edes-anna',
    title: 'Édes Anna',
    authorOrTopic: 'Kosztolányi Dezső (lélektani regény)',
    subject: 'literature',
    grades: ['11', '12'],
    summary:
      'A szorgalmas, alázatos cselédlány, Édes Anna a Vizy házaspárnál szolgál az 1919-es tanácsköztársaság bukása után. A folytonos megaláztatás, az érzelmi kisemmizés és az elfojtott sérelmek végül megmagyarázhatatlannak tűnő kettős gyilkossághoz vezetnek.',
    keyPoints: [
      'Társadalmi és lélektani réteg: az úri középosztály érzéketlensége a kiszolgáltatott cselédekkel szemben.',
      'Anna némasága és túlzott szorgalma mögött felgyűlő belső feszültség.',
      'Moviszter doktor (a keresztényi irgalom szószólója) kimondja: a gazdák úgy bántak vele, mint egy géppel.',
      'A regény végén a narrátor/író is megjelenik, jelezve az empátia és megértés szükségességét.',
    ],
    characters: [
      { name: 'Édes Anna', role: 'Tökéletes, szótlan cselédlány, akit a megalázottság tör meg.' },
      { name: 'Vizy Kornél', role: 'Hivatalnok; rideg, karrierista házigazda.' },
      { name: 'Vizyné (Angéla)', role: 'Megszállottan rendmániás, birtokló úrnő, aki nem hagy magánéletet Annának.' },
      { name: 'Patikárius Jancsi', role: 'Vizyné unokaöccse; felelőtlenül elcsábítja, majd eldobja Annát.' },
      { name: 'Moviszter doktor', role: 'Idős orvos; ő érti meg egyedül Anna tettének lelki okát.' },
    ],
    videoUrl: 'https://zanza.tv/irodalom/nyugat-elso-nemzedeke/kosztolanyi-dezso-edes-anna',
    videoLabel: 'Zanza.tv elemzés megnyitása',
    pdfUrl: 'https://mek.oszk.hu/00700/00752/00752.pdf',
    epubUrl: 'https://mek.oszk.hu/00700/00752/00752.epub',
    audioUrl: 'https://mek.oszk.hu/03000/03052/',
    extraUrl: 'https://nfi.hu/alapfilmek-1/alapfilmek/jatekfilmek/edes-anna.html',
    extraLabel: 'NFI Filmarchívum (Édes Anna)',
    quiz: [
      { q: 'Melyik történelmi esemény idején kezdődik a regény?', opts: ['Az 1919-es tanácsköztársaság bukása után', 'Az 1848-as forradalom napjaiban', '1956 őszén'], ans: 0 },
      { q: 'Hogyan jellemzi Moviszter doktor Vizyék bánásmódját Annával?', opts: ['Úgy bántak vele, mint egy élettelen géppel', 'Túlságosan elkényeztették', 'Nem fizették ki a bérét'], ans: 0 },
      { q: 'Ki veri át érzelmileg Annát a házban?', opts: ['Ficsor', 'Patikárius Jancsi', 'Báthory'], ans: 1 },
      { q: 'Miért nem engedi Vizyné Annát feleségül menni Báthoryhoz?', opts: ['Félti a kényelmét és elveszítené a tökéletes cselédet', 'Báthory bűnöző volt', 'Anna szülei tiltották'], ans: 0 },
    ],
    approved: true,
    hidden: false,
    builtIn: true,
  },
  {
    id: 'builtin-jonas-konyve',
    slug: 'jonas-konyve',
    title: 'Jónás könyve',
    authorOrTopic: 'Babits Mihály (elbeszélő költemény)',
    subject: 'literature',
    grades: ['12'],
    summary:
      'Babits 1938-ban, súlyos betegen és a háború árnyékában írta meg a bibliai Jónás történetének modern átiratát. A próféta előbb elmenekül küldetése elől, végül azonban belátja, hogy a költő/próféta nem hallgathat a bűnök és az embertelenség láttán.',
    keyPoints: [
      '4 rész + a hozzá kapcsolódó lírai utóhang: Jónás imája.',
      'Önéletrajzi párhuzam: a béke és a humanizmus védelme a fasizmus és háborús őrület ellen.',
      'Ninive nem pusztul el — Isten irgalma nagyobb, mint Jónás haragja.',
      'Híres ars poetica: „mert vétkesek közt cinkos aki néma”.',
    ],
    characters: [
      { name: 'Jónás', role: 'Önironikus, esendő próféta; előbb fél, majd küldetést vállal.' },
      { name: 'Az Úr', role: 'Nem bosszúálló, hanem kegyelmes és türelmes próbatévő.' },
    ],
    videoUrl: 'https://zanza.tv/irodalom/nyugat-elso-nemzedeke/babits-mihaly-jonas-konyve-es-jonas-imaja',
    videoLabel: 'Zanza.tv érettségi elemzés',
    pdfUrl: 'https://mek.oszk.hu/00600/00602/00602.pdf',
    epubUrl: 'https://mek.oszk.hu/00600/00602/00602.epub',
    audioUrl: '',
    extraUrl: '',
    extraLabel: '',
    quiz: [
      { q: 'Melyik városba küldi az Úr Jónást prédikálni?', opts: ['Babilonba', 'Ninivébe', 'Jeruzsálembe'], ans: 1 },
      { q: 'Hogyan hangzik a mű leghíresebb etikai tétele?', opts: ['„Vétkesek közt cinkos aki néma”', '„A szépség megmenti a világot”', '„Csak tiszta forrásból”'], ans: 0 },
      { q: 'Miért haragszik Jónás a 4. részben?', opts: ['Mert az Úr megbocsátott a bűnbánó Ninivének', 'Mert elsüllyedt a hajója', 'Mert nem kapott fizetést'], ans: 0 },
      { q: 'Milyen növény ad árnyékot Jónásnak, majd szárad el?', opts: ['Olajfa', 'Tökindás bokor (tök)', 'Cédrus'], ans: 1 },
    ],
    approved: true,
    hidden: false,
    builtIn: true,
  },
  {
    id: 'builtin-tori-erettsegi-evszamok',
    slug: 'tori-erettsegi-evszamok',
    title: 'Magyar történelem kulcsévszámok (1848–1956)',
    authorOrTopic: 'Érettségi összefoglaló vázlat',
    subject: 'history',
    grades: ['11', '12'],
    summary:
      'Gyorsan átismételhető érettségi összefoglaló a modern magyar történelem legfontosabb fordulópontjairól, az áprilisi törvényektől a kiegyezésen és Trianonon át az 1956-os forradalomig.',
    keyPoints: [
      '1848. március 15. – pesti forradalom; április 11. – áprilisi törvények (polgári átalakulás).',
      '1867 – Osztrák–Magyar Kiegyezés (dualizmus, közös ügyek: külügy, hadügy, pénzügy).',
      '1920. június 4. – Trianoni békediktátum.',
      '1945–1949 – köztársaság, majd a kommunista egypártrendszer kiépülése.',
      '1956. október 23. – forradalom és szabadságharc kitörése.',
    ],
    characters: [
      { name: 'Kossuth Lajos & Széchenyi István', role: 'A reformkor és az 1848-as polgári átalakulás vezéralakjai.' },
      { name: 'Deák Ferenc', role: '„A haza bölcse”, az 1867-es kiegyezés kidolgozója.' },
      { name: 'Nagy Imre', role: 'Az 1956-os forradalom mártír miniszterelnöke.' },
    ],
    videoUrl: 'https://zanza.tv/tortenelem',
    videoLabel: 'Zanza.tv Történelem videótár',
    pdfUrl: '',
    epubUrl: '',
    audioUrl: '',
    extraUrl: '',
    extraLabel: '',
    quiz: [
      { q: 'Melyik három közös ügy tartozott a Monarchia közös minisztériumai alá 1867-től?', opts: ['Oktatás, egészségügy, közlekedés', 'Külügy, hadügy és az ezeket fedező pénzügy', 'Belügy, igazságügy, mezőgazdaság'], ans: 1 },
      { q: 'Mikor írták alá a trianoni békeszerződést?', opts: ['1918. november 11.', '1920. június 4.', '1938. november 2.'], ans: 1 },
      { q: 'Melyik napon szentesítette V. Ferdinánd az áprilisi törvényeket?', opts: ['1848. március 15.', '1848. április 11.', '1849. április 14.'], ans: 1 },
      { q: 'Ki volt a miniszterelnök az 1956-os forradalom napjaiban?', opts: ['Nagy Imre', 'Bethlen István', 'Batthyány Lajos'], ans: 0 },
    ],
    approved: true,
    hidden: false,
    builtIn: true,
  },
  {
    id: 'builtin-matek-kepletek',
    slug: 'matek-kepletek',
    title: 'Középszintű matek képletek és alaptételek',
    authorOrTopic: 'Gyors ismétlő dolgozat & érettségi előtt',
    subject: 'math',
    grades: ['9', '10', '11', '12'],
    summary:
      'A középiskolai matematika leggyakrabban használt összefüggései egy helyen: másodfokú megoldóképlet, Pitagorasz- és koszinusztétel, nevezetes azonosságok és alapvető valószínűségszámítás.',
    keyPoints: [
      'Másodfokú egyenlet: x₁,₂ = (-b ± √(b² - 4ac)) / (2a), diszkrimináns D = b² - 4ac.',
      'Nevezetes azonosságok: (a ± b)² = a² ± 2ab + b², valamint a² - b² = (a - b)(a + b).',
      'Koszinusztétel: c² = a² + b² - 2ab·cos(γ).',
      'Klasszikus valószínűség: P(A) = kedvező esetek száma / összes egyformán lehetséges eset.',
    ],
    characters: [
      { name: 'Diszkrimináns (D)', role: 'D > 0: 2 valós gyök; D = 0: 1 valós gyök; D < 0: nincs valós megoldás.' },
      { name: 'Szinusztétel', role: 'a / sin(α) = b / sin(β) = c / sin(γ) = 2R.' },
    ],
    videoUrl: 'https://zanza.tv/matematika',
    videoLabel: 'Zanza.tv Matematika videók',
    pdfUrl: '',
    epubUrl: '',
    audioUrl: '',
    extraUrl: '',
    extraLabel: '',
    quiz: [
      { q: 'Hány valós megoldása van ax² + bx + c = 0 egyenletnek, ha D = 0?', opts: ['0', '1 (kétszeres gyök)', '2 különböző'], ans: 1 },
      { q: 'Mi az (a - b)(a + b) szorzat egyszerűsített alakja?', opts: ['a² + b²', 'a² - b²', 'a² - 2ab + b²'], ans: 1 },
      { q: 'Mire redukálódik a koszinusztétel, ha γ = 90°?', opts: ['Pitagorasz-tételre (c² = a² + b²)', 'Thalesz-tételre', 'Heron-képletre'], ans: 0 },
      { q: 'Mennyi a valószínűsége, hogy egy szabályos dobókockával 5-nél nagyobb számot dobunk?', opts: ['1/6', '1/3', '1/2'], ans: 0 },
    ],
    approved: true,
    hidden: false,
    builtIn: true,
  },
  {
    id: 'builtin-romeo-es-julia',
    slug: 'romeo-es-julia',
    title: 'Rómeó és Júlia',
    authorOrTopic: 'William Shakespeare (reneszánsz tragédia)',
    subject: 'literature',
    grades: ['9'],
    summary:
      'Verona két egymással gyűlölködő nemesi családjának gyermekei, Rómeó és Júlia első látásra egymásba szeretnek. Titokban összeházasodnak, ám a családi viszály és egy félresikerült üzenet végzetes félreértéshez vezet.',
    keyPoints: [
      'Ötfelvonásos reneszánsz tragédia, a véletlenek és az elkésett hírek drámája.',
      'A két család értelmetlen gyűlölete csak a fiatalok halála árán szűnik meg.',
      'Fontos fordulópont: Mercutio és Tybalt halála, amely után Rómeót száműzik Veronából.',
      'Lőrinc barát jó szándékú terve (a tetszhalált okozó ital) végül tragédiába fordul.',
    ],
    characters: [
      { name: 'Rómeó', role: 'A Montague család fia; szenvedélyes, hűséges szerelmes.' },
      { name: 'Júlia', role: 'A Capulet család lánya; bátor és eltökélt fiatal nő.' },
      { name: 'Lőrinc barát', role: 'Ferences szerzetes, aki titokban összeadja és segíti a szerelmeseket.' },
      { name: 'Mercutio', role: 'Rómeó szellemes, forrófejű barátja; Tybalt öli meg.' },
      { name: 'Tybalt', role: 'Júlia harcias unokatestvére, a viszály egyik szítója.' },
    ],
    videoUrl: 'https://zanza.tv/irodalom/reneszansz/william-shakespeare-romeo-es-julia',
    videoLabel: 'Zanza.tv elemzés megnyitása',
    pdfUrl: 'https://mek.oszk.hu/00400/00492/00492.pdf',
    epubUrl: 'https://mek.oszk.hu/00400/00492/00492.epub',
    audioUrl: '',
    extraUrl: '',
    extraLabel: '',
    quiz: [
      { q: 'Melyik két család áll szemben egymással a műben?', opts: ['Montague és Capulet', 'York és Lancaster', 'Borgia és Medici'], ans: 0 },
      { q: 'Ki adja össze titokban Rómeót és Júliát?', opts: ['A herceg', 'Lőrinc barát', 'Benvolio'], ans: 1 },
      { q: 'Miért száműzik Rómeót Veronából?', opts: ['Mert párbajban megöli Tybaltot', 'Mert ellopta a királyi pecsétet', 'Mert nem fizetett adót'], ans: 0 },
      { q: 'Miért lesz öngyilkos Rómeó a kriptában?', opts: ['Azt hiszi, Júlia valóban meghalt', 'Elfogták a herceg katonái', 'Lőrinc barát elküldte onnan'], ans: 0 },
    ],
    approved: true,
    hidden: false,
    builtIn: true,
  },
  {
    id: 'builtin-janos-vitez',
    slug: 'janos-vitez',
    title: 'János vitéz',
    authorOrTopic: 'Petőfi Sándor (elbeszélő költemény)',
    subject: 'literature',
    grades: ['9'],
    summary:
      'Kukorica Jancsi és az árva Iluska egyszerű falusi szerelme mesebeli kalandok sorozatán át teljesedik ki: Jancsiból huszár, majd hős János vitéz lesz, aki a francia királylány keze helyett is halott szerelmét keresi meg Tündérországban.',
    keyPoints: [
      '27 fejezetből álló, népmesei elemekkel átszőtt verses elbeszélő költemény.',
      'Ütemhangsúlyos felező tizenkettes verselés (4/4 || 4/4 szótag), páros rímekkel (aabb).',
      'Két világ: valóságszerű indulás (falu, puszta, huszárélet) → mesebeli próbák (óriások, boszorkányok, Tündérország).',
      'Az örök hűség diadala: az élet vizébe dobott rózsa feltámasztja Iluskát.',
    ],
    characters: [
      { name: 'Kukorica Jancsi (János vitéz)', role: 'Árva juhászbojtárból lett bátor huszár és Tündérország királya.' },
      { name: 'Iluska', role: 'Jancsi szerelme, akit gonosz mostohája kínoz; tiszta és hűséges.' },
      { name: 'Bagó', role: 'Jancsi hűséges barátja, aki elmondja neki Iluska halálát és átadja a rózsát.' },
      { name: 'A francia királylány', role: 'János vitéz megmenti a törököktől, de ő nem fogadja el a trónt.' },
    ],
    videoUrl: 'https://nfi.hu/alapfilmek-1/alapfilmek/animacios-filmek/janos-vitez.html',
    videoLabel: 'NFI Jankovics Marcell animációs film',
    pdfUrl: 'https://mek.oszk.hu/01000/01006/01006.pdf',
    epubUrl: 'https://mek.oszk.hu/01000/01006/01006.epub',
    audioUrl: 'https://mek.oszk.hu/03400/03440/',
    extraUrl: 'https://zanza.tv/irodalom/romantika/petofi-sandor-janos-vitez',
    extraLabel: 'Zanza.tv elemzés',
    quiz: [
      { q: 'Milyen versformában íródott a János vitéz?', opts: ['Hexameterben', 'Felező tizenkettesben', 'Szonettkoszorúban'], ans: 1 },
      { q: 'Kitől kapja Jancsi a János vitéz nevet?', opts: ['A francia királytól', 'A falu bírájától', 'Az óriások királyától'], ans: 0 },
      { q: 'Mit visz magával Jancsi Iluska sírjáról?', opts: ['Egy aranygyűrűt', 'Egy rózsaszálat', 'Egy fehér kendőt'], ans: 1 },
      { q: 'Mi történik Tündérországban a történet végén?', opts: ['Iluska feltámad az élet vizétől, és ők lesznek Tündérország urai', 'Jancsi visszamegy juhásznak', 'Bagó lesz a király'], ans: 0 },
    ],
    approved: true,
    hidden: false,
    builtIn: true,
  },
  {
    id: 'builtin-a-fosveny',
    slug: 'a-fosveny',
    title: 'A fösvény',
    authorOrTopic: 'Molière (klasszicista komédia)',
    subject: 'literature',
    grades: ['10'],
    summary:
      'Harpagon, a betegesen zsugori apa minden emberi kapcsolatot pénzben mér: saját fia szerelmét akarja feleségül venni, lányát pedig hozomány nélkül adná egy gazdag öreghez — amíg el nem tűnik a kertben elásott pénzes ládikája.',
    keyPoints: [
      'Ötfelvonásos klasszicista jellemkomédia (hármas egység: tér, idő, cselekmény).',
      'Harpagon monológja a meglopás után a világirodalom egyik leghíresebb komikus-tragikomikus jelenete.',
      'A pénzéhség eltorzítja a családi kapcsolatokat, és nevetségessé teszi a főszereplőt.',
      'A végén az elveszett családtagok előkerülése oldja meg a bonyodalmat (deus ex machina).',
    ],
    characters: [
      { name: 'Harpagon', role: 'Öreg, kapzsi uzsorás, aki mindenkinél jobban szereti a pénzét.' },
      { name: 'Cléante', role: 'Harpagon fia; Marianne-t szereti, és apja vetélytársa lesz.' },
      { name: 'Élise', role: 'Harpagon lánya; titokban Valère menyasszonya.' },
      { name: 'Valère', role: 'Élise szerelme, aki intézőként férkőzik Harpagon bizalmába.' },
      { name: 'La Flèche', role: 'Cléante leleményes szolgája, aki ellopja a ládikát.' },
    ],
    videoUrl: 'https://zanza.tv/irodalom/klasszicizmus-es-felvilagosodas/moliere-a-fosveny',
    videoLabel: 'Zanza.tv elemzés megnyitása',
    pdfUrl: 'https://mek.oszk.hu/00400/00474/00474.pdf',
    epubUrl: 'https://mek.oszk.hu/00400/00474/00474.epub',
    audioUrl: '',
    extraUrl: '',
    extraLabel: '',
    quiz: [
      { q: 'Mi Harpagon legféltettebb kincse a darabban?', opts: ['Egy kastély', 'Egy tízezer aranyat rejtő ládika', 'Egy festménygyűjtemény'], ans: 1 },
      { q: 'Ki lopja el Harpagon ládikáját, hogy segítse Cléante-ot?', opts: ['La Flèche', 'Frosine', 'Anselme'], ans: 0 },
      { q: 'Hogyan próbál Valère Élise közelében maradni?', opts: ['Orvosnak adja ki magát', 'Intézőként szegődik Harpagon házába', 'Katona lesz'], ans: 1 },
      { q: 'Melyik műfajba tartozik A fösvény?', opts: ['Jellemkomédia', 'Történelmi regény', 'Óda'], ans: 0 },
    ],
    approved: true,
    hidden: false,
    builtIn: true,
  },
  {
    id: 'builtin-bank-ban',
    slug: 'bank-ban',
    title: 'Bánk bán',
    authorOrTopic: 'Katona József (nemzeti dráma)',
    subject: 'literature',
    grades: ['10'],
    summary:
      'II. Endre hadjáraton van, távollétében felesége, a merániai Gertrudis és az idegen udvaroncok kizsákmányolják az országot. Bánk nádor hazaérkezve szembesül a nép nyomorával és felesége, Melinda meggyalázásával — belső vívódása tragikus királyné-gyilkosságba torkollik.',
    keyPoints: [
      'A magyar romantikus/nemzeti dráma csúcsteljesítménye (1819).',
      'Kettős konfliktus: közéleti (magyarok vs. idegen elnyomók) és magánéleti (Bánk és Melinda becsülete).',
      'Tiborc panasza az ország sorsáról és a jobbágyok nyomoráról szól.',
      'A végén Bánk győztesnek látszó helyzete összeomlik: Melinda meghal, Bánk pedig erkölcsileg összetörik.',
    ],
    characters: [
      { name: 'Bánk bán', role: 'Magyarország nádora; hűséges a királyhoz, de kötelessége és bosszúja közé szorul.' },
      { name: 'Melinda', role: 'Bánk ártatlan, megőrülő felesége.' },
      { name: 'Gertrudis', role: 'II. Endre büszke, hatalomvágyó merániai felesége.' },
      { name: 'Ottó', role: 'Gertrudis öccse; aljas módon elcsábítja és tönkreteszi Melindát.' },
      { name: 'Tiborc', role: 'Szegény magyar jobbágy, aki Bánkhoz fordul segítségért.' },
      { name: 'Petur bán', role: 'A békétlen magyar urak vezetője.' },
    ],
    videoUrl: 'https://zanza.tv/irodalom/romantika/katona-jozsef-bank-ban',
    videoLabel: 'Zanza.tv elemzés megnyitása',
    pdfUrl: 'https://mek.oszk.hu/00700/00718/00718.pdf',
    epubUrl: 'https://mek.oszk.hu/00700/00718/00718.epub',
    audioUrl: '',
    extraUrl: '',
    extraLabel: '',
    quiz: [
      { q: 'Milyen tisztséget tölt be Bánk az országban?', opts: ['Nádor (a király helyettese)', 'Esztergomi érsek', 'Várkapitány'], ans: 0 },
      { q: 'Ki állítja össze és vezeti a békétlenek összeesküvését?', opts: ['Biberach', 'Petur bán', 'Myská bán'], ans: 1 },
      { q: 'Ki mondja el a híres panaszbeszédet a jobbágyok nyomoráról?', opts: ['Tiborc', 'Ottó', 'Solom mester'], ans: 0 },
      { q: 'Hogyan reagál II. Endre, amikor megtudja Gertrudis bűnrészességét?', opts: ['Kivégezteti Tiborcot', 'Belátja, hogy a királyné is hibás volt, és lemond a vérbosszúról', 'Háborút indít Lengyelország ellen'], ans: 1 },
    ],
    approved: true,
    hidden: false,
    builtIn: true,
  },
  {
    id: 'builtin-csongor-es-tunde',
    slug: 'csongor-es-tunde',
    title: 'Csongor és Tünde',
    authorOrTopic: 'Vörösmarty Mihály (filozófiai mesejáték)',
    subject: 'literature',
    grades: ['10'],
    summary:
      'Csongor a boldogságot és szerelmét, Tündét keresi a mesevilágban. Útja során három vándorral (Kalmár, Fejedelem, Tudós) találkozik, akik vagyonban, hatalomban és tudásban keresik a célt, ám a mű üzenete szerint az igazi boldogságot csak a szerelem adhatja meg.',
    keyPoints: [
      'A hármas út motívuma: pénz (Kalmár), hatalom (Fejedelem), tudás (Tudós) vs. szerelem (Csongor).',
      'Az Éj monológja: komor, filozófiai látomás az emberi lét mulandóságáról.',
      'A tündérvilág és a vaskos humorú földi figurák (Balga, Ilma, ördögfiak) kettőssége.',
      'Tünde lemond halhatatlanságáról Csongor szerelméért.',
    ],
    characters: [
      { name: 'Csongor', role: 'Fiatal vándor, aki Tündét és a földi boldogságot keresi.' },
      { name: 'Tünde', role: 'Tündérlány, aki a halandó szerelmet választja a halhatatlanság helyett.' },
      { name: 'Mirígy', role: 'Gonosz boszorkány, aki megpróbálja szétválasztani őket.' },
      { name: 'Balga & Ilma', role: 'Földhözragadt, humoros szolgálók, a főhősök ellenpontjai.' },
    ],
    videoUrl: 'https://zanza.tv/irodalom/romantika/vorosmarty-mihaly-csongor-es-tunde',
    videoLabel: 'Zanza.tv elemzés megnyitása',
    pdfUrl: 'https://mek.oszk.hu/01100/01122/01122.pdf',
    epubUrl: 'https://mek.oszk.hu/01100/01122/01122.epub',
    audioUrl: '',
    extraUrl: '',
    extraLabel: '',
    quiz: [
      { q: 'Kik a három vándor, akikkel Csongor a hármas útnál találkozik?', opts: ['Király, Pap, Katona', 'Kalmár, Fejedelem, Tudós', 'Kovács, Molnár, Takács'], ans: 1 },
      { q: 'Mit áldoz fel Tünde, hogy Csongorral maradhasson?', opts: ['A vagyonát', 'A halhatatlanságát', 'A hangját'], ans: 1 },
      { q: 'Ki állítja össze a csapdákat Csongor ellen?', opts: ['Mirígy, a boszorkány', 'Az Éj', 'Balga'], ans: 0 },
      { q: 'Mi az Éj monológjának fő hangulata?', opts: ['Vidám, játékos', 'Komor, filozófiai elmélkedés a világ elmúlásáról', 'Harcias'], ans: 1 },
    ],
    approved: true,
    hidden: false,
    builtIn: true,
  },
  {
    id: 'builtin-rokonok',
    slug: 'rokonok',
    title: 'Rokonok',
    authorOrTopic: 'Móricz Zsigmond (társadalmi regény)',
    subject: 'literature',
    grades: ['11'],
    summary:
      'Kopjáss Istvánt, a becsületes zsaradi tisztviselőt váratlanul főügyésszé választják. Alig lép hivatalba, máris rokonok, barátok és városi vezetők rohanják le kétes üzleti ügyekkel és szívességekkel — a korrupciós háló pedig lassan maga alá gyűri.',
    keyPoints: [
      'A két világháború közötti vidéki kisváros (Zsarátnok) korrupciójának kíméletlen rajza.',
      'A cím ironikus jelentése: mindenki „rokon”, amikor előnyt vagy pénzt akar.',
      'Kopjáss jelleme: eleinte tenni akar a városért, majd enged a kísértésnek és csapdába esik.',
      'A sertéstenyésztő telep körüli botrány és a csőd kirobbanása tragikus véghez vezet.',
    ],
    characters: [
      { name: 'Kopjáss István', role: 'Fiatal jogász, újdonsült főügyész; nem bír ellenállni a rendszer nyomásának.' },
      { name: 'Lina', role: 'Kopjáss felesége; becsületes, józan, előre megérzi a bajt.' },
      { name: 'Berci bácsi', role: 'Kopjáss nagybátyja, aki mindenáron saját hasznát lesi.' },
      { name: 'Polgármester & Kardics', role: 'A város politikai és gazdasági elitje, a panama fő mozgatói.' },
    ],
    videoUrl: 'https://zanza.tv/irodalom/nyugat-elso-nemzedeke/moricz-zsigmond-rokonok',
    videoLabel: 'Zanza.tv elemzés megnyitása',
    pdfUrl: 'https://mek.oszk.hu/01400/01451/01451.pdf',
    epubUrl: 'https://mek.oszk.hu/01400/01451/01451.epub',
    audioUrl: '',
    extraUrl: '',
    extraLabel: '',
    quiz: [
      { q: 'Milyen tisztségbe választják meg Kopjáss Istvánt a regény elején?', opts: ['Polgármesterré', 'Főügyésszé', 'Rendőrkapitánnyá'], ans: 1 },
      { q: 'Mi volt a neve a fiktív kisvárosnak, ahol a történet játszódik?', opts: ['Zsarátnok', 'Glogova', 'Komárom'], ans: 0 },
      { q: 'Ki figyelmezteti többször Kopjásst a korrupció veszélyeire?', opts: ['Berci bácsi', 'A felesége, Lina', 'Kardics'], ans: 1 },
      { q: 'Hogyan ér véget Kopjáss István története?', opts: ['Öngyilkos lesz', 'Elköltözik külföldre', 'Miniszterré választják'], ans: 0 },
    ],
    approved: true,
    hidden: false,
    builtIn: true,
  },
  {
    id: 'builtin-totek',
    slug: 'totek',
    title: 'Tóték',
    authorOrTopic: 'Örkény István (groteszk tragikomédia)',
    subject: 'literature',
    grades: ['12'],
    summary:
      'A II. világháború idején a kis mátraszentannai tűzoltócsalád két hétre vendégül látja az idegkimerült őrnagyot, abban bízva, hogy ezzel megmentik a fronton harcoló fiukat. A túlzó alkalmazkodás és az értelmetlen dobozolás végül groteszk lázadáshoz vezet.',
    keyPoints: [
      'A magyar groteszk dráma egyik legismertebb alkotása (kisregény és színdarab is).',
      'Az alkalmazkodás és a hatalom lélektana: meddig képes elmenni egy család a félelem miatt?',
      'A margarin-dobozolás szimbóluma: értelmetlen, kimerítő munka, amely mégis megnyugtatja az őrnagyot.',
      'Tragikus irónia: a fiuk már rég hősi halált halt, mielőtt az őrnagy megérkezett.',
    ],
    characters: [
      { name: 'Tót Lajos', role: 'Békés tűzoltóparancsnok, aki az őrnagy kedvéért még zseblámpával a szájában is alszik.' },
      { name: 'Tótné (Mariska) & Ágika', role: 'A család nőtagjai, akik túlzásba viszik a vendégszeretetet.' },
      { name: 'Az őrnagy', role: 'Frontról jött, ideges tiszt, aki csak dobozolás közben tud aludni.' },
      { name: 'A postás', role: 'Jóindulatból visszatartja a fia halálhírét hozó táviratot.' },
    ],
    videoUrl: 'https://nfi.hu/alapfilmek-1/alapfilmek/jatekfilmek/isten-hozta-ornagy-ur.html',
    videoLabel: 'NFI Filmarchívum (Isten hozta, őrnagy úr!)',
    pdfUrl: '',
    epubUrl: '',
    audioUrl: '',
    extraUrl: 'https://zanza.tv/irodalom/a-masodik-vilaghaboru-utani-magyar-irodalom/orkeny-istvan-totek',
    extraLabel: 'Zanza.tv elemzés',
    quiz: [
      { q: 'Milyen értelmetlen munkára veszi rá a családot az őrnagy éjszakánként?', opts: ['Kavicsválogatásra', 'Dobozolásra (dobozok hajtogatására)', 'Hólapátolásra'], ans: 1 },
      { q: 'Miért tűri el Tót Lajos az őrnagy minden szeszélyét?', opts: ['Pénzt vár tőle', 'Félti a fronton szolgáló fiát, Gyulát', 'Fél a börtöntől'], ans: 1 },
      { q: 'Mi a műfaja a Tótéknak?', opts: ['Groteszk tragikomédia', 'Történelmi eposz', 'Idill'], ans: 0 },
      { q: 'Mit használ Tót a darab legvégén?', opts: ['Margóvágót (papírvágót)', 'Tűzoltótömlőt', 'Gázálarcot'], ans: 0 },
    ],
    approved: true,
    hidden: false,
    builtIn: true,
  },
  {
    id: 'builtin-arpad-kor',
    slug: 'arpad-kor',
    title: 'Államalapítás és az Árpád-kor (997–1301)',
    authorOrTopic: 'Történelem 9. évf. összefoglaló',
    subject: 'history',
    grades: ['9'],
    summary:
      'A honfoglalás utáni magyar államszervezés fő állomásai: Szent István királysága, a vármegyerendszer és egyházszervezet kiépítése, az 1222-es Aranybulla, valamint az 1241–42-es tatárjárás és IV. Béla újjáépítése.',
    keyPoints: [
      '1000/1001 – Szent István megkoronázása, vármegyék, tized, püspökségek alapítása.',
      '1222 – II. András Aranybullája: a szerviensek (nemesek) jogainak és az ellenállási záradéknak a rögzítése.',
      '1241. április 11. – Muhi csata (tatárjárás), súlyos pusztítás.',
      'IV. Béla („második honalapító”): kővárak építése, városfejlesztés, kunok és hospesek betelepítése.',
    ],
    characters: [
      { name: 'Szent István', role: 'Az első magyar király (997–1038), a keresztény állam megteremtője.' },
      { name: 'Szent László & Könyves Kálmán', role: 'Törvényeikkel megszilárdították a feudális rendet; Horvátország megszerzése.' },
      { name: 'IV. Béla', role: 'A tatárjárás után újraszervezte és megerősítette az országot.' },
    ],
    videoUrl: 'https://zanza.tv/tortenelem/a-kozepkori-magyar-allam/az-allamalapitas',
    videoLabel: 'Zanza.tv Államalapítás videó',
    pdfUrl: '',
    epubUrl: '',
    audioUrl: '',
    extraUrl: '',
    extraLabel: '',
    quiz: [
      { q: 'Melyik évben adta ki II. András az Aranybullát?', opts: ['1000', '1222', '1301'], ans: 1 },
      { q: 'Hol szenvedett vereséget IV. Béla serege a tatároktól 1241-ben?', opts: ['Mohácsnál', 'Muhinál', 'Nándorfehérvárnál'], ans: 1 },
      { q: 'Mit jelent az Aranybulla utolsó (31.) cikkelyében szereplő ellenállási jog?', opts: ['Ha a király megszegi a törvényt, a nemesek szembeszállhatnak vele hűtlenség vádja nélkül', 'A jobbágyok szabadon költözhetnek', 'Mindenki köteles kővárat építeni'], ans: 0 },
      { q: 'Mikor halt ki férfiágon az Árpád-ház (III. András halálával)?', opts: ['1242-ben', '1301-ben', '1456-ban'], ans: 1 },
    ],
    approved: true,
    hidden: false,
    builtIn: true,
  },
  {
    id: 'builtin-hunyadiak-mohacs',
    slug: 'hunyadiak-mohacs',
    title: 'Hunyadiak kora és a három részre szakadás',
    authorOrTopic: 'Történelem 10. évf. összefoglaló',
    subject: 'history',
    grades: ['10'],
    summary:
      'A török elleni védekezés fénykora Hunyadi Jánossal és Mátyás királlyal, majd a Jagelló-kori hanyatlás, az 1526-os mohácsi csata és 1541, amikor Buda elestével az ország három részre szakadt.',
    keyPoints: [
      '1456 – Nándorfehérvári diadal (Hunyadi János és Kapisztrán János; innen ered a déli harangszó).',
      '1458–1490 – Hunyadi Mátyás: füstpénz, rendkívüli hadiadó, Fekete Sereg, reneszánsz udvar (Corvinák).',
      '1526. augusztus 29. – Mohácsi csata (II. Lajos halála), kettős királyválasztás (Szapolyai vs. Habsburg Ferdinánd).',
      '1541. augusztus 29. – Buda török elfoglalása; létrejön a Királyi Magyarország, a Hódoltság és az Erdélyi Fejedelemség.',
    ],
    characters: [
      { name: 'Hunyadi János', role: 'Kormányzó és hadvezér, aki 70 évre megállította a török előrenyomulást.' },
      { name: 'Hunyadi Mátyás', role: 'Központosított rendi monarchia megteremtője, a Fekete Sereg ura.' },
      { name: 'Zrínyi Miklós', role: 'Szigetvár hős védője (1566).' },
    ],
    videoUrl: 'https://zanza.tv/tortenelem/a-kozepkori-magyar-allam/hunyadi-matyas-uralkodasa',
    videoLabel: 'Zanza.tv Mátyás király videó',
    pdfUrl: '',
    epubUrl: '',
    audioUrl: '',
    extraUrl: '',
    extraLabel: '',
    quiz: [
      { q: 'Melyik győzelem emlékére rendelte el a pápa a déli harangszót?', opts: ['Mohács (1526)', 'Nándorfehérvár (1456)', 'Eger (1552)'], ans: 1 },
      { q: 'Mi volt a neve Mátyás király állandó zsoldosseregének?', opts: ['Fekete Sereg', 'Vörös Gárda', 'Szent Liga'], ans: 0 },
      { q: 'Melyik évben szakadt az ország három részre Buda elfoglalásával?', opts: ['1514', '1526', '1541'], ans: 2 },
      { q: 'Kik választották egymással szemben királynak 1526 után?', opts: ['Szapolyai Jánost és Habsburg I. Ferdinándot', 'Hunyadi Lászlót és V. Lászlót', 'Bocskai Istvánt és Bethlen Gábort'], ans: 0 },
    ],
    approved: true,
    hidden: false,
    builtIn: true,
  },
  {
    id: 'builtin-vilaghaboruk',
    slug: 'vilaghaboruk',
    title: 'Az I. és a II. világháború fő fordulópontjai',
    authorOrTopic: 'Történelem 11–12. évf. érettségi vázlat',
    subject: 'history',
    grades: ['11', '12'],
    summary:
      'A 20. század két világháborújának okai, szövetségi rendszerei, döntő csatái és következményei — a szarajevói merénylettől a versailles-i békéken át Stalingradig, Normandiáig és 1945-ig.',
    keyPoints: [
      '1914–1918 (I. vh.): Központi hatalmak vs. Antant; állóháború (Verdun, Doberdó), 1917-es USA-belépés, orosz forradalmak.',
      '1919–1920: Párizs környéki békék (Versailles, Trianon), Népszövetség.',
      '1939. szeptember 1. – 1945 (II. vh.): Tengelyhatalmak vs. Szövetségesek; Sztálingrád (1942–43), Normandia (1944. jún. 6.).',
      'Magyarország a II. vh.-ban: 1941-es hadba lépés, Don-kanyar (1943. jan.), 1944. márc. 19. német megszállás, holokauszt.',
    ],
    characters: [
      { name: 'Woodrow Wilson', role: 'Amerikai elnök, a 14 pont és a Népszövetség megalkotója.' },
      { name: 'Winston Churchill & Franklin D. Roosevelt', role: 'A nyugati szövetségesek vezetői a II. világháborúban.' },
    ],
    videoUrl: 'https://zanza.tv/tortenelem/a-ket-vilaghaboru-kora',
    videoLabel: 'Zanza.tv Világháborúk videótár',
    pdfUrl: '',
    epubUrl: '',
    audioUrl: '',
    extraUrl: '',
    extraLabel: '',
    quiz: [
      { q: 'Melyik esemény volt az I. világháború közvetlen kirobbantó oka 1914. június 28-án?', opts: ['A lengyelországi támadás', 'A szarajevói merénylet (Ferenc Ferdinánd meggyilkolása)', 'Pearl Harbor megtámadása'], ans: 1 },
      { q: 'Mikor történt a normandiai partraszállás (D-nap)?', opts: ['1943. január 12.', '1944. június 6.', '1945. május 8.'], ans: 1 },
      { q: 'Melyik csata jelentette a keleti front legnagyobb fordulópontját 1942–43 telén?', opts: ['Sztálingrádi csata', 'Marne-i csata', 'Midway-i csata'], ans: 0 },
      { q: 'Mikor szállta meg a náci Németország Magyarországot (Margaréta-terv)?', opts: ['1941. június 27.', '1944. március 19.', '1944. október 15.'], ans: 1 },
    ],
    approved: true,
    hidden: false,
    builtIn: true,
  },
  {
    id: 'builtin-fuggvenyek-logaritmus',
    slug: 'fuggvenyek-logaritmus',
    title: 'Függvények, hatványozás, logaritmus és sorozatok',
    authorOrTopic: 'Matematika 10–12. évf. összefoglaló',
    subject: 'math',
    grades: ['10', '11', '12'],
    summary:
      'A középszintű érettségi visszatérő feladattípusai: lineáris és másodfokú függvények csúcspontja, hatványozási és logaritmus-azonosságok, valamint számtani és mértani sorozatok képletei.',
    keyPoints: [
      'Számtani sorozat: aₙ = a₁ + (n - 1)·d, összeg: Sₙ = ((a₁ + aₙ) · n) / 2.',
      'Mértani sorozat: aₙ = a₁ · qⁿ⁻¹, összeg (q ≠ 1): Sₙ = a₁ · (qⁿ - 1) / (q - 1).',
      'Logaritmus definíciója: logₐ(b) = c ⇔ aᶜ = b (ahol a > 0, a ≠ 1, b > 0).',
      'Logaritmus-szabályok: logₐ(x·y) = logₐ(x) + logₐ(y), logₐ(xᵏ) = k·logₐ(x).',
    ],
    characters: [
      { name: 'Parabola csúcspontja', role: 'y = a(x - u)² + v esetén a csúcspont koordinátája (u; v).' },
      { name: 'Kamatos kamat', role: 'Tₙ = T₀ · (1 + p/100)ⁿ — mértani sorozat alkalmazása.' },
    ],
    videoUrl: 'https://zanza.tv/matematika/fuggvenyek-sorozatok',
    videoLabel: 'Zanza.tv Függvények & Sorozatok',
    pdfUrl: '',
    epubUrl: '',
    audioUrl: '',
    extraUrl: '',
    extraLabel: '',
    quiz: [
      { q: 'Mennyi log₂(32) értéke?', opts: ['4', '5', '6'], ans: 1 },
      { q: 'Mi az f(x) = (x - 3)² + 5 parabola tengelypontjának (csúcspontjának) helye?', opts: ['(-3; 5)', '(3; 5)', '(3; -5)'], ans: 1 },
      { q: 'Egy számtani sorozatban a₁ = 4 és d = 3. Mennyi az a₅ tag?', opts: ['16', '19', '12'], ans: 0 },
      { q: 'Mennyi 2⁻³ értéke?', opts: ['-8', '1/8', '1/6'], ans: 1 },
    ],
    approved: true,
    hidden: false,
    builtIn: true,
  },
  {
    id: 'builtin-geometria-osszes',
    slug: 'geometria-osszes',
    title: 'Síkmértan, térgeometria és koordináta-geometria',
    authorOrTopic: 'Matematika 9–12. évf. képletgyűjtemény',
    subject: 'math',
    grades: ['9', '10', '11', '12'],
    summary:
      'Minden fontos geometriai képlet egy kártyán: háromszögek és négyszögek területe, kör kerülete-területe, hasáb, gúla, henger, kúp és gömb felszíne/térfogata, valamint két pont távolsága és egyenes egyenlete.',
    keyPoints: [
      'Háromszög területe: T = (a · mₐ) / 2 = (a · b · sin γ) / 2.',
      'Kör: K = 2rπ, T = r²π; körcikk ívhossza és területe arányos a középponti szöggel.',
      'Gúla és kúp térfogata: V = (T_alap · m) / 3; Gömb: A = 4r²π, V = (4/3)r³π.',
      'Koordináta-geometria: A(x₁;y₁) és B(x₂;y₂) felezőpontja ((x₁+x₂)/2 ; (y₁+y₂)/2), távolság √((x₂-x₁)²+(y₂-y₁)²).',
    ],
    characters: [
      { name: 'Egyenes egyenlete', role: 'y = m·x + b (ahol m a meredekség = tg α, b az y-tengelymetszet).' },
      { name: 'Kör egyenlete', role: '(x - u)² + (y - v)² = r² (középpont: (u; v), sugár: r).' },
    ],
    videoUrl: 'https://zanza.tv/matematika/geometria',
    videoLabel: 'Zanza.tv Geometria videók',
    pdfUrl: '',
    epubUrl: '',
    audioUrl: '',
    extraUrl: '',
    extraLabel: '',
    quiz: [
      { q: 'Mekkora a sugara az (x - 2)² + (y + 1)² = 25 egyenletű körnek?', opts: ['25', '5', '12,5'], ans: 1 },
      { q: 'Mi a helyes képlet a kúp térfogatára?', opts: ['r²π · m', '(r²π · m) / 3', '2rπ · m'], ans: 1 },
      { q: 'Mennyi a A(1; 2) és B(5; 8) szakasz felezőpontja?', opts: ['(3; 5)', '(4; 6)', '(6; 10)'], ans: 0 },
      { q: 'Hány fok egy szabályos ötszög egy belső szöge?', opts: ['90°', '108°', '120°'], ans: 1 },
    ],
    approved: true,
    hidden: false,
    builtIn: true,
  },
  {
    id: 'builtin-angol-igeidok-level',
    slug: 'angol-igeidok-level',
    title: 'Angol igeidők és érettségi levélírás (B1–B2)',
    authorOrTopic: 'Angol nyelv gyakorló vázlat',
    subject: 'language',
    grades: ['9', '10', '11', '12'],
    summary:
      'Gyors áttekintés a leggyakrabban használt angol igeidőkről (Present Simple/Continuous, Past Simple/Continuous, Present Perfect, Future) és a hivatalos / baráti levélírás biztos fordulatairól.',
    keyPoints: [
      'Present Simple (szokások, tények: V₁ / V₁+s) vs. Present Continuous (most történik: am/is/are + V-ing).',
      'Past Simple (lezárt múlt, konkrét időpont: V₂ / did) vs. Present Perfect (tapasztalat, jelenre ható múlt: have/has + V₃).',
      'Baráti levél: Dear …, Thanks for your letter…, Write back soon!, Best wishes / Love.',
      'Hivatalos levél: Dear Sir or Madam / Dear Mr Smith, I am writing to enquire about…, Yours faithfully / Yours sincerely.',
    ],
    characters: [
      { name: 'Since vs. For', role: 'Since + kezdőpont (since 2022), For + időtartam (for three years).' },
      { name: '1. és 2. feltételes mód', role: '1.: If + Present Simple, will + V₁; 2.: If + Past Simple, would + V₁.' },
    ],
    videoUrl: 'https://zanza.tv/angol-nyelv',
    videoLabel: 'Zanza.tv Angol nyelv videók',
    pdfUrl: '',
    epubUrl: '',
    audioUrl: '',
    extraUrl: '',
    extraLabel: '',
    quiz: [
      { q: 'Melyik mondat helyes Present Perfect igeidőben?', opts: ['I have seen this film yesterday.', 'I have already seen this film.', 'I am see this film.'], ans: 1 },
      { q: 'Melyik elöljárószó áll az időtartam (pl. „two hours”) előtt?', opts: ['since', 'for', 'during'], ans: 1 },
      { q: 'Hogyan zárunk le egy angol hivatalos levelet, ha „Dear Sir or Madam”-mal kezdtük?', opts: ['Yours faithfully,', 'Yours sincerely,', 'See you soon,'], ans: 0 },
      { q: 'Egészítsd ki: „If I ___ more time, I would learn Japanese.”', opts: ['have', 'had', 'will have'], ans: 1 },
    ],
    approved: true,
    hidden: false,
    builtIn: true,
  },
  {
    id: 'builtin-magyar-nyelvtan',
    slug: 'magyar-nyelvtan',
    title: 'Magyar nyelvtan: Szófajok, mondatelemzés és szövegtípusok',
    authorOrTopic: 'Magyar nyelv érettségi vázlat',
    subject: 'language',
    grades: ['9', '10', '11', '12'],
    summary:
      'Átlátható összefoglaló a szófajok rendszeréről, az egyszerű és összetett mondatok elemzéséről (alany, állítmány, tárgy, határozók, jelzők) és a kommunikációs funkciókról (Jakobson-modell).',
    keyPoints: [
      'Alapszófajok: ige, főnév, melléknév, számnév, névmás, határozószó, igenevek.',
      'Mondatrészek: állítmány (P), alany (A), tárgy (T), határozók (H), jelzők (J: minőség-, mennyiség-, birtokos jelző).',
      'Összetett mondatok: alárendelő (főmondat + mellékmondat) vs. mellérendelő (kapcsolatos, ellentétes, választó, következtető, magyarázó).',
      'Stílusrétegek: társalgási, szépirodalmi, tudományos, közéleti, hivatalos, publicisztikai.',
    ],
    characters: [
      { name: 'Igenevek', role: 'Főnévi (-ni), melléknévi (-ó/-ő, -t/-tt, -andó/-endő), határozói (-va/-ve, -ván/-vén).' },
      { name: 'Viszonyszók', role: 'Névutó, igekötő, segédige, kötőszó, módosítószó, névelő.' },
    ],
    videoUrl: 'https://zanza.tv/magyar-nyelv',
    videoLabel: 'Zanza.tv Magyar nyelv videók',
    pdfUrl: '',
    epubUrl: '',
    audioUrl: '',
    extraUrl: '',
    extraLabel: '',
    quiz: [
      { q: 'Milyen szófajú a „futva” szó?', opts: ['Melléknévi igenév', 'Határozói igenév', 'Határozószó'], ans: 1 },
      { q: 'Melyik kötőszó jellemző az ellentétes mellérendelésre?', opts: ['és, meg', 'de, hanem, azonban', 'vagy, akár'], ans: 1 },
      { q: 'Melyik kérdésre felel a tárgy a mondatelemzésben?', opts: ['Ki? Mi?', 'Kit? Mit? Kiket? Miket?', 'Kinek a? Minek a?'], ans: 1 },
      { q: 'Melyik nem tartozik a névszók közé?', opts: ['Főnév', 'Melléknév', 'Ige'], ans: 2 },
    ],
    approved: true,
    hidden: false,
    builtIn: true,
  },
  {
    id: 'builtin-digitalis-kultura',
    slug: 'digitalis-kultura',
    title: 'Digitális kultúra: Táblázatkezelés, SQL és algoritmusok',
    authorOrTopic: 'Informatika / Digitális kultúra vázlat',
    subject: 'other',
    grades: ['9', '10', '11', '12'],
    summary:
      'A legfontosabb Excel/Calc függvények, alapvető SQL lekérdezési parancsok és algoritmikus gondolkodás (feltételek, ciklusok, számrendszerek) egy gyorsan átfutható vázlatban.',
    keyPoints: [
      'Excel alapfüggvények: SZUM / SUM, ÁTLAG / AVERAGE, DARABTELI / COUNTIF, SZUMHA / SUMIF, FKERES / VLOOKUP, HA / IF.',
      'Abszolút hivatkozás: $A$1 rögzíti az oszlopot és a sort is másoláskor.',
      'SQL lekérdezés sorrendje: SELECT … FROM … WHERE … GROUP BY … ORDER BY … DESC.',
      'Számrendszerek: bináris (2-es), decimális (10-es), hexadecimális (16-os: 0–9, A–F).',
    ],
    characters: [
      { name: 'JOIN (SQL)', role: 'Két tábla összekapcsolása közös kulcs (pl. WHERE a.id = b.a_id) alapján.' },
      { name: 'O(n) vs. O(log n)', role: 'Lineáris keresés minden elemet megnéz; bináris keresés rendezett listán felez.' },
    ],
    videoUrl: 'https://zanza.tv/informatika',
    videoLabel: 'Zanza.tv Informatika videók',
    pdfUrl: '',
    epubUrl: '',
    audioUrl: '',
    extraUrl: '',
    extraLabel: '',
    quiz: [
      { q: 'Mit csinál a $ jel az Excelben a $B$2 hivatkozásnál?', opts: ['Pénznem formátumot állít be', 'Abszolút hivatkozássá teszi a cellát (másoláskor nem tolódik el)', 'Megszorozza 2-vel'], ans: 1 },
      { q: 'Melyik SQL záradékkal szűrünk sorokra a lekérdezésben?', opts: ['ORDER BY', 'WHERE', 'GROUP BY'], ans: 1 },
      { q: 'Mennyi a bináris 1010 szám értéke tízes számrendszerben?', opts: ['8', '10', '12'], ans: 1 },
      { q: 'Melyik függvény számolja meg a feltételnek megfelelő cellákat?', opts: ['DARABTELI (COUNTIF)', 'MAX', 'KEREKÍTÉS'], ans: 0 },
    ],
    approved: true,
    hidden: false,
    builtIn: true,
  },
]
