import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HandMotion, measure } from '../src/motion.ts'
import { SideSetup, sideGap } from '../src/side-pinch.ts'
import { PinchSetup } from '../src/study/pinch-setup.ts'

function pointing() {
  const hand = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.75 }))
  hand[17].x = 0.625
  hand[6].y = 0.5
  hand[7].y = 0.375
  hand[8].y = 0.25
  return hand
}

test('side contact follows the finite middle segment in aspect-correct camera space', () => {
  const hand = pointing()
  const gap = () => sideGap(hand, 2, measure(hand, 2, 0).palm)
  hand[4] = { x: 0.5, y: 0.44 }
  assert.equal(gap(), 0)
  hand[4].x += 0.0625
  assert.equal(gap(), 0.5)
  hand[4] = hand[8]
  assert.equal(gap(), 0.5)
  hand[4] = hand[7]
  assert.equal(gap(), 0)
  hand[6] = hand[7]
  assert.equal(gap(), undefined)
})

test('thumb movement alone draws and lifts without moving the cursor or arming after loss', () => {
  const hand = pointing()
  const setup = new PinchSetup()
  const motion = new HandMotion()
  let t = 0
  function sample(x) {
    hand[4] = { x, y: 0.44 }
    const s = measure(hand, 1, (t += 33))
    assert.ok(s.gap > 1) // Tip pinch stays open.
    return { ...s, gap: sideGap(hand, 1, s.palm) }
  }
  const open = 0.575
  const closed = 0.51
  for (const x of [open, closed, open]) {
    for (let i = 0; i < 12; i++) setup.next(sample(x))
  }
  assert.equal(setup.phase, 'done')
  function draw(x) {
    const p = motion.frame(sample(x), 1, 0.75, 1440, 900, setup.profile)
    assert.deepEqual(p, { x: 720, y: 450 })
    return motion.pinch.down
  }
  assert.deepEqual([open, closed, closed, open, closed, closed].map(draw),
    [false, false, true, false, false, true])
  motion.reset()
  assert.deepEqual([closed, closed, open, closed, closed].map(draw), [false, false, false, false, true])
})

test('Side learns a small lift between letters even after a wide opening', () => {
  const setup = new SideSetup()
  const knuckle = { x: 0, y: 100 }
  const motion = new HandMotion()
  let t = 0
  const sample = gap => ({ x: 0, y: 0, t: (t += 33), palm: 100, gap })
  const hold = gap => {
    for (let i = 0; i < 12; i++) setup.next(sample(gap), knuckle)
  }
  hold(0.75)
  for (let i = 0; i < 12; i++) setup.next(sample(0.3 - i * 0.02), knuckle)
  assert.equal(setup.phase, 'touch', 'a moving thumb is not a held contact')
  hold(0.08)
  hold(0.11)
  assert.equal(setup.phase, 'release')
  setup.next(sample(0.7), knuckle) // A single noisy frame must not set the release threshold.
  hold(0.26)
  assert.equal(setup.phase, 'verify')
  const feed = (...gaps) => gaps.forEach(gap => setup.next(sample(gap), knuckle))
  feed(0.08, 0.08, 0.26, 0.08, 0.08)
  assert.equal(setup.taps, 0, 'a single high frame is not a verified lift')
  t += 300
  feed(0.26, 0.26)
  assert.equal(setup.taps, 0, 'loss is not a verified lift')
  for (let i = 0; i < 2; i++) feed(0.08, 0.08, 0.26, 0.26)
  assert.equal(setup.phase, 'verify')
  assert.equal(setup.taps, 2)
  feed(0.08, 0.08, 0.26, 0.26)
  assert.equal(setup.phase, 'done')
  const draw = gap => {
    motion.frame(sample(gap), 1, 0.75, 1440, 900, setup.profile)
    return motion.pinch.down
  }
  assert.deepEqual(
    [0.26, 0.08, 0.08, 0.11, 0.26, 0.21, 0.21, 0.08, 0.08].map(draw),
    [false, false, true, true, false, false, false, false, true],
  )
})

test('Side cannot combine a touch before tracking loss with a later lift', () => {
  const setup = new SideSetup()
  let t = 0
  const hold = gap => {
    for (let i = 0; i < 12; i++) {
      setup.next({ t: t += 33, x: 100, y: 50, palm: 100, gap }, { x: 100, y: 100 })
    }
  }
  hold(0.75)
  hold(0.08)
  assert.equal(setup.phase, 'release')
  setup.interrupt()
  assert.equal(setup.phase, 'touch')
  hold(0.08)
  hold(0.26)
  assert.equal(setup.phase, 'verify')
})

test('Side guide distinguishes an open thumb, missed touch and insufficient lift', () => {
  const setup = new SideSetup()
  let t = 0
  function hold(gap) {
    for (let i = 0; i < 12; i++) {
      t += 33
      setup.next({ t, x: 100, y: 50, palm: 100, gap }, { x: 100, y: 100 })
    }
    return setup.hint
  }
  assert.equal(hold(0.12), 'Spread your thumb')
  hold(0.75)
  assert.equal(hold(0.75), 'Move your thumb closer')
  hold(0.08)
  assert.equal(hold(0.10), 'Lift a little farther')
  assert.equal(hold(0.26), '')
  assert.equal(setup.phase, 'verify')
})
