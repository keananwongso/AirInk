import { calibrate, defaults, quantile, type Sample } from '../motion.ts'

// Estimate poses from camera measurements, independently of cursor smoothing.
// Twelve matching samples can include brief interruptions or up to four outliers.
export class PinchSetup {
  phase: 'open' | 'touch' | 'release' | 'retry' | 'done' = 'open'
  profile = defaults
  private open: Sample[] = []
  private window: Sample[] = []
  private touchLimit = 0
  progress = 0

  next(sample: Sample) {
    if (this.phase === 'retry' || this.phase === 'done') return ''
    if (sample.palm < 18) return 'Move your hand closer to the camera.'
    const opening = this.phase === 'open'
    const touching = this.phase === 'touch'
    const matches = (s: Sample) =>
      opening ? s.gap >= 0.35 : touching ? s.gap <= this.touchLimit : s.gap >= this.profile.release
    const needed = this.phase === 'release' ? 4 : 12
    this.window.push(sample)
    this.window = this.window.slice(-(needed + 4)).filter((s) => sample.t - s.t <= 3000)
    const held = this.window.filter(matches)
    this.progress = ((opening ? 0 : touching ? 1 : 2) + Math.min(1, held.length / needed)) / 3
    if (!matches(sample)) {
      return touching
        ? 'Bring the two dots together. Turn your palm toward the camera.'
        : 'Spread the two dots apart. Keep your palm facing the camera.'
    }
    if (held.length < needed) return 'Got it. Hold still…'
    this.window = []
    if (opening) {
      this.open = held
      this.touchLimit = Math.min(
        0.4,
        quantile(
          held.map((s) => s.gap),
          0.5,
        ) * 0.6,
      )
      this.phase = 'touch'
      return 'Now bring the two dots together.'
    }
    if (touching) {
      const result = calibrate(this.open, held)
      this.open = []
      if (!result) {
        this.phase = 'retry'
        return 'Try a wider opening or skip setup.'
      }
      this.profile = result
      this.phase = 'release'
      return 'Now separate the dots again.'
    }
    this.phase = 'done'
    return ''
  }
}
