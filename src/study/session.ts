import { startCamera, type Landmark } from '../camera.ts'
import { HandMotion, measure, cameraPoint, distance, type Point } from '../motion.ts'
import {
  Attempt,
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
  moon: [
    '<strong>Hold</strong> on the <mark>moon</mark>.',
    'Keep the <strong class="blue">blue dot</strong> on the moon until the ring fills.',
  ],
  point: [
    '<strong>Point</strong> to the <mark>star</mark>.',
    'Show someone where the star is. <strong>Stop there.</strong>',
  ],
  line: [
    '<strong>Draw a line</strong> to the <mark>star</mark>.',
    'Use your fingertip like a pen. Make <strong>one straight stroke</strong>.',
  ],
  digits: [
    '<strong>Write</strong> <mark>12</mark> in the air.',
    'Write <strong>1</strong> and then <strong>2</strong> side by side.',
  ],
  sum: [
    '<strong>Point</strong> to the <mark>+</mark>.',
    'Move the <strong class="blue">blue dot</strong> onto the plus sign.',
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
  if (bonus) {
    const key = document.createElement('strong')
    key.textContent =
      action === 'point' || action === 'sum' ? ' Keep Space up.' : ' Hold Space while drawing.'
    el('hint').append(key)
  }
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
  let practice = 0
  let last = -1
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
    last = -1
    motion.reset(true)
    dot.setAttribute('visibility', 'hidden')
    clearTimeout(next)
    next = 0
    progress.value = 0
    const task = queue[index]
    attempt = task ? new Attempt(task, index + (bonus ? 6 : 0)) : undefined
    el('step').textContent = task
      ? (bonus ? 'Space round' : 'Gesture') + ' ' + (index + 1) + ' of ' + queue.length
      : 'Practice'
    el('count').textContent = task ? 'Get ready' : '1 of 2'
    instruct('moon')
    el('skip').textContent = task ? 'Skip task' : 'Skip practice'
    el('retry').hidden = !task
    el('skip').hidden = false
    el('recenter').hidden = false
    practice = 0
    moon(task ? targets(task).start : practiceTargets[0])
    if (ready) status('The moon is your starting point.')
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
    last = -1
    status(
      attempt?.running
        ? 'Show your hand to resume the timer.'
        : 'Raise one index finger in view of the camera.',
    )
  }
  const practiceTargets = [
    { x: 340, y: 300 },
    { x: 660, y: 200 },
  ]
  let hold = 0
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
      undefined,
      cameraPoint(hand[0], aspect),
    )
    if (!point) return lost()
    dot.setAttribute('visibility', 'visible')
    dot.setAttribute('transform', `translate(${point.x} ${point.y})`)
    if (!attempt) {
      if (last < 0 || distance(point, practiceTargets[practice]) > 78) hold = 0
      else hold += t - last
      last = t
      progress.value = (practice + Math.min(1, hold / 550)) / 2
      ring.style.strokeDashoffset = String(1 - Math.min(1, hold / 550))
      status('Hold the dot over the yellow moon.')
      if (hold >= 550) {
        if (++practice === 2) return done()
        hold = 0
        el('count').textContent = '2 of 2'
        moon(practiceTargets[practice])
      }
      return
    }
    const { running, circling } = attempt
    attempt.track(t, point, sample, hand, aspect)
    ring.style.strokeDashoffset = String(1 - Math.min(1, attempt.dwell / 900))
    if (!attempt.running) {
      status(attempt.dwell ? 'Hold still…' : 'The timer starts when the moon disappears.')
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
    status(bonus ? keyStatus : 'You’ll see your path at the end.')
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
  el('skip').addEventListener('click', advance, { signal: abort })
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
