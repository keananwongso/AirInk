import { openDB } from 'idb'
import { Segment, correct, outcomes, type Observation, type Clip } from './recording.ts'
import { type Point, type Sample } from './motion.ts'

const el = (id: string) => document.getElementById(id)!
const button = (id: string) => el(id) as HTMLButtonElement
const input = (id: string) => el(id) as HTMLInputElement
const dialog = el('motionHistory') as HTMLDialogElement
const picker = el('clipList') as HTMLSelectElement
const canvas = el('trajectory') as HTMLCanvasElement
const strip = el('timeStrip') as HTMLCanvasElement
const start = input('sliceStart'),
  end = input('sliceEnd')
const limit = 40
// Use an independent store so enabling, pruning or clearing motion data
// never migrates or modifies any whiteboards.
let connection: ReturnType<typeof openDB> | undefined
function database() {
  return (connection ??= openDB('airink-motion', 1, {
    upgrade(db) {
      const clips = db.createObjectStore('clips', { keyPath: 'id' })
      clips.createIndex('created', 'created')
    },
  }))
}

export function motionHistory(lift: () => void, notify: (message: string) => void) {
  let enabled = false,
    segment: Segment | undefined,
    lastSave = 0
  let pending = Promise.resolve()
  let clips: Clip[] = [],
    selected: Clip | undefined
  const change = (on: boolean) => {
    enabled = on
    input('rememberMotion').checked = input('saveMotion').checked = on
    el('historyIndicator').hidden = !on
    el('motionNotice').hidden = el('labNotice').hidden = !on
    try {
      localStorage.setItem('motionHistory', String(on))
    } catch {}
  }
  try {
    change(localStorage.getItem('motionHistory') === 'true')
  } catch {}
  function error() {
    segment = undefined
    change(false)
    const message = 'Motion history could not be saved. Recording is off. Check browser storage.'
    if (dialog.open) el('reviewStatus').textContent = message
    else notify(message)
  }
  function save(final = false) {
    if (!segment) return
    const clip = segment.clip
    if (final) segment = undefined
    pending = pending
      .then(async () => {
        const tx = (await database()).transaction('clips', 'readwrite')
        await tx.store.put(clip)
        const n = await tx.store.count()
        if (n > limit) {
          const old = await tx.store.index('created').getAllKeys(undefined, n - limit)
          for (const key of old) await tx.store.delete(key)
        }
        await tx.done
      })
      .catch(error)
  }
  function toggle(e: Event) {
    const on = (e.target as HTMLInputElement).checked
    if (!on) save(true)
    change(on)
    if (!dialog.open)
      notify(on ? 'Saving the last 40 motion clips in this browser.' : 'Motion recording off')
  }
  input('rememberMotion').onchange = input('saveMotion').onchange = toggle
  window.addEventListener('storage', (e) => {
    if (e.key === 'motionHistory' && e.newValue !== 'true') {
      save(true)
      change(false)
    }
  })
  function add(s: Sample, hand: Point[], aspect: number, obs: Observation) {
    if (!enabled || dialog.open) return
    if (segment?.changed(s, obs)) save(true)
    if (!segment) {
      segment = new Segment(s, obs)
      lastSave = s.t
    }
    segment.append(s, hand, aspect, obs)
    if (s.t - lastSave > 2000) {
      lastSave = s.t
      save()
    }
  }

  function showList() {
    picker.replaceChildren()
    for (const c of clips) {
      const time = new Date(c.created).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
      })
      const mode = c.mode + (c.inPlace ? ' · In place' : '') + (c.guided ? ' · Guided' : '')
      picker.add(
        new Option(mode + ' · ' + time + ' · ' + (c.frames.at(-1)!.ms / 1000).toFixed(1) + 's', c.id),
      )
    }
    select()
  }
  function select() {
    selected = clips.find((c) => c.id === picker.value)
    el('reviewClip').hidden = !selected
    el('emptyHistory').hidden = !!selected
    el('reviewStatus').textContent = ''
    if (!selected) return
    const frames = selected.frames
    start.max = end.max = String(frames.length - 1)
    const first = frames.findIndex((f) => f.pen)
    range(Math.max(0, first - 5), Math.min(frames.length - 1, Math.max(0, first) + 5))
  }
  picker.onchange = select
  function range(a: number, b: number) {
    start.value = String(a)
    end.value = String(b)
    render()
  }
  start.oninput = () => range(+start.value, Math.max(+end.value, +start.value))
  end.oninput = () => range(Math.min(+start.value, +end.value), +end.value)
  let scale = 1,
    ox = 0,
    oy = 0
  function render() {
    if (!selected) return
    const { frames } = selected
    const a = +start.value,
      b = +end.value
    const label = (ms: number) => (ms / 1000).toFixed(2) + 's'
    el('rangeText').textContent =
      label(frames[a].ms) + ' – ' + label(frames[b].ms) + ' · ' + (b - a + 1) + ' frames'
    const { marked, extra, missed } = outcomes(selected)
    el('marked').textContent = marked + ' labelled · ' + extra + ' extra ink · ' + missed + ' missed ink'
    const xs = frames.map((f) => f.x),
      ys = frames.map((f) => f.y)
    const left = Math.min(...xs),
      top = Math.min(...ys)
    const w = Math.max(...xs) - left,
      h = Math.max(...ys) - top
    scale = Math.min((canvas.width - 72) / Math.max(w, 1), (canvas.height - 72) / Math.max(h, 1), 12)
    ox = (canvas.width - w * scale) / 2 - left * scale
    oy = (canvas.height - h * scale) / 2 - top * scale
    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.lineCap = 'round'
    function dot(i: number, color: string, r: number) {
      const p = frames[i]
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.arc(p.x * scale + ox, p.y * scale + oy, r, 0, Math.PI * 2)
      ctx.fill()
    }
    function line(i: number, color: string, width: number) {
      const p = frames[i],
        q = frames[i - 1]
      if (p.breakBefore || !q) {
        dot(i, color, width / 2)
        return
      }
      ctx.strokeStyle = color
      ctx.lineWidth = width
      ctx.beginPath()
      ctx.moveTo(q.x * scale + ox, q.y * scale + oy)
      ctx.lineTo(p.x * scale + ox, p.y * scale + oy)
      ctx.stroke()
    }
    const bar = strip.getContext('2d')!
    const step = strip.width / frames.length
    bar.clearRect(0, 0, strip.width, strip.height)
    for (let i = a; i <= b; i++) line(i, '#c6edfc', 20)
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i]
      const color =
        f.correction === true
          ? '#008568'
          : f.correction === false
            ? '#7940bc'
            : f.pen
              ? '#ed4430'
              : '#787985'
      bar.fillStyle = f.pen ? '#ed4430' : '#787985'
      bar.fillRect(i * step, 3, step + 0.5, 16)
      if (f.correction !== null) {
        bar.fillStyle = color
        bar.fillRect(i * step, 23, step + 0.5, 14)
      }
      if (f.breakBefore && i > 0) {
        bar.fillStyle = '#c3c4c5'
        bar.fillRect(i * step, 0, 2, strip.height)
      }
      if (f.pen && !frames[i - 1]?.pen) dot(i, color, 4)
      else line(i, color, f.pen || f.correction !== null ? 5 : 2)
    }
    bar.fillStyle = '#009fdd40'
    bar.fillRect(a * step, 0, (b - a + 1) * step, strip.height)
    bar.fillStyle = '#009fdd'
    bar.fillRect(a * step, 0, 3, strip.height)
    bar.fillStyle = '#191917'
    bar.fillRect((b + 1) * step - 3, 0, 3, strip.height)
    dot(a, '#009fdd', 10)
    dot(b, '#191917', 8)
    el('frameInfo').textContent =
      selected.tool +
      ' · ' +
      (frames[b].pen ? 'Pen down' : 'Pen up') +
      ' · Pinch gap ' +
      frames[b].gap.toFixed(2)
  }
  canvas.onclick = (e) => {
    if (!selected) return
    const r = canvas.getBoundingClientRect()
    const x = ((e.clientX - r.left) * canvas.width) / r.width,
      y = ((e.clientY - r.top) * canvas.height) / r.height
    let d = Infinity,
      index = 0
    selected.frames.forEach((p, i) => {
      const delta = Math.hypot(p.x * scale + ox - x, p.y * scale + oy - y)
      if (delta < d) {
        index = i
        d = delta
      }
    })
    range(Math.max(0, index - 3), Math.min(selected.frames.length - 1, index + 3))
  }
  let anchor = 0
  function frameAt(e: PointerEvent) {
    const rect = strip.getBoundingClientRect()
    const count = selected!.frames.length
    return Math.max(0, Math.min(count - 1, Math.floor(((e.clientX - rect.left) * count) / rect.width)))
  }
  strip.onpointerdown = (e) => {
    if (!selected || !e.isPrimary) return
    strip.setPointerCapture(e.pointerId)
    anchor = frameAt(e)
    range(anchor, anchor)
  }
  strip.onpointermove = (e) => {
    if (!selected || !strip.hasPointerCapture(e.pointerId)) return
    const at = frameAt(e)
    range(Math.min(at, anchor), Math.max(at, anchor))
  }
  function annotate(value: boolean | null) {
    if (!selected) return
    const clip = selected,
      a = +start.value,
      b = +end.value
    correct(clip, a, b, value)
    render()
    pending = pending
      .then(async () => {
        const tx = (await database()).transaction('clips', 'readwrite')
        const current: Clip | undefined = await tx.store.get(clip.id)
        if (!current) throw Error('Clip removed')
        correct(current, a, b, value)
        await tx.store.put(current)
        await tx.done
        if (selected === clip) el('reviewStatus').textContent = 'Labels saved on this device'
      })
      .catch(error)
  }
  button('markDraw').onclick = () => annotate(true)
  button('markHover').onclick = () => annotate(false)
  button('unmark').onclick = () => annotate(null)
  function download(all: boolean) {
    if (!selected) return
    const data = {
      version: 1,
      units:
        'hand xyz in mirrored 720-height camera units relative to the first index tip, z relative to wrist. Cursor xy in CSS pixels or practice coordinates. correction is explicit intent, null is unlabelled.',
      clips: all ? clips : [selected],
    }
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }))
    link.download = 'airink-motion-' + (all ? 'all' : selected.created) + '.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 10000)
  }
  button('downloadClip').onclick = () => download(false)
  button('downloadClips').onclick = () => download(true)
  async function remove(all: boolean) {
    const clip = selected
    if (
      !clip ||
      !confirm(
        all
          ? 'Delete all local motion clips and labels? Boards are unaffected.'
          : 'Delete this motion clip and its labels?',
      )
    )
      return
    try {
      await pending
      const db = await database()
      if (all) await db.clear('clips')
      else await db.delete('clips', clip.id)
      clips = all ? [] : clips.filter((c) => c.id !== clip.id)
      showList()
    } catch {
      error()
    }
  }
  button('removeClip').onclick = () => remove(false)
  button('removeClips').onclick = () => remove(true)
  async function open() {
    el('library').hidePopover()
    lift()
    save(true)
    el('reviewClip').hidden = el('emptyHistory').hidden = true
    el('reviewStatus').textContent = 'Loading clips…'
    dialog.showModal()
    try {
      await pending
      clips = (await (await database()).getAllFromIndex('clips', 'created')).reverse()
      showList()
    } catch {
      error()
    }
  }
  button('motionMenu').onclick = button('reviewMotion').onclick = open
  button('closeMotion').onclick = () => dialog.close()
  dialog.onclose = () => {
    clips = []
    selected = undefined
    picker.replaceChildren()
    for (const surface of [canvas, strip])
      surface.getContext('2d')!.clearRect(0, 0, surface.width, surface.height)
  }
  return {
    add,
    get reviewing() {
      return dialog.open
    },
    gap() {
      if (segment) segment.gap = true
    },
    finish() {
      save(true)
    },
  }
}
