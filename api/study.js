import { createHash } from 'node:crypto'
import { del, put } from '@vercel/blob'
import consent from '../src/study/consent.json' with { type: 'json' }

// Tabs opened before the side-pinch rollout have the same schema and agreement.
// Keep their fingertip labels in the original cohort.
const fingertipConsent = {
  version: 'airink-3',
  agreement: 'I agree to share selected hand movements, gesture states and timing to train Airink’s model.',
}

const exact = (obj, keys) =>
  obj &&
  typeof obj === 'object' &&
  !Array.isArray(obj) &&
  Object.keys(obj).length === keys.length &&
  keys.every((key) => Object.hasOwn(obj, key))
const within = (n, max) => Number.isFinite(n) && n >= 0 && n <= max
const clock = (n) => Number.isInteger(n) && within(n, 60000)

function validTrial(trial) {
  if (!exact(trial, ['cue', 'route', 'reverse', 'bonus', 'order', 'frames', 'keys'])) return false
  const { cue, route, reverse, bonus, order, frames, keys } = trial
  if (
    !Number.isInteger(order) ||
    !within(order, 8) ||
    bonus !== order >= 6 ||
    typeof reverse !== 'boolean'
  )
    return false
  const free = order === 4 || order === 5 || order === 8
  if (free) {
    if (route !== 'free' || reverse || cue !== (order === 4 ? 'digits' : 'sum')) return false
  } else if (
    !['point', 'line'].includes(cue) ||
    !(route === 'across' || (!bonus && route === 'diagonal'))
  )
    return false

  if (!Array.isArray(frames) || frames.length < 20 || frames.length > 360) return false
  let last = -1
  let tracked = 0
  let unknown = false
  for (const f of frames) {
    if (
      !exact(f, ['ms', 'x', 'y', 'hand', 'gap', 'pinch']) ||
      !clock(f.ms) ||
      f.ms <= last ||
      !within(f.x, 1000) ||
      !within(f.y, 500) ||
      typeof f.gap !== 'boolean' ||
      !Array.isArray(f.hand) ||
      f.hand.length !== 63 ||
      !f.hand.every((x) => Number.isFinite(x) && Math.abs(x) <= 10000)
    )
      return false
    if (last === -1 && (!f.gap || f.ms !== 0)) return false
    // The initial dwell is open. After a loss, wait for an observed release.
    if (bonus || (f.gap && last !== -1)) {
      if (f.pinch !== null) return false
      unknown = true
    } else {
      if (last === -1 && f.pinch !== false) return false
      if (unknown && f.pinch === false) unknown = false
      if (unknown ? f.pinch !== null : typeof f.pinch !== 'boolean') return false
    }
    if (!f.gap) {
      if (f.ms - last > 205) return false
      tracked += f.ms - last
    }
    last = f.ms
  }
  const duration = free ? 7000 : 5000
  if (tracked < duration - 500 || tracked > duration + 200) return false
  if (!bonus) return keys === null
  if (!Array.isArray(keys) || keys.length > 120) return false
  let prior = -1
  for (const [i, key] of keys.entries()) {
    if (
      !Array.isArray(key) ||
      key.length !== 2 ||
      !clock(key[0]) ||
      key[0] < prior ||
      key[0] > last + 1000 ||
      key[1] !== (i % 2 === 0)
    )
      return false
    prior = key[0]
  }
  return true
}

// Throttle bursts per warm function. These short-lived counters never enter the dataset.
const counts = new Map()
let interval = 0
function limited(req) {
  const minute = Math.floor(Date.now() / 60000)
  if (interval !== minute) {
    counts.clear()
    interval = minute
  }
  const key = createHash('sha256')
    .update(req.headers['x-real-ip'] || 'unknown')
    .digest('hex')
  const count = (counts.get(key) || 0) + 1
  counts.set(key, count)
  return count > 20
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store')
  const finish = (code) => res.status(code).end()
  if (!['POST', 'DELETE'].includes(req.method)) return finish(405)
  if (!process.env.BLOB_READ_WRITE_TOKEN || process.env.VERCEL_ENV !== 'production')
    return finish(503)
  if (!req.headers.host || req.headers.origin !== 'https://' + req.headers.host) return finish(403)
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') return finish(415)
  if (+req.headers['content-length'] > 2000000) return finish(413)
  const body = req.body
  if (typeof body?.receipt !== 'string' || !/^[a-f0-9]{64}$/.test(body.receipt)) return finish(400)
  const path = 'sessions/' + createHash('sha256').update(body.receipt).digest('hex') + '.json'
  const deleting = req.method === 'DELETE'
  const terms = body.version === fingertipConsent.version ? fingertipConsent : consent
  if (deleting) {
    if (!exact(body, ['receipt'])) return finish(400)
  } else {
    if (body.consent !== true || body.version !== terms.version) return finish(403)
    if (
      !exact(body, ['consent', 'version', 'trials', 'receipt']) ||
      !Array.isArray(body.trials) ||
      !body.trials.length ||
      body.trials.length > 9 ||
      !body.trials.every(validTrial) ||
      !body.trials.every((trial, i) => !i || trial.order > body.trials[i - 1].order)
    )
      return finish(400)
  }
  if (limited(req)) return finish(429)
  try {
    if (deleting) {
      await del(path)
    } else {
      const payload = JSON.stringify({
        receivedAt: new Date().toISOString(),
        consent: { ...terms, accepted: true },
        trials: body.trials,
      })
      if (Buffer.byteLength(payload) > 2000000) return finish(413)
      // The same receipt always refers to one record, even after a lost response.
      await put(path, payload, {
        access: 'private',
        allowOverwrite: true,
        addRandomSuffix: false,
        contentType: 'application/json',
      })
    }
    return finish(204)
  } catch {
    return finish(503)
  }
}
