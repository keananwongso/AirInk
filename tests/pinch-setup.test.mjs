import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PinchSetup } from '../src/study/pinch-setup.ts'
import { Pinch } from '../src/motion.ts'

const sample = (t, gap) => ({ x: 0, y: 0, palm: 80, t, gap })

test('a narrow opening, slow camera and noisy frames still calibrate a usable pinch', () => {
  const setup = new PinchSetup()
  let t = 0
  for (const gap of [0.42, 0.16]) {
    for (let i = 0; i < 13; i++) setup.next(sample((t += 210), i === 7 ? 0.28 : gap))
  }
  assert.equal(setup.phase, 'release')
  const pinch = new Pinch()
  for (let i = 0; i < 4; i++) setup.next(sample((t += 210), 0.42))
  assert.equal(setup.phase, 'done')
  assert.equal(setup.progress, 1)
  assert.deepEqual(
    [0.42, 0.16, 0.16, 0.42].map((g) => pinch.next(g, setup.profile)),
    [false, false, true, false],
  )
})

test('closed fingers, a tiny hand and stale observations cannot complete open setup', () => {
  const setup = new PinchSetup()
  for (let t = 0; t < 20; t++) {
    setup.next(sample(t, 0.1))
    setup.next({ ...sample(t, 1), palm: 10 })
  }
  assert.equal(setup.progress, 0)
  for (let i = 0; i < 11; i++) setup.next(sample(100 + i * 40, 0.8))
  setup.next(sample(5000, 0.8))
  assert.equal(setup.phase, 'open')
  assert.ok(setup.progress < 0.05)
})
