// Hex Cica járása: ülésből négy lábra áll, odasétál (messzebbre üget), megáll, visszafordul és leül.
import { clamp, damp, lerp, smooth } from './math'

const DEG = Math.PI / 180
/** Ennyit halad egy lépésciklus alatt – a Blenderben készült mozdulatokhoz mérve, így nem csúszik a talpa. */
const WALK = 0.96
const TROT = 1.5
/** Menet közben ennyire fordul oldalra (fok): az arcából még így is látszik valami. */
const SIDE = 72
const RISE_S = 0.42
const SIT_S = 0.52
/** Végsebesség közelre és nagyon messzire (kis cica, széles játéktér). */
const TOP_SPEED = 3.9
const FAR_SPEED = 5

export class Walker {
  /** hely a játéktéren (z: a néző felé) és a test iránya (fok, + a néző jobbja felé) */
  x = 0
  z = 0
  yaw = 0
  /** 0: ül … 1: négy lábon áll */
  up = 0
  /** hol tart a lépésciklusban, mennyire lép épp, és ebből mennyi az ügetés (mind 0–1) */
  phase = 0
  step = 0
  trot = 0
  private v = 0
  private spin = 0
  private goal = 0
  private goalZ = 0
  private stay = false
  private face = 0
  private going = false

  /** Menjen az x helyre. stay: ott állva marad (különben leül), face: érkezés után erre néz (fok), z: ennyivel közelebb a nézőhöz. */
  go(x: number, stay = false, face = 0, z = 0) {
    this.goal = x
    this.goalZ = z
    this.stay = stay
    this.face = face
  }

  /** Azonnal a helyére kerül, ülve. */
  reset() {
    this.x = this.z = this.goalZ = this.yaw = this.up = this.step = this.v = this.spin = this.goal = this.face = 0
    this.stay = this.going = false
  }

  /** Úton van, vagy még nem ült le. */
  get busy() {
    return this.up > 0 || this.going
  }

  /** Megérkezett, és már arra is néz, amerre kérték. */
  get there() {
    return !this.going && Math.abs(this.v) < 0.25 && Math.abs(this.face - this.yaw) < 9
  }

  update(dt: number) {
    const d = this.goal - this.x, far = Math.abs(d), dir = Math.sign(d)
    this.going = far > (this.going ? 0.015 : 0.1)
    if (this.going || this.stay) this.up = Math.min(1, this.up + dt / RISE_S)
    else if (Math.abs(this.v) < 0.25) this.up = Math.max(0, this.up - dt / SIT_S)

    // fordulás: kis távolságra csak félig fordul el
    const want = this.going ? dir * clamp(34 + far * 60, 34, SIDE) : this.face
    this.spin = damp(this.spin, clamp((want - this.yaw) * 9, -430, 430), 20, dt)
    if (!this.going || this.up > 0.1) this.yaw += this.spin * dt

    // sebesség: csak akkor indul, ha már áll, és nagyjából arra néz, amerre megy; a cél előtt lassít
    const ready = smooth(0.6, 0.95, this.up) * smooth(0.25, 0.75, Math.sin(this.yaw * DEG) * dir)
    const vw = this.going ? dir * Math.min(clamp(0.9 + far * 1.6, 1, clamp(TOP_SPEED + (far - 5) * 0.3, TOP_SPEED, FAR_SPEED)), Math.sqrt(13 * far)) * ready : 0
    const acc = (Math.abs(vw) > Math.abs(this.v) ? 9 : 17) * dt
    this.v += clamp(vw - this.v, -acc, acc)
    const dx = this.v * dt
    if (this.going && dx * dir >= far) {
      this.x = this.goal
      this.v = 0
    } else this.x += dx
    // pár képpontnyi eltérésért nem kel fel, észrevétlenül igazodik
    if (!this.going && far <= 0.1) this.x = far < 0.004 ? this.goal : damp(this.x, this.goal, 4, dt)

    // lépések: haladáshoz és helyben forduláshoz is
    const sp = Math.abs(this.v), moving = smooth(0.1, 0.65, sp)
    this.trot = smooth(1.5, 2.5, sp)
    const turning = this.up > 0.5 ? smooth(60, 240, Math.abs(this.spin)) * 0.7 : 0
    this.step = damp(this.step, Math.max(moving, turning), 15, dt)
    // előre-hátra csak lépés közben húzódik, hogy ne csússzon
    this.z = damp(this.z, this.goalZ, 5 * this.step + (this.up ? 0 : 3), dt)
    this.phase = (this.phase + (sp * dt) / (lerp(WALK, TROT, this.trot) * Math.sin(SIDE * DEG)) + ((Math.abs(this.spin) * dt) / 210) * (1 - moving)) % 1
  }
}
