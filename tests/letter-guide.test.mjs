import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LetterGuide, LetterSpacing } from '../src/letter-guide.ts'
import { pointBounds } from '../src/motion.ts'

const stem = (x, y) => [0, 1, 2, 3, 4, 5, 6].map((i) => ({ x: x + 1.25 * i, y: y + 5 * i }))
test('near-vertical strokes stand upright and meet the same baseline without editing measurements', () => {
  const guide = new LetterGuide()
  const first = stem(0, 10),
    second = stem(25, 15)
  const saved = structuredClone([first, second])
  const a = guide.finish(first, 1000),
    b = guide.finish(second, 1350)
  assert.equal(a[0].x, a.at(-1).x)
  assert.equal(b[0].x, b.at(-1).x)
  assert.equal(a.at(-1).y, b.at(-1).y)
  assert.deepEqual([first, second], saved)
})
test('holds the shoulder of a compound stroke and preserves a loop', () => {
  const guide = new LetterGuide()
  const shoulder = [
    { x: 9, y: 24 },
    { x: 15, y: 23 },
    { x: 20, y: 30 },
  ]
  const aligned = guide.finish([...stem(0, 0), ...shoulder], 1000)
  assert.deepEqual(aligned.slice(-3), shoulder)
  assert.equal(aligned[0].x, aligned[1].x)
  const loop = [
    { x: 35, y: 19 },
    { x: 29, y: 24 },
    { x: 35, y: 32 },
    { x: 42, y: 26 },
    { x: 35, y: 19 },
  ]
  assert.deepEqual(
    guide.finish(loop, 1400),
    loop.map((p) => ({ ...p, y: p.y - 2 })),
  )
})
test('leaves dots and diagonals untouched, resets the writing line across time and space', () => {
  const g = new LetterGuide()
  for (const pts of [[{ x: 1, y: 5 }], stem(0, 0).map((p) => ({ x: p.y, y: p.y }))]) {
    g.reset()
    assert.deepEqual(g.finish(pts, 0), pts)
  }
  g.reset()
  g.finish(stem(0, 0), 0)
  assert.equal(g.finish(stem(20, 8), 3500).at(-1).y, 38)
  assert.equal(g.finish(stem(300, 0), 3800).at(-1).y, 30)
  assert.equal(g.finish(stem(320, 100), 4000).at(-1).y, 130)
})
test('a narrow closed loop with a straight left edge stays a loop', () => {
  const points = [
    { x: 0, y: 0 },
    { x: 0, y: 8 },
    { x: 0, y: 15 },
    { x: 0, y: 25 },
    { x: 2, y: 26 },
    { x: 3, y: 5 },
    { x: 0, y: 0 },
  ]
  assert.deepEqual(new LetterGuide().finish(points, 1000), points)
})
test('a short hover before the top of a stem does not change its slope', () => {
  const pen = stem(0, 0).map((p) => ({ x: p.y * 0.36, y: p.y }))
  const result = new LetterGuide().finish([{ x: 0, y: 2 }, ...pen], 0)
  assert.equal(result.length, 2)
  assert.equal(result[0].x, result[1].x)
  assert.equal(result[0].y, 0)
})
test('repeating a letter in the same spot advances consistently without moving the source points', () => {
  const spacing = new LetterSpacing()
  const points = stem(20, 10),
    original = structuredClone(points)
  const a = pointBounds(spacing.finish(points, 3, false))
  const next = spacing.nextX
  const b = pointBounds(spacing.finish(points, 3, false))
  const c = pointBounds(spacing.finish(points, 3, false))
  assert.ok(b.left > a.right && c.left > b.right)
  assert.equal(b.left, next)
  assert.ok(Math.abs(c.left - b.left - (b.left - a.left)) < 1e-8)
  assert.deepEqual(points, original)
  spacing.reset()
  assert.equal(spacing.nextX, undefined)
  assert.deepEqual(spacing.finish(points, 3, false), original)
})
test('a backwards loop fits its column and an extra stroke stays on the same letter', () => {
  const spacing = new LetterSpacing()
  spacing.finish(stem(0, 0), 3, false)
  const start = spacing.nextX
  const backwards = [
    { x: start, y: 2 },
    { x: start - 10, y: 10 },
    { x: start + 5, y: 13 },
    { x: start, y: 2 },
  ]
  const loop = pointBounds(spacing.finish(backwards, 3, true))
  assert.equal(loop.left, start)
  assert.equal(spacing.nextX, undefined)
  const dot = [{ x: start + 3, y: 0 }]
  assert.deepEqual(spacing.finish(dot, 3, false), dot)
  assert.ok(spacing.nextX > loop.right)
})
