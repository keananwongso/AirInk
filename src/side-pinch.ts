import { calibrate, cameraPoint, clamp, defaults, distance, Pinch, quantile, type Point, type Profile, type Sample } from './motion.ts'

// Project the thumb pad onto the finite index middle phalanx in camera pixels.
// Keep pen state independent of the selected aiming method.
export function sideGap(hand: Point[], aspect: number, palm: number) {
  const thumb = cameraPoint(hand[4], aspect)
  const a = cameraPoint(hand[6], aspect)
  const b = cameraPoint(hand[7], aspect)
  const x = b.x - a.x
  const y = b.y - a.y
  const length2 = x * x + y * y
  if (!length2) return undefined
  const u = clamp(((thumb.x - a.x) * x + (thumb.y - a.y) * y) / length2, 0, 1)
  return distance(thumb, { x: a.x + u * x, y: a.y + u * y }) / Math.max(1, palm)
}

// Side uses a small, natural lift as the reference. The initial opening only
// guides the approach. Verify the resulting switch with three uninked taps.
export class SideSetup {
  phase: 'open' | 'touch' | 'release' | 'verify' | 'done' = 'open'
  profile = defaults
  onCalibrated?: (touch: Sample[], release: Sample[]) => void
  taps = 0
  detector = new Pinch()
  private last = -Infinity
  private held: Sample[] = []
  private contact: Sample[] = []
  private touchLimit = 0
  private confirmingLift = false
  hint = ''

  get progress() {
    if (this.phase === 'done') return 1
    if (this.phase === 'verify') return (3 + this.taps / 3) / 4
    const step = { open: 0, touch: 1, release: 2 }[this.phase]
    return (step + (this.hint ? 0 : Math.min(this.held.length, 11) / 12)) / 4
  }

  get status() {
    if (this.phase === 'verify')
      return (this.detector.down ? 'Down' : 'Up') + ' · ' + this.taps + '/3'
    return { open: '1/3 · Open', touch: '2/3 · Touch', release: '3/3 · Lift', done: 'Ready' }[this.phase]
  }

  interrupt() {
    if (this.phase === 'done') return
    this.held = []
    if (this.phase === 'release') {
      this.contact = []
      this.phase = 'touch'
    }
    this.detector = new Pinch()
    this.confirmingLift = false
  }

  next(s: Sample, knuckle: Point) {
    if (this.phase === 'done') return
    this.hint = ''
    if (s.t - this.last > 180 || s.palm < 18) this.interrupt()
    this.last = s.t
    if (s.palm < 18) return
    if (this.phase === 'verify') {
      const wasDown = this.detector.down
      const down = this.detector.next(s.gap, this.profile)
      // A single landmark glitch must not count as a successful lift.
      if (this.confirmingLift && s.gap >= this.profile.release) {
        this.taps++
        if (this.taps === 3) this.phase = 'done'
      }
      this.confirmingLift = wasDown && !down
      return
    }

    if (this.phase === 'open' && s.gap < 0.35) this.hint = 'Spread your thumb'
    if (this.phase === 'touch' && s.gap > this.touchLimit) this.hint = 'Move your thumb closer'

    // Measure displacement relative to the knuckle, in palm widths, so whole
    // hand translation during setup doesn't become a cursor correction.
    this.held.push({ ...s, x: (s.x - knuckle.x) / s.palm, y: (s.y - knuckle.y) / s.palm })
    if (this.held.length > 12) this.held.shift()
    if (this.held.length < 12) return
    const gaps = this.held.map(p => p.gap)
    const low = quantile(gaps, 0.1)
    const high = quantile(gaps, 0.9)
    if (this.phase === 'open') {
      if (low < 0.35) return
      this.touchLimit = Math.min(0.4, quantile(gaps, 0.5) * 0.6)
      this.phase = 'touch'
    } else {
      // Keep within-pose variation below the minimum 0.09 separation in calibrate().
      if (high - low > 0.06) return
      if (this.phase === 'touch') {
        if (high > this.touchLimit) return
        this.contact = this.held
        this.phase = 'release'
      } else {
        const profile = calibrate(this.held, this.contact)
        if (!profile) {
          this.hint = 'Lift a little farther'
          return
        }
        this.profile = profile
        this.onCalibrated?.(this.contact, this.held)
        this.contact = []
        this.phase = 'verify'
        this.detector.next(s.gap, profile)
      }
    }
    this.held = []
    this.hint = ''
  }
}
