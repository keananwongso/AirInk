export type Point = { x: number; y: number }
export const distance = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y)
export const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(x, max))
export function pointBounds(points: Point[]) {
  let top = Infinity,
    bottom = -Infinity,
    left = Infinity,
    right = -Infinity
  for (const p of points) {
    left = Math.min(left, p.x)
    right = Math.max(right, p.x)
    top = Math.min(top, p.y)
    bottom = Math.max(bottom, p.y)
  }
  return { left, right, top, bottom }
}

// One Euro filter. Estimate velocity from consecutive measurements, not the
// lagging output, or a small wobble after a quick line can open the filter.
export class Smoother {
  last?: Point
  previous?: Point
  time = 0
  velocity = { x: 0, y: 0 }
  next(raw: Point, t: number, strength: number) {
    const dt = clamp((t - this.time) / 1000, 0.001, 0.1)
    this.time = t
    const prior = this.previous
    this.previous = raw
    if (!this.last || !prior || !strength) return (this.last = raw)
    const alpha = (hz: number) => 1 / (1 + 1 / (2 * Math.PI * hz * dt))
    for (const axis of ['x', 'y'] as const) {
      const v = (raw[axis] - prior[axis]) / dt
      this.velocity[axis] += alpha(3) * (v - this.velocity[axis])
    }
    const speed = Math.hypot(this.velocity.x, this.velocity.y)
    const a = alpha((1.1 + 0.014 * speed) / strength)
    return (this.last = {
      x: this.last.x + a * (raw.x - this.last.x),
      y: this.last.y + a * (raw.y - this.last.y),
    })
  }
}

export type Profile = { close: number; release: number; tremor: number }
export const defaults: Profile = { close: 0.32, release: 0.52, tremor: 1.8 }
export type Sample = Point & { t: number; palm: number; gap: number }
export function cameraPoint(p: Point, aspect: number) {
  return { x: (1 - p.x) * aspect * 720, y: p.y * 720 }
}
export function measure(hand: Point[], aspect: number, t: number): Sample {
  const point = (i: number) => cameraPoint(hand[i], aspect)
  const tip = point(8)
  const palm = distance(point(5), point(17))
  return { ...tip, t, palm, gap: distance(tip, point(4)) / Math.max(1, palm) }
}

export class Pinch {
  armed = false
  down = false
  closing = false
  next(gap: number, profile: Profile) {
    if (gap >= profile.release) {
      this.armed = true
      this.down = false
    }
    // Require two closed frames, but release immediately to avoid drawing a tail.
    if (this.armed && this.closing && gap <= profile.close) this.down = true
    this.closing = this.armed && gap <= profile.close
    return this.down
  }
}

export function quantile(a: number[], q: number) {
  return [...a].sort((x, y) => x - y)[Math.round((a.length - 1) * q)]
}

export function calibrate(open: Sample[], closed: Sample[]): Profile | undefined {
  if (open.length < 12 || closed.length < 12) return
  // Keep both thresholds inside the unoccupied gap between the two poses.
  const high = quantile(
    open.map((p) => p.gap),
    0.1,
  )
  const low = quantile(
    closed.map((p) => p.gap),
    0.9,
  )
  const span = high - low
  if (!Number.isFinite(span) || span < 0.09) return
  const steps = (a: Sample[]) => a.slice(1).map((p, i) => distance(p, a[i]))
  const tremor = clamp(quantile([...steps(open), ...steps(closed)], 0.8), 1, 4)
  return { close: low + span * 0.28, release: low + span * 0.65, tremor }
}

// Track relative motion so a reacquired hand never connects to its old position.
export class HandMotion {
  filter = new Smoother()
  anchor?: Point
  cursor?: Point
  raw?: Sample
  private wrist?: Point
  suspect?: Sample
  pinch = new Pinch()
  reset(center = false) {
    this.filter = new Smoother()
    this.anchor = this.raw = this.suspect = this.wrist = undefined
    this.pinch = new Pinch()
    if (center) this.cursor = undefined
  }
  frame(
    sample: Sample,
    gain: number,
    smooth: number,
    width: number,
    height: number,
    profile = defaults,
    wrist?: Point,
    aim: Point = sample,
  ) {
    const { palm, t, gap } = sample
    const last = this.raw
    if (
      palm < 18 ||
      (last && (t - last.t > 180 || distance(last, sample) > Math.max(70, last.palm * 1.25)))
    ) {
      this.reset()
      return
    }
    // Auto may see a fast reposition. If the wrist travelled the same
    // distance in the same direction, keep that travel in the hover cursor.
    const wholeHand =
      last &&
      wrist &&
      this.wrist &&
      distance(wrist, this.wrist) > last.palm * 0.18 &&
      Math.hypot(
        sample.x - last.x - wrist.x + this.wrist.x,
        sample.y - last.y - wrist.y + this.wrist.y,
      ) <
        last.palm * 0.12
    // Quarantine unusually large steps for one frame. A real fast movement
    // continues in the same direction; a landmark glitch springs back.
    if (
      last &&
      !wholeHand &&
      distance(last, sample) >
        Math.max(12, last.palm * 0.22) * Math.max(1, ((this.suspect?.t ?? t) - last.t) / 40)
    ) {
      if (!this.suspect) {
        this.suspect = sample
        if (gap >= profile.release) this.pinch.next(gap, profile)
        return this.cursor
      }
      if (
        distance(last, sample) > last.palm * 0.65 &&
        distance(this.suspect, sample) < last.palm * 0.12
      ) {
        this.reset()
        return
      }
    }
    this.suspect = undefined
    this.raw = sample
    this.wrist = wrist
    this.pinch.next(gap, profile)
    // Keep tracking checks and pen transitions on the original measurement.
    const filtered = this.filter.next(aim, t, smooth)
    const origin = this.anchor ?? filtered
    this.cursor ??= { x: width / 2, y: height / 2 }
    const delta = distance(origin, filtered)
    // Follow only the part outside the noise radius, avoiding stair steps.
    const radius = smooth * profile.tremor
    if (delta > radius) {
      const fraction = (delta - radius) / delta
      const dx = (filtered.x - origin.x) * fraction,
        dy = (filtered.y - origin.y) * fraction
      const scale = (gain * width) / 1440
      this.cursor = {
        x: clamp(this.cursor.x + dx * scale, 0, width),
        y: clamp(this.cursor.y + dy * scale, 0, height),
      }
      this.anchor = { x: origin.x + dx, y: origin.y + dy }
    } else this.anchor = origin
    return this.cursor
  }
}
