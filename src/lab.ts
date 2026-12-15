import { LetterGuide } from './letter-guide.ts'
import { AutoPen, autoVersion, type Reading } from './auto.ts'
import { HandMotion, type Point, type Sample, type Profile } from './motion.ts'
import { paint, type Ink } from './scene.ts'

const exercises = [
  ['Hover', 'Move left and right without drawing. Leave Space up. Look for unwanted marks.'],
  ['Two lines', 'Pause, then draw two separate lines. Hold Space only during each stroke.'],
  ['123', 'Write three separate digits. Hold Space when you mean to draw, release between digits.'],
  ['hello', 'Write naturally with small motions. Hold Space only while writing.'],
  ['Free draw', 'Draw a diagram or a few loops. Label each stroke with Space.'],
]

type Row = Reading & { space: boolean; auto: boolean; state: string }
const el = (id: string) => document.getElementById(id)!
const dialog = el('lab') as HTMLDialogElement

// Both panes share screen coordinates and a fixed scale. Space is recorded
// alongside the detector's output and never passed to the detector.
function pane(id: string, color: string) {
  const canvas = el(id) as HTMLCanvasElement
  const ctx = canvas.getContext('2d')!
  const original: Ink[] = [],
    guided: Ink[] = []
  const letters = id === 'reference' ? new LetterGuide() : undefined
  let path: Ink | undefined
  let showGuide = false
  function render() {
    ctx.resetTransform()
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.scale(2, 2)
    paint(ctx, showGuide ? guided : original)
    if (path) paint(ctx, [path])
  }
  return {
    lift() {
      if (!path) return
      original.push(path)
      if (letters) guided.push({ ...path, points: letters.finish(path.points, performance.now()) })
      path = undefined
      if (showGuide) render()
    },
    mark(point: Point) {
      if (!path) path = { kind: 'pen', color, width: 2, points: [] }
      path.points.push(point)
      render()
    },
    guide(on: boolean) {
      showGuide = on
      render()
    },
    clear() {
      path = undefined
      original.length = guided.length = 0
      letters?.reset()
      render()
    },
  }
}

export function motionLab() {
  const ref = pane('reference', '#65e6ce'),
    guess = pane('predicted', '#ff916a')
  const guide = el('labGuide') as HTMLInputElement
  guide.onchange = () => {
    ref.guide(guide.checked)
    el('referenceTitle').textContent = guide.checked ? 'Space · Aligned' : 'Space · Your reference'
  }
  const selector = el('task') as HTMLSelectElement
  const record = el('record') as HTMLButtonElement
  const download = el('trace') as HTMLButtonElement
  const motion = new HandMotion(),
    auto = new AutoPen<Row>()
  let rows: (Row | null)[] = []
  let held = false,
    running = false
  let profile: Profile, strength: number
  let hits = 0,
    positives = 0,
    predicted = 0
  const indicators = dialog.querySelectorAll<HTMLElement>('.air-cursor')
  for (const [label] of exercises) selector.add(new Option(label, label))
  function status(text: string) {
    if (el('labStatus').textContent !== text) el('labStatus').textContent = text
  }
  function lost() {
    if (running && rows.at(-1)) rows.push(null)
    motion.reset()
    auto.reset()
    ref.lift()
    guess.lift()
    indicators.forEach((dot) => (dot.hidden = true))
    held = false
    if (running) status('Show your hand')
  }
  function stop() {
    running = false
    lost()
    selector.disabled = false
    record.textContent = 'Retry'
    download.disabled = !rows.length
    function percent(n: number) {
      return n ? Math.round((100 * hits) / n) + '%' : '—'
    }
    status(
      rows.length
        ? 'Precision ' +
            percent(predicted) +
            ' · Recall ' +
            percent(positives) +
            ' · ' +
            (predicted - hits) +
            ' extra frames'
        : 'No samples yet',
    )
  }
  let exercise = ''
  function start() {
    exercise = selector.value
    rows = []
    lost()
    ref.clear()
    guess.clear()
    motion.reset(true)
    motion.cursor = { x: 130, y: 70 }
    running = true
    hits = positives = predicted = 0
    selector.disabled = download.disabled = true
    record.textContent = 'Finish'
    status('Show your hand')
    dialog.focus()
  }
  function frame(s: Sample, wrist: Point) {
    if (!running) return
    const point = motion.frame(s, 1440 / 500, strength, 500, 140, profile, wrist)
    if (!point) {
      lost()
      return
    }
    const row: Row = { s, wrist, point, space: held, auto: false, state: '' }
    rows.push(row)
    const marks = auto.next(row, profile.tremor, !!motion.suspect)
    row.state = auto.state
    if (held) {
      ref.mark(point)
      positives++
    } else ref.lift()
    if (!marks.length) guess.lift()
    for (const item of marks) {
      item.auto = true
      predicted++
      if (item.space) hits++
      guess.mark(item.point)
    }
    indicators.forEach((dot, i) => {
      dot.hidden = false
      dot.style.left = point.x / 5 + '%'
      dot.style.top = point.y / 1.4 + '%'
      dot.classList.toggle('down', i === 0 ? held : row.auto)
      dot.classList.toggle('ready', i === 1 && (auto.state === 'Ready' || auto.state === 'Checking'))
    })
    status('Space ' + (held ? 'down' : 'up') + ' · Auto ' + auto.state.toLowerCase())
    if (rows.length >= 1200) stop()
    return {
      mode: 'Lab · ' + exercise,
      tool: 'Reference',
      point,
      pen: row.space,
      space: row.space,
      auto: row.auto,
      state: row.state,
      confirmed: marks,
      profile,
      strength,
      gain: 1,
    }
  }
  selector.onchange = () => {
    el('exercise').textContent = exercises[selector.selectedIndex][1]
    if (!running) record.textContent = 'Start test'
  }
  record.onclick = () => (running ? stop() : start())
  el('leaveLab').onclick = () => dialog.close()

  download.onclick = () => {
    const first = rows[0]!
    const data = rows.map((r) =>
      r
        ? {
            ms: r.s.t - first.s.t,
            tip: [r.s.x - first.s.x, r.s.y - first.s.y],
            wrist: [r.wrist.x - first.s.x, r.wrist.y - first.s.y],
            palm: r.s.palm,
            space: r.space,
            auto: r.auto,
            state: r.state,
          }
        : null,
    )
    const link = document.createElement('a')
    link.download = 'airink-auto-' + exercise.replace(' ', '-') + '.json'
    link.href = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify({
            version: 1,
            autoVersion,
            exercise,
            strength,
            tremor: profile.tremor,
            frames: data,
          }),
        ],
        { type: 'application/json' },
      ),
    )
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 10000)
  }
  dialog.onkeydown = (e) => {
    if (running && e.code === 'Space') {
      e.preventDefault()
      if (!e.repeat) held = true
    }
  }
  dialog.onkeyup = (e) => {
    if (e.code === 'Space') held = false
  }
  dialog.onclose = () => {
    stop()
    rows = []
    ref.clear()
    guess.clear()
  }
  return {
    get active() {
      return dialog.open
    },
    open(p: Profile, smooth: number) {
      profile = p
      strength = smooth
      selector.selectedIndex = 0
      selector.dispatchEvent(new Event('change'))
      download.disabled = true
      status('Ready for a test')
      dialog.showModal()
    },
    close() {
      dialog.close()
    },
    frame,
    lost,
  }
}
