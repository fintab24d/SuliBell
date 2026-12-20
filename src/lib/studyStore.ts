import { checkProfanity } from './moderation'
import {
  BUILT_IN_STUDY_ITEMS,
  buildPrintableStudyHtml,
  normalizeSafeStudyUrl,
  normalizeStudyItem,
  type StudyCharacter,
  type StudyGrade,
  type StudyMaterialItem,
  type StudyQuizQuestion,
  type StudySubject,
} from './studyMaterials'
import { supabase } from './supabase'

export const STUDY_FILES_CACHE = 'sulibell-study-files-v1'
const OFFLINE_MAP_KEY = 'sulibell-study-offline-v1'
const LOCAL_ITEMS_KEY = 'sulibell-study-local-items-v1'
export const STUDY_CHANGE_EVENT = 'sulibell:study-change'

function isMissingTableErr(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false
  const code = String(err.code ?? '')
  const msg = String(err.message ?? '').toLowerCase()
  return code === '42P01' || code === 'PGRST205' || msg.includes('study_materials') && msg.includes('does not exist')
}

function loadLocalOverrides(): StudyMaterialItem[] {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_ITEMS_KEY) ?? '[]')
    if (!Array.isArray(raw)) return []
    return raw.map(normalizeStudyItem).filter((x): x is StudyMaterialItem => x !== null)
  } catch {
    return []
  }
}

function saveLocalOverrides(list: StudyMaterialItem[]) {
  try {
    localStorage.setItem(LOCAL_ITEMS_KEY, JSON.stringify(list))
    window.dispatchEvent(new CustomEvent(STUDY_CHANGE_EVENT))
  } catch { /* ignore */ }
}

function mergeCatalog(dbRows: StudyMaterialItem[]): StudyMaterialItem[] {
  const bySlug = new Map<string, StudyMaterialItem>()
  const custom: StudyMaterialItem[] = []
  for (const row of dbRows) {
    if (row.slug) bySlug.set(row.slug, row)
    else custom.push(row)
  }

  const out: StudyMaterialItem[] = []
  for (const base of BUILT_IN_STUDY_ITEMS) {
    const ov = base.slug ? bySlug.get(base.slug) : undefined
    if (ov) {
      out.push({
        ...ov,
        slug: base.slug,
        builtIn: true,
      })
      if (base.slug) bySlug.delete(base.slug)
    } else {
      out.push({ ...base, builtIn: true })
    }
  }

  for (const rest of bySlug.values()) custom.push(rest)
  custom.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
  return [...custom, ...out]
}

export async function loadStudyCatalog(schoolId: string): Promise<{ items: StudyMaterialItem[]; dbReady: boolean }> {
  const local = loadLocalOverrides()
  if (!schoolId) {
    return { items: mergeCatalog(local), dbReady: false }
  }
  const { data, error } = await supabase
    .from('study_materials')
    .select('*')
    .eq('school_id', schoolId)
    .order('created_at', { ascending: false })
    .limit(200)

  if (error) {
    if (isMissingTableErr(error)) {
      return { items: mergeCatalog(local), dbReady: false }
    }
    return { items: mergeCatalog(local), dbReady: true }
  }

  const normalized = (Array.isArray(data) ? data : [])
    .map(normalizeStudyItem)
    .filter((x): x is StudyMaterialItem => x !== null)
  return { items: mergeCatalog(normalized), dbReady: true }
}

function toDbRow(schoolId: string, item: StudyMaterialItem) {
  return {
    school_id: schoolId,
    slug: item.slug ?? null,
    title: item.title,
    author_or_topic: item.authorOrTopic,
    subject: item.subject,
    grades: item.grades,
    summary: item.summary,
    key_points: item.keyPoints,
    characters: item.characters,
    video_url: item.videoUrl,
    video_label: item.videoLabel,
    pdf_url: item.pdfUrl,
    epub_url: item.epubUrl,
    audio_url: item.audioUrl,
    extra_url: item.extraUrl,
    extra_label: item.extraLabel,
    quiz: item.quiz,
    approved: item.approved,
    hidden: item.hidden,
    submitted_by_name: item.submittedByName ?? null,
    submitted_by_id: item.submittedById ?? null,
    updated_at: new Date().toISOString(),
  }
}

export async function saveAdminStudyItem(
  schoolId: string,
  item: StudyMaterialItem,
): Promise<{ ok: boolean; error?: string; dbReady: boolean }> {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(item.id)
  const payload = toDbRow(schoolId, item)

  if (item.slug) {
    const { data: existing } = await supabase
      .from('study_materials')
      .select('id')
      .eq('school_id', schoolId)
      .eq('slug', item.slug)
      .maybeSingle()
    if (existing?.id) {
      const { error } = await supabase.from('study_materials').update(payload).eq('id', existing.id)
      if (!error) return { ok: true, dbReady: true }
      if (!isMissingTableErr(error)) return { ok: false, error: error.message, dbReady: true }
    } else {
      const { error } = await supabase.from('study_materials').insert(payload)
      if (!error) return { ok: true, dbReady: true }
      if (!isMissingTableErr(error)) return { ok: false, error: error.message, dbReady: true }
    }
  } else if (isUuid) {
    const { error } = await supabase.from('study_materials').update(payload).eq('id', item.id)
    if (!error) return { ok: true, dbReady: true }
    if (!isMissingTableErr(error)) return { ok: false, error: error.message, dbReady: true }
  } else {
    const { error } = await supabase.from('study_materials').insert(payload)
    if (!error) return { ok: true, dbReady: true }
    if (!isMissingTableErr(error)) return { ok: false, error: error.message, dbReady: true }
  }

  // Helyi előnézeti tartalék (amíg a supabase/update43.sql még nincs futtatva)
  const local = loadLocalOverrides()
  const idx = item.slug
    ? local.findIndex(x => x.slug === item.slug)
    : local.findIndex(x => x.id === item.id)
  const stored: StudyMaterialItem = {
    ...item,
    id: idx >= 0 ? local[idx].id : item.id || `local-${Date.now()}`,
    createdAt: item.createdAt ?? new Date().toISOString(),
  }
  if (idx >= 0) local[idx] = stored
  else local.unshift(stored)
  saveLocalOverrides(local)
  return { ok: true, dbReady: false }
}

export async function deleteAdminStudyItem(
  schoolId: string,
  item: StudyMaterialItem,
): Promise<{ ok: boolean; error?: string }> {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(item.id)
  if (isUuid) {
    const { error } = await supabase.from('study_materials').delete().eq('school_id', schoolId).eq('id', item.id)
    if (!error) return { ok: true }
    if (!isMissingTableErr(error)) return { ok: false, error: error.message }
  }
  const local = loadLocalOverrides().filter(x => x.id !== item.id && (!item.slug || x.slug !== item.slug))
  saveLocalOverrides(local)
  return { ok: true }
}

export async function uploadStudyAsset(
  schoolId: string,
  file: File,
): Promise<{ url?: string; error?: string }> {
  const cleanName = file.name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'tananyag'
  const path = `${schoolId}/${Date.now()}-${cleanName}`
  const { error } = await supabase.storage.from('study').upload(path, file, {
    contentType: file.type || 'application/octet-stream',
    upsert: false,
  })
  if (error) return { error: error.message }
  return { url: supabase.storage.from('study').getPublicUrl(path).data.publicUrl }
}

export interface StudentStudyDraft {
  title: string
  authorOrTopic: string
  subject: StudySubject
  grades: StudyGrade[]
  summary: string
  keyPoints: string[]
  characters: StudyCharacter[]
  videoUrl: string
  pdfUrl: string
  extraUrl: string
  extraLabel: string
  quiz?: StudyQuizQuestion[]
  submittedByName: string
  submittedById: string
}

export async function submitStudentStudyItem(
  schoolId: string,
  draft: StudentStudyDraft,
): Promise<{ ok: boolean; error?: string; localOnly?: boolean }> {
  const title = draft.title.trim()
  if (title.length < 3) return { ok: false, error: 'Adj meg legalább 3 karakteres címet!' }

  const textsToCheck = [
    title,
    draft.authorOrTopic,
    draft.summary,
    ...draft.keyPoints,
    ...draft.characters.map(c => `${c.name} ${c.role}`),
    draft.extraLabel,
  ].join(' ')
  const prof = checkProfanity(textsToCheck)
  if (!prof.clean) {
    return { ok: false, error: 'A beküldött szöveg nem megfelelő kifejezést tartalmaz.' }
  }

  for (const [label, raw] of [
    ['Videó link', draft.videoUrl],
    ['PDF / dokumentum link', draft.pdfUrl],
    ['Egyéb segédanyag link', draft.extraUrl],
  ] as const) {
    if (raw.trim() && !normalizeSafeStudyUrl(raw)) {
      return { ok: false, error: `${label}: csak érvényes https:// cím adható meg!` }
    }
  }

  const videoUrl = normalizeSafeStudyUrl(draft.videoUrl)
  const pdfUrl = normalizeSafeStudyUrl(draft.pdfUrl)
  const extraUrl = normalizeSafeStudyUrl(draft.extraUrl)

  if (!draft.summary.trim() && !videoUrl && !pdfUrl && !extraUrl && draft.keyPoints.length === 0) {
    return { ok: false, error: 'Írj rövid összefoglalót / vázlatot vagy adj meg legalább egy hasznos linket!' }
  }

  const { data, error } = await supabase.rpc('submit_study_material', {
    p_school: schoolId,
    p_title: title.slice(0, 120),
    p_author_or_topic: draft.authorOrTopic.trim().slice(0, 100),
    p_subject: draft.subject,
    p_grades: draft.grades.length > 0 ? draft.grades : ['9'],
    p_summary: draft.summary.trim().slice(0, 2400),
    p_key_points: draft.keyPoints.slice(0, 12),
    p_characters: draft.characters.slice(0, 16),
    p_video_url: videoUrl,
    p_pdf_url: pdfUrl,
    p_extra_url: extraUrl,
    p_extra_label: draft.extraLabel.trim().slice(0, 50),
    p_player_id: draft.submittedById,
    p_player_name: draft.submittedByName,
  })

  if (!error) {
    const res = data as { ok?: boolean; error?: string } | null
    if (res && res.ok === false) {
      if (res.error === 'too_many_pending') {
        return { ok: false, error: 'Egyszerre legfeljebb 5 jóváhagyásra váró beküldésed lehet!' }
      }
      return { ok: false, error: res.error || 'Nem sikerült a beküldés.' }
    }
    return { ok: true }
  }

  const msg = String(error.message ?? '').toLowerCase()
  const missingRpc =
    error.code === '42883' || error.code === 'PGRST202' || msg.includes('submit_study_material')
  if (!missingRpc) {
    return { ok: false, error: error.message }
  }

  // Helyi előnézeti tartalék (amíg az update43.sql még nincs futtatva)
  const local = loadLocalOverrides()
  local.unshift({
    id: `pending-${Date.now()}`,
    title: title.slice(0, 120),
    authorOrTopic: draft.authorOrTopic.trim().slice(0, 100),
    subject: draft.subject,
    grades: draft.grades.length > 0 ? draft.grades : ['9'],
    summary: draft.summary.trim().slice(0, 2400),
    keyPoints: draft.keyPoints.slice(0, 12),
    characters: draft.characters.slice(0, 16),
    videoUrl,
    videoLabel: videoUrl ? 'Beküldött videó' : '',
    pdfUrl,
    epubUrl: '',
    audioUrl: '',
    extraUrl,
    extraLabel: draft.extraLabel.trim().slice(0, 50),
    quiz: draft.quiz ?? [],
    approved: false,
    hidden: false,
    submittedByName: draft.submittedByName,
    submittedById: draft.submittedById,
    createdAt: new Date().toISOString(),
  })
  saveLocalOverrides(local)
  return { ok: true, localOnly: true }
}

// --- Offline PWA mentés ---

export function loadOfflineStudyMap(): Record<string, StudyMaterialItem> {
  try {
    const raw = JSON.parse(localStorage.getItem(OFFLINE_MAP_KEY) ?? '{}')
    if (!raw || typeof raw !== 'object') return {}
    const out: Record<string, StudyMaterialItem> = {}
    for (const [k, v] of Object.entries(raw)) {
      const item = normalizeStudyItem(v)
      if (item) out[k] = item
    }
    return out
  } catch {
    return {}
  }
}

export async function toggleOfflineStudyItem(
  item: StudyMaterialItem,
): Promise<{ saved: boolean; map: Record<string, StudyMaterialItem> }> {
  const map = loadOfflineStudyMap()
  const willSave = !map[item.id]
  if (willSave) {
    map[item.id] = item
  } else {
    delete map[item.id]
  }
  try {
    localStorage.setItem(OFFLINE_MAP_KEY, JSON.stringify(map))
  } catch { /* ignore */ }

  if (typeof caches !== 'undefined' && typeof location !== 'undefined') {
    const urls = [item.pdfUrl, item.epubUrl, item.audioUrl, item.extraUrl]
      .filter(u => u && (u.startsWith('/') || u.startsWith(location.origin)))
    if (urls.length > 0) {
      try {
        const cache = await caches.open(STUDY_FILES_CACHE)
        if (willSave) {
          await Promise.all(
            urls.map(u =>
              fetch(u)
                .then(r => (r.ok ? cache.put(u, r) : undefined))
                .catch(() => undefined),
            ),
          )
        } else {
          await Promise.all(urls.map(u => cache.delete(u).catch(() => false)))
        }
      } catch { /* ignore */ }
    }
  }

  return { saved: willSave, map }
}

export function downloadStudyHtmlSheet(item: StudyMaterialItem) {
  const html = buildPrintableStudyHtml(item)
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const slug =
    (item.slug || item.title)
      .toLocaleLowerCase('hu')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'tananyag'
  const a = document.createElement('a')
  a.href = url
  a.download = `sulibell-${slug}-vazlat.html`
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
