import { memo, useEffect, useRef, useState } from 'react'
import { readAudioMetrics } from './lib/audioVisualizer'
import { computeSleepDelayMs, POTATO_MAX_FPS, resolveCanvasDpr, shouldRenderFrame } from './lib/perfFrame'

export type VisualizerMode = 'particles' | 'halo'

interface Particle {
  angle: number
  radius: number
  x: number
  y: number
  vx: number
  vy: number
  size: number
  colorIdx: number
  alpha: number
}

const NEON_PALETTE = ['#2de2ff', '#ff4fc3', '#39ff7a', '#ffb02e'] as const
const VIP_PALETTE = ['#facc15', '#f59e0b', '#ff4fc3', '#2de2ff'] as const

function initialModeForTrack(key: string): VisualizerMode {
  let hash = 0
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0
  }
  return Math.abs(hash) % 2 === 0 ? 'particles' : 'halo'
}

function createParticles(count: number): Particle[] {
  return Array.from({ length: count }, (_, i) => ({
    angle: (i / count) * Math.PI * 2 + Math.random() * 0.4,
    radius: 0.28 + Math.random() * 0.65,
    x: Math.random(),
    y: Math.random(),
    vx: (Math.random() - 0.5) * 0.0018,
    vy: -0.0008 - Math.random() * 0.0016,
    size: 1.3 + Math.random() * 2.3,
    colorIdx: i % 4,
    alpha: 0.35 + Math.random() * 0.6,
  }))
}

function getBeat(t: number): number {
  const beatPos = (t * 2.06) % 1
  const kick = Math.pow(Math.max(0, 1 - beatPos * 3.8), 2.4)
  const snarePos = (t * 1.03 + 0.5) % 1
  const snare = Math.pow(Math.max(0, 1 - snarePos * 5.2), 2.2) * 0.55
  return Math.min(1, kick * 0.85 + snare)
}

function sampleFreq(idx: number, total: number, t: number, beat: number, energy: number): number {
  const norm = idx / Math.max(1, total - 1)
  const centerDist = Math.abs(norm - 0.5) * 2
  const bassBoost = Math.pow(1 - centerDist, 1.45)
  const waveA = Math.sin(t * 4.3 + idx * 0.52) * 0.5 + 0.5
  const waveB = Math.sin(t * 2.7 - idx * 0.37) * 0.5 + 0.5
  const waveC = Math.sin(t * 7.1 + idx * 1.13) * 0.5 + 0.5
  const raw = bassBoost * (0.34 + beat * 0.58) + waveA * 0.24 + waveB * 0.16 + waveC * 0.14
  return Math.max(0.06, Math.min(1, raw * energy))
}

function sampleLiveFreq(freqBuf: Uint8Array, idx: number, total: number): number {
  const maxBin = Math.max(1, Math.min(freqBuf.length - 1, 48))
  const pos = (idx / Math.max(1, total - 1)) * maxBin
  const lo = Math.floor(pos)
  const hi = Math.min(maxBin, lo + 1)
  const frac = pos - lo
  const v = (freqBuf[lo] * (1 - frac) + freqBuf[hi] * frac) / 255
  return Math.max(0.05, Math.min(1, v * 1.12))
}

function sampleLiveWave(timeBuf: Uint8Array, norm: number): number {
  const pos = Math.max(0, Math.min(1, norm)) * (timeBuf.length - 1)
  const lo = Math.floor(pos)
  const hi = Math.min(timeBuf.length - 1, lo + 1)
  const frac = pos - lo
  const v = (timeBuf[lo] * (1 - frac) + timeBuf[hi] * frac - 128) / 128
  return Math.max(-1, Math.min(1, v))
}

function usePotatoFlag(): boolean {
  const [potato, setPotato] = useState(() =>
    typeof document !== 'undefined' ? document.documentElement.dataset.potato === '1' : false
  )

  useEffect(() => {
    if (typeof document === 'undefined') return
    const sync = () => setPotato(document.documentElement.dataset.potato === '1')
    sync()
    const obs = new MutationObserver(sync)
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-potato'] })
    return () => obs.disconnect()
  }, [])

  return potato
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  )

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = () => setReduced(mq.matches)
    onChange()
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange)
      return () => mq.removeEventListener('change', onChange)
    }
    return undefined
  }, [])

  return reduced
}

export const MusicCanvasVisualizer = memo(function MusicCanvasVisualizer({
  trackKey,
  state,
  vip = false,
  compact: _compact = false,
  tv: _tv = false,
  analyser = null,
}: {
  trackKey: string
  state: 'live' | 'soft' | 'idle'
  vip?: boolean
  compact?: boolean
  tv?: boolean
  analyser?: AnalyserNode | null
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const potato = usePotatoFlag()
  const reducedMotion = useReducedMotion()

  const [mode, setMode] = useState<VisualizerMode>(() => initialModeForTrack(trackKey))
  const prevTrackRef = useRef(trackKey)

  useEffect(() => {
    if (trackKey && trackKey !== prevTrackRef.current) {
      prevTrackRef.current = trackKey
      setMode(m => (m === 'particles' ? 'halo' : 'particles'))
    }
  }, [trackKey])

  const stateRef = useRef(state)
  stateRef.current = state
  const modeRef = useRef(mode)
  modeRef.current = mode
  const vipRef = useRef(vip)
  vipRef.current = vip
  const potatoRef = useRef(potato)
  potatoRef.current = potato
  const analyserRef = useRef<AnalyserNode | null>(analyser)
  analyserRef.current = analyser

  const particlesRef = useRef<Particle[] | null>(null)
  if (particlesRef.current === null) {
    particlesRef.current = createParticles(44)
  }

  useEffect(() => {
    const wrap = wrapRef.current
    const canvas = canvasRef.current
    if (!wrap || !canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let width = 320
    let height = 148
    let phase = 0
    let energy = stateRef.current === 'live' ? 1 : stateRef.current === 'soft' ? 0.42 : 0.12
    let liveBass = 0
    let freqBuf = new Uint8Array(new ArrayBuffer(64))
    let timeBuf = new Uint8Array(new ArrayBuffer(128))
    let lastTs = performance.now()
    let lastDrawTs = 0
    let rafId = 0

    const resize = () => {
      const rect = wrap.getBoundingClientRect()
      width = Math.max(180, Math.floor(rect.width))
      height = Math.max(96, Math.floor(rect.height))
      const dpr = resolveCanvasDpr(potatoRef.current, 1.5)
      canvas.width = Math.floor(width * dpr)
      canvas.height = Math.floor(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }

    const drawParticlesNormal = (
      t: number,
      beat: number,
      e: number,
      pal: readonly string[],
      isPlaying: boolean,
      liveTime: Uint8Array | null
    ) => {
      const midY = height * 0.52
      const rg = ctx.createRadialGradient(width / 2, midY, 8, width / 2, midY, width * 0.42)
      rg.addColorStop(0, vipRef.current ? `rgba(250,204,21,${0.18 + beat * 0.14 * e})` : `rgba(138,92,255,${0.2 + beat * 0.16 * e})`)
      rg.addColorStop(0.5, `rgba(45,226,255,${0.08 + beat * 0.06 * e})`)
      rg.addColorStop(1, 'transparent')
      ctx.fillStyle = rg
      ctx.fillRect(0, 0, width, height)

      const particles = particlesRef.current!
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i]
        if (isPlaying && !reducedMotion) {
          p.x += p.vx * (1 + beat * 1.6)
          p.y += p.vy * (1 + beat * 2.4)
          if (p.y < -0.04) {
            p.y = 1.04
            p.x = Math.random()
          }
          if (p.x < -0.04) p.x = 1.04
          if (p.x > 1.04) p.x = -0.04
        }
        const px = p.x * width
        const py = p.y * height
        const r = p.size * (0.85 + beat * 0.72 * e)
        const col = pal[p.colorIdx]
        ctx.globalAlpha = p.alpha * (0.3 + 0.7 * e)
        ctx.fillStyle = col
        ctx.shadowColor = col
        ctx.shadowBlur = 10
        ctx.beginPath()
        ctx.arc(px, py, r, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.shadowBlur = 0
      ctx.globalAlpha = 1

      const steps = Math.max(64, Math.floor(width / 4))
      const drawRibbon = (stroke: string, blur: number, ampMul: number, phaseShift: number, lw: number) => {
        ctx.beginPath()
        for (let i = 0; i <= steps; i++) {
          const norm = i / steps
          const x = norm * width
          const env = Math.pow(Math.sin(norm * Math.PI), 1.4)
          let y: number
          if (liveTime) {
            const w = sampleLiveWave(liveTime, norm)
            y = midY + w * (height * 0.36) * ampMul * (0.35 + 0.65 * env)
          } else {
            y =
              midY +
              Math.sin(norm * 16 + t * 5.2 + phaseShift) * (12 + beat * 24) * env * ampMul * (0.18 + 0.82 * e) +
              Math.cos(norm * 29 - t * 3.8) * 7 * env * ampMul * e
          }
          if (i === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.strokeStyle = stroke
        ctx.lineWidth = lw
        ctx.shadowColor = stroke
        ctx.shadowBlur = blur
        ctx.stroke()
        ctx.shadowBlur = 0
      }

      drawRibbon(vipRef.current ? '#f59e0b' : '#ff4fc3', 12, 0.78, 1.5, 2.1)
      drawRibbon(vipRef.current ? '#facc15' : '#2de2ff', 14, 1.0, 0, 2.6)
      drawRibbon('#ffffff', 5, 0.48, 0.6, 1.1)
    }

    const drawParticlesPotato = (
      t: number,
      beat: number,
      e: number,
      isPlaying: boolean,
      liveTime: Uint8Array | null
    ) => {
      const midY = height * 0.52
      const particles = particlesRef.current!
      const mainColor = vipRef.current ? '#facc15' : '#2de2ff'
      const dotColor = vipRef.current ? '#f59e0b' : '#ff4fc3'

      // 12 könnyű négyzet pixel részecske, shadowBlur és gradient nélkül
      for (let i = 0; i < 12; i++) {
        const p = particles[i]
        if (isPlaying && !reducedMotion) {
          p.x += p.vx * (2.6 + beat * 1.4)
          p.y += p.vy * (3.0 + beat * 1.6)
          if (p.y < -0.04) {
            p.y = 1.04
            p.x = Math.random()
          }
          if (p.x < -0.04) p.x = 1.04
          if (p.x > 1.04) p.x = -0.04
        }
        ctx.fillStyle = i % 2 === 0 ? mainColor : dotColor
        ctx.fillRect(Math.round(p.x * width), Math.round(p.y * height), 2.5, 2.5)
      }

      // 1 éles hullámvonal 32 szakasszal
      const steps = 32
      ctx.beginPath()
      for (let i = 0; i <= steps; i++) {
        const norm = i / steps
        const x = norm * width
        const env = Math.sin(norm * Math.PI)
        const y = liveTime
          ? midY + sampleLiveWave(liveTime, norm) * (height * 0.34) * (0.3 + 0.7 * env)
          : midY + Math.sin(norm * 14 + t * 5.0) * (10 + beat * 20) * env * (0.2 + 0.8 * e)
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.strokeStyle = mainColor
      ctx.lineWidth = 2
      ctx.stroke()
    }

    const drawHaloNormal = (
      t: number,
      beat: number,
      e: number,
      pal: readonly string[],
      isPlaying: boolean,
      liveFreq: Uint8Array | null
    ) => {
      const cx = width / 2
      const cy = height / 2
      const baseR = Math.min(width, height) * 0.25
      const pulseR = baseR + beat * 9 * e

      const g = ctx.createRadialGradient(cx, cy, baseR * 0.45, cx, cy, baseR * 2.5)
      g.addColorStop(0, vipRef.current ? `rgba(250,204,21,${0.18 + beat * 0.14 * e})` : `rgba(255,79,195,${0.18 + beat * 0.15 * e})`)
      g.addColorStop(0.48, `rgba(45,226,255,${0.1 + beat * 0.08 * e})`)
      g.addColorStop(1, 'transparent')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, width, height)

      // 22 kifelé tartó szikra
      const particles = particlesRef.current!
      for (let i = 0; i < 22; i++) {
        const p = particles[i]
        if (isPlaying && !reducedMotion) {
          p.angle += 0.004 + beat * 0.006
          p.radius += 0.003 + beat * 0.008
          if (p.radius > 1.25) p.radius = 0.42
        }
        const r = baseR + p.radius * Math.min(width, height) * 0.34
        const x = cx + Math.cos(p.angle) * r
        const y = cy + Math.sin(p.angle) * r
        ctx.globalAlpha = Math.max(0, (1.25 - p.radius) * 0.85 * e)
        ctx.fillStyle = pal[p.colorIdx]
        ctx.beginPath()
        ctx.arc(x, y, p.size * 0.78, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalAlpha = 1

      // 56 szimmetrikus sugárzó spektrumvonal
      const rays = 56
      const maxLen = Math.min(width, height) * 0.21
      ctx.lineWidth = 2.8
      ctx.lineCap = 'round'
      for (let i = 0; i < rays; i++) {
        const ang = (i / rays) * Math.PI * 2 - Math.PI / 2
        const symIdx = i < rays / 2 ? i : rays - i
        const v = liveFreq
          ? sampleLiveFreq(liveFreq, symIdx, rays / 2)
          : sampleFreq(symIdx, rays / 2, t * 1.15, beat, e)
        const len = (5 + v * maxLen) * (0.25 + 0.75 * e)
        const x1 = cx + Math.cos(ang) * (pulseR + 3)
        const y1 = cy + Math.sin(ang) * (pulseR + 3)
        const x2 = cx + Math.cos(ang) * (pulseR + 3 + len)
        const y2 = cy + Math.sin(ang) * (pulseR + 3 + len)

        const mix = symIdx / (rays / 2)
        ctx.strokeStyle = mix < 0.33 ? pal[0] : mix < 0.66 ? pal[1] : pal[2]
        ctx.beginPath()
        ctx.moveTo(x1, y1)
        ctx.lineTo(x2, y2)
        ctx.stroke()
      }

      // Középső forgó neon bakelit korong
      ctx.save()
      ctx.translate(cx, cy)
      ctx.rotate(t * 0.9)
      const discGrad = ctx.createRadialGradient(0, 0, 4, 0, 0, pulseR)
      discGrad.addColorStop(0, '#090b1a')
      discGrad.addColorStop(0.24, pal[0])
      discGrad.addColorStop(0.28, '#171b36')
      discGrad.addColorStop(0.65, '#0f1226')
      discGrad.addColorStop(1, '#262b52')
      ctx.fillStyle = discGrad
      ctx.beginPath()
      ctx.arc(0, 0, pulseR, 0, Math.PI * 2)
      ctx.fill()

      ctx.strokeStyle = 'rgba(255,255,255,0.09)'
      ctx.lineWidth = 1
      for (let r = pulseR * 0.44; r < pulseR * 0.92; r += 5) {
        ctx.beginPath()
        ctx.arc(0, 0, r, 0.2, Math.PI * 0.85)
        ctx.stroke()
        ctx.beginPath()
        ctx.arc(0, 0, r, Math.PI + 0.2, Math.PI * 1.85)
        ctx.stroke()
      }

      ctx.strokeStyle = pal[0]
      ctx.lineWidth = 2
      ctx.shadowColor = pal[0]
      ctx.shadowBlur = 12
      ctx.beginPath()
      ctx.arc(0, 0, pulseR, 0, Math.PI * 2)
      ctx.stroke()
      ctx.shadowBlur = 0

      ctx.fillStyle = pal[1]
      ctx.beginPath()
      ctx.arc(0, 0, pulseR * 0.22, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#090b1a'
      ctx.beginPath()
      ctx.arc(0, 0, pulseR * 0.07, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }

    const drawHaloPotato = (
      t: number,
      beat: number,
      e: number,
      liveFreq: Uint8Array | null
    ) => {
      const cx = width / 2
      const cy = height / 2
      const baseR = Math.min(width, height) * 0.25
      const pulseR = baseR + beat * 6 * e
      const rimColor = vipRef.current ? '#facc15' : '#2de2ff'
      const barAltColor = vipRef.current ? '#f59e0b' : '#ff4fc3'

      // 24 egyszerű sugárzó sáv shadowBlur és gradient nélkül
      const rays = 24
      const maxLen = Math.min(width, height) * 0.19
      ctx.lineWidth = 3
      for (let i = 0; i < rays; i++) {
        const ang = (i / rays) * Math.PI * 2 - Math.PI / 2
        const symIdx = i < rays / 2 ? i : rays - i
        const v = liveFreq
          ? sampleLiveFreq(liveFreq, symIdx, rays / 2)
          : sampleFreq(symIdx, rays / 2, t * 1.1, beat, e)
        const len = 4 + v * maxLen * (0.25 + 0.75 * e)
        ctx.strokeStyle = i % 2 === 0 ? rimColor : barAltColor
        ctx.beginPath()
        ctx.moveTo(cx + Math.cos(ang) * (pulseR + 3), cy + Math.sin(ang) * (pulseR + 3))
        ctx.lineTo(cx + Math.cos(ang) * (pulseR + 3 + len), cy + Math.sin(ang) * (pulseR + 3 + len))
        ctx.stroke()
      }

      // Egyszerű lapos forgó korong jelölővonallal
      ctx.save()
      ctx.translate(cx, cy)
      ctx.rotate(t * 0.9)
      ctx.fillStyle = '#121528'
      ctx.beginPath()
      ctx.arc(0, 0, pulseR, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = rimColor
      ctx.lineWidth = 2
      ctx.stroke()

      ctx.strokeStyle = barAltColor
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(pulseR * 0.3, 0)
      ctx.lineTo(pulseR * 0.82, 0)
      ctx.stroke()

      ctx.fillStyle = barAltColor
      ctx.beginPath()
      ctx.arc(0, 0, pulseR * 0.18, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }

    const renderFrame = (dt: number) => {
      const curState = stateRef.current
      const isPlaying = curState !== 'idle'
      const targetEnergy = curState === 'live' ? 1 : curState === 'soft' ? 0.42 : 0.12
      energy += (targetEnergy - energy) * (reducedMotion ? 1 : 0.1)
      if (!reducedMotion) {
        phase += isPlaying ? dt : dt * 0.18
      }

      let beat = getBeat(phase)
      let liveFreq: Uint8Array | null = null
      let liveTime: Uint8Array | null = null

      const an = analyserRef.current
      if (an && curState === 'live') {
        if (freqBuf.length !== an.frequencyBinCount) freqBuf = new Uint8Array(new ArrayBuffer(an.frequencyBinCount))
        if (timeBuf.length !== an.fftSize) timeBuf = new Uint8Array(new ArrayBuffer(an.fftSize))
        const metrics = readAudioMetrics(an, freqBuf, timeBuf)
        if (metrics.hasSignal) {
          const attack = metrics.bass > liveBass ? 0.45 : 0.15
          liveBass += (metrics.bass - liveBass) * attack
          beat = Math.min(1, liveBass * 1.35)
          liveFreq = freqBuf
          liveTime = timeBuf
        }
      } else {
        liveBass *= 0.85
      }

      const pal = vipRef.current ? VIP_PALETTE : NEON_PALETTE

      ctx.clearRect(0, 0, width, height)

      if (potatoRef.current) {
        if (modeRef.current === 'halo') drawHaloPotato(phase, beat, energy, liveFreq)
        else drawParticlesPotato(phase, beat, energy, isPlaying, liveTime)
      } else {
        if (modeRef.current === 'halo') drawHaloNormal(phase, beat, energy, pal, isPlaying, liveFreq)
        else drawParticlesNormal(phase, beat, energy, pal, isPlaying, liveTime)
      }
    }

    let visible = true
    let nap = 0
    let disposed = false

    const scheduleNext = (nowTs: number) => {
      if (disposed || reducedMotion || document.hidden || !visible) return
      if (potatoRef.current) {
        const delay = computeSleepDelayMs(nowTs, lastDrawTs, POTATO_MAX_FPS)
        if (delay > 1) {
          nap = window.setTimeout(() => {
            nap = 0
            if (!disposed && !document.hidden && visible) rafId = requestAnimationFrame(tick)
          }, delay)
          return
        }
      }
      rafId = requestAnimationFrame(tick)
    }

    const tick = (ts: number) => {
      rafId = 0
      if (disposed || document.hidden || !visible) return
      if (potatoRef.current && !shouldRenderFrame(ts, lastDrawTs, POTATO_MAX_FPS)) {
        scheduleNext(ts)
        return
      }
      const dt = Math.min(0.08, Math.max(0, (ts - lastTs) / 1000))
      lastTs = ts
      lastDrawTs = ts
      renderFrame(dt)
      scheduleNext(ts)
    }

    const wakeLoop = () => {
      if (disposed || reducedMotion || document.hidden || !visible || rafId || nap) return
      lastTs = performance.now()
      rafId = requestAnimationFrame(tick)
    }

    const stopLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId)
        rafId = 0
      }
      if (nap) {
        window.clearTimeout(nap)
        nap = 0
      }
    }

    const onVis = () => {
      if (document.hidden) stopLoop()
      else wakeLoop()
    }

    resize()
    renderFrame(0.016)

    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        resize()
        if (reducedMotion) renderFrame(0)
      })
      ro.observe(wrap)
    } else {
      window.addEventListener('resize', resize)
    }

    let io: IntersectionObserver | null = null
    if (typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver(entries => {
        visible = entries.some(en => en.isIntersecting)
        if (visible) wakeLoop()
        else stopLoop()
      })
      io.observe(wrap)
    }

    document.addEventListener('visibilitychange', onVis)
    wakeLoop()

    return () => {
      disposed = true
      stopLoop()
      io?.disconnect()
      document.removeEventListener('visibilitychange', onVis)
      if (ro) ro.disconnect()
      else window.removeEventListener('resize', resize)
    }
  }, [potato, reducedMotion, mode, state, vip])

  return (
    <div ref={wrapRef} className={`viz-canvas-wrap ${state}${potato ? ' is-potato' : ''}`}>
      <canvas ref={canvasRef} className="viz-canvas" aria-hidden="true" />
    </div>
  )
})
