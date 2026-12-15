import type { Landmark } from '../camera.ts'
import { distance, type Point } from '../motion.ts'
import { relativeLandmarks } from '../recording.ts'

export const plane = { width: 1000, height: 500 }
export const gain = 4
export const strength = 0.75
export const prompts = {
  point: ['Point to the star.', 'Show someone where the star is with your finger.'],
  line: ['Draw a line to the star.', 'Imagine your finger is a pen. Make one straight stroke.'],
  digits: ['Write 12 in the air.', 'Write the 1 and the 2 side by side with your fingertip.'],
  sum: ['Point to the plus sign.', 'Move the blue dot onto the highlighted +.'],
}
export const plus = { x: 415, y: 250 }
export const six = { x: 775, y: 250 }
export const onPlus = (point: Point) => distance(point, plus) <= 75
export type Cue = keyof typeof prompts
export type Route = 'across' | 'diagonal' | 'free'
export type Task = { cue: Cue; route: Route; reverse: boolean; bonus: boolean }
export function tasks(bonus = false): Task[] {
  const result: Task[] = []
  const routes: Route[] = bonus ? ['across'] : ['across', 'diagonal']
  if (Math.random() < 0.5) routes.reverse()
  const pointFirst = Math.random() < 0.5
  for (const [i, route] of routes.entries()) {
    const reverse = Math.random() < 0.5
    const order: Cue[] = pointFirst === (i === 0) ? ['point', 'line'] : ['line', 'point']
    for (const cue of order) result.push({ cue, route, reverse, bonus })
  }
  if (!bonus) result.push({ cue: 'digits', route: 'free', reverse: false, bonus })
  result.push({ cue: 'sum', route: 'free', reverse: false, bonus })
  return result
}
export function targets({ route, reverse, cue }: Task) {
  if (route === 'free') return { start: cue === 'sum' ? { x: 250, y: 375 } : { x: 350, y: 250 } }
  const dy = route === 'diagonal' ? 105 : 0
  const left = { x: 285, y: 250 + dy },
    right = { x: 715, y: 250 - dy }
  return reverse ? { start: right, end: left } : { start: left, end: right }
}

// Capture contains no video, no absolute camera position and no model predictions.
// ms is wall time since the go cue. The timer only runs during tracked intervals.
export type Frame = { ms: number; x: number; y: number; hand: number[]; gap: boolean }
export type Trial = Task & {
  order: number
  frames: Frame[]
  keys: [number, boolean][] | null
}

// A prompt is only a weak label. Flag obvious misses for the participant
// instead of silently treating an unmoving hand as an intended stroke.
export function warning(trial: Trial) {
  const { frames, keys, cue } = trial
  const { end } = targets(trial)
  if (end && !frames.some((f) => distance(f, end) <= 120)) return 'Missed the star'
  if (!end && !frames.some((f) => distance(f, frames[0]) >= 45)) return 'Very little movement'
  if (cue === 'sum') {
    const first = frames.findIndex(onPlus)
    if (first === -1) return 'Missed the plus sign'
    if (!frames.some((f, i) => i > first && distance(f, six) <= 180)) return 'Missed the 6'
  }
  if (keys && cue !== 'point' && !keys.length) return 'No Space press'
  if (keys && cue === 'point' && keys.length) return 'Space while pointing'
  if (frames.filter((f) => f.gap).length > 4) return 'Tracking interrupted'
  return ''
}

export class Attempt {
  trial: Trial
  duration: number
  last = -1
  elapsed = 0
  dwell = 0
  started?: number
  origin?: Point
  interrupted = true
  circling = false
  constructor(task: Task, order: number) {
    this.duration = task.route === 'free' ? 7000 : 5000
    this.trial = { ...task, order, frames: [], keys: task.bonus ? [] : null }
  }
  get complete() {
    return this.elapsed >= this.duration
  }
  get running() {
    return this.started !== undefined
  }
  lost() {
    this.dwell = 0
    this.interrupted = true
  }
  key(t: number, down: boolean) {
    const keys = this.trial.keys
    if (!keys || this.started === undefined || t < this.started || this.complete) return
    if ((keys.at(-1)?.[1] ?? false) !== down) keys.push([Math.round(t - this.started), down])
  }
  track(t: number, point: Point, sample: Point, hand: Landmark[], aspect: number) {
    const dt = t - this.last
    if (dt <= 0 || this.complete) return
    if (dt > 180) this.lost()
    const gap = this.interrupted
    this.last = t
    this.interrupted = false
    if (!this.running) {
      if (distance(point, targets(this.trial).start) > 70) this.dwell = 0
      else if (!gap) this.dwell += dt
      if (this.dwell < 900) return
      this.started = t
      this.origin = sample
    } else if (!gap) this.elapsed += dt
    const frames = this.trial.frames
    const ms = Math.round(t - this.started!)
    // Bound storage on high refresh-rate cameras. Preserve the first frame after a gap.
    if (frames.length && !gap && ms - frames.at(-1)!.ms < 25 && !this.complete) return
    if (this.trial.cue === 'sum' && onPlus(point)) this.circling = true
    frames.push({
      ms,
      gap: !frames.length || gap,
      x: Math.round(point.x * 10) / 10,
      y: Math.round(point.y * 10) / 10,
      hand: relativeLandmarks(hand, aspect, this.origin!),
    })
  }
}
