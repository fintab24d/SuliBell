// Apró 3D-s matek a Hex Cica motorjához: kvaterniók (x, y, z, w) és 3×4-es, soronként tárolt mátrixok.
export type Vec3 = [number, number, number]

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
/** Képkocka-sebességtől független közelítés: rate = hányszor ennyi e-ad részt tesz meg másodpercenként. */
export const damp = (a: number, b: number, rate: number, dt: number) => a + (b - a) * (1 - Math.exp(-rate * dt))
/** Hosszabb számításhoz: ha már több mint pár ezredmásodperce dolgozunk, átadja a szót az oldalnak. */
export function breather(ms = 6) {
  let t = performance.now()
  return async () => {
    if (performance.now() - t < ms) return
    await new Promise<void>(r => {
      const c = new MessageChannel()
      c.port1.onmessage = () => r()
      c.port2.postMessage(0)
    })
    t = performance.now()
  }
}
export const rand = (a: number, b: number) => a + Math.random() * (b - a)

export const sub = (a: ArrayLike<number>, b: ArrayLike<number>): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const add = (a: ArrayLike<number>, b: ArrayLike<number>, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
export const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: ArrayLike<number>, b: ArrayLike<number>): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
export const len = (a: ArrayLike<number>) => Math.hypot(a[0], a[1], a[2])
export const norm = (a: ArrayLike<number>): Vec3 => {
  const l = len(a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

export type Quat = [number, number, number, number]
export const qMul = (a: ArrayLike<number>, b: ArrayLike<number>): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
]
export const qInv = (q: ArrayLike<number>): Quat => [-q[0], -q[1], -q[2], q[3]]
export const qAxis = (x: number, y: number, z: number, rad: number): Quat => {
  const s = Math.sin(rad / 2)
  return [x * s, y * s, z * s, Math.cos(rad / 2)]
}
const DEG = Math.PI / 180
/** nod: + előre/le, turn: + a néző jobbja felé fordul, tilt: + a néző jobbja felé dől (fok). */
export const euler = (nod: number, turn: number, tilt: number): Quat =>
  qMul(qMul(qAxis(0, 1, 0, turn * DEG), qAxis(1, 0, 0, nod * DEG)), qAxis(0, 0, 1, -tilt * DEG))
export const qRot = (q: ArrayLike<number>, v: ArrayLike<number>): Vec3 => {
  const tx = 2 * (q[1] * v[2] - q[2] * v[1])
  const ty = 2 * (q[2] * v[0] - q[0] * v[2])
  const tz = 2 * (q[0] * v[1] - q[1] * v[0])
  return [
    v[0] + q[3] * tx + q[1] * tz - q[2] * ty,
    v[1] + q[3] * ty + q[2] * tx - q[0] * tz,
    v[2] + q[3] * tz + q[0] * ty - q[1] * tx,
  ]
}
/** A legrövidebb forgatás, ami az a egységvektort a b-be viszi. */
export const qBetween = (a: ArrayLike<number>, b: ArrayLike<number>): Quat => {
  const c = cross(a, b)
  const w = 1 + dot(a, b)
  if (w < 1e-5) return [1, 0, 0, 0]
  const l = Math.hypot(c[0], c[1], c[2], w)
  return [c[0] / l, c[1] / l, c[2] / l, w / l]
}
/** Kvaternió két (irány, merőleges) keret között. */
export const qFrame = (d0: ArrayLike<number>, p0: ArrayLike<number>, d1: ArrayLike<number>, p1: ArrayLike<number>): Quat => {
  const a = norm(d0)
  const b = norm(d1)
  const q = qBetween(a, b)
  const u = qRot(q, norm(sub(p0, [a[0] * dot(p0, a), a[1] * dot(p0, a), a[2] * dot(p0, a)])))
  const v = norm(sub(p1, [b[0] * dot(p1, b), b[1] * dot(p1, b), b[2] * dot(p1, b)]))
  const ang = Math.atan2(dot(cross(u, v), b), dot(u, v))
  return qMul(qAxis(b[0], b[1], b[2], ang), q)
}
/** Kvaternió → 3×4-es sormátrix forgatás része (s: egyenletes méret). */
export const qToRows = (o: Float32Array, at: number, x: number, y: number, z: number, w: number, s: number) => {
  const l = 2 / (x * x + y * y + z * z + w * w || 1)
  const xx = x * x * l, yy = y * y * l, zz = z * z * l, xy = x * y * l, xz = x * z * l, yz = y * z * l, wx = w * x * l, wy = w * y * l, wz = w * z * l
  o[at] = (1 - yy - zz) * s; o[at + 1] = (xy - wz) * s; o[at + 2] = (xz + wy) * s
  o[at + 4] = (xy + wz) * s; o[at + 5] = (1 - xx - zz) * s; o[at + 6] = (yz - wx) * s
  o[at + 8] = (xz - wy) * s; o[at + 9] = (yz + wx) * s; o[at + 10] = (1 - xx - yy) * s
}
