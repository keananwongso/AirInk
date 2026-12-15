import type { Landmark } from '../camera.ts'
import { distance, type Point } from '../motion.ts'
import { relativeLandmarks } from '../recording.ts'

export const plane = { width: 1000, height: 500 }
export const gain = 4
export const strength = 0.75
export const plus = { x: 415, y: 250 }
export const six = { x: 775, y: 250 }
export const onPlus = (point: Point) => distance(point, plus) <= 75
export type Cue = 'point' | 'line' | 'digits' | 'sum'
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
export type Frame = {
  ms: number
  x: number
  y: number
  hand: number[]
  gap: boolean
  pinch: boolean | null
}
export type Trial = Task & {
  order: number
  frames: Frame[]
  keys: [number, boolean][] | null
}

// A Space release between camera frames also ends the stroke.
export function strokes(trial: Trial) {
  const groups: Frame[][] = []
  let key = 0
  let held = false
  let drawing = false
  for (const f of trial.frames) {
    const keys = trial.keys
    while (keys && key < keys.length && keys[key][0] <= f.ms) {
      held = keys[key++][1]
      if (!held) drawing = false
    }
    if (f.gap) drawing = false
    const down = keys ? held : f.pinch === true
    if (down) {
      if (!drawing) groups.push([])
      groups.at(-1)!.push(f)
    }
    drawing = down
  }
  return groups
}

export function inkPath(trial: Trial) {
  return strokes(trial)
    .map((group) =>
      group.map(({ x, y }, i) => (i ? 'L' + x + ' ' + y : 'M' + x + ' ' + y + 'l0.01 0')).join(''),
    )
    .join('')
}

// A prompt is only a weak label. Flag obvious misses for the participant
// instead of silently treating an unmoving hand as an intended stroke.
export function warning(trial: Trial) {
  const { frames, keys, cue } = trial
  const { end } = targets(trial)
  if (end && !frames.some((f) => distance(f, end) <= 120)) return 'Missed the star'
  if (!end && !frames.some((f) => distance(f, frames[0]) >= 45)) return 'Very little movement'
  const lines = strokes(trial)
  const ink = lines.flat()
  let plusTime = -1
  if (cue === 'sum') {
    const first = frames.findIndex(
      (f) => onPlus(f) && (keys ? !ink.includes(f) : f.pinch === false),
    )
    if (first === -1) return 'Missed the plus sign'
    plusTime = frames[first].ms
    if (ink.some((f) => f.ms <= plusTime)) return 'Ink before the plus'
    if (!frames.some((f, i) => i > first && distance(f, six) <= 180)) return 'Missed the 6'
  }
  if (keys && cue !== 'point' && !keys.length) return 'No Space press'
  if (keys && cue === 'point' && keys.length) return 'Space while pointing'
  if (cue === 'point' && ink.length) return 'Ink while pointing'
  if (cue !== 'point') {
    if (!ink.length) return 'No ink'
    const substantial = lines.filter((line) => line.some((p) => distance(p, line[0]) > 30))
    if (!substantial.length) return 'Very little ink'
    if (
      end &&
      !substantial.some(
        (line) =>
          distance(line[0], targets(trial).start) <= 120 &&
          line.some((p) => distance(p, end) <= 120),
      )
    )
      return 'Incomplete line'
    if (cue === 'digits' && substantial.length < 2) return 'Check both digits'
    if (cue === 'sum') {
      if (
        !substantial.some((line) => {
          const near = line.filter((p) => distance(p, six) <= 180)
          return (
            line[0].ms > plusTime &&
            distance(line[0], line.at(-1)!) < 110 &&
            (['x', 'y'] as const).every(
              (axis) =>
                near.some((p) => p[axis] < six[axis] - 30) &&
                near.some((p) => p[axis] > six[axis] + 30),
            )
          )
        })
      )
        return 'Check the circle'
    }
  }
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
  track(
    t: number,
    point: Point,
    sample: Point,
    hand: Landmark[],
    aspect: number,
    observed: boolean | null,
  ) {
    const dt = t - this.last
    if (dt <= 0 || this.complete) return
    if (dt > 180) this.lost()
    const gap = this.interrupted
    this.last = t
    this.interrupted = false
    const frames = this.trial.frames
    const previous = frames.at(-1)
    const awaitingOpen = previous?.pinch === null && observed !== false
    const pinch = this.trial.bonus || gap || awaitingOpen ? null : observed
    const open = this.trial.bonus ? !this.trial.keys?.at(-1)?.[1] : pinch === false
    if (!this.running) {
      if (!open || distance(point, targets(this.trial).start) > 70) this.dwell = 0
      else if (!gap) this.dwell += dt
      if (this.dwell < 900) return
      this.started = t
      this.origin = sample
    } else if (!gap) this.elapsed += dt
    const ms = Math.round(t - this.started!)
    // Bound storage on high refresh-rate cameras. Preserve the first frame after a gap.
    const plusHit = this.trial.cue === 'sum' && !this.circling && open && onPlus(point)
    if (
      previous &&
      !gap &&
      !plusHit &&
      pinch === previous.pinch &&
      ms - previous.ms < 25 &&
      !this.complete
    )
      return
    if (plusHit) this.circling = true
    frames.push({
      ms,
      pinch,
      gap: !frames.length || gap,
      x: Math.round(point.x * 10) / 10,
      y: Math.round(point.y * 10) / 10,
      hand: relativeLandmarks(hand, aspect, this.origin!),
    })
  }
}
