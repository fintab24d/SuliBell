// A Blenderben készült Hex Cica betöltése: egyetlen gzip-elt bináris (háló + csontváz + mozdulatok).
import modelUrl from './hex-cica.bin?url'
import { breather } from './math'

export interface Bone {
  name: string
  parent: number
  head: [number, number, number]
  tail: [number, number, number]
}
interface Track {
  bone: number
  /** 0 = forgatás (4), 1 = eltolás (3), 2 = méret (1) */
  kind: number
  n: number
  v: Float32Array
}
export interface Clip {
  name: string
  dur: number
  loop: boolean
  n: number
  tracks: Track[]
}
export interface ArmRest {
  a: number[]
  k: number[]
  w: number[]
  m: number[]
  d: number[]
  n: number[]
  p: number[]
}
export interface CatModel {
  verts: ArrayBuffer
  index: Uint16Array
  center: [number, number, number]
  scale: number
  bones: Bone[]
  bone: Record<string, number>
  clips: Record<string, Clip>
  arm: ArmRest
  /** a jobb oldali (+x) szemgolyó közepe */
  eye: [number, number, number]
  ranges: { szor: [number, number]; kemeny: [number, number]; kellek: [number, number] }
}

interface Header {
  kp: [number, number, number]
  sk: number
  csont: [string, number, number, number, number, number, number, number][]
  klip: Record<string, { t: number; l: number; n: number; s: number[] }>
  foly: Record<string, [number, number, number, string]>
  tart: CatModel['ranges']
  kar: ArmRest
  szemkp: [number, number, number]
}

export const STRIDE = 28

/** Külön kezelt sötét vonalak: szemkeret, felső és alsó szempillavonal (csukott szemnél máshogy látszanak). */
const RING = 17
const LASH_TOP = 18
const LASH_LOW = 19

/** Bájtsíkokra bontott, különbségként tárolt folyam visszaállítása (oszloponként). */
function readStream(b: Uint8Array, base: number, d: [number, number, number, string]): (Int32Array | Float32Array)[] {
  const [off, n, k, type] = d
  const wide = type.endsWith('16')
  const signed = type[0] === 'i'
  const cols: Int32Array[] = []
  let p = base + off
  for (let j = 0; j < k; j++) {
    const o = new Int32Array(n)
    let acc = 0
    if (wide) {
      const hi = p + n
      for (let i = 0; i < n; i++) {
        acc = (acc + b[p + i] + (b[hi + i] << 8)) & 0xffff
        o[i] = signed && acc > 32767 ? acc - 65536 : acc
      }
      p += 2 * n
    } else {
      for (let i = 0; i < n; i++) {
        acc = (acc + b[p + i]) & 0xff
        o[i] = signed && acc > 127 ? acc - 256 : acc
      }
      p += n
    }
    cols.push(o)
  }
  return cols
}

async function parse(buf: ArrayBuffer): Promise<CatModel> {
  const rest = breather()
  const bytes = new Uint8Array(buf)
  if (bytes[0] !== 72 || bytes[1] !== 69 || bytes[2] !== 88) throw new Error('hex-cica.bin: ismeretlen formátum')
  const hl = new DataView(buf).getUint32(4, true)
  const h = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + hl))) as Header
  const base = 8 + hl
  const get = (n: string) => readStream(bytes, base, h.foly[n])
  const n = h.foly.pos[1]
  const verts = new ArrayBuffer(n * STRIDE)
  const i16 = new Int16Array(verts)
  const i8 = new Int8Array(verts)
  const u8 = new Uint8Array(verts)
  const put = async (name: string, view: Int16Array | Int8Array | Uint8Array, at: number, unit: number) => {
    await rest()
    get(name).forEach((c, j) => {
      for (let i = 0; i < n; i++) view[(i * STRIDE + at) / unit + j] = c[i]
    })
  }
  await put('pos', i16, 0, 2)
  await put('len', u8, 6, 1)
  await put('mat', u8, 7, 1)
  await put('nor', i8, 8, 1)
  await put('fes', i8, 12, 1)
  await put('col', u8, 16, 1)
  await put('ao', u8, 19, 1)
  await put('bon', u8, 20, 1)
  await put('wgt', u8, 24, 1)
  await rest()
  const nameOf = (i: number) => h.csont[u8[i * STRIDE + 20]][0]
  for (let i = 0; i < n; i++) {
    if (u8[i * STRIDE + 7] !== 1) continue
    const p = [0, 1, 2].map(j => (i16[(i * STRIDE) / 2 + j] / 32767) * h.sk + h.kp[j])
    if (Math.hypot(Math.abs(p[0]) - h.szemkp[0], p[1] - h.szemkp[1], p[2] - h.szemkp[2]) > 0.4) continue
    const b = nameOf(i)
    if (b === 'head') u8[i * STRIDE + 7] = RING
    else if (b.startsWith('lidF')) u8[i * STRIDE + 7] = LASH_TOP
    else if (b.startsWith('lidV')) u8[i * STRIDE + 7] = LASH_LOW
  }
  await rest()
  const index = Uint16Array.from(get('idx')[0])
  const ani = get('ani')[0]
  await rest()
  const clips: CatModel['clips'] = {}
  let at = 0
  for (const [name, c] of Object.entries(h.klip)) {
    const tracks: Track[] = []
    for (let i = 0; i < c.s.length; i += 3) {
      const [bone, kind, cnt] = [c.s[i], c.s[i + 1], c.s[i + 2]]
      const comp = kind === 0 ? 4 : kind === 1 ? 3 : 1
      const unit = kind === 0 ? 1 / 32767 : kind === 1 ? 1 / 12000 : 1 / 8192
      const v = new Float32Array(cnt * comp)
      for (let q = 0; q < comp; q++) for (let f = 0; f < cnt; f++) v[f * comp + q] = ani[at++] * unit
      tracks.push({ bone, kind, n: cnt, v })
    }
    clips[name] = { name, dur: c.t, loop: !!c.l, n: c.n, tracks }
  }
  const bones: Bone[] = h.csont.map(b => ({ name: b[0], parent: b[1], head: [b[2], b[3], b[4]], tail: [b[5], b[6], b[7]] }))
  const bone: Record<string, number> = {}
  bones.forEach((b, i) => { bone[b.name] = i })
  return { verts, index, center: h.kp, scale: h.sk, bones, bone, clips, arm: h.kar, eye: h.szemkp, ranges: h.tart }
}

let loading: Promise<CatModel> | null = null

/** Egyszer tölt le; hiba esetén a következő próbálkozás újrakezdi. */
export function loadCatModel(): Promise<CatModel> {
  loading ??= (async () => {
    const r = await fetch(modelUrl)
    if (!r.ok) throw new Error(`hex-cica.bin: ${r.status}`)
    const raw = await r.arrayBuffer()
    const m = new Uint8Array(raw, 0, 2)
    // Ha a kiszolgáló már kicsomagolta, akkor nem kell még egyszer.
    const buf = m[0] === 0x1f && m[1] === 0x8b
      ? await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
      : raw
    return parse(buf)
  })()
  loading.catch(() => { loading = null })
  return loading
}
