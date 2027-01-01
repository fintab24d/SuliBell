// Kicsi, célra írt WebGL2 rajzoló Hex Cicához – külső 3D-könyvtár nélkül.
import { FUR_FS, FUR_VS, HARD_FS, HARD_VS, SPRITE_FS, SPRITE_VS } from './shaders'
import { STRIDE, type CatModel } from './model'
import { breather, type Vec3 } from './math'

export interface View {
  /** vászon mérete CSS-pixelben */
  w: number
  h: number
  /** rajzolt pixel / CSS-pixel */
  res: number
  /** CSS-pixel / modellegység a cica síkjában */
  k: number
  /** a cica talppontjának (0,0,0) helye a vásznon, CSS-pixelben */
  x: number
  y: number
}

export interface Sprite {
  p: Vec3
  size: number
  col: [number, number, number, number]
  shape: number
  rot: number
  flat?: boolean
  stretch?: number
}

export interface DrawState {
  bones: Float32Array
  shells: number
  pet: [number, number, number, number]
  petV: [number, number, number, number]
  sway: Vec3
  fluff: number
  pupil: number
  /** mennyire csukott a jobb és a bal szem (0–1) */
  shut: [number, number]
  /** mennyire „nevet" (alulról felhúzott szemhéj, ∩ alakú szem) */
  smile: [number, number]
  glow: number
  light: boolean
  props: boolean
  back: Sprite[]
  front: Sprite[]
}

const DIST = 12
const LOOK_Y = 1.42
const ELEV = (5 * Math.PI) / 180
const NOISE = 64
const CELLS = 14
const MAX_SPRITES = 220

/** Szálmintázat: ismétlődő 3D-textúra, minden cellában egy felfelé vékonyodó szál. */
async function strandNoise(): Promise<Uint8Array<ArrayBuffer>> {
  const rest = breather()
  const n = NOISE
  const out = new Uint8Array(n * n * n * 2)
  let seed = 1234567
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    return seed / 0x7fffffff
  }
  const u = n / CELLS
  const r0 = 0.8 * u
  const R = Math.ceil(r0)
  for (let i = 0; i < CELLS; i++) for (let j = 0; j < CELLS; j++) for (let k = 0; k < CELLS; k++) {
    if (!k) await rest()
    const cx = (i + rnd()) * u, cy = (j + rnd()) * u, cz = (k + rnd()) * u
    const hgt = 0.5 + 0.5 * Math.sqrt(rnd())
    const id = (rnd() * 255) | 0
    const x0 = Math.floor(cx), y0 = Math.floor(cy), z0 = Math.floor(cz)
    for (let z = z0 - R; z <= z0 + R; z++) for (let y = y0 - R; y <= y0 + R; y++) for (let x = x0 - R; x <= x0 + R; x++) {
      const d2 = ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 + (z + 0.5 - cz) ** 2) / (r0 * r0)
      if (d2 >= 1) continue
      const v = (hgt * (1 - d2) * 255) | 0
      const at = ((((z + n) % n) * n + ((y + n) % n)) * n + ((x + n) % n)) * 2
      if (v > out[at]) { out[at] = v; out[at + 1] = id }
    }
  }
  return out
}

function program(gl: WebGL2RenderingContext, vs: string, fs: string) {
  const p = gl.createProgram()!
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const s = gl.createShader(type)!
    gl.shaderSource(s, src)
    gl.compileShader(s)
    gl.attachShader(p, s)
    gl.deleteShader(s)
  }
  gl.linkProgram(p)
  const loc: Record<string, WebGLUniformLocation | null> = {}
  return {
    p,
    ok() {
      if (gl.getProgramParameter(p, gl.LINK_STATUS)) return
      const logs = (gl.getAttachedShaders(p) ?? []).map(s => gl.getShaderInfoLog(s)).join('\n')
      throw new Error(`Hex Cica árnyaló: ${gl.getProgramInfoLog(p)}\n${logs}`)
    },
    u(name: string) {
      if (!(name in loc)) loc[name] = gl.getUniformLocation(p, name)
      return loc[name]
    },
  }
}

export class CatRenderer {
  readonly gl: WebGL2RenderingContext
  private fur
  private hard
  private spr
  private vao!: WebGLVertexArrayObject
  private sprVao!: WebGLVertexArrayObject
  private sprBuf!: WebGLBuffer
  private sprData = new Float32Array(MAX_SPRITES * 12)
  private noise!: WebGLTexture
  private vp = new Float32Array(16)
  private view!: View
  private ranges!: CatModel['ranges']
  private kp!: [number, number, number, number]
  private eyeC!: Vec3
  readonly eye: Vec3 = [0, LOOK_Y + Math.sin(ELEV) * DIST, Math.cos(ELEV) * DIST]
  readonly fwd: Vec3 = [0, -Math.sin(ELEV), -Math.cos(ELEV)]
  readonly up: Vec3 = [0, Math.cos(ELEV), -Math.sin(ELEV)]

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: true, antialias: true, depth: true, stencil: false, premultipliedAlpha: true,
      powerPreference: 'low-power', failIfMajorPerformanceCaveat: true,
    })
    if (!gl) throw new Error('WebGL2 nem elérhető')
    this.gl = gl
    this.fur = program(gl, FUR_VS, FUR_FS)
    this.hard = program(gl, HARD_VS, HARD_FS)
    this.spr = program(gl, SPRITE_VS, SPRITE_FS)
  }

  /** Igaz, ha a böngésző már a háttérben lefordította az árnyalókat (így a várakozás nem akasztja meg az oldalt). */
  compiled(): boolean {
    const gl = this.gl
    const ext = gl.getExtension('KHR_parallel_shader_compile')
    if (!ext) return true
    return [this.fur, this.hard, this.spr].every(p => gl.getProgramParameter(p.p, ext.COMPLETION_STATUS_KHR))
  }

  async upload(m: CatModel) {
    const gl = this.gl
    const strands = await strandNoise()
    ;[this.fur, this.hard, this.spr].forEach(p => p.ok())
    this.ranges = m.ranges
    this.eyeC = m.eye
    this.kp = [m.center[0], m.center[1], m.center[2], m.scale]
    this.vao = gl.createVertexArray()!
    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, m.verts, gl.STATIC_DRAW)
    const at = (i: number, n: number, t: number, norm: boolean, off: number) => {
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i, n, t, norm, STRIDE, off)
    }
    at(0, 3, gl.SHORT, true, 0)
    at(1, 2, gl.UNSIGNED_BYTE, true, 6)
    at(2, 3, gl.BYTE, true, 8)
    at(3, 3, gl.BYTE, true, 12)
    at(4, 4, gl.UNSIGNED_BYTE, true, 16)
    gl.enableVertexAttribArray(5)
    gl.vertexAttribIPointer(5, 4, gl.UNSIGNED_BYTE, STRIDE, 20)
    at(6, 4, gl.UNSIGNED_BYTE, true, 24)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.index, gl.STATIC_DRAW)

    this.sprVao = gl.createVertexArray()!
    gl.bindVertexArray(this.sprVao)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    this.sprBuf = gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sprBuf)
    gl.bufferData(gl.ARRAY_BUFFER, this.sprData.byteLength, gl.DYNAMIC_DRAW)
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(i + 1)
      gl.vertexAttribPointer(i + 1, 4, gl.FLOAT, false, 48, i * 16)
      gl.vertexAttribDivisor(i + 1, 1)
    }
    gl.bindVertexArray(null)

    this.noise = gl.createTexture()!
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_3D, this.noise)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RG8, NOISE, NOISE, NOISE, 0, gl.RG, gl.UNSIGNED_BYTE, strands)
    gl.generateMipmap(gl.TEXTURE_3D)
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, w, gl.REPEAT)

    gl.enable(gl.DEPTH_TEST)
    gl.depthFunc(gl.LEQUAL)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.clearColor(0, 0, 0, 0)
  }

  setView(v: View) {
    this.view = v
    const c = this.gl.canvas as HTMLCanvasElement
    const W = Math.max(1, Math.round(v.w * v.res)), H = Math.max(1, Math.round(v.h * v.res))
    if (c.width !== W) c.width = W
    if (c.height !== H) c.height = H
    const s = v.k * DIST
    const cx = v.x, cy = v.y - LOOK_Y * v.k * Math.cos(ELEV)
    const n = 4, f = 24
    const { fwd, up, eye } = this
    const rows: number[][] = [
      [(2 * s) / v.w + ((2 * cx) / v.w - 1) * fwd[0], ((2 * cx) / v.w - 1) * fwd[1], ((2 * cx) / v.w - 1) * fwd[2]],
      [0, 1, 2].map(i => ((2 * s) / v.h) * up[i] + (1 - (2 * cy) / v.h) * fwd[i]),
      [0, 1, 2].map(i => ((f + n) / (f - n)) * fwd[i]),
      [...fwd],
    ]
    rows.forEach((r, j) => {
      for (let i = 0; i < 3; i++) this.vp[i * 4 + j] = r[i]
      this.vp[12 + j] = -(r[0] * eye[0] + r[1] * eye[1] + r[2] * eye[2]) - (j === 2 ? (2 * f * n) / (f - n) : 0)
    })
  }

  /** Vászon-pixelből induló sugár iránya (a kezdőpont az `eye`). */
  ray(px: number, py: number): Vec3 {
    const v = this.view, s = v.k * DIST
    const a = (px - v.x) / s, b = -(py - (v.y - LOOK_Y * v.k * Math.cos(ELEV))) / s
    return [this.fwd[0] + a, this.fwd[1] + this.up[1] * b, this.fwd[2] + this.up[2] * b]
  }

  /** A vászon-pixel világbeli pontja a megadott mélységi síkon. */
  toWorld(px: number, py: number, z: number): Vec3 {
    const d = this.ray(px, py), t = (z - this.eye[2]) / d[2]
    return [this.eye[0] + d[0] * t, this.eye[1] + d[1] * t, z]
  }

  private light(p: { u(n: string): WebGLUniformLocation | null }, day: boolean) {
    const gl = this.gl
    gl.uniform3fv(p.u('uEye'), this.eye)
    gl.uniform4f(p.u('uRimL'), 0.18, 0.89, 1, day ? 0.35 : 0.85)
    gl.uniform4f(p.u('uRimR'), 1, 0.31, 0.76, day ? 0.3 : 0.7)
    gl.uniform1f(p.u('uEdge'), day ? 0.42 : 0.12)
    gl.uniform3f(p.u('uRight'), 1, 0, 0)
    gl.uniform3fv(p.u('uUp'), this.up)
    gl.uniformMatrix4fv(p.u('uVP'), false, this.vp)
    gl.uniform4fv(p.u('uKp'), this.kp)
    gl.uniform1i(p.u('uNoise'), 0)
  }

  private sprites(list: Sprite[]) {
    const gl = this.gl, d = this.sprData
    const n = Math.min(list.length, MAX_SPRITES)
    if (!n) return
    for (let i = 0; i < n; i++) {
      const s = list[i], o = i * 12
      d[o] = s.p[0]; d[o + 1] = s.p[1]; d[o + 2] = s.p[2]; d[o + 3] = s.size
      d[o + 4] = s.col[0]; d[o + 5] = s.col[1]; d[o + 6] = s.col[2]; d[o + 7] = s.col[3]
      d[o + 8] = s.shape; d[o + 9] = s.rot; d[o + 10] = s.flat ? 1 : 0; d[o + 11] = s.stretch ?? 1
    }
    gl.useProgram(this.spr.p)
    gl.uniformMatrix4fv(this.spr.u('uVP'), false, this.vp)
    gl.uniform3f(this.spr.u('uRight'), 1, 0, 0)
    gl.uniform3fv(this.spr.u('uUp'), this.up)
    gl.bindVertexArray(this.sprVao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sprBuf)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, d, 0, n * 12)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n)
  }

  // Időmérés: mennyi ideig dolgozik egy képen a videokártya (ahol a böngésző engedi).
  private timer: { q: WebGLQuery; f: (ms: number) => void } | null = null
  private timerExt: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null | undefined
  get canTime(): boolean {
    if (this.timerExt === undefined) this.timerExt = this.gl.getExtension('EXT_disjoint_timer_query_webgl2')
    return !!this.timerExt
  }

  /** A következő kép idejét méri; egyszerre csak egy mérés fut. */
  timeNext(f: (ms: number) => void) {
    if (!this.canTime || this.timer) return
    const q = this.gl.createQuery()
    if (!q) return
    this.timer = { q, f }
    this.timing = 1
  }
  private timing = 0

  /** A korábban indított mérés eredménye, ha már megvan. */
  private pollTimer() {
    const { gl, timer, timerExt } = this
    if (!timer || !timerExt || this.timing !== 2 || !gl.getQueryParameter(timer.q, gl.QUERY_RESULT_AVAILABLE)) return
    const ms = (gl.getQueryParameter(timer.q, gl.QUERY_RESULT) as number) / 1e6
    const bad = gl.getParameter(timerExt.GPU_DISJOINT_EXT) as boolean
    gl.deleteQuery(timer.q)
    this.timer = null
    this.timing = 0
    if (!bad) timer.f(ms)
  }

  draw(s: DrawState) {
    this.pollTimer()
    const go = this.timing === 1 && this.timer && this.timerExt
    if (go) this.gl.beginQuery(go.TIME_ELAPSED_EXT, this.timer!.q)
    this.paint(s)
    if (go) {
      this.gl.endQuery(go.TIME_ELAPSED_EXT)
      this.timing = 2
    }
  }

  private paint(s: DrawState) {
    const gl = this.gl, v = this.view, r = this.ranges
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
    gl.depthMask(true)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.enable(gl.BLEND)
    gl.depthMask(false)
    this.sprites(s.back)
    gl.depthMask(true)
    gl.disable(gl.BLEND)

    gl.bindVertexArray(this.vao)
    gl.useProgram(this.hard.p)
    this.light(this.hard, s.light)
    gl.uniform4fv(this.hard.u('uB'), s.bones)
    gl.uniform1f(this.hard.u('uPup'), s.pupil)
    gl.uniform1f(this.hard.u('uGlow'), s.glow)
    gl.uniform3fv(this.hard.u('uEyeC'), this.eyeC)
    gl.uniform2fv(this.hard.u('uShut'), s.shut)
    gl.uniform2fv(this.hard.u('uSmile'), s.smile)
    gl.drawElements(gl.TRIANGLES, r.kemeny[1] + (s.props ? r.kellek[1] : 0), gl.UNSIGNED_SHORT, r.kemeny[0] * 2)

    gl.enable(gl.BLEND)
    gl.enable(gl.CULL_FACE)
    gl.useProgram(this.fur.p)
    this.light(this.fur, s.light)
    gl.uniform4fv(this.fur.u('uB'), s.bones)
    gl.uniform1f(this.fur.u('uSh'), s.shells)
    gl.uniform4fv(this.fur.u('uPet'), s.pet)
    gl.uniform4fv(this.fur.u('uPetV'), s.petV)
    gl.uniform3fv(this.fur.u('uSway'), s.sway)
    gl.uniform1f(this.fur.u('uFluff'), s.fluff)
    // a szálak vastagsága a képernyőn legyen kb. 2–3 pixel: kis cicán vastagabb, nagyon éles kijelzőn finomabb
    const spacing = Math.min(0.05, Math.max(0.021, 2.7 / (v.k * v.res)))
    gl.uniform1f(this.fur.u('uFreq'), 1 / (spacing * CELLS))
    // kicsiben a sötét szőrtövek zajnak látszanának, ezért ott világosabbak
    gl.uniform1f(this.fur.u('uRoot'), Math.min(0.74, Math.max(0.52, 0.86 - v.k * v.res * 0.0013)))
    gl.drawElementsInstanced(gl.TRIANGLES, r.szor[1], gl.UNSIGNED_SHORT, r.szor[0] * 2, s.shells + 1)
    gl.disable(gl.CULL_FACE)

    gl.depthMask(false)
    this.sprites(s.front)
    gl.depthMask(true)
    gl.bindVertexArray(null)
  }

  dispose() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
