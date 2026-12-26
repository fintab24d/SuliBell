// A kajás tál: a táposdobozból hulló szemek, a tál telítettsége, és ami mellé potyog.
import { clamp, damp, rand, smooth, type Vec3 } from './math'
import type { Sprite } from './renderer'

/** A száraztáp színei – ugyanazok, mint a tálban lévő halmon a modellben. */
const KIBBLE: Vec3[] = [[0.79, 0.46, 0.18], [0.64, 0.33, 0.12], [0.89, 0.6, 0.29], [0.55, 0.27, 0.1], [0.85, 0.51, 0.22], [0.94, 0.71, 0.4]]
const R = 0.052
/** a tál belső és külső sugara, a perem magassága */
const IN = 0.45, OUT = 0.53, RIM = 0.284
/** ennyi szemtől van tele */
const FULL = 36
const MAX = 70
const LIE_S = 26

interface Piece { p: Vec3; v: Vec3; c: Vec3; rot: number; spin: number; age: number; rest: boolean; size: number; crumb: boolean }

export class Feeder {
  /** a tál közepe a talajon */
  readonly bowl: Vec3 = [-3.3, 0, 0.62]
  /** mennyire van tele: 0–1 */
  level = 0
  /** a doboz kiöntő sarka, a dőlése (0: áll, 1: önt) és a lengése */
  box: Vec3 = [0, 2.4, 0.62]
  tilt = 0
  sway = 0
  /** ennyi szem pottyant épp a cicára */
  bonks = 0
  private hand: Vec3 = [0, 2.4, 0.62]
  private pressed = false
  /** az első adagot magától kitölti, hogy lássák, hogyan megy */
  private auto = 0
  private due = 0
  private pieces: Piece[] = []

  start(left: number) {
    this.level = 0
    this.pieces = []
    this.pressed = false
    this.auto = 1.75
    this.tilt = this.sway = this.bonks = 0
    this.place(left)
    this.box = [this.hand[0] + 1.2, 2.5, this.bowl[2]]
  }

  /** A tál helye: a játéktér bal széléhez (left) igazodik. */
  place(left: number) {
    this.bowl[0] = Math.max(-3.3, left + 1)
    if (this.auto > 0) this.hand = [this.bowl[0] + 0.14, 1.75, this.bowl[2]]
  }

  move(p: Vec3) {
    if (this.auto > 0 && !this.pressed) return
    this.hand = [p[0], Math.max(0.55, p[1]), this.bowl[2]]
  }

  press(on: boolean) {
    this.pressed = on
    if (on) this.auto = 0
  }

  get pouring() {
    return this.pressed || (this.auto > 0.35 && this.auto < 1.35)
  }

  /** Van-e a földön szem az adott hely közelében; a legközelebbi érdekli. */
  nearest(x: number): Vec3 | null {
    let best: Piece | null = null
    for (const k of this.pieces) if (k.rest && !k.crumb && k.age > 0.5 && k.age < LIE_S - 3 && (!best || Math.abs(k.p[0] - x) < Math.abs(best.p[0] - x))) best = k
    return best && [...best.p]
  }

  /** Egy falat: a tálból, vagy a megadott hely körül a földről. Igaz, ha volt mit enni. */
  bite(at: Vec3 | null): boolean {
    if (at) {
      const n = this.pieces.length
      this.pieces = this.pieces.filter(k => k.crumb || !k.rest || Math.hypot(k.p[0] - at[0], k.p[2] - at[2]) > 0.42)
      return this.pieces.length < n
    }
    if (this.level <= 0) return false
    this.level = Math.max(0, this.level - 0.125)
    if (this.level < 0.03) this.level = 0
    return true
  }

  /** Morzsák a szája körül. */
  crumbs(p: Vec3, n: number) {
    for (let i = 0; i < n; i++) this.drop([p[0] + rand(-0.1, 0.1), p[1], p[2] + 0.12], [rand(-1.3, 1.3), rand(1.2, 2.4), rand(0.2, 0.9)], rand(0.018, 0.03), true)
  }

  private drop(p: Vec3, v: Vec3, size: number, crumb = false) {
    if (this.pieces.length >= MAX) this.pieces.splice(this.pieces.findIndex(k => k.rest), 1)
    this.pieces.push({ p, v, size, crumb, c: KIBBLE[(Math.random() * KIBBLE.length) | 0], rot: rand(0, 6.3), spin: rand(-9, 9), age: 0, rest: false })
  }

  /** balls: a cica feje és teste gömbökkel közelítve – ezekről lepattan a táp. */
  update(dt: number, balls: [Vec3, number][]) {
    if (this.auto > 0) {
      this.auto -= dt
      // az első adag után félrehúzódik a doboz, hogy a cica odaférjen
      if (this.auto < 0.3) this.hand = [this.bowl[0] - 1.15, 2.3, this.bowl[2]]
    }
    const x0 = this.box[0]
    for (let i = 0; i < 3; i++) this.box[i] = damp(this.box[i], this.hand[i], this.auto > 0 ? 9 : 26, dt)
    this.sway = damp(this.sway, clamp(((x0 - this.box[0]) / Math.max(dt, 0.004)) * 0.07, -0.5, 0.5), 9, dt)
    this.tilt = damp(this.tilt, this.pouring ? 1 : 0, this.pouring ? 13 : 9, dt)
    if (this.pouring && this.tilt > 0.72) {
      for (this.due += dt * 34; this.due > 1; this.due--) {
        const b = this.box
        this.drop([b[0] + rand(-0.1, 0.05), b[1] - 0.03, b[2] + rand(-0.09, 0.09)], [rand(-0.4, 0.08), rand(-0.9, -0.2), rand(-0.12, 0.12)], R * rand(0.88, 1.12))
      }
    }
    const steps = Math.max(1, Math.ceil(dt / 0.011))
    for (const k of this.pieces) {
      k.age += dt
      for (let i = 0; i < steps && !k.rest && k.age >= 0; i++) this.fly(k, dt / steps, balls)
    }
    this.pieces = this.pieces.filter(k => k.age >= 0 && k.age < (k.crumb ? 1.4 : LIE_S))
  }

  private fly(k: Piece, dt: number, balls: [Vec3, number][]) {
    const { p, v } = k
    v[1] -= 12 * dt
    const y0 = p[1]
    for (let i = 0; i < 3; i++) p[i] += v[i] * dt
    k.rot += k.spin * dt
    const bx = p[0] - this.bowl[0], bz = p[2] - this.bowl[2], r = Math.hypot(bx, bz) || 0.001
    if (!k.crumb) {
      if (r < IN) {
        const top = 0.07 + this.level * 0.25 * (1 - (0.45 * r * r) / (IN * IN))
        if (p[1] < top && y0 >= top - 0.12) {
          if (this.level < 1) {
            this.level = Math.min(1, this.level + 1 / FULL)
            k.age = -1
            return
          }
          // púpozott tálról legurul
          p[1] = top
          v[0] = (bx / r) * rand(0.6, 1.5)
          v[1] = rand(0.8, 1.6)
          v[2] = (bz / r) * rand(0.2, 0.7)
        }
      } else if (r < OUT && p[1] < RIM + R) {
        if (y0 >= RIM) {
          const s = Math.random() < 0.55 ? 1 : -1
          p[1] = RIM + R
          v[1] = Math.abs(v[1]) * 0.35
          v[0] = (bx / r) * s * rand(0.4, 1.1)
          v[2] = (bz / r) * s * rand(0.1, 0.5)
        } else {
          p[0] = this.bowl[0] + (bx / r) * OUT
          p[2] = this.bowl[2] + (bz / r) * OUT
          v[0] = (bx / r) * Math.abs(v[0]) * 0.5
          v[2] *= 0.5
        }
      }
      for (const [c, br] of balls) {
        const n: Vec3 = [p[0] - c[0], p[1] - c[1], p[2] - c[2]], l = Math.hypot(...n) || 1
        if (l >= br) continue
        const vn = (v[0] * n[0] + v[1] * n[1] + v[2] * n[2]) / l
        for (let i = 0; i < 3; i++) {
          p[i] = c[i] + (n[i] / l) * br
          if (vn < 0) v[i] -= 1.35 * vn * (n[i] / l)
        }
        if (vn < -1.5) this.bonks++
      }
    }
    const floor = k.size * 0.8
    if (p[1] < floor) {
      p[1] = floor
      if (v[1] < -0.9) {
        v[1] *= -0.36
        v[0] = v[0] * 0.7 + rand(-0.35, 0.35)
        v[2] = v[2] * 0.6 + rand(-0.2, 0.2)
      } else {
        v[1] = 0
        const f = Math.exp(-7 * dt)
        v[0] *= f
        v[2] *= f
        k.spin *= f
        if (Math.hypot(v[0], v[2]) < 0.05) k.rest = true
      }
      p[2] = clamp(p[2], 0.3, 1.1)
    }
  }

  sprites(back: Sprite[], front: Sprite[], show: number) {
    for (const k of this.pieces) {
      const a = show * (k.crumb ? smooth(1.4, 0.9, k.age) : smooth(LIE_S, LIE_S - 1.5, k.age))
      if (k.p[1] < 0.5 && !k.crumb) back.push({ p: [k.p[0], 0.011, k.p[2]], size: k.size * 1.7, col: [0, 0.01, 0.05, 0.5 * a * (1 - k.p[1])], shape: 4, rot: 0, flat: true, stretch: 1.2 })
      front.push({ p: k.p, size: k.size, col: [k.c[0], k.c[1], k.c[2], a], shape: 8, rot: k.rot })
    }
  }
}
