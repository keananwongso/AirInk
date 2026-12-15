import {
  HandMotion,
  Pinch,
  calibrate,
  clamp,
  defaults,
  quantile,
  type Sample,
  type Profile,
} from './motion.ts'
import { paint, extent, type Ink } from './scene.ts'

const el = (id: string) => document.getElementById(id)!
const btn = (id: string) => el(id) as HTMLButtonElement
const modal = el('training') as HTMLDialogElement
const size = el('size') as HTMLInputElement
const progress = el('progress') as HTMLProgressElement
const presets = [
  { name: 'Light', strength: 0.25 },
  { name: 'Balanced', strength: 0.6 },
  { name: 'Steady', strength: 0.95 },
]
type Frame = Sample & { space: boolean }
export type Settings = { profile: Profile; gain: number; strength: number; pinch: boolean }

// Use the same filtered point for hover, ink and all three replays.
function practiceTrace(pinch: boolean, profile: Profile, strength: number) {
  const motion = new HandMotion()
  const ink: Ink[] = []
  let writing = false
  function add(frame: Frame | null) {
    if (!frame) {
      motion.reset()
      writing = false
      return
    }
    const point = motion.frame(frame, 1, strength, 1440, 1440, profile)
    if (!point) {
      writing = false
      return
    }
    const down = pinch ? motion.pinch.down : frame.space
    if (down) {
      if (!writing) ink.push({ kind: 'pen', points: [], color: '#ff916a', width: 2 })
      ink.at(-1)!.points.push(point)
    }
    writing = down
    return { point, down, armed: motion.pinch.armed }
  }
  return { ink, add }
}

function preview(canvas: HTMLCanvasElement, ink: Ink[]) {
  const ctx = canvas.getContext('2d')!
  ctx.resetTransform()
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  if (!ink.length) return
  const b = extent(ink)
  const scale = Math.min((canvas.width - 46) / b.w, (canvas.height - 42) / b.h, 6)
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.scale(scale, scale)
  ctx.translate(-b.x - b.w / 2, -b.y - b.h / 2)
  paint(
    ctx,
    ink.map((i) => ({ ...i, width: 5 / scale })),
  )
}

export function calibration(apply: (settings: Settings) => boolean) {
  let step = 0,
    samples: Sample[] = [],
    open: Sample[] = [],
    closed: Sample[] = [],
    taps: Sample[] = []
  let profile = defaults,
    detector = new Pinch(),
    tapCount = 0
  let collecting = false,
    start = 0,
    held = false,
    usingPinch = true
  let frames: (Frame | null)[] = [],
    choice = 1,
    trials: Ink[][] = []
  let saved: Settings | undefined
  const scratch = el('scratch') as HTMLCanvasElement
  const cursor = el('practiceCursor')
  const ctx = scratch.getContext('2d')!
  let trace = practiceTrace(usingPinch, profile, 0.6)
  let left = 0,
    top = 0
  function livePoint(frame: Frame | null) {
    const result = trace.add(frame)
    cursor.hidden = !result
    if (!result) {
      el('signal').textContent = 'Show your hand'
      return
    }
    const { point, down, armed } = result
    el('signal').textContent = down ? 'Pen down' : usingPinch && !armed ? 'Open fingers' : 'Pen up'
    // The pad holds its scale while writing. Only pan when the tip reaches the edge.
    const w = scratch.width / 2,
      h = scratch.height / 2
    const margin = (18 * w) / Math.max(1, scratch.clientWidth)
    left = clamp(left, point.x - w + margin, point.x - margin)
    top = clamp(top, point.y - h + margin, point.y - margin)
    cursor.style.left = ((point.x - left) / w) * 100 + '%'
    cursor.style.top = ((point.y - top) / h) * 100 + '%'
    cursor.classList.toggle('down', down)
    ctx.setTransform(2, 0, 0, 2, -2 * left, -2 * top)
    ctx.clearRect(left, top, w, h)
    paint(ctx, trace.ink)
    if (down && next.disabled) {
      const ink = trace.ink
      next.disabled = ink.reduce((sum, i) => sum + i.points.length, 0) < 8 || extent(ink).h < 10
    }
    return result
  }
  const next = btn('next'),
    retry = btn('retry'),
    skip = btn('skip')
  function message(text: string) {
    el('feedback').textContent = text
  }
  function title(heading: string, description: string) {
    el('lesson').textContent = heading
    el('instruction').textContent = description
  }
  function updateSize() {
    const heights = trials[choice].flatMap((i) => i.points.map((p) => p.y))
    const h = quantile(heights, 0.98) - quantile(heights, 0.02)
    const scale = (Math.max(8, h) * innerWidth) / 1440
    const gain = clamp(Math.round((+size.value / scale) * 20) / 20, 0.25, 3)
    el('height').textContent = Math.round(scale * gain) + ' px'
    const actual = el('actual') as HTMLCanvasElement
    const ctx = actual.getContext('2d')!
    ctx.resetTransform()
    ctx.clearRect(0, 0, actual.width, actual.height)
    const ink = trials[choice]
    const b = extent(ink)
    const zoom = actual.width / Math.max(1, actual.clientWidth)
    const factor = (gain * innerWidth) / 1440
    ctx.translate(actual.width / 2, actual.height / 2)
    ctx.scale(zoom * factor, zoom * factor)
    ctx.translate(-b.x - b.w / 2, -b.y - b.h / 2)
    paint(
      ctx,
      ink.map((i) => ({ ...i, width: 2.5 / factor })),
    )
    return gain
  }
  size.oninput = updateSize
  btn('quit').onclick = () => modal.close()

  function practice(pinch: boolean) {
    held = false
    usingPinch = pinch
    frames = []
    trace = practiceTrace(pinch, profile, 0.6)
    left = 720 - scratch.width * 0.12
    top = 720 - scratch.height * 0.25
    cursor.hidden = true
    detector = new Pinch()
    next.disabled = true
    btn('tryPinch').setAttribute('aria-pressed', String(pinch))
    btn('trySpace').setAttribute('aria-pressed', String(!pinch))
    title(
      'Write “hello”',
      pinch
        ? 'Aim the cyan dot. Pinch to write and release to move.'
        : 'Aim the cyan dot. Hold Space to write and release to move.',
    )
    preview(el('scratch') as HTMLCanvasElement, [])
    message('Rest your elbow and keep your wrist loose. The dot shrinks when you draw.')
  }
  btn('tryPinch').onclick = () => practice(true)
  btn('trySpace').onclick = () => practice(false)
  function show(n: number) {
    step = n
    held = collecting = false
    samples = []
    tapCount = 0
    detector = new Pinch()
    progress.value = 0
    progress.hidden = n === 3
    el('count').textContent = ''
    el('stage').textContent = n === 5 ? 'Profile ready' : 'Hand calibration · ' + (n + 1) + ' of 5'
    el('sampleView').hidden = n >= 4
    el('practice').hidden = n !== 3
    el('compare').hidden = n !== 4
    el('privacy').textContent =
      'Only hand measurements and practice strokes are used. Everything stays in this browser.'
    next.disabled = false
    retry.hidden = n === 0
    retry.textContent = 'Start over'
    skip.hidden = n > 3
    skip.textContent = n === 3 ? 'Skip writing' : 'Skip pinch'
    message('')
    if (n < 2) {
      title(
        n === 0 ? 'Rest with fingers apart' : 'Hold a gentle pinch',
        n === 0
          ? 'Rest your elbow. Hold your index finger and thumb the way you would between letters. Keep a small gap.'
          : 'Touch your thumb to your index finger as you would to draw. Hold still without squeezing.',
      )
      next.textContent = 'Measure'
      el('count').textContent = 'Hold for 1 second'
    } else if (n === 2) {
      title(
        'Pinch and release 3 times',
        'Open your fingers first. Watch the indicator switch between Pen down and Pen up. Try your usual writing grip.',
      )
      next.textContent = 'Continue'
      next.disabled = true
      el('count').textContent = '0 / 3 pinches'
      retry.textContent = 'Remeasure'
      taps = []
    } else if (n === 3) {
      next.textContent = 'Compare'
      retry.textContent = 'Try again'
      practice(usingPinch)
    } else if (n === 4) {
      title(
        'Which feels closest?',
        'These are three replays of the same movement. Pick the most legible one, then set the height of your letters on the board.',
      )
      retry.textContent = 'Rewrite'
      next.textContent = 'Apply profile'
      choice = 1
      trials = presets.map((p) => {
        const trial = practiceTrace(usingPinch, profile, p.strength)
        frames.forEach(trial.add)
        return trial.ink
      })
      el('trials').replaceChildren()
      presets.forEach((preset, i) => {
        const b = document.createElement('button')
        const canvas = document.createElement('canvas')
        canvas.width = 360
        canvas.height = 210
        preview(canvas, trials[i])
        b.append(canvas, preset.name)
        b.setAttribute('aria-pressed', String(i === choice))
        b.onclick = () => {
          choice = i
          for (const child of el('trials').children)
            child.setAttribute('aria-pressed', String(child === b))
          updateSize()
        }
        el('trials').append(b)
      })
      updateSize()
    } else {
      title(
        'Ready to write',
        (saved!.pinch ? 'Pinch' : 'Space') +
          ' · ' +
          saved!.gain +
          '× sensitivity · ' +
          Math.round(saved!.strength * 100) +
          '% stabilization. Option / Alt + click to place the pen.',
      )
      next.textContent = 'Done'
      retry.textContent = 'Export test data'
      el('privacy').textContent =
        'Optional JSON contains relative finger paths, pinch distances, timing and your choices. No images, video or board content. Motion history, if enabled, keeps separate local clips.'
    }
    modal.scrollTop = 0
  }
  function finish(written: boolean) {
    saved = {
      profile,
      gain: written ? updateSize() : 1,
      strength: written ? presets[choice].strength : 0.6,
      pinch: usingPinch,
    }
    const stored = apply(saved)
    show(5)
    if (!stored) message('Applied for this session. Browser storage is unavailable.')
  }
  next.onclick = () => {
    if (step < 2) {
      samples = []
      start = 0
      collecting = true
      next.disabled = true
      retry.hidden = false
      retry.textContent = 'Retry'
      message('Keep your hand still and visible.')
    } else if (step === 2) show(3)
    else if (step === 3) show(4)
    else if (step === 4) finish(true)
    else modal.close()
  }
  skip.onclick = () => {
    if (step === 3) {
      frames = []
      finish(false)
      return
    }
    profile = defaults
    usingPinch = false
    open = []
    closed = []
    taps = []
    show(3)
  }
  retry.onclick = () => {
    if (step === 5) {
      function relative(data: (Sample | null)[]) {
        const first = data.find((p) => p !== null)
        if (!first) return []
        return data.map((p) =>
          p ? { ...p, t: Math.round(p.t - first.t), x: p.x - first.x, y: p.y - first.y } : null,
        )
      }
      const data = {
        version: 1,
        viewportWidth: innerWidth,
        settings: saved,
        open: relative(open),
        closed: relative(closed),
        taps: relative(taps),
        hello: relative(frames),
      }
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }))
      link.download = 'airink-calibration.json'
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 10000)
    } else if (step >= 3) show(3)
    else show(collecting ? step : 0)
  }

  function sample(p?: Sample) {
    if (step >= 4) return
    if (!p) {
      if (collecting) {
        samples = []
        start = 0
        progress.value = 0
      }
      if (step === 3) {
        livePoint(null)
        if (frames.at(-1)) frames.push(null)
      }
      held = false
      detector = new Pinch()
      el('signal').textContent = 'Show your hand'
      return
    }
    const meter = el('meter')
    const max = Math.max(1, profile.release * 1.5)
    const pct = (v: number) => clamp((100 * v) / max, 0, 100) + '%'
    meter.querySelector('b')!.style.left = pct(p.gap)
    meter.style.background =
      step < 2
        ? ''
        : 'linear-gradient(to right,#e8714b ' +
          pct(profile.close) +
          ',#52525a ' +
          pct(profile.close) +
          ' ' +
          pct(profile.release) +
          ',#449477 ' +
          pct(profile.release) +
          ')'
    if (step === 3) {
      const frame = { ...p, space: held }
      if (!trace.ink.length && frames.length >= 120) frames = frames.slice(-60)
      if (frames.length >= 900) {
        cursor.hidden = true
        message('Practice limit reached. Compare your strokes or try again.')
        return
      }
      frames.push(frame)
      const result = livePoint(frame)
      if (!result) return
      return {
        mode: usingPinch ? 'Calibration · Pinch' : 'Calibration · Space',
        tool: 'Practice',
        profile,
        gain: 1,
        strength: 0.6,
        point: result.point,
        pen: result.down,
        space: usingPinch ? undefined : held,
      }
    }
    const pose = step
    const wasDown = detector.down
    const down = detector.next(p.gap, profile)
    el('signal').textContent =
      step < 2 ? 'Hand tracked' : down ? 'Pen down' : detector.armed ? 'Pen up' : 'Open fingers'
    if (collecting) {
      if (!start) start = p.t
      const time = p.t - start - 500
      if (time < 0) return
      samples.push(p)
      progress.value = Math.min(time / 1000, samples.length / 12)
      if (progress.value < 1) return
      collecting = false
      if (step === 0) {
        open = samples
        show(1)
      } else {
        closed = samples
        const result = calibrate(open, closed)
        if (!result) {
          show(0)
          message(
            'Those poses were too similar. Try again with a wider gap when open and both fingertips facing the camera.',
          )
        } else {
          profile = result
          usingPinch = true
          show(2)
        }
      }
    } else if (step === 2) {
      if (taps.length < 600 && tapCount < 3) taps.push(p)
      if (wasDown && !down && tapCount < 3) {
        tapCount++
        el('count').textContent = tapCount + ' / 3 pinches'
        progress.value = tapCount / 3
        if (tapCount === 3) next.disabled = false
      }
    }
    return {
      mode: ['Rest pose', 'Pinch pose', 'Pinch test'][pose],
      tool: 'Calibration',
      profile,
      gain: 1,
      strength: 0,
      point: p,
      pen: false,
      state: down ? 'Closed' : 'Open',
    }
  }

  modal.addEventListener('keydown', (e) => {
    e.stopPropagation()
    if (step === 3 && !usingPinch && e.code === 'Space') {
      e.preventDefault()
      if (!e.repeat) held = true
    }
  })
  modal.addEventListener('keyup', (e) => {
    e.stopPropagation()
    if (e.code === 'Space') held = false
  })
  modal.onclose = () => {
    el('preview').prepend(el('feed'))
    frames = []
    samples = []
    open = []
    closed = []
    taps = []
    trials = []
    trace.ink.length = 0
    cursor.hidden = true
    el('trials').replaceChildren()
    preview(el('actual') as HTMLCanvasElement, [])
    preview(el('scratch') as HTMLCanvasElement, [])
  }
  return {
    get active() {
      return modal.open
    },
    start() {
      profile = defaults
      el('mirror').append(el('feed'))
      modal.showModal()
      show(0)
    },
    sample,
    close() {
      modal.close()
    },
  }
}
