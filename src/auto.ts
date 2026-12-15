import { distance, type Point, type Sample } from './motion.ts'

// s and wrist are camera coordinates. point is the filtered cursor before
// board pan/zoom. No gesture, exercise name or key labels are inputs.
export type Reading = { s: Sample; wrist: Point; point: Point }
export const autoVersion = 2
const settleMs = 200

export class AutoPen<T extends Reading = Reading> {
  state: 'Hover' | 'Ready' | 'Checking' | 'Drawing' = 'Hover'
  private recent: T[] = []
  private pending: T[] = []
  private lastInk = -Infinity
  private sweep = false

  reset() {
    this.recent = []
    this.pending = []
    this.lastInk = -Infinity
    this.sweep = false
    this.state = 'Hover'
  }

  // A loop can return to its starting point. Check the entire recent path
  // for a pause, with timestamps so slower cameras need fewer samples.
  private still(s: Sample, ms: number, radius: number) {
    for (let i = this.recent.length - 1; i >= 0; i--) {
      const q = this.recent[i].s
      if (distance(s, q) > radius) return false
      if (s.t - q.t >= ms) return true
    }
    return false
  }

  // Return confirmed points together, including the beginning of a stroke.
  next(r: T, tremor: number, suspect = false): T[] {
    const { s, wrist } = r
    const last = this.recent.at(-1)
    const writing = s.t - this.lastInk < 1200
    if (suspect) {
      // HandMotion freezes the cursor for one outlier. During the onset of
      // the next letter, wait for a good sample before accepting any ink.
      // Do not use the suspect coordinates to measure speed or displacement.
      if (writing && this.state === 'Checking' && this.pending.at(-1) === last) this.pending.push(r)
      else this.reset()
      return []
    }
    if (!last || s.t - last.s.t > 180 || s.t <= last.s.t) {
      this.reset()
      this.recent.push(r)
      return []
    }
    const dt = Math.max(1 / 60, (s.t - last.s.t) / 1000)
    const noise = Math.max(2.5, tremor * 1.7, s.palm * 0.03)
    const travel = distance(s, last.s)
    if (travel > noise + s.palm * dt * 6.5 || distance(wrist, last.wrist) > noise + s.palm * dt * 6) {
      this.reset()
      return []
    }
    this.recent.push(r)
    while (this.recent[1].s.t < s.t - settleMs) this.recent.shift()
    if (this.state === 'Hover') {
      if (this.still(s, writing ? 90 : settleMs, noise)) {
        this.state = 'Ready'
        this.pending = [last]
      }
      return []
    }
    if (this.state === 'Drawing') {
      const prev = this.recent[0]
      const arm = distance(wrist, prev.wrist)
      const dx = s.x - prev.s.x,
        dy = s.y - prev.s.y
      const wx = wrist.x - prev.wrist.x,
        wy = wrist.y - prev.wrist.y
      // The wrist and tip often go in opposite directions as the hand
      // drops away. Lift before that motion turns into a long tail.
      const pullingAway =
        arm > s.palm * 0.12 && distance(s, prev.s) > s.palm * 0.15 && dx * wx + dy * wy < 0
      // Once a finger stroke becomes a sustained whole-hand translation,
      // the user is likely repositioning. A wrist-led line is the exception.
      const movingHand = !this.sweep && arm > s.palm * 0.2 && Math.hypot(dx - wx, dy - wy) < s.palm * 0.1
      const stopped =
        travel <= noise * 0.85 && (this.still(s, 110, noise * 1.2) || this.still(s, 80, noise * 0.7))
      if (stopped || pullingAway || movingHand) {
        if (this.sweep || pullingAway || movingHand) this.lastInk = -Infinity
        this.recent = [r]
        this.state = 'Hover'
        return []
      }
      this.lastInk = s.t
      return [r]
    }
    if (this.state === 'Ready') {
      // Include the leading edge of small motions inside the tremor radius.
      this.pending = this.pending.filter((p) => last.s.t - p.s.t <= 40)
      this.pending.push(last)
      if (distance(s, this.pending[0].s) <= noise) return []
      this.state = 'Checking'
    }
    this.pending.push(r)
    const start = this.pending[0]
    const age = s.t - start.s.t
    if (age < 80) return []
    const dx = s.x - start.s.x,
      dy = s.y - start.s.y
    const tip = Math.hypot(dx, dy)
    const arm = distance(wrist, start.wrist)
    const relative = Math.hypot(dx - wrist.x + start.wrist.x, dy - wrist.y + start.wrist.y)
    const finger =
      tip >= Math.max(s.palm * (writing ? 0.08 : 0.1), noise * 2) &&
      arm < tip * 0.72 &&
      relative >= tip * 0.4 &&
      (writing || tip * 1000 > age * s.palm)
    // A long ruler-like stroke uses the wrist too. Require a full pause,
    // some independent finger motion and a narrow path along the direction
    // of travel. A rigid whole-hand translation stays pen up.
    const sweep =
      !writing &&
      tip >= s.palm * 0.32 &&
      arm > tip * 0.5 &&
      relative > noise * 2 &&
      relative < tip * 0.55 &&
      this.pending.every(
        (p) => Math.abs((p.s.x - start.s.x) * dy - (p.s.y - start.s.y) * dx) < tip * noise * 2,
      )
    if (finger || sweep) {
      this.sweep = sweep
      this.state = 'Drawing'
      this.lastInk = s.t
      const first = this.pending
      this.pending = []
      return first
    }
    if (age >= 180) {
      this.state = arm > noise * 2.5 ? 'Hover' : 'Ready'
      this.pending = []
    }
    return []
  }
}
