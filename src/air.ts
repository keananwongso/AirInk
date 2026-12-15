import { motionHistory } from './motion-history.ts'
import { AutoPen } from './auto.ts'
import { motionLab } from './lab.ts'
import { calibration } from './calibration.ts'
import { HandMotion, defaults, cameraPoint, measure, type Point, type Profile } from './motion.ts'
const el = (id: string) => document.getElementById(id)!
const video = document.querySelector('video')!
const gain = el('gain') as HTMLInputElement

export function airDraw(
  draw: (p: Point | null, down: boolean, more?: boolean) => { point: Point | null; pen: boolean },
  tool: () => string,
  canAutoDraw: () => boolean,
  smoothing: () => number,
  setSmoothing: (s: number) => void,
  notify: (s: string) => void,
) {
  const history = motionHistory(lift, notify)
  const motion = new HandMotion()
  const auto = new AutoPen()
  const lab = motionLab()
  const testButton = el('testAuto') as HTMLButtonElement
  type InputMode = 'space' | 'pinch' | 'auto'
  let input: InputMode = 'space'
  testButton.onclick = () => {
    lift()
    clearTimeout(timer)
    lab.open(profile, smoothing())
  }
  let profile: Profile = defaults
  let writing = true
  const guide = el('letterGuide') as HTMLInputElement
  const inPlace = el('inPlace') as HTMLInputElement
  const advancing = () => writing && input === 'space' && inPlace.checked && tool() === 'pen'
  try {
    guide.checked = localStorage.getItem('letterGuide') === 'true'
  } catch {}
  guide.onchange = () => {
    lift()
    try {
      localStorage.setItem('letterGuide', String(guide.checked))
    } catch {}
    if (guide.checked) notify('Pen strokes align on release. Turn off for diagrams and equations.')
  }
  function instructions() {
    const enabled = writing && input === 'space'
    el('placeSwitch').hidden = !enabled
    el('prompt').textContent =
      enabled && inPlace.checked
        ? 'Pen · Hold Space per letter. Release to advance, then return your hand. Shift on release adds another stroke.'
        : {
            auto: 'Experimental · Pause for green, then write. Pause to lift. Reposition slowly with your whole hand.',
            pinch: 'Aim the cyan dot. Touch thumb to index to draw.',
            space: 'Aim the cyan dot. Hold Space to draw, release to move.',
          }[input]
  }
  inPlace.onchange = () => {
    lift()
    instructions()
    if (inPlace.checked)
      notify('Use the pen. Release Space to move to the next letter. Esc to move freely.')
  }
  const coarse = navigator.maxTouchPoints > 0 && !matchMedia('(pointer:fine)').matches
  const lessons = calibration((settings) => {
    profile = settings.profile
    scaleMode(true, settings.gain)
    setSmoothing(settings.strength)
    mode(settings.pinch ? 'pinch' : 'space')
    try {
      localStorage.setItem('handProfile', JSON.stringify({ ...profile, pinch: settings.pinch }))
      return true
    } catch {
      return false
    }
  })
  const btnCalibrate = el('calibrate') as HTMLButtonElement
  btnCalibrate.onclick = () => {
    lift()
    clearTimeout(timer)
    lessons.start()
  }
  let worker: Worker | undefined
  let stream: MediaStream | undefined
  let raf = 0,
    timer = 0,
    generation = 0
  let space = false,
    blocked = false
  const status = (s: string) => {
    if (el('tracking').textContent !== s) el('tracking').textContent = s
  }
  function lift() {
    history.gap()
    draw(null, false)
    motion.reset()
    auto.reset()
    el('cursor').classList.remove('ready')
    space = false
    el('tip').hidden = true
  }
  function stop(message?: string) {
    history.finish()
    lab.close()
    lessons.close()
    generation++
    cancelAnimationFrame(raf)
    clearTimeout(timer)
    worker?.terminate()
    worker = undefined
    stream?.getTracks().forEach((track) => track.stop())
    stream = undefined
    video.srcObject = null
    lift()
    motion.reset(true)
    el('air').hidden = true
    el('camera').setAttribute('aria-pressed', 'false')
    if (message) notify(message)
  }
  function lost() {
    history.gap()
    if (lab.active) {
      lab.lost()
      return
    }
    if (lessons.active) {
      lessons.sample()
      return
    }
    lift()
    status('Show your hand')
  }
  let paused = false
  // Consume sideways return motion while hovering, leaving the filtered hand
  // position and raw landmarks intact. The first ink frame starts at the dot.
  function manual(p: Point, down: boolean, more = false) {
    const { point, pen } = draw(p, down, more)
    motion.cursor = point ?? p
    return { point: motion.cursor, pen }
  }
  window.addEventListener('focus', () => {
    paused = false
  })
  function track(hand: Point[] | undefined, t: number) {
    if (paused || history.reviewing) return
    if (!hand || performance.now() - t > 200) {
      el('tip').hidden = true
      lost()
      return
    }
    const aspect = video.videoWidth / video.videoHeight
    const measurement = measure(hand, aspect, t)
    const wrist = cameraPoint(hand[0], aspect)
    if (lab.active) {
      const obs = lab.frame(measurement, wrist)
      if (obs) history.add(measurement, hand, aspect, obs)
      else history.gap()
      clearTimeout(timer)
      timer = window.setTimeout(lost, 240)
      return
    }
    const dot = el('tip')
    dot.hidden = false
    dot.style.left = (1 - hand[8].x) * 100 + '%'
    dot.style.top = hand[8].y * 100 + '%'
    if (lessons.active) {
      const obs = lessons.sample(measurement.palm >= 18 ? measurement : undefined)
      if (obs) history.add(measurement, hand, aspect, obs)
      else history.gap()
      clearTimeout(timer)
      timer = window.setTimeout(lost, 240)
      return
    }
    const p = motion.frame(
      measurement,
      +gain.value,
      smoothing(),
      innerWidth,
      innerHeight,
      profile,
      input === 'auto' ? wrist : undefined,
    )
    if (!p) {
      lost()
      return
    }
    const settings = {
      tool: tool(),
      profile,
      strength: smoothing(),
      gain: +gain.value,
      point: p,
      guided: writing && guide.checked && tool() === 'pen',
      inPlace: advancing(),
    }
    if (input === 'auto') {
      const available = canAutoDraw()
      if (!available) auto.reset()
      const accepted = available
        ? auto.next({ s: measurement, wrist, point: p }, profile.tremor, !!motion.suspect)
        : []
      el('cursor').classList.toggle('ready', auto.state === 'Ready' || auto.state === 'Checking')
      let pen = false
      if (!accepted.length) draw(p, false)
      else for (const reading of accepted) pen = draw(reading.point, true).pen
      history.add(measurement, hand, aspect, {
        ...settings,
        mode: 'Auto',
        pen,
        confirmed: accepted,
        auto: accepted.length > 0,
        state: available ? auto.state : 'Inactive',
      })
      status(available ? auto.state : 'Select pen or marker')
    } else {
      const down = input === 'pinch' ? motion.pinch.down : space
      if (!down) blocked = false
      const result = manual(p, down && !blocked)
      history.add(measurement, hand, aspect, {
        ...settings,
        mode: input === 'pinch' ? 'Pinch' : 'Space',
        ...result,
        space: input === 'space' ? space : undefined,
        state:
          input === 'pinch'
            ? motion.pinch.down
              ? 'Closed'
              : motion.pinch.armed
                ? 'Open'
                : 'Unarmed'
            : space
              ? 'Pressed'
              : 'Released',
      })
      status(
        down && !blocked
          ? 'Drawing'
          : input === 'pinch' && !motion.pinch.armed
            ? 'Open your fingers'
            : 'Hand tracked',
      )
    }
    clearTimeout(timer)
    timer = window.setTimeout(lost, 240)
  }
  async function start() {
    const id = ++generation
    el('camera').setAttribute('aria-pressed', 'true')
    el('air').hidden = el('preview').hidden = false
    testButton.disabled = btnCalibrate.disabled = true
    status('Allow camera access')
    try {
      const feed = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      })
      if (id !== generation) {
        feed.getTracks().forEach((t) => t.stop())
        return
      }
      stream = feed
      feed.getVideoTracks()[0].onended = () => {
        if (id === generation) stop('Camera disconnected')
      }
      video.srcObject = feed
      await video.play()
      if (id !== generation) return
      status('Loading tracker…')
      const tracker = (worker = new Worker(new URL('./tracker.ts', import.meta.url), { type: 'module' }))
      const failed = () => {
        if (id === generation) stop('Tracking failed. Try the latest Chrome with hardware acceleration.')
      }
      tracker.onerror = failed
      let last = -1
      // Keep at most one frame in flight to avoid recording a backlog of old gestures.
      async function capture() {
        if (id !== generation) return
        const frame = video.getVideoPlaybackQuality?.().totalVideoFrames || video.currentTime
        if (video.readyState < 2 || frame === last) {
          raf = requestAnimationFrame(capture)
          return
        }
        last = frame
        try {
          const t = performance.now()
          const image = await createImageBitmap(video)
          if (id !== generation) {
            image.close()
            return
          }
          tracker.postMessage({ image, t }, [image])
        } catch {
          failed()
        }
      }
      tracker.onmessage = ({ data }) => {
        if (id !== generation) return
        if (data.error) {
          failed()
          return
        }
        if (data.ready) {
          testButton.disabled = btnCalibrate.disabled = false
          status('Show your hand')
        } else track(data.hand, data.t)
        raf = requestAnimationFrame(capture)
      }
    } catch (e) {
      if (id === generation)
        stop(
          e instanceof DOMException && e.name === 'NotAllowedError'
            ? 'Allow camera access in browser settings to use Air draw.'
            : 'Could not open the camera. Check your device and try again.',
        )
    }
  }
  el('camera').onclick = () => (el('air').hidden ? start() : stop())
  el('stop').onclick = () => stop()
  el('fold').onclick = () => {
    el('preview').hidden = !el('preview').hidden
  }
  function scaleMode(write: boolean, override?: number) {
    if (writing !== write) lift()
    writing = write
    el('guideSwitch').hidden = !write
    instructions()
    gain.min = write ? '0.25' : '1'
    gain.max = write ? '3' : '10'
    gain.step = write ? '0.05' : '0.5'
    gain.value = String(override ?? (write ? 1 : 4))
    try {
      const key = write ? 'writeGain' : 'sensitivity'
      if (override === undefined) gain.value = localStorage.getItem(key) ?? gain.value
      else localStorage.setItem(key, gain.value)
      localStorage.setItem('airScale', write ? 'write' : 'sketch')
    } catch {}
    el('write').setAttribute('aria-pressed', String(write))
    el('sketch').setAttribute('aria-pressed', String(!write))
    el('amount').textContent = gain.value + '×'
  }
  el('write').onclick = () => scaleMode(true)
  el('sketch').onclick = () => scaleMode(false)
  gain.oninput = () => scaleMode(writing, +gain.value)
  function mode(next: InputMode) {
    lift()
    input = next
    for (const id of ['space', 'pinch', 'auto']) el(id).setAttribute('aria-pressed', String(id === next))
    testButton.hidden = input !== 'auto'
    instructions()
  }
  let usePinch = coarse
  try {
    const saved = JSON.parse(localStorage.getItem('handProfile') ?? 'null')
    if (
      saved &&
      saved.close > 0 &&
      saved.release > saved.close &&
      saved.release < 5 &&
      saved.tremor >= 1 &&
      saved.tremor <= 4
    ) {
      profile = saved
      usePinch = saved.pinch
    }
    writing = localStorage.getItem('airScale') !== 'sketch'
  } catch {}
  scaleMode(writing)
  mode(usePinch ? 'pinch' : 'space')
  el('space').onclick = () => mode('space')
  el('pinch').onclick = () => mode('pinch')
  el('auto').onclick = () => mode('auto')
  function position(p: Point) {
    lift()
    motion.cursor = p
    draw(p, false)
  }
  function center() {
    position({ x: innerWidth / 2, y: innerHeight / 2 })
  }
  el('center').onclick = center
  window.addEventListener('pagehide', () => stop())
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop()
  })
  window.addEventListener('blur', () => {
    paused = true
    history.finish()
    if (lab.active) lab.lost()
    lift()
    blocked = true
    draw(null, false)
  })
  return {
    get guided() {
      return writing && guide.checked
    },
    get inPlace() {
      return advancing()
    },
    get active() {
      return !el('air').hidden
    },
    center,
    position,
    block() {
      if (input === 'auto') lift()
      blocked = true
      space = false
      draw(null, false)
    },
    spaceKey(held: boolean, more = false) {
      if (lab.active || lessons.active || history.reviewing) return true
      if (input !== 'space' || !this.active) return false
      space = held
      if (motion.cursor && motion.raw) manual(motion.cursor, held && !blocked, more)
      return true
    },
  }
}
