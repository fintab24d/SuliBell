// 🌀 Neon Kitérő játéklogika (nincs DOM): az egérrel / ujjal irányított pöttynek a pálya széleiről beúszó
// neon gömböket kell kerülgetnie. A pontszám a túlélt idő, a pálya pedig fokozatosan zsúfoltabb és gyorsabb lesz.
// Node tesztekből (scripts/check-engine.ts) és böngészőből egyaránt futtatható, ezért nem importál semmit.

export const DODGE_W = 600
export const DODGE_H = 450
/** A játékos pöttyének látható sugara. */
export const DODGE_PLAYER_R = 8
/** A pötty ütközési sugara: kicsit kisebb a láthatónál, hogy a hajszálpontos kitérés is beleférjen. */
export const DODGE_PLAYER_HIT_R = 6
export const DODGE_ORB_R = 10
/** Ennyi másodpercig sérthetetlen a pötty a kör indításakor (és a bemutatóban újraéledéskor). */
export const DODGE_START_SHIELD = 0.7

/** Ennyi másodperc alatt nő a gömbök száma a kezdőértékről a nehézségi szint "maximumára". */
export const DODGE_RAMP_ORBS_SEC = 60
/** Hosszabbítás: a felpörgés után ennyi másodpercenként érkezik még +1 gömb… */
export const DODGE_OVERTIME_ORB_SEC = 12
/** …legfeljebb ennyi extra gömbig, így a legjobbak köre sem tart a végtelenségig. */
export const DODGE_OVERTIME_MAX_EXTRA = 14
/** Ennyi másodperc alatt gyorsulnak fel az újonnan érkező gömbök az első ráadás-sebességre… */
export const DODGE_RAMP_SPEED_SEC = 120
/** …ami +40%… */
export const DODGE_RAMP_SPEED_MAX = 0.4
/** …majd a következő 120 mp alatt még legfeljebb ennyivel (+20%) gyorsulnak. */
export const DODGE_OVERTIME_SPEED_MAX = 0.2

export type DodgeDiff = 'easy' | 'normal' | 'hard' | 'extreme'

export interface DodgeDiffCfg {
  id: DodgeDiff
  label: string
  /** Gömbök száma a kör elején. */
  startOrbs: number
  /** Gömbök maximális száma a felpörgés végén. */
  maxOrbs: number
  /** A gömbök alapsebessége (pályaegység / mp). */
  speed: number
  tag: string
}

export const DODGE_DIFFS: ReadonlyArray<DodgeDiffCfg> = [
  { id: 'easy', label: 'Könnyű', startOrbs: 9, maxOrbs: 17, speed: 120, tag: '0.8×' },
  { id: 'normal', label: 'Normál', startOrbs: 12, maxOrbs: 22, speed: 155, tag: '1×' },
  { id: 'hard', label: 'Nehéz', startOrbs: 15, maxOrbs: 26, speed: 190, tag: '1.4×' },
  { id: 'extreme', label: 'Extrém', startOrbs: 18, maxOrbs: 30, speed: 230, tag: '1.8×' },
]

export function getDodgeDiffCfg(diff: DodgeDiff): DodgeDiffCfg {
  return DODGE_DIFFS.find(d => d.id === diff) ?? DODGE_DIFFS[1]
}

export interface DodgeOrb {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  /** Színárnyalat-index a kirajzoláshoz (0..2). */
  tone: number
}

export interface DodgeState {
  diff: DodgeDiff
  orbs: DodgeOrb[]
  /** A pötty helyzete pályaegységben. */
  px: number
  py: number
  /** Éles kör fut-e (különben bemutató / vége képernyő). */
  running: boolean
  dead: boolean
  /** Az éles körben eltelt idő (mp). */
  t: number
  /** Hátralévő sérthetetlenségi idő (mp). */
  shield: number
  /** Várakozás a következő új gömb beengedéséig (felpörgéskor). */
  spawnCd: number
  /** Annak a gömbnek az indexe, amelyik eltalálta a pöttyöt (-1, ha nincs). */
  hitOrb: number
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)

/** A pötty a pályán belül marad (a széle sem lóghat ki). */
export function clampDodgePoint(x: number, y: number): { x: number; y: number } {
  return {
    x: clamp(Number.isFinite(x) ? x : DODGE_W / 2, DODGE_PLAYER_R, DODGE_W - DODGE_PLAYER_R),
    y: clamp(Number.isFinite(y) ? y : DODGE_H / 2, DODGE_PLAYER_R, DODGE_H - DODGE_PLAYER_R),
  }
}

/**
 * Az adott időpontban elvárt gömbszám: az első percben lineárisan nő a kezdőértékről a "maximumra",
 * utána hosszabbításként még lassan tovább (DODGE_OVERTIME_ORB_SEC-enként +1, legfeljebb +DODGE_OVERTIME_MAX_EXTRA).
 */
export function dodgeTargetOrbs(diff: DodgeDiff, t: number): number {
  const cfg = getDodgeDiffCfg(diff)
  const time = Number.isFinite(t) ? Math.max(0, t) : 0
  const k = clamp(time / DODGE_RAMP_ORBS_SEC, 0, 1)
  const base = cfg.startOrbs + Math.floor((cfg.maxOrbs - cfg.startOrbs) * k)
  const extra = Math.min(DODGE_OVERTIME_MAX_EXTRA, Math.floor(Math.max(0, time - DODGE_RAMP_ORBS_SEC) / DODGE_OVERTIME_ORB_SEC))
  return base + extra
}

/** Az újonnan érkező gömbök sebessége az adott időpontban (2 perc alatt +40%, további 2 perc alatt még +20%). */
export function dodgeOrbSpeed(diff: DodgeDiff, t: number): number {
  const cfg = getDodgeDiffCfg(diff)
  const time = Number.isFinite(t) ? Math.max(0, t) : 0
  const first = DODGE_RAMP_SPEED_MAX * clamp(time / DODGE_RAMP_SPEED_SEC, 0, 1)
  const over = DODGE_OVERTIME_SPEED_MAX * clamp((time - DODGE_RAMP_SPEED_SEC) / DODGE_RAMP_SPEED_SEC, 0, 1)
  return cfg.speed * (1 + first + over)
}

/**
 * Új gömb a pálya valamelyik széle mögött, a pálya belseje felé célozva.
 * `stagger`: legfeljebb ennyivel kerülhet messzebb a széltől, így a gömbök nem egyszerre érkeznek.
 */
export function spawnDodgeOrb(rnd: () => number, speed: number, stagger = 0): DodgeOrb {
  const r = DODGE_ORB_R
  const off = r + 2 + Math.max(0, stagger) * rnd()
  let t = rnd() * 2 * (DODGE_W + DODGE_H)
  let x: number
  let y: number
  if (t < DODGE_W) {
    x = t
    y = -off
  } else if ((t -= DODGE_W) < DODGE_H) {
    x = DODGE_W + off
    y = t
  } else if ((t -= DODGE_H) < DODGE_W) {
    x = DODGE_W - t
    y = DODGE_H + off
  } else {
    t -= DODGE_W
    x = -off
    y = DODGE_H - t
  }
  // Célpont a pálya belső részén, így minden gömb át is szeli a pályát
  const m = 70
  const tx = m + rnd() * (DODGE_W - 2 * m)
  const ty = m + rnd() * (DODGE_H - 2 * m)
  const dx = tx - x
  const dy = ty - y
  const len = Math.hypot(dx, dy) || 1
  const sp = speed * (0.82 + rnd() * 0.36)
  return { x, y, vx: (dx / len) * sp, vy: (dy / len) * sp, r, tone: Math.floor(rnd() * 3) % 3 }
}

/** Kívül van-e már a gömb a pályán úgy, hogy közben távolodik is tőle (vagyis átszelte a pályát). */
export function isDodgeOrbGone(o: DodgeOrb): boolean {
  const margin = o.r + 4
  const outside = o.x < -margin || o.x > DODGE_W + margin || o.y < -margin || o.y > DODGE_H + margin
  if (!outside) return false
  const toCx = DODGE_W / 2 - o.x
  const toCy = DODGE_H / 2 - o.y
  return o.vx * toCx + o.vy * toCy < 0
}

/** Bemutató-állapot (még nem fut éles kör): a gömbök már úsznak, a pötty a pálya közepén vár. */
export function newDodge(diff: DodgeDiff = 'normal', rnd: () => number = Math.random): DodgeState {
  const cfg = getDodgeDiffCfg(diff)
  const orbs: DodgeOrb[] = []
  for (let i = 0; i < cfg.startOrbs; i++) {
    const o = spawnDodgeOrb(rnd, cfg.speed)
    // Szétszórjuk a pályán, hogy a bemutató azonnal "élő" legyen
    const adv = 0.6 + rnd() * 2.4
    o.x += o.vx * adv
    o.y += o.vy * adv
    orbs.push(o)
  }
  return {
    diff,
    orbs,
    px: DODGE_W / 2,
    py: DODGE_H / 2,
    running: false,
    dead: false,
    t: 0,
    shield: DODGE_START_SHIELD,
    spawnCd: 0,
    hitOrb: -1,
  }
}

/**
 * Éles kör indítása a megadott pontból: a pálya kiürül, és a kezdő gömbök
 * a szélek mögül, eltérő távolságból indulva "hullámként" érkeznek be.
 */
export function startDodgeRun(g: DodgeState, x: number, y: number, rnd: () => number = Math.random) {
  const cfg = getDodgeDiffCfg(g.diff)
  const p = clampDodgePoint(x, y)
  g.px = p.x
  g.py = p.y
  g.running = true
  g.dead = false
  g.t = 0
  g.shield = DODGE_START_SHIELD
  g.spawnCd = 0
  g.hitOrb = -1
  g.orbs = []
  for (let i = 0; i < cfg.startOrbs; i++) {
    g.orbs.push(spawnDodgeOrb(rnd, cfg.speed, cfg.speed * 1.2))
  }
}

/** Ütközik-e a pötty valamelyik gömbbel; a találat indexét adja vissza (-1, ha nincs). */
export function findDodgeHit(g: DodgeState): number {
  for (let i = 0; i < g.orbs.length; i++) {
    const o = g.orbs[i]
    const dx = o.x - g.px
    const dy = o.y - g.py
    const rr = o.r + DODGE_PLAYER_HIT_R
    if (dx * dx + dy * dy < rr * rr) return i
  }
  return -1
}

/**
 * Egy szimulációs lépés. A pötty helyzetét (px, py) a hívó állítja be a bemenet alapján;
 * ez a függvény mozgatja a gömböket, pótolja a kirepülőket, kezeli a felpörgést és az ütközést.
 * A nagy időlépéseket (pl. háttérbe tett fül után) kisebb allépésekre bontja, hogy semmi ne ugorjon át semmin.
 */
export function stepDodge(g: DodgeState, dt: number, rnd: () => number = Math.random) {
  if (!Number.isFinite(dt) || dt <= 0) return
  const total = Math.min(dt, 0.1)
  const n = Math.max(1, Math.ceil(total / (1 / 120)))
  const h = total / n
  for (let s = 0; s < n; s++) {
    // Kör közben (és a vége után is) a már elért felpörgés szerint, bemutatóban alapszinten úsznak a gömbök
    const timeNow = g.running ? g.t : 0
    const target = g.running ? dodgeTargetOrbs(g.diff, timeNow) : getDodgeDiffCfg(g.diff).startOrbs
    const speed = dodgeOrbSpeed(g.diff, timeNow)

    for (let i = 0; i < g.orbs.length; i++) {
      const o = g.orbs[i]
      o.x += o.vx * h
      o.y += o.vy * h
      if (isDodgeOrbGone(o)) {
        if (g.orbs.length > target) {
          g.orbs.splice(i, 1)
          i--
        } else {
          g.orbs[i] = spawnDodgeOrb(rnd, speed)
        }
      }
    }

    // Felpörgés: új gömbök beengedése kis időközönként, hogy ne egyszerre zúduljanak be
    g.spawnCd = Math.max(0, g.spawnCd - h)
    if (g.orbs.length < target && g.spawnCd <= 0) {
      g.orbs.push(spawnDodgeOrb(rnd, speed))
      g.spawnCd = 0.35
    }

    if (g.dead) continue
    if (g.running) g.t += h
    g.shield = Math.max(0, g.shield - h)
    if (g.shield <= 0) {
      const hit = findDodgeHit(g)
      if (hit >= 0) {
        g.dead = true
        g.hitOrb = hit
        // A találat pillanatában megállunk, így a hitOrb index ebben a képkockában biztosan érvényes marad
        break
      }
    }
  }
}

/**
 * Gépi játékos a bemutatóhoz: taszító erőtér a közeli (és a hamarosan közel kerülő) gömbök elől,
 * enyhe vonzással a pálya közepe felé, korlátozott sebességgel. Szándékosan nem tökéletes.
 */
export function steerDodgeBot(g: DodgeState, dt: number) {
  if (g.dead || !Number.isFinite(dt) || dt <= 0) return
  const R = 105
  let fx = (DODGE_W / 2 - g.px) * 0.0035
  let fy = (DODGE_H / 2 - g.py) * 0.0035
  for (const o of g.orbs) {
    for (const la of [0, 0.16, 0.32]) {
      const dx = g.px - (o.x + o.vx * la)
      const dy = g.py - (o.y + o.vy * la)
      const d2 = dx * dx + dy * dy
      if (d2 >= R * R || d2 < 1e-6) continue
      const d = Math.sqrt(d2)
      const w = (R - d) / R
      const k = (w * w * 2.6) / (1 + la * 2)
      fx += (dx / d) * k
      fy += (dy / d) * k
    }
  }
  const wall = 46
  if (g.px < wall) fx += ((wall - g.px) / wall) * 1.4
  if (g.px > DODGE_W - wall) fx -= ((g.px - (DODGE_W - wall)) / wall) * 1.4
  if (g.py < wall) fy += ((wall - g.py) / wall) * 1.4
  if (g.py > DODGE_H - wall) fy -= ((g.py - (DODGE_H - wall)) / wall) * 1.4
  const len = Math.hypot(fx, fy)
  if (len < 1e-4) return
  const v = Math.min(320, len * 420)
  const p = clampDodgePoint(g.px + (fx / len) * v * dt, g.py + (fy / len) * v * dt)
  g.px = p.x
  g.py = p.y
}
