import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AutoPen } from '../src/auto.ts'

function tracker(dt = 33) {
  const pen = new AutoPen()
  let t = 0
  function move(x = 0, wrist = 0, y = 0) {
    const s = { x, y, palm: 100, t: (t += dt), gap: 1 }
    return pen.next({ s, wrist: { x: wrist, y: 0 }, point: { x: x + 300, y: y + 300 } }, 1.8)
  }
  function rest(x = 0) {
    for (let i = 0; i < Math.ceil(200 / dt) + 1; i++) assert.equal(move(x + (i % 2)).length, 0)
    assert.equal(pen.state, 'Ready')
  }
  return { pen, move, rest }
}
test('a hand entering the frame and resting never leaves a dot', () => {
  const { move, rest } = tracker()
  for (let x = 0; x < 80; x += 5) assert.deepEqual(move(x), [])
  rest(80)
})
test('preserves the first segment, draws a loop, then lifts on rest at different rates', () => {
  for (const dt of [16, 33, 50, 66]) {
    const { pen, move, rest } = tracker(dt)
    rest()
    let marks = []
    for (let i = 1; i < 12; i++) marks.push(...move(i * dt * 0.14))
    assert.equal(pen.state, 'Drawing')
    assert.ok(marks[0].s.x <= 1)
    assert.ok(marks.length >= 11)
    const x = 11 * dt * 0.14
    for (let i = 0; i <= 32; i++)
      assert.equal(
        move(x + 15 * Math.sin((i * Math.PI) / 16), 0, 15 * (1 - Math.cos((i * Math.PI) / 16))).length,
        1,
      )
    for (let i = 0; i < Math.ceil(210 / dt); i++) move(x)
    assert.notEqual(pen.state, 'Drawing')
  }
})
test('moving the entire hand after a pause stays pen up', () => {
  const { move, rest } = tracker()
  rest()
  for (let i = 1; i < 20; i++) assert.equal(move(i * 5, i * 5).length, 0)
})
test('fast travel and resets discard tentative ink', () => {
  const { pen, move, rest } = tracker()
  rest()
  move(4)
  assert.equal(pen.state, 'Checking')
  pen.reset()
  assert.equal(move(100).length, 0)
  rest(100)
  for (let x = 105; x <= 120; x += 5) move(x)
  assert.equal(pen.state, 'Drawing')
  assert.equal(move(180).length, 0)
  assert.equal(pen.state, 'Hover')
})

test('a fast wrist-confirmed move repositions the cursor between independent strokes', async () => {
  const { HandMotion, defaults } = await import('../src/motion.ts')
  const motion = new HandMotion(),
    pen = new AutoPen()
  let t = 0
  function step(x, w) {
    const s = { x, y: 0, palm: 100, gap: 0.7, t: (t += 33) }
    const wrist = { x: w, y: 80 }
    const point = motion.frame(s, 1, 0.6, 1440, 900, defaults, wrist)
    return pen.next({ s, wrist, point }, defaults.tremor)
  }
  for (let i = 0; i < 10; i++) step(0, 0)
  for (let i = 1; i < 10; i++) step(4 * i, 0)
  assert.equal(pen.state, 'Drawing')
  for (let i = 0; i < 15; i++) step(36, 0)
  for (let i = 0; i < 15; i++) assert.deepEqual(step(106, 70), [])
  assert.ok(motion.cursor.x > 815)
  for (let i = 1; i < 10; i++) step(106 + 4 * i, 70)
  assert.equal(pen.state, 'Drawing')
})

test('a deliberate straight sweep can start from rest, but its return does not draw a connector', () => {
  const { pen, move, rest } = tracker()
  rest()
  const line = () => Array.from({ length: 10 }, (_, i) => move((i + 1) * 10, (i + 1) * 8)).flat()
  for (let pass = 0; pass < 2; pass++) {
    const marks = line()
    assert.equal(pen.state, 'Drawing')
    assert.ok(marks[0].s.x <= 1)
    assert.equal(marks.at(-1).s.x, 100)
    for (let k = 0; k < 6; k++) move(100, 80)
    assert.notEqual(pen.state, 'Drawing')
    for (let k = 9; k >= 0; k--) assert.deepEqual(move(10 * k, 8 * k), [])
    rest()
  }
})

test('a short rest is enough to start the next small letter without joining the two', () => {
  const { pen, move, rest } = tracker()
  rest()
  for (let x = 4; x <= 32; x += 4) move(x)
  assert.equal(pen.state, 'Drawing')
  for (let i = 0; i < 7; i++) move(32)
  assert.equal(pen.state, 'Ready')
  const next = [36, 40, 44, 48].flatMap((x) => move(x))
  assert.equal(pen.state, 'Drawing')
  assert.equal(next[0].s.x, 32)
})

test('a wrist-led reposition or hand withdrawal lifts a finger stroke', () => {
  for (const direction of [1, -1]) {
    const { pen, move, rest } = tracker()
    rest()
    for (let x = 4; x <= 32; x += 4) move(x)
    assert.equal(pen.state, 'Drawing')
    for (let k = 1; k <= 7; k++) move(32 + 6 * k, 6 * k * direction)
    assert.equal(pen.state, 'Hover')
  }
})

test('a quarantined sample cannot start ink and needs confirmation on the next letter', () => {
  const pen = new AutoPen()
  let t = 0,
    cursor = { x: 0, y: 40 }
  function frame(x, suspect = false) {
    const s = { t: (t += 33), x, y: 0, palm: 100, gap: 1 }
    if (!suspect) cursor = { x, y: 40 }
    return pen.next({ s, point: cursor, wrist: { x: 0, y: 100 } }, 1.8, suspect)
  }
  for (let i = 0; i < 10; i++) frame(0)
  assert.deepEqual(frame(50, true), [])
  assert.equal(pen.state, 'Hover')
  for (let i = 0; i < 10; i++) frame(0)
  for (let x = 4; x <= 32; x += 4) frame(x)
  for (let i = 0; i < 7; i++) frame(32)
  assert.deepEqual(frame(37), [])
  assert.equal(pen.state, 'Checking')
  assert.deepEqual(frame(62, true), [])
  const confirmed = frame(74)
  assert.equal(pen.state, 'Drawing')
  assert.ok(confirmed.length > 1)
  assert.ok(confirmed.every((r) => r.point.x !== 62))
  assert.deepEqual(frame(130, true), [])
  assert.equal(pen.state, 'Hover')
})
