import { autoVersion } from './auto.ts'
import { cameraPoint, type Point, type Profile, type Sample } from './motion.ts'

export type Observation = {
  mode: string
  point: Point
  pen: boolean
  space?: boolean
  auto?: boolean
  confirmed?: { s: Sample }[]
  state?: string
  profile: Profile
  strength: number
  gain: number
  tool: string
  guided?: boolean
  inPlace?: boolean
}

type Frame = {
  ms: number
  breakBefore: boolean
  // Screen cursor in CSS pixels relative to the first point in this clip.
  x: number
  y: number
  // 21 mirrored xyz landmarks, in 720-height units relative to first tip.
  hand: number[]
  palm: number
  gap: number
  pen: boolean
  space: boolean | null
  auto: boolean | null
  state: string | null
  correction: boolean | null
}

export type Clip = {
  id: string
  autoVersion?: number
  created: number
  mode: string
  tool: string
  profile: Profile
  strength: number
  gain: number
  guided: boolean
  inPlace: boolean
  frames: Frame[]
}

const round = (x: number) => Math.round(x * 100) / 100
export function relativeLandmarks(hand: Point[], aspect: number, origin: Point) {
  return hand.flatMap((p: Point & { z?: number }) => {
    const q = cameraPoint(p, aspect)
    return [round(q.x - origin.x), round(q.y - origin.y), round((p.z ?? 0) * aspect * 720)]
  })
}

export class Segment {
  clip: Clip
  start: Sample
  origin: Point
  gap = false
  constructor(s: Sample, obs: Observation) {
    this.start = s
    this.origin = obs.point
    const { mode, tool, profile, strength, gain } = obs
    this.clip = {
      id: crypto.randomUUID(),
      autoVersion: obs.auto === undefined ? undefined : autoVersion,
      created: Date.now(),
      mode,
      tool,
      profile: { close: profile.close, release: profile.release, tremor: profile.tremor },
      strength,
      gain,
      guided: !!obs.guided,
      inPlace: !!obs.inPlace,
      frames: [],
    }
  }
  changed(s: Sample, obs: Observation) {
    const c = this.clip
    return (
      c.mode !== obs.mode ||
      c.guided !== !!obs.guided ||
      c.inPlace !== !!obs.inPlace ||
      c.tool !== obs.tool ||
      c.gain !== obs.gain ||
      c.strength !== obs.strength ||
      s.t - this.start.t > 60000 ||
      c.frames.length >= 2000
    )
  }
  append(s: Sample, hand: Point[], aspect: number, obs: Observation) {
    const frames = this.clip.frames
    const ms = round(s.t - this.start.t)
    const previous = frames.at(-1)
    frames.push({
      ms,
      breakBefore: !previous || this.gap || ms - previous.ms > 180,
      x: round(obs.point.x - this.origin.x),
      y: round(obs.point.y - this.origin.y),
      hand: relativeLandmarks(hand, aspect, this.start),
      palm: round(s.palm),
      gap: round(s.gap),
      pen: obs.pen,
      space: obs.space ?? null,
      auto: obs.auto ?? null,
      state: obs.state ?? null,
      correction: null,
    })
    this.gap = false
    // Auto can commit several earlier points at once. Backfill the outcome
    // without altering the original live state, key label or user correction.
    if (obs.confirmed?.length) {
      const from = round(obs.confirmed[0].s.t - this.start.t)
      for (let i = frames.length - 1; i >= 0 && frames[i].ms >= from; i--) {
        frames[i].auto = true
        if (obs.mode === 'Auto') frames[i].pen = obs.pen
        if (frames[i].breakBefore) break
      }
    }
  }
}

export function correct(clip: Clip, from: number, to: number, value: boolean | null) {
  for (let i = from; i <= to; i++) clip.frames[i].correction = value
}
export function outcomes(clip: Clip) {
  let marked = 0,
    extra = 0,
    missed = 0
  for (const f of clip.frames) {
    if (f.correction === null) continue
    marked++
    if (f.pen && !f.correction) extra++
    if (!f.pen && f.correction) missed++
  }
  return { marked, extra, missed }
}
