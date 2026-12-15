import { cameraPoint, clamp, quantile, type Point, type Sample } from './motion.ts'

export type Aim = 'Fingertip' | 'Stabilized' | 'Compensated'

export class SideAim {
  private shift = { x: 0, y: 0 }
  private contact = 0
  private lift = 1

  // Use the same steady holds for the cursor correction and the pen thresholds.
  fit(touch: Sample[], release: Sample[]) {
    const median = (samples: Sample[], key: 'x' | 'y' | 'gap') =>
      quantile(samples.map(s => s[key]), 0.5)
    this.contact = median(touch, 'gap')
    this.lift = median(release, 'gap')
    for (const axis of ['x', 'y'] as const)
      this.shift[axis] = median(touch, axis) - median(release, axis)
  }

  point(method: Aim, tip: Sample, hand: Point[], aspect: number): Point {
    if (method === 'Stabilized') {
      const pip = cameraPoint(hand[6], aspect)
      const dip = cameraPoint(hand[7], aspect)
      return {
        x: 0.5 * tip.x + 0.3 * dip.x + 0.2 * pip.x,
        y: 0.5 * tip.y + 0.3 * dip.y + 0.2 * pip.y,
      }
    }
    if (method !== 'Compensated' || this.lift <= this.contact) return tip
    // Bound the correction to 15% of palm width even if setup included a
    // large change of pose. An absolute offset avoids accumulating drift.
    const closed = clamp((this.lift - tip.gap) / (this.lift - this.contact), 0, 1)
    const scale = tip.palm * closed * Math.min(1, 0.15 / Math.hypot(this.shift.x, this.shift.y))
    return { x: tip.x - scale * this.shift.x, y: tip.y - scale * this.shift.y }
  }
}
