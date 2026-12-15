// Run locally with node scripts/replay.mjs <Motion Lab files...>. No camera or storage.
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { AutoPen, autoVersion } from '../src/auto.ts'
import { HandMotion, defaults } from '../src/motion.ts'

const paths = process.argv.slice(2)
if (!paths.length) throw Error('Pass one or more Motion Lab JSON exports.')
const empty = () => ({ hits: 0, extra: 0, missed: 0 })
const recorded = empty(),
  replayed = empty()
const rows = []
function report(file, engine, scores, total) {
  for (const field of Object.keys(scores)) total[field] += scores[field]
  const { hits, extra, missed } = scores
  const pct = (n) => (n ? Math.round((100 * hits) / n) + '%' : '—')
  rows.push({ file, engine, ...scores, precision: pct(hits + extra), recall: pct(hits + missed) })
}
function count(scores, label, ink) {
  if (ink) label ? scores.hits++ : scores.extra++
  else if (label) scores.missed++
}
for (const path of paths) {
  const file = basename(path)
  const clip = JSON.parse(readFileSync(path, 'utf8'))
  const { frames, tremor, strength } = clip
  if (
    clip.version !== 1 ||
    !Array.isArray(frames) ||
    !Number.isFinite(tremor) ||
    !Number.isFinite(strength)
  )
    throw Error('Expected a Motion Lab export in ' + file)
  const profile = { ...defaults, tremor }
  const motion = new HandMotion(),
    pen = new AutoPen()
  motion.cursor = { x: 130, y: 70 }
  const accepted = new Set()
  for (const [i, f] of frames.entries()) {
    if (f === null) {
      motion.reset()
      pen.reset()
      continue
    }
    const {
      ms: t,
      tip: [x, y],
      wrist: [wx, wy],
      palm,
    } = f
    if (
      ![x, y, wx, wy, t, palm].every(Number.isFinite) ||
      typeof f.space !== 'boolean' ||
      typeof f.auto !== 'boolean'
    )
      throw Error('Invalid frame ' + i + ' in ' + file)
    const s = { x, y, t, palm, gap: 1 },
      wrist = { x: wx, y: wy }
    const point = motion.frame(s, 1440 / 500, strength, 500, 140, profile, wrist)
    if (!point) {
      pen.reset()
      continue
    }
    // Never expose the recorded decision or the Space label to the detector.
    for (const mark of pen.next({ s, wrist, point, i }, tremor, !!motion.suspect)) accepted.add(mark.i)
  }
  const before = empty(),
    after = empty()
  frames.forEach((f, i) => {
    if (f === null) return
    count(before, f.space, f.auto)
    count(after, f.space, accepted.has(i))
  })
  report(file, 'recorded v' + (clip.autoVersion ?? 1), before, recorded)
  report(file, 'replay v' + autoVersion, after, replayed)
}
if (paths.length > 1) {
  report('All', 'recorded', recorded, empty())
  report('All', 'replay v' + autoVersion, replayed, empty())
}
console.table(rows)
