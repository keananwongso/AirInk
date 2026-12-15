import { distance } from '../motion.ts'
import { targets, type Trial } from './protocol.ts'

// Arrival is a prompt change only. Keep the full timed trial, including the lift.
export function starPrompt(trial: Trial) {
  const { end } = targets(trial)
  if (!end) return
  const { frames, keys, cue } = trial
  const last = frames.at(-1)
  if (!last || (!keys && last.pinch === null)) return
  const down = keys ? !!keys.at(-1)?.[1] : last.pinch
  const reached = frames.some((f) => distance(f, end) <= 65)
  if (!reached) return
  if (down) return 'releaseStar'
  if (cue === 'point') return 'stayOpen'
  const drew = keys ? keys.length > 0 : frames.some((f) => f.pinch)
  return drew ? 'lifted' : 'missed'
}
