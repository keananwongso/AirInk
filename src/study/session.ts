import { gestureDemo } from './demo.ts'
import { starPrompt } from './star.ts'
import { sideGap, SideSetup } from '../side-pinch.ts'
import { startCamera, type Landmark } from '../camera.ts'
import { HandMotion, measure, cameraPoint, defaults, type Sample, type Point } from '../motion.ts'
import {
  Attempt,
  inkPath,
  gain,
  plane,
  plus,
  six,
  strength,
  targets,
  tasks,
  type Trial,
} from './protocol.ts'

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const guide = el<HTMLDialogElement>('setup')
const demo = gestureDemo()
const video = el<HTMLVideoElement>('camera-preview')
const ink = document.querySelector<SVGPathElement>('#ink')!
const ring = document.querySelector<SVGCircleElement>('#ring')!
const dot = document.querySelector<SVGGElement>('#dot')!
const signal = el('signal')
const progress = el<HTMLProgressElement>('time')

function moon(start: Point) {
  el('symbols').innerHTML = `<g transform="translate(${start.x} ${start.y})">
    <text text-anchor="middle" y="-88" font-size="24" font-weight="600" fill="#74601a">Start here</text>
    <circle r="66" fill="#ffce18" opacity=".17"/>
    <path fill="#ffbf00" d="M23 -41 A47 47 0 1 0 46 13 A44 44 0 0 1 23 -41Z"/>
    </g>`
  ring.setAttribute('visibility', 'visible')
  ring.setAttribute('transform', `translate(${start.x} ${start.y}) rotate(-90)`)
  ring.style.strokeDashoffset = '1'
}

// Only fixed study copy goes into the prompt markup.
const prompts = {
  open: [
    'Open your hand',
    'Rest your elbow. Point at one spot and spread your thumb.',
  ],
  touch: [
    'Touch the blue line',
    'Keep pointing. Bring the orange thumb dot to the blue line on the side of your index finger. Hold still.',
  ],
  release: [
    'Lift your thumb',
    'Leave a small gap, just like you would between letters. Hold it there.',
  ],
  verify: [
    'Try three taps',
    'Touch the side of your index finger and lift at writing speed. Practice taps leave no ink.',
  ],
  moon: ['Start on the <mark>moon</mark>.', 'Keep the dot still until the ring fills.'],
  point: [
    '<strong>Keep fingers apart.</strong>',
    'Move the dot to the <mark>star</mark> and stop. No line should appear.',
  ],
  line: [
    '<strong>Side pinch and hold.</strong>',
    'Draw a line to the <mark>star</mark>. <strong>Release at the star.</strong>',
  ],
  reopen: [
    '<strong>Open your fingers.</strong>',
    'Separate your thumb and index finger to resume.',
  ],
  releaseStar: [
    '<strong>Release now.</strong>',
    'Separate your thumb and index finger to lift the pen.',
  ],
  stayOpen: ['<strong>Keep fingers apart.</strong>', 'Stay on the star until the timer ends.'],
  lifted: ['<strong>Pen lifted.</strong>', 'Keep your fingers apart until the timer ends.'],
  missed: [
    '<strong>No line appeared.</strong>',
    'Tap Restart task to try again. Pinch before moving.',
  ],
  digits: ['<strong>Write</strong> <mark>12</mark> in the air.', 'Lift between the two digits.'],
  sum: [
    '<strong>Point</strong> to the <mark>+</mark>.',
    'Move the dot to the + without drawing a line.',
  ],
  circle: [
    '<strong>Circle</strong> the <mark>6</mark>.',
    'Trace <strong>one loop</strong> around the highlighted number.',
  ],
}
function instruct(action: keyof typeof prompts, bonus = false) {
  const [title, hint] = prompts[action]
  el('prompt').dataset.action = action
  el('prompt').innerHTML = title
  el('hint').innerHTML = hint
  if (['point', 'line', 'releaseStar', 'stayOpen', 'lifted', 'missed'].includes(action)) {
    if (bonus) {
      const titles: Partial<Record<typeof action, string>> = {
        point: 'Keep Space up.',
        line: 'Hold Space.',
        releaseStar: 'Release Space now.',
        stayOpen: 'Keep Space up.',
      }
      if (titles[action]) el('prompt').innerHTML = '<strong>' + titles[action] + '</strong>'
      if (action === 'releaseStar' || action === 'lifted')
        el('hint').textContent = 'Leave Space up until the timer ends.'
      if (action === 'missed')
        el('hint').textContent = 'Tap Restart task to try again. Hold Space before moving.'
    }
    return
  }
  if (['open', 'touch', 'release', 'verify', 'reopen'].includes(action)) return
  const pointing = ['moon', 'sum'].includes(action)
  const key = document.createElement('strong')
  key.textContent = bonus
    ? pointing
      ? 'Keep Space up. '
      : 'Hold Space to draw. '
    : pointing
      ? 'Keep thumb and index apart. '
      : 'Side pinch to draw. Release to lift. '
  el('hint').prepend(key)
}

function gesture(attempt: Attempt) {
  const { trial, circling } = attempt
  const { end } = targets(trial)
  instruct(circling ? 'circle' : trial.cue, trial.bonus)
  ring.setAttribute('visibility', 'hidden')
  const symbols = el('symbols')
  symbols.replaceChildren()
  if (end) {
    symbols.innerHTML = `<path transform="translate(${end.x} ${end.y})" d="M0 -55 L15 -17 L54 -16 L23 10 L33 50 L0 28 L-33 50 L-23 10 L-54 -16 L-15 -17 Z" fill="#ff4936"/>`
  } else if (trial.cue === 'sum') {
    symbols.innerHTML = `<g font-family="Source Serif, serif" font-size="100" text-anchor="middle" fill="#191917">
      <circle cx="${circling ? six.x : plus.x}" cy="${plus.y}" r="74" fill="#ffe590"/>
      <text x="257" y="282">2</text><text x="${plus.x}" y="282">+</text>
      <text x="535" y="282">3</text><text x="655" y="282">=</text><text x="${six.x}" y="282">6</text>
    </g>`
  }
}

export function runSession(bonus: boolean, finish: (results: Trial[], error?: string) => void) {
  const queue = tasks(bonus)
  const motion = new HandMotion()
  const results: Trial[] = []
  let index = bonus ? 0 : -1
  let attempt: Attempt | undefined
  let profile = defaults
  let setup = new SideSetup()
  const tips = el('tips')
  const markers = tips.querySelectorAll('span')
  const segment = tips.querySelector('line')!
  let watchdog = 0
  let next = 0
  let active = true
  let ready = false
  const events = new AbortController()
  let since = 0
  video.addEventListener(
    'resize',
    () => {
      if (video.videoHeight)
        el('mirror').style.setProperty('--aspect', String(video.videoWidth / video.videoHeight))
    },
    { signal: events.signal },
  )
  function showGuide() {
    clearTimeout(watchdog)
    setup.interrupt()
    guidePose()
    tips.hidden = true
    guide.showModal()
    demo.open()
    if (video.srcObject) demo.play()
  }
  guide.addEventListener(
    'close',
    () => {
      demo.stop()
      since = performance.now()
    },
    { signal: events.signal },
  )
  el('enable').addEventListener('click', () => guide.close(), { signal: events.signal })
  el('guide').addEventListener('click', showGuide, { signal: events.signal })
  const stopCamera = startCamera(video, {
    loading() {
      if (guide.open) demo.play()
      status('Loading hand tracker…')
    },
    ready() {
      ready = true
      status('Face your palm toward the camera.')
    },
    track,
    error: (error) => stop(error),
  })
  function stop(error?: string) {
    if (!active) return
    active = false
    clearTimeout(watchdog)
    clearTimeout(next)
    events.abort()
    guide.close()
    demo.stop()
    stopCamera()
    finish(results, error)
  }
  function status(message: string) {
    if (signal.textContent !== message) signal.textContent = message
  }
  function reset() {
    clearTimeout(watchdog)
    since = performance.now()
    ink.setAttribute('d', '')
    motion.reset(true)
    dot.setAttribute('visibility', 'hidden')
    clearTimeout(next)
    next = 0
    progress.value = 0
    const task = queue[index]
    attempt = task ? new Attempt(task, index + (bonus ? 6 : 0)) : undefined
    el('guide').hidden = !!task
    el('step').textContent = task
      ? (bonus ? 'Space round' : 'Gesture') + ' ' + (index + 1) + ' of ' + queue.length
      : 'Side pinch setup'
    el('count').textContent = task ? 'Get ready' : '1 of 4'
    el('skip').textContent = task ? 'Skip task' : 'Skip setup'
    el('retry').textContent = task ? 'Restart task' : 'Retry'
    el('retry').hidden = el('skip').hidden = false
    el('recenter').hidden = !task
    el('mirror').classList.toggle('setup', !task)
    tips.hidden = true
    setup = new SideSetup()
    if (task) {
      instruct('moon', bonus)
      moon(targets(task).start)
    } else {
      profile = defaults
      ring.setAttribute('visibility', 'hidden')
      el('symbols').replaceChildren()
      guidePose()
    }
    if (ready) status('Keep your hand in view.')
  }
  function advance() {
    if (++index >= queue.length) stop()
    else reset()
  }
  function done() {
    tips.hidden = true
    if (attempt) results.push(attempt.trial)
    progress.value = 1
    el('count').textContent = 'Done'
    ring.setAttribute('visibility', 'hidden')
    el('symbols').replaceChildren()
    el('prompt').textContent = attempt ? 'Done.' : 'Ready.'
    el('hint').textContent = 'Relax your hand.'
    status(!attempt ? '✓ ✓ ✓  Three taps complete' : index === queue.length - 1 ? 'Opening your review…' : 'Next gesture coming up…')
    for (const id of ['guide', 'retry', 'skip', 'recenter']) el(id).hidden = true
    next = window.setTimeout(advance, 950)
  }
  function lost() {
    if (next) return
    dot.setAttribute('visibility', 'hidden')
    motion.reset()
    if (attempt) attempt.lost()
    else {
      setup.interrupt()
      guidePose()
    }
    ring.style.strokeDashoffset = '1'
    tips.hidden = true
    status(
      attempt?.running
        ? 'Show your hand to resume the timer.'
        : 'No hand detected. Show your whole hand in good light.',
    )
  }
  function guidePose() {
    const phase = setup.phase
    if (phase === 'done') {
      // The side holds use palm-relative coordinates. Keep cursor smoothing independent.
      profile = { ...setup.profile, tremor: defaults.tremor }
      return done()
    }
    const step = { open: 1, touch: 2, release: 3, verify: 4 }[phase]
    const count = step + ' of 4'
    if (el('count').textContent !== count) el('count').textContent = count
    progress.value = setup.progress
    if (el('prompt').dataset.action !== phase) instruct(phase)
  }
  function practice(hand: Landmark[], sample: Sample, aspect: number) {
    setup.next(sample, cameraPoint(hand[5], aspect))
    guidePose()
    if (next) return
    tips.hidden = sample.palm < 18
    if (tips.hidden) return status('Move your hand closer to the camera.')
    const x = (i: number) => (1 - hand[i].x) * 100 + '%'
    const y = (i: number) => hand[i].y * 100 + '%'
    markers.forEach((marker, i) => {
      marker.style.left = x(i === 0 ? 4 : 8)
      marker.style.top = y(i === 0 ? 4 : 8)
    })
    segment.setAttribute('x1', x(6))
    segment.setAttribute('y1', y(6))
    segment.setAttribute('x2', x(7))
    segment.setAttribute('y2', y(7))
    if (setup.phase === 'verify') {
      const cue = setup.detector.down ? 'Pen down · Lift' : setup.detector.armed ? 'Pen up · Touch' : 'Open your hand'
      status(cue + ' · ' + setup.taps + '/3 complete ' + '✓'.repeat(setup.taps))
    } else status(setup.hint || 'Hold steady')
  }
  function track(hand: Landmark[] | undefined, t: number) {
    if (guide.open || next || t < since) return
    clearTimeout(watchdog)
    if (!hand) return lost()
    watchdog = window.setTimeout(lost, 300)
    const aspect = video.videoWidth / video.videoHeight
    const sample = measure(hand, aspect, t)
    if (!bonus) {
      const gap = sideGap(hand, aspect, sample.palm)
      if (gap === undefined) return lost()
      sample.gap = gap
    }
    if (!attempt) return practice(hand, sample, aspect)
    const point = motion.frame(
      sample,
      gain,
      strength,
      plane.width,
      plane.height,
      profile,
      cameraPoint(hand[0], aspect),
    )
    if (!point) return lost()
    dot.setAttribute('visibility', 'visible')
    dot.setAttribute('transform', `translate(${point.x} ${point.y})`)
    const { running, circling } = attempt
    const pinch = motion.pinch.armed ? motion.pinch.down : null
    attempt.track(t, point, sample, hand, aspect, pinch)
    ring.style.strokeDashoffset = String(1 - Math.min(1, attempt.dwell / 900))
    if (!attempt.running) {
      status(
        !bonus && pinch !== false
          ? 'Open your fingers to start.'
          : attempt.dwell
            ? 'Hold still…'
            : 'Move to the moon.',
      )
      return
    }
    if (!running || circling !== attempt.circling) gesture(attempt)
    const { trial, elapsed, duration } = attempt
    if (
      t - attempt.started! > 60000 ||
      trial.frames.length > 360 ||
      (trial.keys?.length ?? 0) > 120
    ) {
      reset()
      status('Tracking was interrupted. Start this task again.')
      return
    }
    const arrival = starPrompt(trial)
    const action = !bonus && pinch === null ? 'reopen' : (arrival ?? trial.cue)
    if (trial.route !== 'free' && el('prompt').dataset.action !== action) instruct(action, bonus)
    const keyStatus = trial.keys?.at(-1)?.[1] ? 'Space held' : 'Space released'
    ink.setAttribute('d', inkPath(trial))
    if (bonus) status(keyStatus)
    else if (pinch === null) status('Open your fingers to resume.')
    else if (pinch) status('Drawing')
    else if (arrival === 'lifted' || arrival === 'missed') status('Pen up')
    else if (trial.cue === 'point' || (trial.cue === 'sum' && !attempt.circling))
      status('Pointing · No ink')
    else status('Ready to draw')
    progress.value = elapsed / duration
    el('count').textContent = Math.ceil((duration - elapsed) / 1000) + ' sec'
    if (attempt.complete) done()
  }
  function key(e: KeyboardEvent) {
    if (!bonus || e.code !== 'Space' || next) return
    if (e.target instanceof HTMLButtonElement && !attempt?.running) return
    e.preventDefault()
    if (!e.repeat) attempt?.key(performance.now(), e.type === 'keydown')
  }
  const { signal: abort } = events
  window.addEventListener('keydown', key, { signal: abort })
  window.addEventListener('keyup', key, { signal: abort })
  window.addEventListener(
    'blur',
    () => {
      if (bonus && attempt?.running && !next) reset()
    },
    { signal: abort },
  )
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) stop('Camera stopped when you switched tabs.')
    },
    { signal: abort },
  )
  window.addEventListener('pagehide', () => stop('Camera stopped.'), { signal: abort })
  el('exit').addEventListener('click', () => stop(), { signal: abort })
  el('skip').addEventListener(
    'click',
    () => {
      if (!attempt) profile = defaults
      advance()
    },
    { signal: abort },
  )
  el('retry').addEventListener('click', reset, { signal: abort })
  el('recenter').addEventListener(
    'click',
    () => {
      if (attempt?.running) reset()
      else {
        motion.reset(true)
        attempt?.lost()
      }
    },
    { signal: abort },
  )
  reset()
  status('Allow camera access in your browser.')
  if (!bonus) showGuide()
}
