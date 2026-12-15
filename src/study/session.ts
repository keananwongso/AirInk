import { startCamera, type Landmark } from '../camera.ts'
import {
  HandMotion,
  measure,
  cameraPoint,
  calibrate,
  defaults,
  quantile,
  type Sample,
  type Point,
} from '../motion.ts'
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
    '<strong>Open</strong> thumb and index.',
    'Hold them apart and steady so the camera can see both tips.',
  ],
  touch: [
    '<strong>Touch</strong> the tips.',
    'Bring your thumb to your index finger. Hold the pinch.',
  ],
  release: ['<strong>Release</strong> the pinch.', 'Open your fingers again to lift the pen.'],
  retry: [
    '<strong>Try again.</strong>',
    'We couldn’t separate the poses. Retry or skip to use default settings.',
  ],
  moon: [
    '<strong>Hold</strong> on the <mark>moon</mark>.',
    'Hold the blue dot here until the ring fills.',
  ],
  point: [
    '<strong>Point</strong> to the <mark>star</mark>.',
    'Move the dot to the star. <strong>Stop there.</strong>',
  ],
  line: ['<strong>Draw a line</strong> to the <mark>star</mark>.', 'Make one straight stroke.'],
  digits: ['<strong>Write</strong> <mark>12</mark> in the air.', 'Lift between the two digits.'],
  sum: ['<strong>Point</strong> to the <mark>+</mark>.', 'Move the dot onto the plus sign.'],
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
  if (['open', 'touch', 'release', 'retry'].includes(action)) return
  const pointing = ['moon', 'point', 'sum'].includes(action)
  const key = document.createElement('strong')
  key.textContent = bonus
    ? pointing
      ? 'Keep Space up. '
      : 'Hold Space to draw. '
    : pointing
      ? 'Keep thumb and index apart. '
      : 'Pinch to draw. Release to lift. '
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
  let phase: 'open' | 'touch' | 'release' | 'retry' = 'open'
  const open: Sample[] = []
  const closed: Sample[] = []
  let released = 0
  let watchdog = 0
  let next = 0
  let active = true
  let ready = false
  const events = new AbortController()
  let since = 0
  const stopCamera = startCamera(video, {
    loading() {
      status('Loading hand tracker…')
    },
    ready() {
      ready = true
      status('Raise your index finger in view of the camera.')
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
    el('step').textContent = task
      ? (bonus ? 'Space round' : 'Gesture') + ' ' + (index + 1) + ' of ' + queue.length
      : 'Calibration'
    el('count').textContent = task ? 'Get ready' : '1 of 3'
    el('skip').textContent = task ? 'Skip task' : 'Skip setup'
    el('retry').textContent = task ? 'Restart task' : 'Retry'
    el('retry').hidden = el('skip').hidden = false
    el('recenter').hidden = !task
    video.classList.toggle('setup', !task)
    if (task) {
      open.length = closed.length = 0
      instruct('moon', bonus)
      moon(targets(task).start)
    } else {
      profile = defaults
      phase = 'open'
      open.length = closed.length = released = 0
      ring.setAttribute('visibility', 'hidden')
      el('symbols').replaceChildren()
      instruct(phase)
    }
    if (ready) status('Keep your hand in view.')
  }
  function advance() {
    if (++index >= queue.length) stop()
    else reset()
  }
  function done() {
    if (attempt) results.push(attempt.trial)
    progress.value = 1
    el('count').textContent = 'Done'
    ring.setAttribute('visibility', 'hidden')
    el('symbols').replaceChildren()
    el('prompt').textContent = 'Done.'
    el('hint').textContent = 'Relax your hand.'
    status(index === queue.length - 1 ? 'Opening your review…' : 'Next gesture coming up…')
    for (const id of ['retry', 'skip', 'recenter']) el(id).hidden = true
    next = window.setTimeout(advance, 950)
  }
  function lost() {
    if (next) return
    dot.setAttribute('visibility', 'hidden')
    motion.reset()
    attempt?.lost()
    ring.style.strokeDashoffset = '1'
    if (!attempt) {
      if (phase === 'open') open.length = 0
      if (phase === 'touch') closed.length = 0
      released = 0
    }
    status(
      attempt?.running
        ? 'Show your hand to resume the timer.'
        : 'Raise one index finger in view of the camera.',
    )
  }
  function setup(sample: Sample) {
    status('Setup stays on this device.')
    if (phase === 'retry') return
    if (phase === 'release') {
      released = sample.gap >= profile.release ? released + 1 : 0
      progress.value = (2 + released / 4) / 3
      if (released >= 4) done()
      return
    }
    const opening = phase === 'open'
    const samples = opening ? open : closed
    const pose = opening
      ? sample.gap >= 0.5
      : sample.gap <
        Math.min(
          0.4,
          quantile(
            open.map((s) => s.gap),
            0.5,
          ) * 0.55,
        )
    if (pose) samples.push(sample)
    else samples.length = 0
    progress.value = ((opening ? 0 : 1) + samples.length / 12) / 3
    if (samples.length < 12) return
    if (opening) {
      phase = 'touch'
      el('count').textContent = '2 of 3'
    } else {
      const result = calibrate(open, closed)
      phase = result ? 'release' : 'retry'
      profile = result ?? defaults
      el('count').textContent = result ? '3 of 3' : 'Retry'
    }
    instruct(phase)
  }
  function track(hand: Landmark[] | undefined, t: number) {
    if (next || t < since) return
    clearTimeout(watchdog)
    if (!hand) return lost()
    watchdog = window.setTimeout(lost, 300)
    const aspect = video.videoWidth / video.videoHeight
    const sample = measure(hand, aspect, t)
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
    if (!attempt) return setup(sample)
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
    const keyStatus = trial.keys?.at(-1)?.[1] ? 'Space held' : 'Space released'
    ink.setAttribute('d', inkPath(trial))
    status(
      bonus
        ? keyStatus
        : pinch === null
          ? 'Open your fingers to resume.'
          : pinch
            ? 'Drawing'
            : 'Pointing',
    )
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
}
