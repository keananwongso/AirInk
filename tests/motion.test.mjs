import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HandMotion, measure, calibrate } from '../src/motion.ts'

function hand(x, ratio = 0.8) {
  const points = Array(21).fill({ x: 0, y: 0 })
  points[5] = { x: 0.25, y: 0.6 }
  points[17] = { x: 0.35, y: 0.6 }
  points[8] = { x, y: 0.5 }
  points[4] = { x: x + 0.1 * ratio, y: 0.5 }
  return points
}
function feed() {
  let t = 0
  const motion = new HandMotion()
  return {
    motion,
    frame: (x, ratio, smooth = 0) =>
      motion.frame(measure(hand(x, ratio), 1, (t += 33)), 4, smooth, 1440, 900),
  }
}
test('small mirrored movement is amplified relative to any starting hand position', () => {
  const { frame } = feed()
  assert.deepEqual(frame(0.8), { x: 720, y: 450 })
  assert.ok(Math.abs(frame(0.79).x - 748.8) < 0.001)
})
test('smoothing suppresses tremor but preserves accumulated small movements', () => {
  const { frame } = feed()
  frame(0.5)
  for (let n = 0; n < 20; n++) assert.equal(frame(0.5 + (-1) ** n * 0.001, 0.8, 0.6).x, 720)
  let next
  for (let n = 1; n <= 20; n++) next = frame(0.5 - n * 0.001, 0.8, 0.6)
  assert.ok(next.x > 765)
})
test('pinch requires open fingers first and uses a separate release threshold', () => {
  const { frame, motion } = feed()
  for (const [ratio, expected] of [
    [0.2, false],
    [0.6, false],
    [0.29, false],
    [0.29, true],
    [0.4, true],
    [0.55, false],
    [0.39, false],
  ]) {
    frame(0.5, ratio)
    assert.equal(motion.pinch.down, expected)
  }
})
test('implausible jumps lift the pen, preserve cursor position and disarm pinch', () => {
  const { frame, motion } = feed()
  frame(0.5)
  frame(0.52, 0.2)
  const last = frame(0.52, 0.2)
  assert.equal(frame(0.95, 0.2), undefined)
  assert.equal(motion.pinch.down, false)
  assert.deepEqual(frame(0.95, 0.2), last)
  assert.equal(motion.pinch.down, false)
  motion.reset(true)
  assert.deepEqual(frame(0.7), { x: 720, y: 450 })
})

test('calibration follows the user’s gap and measures hand noise, excluding outliers', () => {
  const group = (ratio) =>
    Array.from({ length: 30 }, (_, i) =>
      measure(hand(0.4 + 0.003 * (i % 2), i === 0 ? 2 : ratio), 1, i * 33),
    )
  const open = group(0.6),
    closed = group(0.35)
  const profile = calibrate(open, closed)
  assert.ok(profile.close > 0.35 && profile.release < 0.6 && profile.close < profile.release)
  assert.ok(Math.abs(profile.tremor - 2.16) < 0.01)
  assert.equal(calibrate(closed, open), undefined)
  assert.equal(calibrate(open, group(0.58)), undefined)
  assert.equal(calibrate(open.slice(0, 4), closed), undefined)
  const motion = new HandMotion()
  let t = 0
  let transitions = 0
  for (const ratio of [0.6, 0.36, 0.35, 0.37, 0.51, 0.6, 0.6, 0.35, 0.35, 0.6, 0.35, 0.35, 0.6]) {
    const before = motion.pinch.down
    motion.frame(measure(hand(0.4, ratio), 1, (t += 33)), 1, 0.6, 1440, 900, profile)
    if (before && !motion.pinch.down) transitions++
  }
  assert.equal(transitions, 3)
})
test('a single displaced reading cannot create a long spike or a stray pinch', () => {
  const { motion, frame } = feed()
  const p = frame(0.5)
  assert.deepEqual(frame(0.55, 0.2), p)
  assert.deepEqual(frame(0.5), p)
  assert.equal(motion.pinch.down, false)
})
test('default write sensitivity makes the same letter four times smaller than sketch', () => {
  const write = new HandMotion(),
    sketch = new HandMotion()
  for (let i = 0; i < 35; i++) {
    const p = measure(hand(0.5 - i * 0.002), 1, 33 * i)
    write.frame(p, 1, 0.6, 1440, 900)
    sketch.frame(p, 4, 0.6, 1440, 900)
  }
  assert.ok(write.cursor.x > 750)
  assert.ok(Math.abs((sketch.cursor.x - 720) / (write.cursor.x - 720) - 4) < 0.01)
})
