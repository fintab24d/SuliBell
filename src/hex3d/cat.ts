// Hex Cica „agya": mozdulatok keverése, tekintetkövetés, rugózó fül/farok/medál, simogatás, reakciók és játékok.
import type { HexMood } from '../HexCica'
import { Feeder } from './food'
import { Walker } from './gait'
import type { CatModel, Clip } from './model'
import type { CatRenderer, Sprite } from './renderer'
import {
  add, clamp, cross, damp, dot, euler, len, lerp, norm, qBetween, qFrame, qInv, qMul, qRot, qToRows, qAxis, rand, smooth, sub,
  type Quat, type Vec3,
} from './math'

export type CatToy = 'yarn' | 'food' | 'feather'
export type CatZone = 'head' | 'nose' | 'earL' | 'earR' | 'belly' | 'handL' | 'handR' | 'foot' | 'tail' | 'medal'
type Side = '.L' | '.R'
type Shot = 'lick' | 'yawn' | 'laugh' | 'eat' | 'boo' | 'sneeze'

interface Pose { q: Float32Array; t: Float32Array; s: Float32Array }
interface Spring { b: number; tip: Vec3; k: number; c: number; max: number; p: Vec3; v: Vec3; wall?: number }
interface Particle extends Sprite { v: Vec3; life: number; max: number; a: number; spin: number; drift: number }
interface Bat { side: Side; t: number; dur: number; to: Vec3; hit: boolean; kind: 'bat' | 'five' }

/** Mennyire követi a tekintete a mutatót az egyes mozdulatok közben. */
const LOOK: Record<string, number> = {
  idle: 1, wave: 0.8, read: 0, write: 0, radio: 0.3, soon: 0.5, think: 0.15, sleep: 0, lick: 0.1, yawn: 0, laugh: 0.3, eat: 0.1, boo: 0.7, sneeze: 0,
}
const CYAN: Vec3 = [0.18, 0.89, 1], PINK: Vec3 = [1, 0.31, 0.76], GREEN: Vec3 = [0.22, 1, 0.48], GOLD: Vec3 = [1, 0.69, 0.18]
const NEON = [CYAN, PINK, GREEN, GOLD]
const pick = <T,>(a: readonly T[]) => a[(Math.random() * a.length) | 0]

const SAY = {
  pet: ['Prrr… 💜', 'Még, még!', 'Prrr-prrr', 'De jó kezed van!'],
  nose: ['Pötty! 🐽', 'Hé, az az orrom!', 'Boop!'],
  sneeze: ['Hapci! 🤧'],
  belly: ['Hihihi, csikis!', 'Haha, ne a pocim!', 'Hihi, elég!'],
  ear: ['Hallak ám!', 'Hm? Szóltál?', 'Csiklandós a fülem!'],
  paw: ['Pacsi! 🐾', 'Csapj bele!', 'Pacsit!'],
  foot: ['Hé, a talpam!', 'Hihi, a lábam!'],
  tail: ['Hé! Az a farkam!', 'Nem játék az!'],
  medal: ['Csing-ling! 🔔', 'Szép a medálom, ugye?'],
  boo: ['MIAU! 🙀', 'Jaj, megijesztettél!'],
  wake: ['Ááá… Szia! 🥱', 'Hm? Már ébren vagyok!'],
  eat: ['Nyamm! 🐟', 'Ez finom volt!', 'Köszi a halat!'],
  full: ['Tele a pocim… 😹', 'Több nem fér belém!'],
  hungry: ['Kajaaa! 🥣', 'Miaú, éhes vagyok!', 'Azt nekem hoztad?'],
  yum: ['Nyam-nyam…', 'De ropogós! 😋', 'Nyamm!'],
  more: ['Még, még! 🥣', 'Repetát kérek!', 'Köszi! Van még? 😻'],
  bonk: ['Hé, a fejemre ne! 😹', 'Kajaeső!', 'Au, a fülem!'],
  caught: ['Elkaptam!', 'Megvan! 🐾', 'Haha, gyors vagyok!'],
} as const

/** A szája a nyugalmi modellben: evés közben innen szállnak a morzsák. */
const MOUTH: Vec3 = [0, 1.56, 0.62]
/** Álló cicánál evés közben ilyen messze van a szája a talppontjától. */
const BITE = 1.4
const DEG = Math.PI / 180

/** Tapintható gömbök: [zóna, csont, középpont nyugalmi állásban, sugár] */
const HIT: [CatZone, string, Vec3, number][] = [
  ['nose', 'nose', [0, 1.69, 0.67], 0.115],
  ['medal', 'medal', [0, 0.9, 0.47], 0.29],
  ['head', 'head', [0, 1.92, 0.02], 0.8], ['head', 'head', [0.42, 1.66, 0.1], 0.52], ['head', 'head', [-0.42, 1.66, 0.1], 0.52],
  ['earL', 'ear1.L', [0.53, 2.42, -0.06], 0.23], ['earL', 'ear2.L', [0.58, 2.7, -0.08], 0.18],
  ['earR', 'ear1.R', [-0.53, 2.42, -0.06], 0.23], ['earR', 'ear2.R', [-0.58, 2.7, -0.08], 0.18],
  ['belly', 'spine', [0, 0.66, 0.05], 0.52], ['belly', 'chest', [0, 1.06, 0.03], 0.43],
  ['handL', 'hand.L', [0.9, 0.55, 0.2], 0.23], ['handL', 'forearm.L', [0.68, 0.8, 0.12], 0.19], ['handL', 'upperarm.L', [0.46, 0.98, 0.06], 0.2],
  ['handR', 'hand.R', [-0.9, 0.55, 0.2], 0.23], ['handR', 'forearm.R', [-0.68, 0.8, 0.12], 0.19], ['handR', 'upperarm.R', [-0.46, 0.98, 0.06], 0.2],
  ['foot', 'foot.L', [0.46, 0.2, 0.5], 0.3], ['foot', 'foot.R', [-0.46, 0.2, 0.5], 0.3], ['foot', 'thigh.L', [0.42, 0.3, 0.2], 0.3], ['foot', 'thigh.R', [-0.42, 0.3, 0.2], 0.3],
]

export interface CatEvents {
  say?(text: string): void
  /** elkapott valamit a játékban */
  caught?(): void
}

export class HexCat {
  readonly n: number
  private pose: Pose
  private tmp: Pose
  /** csontok világhelyzete (3×4 sormátrix), majd a bőrhöz: G · T(−fej) */
  private g: Float32Array
  readonly skin: Float32Array
  private layers: { clip: Clip; time: number; w: number }[] = []
  private shot: { clip: Clip; time: number; end: number } | null = null
  private lids: Record<'open' | 'closed' | 'happy' | 'wide', [number, Float32Array][]>
  private springs: Spring[] = []
  private parts: Particle[] = []
  private rest: Record<string, Vec3>
  private hit: { zone: CatZone; b: number; c: Vec3; r: number }[]
  /** a kellékek (fejhallgató, könyv, füzet, játékok) csontjai: ha mind rejtve van, ki se rajzoljuk őket */
  private props: number[]

  private mood: HexMood = 'wave'
  private time = 0
  private nextIdle = 8
  private waveUntil = 5
  private awakeUntil = 0
  private nextBlink = 2
  private blinkAt = -1
  private fx: Record<string, number> = {}

  // tekintet
  private aim: Vec3 = [0, 1.9, 6]
  private aimUntil = 0
  private wander: [number, number] = [0, 0]
  private nextWander = 0
  private hy = 0
  private hp = 0
  private ey = 0
  private ep = 0
  private look = 1
  private interest = 0

  // simogatás
  private pet = 0
  private petAt = -9
  private petPos: Vec3 = [0, 2.4, 0.5]
  private petDir: Vec3 = [0, 0, 0]
  private petPush = 0
  private stroke = 0
  private lastPx: [number, number] | null = null
  private happy = 0
  private wide = 0
  private cross = 0
  private pokes: number[] = []
  private saidAt = -9
  private fed: number[] = []

  // hely, járás és játék
  private walker = new Walker()
  private feeder = new Feeder()
  private hop: { t: number; dur: number; h: number } | null = null
  private bat: Bat | null = null
  private nextBat = 0
  /** épp a játék után megy; eddig marad utána állva; mennyire ágaskodik (0–1) */
  private chase = false
  private standUntil = 0
  private rear = 0
  /** evés: mennyire van a feje a tálban, hol tart a mozdulat, hány falatnál jár */
  private eat = { on: false, w: 0, t: 0, n: 0, fullUntil: -1 }
  private foodShow = 0
  /** a fejére hulló táptól összeszorítja a szemét (0–1); eddig nem szól érte újra */
  private squint = 0
  private bonkAt = 0
  private tailAmp = 0
  toy: CatToy | null = null
  private toyPos: Vec3 = [-2, 0.6, 1]
  private toyVel: Vec3 = [0, 0, 0]
  private toyRot: Quat = [0, 0, 0, 1]
  private toyShow = 0
  private held = false
  private holdAt: Vec3 = [0, 0, 0]
  private rope: Vec3[] = []
  private bounds: [number, number] = [-2, 1.4]
  private feather: { p: Vec3; v: Vec3 } = { p: [0, 1, 1], v: [0, 0, 0] }
  private headVel: Vec3 = [0, 0, 0]
  private headPrev: Vec3 = [0, 1.9, 0]
  private popFrom = 1
  private popAt = -9
  private queue: { at: number; f: () => void }[] = []
  pupil = 1
  private shut: [number, number] = [0, 0]
  private smile: [number, number] = [0, 0]
  /** a nyitott és a csukott szemhéj közti szög: felső (F) és alulról jövő (V) */
  private lidOpen: [number, number]
  light = false

  constructor(private m: CatModel, private r: CatRenderer, private ev: CatEvents = {}) {
    const n = (this.n = m.bones.length)
    const mk = (): Pose => ({ q: new Float32Array(n * 4), t: new Float32Array(n * 3), s: new Float32Array(n) })
    this.pose = mk()
    this.tmp = mk()
    this.g = new Float32Array(n * 12)
    this.skin = new Float32Array(n * 12)
    const lid = (clip: string, at: number, names: string[]) => {
      this.sample(m.clips[clip], at, this.tmp)
      return names.flatMap(b => ['.L', '.R'].map(o => {
        const i = m.bone[b + o]
        return [i, this.tmp.q.slice(i * 4, i * 4 + 4)] as [number, Float32Array]
      }))
    }
    this.lids = {
      open: lid('idle', 0, ['lidF', 'lidA', 'lidV']),
      closed: lid('sleep', 0, ['lidF', 'lidA', 'lidV']),
      happy: lid('laugh', 0, ['lidF', 'lidA', 'lidV']),
      wide: lid('boo', 0.3, ['lidF', 'lidA', 'lidV']),
    }
    this.sample(m.clips.idle, 0, this.tmp)
    const lidF = m.bone['lidF.L'] * 4
    const lidV = m.bone['lidV.L'] * 4
    this.lidOpen = [this.angle(this.tmp.q, lidF, this.lids.closed[0][1]), this.angle(this.tmp.q, lidV, this.lids.happy[4][1])]
    this.rest = Object.fromEntries(Object.entries(m.arm).map(([k, v]) => [k, v as Vec3]))
    this.props = ['phones', 'book', 'note', 'pencil', 'yarn', 'fish', 'feather', 'bowl', 'kibble', 'foodbox'].map(b => m.bone[b])
    this.hit = HIT.map(([zone, b, c, r]) => ({ zone, b: m.bone[b], c, r }))
    for (let i = 1; i <= 7; i++) {
      const b = m.bones[m.bone[`tail${i}`]]
      this.hit.push({ zone: 'tail', b: m.bone[b.name], c: [(b.head[0] + b.tail[0]) / 2, (b.head[1] + b.tail[1]) / 2, (b.head[2] + b.tail[2]) / 2], r: 0.17 })
    }
    const sp = (name: string, k: number, c: number, max: number, wall?: number) => {
      const b = m.bones[m.bone[name]]
      this.springs.push({ b: m.bone[name], tip: sub(b.tail, b.head), k, c, max, p: [...b.tail], v: [0, 0, 0], wall })
    }
    for (const o of ['.L', '.R']) {
      sp('ear1' + o, 1100, 20, 0.4)
      sp('ear2' + o, 620, 13, 0.55)
      sp('whisk' + o, 1300, 22, 0.22)
    }
    for (let i = 1; i <= 7; i++) sp(`tail${i}`, 380 - i * 26, 13, 0.2)
    sp('medal', 190, 3.6, 0.75, 0.02)
    this.layers.push({ clip: m.clips.wave, time: 0, w: 1 })
    this.update(1 / 60)
  }

  // ------------------------------------------------------------------ mozdulatok
  private sample(c: Clip, time: number, o: Pose) {
    const { q, t, s } = o
    t.fill(0)
    s.fill(1)
    q.fill(0)
    for (let i = 3; i < q.length; i += 4) q[i] = 1
    const u01 = c.loop ? ((time / c.dur) % 1 + 1) % 1 : clamp(time / c.dur, 0, 1)
    for (const k of c.tracks) {
      const v = k.v
      const m = k.kind === 0 ? 4 : k.kind === 1 ? 3 : 1
      const out = k.kind === 0 ? q : k.kind === 1 ? t : s
      const at = k.bone * m
      if (k.n === 1) {
        for (let j = 0; j < m; j++) out[at + j] = v[j]
        continue
      }
      const f = c.loop ? u01 * k.n : u01 * (k.n - 1)
      const i1 = Math.min(Math.floor(f), k.n - 1)
      const u = f - i1
      const ix = (i: number) => (c.loop ? (i + k.n) % k.n : clamp(i, 0, k.n - 1)) * m
      const a1 = ix(i1), a2 = ix(i1 + 1)
      if (m === 1) {
        out[at] = lerp(v[a1], v[a2], u)
        continue
      }
      const a0 = ix(i1 - 1), a3 = ix(i1 + 2)
      const sg = m === 4 && v[a1] * v[a2] + v[a1 + 1] * v[a2 + 1] + v[a1 + 2] * v[a2 + 2] + v[a1 + 3] * v[a2 + 3] < 0 ? -1 : 1
      for (let j = 0; j < m; j++) {
        const p0 = v[a0 + j], p1 = v[a1 + j], p2 = v[a2 + j] * sg, p3 = v[a3 + j] * sg
        out[at + j] = p1 + 0.5 * u * (p2 - p0 + u * (2 * p0 - 5 * p1 + 4 * p2 - p3 + u * (3 * (p1 - p2) + p3 - p0)))
      }
    }
  }

  private mix(b: Pose, w: number) {
    const a = this.pose
    for (let i = 0; i < this.n; i++) {
      this.mixQ(i, b.q, i * 4, w)
      a.s[i] = lerp(a.s[i], b.s[i], w)
      for (let j = i * 3; j < i * 3 + 3; j++) a.t[j] = lerp(a.t[j], b.t[j], w)
    }
  }

  private mixQ(bone: number, q: ArrayLike<number>, at: number, w: number) {
    const o = this.pose.q, i = bone * 4
    const sg = o[i] * q[at] + o[i + 1] * q[at + 1] + o[i + 2] * q[at + 2] + o[i + 3] * q[at + 3] < 0 ? -w : w
    let l = 0
    for (let j = 0; j < 4; j++) {
      o[i + j] = o[i + j] * (1 - w) + q[at + j] * sg
      l += o[i + j] * o[i + j]
    }
    l = 1 / Math.sqrt(l || 1)
    for (let j = 0; j < 4; j++) o[i + j] *= l
  }

  /** Két forgatás közti szög (radián). */
  private angle(q: ArrayLike<number>, at: number, r: ArrayLike<number>) {
    return 2 * Math.acos(Math.min(1, Math.abs(q[at] * r[0] + q[at + 1] * r[1] + q[at + 2] * r[2] + q[at + 3] * r[3])))
  }

  private rot(name: string, q: Quat) {
    const i = this.m.bone[name] * 4, o = this.pose.q
    const r = qMul(q, [o[i], o[i + 1], o[i + 2], o[i + 3]])
    o[i] = r[0]; o[i + 1] = r[1]; o[i + 2] = r[2]; o[i + 3] = r[3]
  }

  /** Egy csontlánc együttes elfordulása a gyökérhez képest (négy lábon állva a törzsé jó 70 fok). */
  private carry(...names: string[]): Quat {
    let q: Quat = [0, 0, 0, 1]
    for (const n of names) {
      const i = this.m.bone[n] * 4, o = this.pose.q
      q = qMul(q, [o[i], o[i + 1], o[i + 2], o[i + 3]])
    }
    return q
  }

  /** A nyak vagy a fej forgatása a test tengelyei szerint, akárhogy áll is alatta a törzs. */
  private turn(name: 'neck' | 'head', q: Quat) {
    const c = name === 'neck' ? this.carry('hips', 'spine', 'chest') : this.carry('hips', 'spine', 'chest', 'neck')
    this.rot(name, qMul(qMul(qInv(c), q), c))
  }

  private move(name: string, x: number, y: number, z: number) {
    const i = this.m.bone[name] * 3, o = this.pose.t
    o[i] += x; o[i + 1] += y; o[i + 2] += z
  }

  private face(kind: 'open' | 'closed' | 'happy' | 'wide', w: number) {
    if (w <= 0.003) return
    for (const [b, q] of this.lids[kind]) this.mixQ(b, q, 0, Math.min(1, w))
  }

  private base(clip: string) {
    const c = this.m.clips[clip]
    const top = this.layers[this.layers.length - 1]
    if (top.clip === c) return
    this.layers.push({ clip: c, time: 0, w: 0 })
    if (this.layers.length > 4) this.layers.splice(0, 1)
  }

  play(name: Shot) {
    // az egyszeri mozdulatok mind ülő helyzetből indulnak
    if (this.walker.busy) return
    if (this.shot && this.shot.clip.name === name && this.shot.time < this.shot.clip.dur * 0.6) return
    const clip = this.m.clips[name]
    this.shot = { clip, time: 0, end: name === 'laugh' ? 1.5 : clip.dur }
    if (name === 'boo') this.pet = this.happy = 0
  }

  setMood(m: HexMood) {
    if (m === this.mood) return
    this.mood = m
    if (m === 'wave') this.waveUntil = this.time + 5
    if (m !== 'sleep') this.awakeUntil = 0
  }

  // ------------------------------------------------------------------ bemenet (vászon-pixelben)
  /** Az oldal bármely pontján mozgó mutató: ezt követi a tekintete. */
  lookAt(px: number, py: number) {
    const p = this.r.toWorld(px, py, 2.6)
    // a túl távoli pontok felé is csak kényelmesen fordul
    this.aim = p
    this.aimUntil = this.time + 4.5
  }

  zoneAt(px: number, py: number): { zone: CatZone; p: Vec3 } | null {
    const o = this.r.eye, d = norm(this.r.ray(px, py))
    let best = Infinity
    let out: { zone: CatZone; p: Vec3 } | null = null
    for (const h of this.hit) {
      const c = this.at(h.b, h.c)
      const oc = sub(o, c), b = dot(oc, d), q = b * b - dot(oc, oc) + h.r * h.r
      if (q < 0) continue
      const t = -b - Math.sqrt(q) - (h.zone === 'nose' || h.zone === 'medal' ? 0.12 : 0)
      if (t < best) {
        best = t
        out = { zone: h.zone, p: add(o, d, t) }
      }
    }
    return out
  }

  /** Mutató mozog a cica fölött (nyomva vagy anélkül). Igaz, ha hozzáér. */
  over(px: number, py: number, pressed: boolean): boolean {
    const h = this.zoneAt(px, py)
    if (!h) {
      this.lastPx = null
      return false
    }
    this.interest = Math.max(this.interest, 0.6)
    if (this.lastPx) {
      const dx = px - this.lastPx[0], dy = py - this.lastPx[1], l = Math.hypot(dx, dy)
      if (l > 0.5) {
        this.petPos = h.p
        this.petDir = [lerp(this.petDir[0], dx / l, 0.4), lerp(this.petDir[1], -dy / l, 0.4), 0]
        this.petPush = Math.min(1, this.petPush + 0.25)
        this.stroke = Math.min(260, this.stroke + Math.min(l, 30) * (pressed ? 1.6 : 1))
        if (this.stroke > 48) {
          if (h.zone === 'belly' && pressed && this.stroke > 160) this.tickle()
          else if (h.zone !== 'medal') {
            this.pet = Math.min(1, this.pet + Math.min(l, 24) * 0.011)
            this.petAt = this.time
            if (this.pet > 0.55) this.say('pet', 9)
          }
        }
      }
    }
    this.lastPx = [px, py]
    return true
  }

  tap(px: number, py: number): CatZone | null {
    const h = this.zoneAt(px, py)
    if (!h) return null
    const t = this.time
    this.petPos = h.p
    this.petPush = 1
    this.interest = 1
    this.pokes = [...this.pokes.filter(p => t - p < 2.6), t]
    if (this.mood === 'sleep' && this.awakeUntil < t) {
      this.awakeUntil = t + 30
      this.nextIdle = t + 9
      this.play('yawn')
      this.say('wake')
      return h.zone
    }
    this.awakeUntil = Math.max(this.awakeUntil, t + 25)
    if (this.walker.busy) {
      this.pet = Math.min(1, this.pet + 0.3)
      this.petAt = t
      this.burst(0, 2)
      this.say('pet', 4)
      return h.zone
    }
    if (this.pokes.length >= 6) {
      this.pokes = []
      this.play('boo')
      this.say('boo')
      this.burst(1, 6, GOLD)
      return h.zone
    }
    switch (h.zone) {
      case 'nose':
        if (Math.random() < 0.35) {
          this.play('sneeze')
          this.later(0.75, () => this.say('sneeze'))
        } else {
          this.cross = 1.7
          this.fx.nose = 1
          this.say('nose')
        }
        break
      case 'belly': this.tickle(); break
      case 'earL': case 'earR':
        this.kick('ear1' + (h.zone === 'earL' ? '.L' : '.R'), [h.zone === 'earL' ? 6 : -6, -2, -3])
        this.say('ear', 3)
        break
      case 'handL': case 'handR': {
        const side: Side = h.zone === 'handL' ? '.L' : '.R'
        this.bat = { side, t: 0, dur: 1.15, to: [side === '.L' ? 0.78 : -0.78, 1.12, 1.05], hit: false, kind: 'five' }
        this.say('paw')
        break
      }
      case 'foot':
        this.kick('ear1.L', [2, 1, -2])
        this.fx.foot = 1
        this.say('foot', 3)
        break
      case 'tail':
        for (let i = 2; i <= 7; i++) this.kick(`tail${i}`, [rand(-5, 5), 4, rand(-4, 4)])
        this.play('boo')
        this.say('tail')
        break
      case 'medal':
        this.kick('medal', [rand(3, 4.5) * (Math.random() < 0.5 ? -1 : 1), 0.5, 2.2])
        this.fx.ring = 1
        this.burst(1, 7, undefined, [this.x, 1, 0.75])
        this.say('medal')
        break
      default:
        this.pet = Math.min(1, this.pet + 0.3)
        this.petAt = t
        this.burst(0, 2)
        this.say('pet', 4)
    }
    return h.zone
  }

  private tickle() {
    if (this.shot?.clip.name === 'laugh') {
      // addig nevet, amíg csiklandozzák (de legfeljebb pár másodpercig)
      this.shot.end = Math.min(7, Math.max(this.shot.end, this.shot.time + 0.8))
      return
    }
    this.stroke = 0
    this.play('laugh')
    this.say('belly')
  }

  feed() {
    const t = this.time
    if (this.walker.busy) {
      // előbb hazaér és leül
      this.later(0.25, () => this.feed())
      return
    }
    this.fed = [...this.fed.filter(f => t - f < 90), t]
    this.awakeUntil = Math.max(this.awakeUntil, t + 25)
    this.interest = 1
    if (this.fed.length > 5) {
      this.say('full')
      this.play('yawn')
      return
    }
    this.play('eat')
    this.later(2.9, () => {
      this.say('eat')
      this.burst(0, 5)
    })
  }

  /** A mutató elhagyta a cicát. */
  leave() {
    this.lastPx = null
  }

  /** Simogatás gombról vagy billentyűzetről. */
  cuddle() {
    this.pet = 1
    this.petAt = this.time + 1.2
    this.petPos = [this.x + rand(-0.4, 0.4), 2.35, 0.45]
    this.petDir = [rand(-1, 1), -0.4, 0]
    this.petPush = 1
    this.awakeUntil = Math.max(this.awakeUntil, this.time + 12)
    this.burst(0, 3)
    this.say('pet')
  }

  /** A helyén ül, és épp nem játszik. */
  get home() {
    return !this.toy && !this.hop && !this.walker.busy && Math.abs(this.x) < 0.02
  }

  /** Azonnal a helyére teszi (pl. közben megnyílt a chat). */
  goHome() {
    this.walker.reset()
    this.hop = this.bat = null
    this.chase = this.eat.on = false
    this.rear = this.eat.w = 0
  }

  /** A cica vízszintes helye (modellegységben), ha játék közben elsétált a helyéről. */
  get offset() {
    return this.walker.x
  }
  private get x() {
    return this.walker.x
  }
  /** A látható terület széle z mélységben: ami közelebb van a nézőhöz, az kijjebb látszik. */
  private edge(side: 0 | 1, z: number) {
    return this.bounds[side] * (1 - z / this.r.eye[2])
  }
  /** Meddig mehet el balra és jobbra, hogy az orra se lógjon ki a képből. */
  private get range(): [number, number] {
    return [this.edge(0, 0.9) + 1.5, Math.max(0, this.edge(1, 0.9) - 1.5)]
  }
  /** Meddig mehet a játék: a cica innen még eléri. */
  private keepIn(x: number) {
    return clamp(x, this.edge(0, 1) + 0.55, this.edge(1, 1) - 0.45)
  }

  /** Rugózva ugrik a mostani méretére (from: hányszorosáról indul). */
  pop(from: number) {
    this.popFrom = from
    this.popAt = this.time
    if (!this.walker.busy) this.hop ??= { t: 0, dur: 0.42, h: 0.16 }
  }

  private later(sec: number, f: () => void) {
    this.queue.push({ at: this.time + sec, f })
  }

  /** Felébred, és egy darabig fent marad (pl. megnyitották a chatet, vagy épp írnak neki). */
  rouse(sec = 30) {
    this.awakeUntil = Math.max(this.awakeUntil, this.time + sec)
  }

  /** Azonnal visszaalhat (a tesztlaborban az alvást választották). */
  nap() {
    this.awakeUntil = 0
  }

  /** Örömugrás (pl. megérkezett a válasz a chatben). */
  cheer() {
    this.rouse()
    if (this.hop || this.walker.busy) return
    this.hop = { t: 0, dur: 0.46, h: 0.26 }
    this.burst(1, 8)
  }

  private say(k: keyof typeof SAY, gap = 0) {
    if (this.time - this.saidAt < Math.max(0.5, gap)) return
    this.saidAt = this.time
    this.ev.say?.(pick(SAY[k]))
  }

  private kick(name: string, v: Vec3) {
    const s = this.springs.find(q => q.b === this.m.bone[name])
    if (s) s.v = add(s.v, v)
  }

  // ------------------------------------------------------------------ játékok
  setToy(t: CatToy | null) {
    if (t === this.toy) return
    this.toy = t
    this.toyShow = 0
    this.held = false
    this.bat = null
    this.aimUntil = 0
    this.chase = this.eat.on = false
    this.awakeUntil = Math.max(this.awakeUntil, this.time + 20)
    if (t === 'yarn') {
      this.toyPos = [this.x - 2.2, 1.7, 1]
      this.toyVel = [0.4, 0, 0]
      this.rope = Array.from({ length: 16 }, (_, i) => [this.toyPos[0] - i * 0.03, this.toyPos[1], 1])
    } else if (t === 'food') {
      this.feeder.start(this.bounds[0])
      this.eat.n = 0
      this.eat.fullUntil = -1
      this.saidAt = -9
      this.later(0.5, () => this.say('hungry'))
    } else {
      this.toyPos = [this.x - 0.9, 1.2, 1.05]
      this.feather = { p: [...this.toyPos], v: [0, 0, 0] }
    }
  }

  setBounds(left: number, right: number) {
    this.bounds = [left, right]
    if (this.toy === 'food') this.feeder.place(left)
  }

  /** A játék (toll, táposdoboz) a mutatónál, vagy a megfogott gombolyag húzása. */
  toyMove(px: number, py: number) {
    if (!this.toy) return
    if (this.toy === 'food') {
      this.feeder.move(this.r.toWorld(px, py, this.feeder.bowl[2]))
      return
    }
    const w = this.r.toWorld(px, py, this.toyPos[2])
    if (this.toy === 'yarn') this.holdAt = w
    else this.toyPos = [this.keepIn(w[0]), Math.max(0.04, w[1]), this.toyPos[2]]
    this.aimUntil = this.time + 4
  }

  /** Lenyomták / felengedték a mutatót: a dobozból addig ömlik a táp. */
  toyPress(on: boolean) {
    if (this.toy !== 'food') return
    this.feeder.press(on)
    if (on && this.time < this.eat.fullUntil) this.say('full', 3)
  }

  toyGrab(px: number, py: number): boolean {
    if (this.toy !== 'yarn') return false
    const w = this.r.toWorld(px, py, this.toyPos[2])
    if (Math.hypot(w[0] - this.toyPos[0], w[1] - this.toyPos[1]) > 0.42) return false
    this.held = true
    this.holdAt = w
    return true
  }

  toyDrop() {
    if (!this.held) return
    this.held = false
    const l = len(this.toyVel)
    if (l > 11) this.toyVel = [this.toyVel[0] * 11 / l, this.toyVel[1] * 11 / l, 0]
  }

  private simToy(dt: number) {
    this.toyShow = damp(this.toyShow, this.toy ? 1 : 0, 12, dt)
    if (this.toy === 'yarn') {
      const R = 0.19, p = this.toyPos, v = this.toyVel
      if (this.held) {
        for (let i = 0; i < 2; i++) {
          const to = i ? Math.max(R, this.holdAt[1]) : this.keepIn(this.holdAt[0])
          const nv = clamp((to - p[i]) * 18, -14, 14)
          v[i] = damp(v[i], nv, 24, dt)
        }
      } else v[1] -= 13 * dt
      p[0] += v[0] * dt
      p[1] += v[1] * dt
      if (p[1] < R) {
        p[1] = R
        if (v[1] < -0.8) v[1] *= -0.52
        else v[1] = 0
        v[0] *= Math.exp(-1.1 * dt)
      }
      const in0 = this.keepIn(p[0])
      if (in0 !== p[0]) {
        v[0] = Math.sign(in0 - p[0]) * Math.abs(v[0]) * 0.6
        p[0] = in0
      }
      this.toyRot = qMul(qAxis(0, 0, 1, (-v[0] * dt) / R), this.toyRot)
      // a lelógó fonal: egyszerű kötél
      const rp = this.rope
      rp[0] = [p[0] - 0.05, p[1] - R * 0.55, p[2] + 0.12]
      for (let i = 1; i < rp.length; i++) {
        rp[i][1] = Math.max(0.02, rp[i][1] - 2.2 * dt)
        const d = sub(rp[i], rp[i - 1]), l = len(d) || 1
        if (l > 0.075) rp[i] = add(rp[i - 1], d, 0.075 / l)
      }
    } else if (this.toy === 'food') {
      const b = this.m.bone
      this.feeder.update(dt, [[this.at(b.head, [0, 1.92, 0.02]), 0.74], [this.at(b.chest, [0, 0.98, 0]), 0.47], [this.at(b.hips, [0, 0.5, 0]), 0.5]])
      if (this.feeder.bonks) {
        this.kick(Math.random() < 0.5 ? 'ear1.L' : 'ear1.R', [rand(-2, 2), -1.5, -2])
        if (!this.eat.on) this.squint = Math.min(1, this.squint + this.feeder.bonks * 0.3)
        this.feeder.bonks = 0
        if (this.squint === 1 && this.time > this.bonkAt) {
          this.bonkAt = this.time + 9
          this.saidAt = -9
          this.say('bonk')
        }
      }
    } else if (this.toy === 'feather') {
      const f = this.feather, to: Vec3 = [this.toyPos[0], this.toyPos[1] - 0.12, this.toyPos[2]]
      for (let i = 0; i < 3; i++) {
        f.v[i] += ((to[i] - f.p[i]) * 260 - f.v[i] * 15) * dt
        f.p[i] += f.v[i] * dt
      }
    }
  }

  /** Koppintás a játéktéren: a gombolyag arra pattan, a cica a többire rávetődik. */
  toyTap(px: number, py: number) {
    if (this.toy === 'yarn') {
      const w = this.r.toWorld(px, py, this.toyPos[2])
      this.toyVel = [clamp((w[0] - this.toyPos[0]) * 1.7, -6, 6), clamp(3.6 + (w[1] - this.toyPos[1]) * 1.4, 2.4, 7), 0]
    } else this.nextBat = Math.min(this.nextBat, this.time + 0.05)
  }

  /** Mit csináljon játék közben: odamegy a játékhoz, aztán állva vagy leülve pofozgatja. */
  private playBrain(dt: number) {
    const t = this.time, w = this.walker, [lo, hi] = this.range
    if (this.toy !== 'food') this.eat.w = damp(this.eat.w, 0, 11, dt)
    if (!this.toy) {
      // vége a játéknak: hazasétál, és leül
      w.go(0)
      return
    }
    this.interest = 1
    if (this.toy === 'food') {
      this.eatBrain(dt)
      return
    }
    const p = this.toyPos, dx = p[0] - this.x
    const goal = clamp(p[0] - (Math.sign(dx) || 1) * 0.62, lo, hi), far = Math.abs(goal - this.x)
    if (!this.bat && !this.shot) this.chase = this.chase ? far > 0.05 : far > 0.3 && Math.abs(dx) > (w.up > 0 ? 0.92 : 1.05)
    if (this.chase) {
      w.go(goal, true)
      this.standUntil = t + rand(0.9, 2.4)
      return
    }
    // a földön guruló játékot állva is megpofozza, a magasban lévőhöz leül, a nagyon magashoz felágaskodik
    const low = p[1] < 0.8 && !this.held
    const stay = w.up > 0 && low && t < this.standUntil
    w.go(this.x, stay, stay ? clamp(Math.atan2(dx, p[2]) / DEG, -60, 60) : clamp(dx, -2, 2) * 9)
    if (this.bat || this.shot || this.held || t < this.nextBat || Math.abs(dx) > 1.12) return
    if (w.up > 0 ? !(stay && w.up === 1 && w.there) : p[1] > 1.9 && this.rear < 1) return
    const side: Side = w.up > 0 ? (dx < 0 ? '.L' : '.R') : dx > 0.05 || (Math.abs(dx) <= 0.05 && Math.random() < 0.5) ? '.L' : '.R'
    this.bat = { side, t: 0, dur: 0.46, to: [...p], hit: false, kind: 'bat' }
    this.nextBat = t + (w.up > 0 ? rand(0.5, 0.9) : rand(0.55, 1.25))
  }

  /** Etetés: ha van mit enni, odasétál a tálhoz (vagy a mellé potyogott szemekhez), és megeszi. */
  private eatBrain(dt: number) {
    const t = this.time, w = this.walker, f = this.feeder, e = this.eat, [lo, hi] = this.range
    let spill: Vec3 | null = null
    let at: Vec3 | null = null
    if (t > e.fullUntil) {
      if (f.level > (e.on ? 0 : 0.12)) at = f.bowl
      else at = spill = f.nearest(this.x)
    }
    if (at) {
      // kicsit hátrébb húzódik, hogy az arca is látszódjon, amíg eszik
      const back = clamp(at[2] - 0.94, -0.5, 0.15)
      const turn = Math.acos(clamp((at[2] - back) / BITE, 0.2, 0.9)), reach = BITE * Math.sin(turn)
      let side = this.x >= at[0] ? 1 : -1
      if (at[0] + side * reach > hi + 0.05 || at[0] + side * reach < lo - 0.05) side = -side
      w.go(clamp(at[0] + side * reach, lo, hi), true, (-side * turn) / DEG, back)
      const on = w.up === 1 && w.there
      if (on && !e.on) e.t = 0
      e.on = on
      this.standUntil = t + 0.5
    } else {
      e.on = false
      w.go(this.x, t < this.standUntil, w.up > 0.5 ? 0 : clamp(f.box[0] - this.x, -2, 2) * 9, w.z)
      if (w.up === 0 && t > e.fullUntil && !f.pouring) this.say('hungry', 11)
    }
    e.w = damp(e.w, e.on ? 1 : 0, e.on ? 9 : 11, dt)
    if (!e.on || e.w < 0.8) return
    // a mozdulat egy köre alatt kétszer harap
    const half = this.m.clips.dine.dur / 2, before = (e.t / half) % 1
    e.t += dt
    if (!(before < 0.46 && (e.t / half) % 1 >= 0.46)) return
    if (!f.bite(spill)) return
    f.crumbs(this.at(this.m.bone.head, MOUTH), 4)
    this.ev.caught?.()
    e.n++
    if (e.n >= 34) {
      e.n = 0
      e.fullUntil = t + 11
      this.saidAt = -9
      this.say('full')
      this.burst(0, 8)
      this.later(1.7, () => this.play('lick'))
    } else if (!spill && f.level === 0) {
      this.say('more', 2)
      this.burst(0, 5)
      this.pet = 0.6
      this.petAt = t + 0.6
    } else this.say('yum', 6)
  }

  private strike() {
    const b = this.bat!
    b.hit = true
    if (b.kind === 'five') {
      this.burst(1, 5, undefined, add(b.to, [this.x, 0, 0.2]))
      return
    }
    const hand = this.at(this.m.bone['hand' + b.side], add(this.m.bones[this.m.bone['hand' + b.side]].tail, [0, 0, 0]))
    const d = Math.hypot(hand[0] - this.toyPos[0], hand[1] - this.toyPos[1])
    if (d > 0.55) return
    if (this.toy === 'yarn') {
      this.toyVel = [(this.toyPos[0] - this.x > 0 ? 1 : -1) * rand(1.4, 3) - 1.1, rand(3, 5.6), 0]
      this.burst(1, 3, PINK, [...this.toyPos])
    } else {
      this.feather.v = add(this.feather.v, [rand(-7, 7), rand(2, 6), 1])
      this.burst(1, 3, undefined, [...this.toyPos])
    }
    this.ev.caught?.()
    if (Math.random() < 0.3) this.say('caught', 5)
  }

  // ------------------------------------------------------------------ részecskék
  private burst(shape: number, n: number, col?: Vec3, at?: Vec3) {
    const p = at ?? [this.x, 2.35, 0.75]
    for (let i = 0; i < n; i++) {
      const c = shape === 0 ? pick([PINK, [1, 0.45, 0.62] as Vec3]) : col ?? pick(NEON)
      this.spawn(shape, at ? [...p] : [p[0] + rand(-0.75, 0.75), p[1] + rand(-0.25, 0.3), p[2]], c, [rand(-1, 1), rand(0.7, 1.9), 0], rand(0.8, 1.3), rand(0.07, 0.13))
    }
  }

  private spawn(shape: number, p: Vec3, c: Vec3, v: Vec3, life: number, size: number, a = 1) {
    if (this.parts.length > 70) return
    this.parts.push({ shape, p, v, life, max: life, size, col: [c[0], c[1], c[2], a], a, rot: shape === 1 ? rand(0, 0.7) : rand(-0.25, 0.25), spin: shape === 1 ? rand(-1.5, 1.5) : rand(-0.4, 0.4), drift: rand(0, 6) })
  }

  private ambient(dt: number, clip: string) {
    const every = (k: string, sec: number, f: () => void) => {
      this.fx[k] = (this.fx[k] ?? sec * 0.5) + dt
      if (this.fx[k] >= sec) { this.fx[k] = 0; f() }
    }
    const { x } = this
    if (clip === 'sleep') every('z', 1.35, () => this.spawn(3, [x + 0.62, 2.35, 0.4], CYAN, [0.22, 0.42, 0], 2.4, 0.11))
    if (clip === 'radio') every('note', 0.5, () => {
      const s = Math.random() < 0.5 ? -1 : 1
      this.spawn(2, [x + s * 1.0, rand(1.7, 2.2), 0.3], pick([CYAN, PINK, GREEN]), [s * 0.12, 0.6, 0], 1.7, 0.14)
    })
    if (clip === 'think') every('star', 1.1, () => this.spawn(1, [x + rand(-1.1, 1.1), rand(2.2, 2.75), 0.2], pick([GOLD, CYAN, GREEN]), [0, 0.12, 0], 1.6, 0.1))
    if (clip === 'soon') every('arc', 0.28, () => {
      const s = Math.random() < 0.5 ? -1 : 1
      this.spawn(1, [x + s * rand(0.95, 1.2), rand(1.7, 2.5), 0.3], pick(NEON), [s * 0.5, 0.4, 0], 0.8, 0.1)
    })
    if (this.pet > 0.5) every('heart', 0.62, () => this.spawn(0, [x + rand(-0.6, 0.6), 2.5, 0.55], PINK, [rand(-0.15, 0.15), 0.75, 0], 1.5, rand(0.09, 0.14)))
  }

  // ------------------------------------------------------------------ karok (két csontos IK, a váll is utánanyúl)
  private chest(p: Vec3): Vec3 {
    // világpont → a mellkas nyugalmi tere (csak a gyökértől a mellkasig kell a lánc)
    const chain = ['root', 'hips', 'spine', 'chest']
    let q: Quat = [0, 0, 0, 1]
    let o: Vec3 = [0, 0, 0]
    let prev: Vec3 = [0, 0, 0]
    for (const n of chain) {
      const b = this.m.bone[n], h = this.m.bones[b].head, i = b * 3, j = b * 4
      const t = this.pose.t, a = this.pose.q
      o = add(o, qRot(q, [h[0] - prev[0] + t[i], h[1] - prev[1] + t[i + 1], h[2] - prev[2] + t[i + 2]]))
      q = qMul(q, [a[j], a[j + 1], a[j + 2], a[j + 3]])
      prev = h
    }
    return add(qRot(qInv(q), sub(p, o)), prev)
  }

  private arm(side: Side, target: Vec3, finger: Vec3, palm: Vec3, w: number, afoot = false) {
    if (w <= 0.002) return
    const e = side === '.L' ? 1 : -1
    const R = this.rest
    const mir = (v: Vec3): Vec3 => [v[0] * e, v[1], v[2]]
    const back = qInv(this.carry('hips', 'spine', 'chest'))
    const cel = mir(this.chest(target)), u = norm(mir(qRot(back, finger))), n = norm(mir(qRot(back, palm)))
    const qh = qFrame(R.d, R.n, u, n)
    const wrist = sub(cel, qRot(qh, sub(R.m, R.w)))
    const l1 = len(sub(R.k, R.a)), l2 = len(sub(R.w, R.k)), mx = (l1 + l2) * 0.985
    let a = R.a, d = sub(wrist, a), h = len(d)
    let sh: Vec3 = [0, 0, 0]
    if (h > mx * 0.97) {
      const k = Math.min(h - mx * 0.97, 0.24) / h
      sh = [d[0] * k, d[1] * k, d[2] * k]
      a = add(a, sh)
      d = sub(wrist, a)
      h = len(d)
    }
    const dn = norm(d)
    h = Math.min(h, mx)
    const x = (l1 * l1 - l2 * l2 + h * h) / (2 * h), m = Math.sqrt(Math.max(0, l1 * l1 - x * x))
    // merre hajoljon a könyöke: ülve lefelé-kifelé, négy lábon hátrafelé
    const pole: Vec3 = afoot ? mir(qRot(back, [e * 0.35, 0.1, -0.9])) : [0.75, -0.6, -0.3]
    const pp = norm(sub(pole, [dn[0] * dot(pole, dn), dn[1] * dot(pole, dn), dn[2] * dot(pole, dn)]))
    const el = add(add(a, dn, x), pp, m), wr = add(a, dn, h)
    const q1 = qFrame(sub(R.k, R.a), R.p, sub(el, a), pp)
    const q2 = qMul(qBetween(qRot(q1, norm(sub(R.w, R.k))), norm(sub(wr, el))), q1)
    const loc: [string, Quat][] = [['upperarm', q1], ['forearm', qMul(qInv(q1), q2)], ['hand', qMul(qInv(q2), qh)]]
    for (const [b, q] of loc) this.mixQ(this.m.bone[b + side], e > 0 ? q : [q[0], -q[1], -q[2], q[3]], 0, w)
    const i = this.m.bone['upperarm' + side] * 3, t = this.pose.t
    t[i] = lerp(t[i], sh[0] * e, w); t[i + 1] = lerp(t[i + 1], sh[1], w); t[i + 2] = lerp(t[i + 2], sh[2], w)
  }

  // ------------------------------------------------------------------ csontok összefűzése, rugók
  private at(b: number, p: ArrayLike<number>): Vec3 {
    const m = this.skin, i = b * 12
    return [
      m[i] * p[0] + m[i + 1] * p[1] + m[i + 2] * p[2] + m[i + 3],
      m[i + 4] * p[0] + m[i + 5] * p[1] + m[i + 6] * p[2] + m[i + 7],
      m[i + 8] * p[0] + m[i + 9] * p[1] + m[i + 10] * p[2] + m[i + 11],
    ]
  }

  private solve(dt: number) {
    const { q, t, s } = this.pose, g = this.g, k = this.skin, bones = this.m.bones
    const L = SCRATCH
    for (let i = 0; i < this.n; i++) {
      const b = bones[i], o = i * 12, h = b.head
      qToRows(L, 0, q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3], s[i])
      if (b.parent < 0) {
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 3; c++) g[o + r * 4 + c] = L[r * 4 + c]
          g[o + r * 4 + 3] = h[r] + t[i * 3 + r]
        }
      } else {
        const p = b.parent * 12, ph = bones[b.parent].head
        const x = h[0] - ph[0] + t[i * 3], y = h[1] - ph[1] + t[i * 3 + 1], z = h[2] - ph[2] + t[i * 3 + 2]
        for (let r = 0; r < 3; r++) {
          const a0 = g[p + r * 4], a1 = g[p + r * 4 + 1], a2 = g[p + r * 4 + 2]
          for (let c = 0; c < 3; c++) g[o + r * 4 + c] = a0 * L[c] + a1 * L[4 + c] + a2 * L[8 + c]
          g[o + r * 4 + 3] = a0 * x + a1 * y + a2 * z + g[p + r * 4 + 3]
        }
      }
      const sp = this.springOf[i]
      if (sp) this.spring(sp, o, dt)
      for (let r = 0; r < 3; r++) {
        const a = o + r * 4
        k[a] = g[a]; k[a + 1] = g[a + 1]; k[a + 2] = g[a + 2]
        k[a + 3] = g[a + 3] - (g[a] * h[0] + g[a + 1] * h[1] + g[a + 2] * h[2])
      }
    }
  }

  private get springOf(): (Spring | undefined)[] {
    const o: (Spring | undefined)[] = []
    for (const s of this.springs) o[s.b] = s
    Object.defineProperty(this, 'springOf', { value: o })
    return o
  }

  private spring(s: Spring, o: number, dt: number) {
    const g = this.g
    const hd: Vec3 = [g[o + 3], g[o + 7], g[o + 11]]
    const off: Vec3 = [
      g[o] * s.tip[0] + g[o + 1] * s.tip[1] + g[o + 2] * s.tip[2],
      g[o + 4] * s.tip[0] + g[o + 5] * s.tip[1] + g[o + 6] * s.tip[2],
      g[o + 8] * s.tip[0] + g[o + 9] * s.tip[1] + g[o + 10] * s.tip[2],
    ]
    const L = len(off), goal = add(hd, off)
    if (len(sub(goal, s.p)) > L * 3) {
      s.p = goal
      s.v = [0, 0, 0]
      return
    }
    const steps = Math.max(1, Math.ceil(dt / 0.012)), h = dt / steps
    for (let n = 0; n < steps; n++) for (let i = 0; i < 3; i++) {
      s.v[i] += ((goal[i] - s.p[i]) * s.k - s.v[i] * s.c) * h
      s.p[i] += s.v[i] * h
    }
    if (s.wall !== undefined && s.p[2] < goal[2] - s.wall) {
      s.p[2] = goal[2] - s.wall
      s.v[2] = Math.abs(s.v[2]) * 0.3
    }
    const a = norm(off)
    let d = norm(sub(s.p, hd))
    const ang = Math.acos(clamp(dot(a, d), -1, 1))
    if (ang > s.max) {
      const ax = norm(cross(a, d))
      d = qRot(qAxis(ax[0], ax[1], ax[2], s.max), a)
    }
    s.p = add(hd, d, L)
    const r = qBetween(a, d)
    const L9 = SCRATCH
    qToRows(L9, 0, r[0], r[1], r[2], r[3], 1)
    for (let c = 0; c < 3; c++) {
      const x = g[o + c], y = g[o + 4 + c], z = g[o + 8 + c]
      for (let w = 0; w < 3; w++) g[o + w * 4 + c] = L9[w * 4] * x + L9[w * 4 + 1] * y + L9[w * 4 + 2] * z
    }
  }

  // ------------------------------------------------------------------ egy képkocka
  update(dt: number) {
    this.time += dt
    const t = this.time
    if (this.queue.length) {
      const due = this.queue.filter(q => q.at <= t)
      this.queue = this.queue.filter(q => q.at > t)
      due.forEach(q => q.f())
    }
    const awake = this.toy !== null || this.awakeUntil > t
    // --- melyik alapmozdulat menjen
    let want: string = this.mood
    if (this.toy || this.walker.busy || Math.abs(this.x) > 0.02) want = 'idle'
    else if (this.mood === 'sleep' && awake) want = 'idle'
    else if (this.mood === 'wave' && t > this.waveUntil) want = 'idle'
    this.base(want)
    if (want === 'idle' && !this.toy && !this.shot && !this.walker.busy && this.pet < 0.2 && t > this.nextIdle) {
      this.nextIdle = t + rand(9, 18)
      const r = Math.random()
      if (r < 0.38) this.play('lick')
      else if (r < 0.52) this.play('yawn')
      else if (r < 0.8 && this.mood === 'wave') this.waveUntil = t + 2.4
      else if (r < 0.86) this.play('sneeze')
      else this.kick('ear1.R', [-5, 0, -3])
    }
    // --- mozdulatok keverése
    this.layers.forEach((l, i) => {
      l.time += dt
      if (i) l.w = Math.min(1, l.w + dt / 0.42)
    })
    for (let i = this.layers.length - 1; i > 0; i--) if (this.layers[i].w >= 1) { this.layers.splice(0, i); break }
    this.sample(this.layers[0].clip, this.layers[0].time, this.pose)
    let lookW = LOOK[this.layers[0].clip.name]
    for (let i = 1; i < this.layers.length; i++) {
      const w = smooth(0, 1, this.layers[i].w)
      this.sample(this.layers[i].clip, this.layers[i].time, this.tmp)
      this.mix(this.tmp, w)
      lookW = lerp(lookW, LOOK[this.layers[i].clip.name], w)
    }
    // --- négy lábra áll, lépked, eszik, ágaskodik
    this.playBrain(dt)
    const w = this.walker
    w.update(dt)
    const add4 = (clip: string, at: number, k: number) => {
      if (k < 0.003) return
      this.sample(this.m.clips[clip], at * this.m.clips[clip].dur, this.tmp)
      this.mix(this.tmp, k)
    }
    if (w.up > 0) {
      add4('rise', w.up, smooth(0, 0.12, w.up))
      add4('stand', t / this.m.clips.stand.dur, smooth(0.85, 1, w.up))
      const run = w.step * w.trot
      add4('walk', w.phase, (w.step - run) / Math.max(0.001, 1 - run))
      add4('trot', w.phase, run)
      add4('dine', this.eat.t / this.m.clips.dine.dur, smooth(0, 1, this.eat.w))
      lookW = lerp(lerp(lookW, 1, smooth(0, 0.4, w.up)), 0, this.eat.w)
    }
    const high = this.toy === 'feather' && !this.chase && w.up === 0 && !this.shot && this.toyPos[1] > 1.8
    this.rear = clamp(this.rear + (high ? dt / 0.36 : -dt / 0.34), 0, 1)
    if (this.rear > 0) add4('reach', this.rear, smooth(0, 0.12, this.rear))
    let shotW = 0
    if (this.shot) {
      const s = this.shot
      s.time += dt
      const D = s.end
      shotW = smooth(0, 0.16, s.time) * (1 - smooth(D - 0.26, D, s.time))
      this.sample(s.clip, s.time, this.tmp)
      this.mix(this.tmp, shotW)
      lookW = lerp(lookW, LOOK[s.clip.name], shotW)
      if (s.time >= D) this.shot = null
    }

    // --- hangulat-értékek
    this.pet = Math.max(0, t - this.petAt > 0.7 ? this.pet - dt * 0.55 : this.pet)
    this.stroke = Math.max(0, this.stroke - dt * 45)
    this.petPush = damp(this.petPush, 0, 3.2, dt)
    this.interest = Math.max(0, this.interest - dt * 0.35)
    this.cross = Math.max(0, this.cross - dt * 1.1)
    this.happy = damp(this.happy, this.pet > 0.28 ? 1 : 0, 9, dt)
    this.wide = damp(this.wide, this.toy && this.eat.w < 0.3 && t > this.eat.fullUntil ? 1 : 0, 7, dt)
    const relax = smooth(0.3, 0.9, this.pet)

    // --- hely, örömugrás
    let hopK = 0, air = 0
    if (this.hop) {
      const h = this.hop
      h.t += dt
      const u = clamp(h.t / h.dur, 0, 1)
      air = Math.sin(Math.PI * clamp((u - 0.1) / 0.86, 0, 1))
      hopK = air * h.h
      if (u >= 1) this.hop = null
    }
    this.simToy(dt)
    this.move('root', this.x, hopK - (this.hop && this.hop.t < 0.06 ? 0.03 : 0), w.z)
    this.rot('root', euler(0, w.yaw, 0))
    const pu = (t - this.popAt) / 0.62
    if (pu < 1) this.pose.s[this.m.bone.root] *= 1 + (this.popFrom - 1) * Math.exp(-5.5 * pu) * Math.cos(pu * 9)
    if (air > 0.01) for (const o of ['.L', '.R']) this.rot('foot' + o, euler(22 * air, 0, 0))
    if (this.fx.nose) {
      this.fx.nose = Math.max(0, this.fx.nose - dt * 2.6)
      const k = Math.sin(this.fx.nose * Math.PI) * this.fx.nose
      this.move('nose', 0, 0.01 * k, -0.05 * k)
      this.pose.s[this.m.bone.nose] *= 1 + 0.16 * k
    }
    if (this.squint) {
      // ha elállt a kajaeső, megrázza a fejét
      this.squint = Math.max(0, this.squint - dt * 1.7)
      if (!this.squint) this.fx.shake = 1
    }
    if (this.fx.shake) {
      this.fx.shake = Math.max(0, this.fx.shake - dt * 1.6)
      const k = Math.sin(this.fx.shake * Math.PI)
      this.turn('head', euler(3 * k, 15 * k * Math.sin(t * 38), 7 * k * Math.sin(t * 38 + 1)))
    }
    if (this.fx.foot) {
      this.fx.foot = Math.max(0, this.fx.foot - dt * 1.4)
      const k = Math.sin(this.fx.foot * 22) * this.fx.foot
      this.rot('foot.L', euler(-16 * Math.max(0, k), 0, 0))
      this.rot('foot.R', euler(-16 * Math.max(0, -k), 0, 0))
    }

    // --- légzés, dorombolás
    const br = Math.sin(t * 2.1)
    if (this.layers[this.layers.length - 1].clip.name !== 'sleep') {
      this.move('chest', 0, 0.006 * br, 0)
      this.rot('chest', euler(-0.7 * br, 0, 0))
      this.rot('neck', euler(0.5 * br, 0, 0))
    }
    if (relax > 0.02) {
      this.move('spine', 0, 0.0035 * relax * Math.sin(t * 95), 0)
      const s = clamp(this.petPos[0] - this.x, -0.7, 0.7)
      this.turn('head', euler(-3 * relax, 5 * s * relax, 12 * s * relax + 2.5 * relax * Math.sin(t * 2.6)))
    }
    if (this.toy && !this.chase && !this.bat && !this.rear && this.eat.w < 0.1 && t > this.eat.fullUntil) {
      // lesben: izgatott popsiriszálás (négy lábon jobbra-balra, ülve billegve)
      const k = (smooth(0.2, 0.9, this.nextBat - t) * 0.6 + 0.4) * Math.sin(t * 13), a = smooth(0, 0.6, w.up)
      this.rot('hips', euler(3 * (1 - a), 2.4 * k * a, 2.6 * k * (1 - a)))
      this.turn('head', euler(-(1 - a), -1.8 * k * a, -2.6 * k * (1 - a)))
    }

    // --- farok
    this.tailAmp = damp(this.tailAmp, (this.toy && this.eat.w < 0.5 ? 1.5 : this.pet > 0.3 ? 0.55 : 0.15) * (1 - 0.6 * w.up), 3, dt)
    for (let i = 1; i <= 7; i++) this.rot(`tail${i}`, euler(0, this.tailAmp * 6.5 * Math.sin(t * (this.toy ? 7 : 2.2) - i * 0.6), this.tailAmp * 2.4 * Math.sin(t * 2.7 - i * 0.6 + 1)))

    // --- tekintet
    const now = this.at(this.m.bone.head, [0, 1.9, 0.02])
    const head: Vec3 = [lerp(this.x, now[0], w.up), lerp(1.9 + hopK, now[1], w.up), lerp(0.25, now[2], w.up)]
    let ty: number, tp: number
    const play = this.toy && !(this.toy === 'food' && t < this.eat.fullUntil)
    if (play) this.aim = this.toy === 'food' ? this.feeder.box : this.toyPos
    if (play || (t < this.aimUntil && w.up < 0.5)) {
      const d = sub(this.aim, head)
      ty = (Math.atan2(d[0], Math.max(0.6, d[2])) * 180) / Math.PI
      tp = (-Math.atan2(d[1], Math.hypot(d[0], Math.max(0.6, d[2]))) * 180) / Math.PI
      this.nextWander = t + 1
    } else if (w.up > 0) {
      // séta közben előre néz, kicsit a néző felé fordulva
      ty = w.yaw * 0.76
      tp = 1
    } else {
      if (t > this.nextWander) {
        this.nextWander = t + rand(1.4, 4.6)
        this.wander = Math.random() < 0.4 ? [0, 0] : [rand(-34, 34), rand(-12, 14)]
      }
      ;[ty, tp] = this.wander
    }
    if (this.cross > 0.05) { ty = 0; tp = 4 }
    ty = clamp(ty - w.yaw * lerp(0.6, 1, w.up), -66, 66)
    tp = clamp(tp, -30, 32)
    const attend = clamp(this.interest * 1.6, 0, 1) * (this.shot ? 1 - shotW : 1)
    const canLook = this.mood === 'sleep' && !awake ? 0 : Math.max(lookW, attend * 0.95) * (1 - this.eat.w)
    this.look = damp(this.look, canLook, 7, dt)
    // felnéz a könyvből / füzetből, ha foglalkoznak vele
    const lift = clamp((this.look - lookW) / Math.max(0.05, 1 - lookW), 0, 1)
    if (lift > 0.01 && w.up === 0) {
      for (const b of ['neck', 'head', 'eye.L', 'eye.R']) this.mixQ(this.m.bone[b], ID, 0, lift * 0.85)
      this.face('open', lift)
    }
    const calm = 1 - relax * 0.75
    this.hy = damp(this.hy, ty * 0.6 * calm, 6.5, dt)
    this.hp = damp(this.hp, tp * 0.55 * calm, 6.5, dt)
    this.ey = damp(this.ey, clamp(ty - this.hy * this.look, -25, 25), 20, dt)
    this.ep = damp(this.ep, clamp(tp - this.hp * this.look, -15, 17), 20, dt)
    const lk = this.look
    this.turn('neck', euler(this.hp * 0.3 * lk, this.hy * 0.3 * lk, 0))
    this.turn('head', euler(this.hp * 0.7 * lk, this.hy * 0.7 * lk, this.hy * 0.1 * lk))
    const cro = Math.min(1, this.cross)
    const cx = cro * 23
    for (const [o, s] of [['.L', -1], ['.R', 1]] as const) this.rot('eye' + o, euler(this.ep * lk + cro * 9, this.ey * lk * (1 - cro) + s * cx, 0))
    const earF = this.toy && this.eat.w < 0.5 ? 7 : 0
    if (earF || relax > 0.02) for (const [o, e] of [['.L', 1], ['.R', -1]] as const) this.rot('ear1' + o, euler(earF - 9 * relax, 0, e * (8 * relax - (earF ? 4 : 0))))

    // --- szemhéjak
    if (t > this.nextBlink) {
      this.blinkAt = t
      this.nextBlink = t + (Math.random() < 0.18 ? 0.32 : rand(2.2, 6))
    }
    const b = t - this.blinkAt
    const blink = b < 0.26 ? smooth(0, 0.075, b) * (1 - smooth(0.11, 0.26, b)) : 0
    this.face('wide', this.wide * 0.8)
    if (this.happy < 0.4) this.face('closed', Math.max(blink, smooth(0, 0.45, this.squint)) * (1 - shotW * 0.9))
    this.face('happy', this.happy)
    if (this.happy > 0.02) {
      const m = this.happy * (1 - shotW)
      for (const [o, e] of [['.L', 1], ['.R', -1]] as const) {
        this.move('lip' + o, e * 0.01 * m, 0.02 * m, 0)
        this.move('cheek' + o, e * 0.004 * m, 0.03 * m, 0.008 * m)
      }
    }
    const base = this.pose.s[this.m.bone.pupil]
    this.pupil = damp(this.pupil, base * (1 + 0.32 * this.wide + 0.14 * this.interest + (this.light ? -0.08 : 0.06)) + 0.02 * Math.sin(t * 1.7), 9, dt)

    // --- mancs: pacsi, elkapás
    if (this.bat) {
      const k = this.bat
      k.t += dt
      const u = k.t / k.dur
      if (k.kind === 'bat' && u < 0.3) k.to = [...(this.toy === 'feather' ? this.feather.p : this.toyPos)]
      const to: Vec3 = k.kind === 'five' ? add(k.to, [this.x, 0, 0]) : k.to
      const a = k.kind === 'five' ? smooth(0, 0.2, u) * (1 - smooth(0.74, 1, u)) : smooth(0, 0.26, u) * (1 - smooth(0.5, 1, u))
      const e = k.side === '.L' ? 1 : -1
      const afoot = w.up > 0.5
      const sw = k.kind === 'five' ? 0 : Math.sin(clamp(u / 0.5, 0, 1) * Math.PI) * 0.2
      if (afoot) {
        // négy lábon állva felemeli a mancsát, és rácsap a gombolyagra
        const s = smooth(0.06, 0.32, u), n = norm([to[0] - this.x, 0, to[2]])
        const goal: Vec3 = [to[0] - n[0] * lerp(0.42, 0.1, s), to[1] + lerp(0.62, 0.16, s), to[2] - n[2] * lerp(0.42, 0.1, s)]
        this.arm(k.side, goal, [0, lerp(0.2, -0.45, s), 0.9], [0, -0.9, lerp(0.2, -0.45, s)], a, true)
        this.rot('chest', euler(4 * a, 0, 0))
      } else {
        const goal: Vec3 = [to[0] + e * 0.12, Math.max(0.3, to[1] - 0.02 + sw), k.kind === 'five' ? to[2] : Math.min(to[2] - 0.12, 0.95)]
        this.arm(k.side, goal, k.kind === 'five' ? [e * 0.12, 0.98, 0.12] : [-e * 0.2, 0.55, 0.8], k.kind === 'five' ? [0, -0.1, 1] : [-e * 0.25, -0.62, 0.72], a)
        this.rot('chest', euler(5 * a, -e * 4 * a, -e * 3 * a))
      }
      if (!k.hit && u > (k.kind === 'five' ? 0.24 : 0.3)) {
        this.solve(0)
        this.strike()
      }
      if (u >= 1) this.bat = null
    }

    // --- játékszerek csontjai
    const sc = this.pose.s, bn = this.m.bone
    const place = (name: string, p: Vec3, q: Quat, s: number) => {
      const i = bn[name], h = this.m.bones[i].head
      sc[i] = s
      this.pose.t.set([p[0] - h[0], p[1] - h[1], p[2] - h[2]], i * 3)
      this.pose.q.set(q, i * 4)
    }
    if (this.shot?.clip.name === 'eat' && this.shot.time < 0.5) {
      // a halacska ívben röpül be a mancsai közé
      const i = bn.fish, u = this.shot.time / 0.5, h = this.m.bones[i].head, tr = this.pose.t
      const to: Vec3 = [0.02, 1.2, 0.86], fr: Vec3 = [1.5, 2.1, 1.1]
      for (let j = 0; j < 3; j++) tr[i * 3 + j] = lerp(fr[j], to[j], u) - h[j] + (j === 1 ? Math.sin(u * Math.PI) * 0.5 : 0)
      sc[i] = 1.35
      this.pose.q.set(qAxis(0, 0, 1, (1 - u) * 5), i * 4)
    }
    this.move('fish', this.x, 0, 0)
    place('yarn', this.toyPos, this.toyRot, this.toy === 'yarn' ? this.toyShow : 0)
    const fv = this.feather.v
    place('feather', this.feather.p, qMul(qAxis(0, 0, 1, clamp(-fv[0] * 0.05, -0.7, 0.7)), qAxis(1, 0, 0, clamp(fv[1] * 0.03, -0.4, 0.4))), this.toy === 'feather' ? this.toyShow : 0)

    // a kajás tál: a halom az adag szerint emelkedik, a doboz a kiöntő sarka körül dől
    this.foodShow = damp(this.foodShow, this.toy === 'food' ? 1 : 0, 11, dt)
    const f = this.feeder, fs = this.foodShow > 0.02 ? this.foodShow : 0
    place('bowl', f.bowl, ID, fs)
    place('kibble', [f.bowl[0], lerp(-0.035, 0.17, f.level) * fs, f.bowl[2]], ID, f.level > 0 ? fs * lerp(0.55, 1, Math.sqrt(f.level)) : 0)
    // a doboz a néző felé eltolva, a mutató sugara mentén: így sosem lóg bele a cicába
    const near = 1 - (1.55 - f.box[2]) / (this.r.eye[2] - f.box[2]), eye = this.r.eye
    place('foodbox', [lerp(eye[0], f.box[0], near), lerp(eye[1], f.box[1], near), lerp(eye[2], f.box[2], near)], qMul(qAxis(0, 0, 1, (118 * f.tilt - 5 + (f.pouring ? 5 * Math.sin(t * 23) : 0)) * DEG + f.sway), qAxis(0, 1, 0, 0.32 * (1 - f.tilt))), this.toy === 'food' ? this.toyShow : 0)

    for (const i of [0, 1]) {
      const [b, q] = this.lids.closed[i]
      this.shut[i] = smooth(0.7, 0.97, 1 - this.angle(this.pose.q, b * 4, q) / this.lidOpen[0])
      const [bv, qv] = this.lids.happy[4 + i]
      this.smile[i] = smooth(0.6, 0.95, 1 - this.angle(this.pose.q, bv * 4, qv) / this.lidOpen[1])
    }
    this.solve(dt)

    // --- a bunda tehetetlensége
    const hw = this.at(bn.head, [0, 2.3, 0])
    if (dt > 0) for (let i = 0; i < 3; i++) this.headVel[i] = damp(this.headVel[i], clamp((hw[i] - this.headPrev[i]) / dt, -6, 6), 14, dt)
    this.headPrev = hw

    // --- részecskék
    const clip = this.shot ? this.shot.clip.name : this.layers[this.layers.length - 1].clip.name
    this.ambient(dt, this.toy ? '' : clip)
    for (const p of this.parts) {
      p.life -= dt
      p.v[1] -= p.shape === 1 ? 0.9 * dt : 0
      for (let i = 0; i < 3; i++) p.p[i] += p.v[i] * dt
      if (p.shape !== 1) p.p[0] += Math.sin(t * 2.4 + p.drift) * 0.16 * dt
      p.rot += p.spin * dt
      const k = p.life / p.max
      p.col[3] = p.a * smooth(0, 0.35, k) * smooth(1, 0.88, k)
    }
    this.parts = this.parts.filter(p => p.life > 0)
    if (this.fx.ring) this.fx.ring = Math.max(0, this.fx.ring - dt * 0.8)
  }

  /** Van-e olyan mozgás, amihez érdemes sűrűbben rajzolni. */
  get lively() {
    return this.toy !== null || this.walker.busy || this.foodShow > 0.02 || this.hop !== null || this.bat !== null || this.shot !== null || this.pet > 0.05 || this.interest > 0.2 || this.time < this.waveUntil || this.layers.length > 1
  }

  get asleep() {
    return this.mood === 'sleep' && this.awakeUntil <= this.time && !this.toy
  }

  draw(shells: number) {
    const back: Sprite[] = []
    const front: Sprite[] = [...this.parts]
    const y = this.hop ? this.at(this.m.bone.root, [0, 0, 0])[1] : 0
    const k = 1 / (1 + y * 1.6)
    back.push({ p: [this.x, 0.012, lerp(0.22, 0.06, this.walker.up) + this.walker.z], size: 0.66 * (0.9 + 0.1 * k), col: this.light ? [0.10, 0.10, 0.28, 0.42 * k] : [0, 0.01, 0.04, 0.62 * k], shape: 4, rot: 0, flat: true, stretch: 1.75 })
    if (this.toy === 'yarn') {
      const q = 1 / (1 + this.toyPos[1])
      back.push({ p: [this.toyPos[0], 0.012, 1], size: 0.3, col: [0, 0.01, 0.05, 0.6 * q], shape: 4, rot: 0, flat: true, stretch: 1.3 })
      const r = this.rope
      for (let i = 1; i < r.length; i++) for (let j = 0; j < 4; j++) {
        const u = j / 4
        back.push({ p: [lerp(r[i - 1][0], r[i][0], u), lerp(r[i - 1][1], r[i][1], u), lerp(r[i - 1][2], r[i][2], u)], size: 0.022, col: [1, 0.36, 0.76, this.toyShow], shape: 7, rot: 0 })
      }
    }
    if (this.foodShow > 0.02) {
      const b = this.feeder.bowl
      back.push({ p: [b[0], 0.01, b[2] + 0.04], size: 0.6 * this.foodShow, col: [0, 0.01, 0.05, 0.6 * this.foodShow], shape: 4, rot: 0, flat: true, stretch: 1.35 })
      this.feeder.sprites(back, front, this.foodShow)
    }
    const v = this.headVel
    this.r.draw({
      bones: this.skin, shells, back, front,
      pet: [this.petPos[0], this.petPos[1], this.petPos[2], 0.34],
      petV: [this.petDir[0] * 0.8, this.petDir[1] * 0.8, 0, this.petPush],
      sway: [clamp(-v[0] * 0.13, -0.6, 0.6) + 0.05 * Math.sin(this.time * 1.3), clamp(-v[1] * 0.13, -0.6, 0.6) - 0.1, clamp(-v[2] * 0.13, -0.5, 0.5)],
      fluff: 1.22, shut: this.shut, smile: this.smile, pupil: clamp(this.pupil, 0.45, 1.5), glow: Math.max(this.fx.ring ?? 0, 0.35 + 0.2 * Math.sin(this.time * 2.2)), light: this.light, props: this.props.some(b => this.pose.s[b] > 0.01),
    })
  }
}

const ID: Quat = [0, 0, 0, 1]
const SCRATCH = new Float32Array(12)
