import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Segment, correct, outcomes } from '../src/recording.ts'
import { defaults, measure } from '../src/motion.ts'
const hand = Array.from({ length: 21 }, (_, i) => ({ x: i / 50, y: i / 32, z: -i / 100 }))
const sample = (t) => measure(hand, 1, t)
const initial = {
  mode: 'Pinch',
  profile: defaults,
  point: { x: 425, y: 190 },
  tool: 'pen',
  strength: 0.6,
  gain: 1,
  pen: false,
}

test('Pinch includes hover, hand motion and gaps, with no automatic intent label', () => {
  const rec = new Segment(sample(0), initial)
  rec.append(sample(0), hand, 1, initial)
  rec.append(sample(33), hand, 1, { ...initial, pen: true, point: { x: 435, y: 185 } })
  rec.gap = true
  rec.append(sample(66), hand, 1, initial)
  const [a, b, c] = rec.clip.frames
  assert.deepEqual([a.breakBefore, b.breakBefore, c.breakBefore], [true, false, true])
  assert.equal(b.hand.length, 63)
  assert.deepEqual(b.hand.slice(24, 27), [0, 0, -57.6])
  assert.deepEqual([b.x, b.y, b.ms], [10, -5, 33])
  assert.equal(b.space, null)
  assert.equal(b.correction, null)
  assert.equal(b.auto, null)
  assert.equal(b.pen, true)
  correct(rec.clip, 0, 0, true)
  correct(rec.clip, 1, 1, false)
  assert.deepEqual(outcomes(rec.clip), { marked: 2, extra: 1, missed: 1 })
  assert.equal(b.pen, true)
  correct(rec.clip, 0, 1, null)
  assert.deepEqual(outcomes(rec.clip), { marked: 0, extra: 0, missed: 0 })
})
test('Auto backfills committed onset without rewriting lab reference or crossing tracking gaps', () => {
  for (const mode of ['Auto', 'Lab · hello']) {
    const rec = new Segment(sample(0), { ...initial, mode })
    for (const t of [0, 33, 66, 99]) {
      if (t === 33) rec.gap = true
      rec.append(sample(t), hand, 1, {
        ...initial,
        mode,
        state: t < 99 ? 'Checking' : 'Drawing',
        pen: t === 99,
        space: t === 99,
        auto: t === 99,
        confirmed: t === 99 ? [{ s: sample(0) }] : [],
      })
    }
    assert.deepEqual(
      rec.clip.frames.map((f) => f.auto),
      [false, true, true, true],
    )
    assert.equal(rec.clip.frames[1].pen, mode === 'Auto')
    assert.equal(rec.clip.frames[1].space, false)
    assert.equal(rec.clip.frames[1].state, 'Checking')
  }
})
test('recordings split when the mode, tool, settings or duration change', () => {
  const rec = new Segment(sample(0), initial)
  assert.equal(rec.changed(sample(33), initial), false)
  for (const patch of [
    { mode: 'Space' },
    { tool: 'marker' },
    { gain: 2 },
    { strength: 0.4 },
    { guided: true },
    { inPlace: true },
  ])
    assert.ok(rec.changed(sample(33), { ...initial, ...patch }))
  assert.ok(rec.changed(sample(60100), initial))
})
