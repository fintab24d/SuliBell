import { memo, useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as PE } from 'react'
import { IconMaximize, IconMinimize, IconX } from './components/Icons'
import { ACCOUNT_SYNC_EVENT, recordBestScore } from './lib/accountSync'
import { useAnimatedGameFocus, useBetaFeature } from './lib/gameFocus'
import { computeSleepDelayMs, isPotatoActive, POTATO_MAX_FPS, resolveCanvasDpr, shouldRenderFrame } from './lib/perfFrame'
import { fxSound, type FxSoundKind } from './lib/sound'
import { getWeekendGameMeta, type WeekendGameId } from './lib/weekendGames'
import { focusPlayerProfile, usePlayerProfile } from './lib/usePlayerProfile'

const W = 440
const H = 280

interface ArcadeInput {
  left: boolean
  right: boolean
  up: boolean
  down: boolean
  flapQueued: boolean
  pointerX: number | null
}

interface ArcadeState {
  score: number
  lives: number
  dead: boolean
  soundEvents: FxSoundKind[]
}

interface GameDriver {
  reset: () => void
  step: (dt: number, input: ArcadeInput, isDemo: boolean) => ArcadeState
  draw: (ctx: CanvasRenderingContext2D) => void
}

function drawRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rad, y)
  ctx.arcTo(x + w, y, x + w, y + h, rad)
  ctx.arcTo(x + w, y + h, x, y + h, rad)
  ctx.arcTo(x, y + h, x, y, rad)
  ctx.arcTo(x, y, x + w, y, rad)
  ctx.closePath()
}

export type ArcadeDiff = 'easy' | 'normal' | 'hard' | 'extreme'

export interface ArcadeDiffCfg {
  id: ArcadeDiff
  label: string
  speedMult: number
  scoreMult: number
  gapMult: number
  extraLife: number
  tag: string
}

export const ARCADE_DIFFS: ReadonlyArray<ArcadeDiffCfg> = [
  { id: 'easy', label: 'Könnyű', speedMult: 0.82, scoreMult: 0.8, gapMult: 1.16, extraLife: 1, tag: '0.8×' },
  { id: 'normal', label: 'Normál', speedMult: 1, scoreMult: 1, gapMult: 1, extraLife: 0, tag: '1×' },
  { id: 'hard', label: 'Nehéz', speedMult: 1.22, scoreMult: 1.4, gapMult: 0.87, extraLife: -1, tag: '1.4×' },
  { id: 'extreme', label: 'Extrém', speedMult: 1.45, scoreMult: 1.8, gapMult: 0.76, extraLife: -1, tag: '1.8×' },
]

const ARCADE_DIFF_KEY = 'weekend-arcade-diff'
function loadArcadeDiff(): ArcadeDiff {
  try {
    const v = localStorage.getItem(ARCADE_DIFF_KEY)
    if (v === 'easy' || v === 'normal' || v === 'hard' || v === 'extreme') return v
  } catch { /* ignore */ }
  return 'normal'
}
function getArcadeDiffCfg(diff: ArcadeDiff): ArcadeDiffCfg {
  return ARCADE_DIFFS.find(d => d.id === diff) ?? ARCADE_DIFFS[1]
}

/* ==================== 1. SULIDÍNÓ (Chrome Dínó stílus) ==================== */
function createDinoDriver(cfg: ArcadeDiffCfg): GameDriver {
  const GROUND = 236
  const DINO_X = 62
  interface Obs { x: number; y: number; w: number; h: number; kind: 'cactus' | 'books' | 'plane' | 'ptero'; wing: number }
  interface Bell { x: number; y: number; taken: boolean; bob: number }
  interface Star { x: number; y: number; r: number }
  const baseSpeed = Math.round(215 * cfg.speedMult)
  const maxSpeed = Math.round(440 * cfg.speedMult)
  let y = GROUND
  let vy = 0
  let onGround = true
  let ducking = false
  let speed = baseSpeed
  let dist = 0
  let bonus = 0
  let legPhase = 0
  let spawnTimer = 0.7
  let bellTimer = 2.6
  let obs: Obs[] = []
  let bells: Bell[] = []
  let stars: Star[] = []
  let dead = false
  let nightAlpha = 0

  const initStars = () => {
    stars = Array.from({ length: 24 }, (_, i) => ({
      x: ((i * 67 + 19) % (W - 20)) + 10,
      y: ((i * 43 + 13) % 130) + 14,
      r: (i % 3 === 0 ? 1.8 : 1.1),
    }))
  }

  const reset = () => {
    y = GROUND
    vy = 0
    onGround = true
    ducking = false
    speed = baseSpeed
    dist = 0
    bonus = 0
    legPhase = 0
    spawnTimer = 0.75
    bellTimer = 2.4
    obs = []
    bells = []
    dead = false
    nightAlpha = 0
    initStars()
  }
  reset()

  const calcScore = () => Math.round((Math.floor(dist) + bonus) * cfg.scoreMult)

  const step = (dt: number, input: ArcadeInput, isDemo: boolean): ArcadeState => {
    const soundEvents: FxSoundKind[] = []
    if (dead) return { score: calcScore(), lives: 0, dead: true, soundEvents }

    let wantJump = input.up || input.flapQueued
    let wantDuck = input.down

    if (isDemo) {
      wantJump = false
      wantDuck = false
      const ahead = obs.find(o => o.x + o.w > DINO_X - 4)
      if (ahead) {
        const gap = ahead.x - (DINO_X + 28)
        if (ahead.kind === 'plane' || ahead.kind === 'ptero') {
          if (ahead.y + ahead.h > GROUND - 38 && ahead.y + ahead.h < GROUND - 20) {
            if (gap < 95) wantDuck = true
          } else if (gap < 80 && onGround && ahead.y + ahead.h >= GROUND - 20) {
            wantJump = true
          }
        } else if (gap < Math.max(76, speed * 0.34) && onGround) {
          wantJump = true
        }
      }
      const lowBell = bells.find(b => !b.taken && b.x > DINO_X && b.x - DINO_X < 75 && b.y < GROUND - 45)
      if (lowBell && onGround && !wantDuck) wantJump = true
    }

    ducking = wantDuck && !wantJump
    if (wantJump && onGround) {
      vy = -515
      onGround = false
      ducking = false
      soundEvents.push('pop')
    }

    const grav = ducking && !onGround ? 2550 : 1480
    vy += grav * dt
    y += vy * dt
    if (y >= GROUND) {
      y = GROUND
      vy = 0
      onGround = true
    }

    speed = Math.min(maxSpeed, speed + dt * 5.2 * cfg.speedMult)
    dist += (speed * dt) / 14
    legPhase += dt * (speed / 28)

    const rawScore = Math.floor(dist) + bonus
    const isNight = Math.floor(rawScore / 250) % 2 === 1
    nightAlpha += ((isNight ? 1 : 0) - nightAlpha) * Math.min(1, dt * 3)

    spawnTimer -= dt
    if (spawnTimer <= 0) {
      const canFly = dist > 28 && Math.random() < 0.36
      if (canFly) {
        const high = Math.random() < 0.68
        const kind = Math.random() < 0.5 ? 'ptero' : 'plane'
        obs.push({
          x: W + 24,
          y: high ? GROUND - 46 : GROUND - 26,
          w: 30,
          h: 18,
          kind,
          wing: 0,
        })
      } else {
        const isBooks = Math.random() < 0.4
        const tall = Math.random() < 0.45
        obs.push({
          x: W + 24,
          y: GROUND - (tall ? 38 : 26),
          w: isBooks ? 24 : tall ? 20 : 18,
          h: tall ? 38 : 26,
          kind: isBooks ? 'books' : 'cactus',
          wing: 0,
        })
      }
      const minGap = Math.max(0.55, (1.48 - (speed - baseSpeed) / 360) / cfg.speedMult)
      spawnTimer = minGap + Math.random() * (0.55 / cfg.speedMult)
    }

    bellTimer -= dt
    if (bellTimer <= 0) {
      bells.push({ x: W + 20, y: GROUND - (Math.random() < 0.55 ? 64 : 26), taken: false, bob: Math.random() * 6 })
      bellTimer = 3.2 + Math.random() * 2.4
    }

    const hitW = ducking && onGround ? 34 : 24
    const hitH = ducking && onGround ? 20 : 34
    const hx = DINO_X + 4
    const hy = y - hitH + 3

    for (const o of obs) {
      o.x -= (o.kind === 'ptero' || o.kind === 'plane' ? speed * 1.1 : speed) * dt
      o.wing += dt * 12
      if (hx < o.x + o.w - 3 && hx + hitW - 4 > o.x + 3 && hy < o.y + o.h - 2 && hy + hitH > o.y + 3) {
        dead = true
        soundEvents.push('boom')
        break
      }
    }
    obs = obs.filter(o => o.x + o.w > -30)

    for (const b of bells) {
      b.x -= speed * dt
      b.bob += dt * 5
      if (!b.taken && Math.hypot((hx + hitW / 2) - b.x, (hy + hitH / 2) - b.y) < 20) {
        b.taken = true
        bonus += 25
        soundEvents.push('fanfare')
      }
    }
    bells = bells.filter(b => !b.taken && b.x > -20)

    return { score: calcScore(), lives: dead ? 0 : 1, dead, soundEvents }
  }

  const draw = (ctx: CanvasRenderingContext2D) => {
    const bg = ctx.createLinearGradient(0, 0, 0, H)
    bg.addColorStop(0, nightAlpha > 0.5 ? '#060919' : '#0b152a')
    bg.addColorStop(1, nightAlpha > 0.5 ? '#101533' : '#13283d')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, W, H)

    // Csillagok és hold éjszakai fázisban
    ctx.fillStyle = `rgba(226, 232, 240, ${0.22 + nightAlpha * 0.65})`
    for (const s of stars) {
      ctx.beginPath()
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2)
      ctx.fill()
    }
    if (nightAlpha > 0.1) {
      ctx.save()
      ctx.globalAlpha = nightAlpha
      ctx.fillStyle = '#fde68a'
      ctx.beginPath()
      ctx.arc(W - 54, 46, 14, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#090e24'
      ctx.beginPath()
      ctx.arc(W - 48, 43, 12, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }

    // Talaj neon vonal + görgő kavicsok
    ctx.strokeStyle = '#39ff7a'
    ctx.lineWidth = 2.5
    ctx.beginPath()
    ctx.moveTo(0, GROUND)
    ctx.lineTo(W, GROUND)
    ctx.stroke()
    ctx.fillStyle = 'rgba(92, 240, 255, 0.35)'
    const dashOffset = (dist * 14) % 44
    for (let gx = -dashOffset; gx < W + 44; gx += 44) {
      ctx.fillRect(gx, GROUND + 8, 16, 2)
      ctx.fillRect(gx + 24, GROUND + 14, 7, 2)
    }

    // Csengők
    for (const b of bells) {
      const by = b.y + Math.sin(b.bob) * 3
      ctx.fillStyle = 'rgba(255, 209, 102, 0.2)'
      ctx.beginPath()
      ctx.arc(b.x, by + 1, 13, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#ffd166'
      ctx.beginPath()
      ctx.arc(b.x, by, 7, Math.PI, 0)
      ctx.lineTo(b.x + 9, by + 5)
      ctx.lineTo(b.x - 9, by + 5)
      ctx.closePath()
      ctx.fill()
      ctx.beginPath()
      ctx.arc(b.x, by + 7, 2.3, 0, Math.PI * 2)
      ctx.fill()
    }

    // Akadályok
    for (const o of obs) {
      if (o.kind === 'cactus') {
        ctx.fillStyle = '#22c55e'
        drawRoundedRect(ctx, o.x + 5, o.y, o.w - 10, o.h, 4)
        ctx.fill()
        drawRoundedRect(ctx, o.x, o.y + 8, 6, 12, 3)
        ctx.fill()
        drawRoundedRect(ctx, o.x + o.w - 6, o.y + 5, 6, 12, 3)
        ctx.fill()
      } else if (o.kind === 'books') {
        const cols = ['#ef4444', '#3b82f6', '#eab308']
        const stepH = o.h / 3
        cols.forEach((c, idx) => {
          ctx.fillStyle = c
          drawRoundedRect(ctx, o.x + (idx % 2), o.y + idx * stepH, o.w - 2, stepH - 1.5, 2.5)
          ctx.fill()
        })
      } else if (o.kind === 'plane') {
        ctx.fillStyle = '#e2e8f0'
        ctx.beginPath()
        ctx.moveTo(o.x, o.y + 9)
        ctx.lineTo(o.x + o.w, o.y + 2)
        ctx.lineTo(o.x + o.w - 5, o.y + 16)
        ctx.closePath()
        ctx.fill()
      } else {
        const flapY = Math.sin(o.wing) * 6
        ctx.fillStyle = '#a855f7'
        ctx.beginPath()
        ctx.moveTo(o.x, o.y + 9)
        ctx.lineTo(o.x + 12, o.y + 5)
        ctx.lineTo(o.x + 28, o.y + 10)
        ctx.lineTo(o.x + 13, o.y + 14)
        ctx.closePath()
        ctx.fill()
        ctx.beginPath()
        ctx.moveTo(o.x + 10, o.y + 9)
        ctx.lineTo(o.x + 18, o.y + 9 + flapY)
        ctx.lineTo(o.x + 22, o.y + 9)
        ctx.fill()
      }
    }

    // Neon Dínó
    ctx.save()
    ctx.translate(DINO_X, y)
    ctx.fillStyle = '#39ff7a'
    if (ducking && onGround) {
      // Guggoló póz
      drawRoundedRect(ctx, 2, -20, 24, 14, 5)
      ctx.fill()
      drawRoundedRect(ctx, 22, -22, 16, 12, 4)
      ctx.fill()
      ctx.fillRect(-6, -16, 10, 6)
      ctx.fillStyle = '#06111e'
      ctx.fillRect(31, -19, 3, 3)
      ctx.fillStyle = '#39ff7a'
      const l1 = Math.sin(legPhase) > 0 ? 0 : 2
      ctx.fillRect(8, -6, 5, 6 - l1)
      ctx.fillRect(18, -6, 5, 4 + l1)
    } else {
      // Álló / futó póz
      drawRoundedRect(ctx, 4, -24, 16, 17, 5)
      ctx.fill()
      drawRoundedRect(ctx, 11, -36, 18, 13, 4)
      ctx.fill()
      // Farok
      ctx.beginPath()
      ctx.moveTo(4, -18)
      ctx.lineTo(-6, -24)
      ctx.lineTo(4, -10)
      ctx.closePath()
      ctx.fill()
      // Kis kéz + táska jellegű sáv
      ctx.fillRect(20, -18, 5, 3)
      ctx.fillStyle = '#5cf0ff'
      ctx.fillRect(5, -22, 4, 11)
      // Szem
      ctx.fillStyle = '#06111e'
      ctx.fillRect(22, -33, 3.2, 3.2)
      // Lábak
      ctx.fillStyle = '#39ff7a'
      const stride = onGround ? Math.sin(legPhase) * 3 : 0
      ctx.fillRect(7, -8, 4.5, 8 - Math.max(0, stride))
      ctx.fillRect(15, -8, 4.5, 8 - Math.max(0, -stride))
    }
    ctx.restore()
  }

  return { reset, step, draw }
}

/* ==================== 2. FLAPPY BELL ==================== */
function createFlappyDriver(cfg: ArcadeDiffCfg): GameDriver {
  interface Pipe { x: number; gapY: number; gapH: number; passed: boolean; starTaken: boolean; hasStar: boolean }
  const BX = 104
  let by = H * 0.45
  let bvy = 0
  let score = 0
  let pipes: Pipe[] = []
  let spawnTimer = 0.6
  let scroll = 0
  let dead = false
  let trail: { x: number; y: number; a: number }[] = []

  const reset = () => {
    by = H * 0.45
    bvy = 0
    score = 0
    pipes = []
    spawnTimer = 0.5
    scroll = 0
    dead = false
    trail = []
  }
  reset()

  const step = (dt: number, input: ArcadeInput, isDemo: boolean): ArcadeState => {
    const soundEvents: FxSoundKind[] = []
    if (dead) return { score, lives: 0, dead: true, soundEvents }

    let flap = input.flapQueued
    if (isDemo) {
      const next = pipes.find(p => p.x + 36 > BX - 12)
      const targetY = next ? next.gapY : H * 0.46
      flap = by > targetY + 8 && bvy > -40
    }

    if (flap) {
      bvy = -255
      soundEvents.push('pop')
    }

    const scrollSpd = 128 * cfg.speedMult
    bvy += 760 * dt
    by += bvy * dt
    scroll += scrollSpd * dt

    trail.push({ x: BX - 10, y: by, a: 0.75 })
    for (const t of trail) { t.x -= scrollSpd * dt; t.a -= dt * 2.2 }
    trail = trail.filter(t => t.a > 0)

    spawnTimer -= dt
    if (spawnTimer <= 0) {
      const gapH = Math.max(66, Math.round((98 - Math.min(20, score * 0.4)) * cfg.gapMult))
      const gapY = 62 + Math.random() * (H - 134)
      pipes.push({ x: W + 24, gapY, gapH, passed: false, starTaken: false, hasStar: Math.random() < 0.35 })
      spawnTimer = 1.48 / cfg.speedMult
    }

    for (const p of pipes) {
      p.x -= scrollSpd * dt
      if (!p.passed && p.x + 20 < BX) {
        p.passed = true
        score += Math.round(10 * cfg.scoreMult)
        soundEvents.push('pop')
      }
      if (p.hasStar && !p.starTaken && Math.hypot(BX - (p.x + 20), by - p.gapY) < 18) {
        p.starTaken = true
        score += Math.round(20 * cfg.scoreMult)
        soundEvents.push('fanfare')
      }
      const inX = BX + 10 > p.x && BX - 10 < p.x + 40
      const topLim = p.gapY - p.gapH / 2
      const botLim = p.gapY + p.gapH / 2
      if (inX && (by - 10 < topLim || by + 10 > botLim)) {
        dead = true
        soundEvents.push('boom')
      }
    }
    pipes = pipes.filter(p => p.x + 46 > -10)

    if (by < 12 || by > H - 20) {
      dead = true
      soundEvents.push('boom')
    }

    return { score, lives: dead ? 0 : 1, dead, soundEvents }
  }

  const draw = (ctx: CanvasRenderingContext2D) => {
    const bg = ctx.createLinearGradient(0, 0, 0, H)
    bg.addColorStop(0, '#100c24')
    bg.addColorStop(1, '#1d1642')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, W, H)

    // Csillogó háttér rács
    ctx.strokeStyle = 'rgba(255, 209, 102, 0.06)'
    ctx.lineWidth = 1
    const gx0 = -(scroll % 32)
    for (let gx = gx0; gx < W; gx += 32) {
      ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, H); ctx.stroke()
    }

    // Csövek / kapuk
    for (const p of pipes) {
      const topH = p.gapY - p.gapH / 2
      const botY = p.gapY + p.gapH / 2
      const botH = H - 14 - botY
      const g = ctx.createLinearGradient(p.x, 0, p.x + 40, 0)
      g.addColorStop(0, '#06b6d4')
      g.addColorStop(0.5, '#3b82f6')
      g.addColorStop(1, '#6366f1')
      ctx.fillStyle = g
      drawRoundedRect(ctx, p.x, -4, 40, topH + 4, 6)
      ctx.fill()
      drawRoundedRect(ctx, p.x - 3, topH - 12, 46, 12, 4)
      ctx.fill()

      drawRoundedRect(ctx, p.x, botY, 40, Math.max(0, botH), 6)
      ctx.fill()
      drawRoundedRect(ctx, p.x - 3, botY, 46, 12, 4)
      ctx.fill()

      if (p.hasStar && !p.starTaken) {
        ctx.fillStyle = 'rgba(255, 209, 102, 0.22)'
        ctx.beginPath()
        ctx.arc(p.x + 20, p.gapY, 11.5, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = '#ffd166'
        ctx.beginPath()
        ctx.arc(p.x + 20, p.gapY, 6.5, 0, Math.PI * 2)
        ctx.fill()
      }
    }

    // Nyomvonal
    for (const t of trail) {
      ctx.fillStyle = `rgba(255, 209, 102, ${t.a * 0.45})`
      ctx.beginPath()
      ctx.arc(t.x, t.y, 4, 0, Math.PI * 2)
      ctx.fill()
    }

    // Csengő játékos
    ctx.save()
    ctx.translate(BX, by)
    ctx.rotate(Math.max(-0.45, Math.min(0.55, bvy / 420)))
    ctx.fillStyle = 'rgba(255, 107, 157, 0.22)'
    ctx.beginPath()
    ctx.arc(0, 2, 16, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#ffd166'
    ctx.beginPath()
    ctx.arc(0, -2, 10, Math.PI, 0)
    ctx.lineTo(13, 8)
    ctx.lineTo(-13, 8)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = '#ff6b9d'
    ctx.beginPath()
    ctx.arc(0, 10.5, 3.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()

    // Talaj csík
    ctx.fillStyle = '#ff6b9d'
    ctx.fillRect(0, H - 14, W, 3)
  }

  return { reset, step, draw }
}

/* ==================== 3. NEON FALBONTÓ (Breakout) ==================== */
function createBreakoutDriver(cfg: ArcadeDiffCfg): GameDriver {
  interface Brick { x: number; y: number; w: number; h: number; hp: number; color: string }
  interface Ball { x: number; y: number; vx: number; vy: number }
  interface Drop { x: number; y: number; kind: 'wide' | 'multi' | 'star' }

  const COLORS = ['#ff5c8a', '#ffb347', '#ffd166', '#39ff7a', '#5cf0ff']
  const basePw = Math.round(76 * cfg.gapMult)
  const widePw = Math.round(108 * cfg.gapMult)
  const startLives = Math.max(2, 3 + cfg.extraLife)
  let px = W / 2
  let pw = basePw
  let wideTimer = 0
  let balls: Ball[] = []
  let bricks: Brick[] = []
  let drops: Drop[] = []
  let score = 0
  let lives = startLives
  let wave = 1
  let dead = false

  const buildBricks = () => {
    bricks = []
    const cols = 8
    const gap = 5
    const bw = (W - 36 - gap * (cols - 1)) / cols
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < cols; c++) {
        const tough =
          cfg.id === 'extreme'
            ? r <= 1 || (r === 2 && wave > 1)
            : cfg.id === 'hard'
              ? r === 0 || (r === 1 && wave > 1)
              : r === 0 && wave > 1
        bricks.push({
          x: 18 + c * (bw + gap),
          y: 26 + r * 18,
          w: bw,
          h: 13,
          hp: tough ? 2 : 1,
          color: COLORS[r % COLORS.length],
        })
      }
    }
  }

  const spawnBall = () => {
    const angle = (Math.random() - 0.5) * 0.9
    const spd = (220 + Math.min(80, wave * 15)) * cfg.speedMult
    balls = [{ x: px, y: H - 36, vx: Math.sin(angle) * spd, vy: -Math.cos(angle) * spd }]
  }

  const reset = () => {
    px = W / 2
    pw = basePw
    wideTimer = 0
    score = 0
    lives = startLives
    wave = 1
    dead = false
    drops = []
    buildBricks()
    spawnBall()
  }
  reset()

  const step = (dt: number, input: ArcadeInput, isDemo: boolean): ArcadeState => {
    const soundEvents: FxSoundKind[] = []
    if (dead) return { score, lives: 0, dead: true, soundEvents }

    if (wideTimer > 0) {
      wideTimer -= dt
      if (wideTimer <= 0) pw = basePw
    }

    if (isDemo) {
      const target = balls.reduce((best, b) => (b.y > best.y ? b : best), balls[0])
      if (target) {
        const dx = target.x - px
        px += Math.max(-310 * dt, Math.min(310 * dt, dx * 0.9))
      }
    } else if (input.pointerX !== null) {
      px = input.pointerX
    } else {
      if (input.left) px -= 320 * dt
      if (input.right) px += 320 * dt
    }
    px = Math.max(pw / 2 + 6, Math.min(W - pw / 2 - 6, px))

    const py = H - 22
    for (const b of balls) {
      b.x += b.vx * dt
      b.y += b.vy * dt
      if (b.x < 8) { b.x = 8; b.vx = Math.abs(b.vx) }
      if (b.x > W - 8) { b.x = W - 8; b.vx = -Math.abs(b.vx) }
      if (b.y < 8) { b.y = 8; b.vy = Math.abs(b.vy) }

      if (b.vy > 0 && b.y >= py - 6 && b.y <= py + 8 && Math.abs(b.x - px) <= pw / 2 + 6) {
        const hitPos = (b.x - px) / (pw / 2)
        const spd = Math.hypot(b.vx, b.vy)
        const ang = hitPos * 1.12
        b.vx = Math.sin(ang) * spd
        b.vy = -Math.cos(ang) * spd
        b.y = py - 6
        soundEvents.push('pop')
      }

      for (const br of bricks) {
        if (br.hp <= 0) continue
        if (b.x + 6 > br.x && b.x - 6 < br.x + br.w && b.y + 6 > br.y && b.y - 6 < br.y + br.h) {
          br.hp -= 1
          const overlapX = Math.min(b.x + 6 - br.x, br.x + br.w - (b.x - 6))
          const overlapY = Math.min(b.y + 6 - br.y, br.y + br.h - (b.y - 6))
          if (overlapX < overlapY) b.vx = -b.vx
          else b.vy = -b.vy
          score += Math.round(10 * cfg.scoreMult)
          soundEvents.push('pop')
          if (br.hp <= 0 && Math.random() < 0.18) {
            const roll = Math.random()
            drops.push({ x: br.x + br.w / 2, y: br.y + br.h, kind: roll < 0.35 ? 'wide' : roll < 0.7 ? 'multi' : 'star' })
          }
          break
        }
      }
    }

    bricks = bricks.filter(br => br.hp > 0)
    if (bricks.length === 0) {
      wave += 1
      score += Math.round(50 * cfg.scoreMult)
      soundEvents.push('fanfare')
      buildBricks()
      spawnBall()
    }

    balls = balls.filter(b => b.y < H + 12)
    if (balls.length === 0) {
      lives -= 1
      if (lives <= 0) {
        dead = true
        soundEvents.push('boom')
      } else {
        soundEvents.push('boom')
        spawnBall()
      }
    }

    for (const d of drops) {
      d.y += 125 * dt
      if (d.y >= py - 6 && d.y <= py + 10 && Math.abs(d.x - px) <= pw / 2 + 8) {
        if (d.kind === 'wide') { pw = widePw; wideTimer = 8 }
        else if (d.kind === 'multi' && balls.length < 4) {
          const b0 = balls[0]
          if (b0) balls.push({ x: b0.x, y: b0.y, vx: -b0.vx, vy: b0.vy })
        } else {
          score += Math.round(40 * cfg.scoreMult)
        }
        d.y = H + 50
        soundEvents.push('fanfare')
      }
    }
    drops = drops.filter(d => d.y < H + 20)

    return { score, lives, dead, soundEvents }
  }

  const draw = (ctx: CanvasRenderingContext2D) => {
    const bg = ctx.createLinearGradient(0, 0, 0, H)
    bg.addColorStop(0, '#071224')
    bg.addColorStop(1, '#120d2a')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, W, H)

    for (const br of bricks) {
      ctx.fillStyle = br.color
      drawRoundedRect(ctx, br.x, br.y, br.w, br.h, 4)
      ctx.fill()
      if (br.hp > 1) {
        ctx.strokeStyle = '#ffffff'
        ctx.lineWidth = 1.2
        ctx.stroke()
      }
    }

    for (const d of drops) {
      ctx.fillStyle = d.kind === 'wide' ? '#5cf0ff' : d.kind === 'multi' ? '#39ff7a' : '#ffd166'
      drawRoundedRect(ctx, d.x - 9, d.y - 6, 18, 12, 4)
      ctx.fill()
      ctx.fillStyle = '#07101f'
      ctx.font = 'bold 9px sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(d.kind === 'wide' ? 'W' : d.kind === 'multi' ? '+' : '★', d.x, d.y + 0.5)
    }

    // Ütő
    ctx.fillStyle = 'rgba(168, 85, 247, 0.28)'
    drawRoundedRect(ctx, px - pw / 2 - 2, H - 24, pw + 4, 14, 7)
    ctx.fill()
    ctx.fillStyle = '#5cf0ff'
    drawRoundedRect(ctx, px - pw / 2, H - 22, pw, 10, 5)
    ctx.fill()

    // Labdák
    ctx.fillStyle = 'rgba(92, 240, 255, 0.28)'
    for (const b of balls) {
      ctx.beginPath()
      ctx.arc(b.x, b.y, 9, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.fillStyle = '#ffffff'
    for (const b of balls) {
      ctx.beginPath()
      ctx.arc(b.x, b.y, 5.5, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  return { reset, step, draw }
}

/* ==================== 4. FELHŐ-UGRÓ (Doodle Jump stílus) ==================== */
function createJumperDriver(cfg: ArcadeDiffCfg): GameDriver {
  interface Plat { x: number; y: number; w: number; kind: 'normal' | 'move' | 'fragile' | 'spring'; dir: number; broken: boolean }
  const platW = Math.round(58 * cfg.gapMult)
  let px = W / 2
  let py = H - 50
  let pvy = -340
  let maxClimb = 0
  let plats: Plat[] = []
  let dead = false

  const makePlat = (y: number, forceNormal = false): Plat => {
    const roll = forceNormal ? 0 : Math.random()
    const normalCut = cfg.id === 'easy' ? 0.68 : cfg.id === 'hard' ? 0.44 : cfg.id === 'extreme' ? 0.32 : 0.58
    const moveCut = cfg.id === 'easy' ? 0.84 : cfg.id === 'hard' ? 0.72 : cfg.id === 'extreme' ? 0.64 : 0.78
    const fragCut = cfg.id === 'easy' ? 0.9 : cfg.id === 'hard' ? 0.91 : cfg.id === 'extreme' ? 0.92 : 0.91
    const kind: Plat['kind'] = roll < normalCut ? 'normal' : roll < moveCut ? 'move' : roll < fragCut ? 'fragile' : 'spring'
    return {
      x: 24 + Math.random() * Math.max(40, W - 46 - platW),
      y,
      w: platW,
      kind,
      dir: Math.random() < 0.5 ? -1 : 1,
      broken: false,
    }
  }

  const reset = () => {
    px = W / 2
    py = H - 48
    pvy = -360
    maxClimb = 0
    dead = false
    plats = [{ x: W / 2 - 42, y: H - 24, w: 84, kind: 'normal', dir: 1, broken: false }]
    for (let y = H - 62; y > -40; y -= 36) {
      plats.push(makePlat(y, y > H - 110))
    }
  }
  reset()

  const step = (dt: number, input: ArcadeInput, isDemo: boolean): ArcadeState => {
    const soundEvents: FxSoundKind[] = []
    if (dead) return { score: Math.floor(maxClimb * cfg.scoreMult), lives: 0, dead: true, soundEvents }

    if (isDemo) {
      const below = plats
        .filter(p => !p.broken && p.y > py + 4 && p.y < H - 10)
        .sort((a, b) => (a.kind === 'fragile' ? 1 : 0) - (b.kind === 'fragile' ? 1 : 0) || Math.abs(a.y - (py + 45)) - Math.abs(b.y - (py + 45)))
      const aim = below[0]
      if (aim) {
        const tx = aim.x + aim.w / 2
        const dx = tx - px
        px += Math.max(-240 * dt, Math.min(240 * dt, dx * 3.5 * dt * 10))
      }
    } else if (input.pointerX !== null) {
      px += (input.pointerX - px) * Math.min(1, dt * 14)
    } else {
      if (input.left) px -= 260 * dt
      if (input.right) px += 260 * dt
    }

    if (px < -10) px = W + 10
    if (px > W + 10) px = -10

    for (const p of plats) {
      if (p.kind === 'move') {
        p.x += p.dir * 68 * cfg.speedMult * dt
        if (p.x < 10) { p.x = 10; p.dir = 1 }
        if (p.x + p.w > W - 10) { p.x = W - 10 - p.w; p.dir = -1 }
      }
    }

    const prevY = py
    pvy += 760 * dt
    py += pvy * dt

    if (pvy > 0) {
      for (const p of plats) {
        if (p.broken) continue
        if (px + 10 >= p.x && px - 10 <= p.x + p.w && prevY + 12 <= p.y + 4 && py + 12 >= p.y) {
          if (p.kind === 'fragile') {
            p.broken = true
            pvy = -345
            soundEvents.push('pop')
          } else if (p.kind === 'spring') {
            pvy = -515
            soundEvents.push('fanfare')
          } else {
            pvy = -365
            soundEvents.push('pop')
          }
          break
        }
      }
    }

    if (py < H * 0.42) {
      const shift = H * 0.42 - py
      py = H * 0.42
      maxClimb += shift * 0.35
      for (const p of plats) p.y += shift
      while (plats.length > 0 && Math.min(...plats.map(p => p.y)) > 24) {
        const topY = Math.min(...plats.map(p => p.y))
        plats.push(makePlat(topY - (34 + Math.random() * 14)))
      }
      plats = plats.filter(p => p.y < H + 24 && !p.broken)
    }

    if (py > H + 26) {
      dead = true
      soundEvents.push('boom')
    }

    return { score: Math.floor(maxClimb * cfg.scoreMult), lives: dead ? 0 : 1, dead, soundEvents }
  }

  const draw = (ctx: CanvasRenderingContext2D) => {
    const bg = ctx.createLinearGradient(0, 0, 0, H)
    bg.addColorStop(0, '#0c102b')
    bg.addColorStop(1, '#182449')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, W, H)

    for (const p of plats) {
      if (p.broken) continue
      const col = p.kind === 'move' ? '#5cf0ff' : p.kind === 'fragile' ? '#fb923c' : p.kind === 'spring' ? '#39ff7a' : '#a78bfa'
      ctx.fillStyle = col
      drawRoundedRect(ctx, p.x, p.y, p.w, 8, 4)
      ctx.fill()
      if (p.kind === 'spring') {
        ctx.fillStyle = '#ffd166'
        drawRoundedRect(ctx, p.x + p.w / 2 - 7, p.y - 5, 14, 5, 2)
        ctx.fill()
      }
    }

    // Kis ugráló figura
    ctx.save()
    ctx.translate(px, py)
    ctx.fillStyle = 'rgba(57, 255, 122, 0.2)'
    drawRoundedRect(ctx, -14, -16, 28, 30, 12)
    ctx.fill()
    ctx.fillStyle = '#39ff7a'
    drawRoundedRect(ctx, -11, -13, 22, 24, 9)
    ctx.fill()
    ctx.fillStyle = '#071224'
    ctx.beginPath()
    ctx.arc(-4, -4, 2.3, 0, Math.PI * 2)
    ctx.arc(4, -4, 2.3, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#a78bfa'
    ctx.fillRect(-7, 10, 5, 4)
    ctx.fillRect(2, 10, 5, 4)
    ctx.restore()
  }

  return { reset, step, draw }
}

/* ==================== 5. NEON ŰRVÉDŐ (Invaders) ==================== */
function createInvadersDriver(cfg: ArcadeDiffCfg): GameDriver {
  interface Alien { x: number; y: number; row: number; alive: boolean }
  interface Shot { x: number; y: number; vy: number; enemy: boolean }
  const startLives = Math.max(2, 3 + cfg.extraLife)
  let sx = W / 2
  let aliens: Alien[] = []
  let dir = 1
  let stepSpeed = 28 * cfg.speedMult
  let shots: Shot[] = []
  let fireCd = 0.25
  let enemyCd = 0.9 / cfg.speedMult
  let ufo: { x: number; vx: number; active: boolean } = { x: -30, vx: 95, active: false }
  let ufoCd = 7
  let score = 0
  let lives = startLives
  let wave = 1
  let dead = false

  const buildWave = () => {
    aliens = []
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 8; c++) {
        aliens.push({ x: 56 + c * 42, y: 42 + r * 28, row: r, alive: true })
      }
    }
    dir = 1
    stepSpeed = (28 + (wave - 1) * 8) * cfg.speedMult
  }

  const reset = () => {
    sx = W / 2
    shots = []
    fireCd = 0.25
    enemyCd = 0.9 / cfg.speedMult
    ufo = { x: -30, vx: 95, active: false }
    ufoCd = 6
    score = 0
    lives = startLives
    wave = 1
    dead = false
    buildWave()
  }
  reset()

  const step = (dt: number, input: ArcadeInput, isDemo: boolean): ArcadeState => {
    const soundEvents: FxSoundKind[] = []
    if (dead) return { score, lives: 0, dead: true, soundEvents }

    if (isDemo) {
      const threat = shots.find(b => b.enemy && b.y > H - 110 && Math.abs(b.x - sx) < 22)
      if (threat) {
        const dodgeDir = threat.x >= sx ? -1 : 1
        sx += dodgeDir * 240 * dt
      } else {
        const alive = aliens.filter(a => a.alive).sort((a, b) => Math.abs(a.x - sx) - Math.abs(b.x - sx))
        const target = ufo.active ? ufo.x : alive[0]?.x ?? W / 2
        sx += Math.max(-220 * dt, Math.min(220 * dt, (target - sx) * 2.5))
      }
    } else if (input.pointerX !== null) {
      sx = input.pointerX
    } else {
      if (input.left) sx -= 255 * dt
      if (input.right) sx += 255 * dt
    }
    sx = Math.max(18, Math.min(W - 18, sx))

    // Automata játékos lövés
    fireCd -= dt
    if (fireCd <= 0) {
      shots.push({ x: sx, y: H - 30, vy: -360, enemy: false })
      fireCd = 0.32
      soundEvents.push('pop')
    }

    // Idegen formáció mozgás
    const aliveAliens = aliens.filter(a => a.alive)
    let hitEdge = false
    for (const a of aliveAliens) {
      a.x += dir * stepSpeed * dt
      if ((dir > 0 && a.x > W - 24) || (dir < 0 && a.x < 24)) hitEdge = true
    }
    if (hitEdge) {
      dir = -dir
      for (const a of aliveAliens) {
        a.y += 12
        if (a.y >= H - 40) {
          dead = true
          soundEvents.push('boom')
        }
      }
    }

    enemyCd -= dt
    if (enemyCd <= 0 && aliveAliens.length > 0) {
      const shooter = aliveAliens[Math.floor(Math.random() * aliveAliens.length)]
      shots.push({ x: shooter.x, y: shooter.y + 10, vy: (185 + wave * 12) * cfg.speedMult, enemy: true })
      enemyCd = Math.max(0.32, (1.05 - wave * 0.08) / cfg.speedMult)
    }

    if (!ufo.active) {
      ufoCd -= dt
      if (ufoCd <= 0) {
        const fromLeft = Math.random() < 0.5
        ufo = { x: fromLeft ? -20 : W + 20, vx: fromLeft ? 105 : -105, active: true }
        ufoCd = 9 + Math.random() * 5
      }
    } else {
      ufo.x += ufo.vx * dt
      if (ufo.x < -35 || ufo.x > W + 35) ufo.active = false
    }

    for (const b of shots) {
      b.y += b.vy * dt
      if (!b.enemy) {
        if (ufo.active && Math.abs(b.x - ufo.x) < 16 && b.y < 28) {
          ufo.active = false
          b.y = -50
          score += Math.round(60 * cfg.scoreMult)
          soundEvents.push('fanfare')
          continue
        }
        for (const a of aliveAliens) {
          if (a.alive && Math.abs(b.x - a.x) < 13 && Math.abs(b.y - a.y) < 10) {
            a.alive = false
            b.y = -50
            score += Math.round((3 - a.row) * 10 * cfg.scoreMult)
            stepSpeed += 1.6 * cfg.speedMult
            soundEvents.push('pop')
            break
          }
        }
      } else if (Math.abs(b.x - sx) < 14 && b.y >= H - 30 && b.y <= H - 10) {
        b.y = H + 50
        lives -= 1
        soundEvents.push('boom')
        if (lives <= 0) dead = true
      }
    }
    shots = shots.filter(b => b.y > -20 && b.y < H + 20)

    if (aliens.every(a => !a.alive)) {
      wave += 1
      score += Math.round(50 * cfg.scoreMult)
      soundEvents.push('fanfare')
      buildWave()
    }

    return { score, lives, dead, soundEvents }
  }

  const draw = (ctx: CanvasRenderingContext2D) => {
    const bg = ctx.createLinearGradient(0, 0, 0, H)
    bg.addColorStop(0, '#070919')
    bg.addColorStop(1, '#190c2b')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, W, H)

    if (ufo.active) {
      ctx.fillStyle = '#ffd166'
      drawRoundedRect(ctx, ufo.x - 14, 14, 28, 10, 5)
      ctx.fill()
      drawRoundedRect(ctx, ufo.x - 7, 9, 14, 6, 3)
      ctx.fill()
    }

    const rowCols = ['#ff5c8a', '#c084fc', '#5cf0ff']
    for (const a of aliens) {
      if (!a.alive) continue
      const c = rowCols[a.row % rowCols.length]
      ctx.fillStyle = c
      drawRoundedRect(ctx, a.x - 11, a.y - 7, 22, 13, 4)
      ctx.fill()
      ctx.fillStyle = '#070919'
      ctx.fillRect(a.x - 6, a.y - 3, 4, 4)
      ctx.fillRect(a.x + 2, a.y - 3, 4, 4)
    }

    for (const b of shots) {
      ctx.fillStyle = b.enemy ? '#ff5c5c' : '#39ff7a'
      ctx.fillRect(b.x - 2, b.y - 5, 4, 10)
    }

    // Játékos űrhajó
    ctx.fillStyle = 'rgba(92, 240, 255, 0.2)'
    ctx.beginPath()
    ctx.arc(sx, H - 19, 18, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#5cf0ff'
    ctx.beginPath()
    ctx.moveTo(sx, H - 30)
    ctx.lineTo(sx + 15, H - 14)
    ctx.lineTo(sx + 5, H - 14)
    ctx.lineTo(sx + 5, H - 10)
    ctx.lineTo(sx - 5, H - 10)
    ctx.lineTo(sx - 5, H - 14)
    ctx.lineTo(sx - 15, H - 14)
    ctx.closePath()
    ctx.fill()
  }

  return { reset, step, draw }
}

function createDriver(id: WeekendGameId, diff: ArcadeDiff = 'normal'): GameDriver {
  const cfg = getArcadeDiffCfg(diff)
  switch (id) {
    case 'dino': return createDinoDriver(cfg)
    case 'flappy': return createFlappyDriver(cfg)
    case 'breakout': return createBreakoutDriver(cfg)
    case 'jumper': return createJumperDriver(cfg)
    case 'invaders': return createInvadersDriver(cfg)
  }
}

/** Hétvégénként rotálódó minijáték-válogatás (SuliDínó, Flappy Bell, Falbontó, Felhő-ugró, Űrvédő). */
export default memo(function WeekendArcade({
  gameId,
  tv,
  schoolId,
  sound = false,
}: {
  gameId: WeekendGameId
  tv: boolean
  schoolId?: string
  sound?: boolean
}) {
  const meta = getWeekendGameMeta(gameId)
  const cv = useRef<HTMLCanvasElement>(null)
  const showGameDiffs = useBetaFeature('game-difficulties')
  const [diff, setDiff] = useState<ArcadeDiff>(loadArcadeDiff)
  const effDiff: ArcadeDiff = !tv && showGameDiffs ? diff : 'normal'
  const diffCfg = getArcadeDiffCfg(effDiff)
  const startLivesForMode = gameId === 'breakout' || gameId === 'invaders' ? Math.max(2, 3 + diffCfg.extraLife) : 1
  const driverRef = useRef<GameDriver>(createDriver(gameId, effDiff))
  const [mode, setMode] = useState<'demo' | 'play' | 'over'>('demo')
  const modeRef = useRef(mode)
  modeRef.current = mode
  const [hud, setHud] = useState({ score: 0, lives: startLivesForMode })

  const changeDiff = (d: ArcadeDiff) => {
    setDiff(d)
    try { localStorage.setItem(ARCADE_DIFF_KEY, d) } catch { /* ignore */ }
  }

  const bestKey = `weekend-best-${gameId}`
  const [best, setBest] = useState(() => {
    try { return +(localStorage.getItem(bestKey) ?? 0) } catch { return 0 }
  })
  useEffect(() => {
    const syncBest = () => {
      try { setBest(+(localStorage.getItem(`weekend-best-${gameId}`) ?? 0)) } catch { setBest(0) }
    }
    syncBest()
    window.addEventListener(ACCOUNT_SYNC_EVENT, syncBest)
    return () => window.removeEventListener(ACCOUNT_SYNC_EVENT, syncBest)
  }, [gameId])

  const inputRef = useRef<ArcadeInput>({
    left: false,
    right: false,
    up: false,
    down: false,
    flapQueued: false,
    pointerX: null,
  })
  const soundRef = useRef(sound)
  soundRef.current = sound
  const tvRef = useRef(tv)
  tvRef.current = tv

  const profile = usePlayerProfile(schoolId)
  const playerName = profile.valid ? profile.cleanName : ''
  const [nameErr, setNameErr] = useState('')

  useEffect(() => {
    if (profile.valid && nameErr) setNameErr('')
  }, [profile.valid, nameErr])

  const wakeLoopRef = useRef<() => void>(() => {})
  const {
    focusOpen,
    isCompactFocus,
    canToggleSize,
    toggleFocusSize,
    focusWrapClass,
    shellRef,
    focusShellStyle,
    onDragPointerDown,
    onHeadDoubleClick,
    openFocus,
    closeFocus,
  } = useAnimatedGameFocus(!tv, () => {
    if (modeRef.current === 'play') {
      driverRef.current.reset()
      setMode('demo')
      wakeLoopRef.current()
    }
  })
  const focusRef = useRef(focusOpen)
  focusRef.current = focusOpen

  const start = () => {
    if (!profile.valid) {
      setNameErr(profile.validationError || 'A játékhoz előbb add meg a neved a Játékosprofil kártyán!')
      focusPlayerProfile()
      return
    }
    setNameErr('')
    if (!tv && !focusRef.current) {
      if (modeRef.current === 'over') {
        driverRef.current.reset()
        setHud({ score: 0, lives: startLivesForMode })
        setMode('demo')
      }
      openFocus()
      return
    }
    driverRef.current.reset()
    inputRef.current.flapQueued = false
    inputRef.current.pointerX = null
    setHud({ score: 0, lives: startLivesForMode })
    setMode('play')
    wakeLoopRef.current()
  }

  useEffect(() => {
    driverRef.current = createDriver(gameId, effDiff)
    driverRef.current.reset()
    inputRef.current = { left: false, right: false, up: false, down: false, flapQueued: false, pointerX: null }
    setMode('demo')
    setHud({ score: 0, lives: startLivesForMode })

    const canvasEl = cv.current
    const ctx = canvasEl?.getContext('2d') ?? null
    let raf = 0
    let last = performance.now()
    let lastDraw = 0
    let wait = 0
    let cssW = canvasEl?.clientWidth || 440
    const ro = typeof ResizeObserver !== 'undefined' && canvasEl
      ? new ResizeObserver(() => { cssW = canvasEl.clientWidth || 440 })
      : null
    if (canvasEl) ro?.observe(canvasEl)
    // Képernyőn kívül a bemutató pihen (kör közben mindig fut)
    let visible = true, parked = false, nap = 0
    const wakeLoop = () => {
      if (document.hidden || raf || nap) return
      parked = false
      last = performance.now()
      lastDraw = 0
      raf = requestAnimationFrame(loop)
    }
    wakeLoopRef.current = wakeLoop
    const io = typeof IntersectionObserver !== 'undefined' && canvasEl ? new IntersectionObserver(en => {
      visible = en.some(x => x.isIntersecting)
      if (visible && parked && modeRef.current === 'demo') { parked = false; last = performance.now(); raf = requestAnimationFrame(loop) }
    }) : null
    if (canvasEl) io?.observe(canvasEl)
    const onVis = () => {
      if (document.hidden) {
        cancelAnimationFrame(raf); raf = 0
        window.clearTimeout(nap); nap = 0
        return
      }
      if (!parked && !raf && !nap) {
        last = performance.now()
        raf = requestAnimationFrame(loop)
      }
    }
    document.addEventListener('visibilitychange', onVis)

    const renderFrame = () => {
      const el = cv.current
      if (!el || !ctx) return
      const dpr = resolveCanvasDpr(isPotatoActive(), 1.35)
      const targetW = Math.round(cssW * dpr)
      const targetH = Math.round(cssW * (H / W) * dpr)
      if (el.width !== targetW || el.height !== targetH) {
        el.width = targetW
        el.height = targetH
      }
      ctx.save()
      ctx.setTransform(el.width / W, 0, 0, el.height / H, 0, 0)
      driverRef.current.draw(ctx)
      ctx.restore()
    }

    const loop = (now: number) => {
      raf = 0
      if (document.hidden) return
      const curMode = modeRef.current
      if (curMode === 'demo' && !visible) { parked = true; return }
      const potato = isPotatoActive()
      const maxFps = curMode === 'demo' ? (potato ? 20 : 24) : (potato ? POTATO_MAX_FPS : 0)
      if (maxFps > 0 && !shouldRenderFrame(now, lastDraw, maxFps)) {
        const delay = computeSleepDelayMs(now, lastDraw, maxFps)
        if (delay > 1) nap = window.setTimeout(() => { nap = 0; if (!document.hidden && !parked) raf = requestAnimationFrame(loop) }, delay)
        else raf = requestAnimationFrame(loop)
        return
      }
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      lastDraw = now

      const isDemo = curMode === 'demo'
      if (curMode === 'over') {
        renderFrame()
        parked = true
        return
      }

      if (maxFps > 0) {
        const delay = computeSleepDelayMs(now, lastDraw, maxFps)
        if (delay > 1) nap = window.setTimeout(() => { nap = 0; if (!document.hidden && !parked) raf = requestAnimationFrame(loop) }, delay)
        else raf = requestAnimationFrame(loop)
      } else {
        raf = requestAnimationFrame(loop)
      }

      const st = driverRef.current.step(dt, inputRef.current, isDemo)
      inputRef.current.flapQueued = false

      if (!isDemo && soundRef.current && !tvRef.current) {
        for (const snd of st.soundEvents) fxSound(snd)
      }

      if (isDemo) {
        if (st.dead) {
          wait += dt
          if (wait > 1.2) {
            wait = 0
            driverRef.current.reset()
          }
        }
      } else if (st.dead) {
        setMode('over')
        setBest(prev => Math.max(prev, st.score))
        recordBestScore(`weekend_${gameId}`, st.score)
      }

      if (!isDemo) {
        setHud(prev => (prev.score === st.score && prev.lives === st.lives ? prev : { score: st.score, lives: st.lives }))
      }
      renderFrame()
    }

    raf = requestAnimationFrame(loop)
    return () => { cancelAnimationFrame(raf); window.clearTimeout(nap); wakeLoopRef.current = () => {}; document.removeEventListener('visibilitychange', onVis); ro?.disconnect(); io?.disconnect() }
  }, [gameId, effDiff, startLivesForMode])

  useEffect(() => {
    if (tv) return
    const onKey = (e: KeyboardEvent, down: boolean) => {
      if (modeRef.current !== 'play') return
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
      if (k === 'ArrowLeft' || k === 'a') {
        inputRef.current.left = down
        inputRef.current.pointerX = null
        e.preventDefault()
      } else if (k === 'ArrowRight' || k === 'd') {
        inputRef.current.right = down
        inputRef.current.pointerX = null
        e.preventDefault()
      } else if (k === 'ArrowUp' || k === 'w' || k === ' ') {
        inputRef.current.up = down
        if (down && !e.repeat) inputRef.current.flapQueued = true
        e.preventDefault()
      } else if (k === 'ArrowDown' || k === 's') {
        inputRef.current.down = down
        e.preventDefault()
      }
    }
    const dn = (e: KeyboardEvent) => onKey(e, true)
    const up = (e: KeyboardEvent) => onKey(e, false)
    window.addEventListener('keydown', dn)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', dn)
      window.removeEventListener('keyup', up)
    }
  }, [tv])

  const onPointerMove = (e: PE<HTMLCanvasElement>) => {
    if (modeRef.current !== 'play' || tv) return
    const rect = e.currentTarget.getBoundingClientRect()
    inputRef.current.pointerX = ((e.clientX - rect.left) / rect.width) * W
  }

  const onPointerDown = (e: PE<HTMLCanvasElement>) => {
    if (tv) return
    if (modeRef.current !== 'play') {
      start()
      return
    }
    const rect = e.currentTarget.getBoundingClientRect()
    inputRef.current.pointerX = ((e.clientX - rect.left) / rect.width) * W
    inputRef.current.flapQueued = true
    inputRef.current.up = true
  }

  const onPointerUp = () => {
    inputRef.current.up = false
  }

  const showLives = gameId === 'breakout' || gameId === 'invaders'
  const inFocus = focusOpen

  return (
    <>
      {inFocus && <div className="game-focus-placeholder" aria-hidden="true" />}
      <div
        className={focusWrapClass}
        onClick={inFocus && !isCompactFocus && mode !== 'play' ? e => { if (e.target === e.currentTarget) closeFocus() } : undefined}
      >
        <div
          ref={inFocus ? shellRef : undefined}
          style={inFocus ? focusShellStyle : undefined}
          className={inFocus ? 'game-focus-shell' : 'game-focus-inline'}
        >
          {inFocus && (
            <div
              className="game-focus-head"
              onPointerDown={onDragPointerDown}
              onDoubleClick={onHeadDoubleClick}
              title={isCompactFocus ? 'Húzd a fejlécet az ablak mozgatásához' : undefined}
            >
              <div className="game-focus-title">
                <span>{meta.icon} {meta.title}</span>
                <small className="game-focus-pill">Fókusz mód • háttér-animációk szünetelve</small>
              </div>
              <div className="game-focus-actions">
                {canToggleSize && (
                  <button
                    type="button"
                    className="game-focus-size"
                    onClick={toggleFocusSize}
                    title={isCompactFocus ? 'Nagy, teljes képernyős fókusz nézet' : 'Kompakt, kis ablakos fókusz nézet'}
                  >
                    {isCompactFocus ? <><IconMaximize size={14} /> Nagy</> : <><IconMinimize size={14} /> Kicsi</>}
                  </button>
                )}
                <button type="button" className="game-focus-close" onClick={closeFocus}>
                  <IconX size={14} /> Kilépés
                </button>
              </div>
            </div>
          )}
          <div
            className="snake weekend-arcade"
            style={{ '--n-cyan': meta.accent, '--wk2': meta.accent2 } as CSSProperties}
          >
      <div className="snakehud">
        <span>{meta.icon} {meta.title}</span>
        {playerName && <span>Játékos: <b>{playerName}</b></span>}
        <span>{mode === 'demo' ? (tv ? 'Gépi játékos' : 'Bemutató') : 'Pont'}: <b>{hud.score}</b></span>
        {showLives && <span>{'❤️'.repeat(Math.max(0, hud.lives))}</span>}
        <span>Rekord: <b>{best}</b></span>
      </div>
      {!tv && showGameDiffs && (
        <div className="snakediff" role="group" aria-label="Nehézségi szint">
          <span>Nehézség:</span>
          {ARCADE_DIFFS.map(d => (
            <button
              key={d.id}
              type="button"
              className={diff === d.id ? 'on' : ''}
              onClick={() => changeDiff(d.id)}
              disabled={mode === 'play'}
              title={`Sebesség: ${d.speedMult}× • Pontszorzó: ${d.tag}`}
            >
              {d.label} ({d.tag})
            </button>
          ))}
        </div>
      )}
      <div className="snakescreen">
        <canvas
          ref={cv}
          onPointerMove={onPointerMove}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerLeave={onPointerUp}
          aria-label={meta.title}
        />
        {!tv && mode === 'play' && gameId === 'dino' && (
          <button
            type="button"
            className="weekend-duck-btn"
            onPointerDown={e => { e.stopPropagation(); inputRef.current.down = true }}
            onPointerUp={e => { e.stopPropagation(); inputRef.current.down = false }}
            onPointerLeave={() => { inputRef.current.down = false }}
            onPointerCancel={() => { inputRef.current.down = false }}
          >
            ⬇ Guggolás
          </button>
        )}
        {tv && (
          <div className="tvplay">
            📱 Játssz te is! Menj fel a <b>{location.host}</b> oldalra, vagy nyisd meg az alkalmazást.
          </div>
        )}
        {!tv && mode !== 'play' && (
          <div className="snakeover">
            {mode === 'over' && <b>Vége! {hud.score} pont</b>}
            {!profile.valid && (
              <div style={{ margin: '6px 0', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                <small style={{ color: '#ffb02e' }}>
                  🔒 {nameErr || 'A játékhoz előbb állítsd be a neved a Játékosprofil kártyán!'}
                </small>
                <button type="button" className="profile-chip-cta" onClick={() => focusPlayerProfile()}>
                  👤 Név megadása
                </button>
              </div>
            )}
            <div className="game-over-actions">
              <button className="cta" onClick={start}>
                {!inFocus ? '⛶ Megnyitás Fókusz módban' : mode === 'over' ? '🔄 Újra' : '▶ Játék indítása'}
              </button>
              {inFocus && (
                <button type="button" className="game-exit-btn" onClick={closeFocus}>
                  ✕ Kilépés
                </button>
              )}
            </div>
            <small>{meta.hint}</small>
          </div>
        )}
      </div>
    </div>
        </div>
      </div>
    </>
  )
})
