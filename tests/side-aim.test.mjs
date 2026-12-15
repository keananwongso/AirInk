import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HandMotion, measure } from '../src/motion.ts'
import { SideAim } from '../src/side-aim.ts'

function pointing() {
  const hand = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.75 }))
  hand[17].x = 0.625
  hand[6].y = 0.5
  hand[7].y = 0.375
  hand[8].y = 0.25
  return hand
}

test('stabilized aim reduces isolated tip motion and follows joint movement', () => {
  const aim = new SideAim()
  const hand = pointing()
  const point = method => aim.point(method, measure(hand, 1, 0), hand, 1)
  const start = point('Stabilized')
  hand[8].x += 0.0125
  assert.ok(Math.abs(point('Fingertip').x - 351) < 1e-6)
  assert.ok(Math.abs(start.x - point('Stabilized').x - 4.5) < 1e-6)
  for (const i of [6, 7]) hand[i].x += 0.0125
  assert.ok(Math.abs(start.x - point('Stabilized').x - 9) < 1e-6)
})

test('compensation cancels a learned finger shift, preserves pen edges and tracks translation', () => {
  const aim = new SideAim()
  const sample = (x, gap, t = 0) => ({ x, y: 50, gap, t, palm: 100 })
  aim.fit(
    Array.from({ length: 12 }, (_, i) => sample(i ? 0.08 : 0.31, 0.1)),
    Array.from({ length: 12 }, () => sample(0, 0.3)),
  )
  for (const method of ['Fingertip', 'Stabilized', 'Compensated']) {
    const motion = new HandMotion()
    let t = 0
    function frame(x, gap) {
      const tip = sample(x, gap, t += 33)
      const target = aim.point(method, tip, pointing(), 1)
      const p = motion.frame(tip, 1, 0, 1440, 900, { close: 0.15, release: 0.25, tremor: 1 },
        undefined, target)
      assert.equal(motion.raw.x, x)
      return [p.x, motion.pinch.down]
    }
    assert.deepEqual(frame(100, 0.3), [720, false])
    assert.equal(frame(108, 0.1)[1], false)
    const held = frame(108, 0.1)
    assert.equal(held[1], true)
    if (method === 'Compensated') {
      assert.equal(held[0], 720)
      assert.deepEqual(frame(118, 0.1), [730, true])
      assert.deepEqual(frame(110, 0.3), [730, false])
    } else assert.equal(frame(100, 0.3)[1], false)
  }
})
