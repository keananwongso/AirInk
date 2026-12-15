import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { Attempt, tasks, targets, warning, inkPath } from '../src/study/protocol.ts'
import { measure } from '../src/motion.ts'
import { startCamera } from '../src/camera.ts'
import consent from '../src/study/consent.json' with { type: 'json' }

const hand = Array.from({ length: 21 }, (_, i) => ({ x: 0.5 + i / 150, y: 0.3, z: i / 100 }))
function sample(a, t, point = targets(a.trial).start) {
  a.track(t, point, measure(hand, 1, t), hand, 1, false)
}
function completed(task, order) {
  const a = new Attempt(task, order)
  const { end } = targets(task)
  for (let i = 0; i < 350 && !a.complete; i++) {
    sample(a, 40 * i, a.running ? (end ?? { x: 700, y: 300 }) : undefined)
  }
  assert.equal(a.complete, true)
  return a.trial
}

test('gesture prompts match start, destination and direction within pairs', () => {
  const main = tasks()
  assert.equal(main.length, 6)
  for (const [a, b] of [
    [0, 1],
    [2, 3],
  ]) {
    assert.deepEqual(targets(main[a]), targets(main[b]))
    assert.notEqual(main[a].cue, main[b].cue)
  }
  assert.notEqual(main[0].cue, main[2].cue)
  assert.notEqual(main[0].route, main[2].route)
  assert.equal(tasks(true).length, 3)
})

test('wait for a stable start, omit practice and Space, pause on lost tracking', () => {
  const a = new Attempt(tasks()[0], 0)
  for (let t = 0; t < 800; t += 50) sample(a, t)
  a.lost()
  sample(a, 1000)
  assert.equal(a.trial.frames.length, 0)
  for (let t = 1050; t <= 2000; t += 50) sample(a, t)
  a.key(2001, true)
  assert.equal(a.trial.keys, null)
  assert.equal(a.elapsed, 100)
  assert.equal(a.trial.frames[0].ms, 0)
  assert.equal(a.trial.frames[0].hand.length, 63)
  assert.deepEqual(a.trial.frames[0].hand.slice(24, 26), [0, 0])
  a.lost()
  sample(a, 4000)
  assert.equal(a.elapsed, 100)
  assert.equal(a.trial.frames.at(-1).gap, true)
  assert.equal(a.trial.frames.at(-1).ms, 2100)
  assert.equal(warning(a.trial), 'Missed the star')
})

test('bonus Space timestamps are independent of frames and omit repeated events', () => {
  const a = new Attempt(
    tasks(true).find((t) => t.cue === 'line'),
    6,
  )
  a.key(1, true)
  for (let t = 0; t <= 1000; t += 50) sample(a, t)
  sample(a, 1050, targets(a.trial).end)
  assert.equal(warning(a.trial), 'No Space press')
  a.key(1060, true)
  a.key(1070, true)
  a.key(1081, false)
  assert.deepEqual(a.trial.keys, [
    [160, true],
    [181, false],
  ])
  assert.equal(warning(a.trial), 'No ink')
})

test('closing while camera permission is pending shuts down a late stream', async () => {
  let grant,
    stops = 0
  const previous = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices')
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia({ audio }) {
        assert.equal(audio, false)
        return new Promise((resolve) => {
          grant = resolve
        })
      },
    },
  })
  const video = {}
  const stop = startCamera(video, { error: assert.fail })
  await Promise.resolve()
  const cancel = globalThis.cancelAnimationFrame
  globalThis.cancelAnimationFrame = () => {}
  try {
    stop()
    grant({
      getTracks: () => [
        {
          stop() {
            stops++
          },
        },
      ],
    })
    await Promise.resolve()
    assert.equal(stops, 1)
    assert.equal(video.srcObject, null)
  } finally {
    if (previous) Object.defineProperty(navigator, 'mediaDevices', previous)
    else delete navigator.mediaDevices
    globalThis.cancelAnimationFrame = cancel
  }
})

// Substitute an in-memory Blob module before importing the production handler.
const url =
  'data:text/javascript,' +
  encodeURIComponent(`
  export const records = new Map()
  export async function put(path, data, options) { records.set(path, {data, options}) }
  export async function del(path) { records.delete(path) }
`)
const hooks = registerHooks({
  resolve(specifier, context, next) {
    return specifier === '@vercel/blob' ? { url, shortCircuit: true } : next(specifier, context)
  },
})
const { default: handler } = await import('../api/study.js')
const { records } = await import(url)
hooks.deregister()
process.env.VERCEL_ENV = 'production'
process.env.BLOB_READ_WRITE_TOKEN = 'test'
const receipt = 'a'.repeat(64)
const payload = () => ({
  receipt,
  version: consent.version,
  consent: true,
  trials: [...tasks(), ...tasks(true)].map(completed),
})
async function request(body, method = 'POST', origin = 'https://example.org') {
  const headers = { origin, host: 'example.org', 'content-type': 'application/json' }
  return handler(
    { body, method, headers },
    {
      setHeader() {},
      status(code) {
        return { end: () => code }
      },
    },
  )
}

test('refuse absent consent, invalid schema, foreign origins and reads', async () => {
  const body = payload()
  assert.equal(await request(body, 'GET'), 405)
  assert.equal(await request(body, 'POST', 'https://other.example.org'), 403)
  assert.equal(await request({ ...body, consent: false }), 403)
  assert.equal(await request({ ...body, version: 'obsolete' }), 403)
  assert.equal(await request({ ...body, email: 'forbidden' }), 400)
  assert.equal(await request({ ...body, trials: [] }), 400)
  assert.equal(await request({ ...body, receipt: '../' }), 400)
  const [trial] = body.trials
  trial.keys = []
  assert.equal(await request(body), 400)
  trial.keys = null
  trial.frames[0].image = 'forbidden'
  assert.equal(await request(body), 400)
  delete trial.frames[0].image
  trial.frames[0].hand[0] = NaN
  assert.equal(await request(body), 400)
  assert.equal(records.size, 0)
})

test('allow a partial study, keep only consent and trials, retry safely and delete by receipt', async () => {
  const body = payload()
  body.trials.splice(1, 2)
  assert.equal(await request(body), 204)
  assert.equal(await request(body), 204)
  assert.equal(records.size, 1)
  const [[path, { data, options }]] = records
  assert.equal(options.access, 'private')
  assert.equal(path.includes(receipt), false)
  assert.equal(data.includes(receipt), false)
  assert.deepEqual(JSON.parse(data).consent, { ...consent, accepted: true })
  assert.deepEqual(JSON.parse(data).trials, body.trials)
  await request({ receipt: 'b'.repeat(64) }, 'DELETE')
  assert.equal(records.size, 1)
  assert.equal(await request({ receipt }, 'DELETE'), 204)
  assert.equal(records.size, 0)
})

test('the equation advances from pointing at plus to circling six only after reaching plus', () => {
  const task = tasks().at(-1)
  const a = new Attempt(task, 5)
  for (let t = 0; t < 1000; t += 50) sample(a, t)
  assert.equal(a.running, true)
  assert.equal(a.circling, false)
  sample(a, 1000, { x: 775, y: 250 })
  assert.equal(a.circling, false)
  assert.equal(warning(a.trial), 'Missed the plus sign')
  sample(a, 1050, { x: 410, y: 240 })
  assert.equal(warning(a.trial), 'Missed the 6')
  sample(a, 1100, { x: 775, y: 250 })
  assert.equal(a.circling, true)
  assert.equal(warning(a.trial), 'No ink')
})

test('open dwell, short pinch transitions and rearming after loss split ink', () => {
  const a = new Attempt(tasks()[0], 0)
  const frame = (t, pinch) => a.track(t, targets(a.trial).start, hand[8], hand, 1, pinch)
  for (let t = 0; t <= 1000; t += 50) frame(t, true)
  assert.equal(a.running, false)
  for (let t = 1050; t <= 1950; t += 50) frame(t, false)
  for (const [i, state] of [true, false, true].entries()) frame(1955 + i * 5, state)
  a.lost()
  frame(1970, null)
  frame(2010, null)
  frame(2015, false)
  frame(2020, true)
  assert.deepEqual(
    a.trial.frames.slice(-7).map((f) => f.pinch),
    [true, false, true, null, null, false, true],
  )
  assert.equal(inkPath(a.trial).split('M').length - 1, 3)
  assert.ok(!inkPath(a.trial).includes('L'))
})

test('v4 requires explicit pinch, unknown on gaps, and independent Space trials', async () => {
  const body = payload()
  assert.equal(body.version, 'airink-4')
  const frames = body.trials[0].frames
  assert.equal(await request({ ...body, version: 'airink-2' }), 403)
  delete frames[2].pinch
  assert.equal(await request(body), 400)
  frames[2].pinch = 'closed'
  assert.equal(await request(body), 400)
  frames[2].gap = true
  frames[2].pinch = true
  assert.equal(await request(body), 400)
  frames[2].pinch = null
  frames[3].pinch = true
  assert.equal(await request(body), 400)
  frames[3].pinch = null
  body.trials[6].frames[1].pinch = false
  assert.equal(await request(body), 400)
  body.trials[6].frames[1].pinch = null
  assert.equal(await request(body), 204)
  await request({ receipt }, 'DELETE')
})

test('review distinguishes a complete line from hover, broken ink and ink while pointing', () => {
  const trial = completed(
    tasks().find((t) => t.cue === 'line'),
    0,
  )
  const { start, end } = targets(trial)
  assert.equal(warning(trial), 'No ink')
  Object.assign(trial.frames[1], start, { pinch: true })
  Object.assign(trial.frames[2], end, { pinch: true })
  assert.equal(warning(trial), '')
  trial.cue = 'point'
  assert.equal(warning(trial), 'Ink while pointing')
  trial.cue = 'line'
  trial.frames[2].gap = true
  trial.frames[2].pinch = null
  assert.equal(warning(trial), 'Very little ink')
})

test('Space ink breaks on loss and even on release and re-press between frames', () => {
  const trial = completed(tasks(true)[0], 6)
  trial.frames.length = 4
  trial.frames[2].gap = true
  trial.keys = [
    [1, true],
    [85, false],
    [90, true],
  ]
  assert.equal(inkPath(trial).split('M').length - 1, 3)
  assert.ok(!inkPath(trial).includes('L'))
})

test('equation needs an open plus visit and a loop around six', () => {
  const a = new Attempt(tasks().at(-1), 5)
  for (let t = 0; t <= 1000; t += 50) sample(a, t)
  const frame = (t, x, y, pinch) => a.track(t, { x, y }, hand[8], hand, 1, pinch)
  frame(1050, 415, 250, true)
  assert.equal(a.circling, false)
  frame(1100, 415, 250, false)
  assert.equal(a.circling, true)
  for (const [i, [x, y]] of [
    [775, 165],
    [860, 250],
    [775, 335],
    [690, 250],
    [775, 165],
  ].entries())
    frame(1150 + i * 50, x, y, true)
  assert.equal(warning(a.trial), 'Ink before the plus')
  a.trial.frames.find((f) => f.ms === 150).pinch = false
  assert.equal(warning(a.trial), '')
})

test('an open v3 tab retains its original consent and deletion works after rollout', async () => {
  const body = { ...payload(), version: 'airink-3' }
  assert.equal(await request({ ...body, consent: false }), 403)
  assert.equal(await request(body), 204)
  assert.deepEqual(JSON.parse([...records.values()][0].data).consent, {
    version: 'airink-3',
    agreement: 'I agree to share selected hand movements, gesture states and timing to train Airink’s model.',
    accepted: true,
  })
  assert.equal(await request({ receipt }, 'DELETE'), 204)
  assert.equal(records.size, 0)
})
