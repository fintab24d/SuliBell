// Futtatás: npm run check  (Node 22.6+). Az időlogikát ellenőrzi, hálózat nélkül.
import assert from 'node:assert/strict'
import { computeState, instantOf, isLessonCancelled, nextSchoolDay, pickSchedule, schoolDaysBetween, zoned, type Lesson, type Schedule } from '../src/lib/engine.ts'
import { buildMusicWindows, computeMusicTimeline, isRadioChristmasSeason, MUSIC_AFTER_END, MUSIC_MORNING_START, type SyncTrack, type SyncWish } from '../src/lib/musicSync.ts'
import { computeChampions, getChampionBounds, type ChampionScoreRow } from '../src/lib/champions.ts'

const A = [['08:00','08:45'],['08:55','09:40'],['09:50','10:35'],['10:45','11:30'],['11:40','12:25'],['12:35','13:20'],['13:30','14:15'],['14:25','15:10']]
const lessons: Lesson[] = A.map(([s, e], i) => ({ id: `l${i + 1}`, label: `${i + 1}. óra`, start_time: s, end_time: e, position: i + 1 }))
const at = (iso: string, closed?: string[]) => {
  const z = zoned(new Date(iso), 'Europe/Budapest')
  const sch = pickSchedule([{ id: 's', name: 'N', weekdays: [], is_default: true, lessons }], z.weekday)
  return { z, st: computeState(z.secs, sch?.lessons ?? [], closed?.includes(z.date) ? 'Ünnepnap' : undefined, !sch) }
}
let n = 0; const ok = (name: string, f: () => void) => { f(); n++; console.log('  ok', name) }

ok('08:44:59 → óra vége előtt 1 mp, "hamarosan"', () => { const { st } = at('2026-10-05T06:44:59Z'); assert.equal(st.phase, 'lesson'); assert.equal(st.remaining, 1); assert.ok(st.soon) })
ok('08:45:00 → szünet, 10 perc', () => { const { st } = at('2026-10-05T06:45:00Z'); assert.equal(st.phase, 'break'); assert.equal(st.remaining, 600); assert.equal(st.next?.label, '2. óra') })
ok('08:55:00 → 2. óra kezdődik', () => { const { st } = at('2026-10-05T06:55:00Z'); assert.equal(st.phase, 'lesson'); assert.equal(st.current?.label, '2. óra') })
ok('tanítás előtt: 07:30 → 1800 mp', () => { const { st } = at('2026-10-05T05:30:00Z'); assert.equal(st.phase, 'before'); assert.equal(st.remaining, 1800) })
ok('tanítás után: 15:10', () => { assert.equal(at('2026-10-05T13:10:00Z').st.phase, 'after') })
ok('progress: 12:00 az 5. órában = 20/45', () => { const { st } = at('2026-10-05T10:00:00Z'); assert.equal(st.current?.label, '5. óra'); assert.ok(Math.abs(st.progress - 20 / 45) < 1e-9) })
ok('DST: nyári (CEST) és téli (CET) 08:00 ugyanaz', () => {
  assert.equal(at('2026-03-30T06:00:00Z').st.current?.label, '1. óra')   // CEST, UTC+2
  assert.equal(at('2026-10-26T07:00:00Z').st.current?.label, '1. óra')   // CET, UTC+1 (átállás után)
  assert.equal(at('2026-03-27T07:00:00Z').st.current?.label, '1. óra') })  // CET (átállás előtt)
ok('hétvége: nincs tanítás', () => { const { st } = at('2026-10-24T08:00:00Z'); assert.equal(st.phase, 'closed'); assert.equal(st.reason, 'Ma nincs tanítás.') })
ok('ünnepnap: 2026-10-23 zárva', () => { const { st } = at('2026-10-23T08:00:00Z', ['2026-10-23']); assert.equal(st.phase, 'closed'); assert.equal(st.reason, 'Ünnepnap') })
ok('napra szabott rend (péntek) elsőbbséget élvez', () => {
  const s: Schedule[] = [{ id: 'a', name: 'N', weekdays: [], is_default: true, lessons }, { id: 'b', name: 'P', weekdays: [5], is_default: false, lessons: [] }]
  assert.equal(pickSchedule(s, 5)?.id, 'b'); assert.equal(pickSchedule(s, 2)?.id, 'a'); assert.equal(pickSchedule(s, 6), undefined) })
const sch: Schedule[] = [{ id: 's', name: 'N', weekdays: [], is_default: true, lessons }]
ok('következő tanítási nap: szombatról hétfő', () => assert.equal(nextSchoolDay('2026-10-24', sch, [])?.date, '2026-10-26'))
ok('ünnepnap átugrása: hétfő zárva → kedd', () => assert.equal(nextSchoolDay('2026-10-24', sch, [{ day: '2026-10-26' }])?.date, '2026-10-27'))
ok('zárt péntek után hétfő', () => assert.equal(nextSchoolDay('2026-10-22', sch, [{ day: '2026-10-23' }])?.date, '2026-10-26'))
ok('visszaszámlálás pontos a tavaszi óraátállás fölött (42 óra)', () =>
  assert.equal(Math.round((instantOf('2026-03-30', 8 * 3600, 'Europe/Budapest') - Date.parse('2026-03-28T12:00:00Z')) / 1000), 42 * 3600))
ok('visszaszámlálás pontos az őszi óraátállás fölött (43 óra)', () =>
  assert.equal(Math.round((instantOf('2026-10-26', 8 * 3600, 'Europe/Budapest') - Date.parse('2026-10-24T12:00:00Z')) / 1000), 43 * 3600))
ok('tanítási napok száma: egy teljes hét = 5', () => assert.equal(schoolDaysBetween('2026-10-26', '2026-10-30', sch, []), 5))
ok('tanítási napok száma: ünnepnap levonva', () => assert.equal(schoolDaysBetween('2026-10-26', '2026-10-30', sch, [{ day: '2026-10-28' }]), 4))
ok('tanítási napok száma: hétvége = 0, fordított tartomány = 0', () => { assert.equal(schoolDaysBetween('2026-10-24', '2026-10-25', sch, []), 0); assert.equal(schoolDaysBetween('2026-10-26', '2026-10-25', sch, []), 0) })
ok('elmaradó 7–8. óra: 6. óra után (13:20) vége a tanításnak', () => {
  const chgs = [{ kind: 'cancel', lesson_label: '7-8. óra', text: 'Elmarad' }]
  const active = lessons.filter(l => !isLessonCancelled(l, chgs, false, 8))
  const cancelled = lessons.filter(l => isLessonCancelled(l, chgs, false, 8))
  assert.equal(active.length, 6)
  const st = computeState(13 * 3600 + 35 * 60, active, undefined, false, cancelled)
  assert.equal(st.phase, 'after')
  assert.equal(st.reason, 'Vége a tanításnak (7. óra elmarad)')
})
ok('elmaradó 2. óra: 1. óra után (08:45) egyből a 3. óráig (09:50) számol a szünet', () => {
  const chgs = [{ kind: 'cancel', lesson_label: '2. óra' }]
  const active = lessons.filter(l => !isLessonCancelled(l, chgs, false, 8))
  const cancelled = lessons.filter(l => isLessonCancelled(l, chgs, false, 8))
  const st = computeState(9 * 3600, active, undefined, false, cancelled)
  assert.equal(st.phase, 'break')
  assert.equal(st.next?.label, '3. óra')
  assert.equal(st.remaining, 50 * 60)
  assert.equal(st.reason, 'Szünet (2. óra elmarad)')
})

ok('musicSync: ablakok generálása 8 és 6 órás rendből', () => {
  const fullWin = buildMusicWindows(lessons)
  assert.equal(fullWin.length, 9) // m + b1..b7 + a (15:10 < 15:30)
  assert.equal(fullWin[0].key, 'm')
  assert.equal(fullWin[0].start, MUSIC_MORNING_START)
  assert.equal(fullWin[0].end, 8 * 3600)
  assert.equal(fullWin[7].key, 'b7')
  assert.equal(fullWin[8].key, 'a')
  assert.equal(fullWin[8].start, 15 * 3600 + 10 * 60)
  assert.equal(fullWin[8].end, MUSIC_AFTER_END)
  const shortWin = buildMusicWindows(lessons.slice(0, 6)) // vége: 13:20
  assert.equal(shortWin[shortWin.length - 1].key, 'a')
  assert.equal(shortWin[shortWin.length - 1].start, 13 * 3600 + 20 * 60)
  assert.equal(shortWin[shortWin.length - 1].end, MUSIC_AFTER_END)
})

const testRadio: SyncTrack[] = [
  { id: 'r1', title: 'Rádió 1', ytId: 'aaaaaaaaaa1', dur: 200 },
  { id: 'r2', title: 'Rádió 2', ytId: 'aaaaaaaaaa2', dur: 200 },
  { id: 'r3', title: 'Rádió 3', ytId: 'aaaaaaaaaa3', dur: 200 },
]

ok('musicSync: rádió kitölti az ablakot és pontos az offset', () => {
  const win = buildMusicWindows(lessons)
  const tl = computeMusicTimeline({ windows: win, wishes: [], radio: testRadio, nowSec: MUSIC_MORNING_START + 250 })
  assert.equal(tl.current?.kind, 'radio')
  assert.equal(tl.current?.track.id, 'r2')
  assert.equal(tl.current?.offset, 50)
})

ok('musicSync: szünet közben érkező kívánság a futó rádiószám után indul', () => {
  const win = buildMusicWindows(lessons)
  // Szünet 1 (b1): 08:45:00 - 08:55:00 (600 mp). Reggeli 20 perc (1200 mp) = 6*200 mp, így b1-ben r1 (k=6 -> k%3 = 0) indul 08:45-kor 200 mp-re -> 08:48:20.
  const wish: SyncWish = { id: 'w1', title: 'Wish 1', ytId: 'bbbbbbbbbb1', atSec: 8 * 3600 + 46 * 60, dur: 180 }
  const atRadio = computeMusicTimeline({ windows: win, wishes: [wish], radio: testRadio, nowSec: 8 * 3600 + 46 * 60 + 30 })
  assert.equal(atRadio.current?.kind, 'radio') // nem szakítja félbe
  const atWish = computeMusicTimeline({ windows: win, wishes: [wish], radio: testRadio, nowSec: 8 * 3600 + 45 * 60 + 210 })
  assert.equal(atWish.current?.kind, 'wish')
  assert.equal(atWish.current?.wishId, 'w1')
  assert.equal(atWish.current?.offset, 10)
})

ok('musicSync: 90 mp alatti maradék időben nem indul kívánság, következő ablakba csúszik', () => {
  const winCustom = [
    { key: 'b1', start: 0, end: 280 }, // 200 mp rádió + 80 mp maradt (< 90 mp)
    { key: 'b2', start: 3000, end: 3600 },
  ]
  const wish: SyncWish = { id: 'w1', title: 'Wish 1', ytId: 'bbbbbbbbbb1', atSec: 150, dur: 180 }
  const tlB1 = computeMusicTimeline({ windows: winCustom, wishes: [wish], radio: testRadio, nowSec: 210 })
  assert.equal(tlB1.current?.kind, 'radio')
  assert.equal(tlB1.startedWishIds.has('w1'), false)
  const tlB2 = computeMusicTimeline({ windows: winCustom, wishes: [wish], radio: testRadio, nowSec: 3010 })
  assert.equal(tlB2.current?.kind, 'wish')
  assert.equal(tlB2.current?.wishId, 'w1')
  assert.equal(tlB2.current?.offset, 10)
})

ok('musicSync: törölt kívánság helyén filler szól, későbbi slotok nem tolódnak', () => {
  const win = [{ key: 'b1', start: 0, end: 1000 }]
  const w1Active: SyncWish = { id: 'w1', title: 'W1', ytId: 'bbbbbbbbbb1', atSec: 0, dur: 180 }
  const w1Removed: SyncWish = { ...w1Active, removed: true }
  const w2: SyncWish = { id: 'w2', title: 'W2', ytId: 'bbbbbbbbbb2', atSec: 50, dur: 150 }

  const tl1Active = computeMusicTimeline({ windows: win, wishes: [w1Active, w2], radio: testRadio, nowSec: 10 })
  const tl1Removed = computeMusicTimeline({ windows: win, wishes: [w1Removed, w2], radio: testRadio, nowSec: 10 })
  assert.equal(tl1Active.current?.kind, 'wish')
  assert.equal(tl1Removed.current?.kind, 'filler')
  assert.equal(tl1Removed.current?.start, tl1Active.current?.start)
  assert.equal(tl1Removed.current?.end, tl1Active.current?.end)

  // W2 azután ugyanabban az időben és k=0 értékkel indul
  const tl2Active = computeMusicTimeline({ windows: win, wishes: [w1Active, w2], radio: testRadio, nowSec: 200 })
  const tl2Removed = computeMusicTimeline({ windows: win, wishes: [w1Removed, w2], radio: testRadio, nowSec: 200 })
  assert.equal(tl2Removed.current?.kind, 'wish')
  assert.equal(tl2Removed.current?.wishId, 'w2')
  assert.equal(tl2Removed.current?.start, tl2Active.current?.start)
  assert.equal(tl2Removed.current?.end, tl2Active.current?.end)
  // utána lévő rádió sem csúszik el
  const tl3Active = computeMusicTimeline({ windows: win, wishes: [w1Active, w2], radio: testRadio, nowSec: 350 })
  const tl3Removed = computeMusicTimeline({ windows: win, wishes: [w1Removed, w2], radio: testRadio, nowSec: 350 })
  assert.equal(tl3Removed.current?.kind, 'radio')
  assert.equal(tl3Removed.current?.track.id, tl3Active.current?.track.id)
  assert.equal(tl3Removed.current?.start, tl3Active.current?.start)
})

ok('musicSync: ünnepi rádió szezon kizárólag naptári dátumtól függ (témaváltás nem hat rá)', () => {
  assert.equal(isRadioChristmasSeason('2026-11-28'), false)
  assert.equal(isRadioChristmasSeason('2026-11-29'), true)
  assert.equal(isRadioChristmasSeason('2026-12-05'), true)
  assert.equal(isRadioChristmasSeason('2026-12-26'), true)
  assert.equal(isRadioChristmasSeason('2026-12-27'), false)
})

ok('champions: ISO hét és hónap határok + hátralévő napok', () => {
  // 2026-11-24 kedd (hétfő: 2026-11-23, előző hét: 2026-11-16..2026-11-22, előző hónap: október)
  const b = getChampionBounds('2026-11-24')
  assert.equal(b.curWeekStart, '2026-11-23')
  assert.equal(b.prevWeekStart, '2026-11-16')
  assert.equal(b.prevWeekEnd, '2026-11-22')
  assert.equal(b.daysLeftInWeek, 5)
  assert.equal(b.prevMonthStart, '2026-10-01')
  assert.equal(b.prevMonthEnd, '2026-10-31')
  assert.equal(b.daysLeftInMonth, 6)
  // Január -> előző év december
  const bJan = getChampionBounds('2026-01-05')
  assert.equal(bJan.prevMonthStart, '2025-12-01')
  assert.equal(bJan.prevMonthEnd, '2025-12-31')
})

ok('champions: heti és havi győztesek szétválasztása', () => {
  const rows: ChampionScoreRow[] = [
    // Október (havi): P1 nyer 2x, P2 1x
    { day: '2026-10-05', mode: 'snake', playerId: 'p1', name: '10.A Anna', score: 300, at: 10 },
    { day: '2026-10-06', mode: 'snake', playerId: 'p1', name: '10.A Anna', score: 400, at: 20 },
    { day: '2026-10-07', mode: 'reflex', playerId: 'p2', name: '11.D Bence', score: 500, at: 30 },
    // Előző hét (11.16–11.22): P2 nyer 2x, P1 1x
    { day: '2026-11-17', mode: 'snake', playerId: 'p2', name: '11.D Bence', score: 450, at: 40 },
    { day: '2026-11-18', mode: 'quiz', playerId: 'p2', name: '11.D Bence', score: 250, at: 50 },
    { day: '2026-11-19', mode: 'reflex', playerId: 'p1', name: '10.A Anna', score: 600, at: 60 },
    // Aktuális hét (11.23–): P3 vezet
    { day: '2026-11-23', mode: 'snake', playerId: 'p3', name: '9.A Csaba', score: 700, at: 70 },
  ]
  const st = computeChampions(rows, '2026-11-24')
  assert.equal(st.monthlyChampion?.playerId, 'p1')
  assert.equal(st.monthlyChampion?.wins, 2)
  assert.equal(st.weeklyChampion?.playerId, 'p2')
  assert.equal(st.weeklyChampion?.wins, 2)
  assert.equal(st.currentWeekTop[0]?.playerId, 'p3')
})

ok('champions: napi több játékmód győzelem összegzése + holtverseny összpont alapján', () => {
  const rows: ChampionScoreRow[] = [
    // Előző hét: P1 ugyanazon a napon nyer snake + quiz-ben (2 győzelem, össz 500 p)
    { day: '2026-11-16', mode: 'snake', playerId: 'p1', name: 'A1', score: 200, at: 10 },
    { day: '2026-11-16', mode: 'quiz', playerId: 'p1', name: 'A1', score: 300, at: 20 },
    // P2 nyer 2 különböző napon reflexben (2 győzelem, össz 800 p -> P2 nyer holtversenynél!)
    { day: '2026-11-17', mode: 'reflex', playerId: 'p2', name: 'B2', score: 400, at: 30 },
    { day: '2026-11-18', mode: 'reflex', playerId: 'p2', name: 'B2', score: 400, at: 40 },
    // Második helyezett adott napon nem kap győzelmet
    { day: '2026-11-16', mode: 'snake', playerId: 'p3', name: 'C3', score: 150, at: 5 },
  ]
  const st = computeChampions(rows, '2026-11-24')
  assert.equal(st.weeklyChampion?.playerId, 'p2')
  assert.equal(st.weeklyChampion?.wins, 2)
  assert.equal(st.weeklyChampion?.totalScore, 800)
})

const { normalizePlayerNameKey, isNameTakenByOther, sanitizePinInput, isValidPin, rankProfileSuggestions } = await import('../src/lib/playerProfile.ts')
if (normalizePlayerNameKey('  10.A   Dániel ') !== '10.a daniel') {
  throw new Error('normalizePlayerNameKey hibás normalizálás')
}
if (!isNameTakenByOther('10.a   DÁNIEL', 'p2', [{ playerId: 'p1', name: '10.A Dániel' }])) {
  throw new Error('isNameTakenByOther nem ismerte fel a foglalt nevet')
}
if (isNameTakenByOther('10.a Dániel', 'p1', [{ playerId: 'p1', name: '10.A Dániel' }])) {
  throw new Error('isNameTakenByOther a saját nevet is foglaltnak jelölte')
}
if (isNameTakenByOther('10.B Márk', 'p2', [{ playerId: 'p1', name: '10.A Dániel' }])) {
  throw new Error('isNameTakenByOther szabad nevet tiltott')
}
if (sanitizePinInput('12a345') !== '1234') {
  throw new Error('sanitizePinInput hibás PIN szűrés')
}
if (!isValidPin('4821') || isValidPin('123')) {
  throw new Error('isValidPin hibás validáció')
}

const { cleanSongTitle } = await import('../src/lib/video.ts')
const titleCases: [string, string][] = [
  ['Alan Walker - Faded (Official Music Video)', 'Alan Walker - Faded'],
  ['DESH - Kukásautó [Official Lyric Video] (4K HD)', 'DESH - Kukásautó'],
  ['Dua Lipa - Levitating (feat. DaBaby) | Official Video', 'Dua Lipa - Levitating (feat. DaBaby)'],
  ['Azahriah - 3korty (Hivatalos Videoklip) [Dalszöveggel]', 'Azahriah - 3korty'],
  ['Billie Eilish - Birds of a Feather (Official Audio)', 'Billie Eilish - Birds of a Feather'],
]
for (const [raw, expected] of titleCases) {
  const actual = cleanSongTitle(raw)
  if (actual !== expected) {
    throw new Error(`cleanSongTitle("${raw}") = "${actual}", várt: "${expected}"`)
  }
}

const vipTimeline = computeMusicTimeline({
  windows: [{ key: 'b1', start: 9 * 3600, end: 9 * 3600 + 600 }],
  wishes: [
    { id: 'norm-1', title: 'Sima Zene', ytId: 'aaaaaaaaaaa', atSec: 9 * 3600 - 120, dur: 180 },
    { id: 'vip-1', title: 'VIP Zene', ytId: 'bbbbbbbbbbb', atSec: 9 * 3600 - 30, dur: 180, vip: true },
  ],
  radio: [{ id: 'r-1', title: 'Rádió', ytId: 'ccccccccccc', dur: 180 }],
  nowSec: 9 * 3600 + 10,
})
if (vipTimeline.current?.wishId !== 'vip-1') {
  throw new Error(`computeMusicTimeline VIP elsőbbség hibás: ${vipTimeline.current?.wishId}`)
}
if (vipTimeline.upcoming.length !== 3) {
  throw new Error(`computeMusicTimeline upcoming hossza várt 3, kapott: ${vipTimeline.upcoming.length}`)
}
if (vipTimeline.startedWishIds.has('norm-1')) {
  throw new Error('computeMusicTimeline a jövőbeli upcoming kívánságot started-nek jelölte')
}

const sug = rankProfileSuggestions('dani', ['10.B Márk', '10.A Dániel', '11.A Daniella', '9.C Bence'])
if (sug[0] !== '10.A Dániel' || !sug.includes('11.A Daniella') || sug.includes('10.B Márk')) {
  throw new Error(`rankProfileSuggestions váratlan eredmény: ${JSON.stringify(sug)}`)
}

const { readFileSync } = await import('node:fs')
const radioSrc = readFileSync(new URL('../src/lib/radio.ts', import.meta.url), 'utf8')
const radioEntries = [...radioSrc.matchAll(/\{\s*id:\s*'([^']+)',\s*title:\s*(?:'[^']*'|"[^"]*"),\s*ytId:\s*'([^']+)'[^}]*dur:\s*(\d+)\s*\}/g)]
if (radioEntries.length < 85) {
  throw new Error(`Túl kevés rádió szám a katalógusban: ${radioEntries.length}`)
}
const seenRadioIds = new Set<string>()
const seenRadioYt = new Set<string>()
for (const [, rid, ryt, rdur] of radioEntries) {
  if (seenRadioIds.has(rid)) throw new Error(`Duplikált rádió id: ${rid}`)
  if (seenRadioYt.has(ryt)) throw new Error(`Duplikált rádió ytId: ${ryt}`)
  if (!/^[\w-]{11}$/.test(ryt) || Number(rdur) < 90) {
    throw new Error(`Érvénytelen rádió szám metaadat: ${rid}`)
  }
  seenRadioIds.add(rid)
  seenRadioYt.add(ryt)
}

const { resolveEventStyle } = await import('../src/lib/kinds.ts')
if (!resolveEventStyle('Március 15.', 'other').isHoliday || resolveEventStyle('Március 15.', 'other').themeClass !== 'ev-h-national') {
  throw new Error('resolveEventStyle Március 15. nemzeti ünnep felismerés hibás')
}
if (!resolveEventStyle('Karácsony', 'winter').isHoliday || resolveEventStyle('Karácsony', 'winter').icon !== '🎄') {
  throw new Error('resolveEventStyle Karácsony felismerés hibás')
}
if (resolveEventStyle('Téli szünet', 'winter').isHoliday) {
  throw new Error('resolveEventStyle Téli szünet tévesen ünnepnek lett jelölve')
}
if (!resolveEventStyle('Különleges iskolanap', 'holiday').isHoliday || resolveEventStyle('Különleges iskolanap', 'holiday').badge !== 'Ünnep') {
  throw new Error('resolveEventStyle explicit holiday fajta hibás')
}
if (resolveEventStyle('Farsangi bál', 'other').isHoliday) {
  throw new Error('resolveEventStyle word boundary hibás')
}
if (!resolveEventStyle('Farsang', 'other').isHoliday) {
  throw new Error('resolveEventStyle Farsang felismerés hibás')
}

const { weekIndexFor, weekendGameForDay, nextWeekendGameForDay, WEEKEND_GAMES } = await import('../src/lib/weekendGames.ts')
if (weekIndexFor('2026-11-28') !== weekIndexFor('2026-11-29')) {
  throw new Error('weekIndexFor: azonos hétvége szombatja és vasárnapja eltérő hétre esett')
}
if (weekendGameForDay('2026-11-28') !== weekendGameForDay('2026-11-29')) {
  throw new Error('weekendGameForDay: szombat és vasárnap eltérő játékot kapott')
}
const rotIds = [
  weekendGameForDay('2026-11-23'),
  weekendGameForDay('2026-11-30'),
  weekendGameForDay('2026-12-07'),
  weekendGameForDay('2026-12-14'),
  weekendGameForDay('2026-12-21'),
]
if (new Set(rotIds).size !== WEEKEND_GAMES.length || weekendGameForDay('2026-12-28') !== rotIds[0]) {
  throw new Error(`Heti rotáció hibás sorozat: ${JSON.stringify(rotIds)}`)
}
if (nextWeekendGameForDay('2026-11-28').id !== weekendGameForDay('2026-12-05')) {
  throw new Error('nextWeekendGameForDay nem egyezik a következő hétvége játékával')
}

const { parseLrc } = await import('../src/lib/lyrics.ts')
const parsedLrc = parseLrc('[00:10.50] Hello world\n[00:12.00]Egy<00:12.30>kettő<00:12.60>három')
if (parsedLrc.length !== 2 || parsedLrc[0].text !== 'Hello world' || parsedLrc[1].text !== 'Egy kettő három') {
  throw new Error(`parseLrc szóköz megőrzés hibás: ${JSON.stringify(parsedLrc)}`)
}

const {
  ADVENT_STORAGE_KEY,
  LEGACY_ADVENT_SYNC_KEY,
  mergeAdventData,
  mergeBestScores,
  mergeAdventOpenedDays,
  sanitizeAdventData,
} = await import('../src/lib/accountMerge.ts')
const mergedScores = mergeBestScores({ snake: 120, weekend_dino: 80, invalid_key: 999 }, { snake: 90, catch_christmas: 210 })
if (mergedScores.snake !== 120 || mergedScores.weekend_dino !== 80 || mergedScores.catch_christmas !== 210 || 'invalid_key' in mergedScores) {
  throw new Error(`mergeBestScores hibás: ${JSON.stringify(mergedScores)}`)
}
const mergedDays = mergeAdventOpenedDays([1, 5, 10, 99], [2, 5, 12])
if (mergedDays.join(',') !== '1,2,5,10,12') {
  throw new Error(`mergeAdventOpenedDays hibás: ${JSON.stringify(mergedDays)}`)
}
ok('accountMerge: advent kulcsok, sanitizeAdventData és mergeAdventData', () => {
  assert.equal(ADVENT_STORAGE_KEY, 'sulibell_advent_2026_v1')
  assert.equal(LEGACY_ADVENT_SYNC_KEY, 'sulibell-advent-v1')
  assert.equal(sanitizeAdventData(null), null)
  assert.equal(sanitizeAdventData([]), null)
  const sanitized = sanitizeAdventData({
    openedDays: [1, 27, 0, 5, 5],
    themeMode: 'invalid_mode',
    bellSound: 'bad-bell',
    snowEnabled: 1,
    santaFrameEnabled: true,
  })
  assert.deepEqual(sanitized, {
    openedDays: [1, 5],
    themeMode: 'auto',
    snowEnabled: false,
    santaFrameEnabled: true,
    snakeSkinEnabled: false,
    bellSound: null,
  })
  const merged = mergeAdventData(
    { openedDays: [1, 3], themeMode: 'aurora', snowEnabled: true, bellSound: 'sleigh-bells' },
    { openedDays: [2, 3, 9], themeMode: 'off', snowEnabled: false, bellSound: 'hohoho' }
  )
  assert.deepEqual(merged, {
    openedDays: [1, 2, 3, 9],
    themeMode: 'aurora',
    snowEnabled: true,
    santaFrameEnabled: false,
    snakeSkinEnabled: false,
    bellSound: 'sleigh-bells',
  })
})

const { normalizeRoles, hasAdminRole, hasAllUnlockRole, hasStaffQuickRole, hasDjRole, hasTestLabRole, has2faRole } = await import('../src/lib/ranks.ts')
const cleanRoles = normalizeRoles(['dj', 'owner', 'invalid', 'dj', 'tester'])
if (
  cleanRoles.join(',') !== 'owner,dj,tester' ||
  !hasAdminRole(cleanRoles) ||
  !hasStaffQuickRole(cleanRoles) ||
  !hasAllUnlockRole(cleanRoles) ||
  !hasDjRole(cleanRoles) ||
  !hasTestLabRole(cleanRoles)
) {
  throw new Error(`ranks logika hibás: ${JSON.stringify(cleanRoles)}`)
}
const ownerOnly = normalizeRoles(['owner'])
if (!hasAdminRole(ownerOnly) || !hasStaffQuickRole(ownerOnly) || hasAllUnlockRole(ownerOnly) || !hasTestLabRole(ownerOnly)) {
  throw new Error('owner rang jogosultsága hibás')
}
const adminOnly = normalizeRoles(['admin'])
if (!hasAdminRole(adminOnly) || !hasStaffQuickRole(adminOnly) || hasAllUnlockRole(adminOnly) || hasDjRole(adminOnly) || hasTestLabRole(adminOnly)) {
  throw new Error('admin rang nem kaphat automata all-unlock vagy Tesztelő Labor jogot')
}
const modOnly = normalizeRoles(['mod'])
if (hasAdminRole(modOnly) || !hasStaffQuickRole(modOnly) || hasAllUnlockRole(modOnly) || hasDjRole(modOnly) || hasTestLabRole(modOnly)) {
  throw new Error('mod rang jogosultsága hibás')
}
const testerOnly = normalizeRoles(['tester'])
if (hasAdminRole(testerOnly) || hasStaffQuickRole(testerOnly) || !hasAllUnlockRole(testerOnly) || hasDjRole(testerOnly) || !hasTestLabRole(testerOnly)) {
  throw new Error('tester rang jogosultsága hibás')
}
const djOnly = normalizeRoles(['dj'])
if (hasAdminRole(djOnly) || hasStaffQuickRole(djOnly) || hasAllUnlockRole(djOnly) || !hasDjRole(djOnly) || hasTestLabRole(djOnly)) {
  throw new Error('dj rang jogosultsága hibás')
}
const studentSpecial = normalizeRoles(['og'])
if (hasAdminRole(studentSpecial) || hasStaffQuickRole(studentSpecial) || hasAllUnlockRole(studentSpecial) || hasDjRole(studentSpecial) || hasTestLabRole(studentSpecial) || has2faRole(studentSpecial)) {
  throw new Error('og rang jogosultsága hibás')
}
if (
  !has2faRole(['owner']) ||
  !has2faRole(['admin']) ||
  !has2faRole(['mod']) ||
  !has2faRole(['tester']) ||
  has2faRole(['dj']) ||
  has2faRole([])
) {
  throw new Error('has2faRole jogosultsága hibás')
}
if (
  sanitizePinInput('12a34567', 6) !== '123456' ||
  !isValidPin('482190', 6) ||
  isValidPin('4821', 6) ||
  !isValidPin('4821', '4or6') ||
  !isValidPin('482190', '4or6')
) {
  throw new Error('6 jegyű PIN validáció hibás')
}

const {
  BETA_FEATURES,
  BETA_PREFIX,
  isActiveBetaFeature,
  isBetaAnnouncement,
  parseBetaLiveIds,
  isBetaFeatureEnabled,
  setActiveBetaContext,
} = await import('../src/lib/betaFeatures.ts')
ok('betaFeatures: __BETA__ szűrés, parse és sandbox vs éles kapu', () => {
  assert.equal(isBetaAnnouncement(`${BETA_PREFIX}{"liveIds":["zen-clock-mode"]}`), true)
  assert.equal(isBetaAnnouncement('Normál közlemény'), false)
  const parsed = parseBetaLiveIds([
    { text: 'Sima közlemény' },
    { text: `${BETA_PREFIX}{"liveIds":["zen-clock-mode","  "]}` },
  ])
  assert.equal(parsed.has('zen-clock-mode'), true)
  assert.equal(parsed.has('live-tab-timer'), false)
  // Éles oldalon csak az élesített béta funkció aktív
  assert.equal(isBetaFeatureEnabled('zen-clock-mode', { sandbox: false, liveIds: parsed }), true)
  assert.equal(isBetaFeatureEnabled('live-tab-timer', { sandbox: false, liveIds: parsed }), false)
  // /teszteles (sandbox) oldalon minden új béta funkció alapból aktív, és helyileg felülírható
  assert.equal(isBetaFeatureEnabled('live-tab-timer', { sandbox: true, liveIds: parsed }), true)
  assert.equal(isBetaFeatureEnabled('live-tab-timer', { sandbox: true, sandboxOverrides: { 'live-tab-timer': false }, liveIds: parsed }), false)
  // Új 5.16-os béta funkciók alapból csak /teszteles-en aktívak
  const compactDef = BETA_FEATURES.find(f => f.id === 'compact-focus-mode')
  const diffDef = BETA_FEATURES.find(f => f.id === 'game-difficulties')
  const hexDef = BETA_FEATURES.find(f => f.id === 'hex-cica')
  assert.equal(compactDef?.defaultLive, false)
  assert.equal(diffDef?.defaultLive, false)
  assert.equal(hexDef?.defaultLive, false)
  setActiveBetaContext({ sandbox: true, liveIds: parsed })
  assert.equal(isActiveBetaFeature('compact-focus-mode'), true)
  assert.equal(isActiveBetaFeature('game-difficulties'), true)
  assert.equal(isActiveBetaFeature('hex-cica'), true)
  setActiveBetaContext({ sandbox: false, liveIds: parsed })
  assert.equal(isActiveBetaFeature('compact-focus-mode'), false)
  assert.equal(isActiveBetaFeature('game-difficulties'), false)
  assert.equal(isActiveBetaFeature('hex-cica'), false)
})

const { newCatch, stepCatch } = await import('../src/lib/catch.ts')
ok('catch: nehézségi szintek (élet és lépés)', () => {
  assert.equal(newCatch('easy').lives, 6)
  assert.equal(newCatch('normal').lives, 5)
  assert.equal(newCatch('hard').lives, 4)
  assert.equal(newCatch('extreme').lives, 3)
  for (const diff of ['easy', 'normal', 'hard', 'extreme'] as const) {
    const c = newCatch(diff)
    stepCatch(c, 0.05, () => 0.1, diff)
    assert.equal(c.dead, false)
  }
})

const { mergeSongWish } = await import('../src/lib/musicSync.ts')
ok('jukebox: mergeSongWish megőrzi az approvedAt időt és frissíti a ytId-t', () => {
  const createdMs = Date.UTC(2026, 11, 9, 7, 10, 0) // 08:10 CET
  const approvedMs = Date.UTC(2026, 11, 9, 9, 42, 0) // 10:42 CET
  const merged = mergeSongWish(
    [{ id: 'jb-1', day: '2026-12-09', kind: 'music', title: 'Régi cím', by: '10.A', ytId: 'oldYtId1234', votes: 1, at: createdMs }],
    { id: 'jb-1', day: '2026-12-09', kind: 'music', title: 'Új cím', by: '10.A', ytId: 'newYtId5678', votes: 2, at: approvedMs, approved: true, approvedAt: approvedMs, vip: true },
  )
  assert.equal(merged.length, 1)
  assert.equal(merged[0].at, approvedMs)
  assert.equal(merged[0].approvedAt, approvedMs)
  assert.equal(merged[0].ytId, 'newYtId5678')
  assert.equal(merged[0].title, 'Új cím')
  assert.equal(merged[0].vip, true)

  // Két különböző jb-* sor azonos címmel NEM olvadhat egybe
  const two = mergeSongWish(
    merged,
    { id: 'jb-2', day: '2026-12-09', kind: 'music', title: 'Új cím', by: '11.A', ytId: 'otherYt9999', votes: 1, at: approvedMs + 5000 },
  )
  assert.equal(two.length, 2)
})

const {
  DEFAULT_TV_DISPLAY,
  TV_DISPLAY_PREFIX,
  isTvDisplayAnnouncement,
  parseTvDisplayFromAnnouncements,
  resolveTvDisplayAppearance,
} = await import('../src/lib/tvDisplay.ts')
ok('tvDisplay: __TV_DISPLAY__ parse és központi megjelenés-feloldás', () => {
  assert.equal(isTvDisplayAnnouncement(`${TV_DISPLAY_PREFIX}{}`), true)
  assert.equal(isTvDisplayAnnouncement('Sima közlemény'), false)
  assert.deepEqual(parseTvDisplayFromAnnouncements([]), DEFAULT_TV_DISPLAY)

  const decAuto = resolveTvDisplayAppearance(DEFAULT_TV_DISPLAY, '2026-12-09')
  assert.equal(decAuto.holidayTheme, 'christmas')
  assert.equal(decAuto.vipTheme, null)
  assert.equal(decAuto.snowOn, true)
  assert.equal(decAuto.xmasDecorAfterDec5, true)

  const octAuto = resolveTvDisplayAppearance(DEFAULT_TV_DISPLAY, '2026-10-15')
  assert.equal(octAuto.holidayTheme, 'off')
  assert.equal(octAuto.snowOn, false)

  const parsed = parseTvDisplayFromAnnouncements([
    { text: `${TV_DISPLAY_PREFIX}${JSON.stringify({ skin: 'gold-vip', theme: 'dark', snow: 'on', holidayDecor: false, santaFrame: true, potato: false })}` },
  ])
  const goldTv = resolveTvDisplayAppearance(parsed, '2026-12-09')
  assert.equal(goldTv.holidayTheme, 'off')
  assert.equal(goldTv.vipTheme, 'gold-vip')
  assert.equal(goldTv.snowOn, true)
  assert.equal(goldTv.santaFrame, true)
  assert.equal(goldTv.brandHoliday, true)

  const potatoTv = resolveTvDisplayAppearance({ ...DEFAULT_TV_DISPLAY, potato: true }, '2026-12-09')
  assert.equal(potatoTv.snowOn, false)
  assert.equal(potatoTv.xmasDecorAfterDec5, false)
})

const { ARENA_MAX_SCORE, calcSnakePoints, sanitizeArenaScore } = await import('../src/lib/arenaScore.ts')
ok('arenaScore: extrém Snake 6000+ pont és Aréna pontszám-szanitizálás', () => {
  assert.equal(calcSnakePoints(160, 'extreme'), 6400)
  assert.equal(calcSnakePoints(305, 'extreme'), 12200)
  assert.equal(calcSnakePoints(-5, 'extreme'), 0)
  assert.equal(sanitizeArenaScore(6500), 6500)
  assert.equal(sanitizeArenaScore(25000), 25000)
  assert.equal(sanitizeArenaScore(0), 0)
  assert.equal(sanitizeArenaScore(-10), 0)
  assert.equal(sanitizeArenaScore(Number.NaN), 0)
  assert.equal(sanitizeArenaScore(ARENA_MAX_SCORE + 5000), ARENA_MAX_SCORE)
})

const { isDirectImageUrl, normalizeAnnouncementNote } = await import('../src/lib/announcements.ts')
ok('announcements: Discord képes közlemények és inline kép-URL-ek feloldása', () => {
  const signed = 'https://cdn.discordapp.com/attachments/111/222/plakat.png?ex=1234&is=5678&hm=abcd'
  assert.equal(isDirectImageUrl(signed), true)
  assert.equal(isDirectImageUrl('http://cdn.discordapp.com/attachments/1/2/a.png'), false)

  const imgOnly = normalizeAnnouncementNote({
    id: 'dc-1',
    text: '💬 Péter képet osztott meg',
    caption: '',
    images: [signed],
    author: 'Péter',
  })
  assert.ok(imgOnly)
  assert.equal(imgOnly.text, '')
  assert.deepEqual(imgOnly.images, [signed])
  assert.equal(imgOnly.author, 'Péter')

  const inline = normalizeAnnouncementNote({
    id: 'db-1',
    text: `Holnap nincs első óra! https://sulibell.com/plakat.webp`,
  })
  assert.ok(inline)
  assert.equal(inline.text, 'Holnap nincs első óra!')
  assert.deepEqual(inline.images, ['https://sulibell.com/plakat.webp'])
})

const { isFestiveVibeSeason } = await import('../src/lib/vibeSeason.ts')
ok('vibeSeason: ünnepi reakciók naptól napig nov. 29. és dec. 26. között', () => {
  assert.equal(isFestiveVibeSeason('2026-11-28'), false)
  assert.equal(isFestiveVibeSeason('2026-11-29'), true)
  assert.equal(isFestiveVibeSeason('2026-12-10'), true)
  assert.equal(isFestiveVibeSeason('2026-12-26'), true)
  assert.equal(isFestiveVibeSeason('2026-12-27'), false)
  assert.equal(isFestiveVibeSeason(''), false)
})

const { flattenTickerText, calcTvNoteHoldMs, pickActiveTvNote } = await import('../src/lib/tvTicker.ts')
ok('tvTicker: hírsáv szövegsimítás és dinamikus közlemény-időzítés', () => {
  assert.equal(flattenTickerText('Első sor\nMásodik   sor'), 'Első sor • Második sor')
  assert.equal(calcTvNoteHoldMs('Rövid közlemény'), 10_000)
  const longText = 'A'.repeat(160)
  assert.equal(calcTvNoteHoldMs(longText), 24_000)
  assert.equal(calcTvNoteHoldMs('B'.repeat(500)), 45_000)

  const list = [{ id: 'a', text: 'Rövid' }, { id: 'b', text: longText }]
  assert.equal(pickActiveTvNote([], 0), null)
  assert.equal(pickActiveTvNote(list, 5_000)?.id, 'a')
  assert.equal(pickActiveTvNote(list, 15_000)?.id, 'b')
  assert.equal(pickActiveTvNote(list, 34_000)?.id, 'a')
})

const {
  DEFAULT_EXTRAS_CONFIG,
  EXTRAS_PREFIX,
  isExtrasAnnouncement,
  normalizeExtrasConfig,
  parseExtrasFromAnnouncements,
} = await import('../src/lib/extras.ts')
ok('extras: __EXTRAS__ parse, üres mezők és URL-validáció', () => {
  assert.equal(isExtrasAnnouncement(`${EXTRAS_PREFIX}{}`), true)
  assert.equal(isExtrasAnnouncement('Normál közlemény'), false)
  assert.deepEqual(parseExtrasFromAnnouncements([]), DEFAULT_EXTRAS_CONFIG)

  const custom = parseExtrasFromAnnouncements([
    {
      text: `${EXTRAS_PREFIX}${JSON.stringify({
        badge: '',
        title: 'Új Extrák',
        subtitle: 'Hamarosan érkeznek a csomagok!',
        imageUrl: 'https://example.com/kep.png',
        imageCaption: '',
      })}`,
    },
  ])
  assert.equal(custom.badge, '')
  assert.equal(custom.title, 'Új Extrák')
  assert.equal(custom.subtitle, 'Hamarosan érkeznek a csomagok!')
  assert.equal(custom.imageUrl, 'https://example.com/kep.png')
  assert.equal(custom.imageCaption, '')

  const badUrl = normalizeExtrasConfig({ imageUrl: 'javascript:alert(1)' })
  assert.equal(badUrl.imageUrl, DEFAULT_EXTRAS_CONFIG.imageUrl)
  const hiddenImg = normalizeExtrasConfig({ imageUrl: '' })
  assert.equal(hiddenImg.imageUrl, '')

  assert.equal(DEFAULT_EXTRAS_CONFIG.items.length, 3)
  assert.equal(DEFAULT_EXTRAS_CONFIG.items.every(i => i.approved === false), true)
  assert.equal(custom.items.length, 3)
  assert.equal(custom.items.every(i => i.approved === false), true)

  const approvedOne = parseExtrasFromAnnouncements([
    {
      text: `${EXTRAS_PREFIX}${JSON.stringify({
        items: [{ id: 'mini-naptar', approved: true, fileUrl: 'javascript:bad()' }],
      })}`,
    },
  ])
  assert.equal(approvedOne.items.find(i => i.id === 'mini-naptar')?.approved, true)
  assert.equal(approvedOne.items.find(i => i.id === 'mini-naptar')?.fileUrl, '/extrak-fajlok/sulibell-mini-naptar.html')
  assert.equal(approvedOne.items.find(i => i.id === 'konyvjelzo')?.approved, false)
})

const { mergeSiteAndDiscordAnnouncements } = await import('../src/lib/announcements.ts')
ok('announcements: újabb Discord vagy webes közlemény felülírja a régebbi Discord közleményt', () => {
  const dcOld = { id: 'dc-1', text: '💬 Régi Discord', caption: 'Régi Discord', author: 'A', at: 1000 }
  const dcNew = { id: 'dc-2', text: '💬 Új Discord', caption: 'Új Discord', author: 'B', at: 2000 }
  const onlyDc = mergeSiteAndDiscordAnnouncements([], [dcOld, dcNew])
  assert.equal(onlyDc.length, 1)
  assert.equal(onlyDc[0].id, 'dc-2')

  const siteOlder = { id: 's-1', text: 'Régi webes', created_at: new Date(1500).toISOString() }
  const dcWins = mergeSiteAndDiscordAnnouncements([siteOlder], [dcOld, dcNew])
  assert.deepEqual(dcWins.map(x => x.id), ['dc-2', 's-1'])

  const siteNewer = { id: 's-2', text: 'Új webes', created_at: new Date(3000).toISOString() }
  const siteOverridesDc = mergeSiteAndDiscordAnnouncements([siteOlder, siteNewer], [dcOld, dcNew])
  assert.deepEqual(siteOverridesDc.map(x => x.id), ['s-2', 's-1'])
})

const {
  APP_CONFIG_PREFIX,
  DEFAULT_APP_CONFIG,
  isAppConfigAnnouncement,
  isAppVersionOlder,
  normalizeAppConfig,
  parseAppConfigFromAnnouncements,
} = await import('../src/lib/appConfig.ts')
ok('appConfig: központi applikáció-beállítások feldolgozása, URL-védelem és verzió-összehasonlítás', () => {
  const def = parseAppConfigFromAnnouncements([{ text: 'Sima közlemény' }])
  assert.equal(def.status, DEFAULT_APP_CONFIG.status)
  assert.equal(def.apkUrl, '/sulibell.apk')
  assert.equal(isAppConfigAnnouncement(`${APP_CONFIG_PREFIX}{}`), true)
  assert.equal(isAppConfigAnnouncement('Sima közlemény'), false)

  const custom = parseAppConfigFromAnnouncements([
    {
      text: `${APP_CONFIG_PREFIX}${JSON.stringify({
        status: 'live',
        apkUrl: 'https://example.com/SuliBell-v1.2.0.apk',
        latestVersion: 'v1.2.0',
        minVersion: '1.0.0',
        apkSizeLabel: '24 MB',
        releaseNotes: 'Új widget',
        pwaEnabled: true,
        showDesktopApk: true,
        inAppBannerEnabled: true,
        inAppBannerText: 'Frissítés elérhető',
        forceUpdate: false,
      })}`,
    },
  ])
  assert.equal(custom.status, 'live')
  assert.equal(custom.apkUrl, 'https://example.com/SuliBell-v1.2.0.apk')
  assert.equal(custom.latestVersion, '1.2.0')
  assert.equal(custom.apkSizeLabel, '24 MB')
  assert.equal(custom.showDesktopApk, true)
  assert.equal(custom.inAppBannerEnabled, true)

  const badUrl = normalizeAppConfig({ apkUrl: 'javascript:alert(1)' })
  assert.equal(badUrl.apkUrl, DEFAULT_APP_CONFIG.apkUrl)
  assert.equal(isAppVersionOlder('1.0.0', '1.0.1'), true)
  assert.equal(isAppVersionOlder('1.2.0', '1.10.0'), true)
  assert.equal(isAppVersionOlder('1.2.0', '1.2.0'), false)
  assert.equal(isAppVersionOlder('2.0.0', '1.9.9'), false)
})

const { clampCompactWindowPos, sanitizeStoredWindowPos } = await import('../src/lib/focusWindow.ts')
ok('focusWindow: kompakt ablak pozíciójának képernyőn belül tartása és tárolt koordináta szűrése', () => {
  assert.deepEqual(clampCompactWindowPos(-120, -80, 340, 280, 1280, 720), { x: 6, y: 6 })
  assert.deepEqual(clampCompactWindowPos(1900, 1200, 340, 280, 1280, 720), { x: 934, y: 434 })
  const narrow = clampCompactWindowPos(-50, 900, 400, 300, 320, 568)
  assert.ok(narrow.x >= 0 && narrow.x <= 6)
  assert.equal(narrow.y, 262)

  assert.deepEqual(sanitizeStoredWindowPos({ x: 120.4, y: 88.6 }), { x: 120, y: 89 })
  assert.equal(sanitizeStoredWindowPos({ x: Number.NaN, y: 10 }), null)
  assert.equal(sanitizeStoredWindowPos('bad'), null)
})

const { computeArenaPlayAllowance } = await import('../src/lib/arenaLimits.ts')
ok('arenaLimits: órai kvíz-korlát (1x), 10 perces szünet (2x) és nagy szünet (5x) szabályai', () => {
  const empty: Record<string, number> = {}

  // Tanóra közben: Reflex és Snake tiltva, Kvíz 1x engedélyezett
  const rLesson = computeArenaPlayAllowance({ mode: 'reflex', phase: 'lesson', periodKey: '2026-12-14-lesson-3', playMap: empty })
  assert.equal(rLesson.locked, true)
  assert.equal(rLesson.maxPlays, 0)

  const sLesson = computeArenaPlayAllowance({ mode: 'snake', phase: 'lesson', periodKey: '2026-12-14-lesson-3', playMap: empty })
  assert.equal(sLesson.locked, true)
  assert.equal(sLesson.maxPlays, 0)

  const qLessonOpen = computeArenaPlayAllowance({ mode: 'quiz', phase: 'lesson', periodKey: '2026-12-14-lesson-3', playMap: empty })
  assert.equal(qLessonOpen.locked, false)
  assert.equal(qLessonOpen.maxPlays, 1)
  assert.equal(qLessonOpen.left, 1)
  assert.equal(qLessonOpen.storageKey, '2026-12-14-lesson-3:quiz')

  const qLessonDone = computeArenaPlayAllowance({
    mode: 'quiz',
    phase: 'lesson',
    periodKey: '2026-12-14-lesson-3',
    playMap: { '2026-12-14-lesson-3:quiz': 1 },
  })
  assert.equal(qLessonDone.locked, true)
  assert.equal(qLessonDone.left, 0)

  const qNextLesson = computeArenaPlayAllowance({
    mode: 'quiz',
    phase: 'lesson',
    periodKey: '2026-12-14-lesson-4',
    playMap: { '2026-12-14-lesson-3:quiz': 1 },
  })
  assert.equal(qNextLesson.locked, false)
  assert.equal(qNextLesson.left, 1)

  // 5 és 10 perces szünetek: 2x engedélyezett
  const short5 = computeArenaPlayAllowance({ mode: 'reflex', phase: 'break', periodKey: '2026-12-14-break-2', breakTotalSec: 300, playMap: empty })
  assert.equal(short5.maxPlays, 2)
  assert.equal(short5.left, 2)
  assert.equal(short5.locked, false)

  const short10Played1 = computeArenaPlayAllowance({
    mode: 'snake',
    phase: 'break',
    periodKey: '2026-12-14-break-2',
    breakTotalSec: 600,
    playMap: { '2026-12-14-break-2:snake': 1 },
  })
  assert.equal(short10Played1.maxPlays, 2)
  assert.equal(short10Played1.left, 1)
  assert.equal(short10Played1.locked, false)

  const short10Locked = computeArenaPlayAllowance({
    mode: 'snake',
    phase: 'break',
    periodKey: '2026-12-14-break-2',
    breakTotalSec: 600,
    playMap: { '2026-12-14-break-2:snake': 2 },
  })
  assert.equal(short10Locked.locked, true)
  assert.equal(short10Locked.left, 0)

  // Nagy szünetek (15p, 20p, >60p): 5x engedélyezett
  for (const sec of [900, 1200, 4200]) {
    const big = computeArenaPlayAllowance({
      mode: 'reflex',
      phase: 'break',
      periodKey: '2026-12-14-break-4',
      breakTotalSec: sec,
      playMap: { '2026-12-14-break-4:reflex': 4 },
    })
    assert.equal(big.maxPlays, 5)
    assert.equal(big.left, 1)
    assert.equal(big.locked, false)

    const bigLocked = computeArenaPlayAllowance({
      mode: 'reflex',
      phase: 'break',
      periodKey: '2026-12-14-break-4',
      breakTotalSec: sec,
      playMap: { '2026-12-14-break-4:reflex': 5 },
    })
    assert.equal(bigLocked.locked, true)
    assert.equal(bigLocked.left, 0)
  }

  // Tanítási időn kívül: korlátlan
  for (const ph of ['before', 'after', 'closed']) {
    const free = computeArenaPlayAllowance({ mode: 'reflex', phase: ph, playMap: empty })
    assert.equal(free.maxPlays, null)
    assert.equal(free.locked, false)
  }
})

const { getRoleMeta } = await import('../src/lib/ranks.ts')
ok('ranks: Fejlesztő (dev) rang normalizálása, sorrendje és 2FA/Tesztlabor/Admin jogosultságai', () => {
  const roles = normalizeRoles(['tester', 'dev', 'ismeretlen', 'DEV'])
  assert.deepEqual(roles, ['dev', 'tester'])

  const devOnly = normalizeRoles(['dev'])
  assert.equal(hasAdminRole(devOnly), true)
  assert.equal(hasAllUnlockRole(devOnly), true)
  assert.equal(hasStaffQuickRole(devOnly), true)
  assert.equal(hasTestLabRole(devOnly), true)
  assert.equal(has2faRole(devOnly), true)

  const meta = getRoleMeta('dev')
  assert.equal(meta.label, 'Fejlesztő')
  assert.equal(meta.icon, '💻')
})

const {
  DODGE_DIFFS,
  DODGE_H,
  DODGE_PLAYER_R,
  DODGE_W,
  clampDodgePoint,
  dodgeOrbSpeed,
  dodgeTargetOrbs,
  findDodgeHit,
  isDodgeOrbGone,
  newDodge,
  spawnDodgeOrb,
  startDodgeRun,
  steerDodgeBot,
  stepDodge,
} = await import('../src/lib/dodge.ts')
const { calcDodgePoints } = await import('../src/lib/arenaScore.ts')
const dodgeRng = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0
  return seed / 4294967296
}
ok('dodge: Neon Kitérő pontszámítás (tized mp × nehézségi szorzó) és korlát', () => {
  assert.equal(calcDodgePoints(30_000, 'normal'), 300)
  assert.equal(calcDodgePoints(30_099, 'normal'), 300)
  assert.equal(calcDodgePoints(12_345, 'easy'), 98)
  assert.equal(calcDodgePoints(10_000, 'hard'), 140)
  assert.equal(calcDodgePoints(30_000, 'extreme'), 540)
  assert.equal(calcDodgePoints(0, 'normal'), 0)
  assert.equal(calcDodgePoints(-500, 'normal'), 0)
  assert.equal(calcDodgePoints(Number.NaN, 'normal'), 0)
  assert.equal(calcDodgePoints(10 ** 12, 'extreme'), ARENA_MAX_SCORE)
  assert.equal(sanitizeArenaScore(calcDodgePoints(45_600, 'hard')), 638)
})
ok('dodge: nehézségi szintek, felpörgés és hosszabbítás', () => {
  assert.deepEqual(DODGE_DIFFS.map(d => d.id), ['easy', 'normal', 'hard', 'extreme'])
  for (const d of DODGE_DIFFS) {
    assert.equal(dodgeTargetOrbs(d.id, 0), d.startOrbs)
    assert.equal(dodgeTargetOrbs(d.id, 60), d.maxOrbs)
    assert.ok(dodgeTargetOrbs(d.id, 120) > d.maxOrbs)
    assert.equal(dodgeTargetOrbs(d.id, 10_000), dodgeTargetOrbs(d.id, 100_000))
    assert.equal(dodgeOrbSpeed(d.id, 0), d.speed)
    assert.ok(Math.abs(dodgeOrbSpeed(d.id, 120) - d.speed * 1.4) < 1e-9)
    assert.ok(Math.abs(dodgeOrbSpeed(d.id, 10_000) - d.speed * 1.6) < 1e-9)
    assert.equal(dodgeTargetOrbs(d.id, Number.NaN), d.startOrbs)
  }
  // Nehezebb szinten több és gyorsabb gömb
  assert.ok(dodgeTargetOrbs('extreme', 30) > dodgeTargetOrbs('easy', 30))
  assert.ok(dodgeOrbSpeed('extreme', 30) > dodgeOrbSpeed('easy', 30))
})
ok('dodge: a gömbök a pálya mögül, befelé tartva indulnak, és átszelés után pótlódnak', () => {
  const rnd = dodgeRng(42)
  for (let i = 0; i < 200; i++) {
    const o = spawnDodgeOrb(rnd, 150, 120)
    const outside = o.x < 0 || o.x > DODGE_W || o.y < 0 || o.y > DODGE_H
    assert.ok(outside, `kívül kell indulnia: ${o.x},${o.y}`)
    assert.ok(o.vx * (DODGE_W / 2 - o.x) + o.vy * (DODGE_H / 2 - o.y) > 0, 'befelé kell tartania')
    assert.equal(isDodgeOrbGone(o), false)
  }
  assert.equal(isDodgeOrbGone({ x: -40, y: 100, vx: -50, vy: 0, r: 10, tone: 0 }), true)
  assert.equal(isDodgeOrbGone({ x: -40, y: 100, vx: 50, vy: 0, r: 10, tone: 0 }), false)
  const g = newDodge('normal', dodgeRng(7))
  startDodgeRun(g, DODGE_W / 2, DODGE_H / 2, dodgeRng(8))
  g.shield = 1e9 // ütközés nélkül figyeljük a gömbök áramlását
  for (let i = 0; i < 60 * 30; i++) stepDodge(g, 1 / 60, dodgeRng(1000 + i))
  assert.equal(g.dead, false)
  assert.ok(Math.abs(g.t - 30) < 1e-6)
  // A felpörgés követi az elvárt gömbszámot (a 30. mp határán még az előző vagy már az új érték)
  assert.ok(g.orbs.length >= dodgeTargetOrbs('normal', 29) && g.orbs.length <= dodgeTargetOrbs('normal', 30), `gömbszám: ${g.orbs.length}`)
  for (const o of g.orbs) {
    assert.ok(o.x > -400 && o.x < DODGE_W + 400 && o.y > -400 && o.y < DODGE_H + 400)
  }
})
ok('dodge: indítás, védőpajzs, ütközés és a pötty a pályán marad', () => {
  assert.deepEqual(clampDodgePoint(-50, 9999), { x: DODGE_PLAYER_R, y: DODGE_H - DODGE_PLAYER_R })
  assert.deepEqual(clampDodgePoint(Number.NaN, 100), { x: DODGE_W / 2, y: 100 })
  const g = newDodge('hard', dodgeRng(3))
  assert.equal(g.running, false)
  startDodgeRun(g, 100, 100, dodgeRng(4))
  assert.equal(g.running, true)
  assert.equal(g.t, 0)
  assert.equal(g.orbs.length, DODGE_DIFFS.find(d => d.id === 'hard')!.startOrbs)
  // A kör eleje "tiszta": minden gömb a pálya szélén kívül vár
  for (const o of g.orbs) assert.ok(o.x < 0 || o.x > DODGE_W || o.y < 0 || o.y > DODGE_H)
  // Egy gömb pont a pöttyre: a pajzs alatt nincs találat, utána igen
  g.orbs = [{ x: 100, y: 100, vx: 0, vy: 0, r: 10, tone: 0 }]
  assert.equal(findDodgeHit(g), 0)
  stepDodge(g, 0.1, dodgeRng(5))
  assert.equal(g.dead, false)
  for (let i = 0; i < 20 && !g.dead; i++) stepDodge(g, 0.1, dodgeRng(6 + i))
  assert.equal(g.dead, true)
  assert.equal(g.hitOrb, 0)
  const deadAt = g.t
  stepDodge(g, 0.1, dodgeRng(99))
  assert.equal(g.t, deadAt, 'a halál után már nem nő a túlélési idő')
  // Bemutató: a gépi játékos mozog, de a pályán marad
  const demo = newDodge('normal', dodgeRng(11))
  for (let i = 0; i < 600; i++) {
    steerDodgeBot(demo, 1 / 60)
    stepDodge(demo, 1 / 60, dodgeRng(2000 + i))
    assert.ok(demo.px >= DODGE_PLAYER_R && demo.px <= DODGE_W - DODGE_PLAYER_R)
    assert.ok(demo.py >= DODGE_PLAYER_R && demo.py <= DODGE_H - DODGE_PLAYER_R)
    if (demo.dead) break
  }
  assert.equal(demo.running, false)
  assert.equal(demo.t, 0, 'bemutatóban nem fut az éles idő')
})
ok('dodge: tanórán tiltott, szünetben a közös szüneti limit érvényes, a rekord szinkronizálható', () => {
  const lesson = computeArenaPlayAllowance({ mode: 'dodge', phase: 'lesson', periodKey: '2026-12-14-lesson-3', playMap: {} })
  assert.equal(lesson.locked, true)
  assert.equal(lesson.maxPlays, 0)
  const brk = computeArenaPlayAllowance({ mode: 'dodge', phase: 'break', periodKey: '2026-12-14-break-2', breakTotalSec: 600, playMap: { '2026-12-14-break-2:snake': 2 } })
  assert.equal(brk.locked, false, 'a Snake szüneti köre nem fogyasztja a Kitérőét')
  assert.equal(brk.storageKey, '2026-12-14-break-2:dodge')
  assert.equal(brk.left, 2)
  assert.deepEqual(mergeBestScores({ dodge: 420 }, { dodge: 380, snake: 15 }), { dodge: 420, snake: 15 })
})

ok('ranks: Segítő (helper) diák presztízs rang 2FA és admin jog nélkül', () => {
  const helperOnly = normalizeRoles(['helper'])
  assert.deepEqual(helperOnly, ['helper'])
  assert.equal(hasAdminRole(helperOnly), false)
  assert.equal(hasStaffQuickRole(helperOnly), false)
  assert.equal(hasAllUnlockRole(helperOnly), false)
  assert.equal(hasTestLabRole(helperOnly), false)
  assert.equal(has2faRole(helperOnly), false)
  const meta = getRoleMeta('helper')
  assert.equal(meta.label, 'Segítő')
  assert.equal(meta.icon, '📚')
})

const {
  BUILT_IN_STUDY_ITEMS,
  STUDY_GRADES,
  STUDY_SUBJECTS,
  buildPrintableStudyHtml,
  extractYoutubeEmbedId,
  filterStudyMaterials,
  normalizeSafeStudyUrl,
} = await import('../src/lib/studyMaterials.ts')

ok('studyMaterials: URL-védelem, YouTube embed kinyerés, szűrés és HTML-escape', () => {
  assert.equal(normalizeSafeStudyUrl('javascript:alert(1)'), '')
  assert.equal(normalizeSafeStudyUrl('http://nem-https.hu/a.pdf'), '')
  assert.equal(normalizeSafeStudyUrl('//evil.com/x'), '')
  assert.equal(normalizeSafeStudyUrl('/extrak-fajlok/a.html'), '/extrak-fajlok/a.html')
  assert.equal(normalizeSafeStudyUrl('https://mek.oszk.hu/00600/00656/00656.pdf'), 'https://mek.oszk.hu/00600/00656/00656.pdf')

  assert.equal(extractYoutubeEmbedId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ')
  assert.equal(extractYoutubeEmbedId('https://youtu.be/dQw4w9WgXcQ?t=12'), 'dQw4w9WgXcQ')
  assert.equal(extractYoutubeEmbedId('https://zanza.tv/irodalom/okor/szophoklesz-antigone'), null)

  assert.ok(BUILT_IN_STUDY_ITEMS.length >= 24)
  for (const it of BUILT_IN_STUDY_ITEMS) {
    assert.ok(it.title.length > 0 && it.quiz.length >= 4)
  }
  for (const s of STUDY_SUBJECTS) {
    assert.ok(BUILT_IN_STUDY_ITEMS.some(it => it.subject === s.id), `hiányzó tantárgy: ${s.id}`)
  }
  for (const g of STUDY_GRADES) {
    assert.ok(BUILT_IN_STUDY_ITEMS.some(it => it.grades.includes(g.id)), `hiányzó évfolyam: ${g.id}`)
  }

  // Ékezetmentes keresés + évfolyam + tantárgy + offline szűrés
  const bySearch = filterStudyMaterials(BUILT_IN_STUDY_ITEMS, { query: 'egri csillagok' })
  assert.equal(bySearch.length, 1)
  assert.equal(bySearch[0].slug, 'egri-csillagok')

  const byGradeAndSubj = filterStudyMaterials(BUILT_IN_STUDY_ITEMS, { grade: '11', subject: 'history' })
  assert.ok(byGradeAndSubj.some(x => x.slug === 'tori-erettsegi-evszamok'))

  const bySaved = filterStudyMaterials(BUILT_IN_STUDY_ITEMS, {
    grade: 'saved',
    savedIds: new Set(['builtin-antigone']),
  })
  assert.deepEqual(bySaved.map(x => x.id), ['builtin-antigone'])

  const html = buildPrintableStudyHtml({
    ...BUILT_IN_STUDY_ITEMS[0],
    title: '<script>alert(1)</script>',
  })
  assert.equal(html.includes('<script>alert(1)</script>'), false)
  assert.equal(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), true)
})

const { DEFAULT_LOGO_URL, isLegacyDefaultLogoUrl, resolveBrandLogoUrl } = await import('../src/lib/brand.ts')

ok('brand: alapértelmezett HD SVG logó és régi logók felülbírálása', () => {
  assert.equal(DEFAULT_LOGO_URL, '/logo.svg')
  assert.equal(isLegacyDefaultLogoUrl(null), true)
  assert.equal(isLegacyDefaultLogoUrl('/logo.png'), true)
  assert.equal(isLegacyDefaultLogoUrl('https://rqetnqxlkwqrrhoqlptc.supabase.co/storage/v1/object/public/logos/71df6881-6575-4598-bdc6-1876babf1083/logo-1791313863682.png'), true)
  assert.equal(isLegacyDefaultLogoUrl('https://example.com/custom-school-logo.png'), false)
  assert.equal(resolveBrandLogoUrl(null), '/logo.svg')
  assert.equal(resolveBrandLogoUrl('https://rqetnqxlkwqrrhoqlptc.supabase.co/storage/v1/object/public/logos/71df6881-6575-4598-bdc6-1876babf1083/logo-1791313863682.png'), '/logo.svg')
  assert.equal(resolveBrandLogoUrl('https://example.com/custom-school-logo.png'), 'https://example.com/custom-school-logo.png')
})

const {
  GAME_CATALOG,
  filterGameCatalog,
  findGameBySlug,
  findTestGameBySlug,
  getFeaturedGame,
  isGameStoreTestPath,
  normalizeGameStorePath,
  parseGameStoreSlug,
  parseGameStoreTestSlug,
} = await import('../src/lib/gameCatalog.ts')

ok('gameCatalog: útvonal normalizálás és elkülönítés a /jatek fültől', () => {
  assert.equal(normalizeGameStorePath('/jatekok'), '/jatektar')
  assert.equal(normalizeGameStorePath('/j%C3%A1t%C3%A9kok/suli-front'), '/jatektar/suli-front')
  assert.equal(normalizeGameStorePath('/játéktár/'), '/jatektar')
  assert.equal(normalizeGameStorePath('/jatektar/pad-dontes'), '/jatektar/pad-dontes')
  assert.equal(normalizeGameStorePath('/jatektar/teszt'), '/jatektar/teszteles')
  assert.equal(normalizeGameStorePath('/jatektar/tesztelés/bufe-tycoon'), '/jatektar/teszteles/bufe-tycoon')
  assert.equal(isGameStoreTestPath('/jatektar/teszteles'), true)
  assert.equal(isGameStoreTestPath('/jatektar/suli-front'), false)
  assert.equal(normalizeGameStorePath('/jatek'), null)
  assert.equal(normalizeGameStorePath('/orarend'), null)
})

ok('gameCatalog: slug kinyerés, kiemelt játék és keresés/szűrés', () => {
  assert.equal(parseGameStoreSlug('/jatektar'), null)
  assert.equal(parseGameStoreSlug('/jatektar/teszteles'), null)
  assert.equal(parseGameStoreTestSlug('/jatektar/teszteles/bufe-tycoon'), 'bufe-tycoon')
  assert.equal(findTestGameBySlug('bufe-tycoon')?.playUrl, '/games/bufe-tycoon-test/index.html')
  assert.equal(parseGameStoreSlug('/jatekok/suli-front'), 'suli-front')
  assert.equal(findGameBySlug('suli-front')?.platform, 'pc')
  assert.equal(findGameBySlug('suli-front')?.status, 'live')
  assert.equal(findGameBySlug('suli-front')?.playUrl, '/games/suli-front/index.html')
  assert.equal(findGameBySlug('bufe-tycoon')?.status, 'beta')
  assert.equal(findGameBySlug('bufe-tycoon')?.playUrl, '/games/bufe-tycoon/index.html')
  assert.deepEqual(filterGameCatalog(GAME_CATALOG, 'playable').map(g => g.slug), ['suli-front', 'bufe-tycoon', 'papirkosar'])
  assert.equal(getFeaturedGame().slug, 'suli-front')
  const pcSlugs = filterGameCatalog(GAME_CATALOG, 'pc').map(g => g.slug)
  const mobileSlugs = filterGameCatalog(GAME_CATALOG, 'mobile').map(g => g.slug)
  assert.deepEqual(pcSlugs, ['suli-front', 'bufe-tycoon', 'csendes-folyoso'])
  assert.deepEqual(mobileSlugs, ['pad-dontes', 'taskapakolas', 'lepcsorohanas', 'papirkosar'])
  assert.equal(findGameBySlug('papirkosar-pro')?.slug, 'papirkosar')
  assert.equal(findGameBySlug('papirkosar')?.status, 'live')
  assert.equal(new Set(GAME_CATALOG.map(g => g.slug)).size, GAME_CATALOG.length)
  assert.ok(GAME_CATALOG.every(g => g.baseHype === 0))
  assert.equal(filterGameCatalog(GAME_CATALOG, 'all', 'Suli-Front').map(g => g.slug).join(','), 'suli-front')
})

const {
  parseVersionPayload,
  isNewerBuild,
  canApplyAutoUpdateNow,
  isMaintExpired,
  lockDisplayedVersion,
} = await import('../src/lib/autoUpdate.ts')

ok('autoUpdate: verzió-validáció, anti-loop, nyugodt pillanat és vészfék-lejárat', () => {
  assert.deepEqual(parseVersionPayload({ buildId: 'abc123def456', builtAt: 1000 }), {
    buildId: 'abc123def456',
    builtAt: 1000,
  })
  assert.equal(parseVersionPayload({ buildId: 'x' }), null)
  assert.equal(parseVersionPayload({ buildId: '<script>' }), null)
  assert.equal(parseVersionPayload(null), null)

  assert.equal(isNewerBuild('aaaa1111', 'bbbb2222', null), true)
  assert.equal(isNewerBuild('aaaa1111', 'aaaa1111', null), false)
  assert.equal(isNewerBuild('aaaa1111', 'bbbb2222', 'bbbb2222'), false)
  assert.equal(isNewerBuild('', 'bbbb2222', null), false)

  const base = {
    sandbox: false,
    pathname: '/',
    gameFocusActive: false,
    phase: 'lesson',
    remainingSec: 120,
    maintActive: false,
  }
  assert.equal(canApplyAutoUpdateNow(base), true)
  assert.equal(canApplyAutoUpdateNow({ ...base, sandbox: true }), false)
  assert.equal(canApplyAutoUpdateNow({ ...base, pathname: '/admin' }), false)
  assert.equal(canApplyAutoUpdateNow({ ...base, pathname: '/teszteles' }), false)
  assert.equal(canApplyAutoUpdateNow({ ...base, gameFocusActive: true }), false)
  assert.equal(canApplyAutoUpdateNow({ ...base, maintActive: true }), false)
  assert.equal(canApplyAutoUpdateNow({ ...base, remainingSec: 25 }), false)
  assert.equal(canApplyAutoUpdateNow({ ...base, phase: 'after', remainingSec: 5 }), true)

  assert.equal(isMaintExpired(undefined, 1000), false)
  assert.equal(isMaintExpired(2000, 1000), false)
  assert.equal(isMaintExpired(1000, 1000), true)
  assert.equal(isMaintExpired(1000, 1500), true)

  const snap1 = lockDisplayedVersion(null, { site_version: '5.14', version_note: 'Régi szöveg' })
  assert.deepEqual(snap1, { site_version: '5.14', version_note: 'Régi szöveg' })
  const snap2 = lockDisplayedVersion(snap1, { site_version: '5.15', version_note: 'Új szöveg' })
  assert.deepEqual(snap2, { site_version: '5.14', version_note: 'Régi szöveg' })
  const snapReloaded = lockDisplayedVersion(null, { site_version: '5.15', version_note: 'Új szöveg' })
  assert.deepEqual(snapReloaded, { site_version: '5.15', version_note: 'Új szöveg' })
})

const { evaluateLiveSlotSync } = await import('../src/lib/musicSync.ts')

ok('musicSync: evaluateLiveSlotSync /teszteles (nincs slotStartMs) és jövőbeli időnél nem teker vissza', () => {
  // /teszteles szimuláció: slotStartMs undefined
  assert.deepEqual(
    evaluateLiveSlotSync({
      slotStartMs: undefined,
      nowMs: 1_000_000,
      currentSec: 45,
      durationSec: 210,
      toleranceSec: 4,
      endMarginSec: 1.5,
      seekMarginSec: 2,
      lastSeekAtMs: 0,
      realNowMs: 20_000,
    }),
    { initialSec: 0, ended: false, seekToSec: null }
  )

  // Jövőbeli slotStartMs: soha nem teker vissza 0-ra
  assert.deepEqual(
    evaluateLiveSlotSync({
      slotStartMs: 2_000_000,
      nowMs: 1_000_000,
      currentSec: 18,
      durationSec: 210,
      toleranceSec: 4,
      endMarginSec: 1.5,
      seekMarginSec: 2,
      lastSeekAtMs: 0,
      realNowMs: 20_000,
    }),
    { initialSec: 0, ended: false, seekToSec: null }
  )

  // Valós élő slot: pontos lejátszásnál nincs seek
  assert.deepEqual(
    evaluateLiveSlotSync({
      slotStartMs: 1_000_000,
      nowMs: 1_060_000,
      currentSec: 61,
      durationSec: 210,
      toleranceSec: 4,
      endMarginSec: 1.5,
      seekMarginSec: 2,
      lastSeekAtMs: 0,
      realNowMs: 20_000,
    }),
    { initialSec: 60, ended: false, seekToSec: null }
  )

  // Valós élő slot: elcsúszásnál (cooldown lejárt) korrigál
  assert.deepEqual(
    evaluateLiveSlotSync({
      slotStartMs: 1_000_000,
      nowMs: 1_060_000,
      currentSec: 10,
      durationSec: 210,
      toleranceSec: 4,
      endMarginSec: 1.5,
      seekMarginSec: 2,
      lastSeekAtMs: 0,
      realNowMs: 20_000,
    }),
    { initialSec: 60, ended: false, seekToSec: 60 }
  )

  // Valós élő slot: dal végéhez érve ended=true
  assert.deepEqual(
    evaluateLiveSlotSync({
      slotStartMs: 1_000_000,
      nowMs: 1_209_000,
      currentSec: 208,
      durationSec: 210,
      toleranceSec: 4,
      endMarginSec: 1.5,
      seekMarginSec: 2,
      lastSeekAtMs: 0,
      realNowMs: 20_000,
    }),
    { initialSec: 209, ended: true, seekToSec: null }
  )
})

const {
  POTATO_MAX_FPS,
  NORMAL_TARGET_FPS,
  resolveTargetFps,
  shouldRenderFrame,
  computeSleepDelayMs,
} = await import('../src/lib/perfFrame.ts')

ok('perfFrame: 60 FPS normál mód és szigorú 30 FPS Potato PC korlát', () => {
  assert.equal(POTATO_MAX_FPS, 30)
  assert.equal(NORMAL_TARGET_FPS, 60)
  assert.equal(resolveTargetFps({ potato: false }), 60)
  assert.equal(resolveTargetFps({ potato: true }), 30)
  assert.equal(resolveTargetFps({ potato: true, normalFps: 120 }), 30)
  assert.equal(resolveTargetFps({ potato: false, tv: true }), 30)
  assert.equal(resolveTargetFps({ potato: false, lowSpec: true }), 45)

  assert.equal(shouldRenderFrame(1000, 0, 30), true)
  assert.equal(shouldRenderFrame(1016, 1000, 30), false)
  assert.equal(shouldRenderFrame(1033, 1000, 30), true)
  assert.equal(shouldRenderFrame(1016, 1000, 60), true)
  assert.equal(shouldRenderFrame(1008, 1000, 60), false)

  assert.equal(computeSleepDelayMs(1000, 0, 30), 0)
  assert.equal(computeSleepDelayMs(1005, 1000, 30), 22)
  assert.equal(computeSleepDelayMs(1040, 1000, 30), 0)
})

console.log(`TZ=${process.env.TZ ?? '(rendszer)'}: ${n} teszt OK`)
