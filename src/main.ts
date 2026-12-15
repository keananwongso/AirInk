import {
  createElement,
  createIcons,
  ChevronDown,
  Download,
  Video,
  Minus,
  Plus,
  Maximize,
  CircleHelp,
  Copy,
  Trash2,
  Eraser,
  ChevronsDownUp,
  X,
  LocateFixed,
  Spline,
  MousePointer2,
  Hand,
  Pencil,
  Highlighter,
  MoveUpRight,
  Square,
  Type,
  ImagePlus,
  Undo2,
  Redo2,
  PenLine,
  type IconNode,
} from 'lucide'
import { LetterGuide, LetterSpacing } from './letter-guide.ts'
import { airDraw } from './air.ts'
import { Smoother, clamp, distance, type Point } from './motion.ts'
import {
  bounds,
  extent,
  hit,
  loadImage,
  paint,
  chalk,
  transform,
  type Ink,
  type Scene,
  type Board,
} from './scene.ts'
import { all, save, fresh } from './storage.ts'

const el = (id: string) => document.getElementById(id)!
const canvas = el('board') as HTMLCanvasElement
const ctx = canvas.getContext('2d')!
const slider = el('smoothing') as HTMLInputElement
const files = el('files') as HTMLInputElement
const zero = { x: 0, y: 0 }
const center = () => ({ x: innerWidth / 2, y: innerHeight / 2 })
const diff = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y })
let toast = 0
function notify(s: string) {
  el('toast').textContent = s
  el('toast').hidden = false
  clearTimeout(toast)
  toast = window.setTimeout(() => (el('toast').hidden = true), 3700)
}
function button(parent: HTMLElement, title: string, click: () => void, icon?: IconNode) {
  const b = document.createElement('button')
  if (icon) b.append(createElement(icon))
  b.title = title
  b.setAttribute('aria-label', title)
  b.onclick = click
  parent.append(b)
  return b
}
createIcons({
  icons: {
    ChevronDown,
    Download,
    Video,
    Minus,
    Plus,
    Maximize,
    CircleHelp,
    Copy,
    Trash2,
    Eraser,
    ChevronsDownUp,
    X,
    LocateFixed,
    Spline,
  },
})
for (const b of document.querySelectorAll<HTMLButtonElement>('button[title]'))
  b.setAttribute('aria-label', b.title)
if (!navigator.platform.includes('Mac')) el('empty').querySelector('kbd')!.textContent = 'Ctrl'

let boards: Board[] = []
let board = fresh()
let queue = Promise.resolve()
const unsaved = new Set<string>()
let pending = 0
let ready = false
function persist(target = board, remove = false) {
  pending++
  el('save').textContent = 'Saving…'
  queue = queue
    .then(async () => {
      await save(target, remove)
      unsaved.delete(target.id)
    })
    .catch((e) => {
      unsaved.add(target.id)
      notify(e.name === 'Error' ? e.message : 'Local save failed. Export a PNG to keep your work.')
    })
    .finally(() => {
      pending--
      el('save').textContent = unsaved.size ? 'Unsaved changes' : pending ? 'Saving…' : 'Saved locally'
    })
}
window.addEventListener('beforeunload', (e) => {
  if (unsaved.size || pending) {
    e.preventDefault()
    e.returnValue = true
  }
})
let zoom = 1,
  pan = { ...zero }
const world = (p: Point) => ({ x: (p.x - pan.x) / zoom, y: (p.y - pan.y) / zoom })
function magnify(next: number, p = center()) {
  const at = world(p)
  zoom = clamp(next, 0.02, 12)
  pan = { x: p.x - at.x * zoom, y: p.y - at.y * zoom }
  render()
}
function fit() {
  if (!board.items.length) {
    zoom = 1
    pan = { ...zero }
  } else {
    const b = extent(board.items)
    zoom = clamp(Math.min((innerWidth - 70) / b.w, Math.max(90, innerHeight - 255) / b.h), 0.02, 3)
    pan = { x: innerWidth / 2 - (b.x + b.w / 2) * zoom, y: innerHeight / 2 - (b.y + b.h / 2) * zoom }
  }
  render()
}
el('in').onclick = () => magnify(zoom * 1.2)
el('out').onclick = () => magnify(zoom / 1.2)
el('percent').onclick = () => magnify(1)
el('fit').onclick = fit

const tools = {
  select: [MousePointer2, 'Select', 'v'],
  hand: [Hand, 'Pan', 'h'],
  pen: [Pencil, 'Pen', 'p'],
  marker: [Highlighter, 'Highlighter', 'm'],
  arrow: [MoveUpRight, 'Arrow', 'a'],
  box: [Square, 'Rectangle', 'r'],
  text: [Type, 'Text', 't'],
  eraser: [Eraser, 'Eraser', 'e'],
} as const
type Tool = keyof typeof tools
let tool: Tool = 'pen',
  color = '#191917',
  width = 3,
  selected = -1
let undo: Scene[] = [],
  redo: Scene[] = []
type Action = {
  source: number | 'camera'
  kind: Tool | 'resize'
  from: Point
  before: Scene
  filter: Smoother
  ink?: Ink
}
const letters = new LetterGuide()
const spacing = new LetterSpacing()
function resetWriting() {
  letters.reset()
  spacing.reset()
}
let active: Action | undefined
const toolButtons = new Map<Tool, HTMLButtonElement>()
function choose(next: Tool) {
  air.block()
  end()
  selected = -1
  tool = next
  toolButtons.forEach((b, t) => b.setAttribute('aria-pressed', String(t === tool)))
  canvas.style.cursor =
    tool === 'select' ? 'default' : tool === 'hand' ? 'grab' : tool === 'text' ? 'text' : 'crosshair'
  render()
}
for (const t of Object.keys(tools) as Tool[]) {
  const [icon, name, key] = tools[t]
  toolButtons.set(
    t,
    button(el('tools'), name + ' (' + key.toUpperCase() + ')', () => choose(t), icon),
  )
}
el('tools').append(document.createElement('i'))
button(el('tools'), 'Add image', () => files.click(), ImagePlus)
el('tools').append(document.createElement('i'))
const back = button(el('tools'), 'Undo (⌘Z)', () => history(false), Undo2)
const forward = button(el('tools'), 'Redo (⇧⌘Z)', () => history(true), Redo2)
function options(
  id: string,
  values: Record<string, string>,
  initial: string,
  change: (s: string) => void,
) {
  const container = el(id)
  for (const [label, value] of Object.entries(values)) {
    const b = button(container, label, () => {
      for (const other of container.children) other.setAttribute('aria-pressed', String(other === b))
      change(value)
      if (tool === 'eraser' || tool === 'hand' || tool === 'select') choose('pen')
    })
    b.setAttribute('aria-pressed', String(value === initial))
    const dot = document.createElement('b')
    if (id === 'colors') dot.style.setProperty('--swatch', value)
    else dot.style.width = dot.style.height = +value + 3 + 'px'
    b.append(dot)
  }
}
options(
  'colors',
  {
    Black: '#191917',
    Coral: '#ff4636',
    Gold: '#ffbf00',
    Mint: '#009a73',
    Blue: '#3061ff',
    Violet: '#8c55e9',
    Chalk: chalk,
  },
  color,
  (v) => (color = v),
)
options('widths', { Thin: '1.5', Medium: '3', Thick: '7' }, String(width), (v) => (width = +v))
const smooth = () => +slider.value / 100
function level() {
  el('strength').textContent = el('level').textContent = slider.value + '%'
}
try {
  slider.value = localStorage.getItem('stabilization') ?? slider.value
} catch {}
slider.oninput = () => {
  level()
  try {
    localStorage.setItem('stabilization', slider.value)
  } catch {}
}
level()

function render() {
  const dpr = window.devicePixelRatio || 1
  const w = Math.round(innerWidth * dpr),
    h = Math.round(innerHeight * dpr)
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
    canvas.style.width = innerWidth + 'px'
    canvas.style.height = innerHeight + 'px'
  }
  ctx.resetTransform()
  ctx.clearRect(0, 0, w, h)
  ctx.scale(dpr, dpr)
  ctx.translate(pan.x, pan.y)
  ctx.scale(zoom, zoom)
  paint(ctx, board.items)
  const item = board.items[selected]
  if (item) {
    const b = bounds(item)
    ctx.strokeStyle = '#3061ff'
    ctx.lineWidth = 1.5 / zoom
    ctx.strokeRect(b.x, b.y, b.w, b.h)
    ctx.fillStyle = '#3061ff'
    ctx.fillRect(b.x + b.w - 5 / zoom, b.y + b.h - 5 / zoom, 10 / zoom, 10 / zoom)
  }
  const step = (24 * zoom) / 2 ** Math.floor(Math.log2(zoom) + 0.5)
  canvas.style.backgroundSize = step + 'px ' + step + 'px'
  canvas.style.backgroundPosition = pan.x + 'px ' + pan.y + 'px'
  el('percent').textContent = Math.round(zoom * 100) + '%'
  el('empty').hidden = !!board.items.length || !el('air').hidden || !ready
  back.disabled = !undo.length
  forward.disabled = !redo.length
}
window.addEventListener('resize', render)
new MutationObserver(render).observe(el('air'), { attributes: true, attributeFilter: ['hidden'] })
function commit(before: Scene) {
  if (before !== board.items) {
    undo.push(before)
    if (undo.length > 80) undo.shift()
    redo = []
    persist()
  }
  render()
}
function replace(items: Scene) {
  const before = board.items
  selected = -1
  board.items = items
  commit(before)
}
function history(reverse: boolean) {
  air.block()
  end()
  const previous = (reverse ? redo : undo).pop()
  if (!previous) return
  ;(reverse ? undo : redo).push(board.items)
  board.items = previous
  selected = -1
  persist()
  render()
}

function begin(source: Action['source'], p: Point, kind: Tool, t: number) {
  if (!ready || active) return
  const from = world(p)
  const before = board.items
  const filter = new Smoother()
  filter.next(p, t, smooth())
  active = { source, kind, from, before, filter }
  if (kind === 'select') {
    const b = before[selected] && bounds(before[selected])
    if (b && distance(from, { x: b.x + b.w, y: b.y + b.h }) * zoom < 15) active.kind = 'resize'
    else selected = before.findLastIndex((item) => hit(item, from, 5 / zoom))
  } else if (kind === 'text') {
    active = undefined
    const text = prompt('Add text')?.trim()
    if (text) replace([...before, { kind: 'text', points: [from], text, color, width }])
    return
  } else if (kind === 'eraser') erase(from)
  else if (kind !== 'hand') {
    active.ink = { kind, points: [from], color, width: width * (kind === 'marker' ? 5 : 1) }
    board.items = [...before, active.ink]
  }
  render()
}
function erase(at: Point) {
  const next = board.items.filter((item) => item.kind === 'image' || !hit(item, at, 9 / zoom))
  if (next.length !== board.items.length) board.items = next
}
function move(p: Point, t: number) {
  const a = active
  if (!a) return
  const at = world(p),
    d = diff(at, a.from)
  if (a.kind === 'hand') {
    pan = { x: p.x - a.from.x * zoom, y: p.y - a.from.y * zoom }
  } else if (a.kind === 'eraser') erase(at)
  else if (a.ink) {
    const pts = a.ink.points
    if (a.kind === 'arrow' || a.kind === 'box') pts[1] = at
    else {
      const next = a.source === 'camera' ? at : world(a.filter.next(p, t, smooth() * 0.35))
      if (distance(pts.at(-1)!, next) * zoom < 0.45) return
      pts.push(next)
    }
  } else if (selected >= 0) {
    const item = a.before[selected],
      b = bounds(item)
    const scale =
      a.kind === 'resize' ? clamp(distance(b, at) / Math.max(0.01, distance(b, a.from)), 0.05, 20) : 1
    const delta = a.kind === 'resize' ? zero : d
    board.items = a.before.map((other) => {
      if (other === item) return transform(item, b, delta, scale)
      if (item.kind === 'image' && other.kind !== 'image' && hit(item, other.points[0], 0))
        return transform(other, b, delta, scale)
      return other
    })
  }
  render()
}
function end(more = false) {
  if (!active) return
  const { before, ink, source } = active
  if (ink?.kind === 'pen' && source === 'camera') {
    if (air.guided) ink.points = letters.finish(ink.points, performance.now())
    if (air.inPlace) ink.points = spacing.finish(ink.points, ink.width, more)
  } else resetWriting()
  active = undefined
  commit(before)
}
const air = airDraw(
  (p, down, more) => {
    const cursor = el('cursor')
    const usable = tool !== 'hand' && tool !== 'select' && tool !== 'text'
    cursor.hidden = !p || !usable
    if (!down || !p || !usable) {
      if (active?.source === 'camera') end(more)
      if (!p) resetWriting()
      else if (spacing.nextX !== undefined) {
        const x = spacing.nextX * zoom + pan.x
        if (x >= 0 && x < innerWidth - 12) p = { x, y: p.y }
        else {
          resetWriting()
          notify('End of line. Option / Alt + click to start a new one.')
        }
      }
    } else if (active?.source === 'camera') move(p, performance.now())
    else if (!active) begin('camera', p, tool, performance.now())
    if (p) {
      cursor.style.left = p.x + 'px'
      cursor.style.top = p.y + 'px'
      cursor.style.setProperty('--pen', color)
      cursor.classList.toggle('down', down)
      cursor.classList.toggle('writing', tool === 'pen' && (air.guided || air.inPlace))
      cursor.classList.toggle('column', !down && spacing.nextX !== undefined)
    }
    return { point: p, pen: active?.source === 'camera' && !!active.ink }
  },
  () => tool,
  () =>
    ready &&
    (tool === 'pen' || tool === 'marker') &&
    (!active || active.source === 'camera') &&
    !document.querySelector(':popover-open'),
  smooth,
  (s) => {
    slider.value = String(Math.round(s * 100))
    slider.dispatchEvent(new Event('input'))
  },
  notify,
)
el('startAir').onclick = () => {
  el('camera').click()
  el('camera').focus({ preventScroll: true })
}
el('camera').addEventListener('click', () => {
  if (['select', 'hand', 'text'].includes(tool)) choose('pen')
})

let spacePan = false
const pointers = new Map<number, Point>()
let pinchStart: { distance: number; zoom: number; origin: Point } | undefined
const pos = (e: PointerEvent) => ({ x: e.clientX, y: e.clientY })
function pair() {
  const [a, b] = [...pointers.values()]
  return { distance: Math.max(1, distance(a, b)), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }
}
canvas.onpointerdown = (e) => {
  if (e.button > 1) return
  if (air.active && e.altKey) {
    if (['select', 'hand', 'text'].includes(tool)) choose('pen')
    air.position(pos(e))
    return
  }
  air.block()
  canvas.setPointerCapture(e.pointerId)
  pointers.set(e.pointerId, pos(e))
  if (pointers.size === 2) {
    if (active) {
      board.items = active.before
      active = undefined
    }
    const pairStart = pair()
    pinchStart = { distance: pairStart.distance, zoom, origin: world(pairStart.mid) }
    render()
  } else if (pointers.size === 1)
    begin(e.pointerId, pos(e), spacePan || e.button === 1 ? 'hand' : tool, e.timeStamp)
}
canvas.onpointermove = (e) => {
  if (!pointers.has(e.pointerId)) return
  pointers.set(e.pointerId, pos(e))
  if (pinchStart && pointers.size === 2) {
    const { mid, distance } = pair()
    zoom = clamp((pinchStart.zoom * distance) / pinchStart.distance, 0.02, 12)
    pan = { x: mid.x - pinchStart.origin.x * zoom, y: mid.y - pinchStart.origin.y * zoom }
    render()
  } else if (active?.source === e.pointerId) move(pos(e), e.timeStamp)
}
canvas.onlostpointercapture =
  canvas.onpointercancel =
  canvas.onpointerup =
    (e) => {
      pointers.delete(e.pointerId)
      if (pointers.size < 2) pinchStart = undefined
      if (active?.source === e.pointerId) {
        if (e.type === 'pointerup' && active.ink) active.ink.points.push(world(pos(e)))
        end()
      }
    }
canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault()
    if (active) return
    if (e.ctrlKey || e.metaKey)
      magnify(zoom * Math.exp(-e.deltaY * 0.01), { x: e.clientX, y: e.clientY })
    else {
      pan = { x: pan.x - e.deltaX, y: pan.y - e.deltaY }
      render()
    }
  },
  { passive: false },
)
window.onkeydown = (e) => {
  if (document.querySelector('dialog[open]')) return
  const key = e.key.toLowerCase()
  if (e.ctrlKey || e.metaKey) {
    if (key === 'z') {
      e.preventDefault()
      history(e.shiftKey)
    }
    return
  }
  if (e.altKey) return
  if (e.code === 'Space') {
    if (e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible') && !air.active)
      return
    e.preventDefault()
    if (!e.repeat && !air.spaceKey(true)) spacePan = true
    return
  }
  if (e.repeat) return
  if (key === 'escape') {
    air.block()
    end()
    selected = -1
    render()
    return
  }
  if (active) return
  if (key === 'c' && air.active) air.center()
  if (key === 'f') fit()
  if ((key === 'backspace' || key === 'delete') && selected >= 0)
    replace(board.items.filter((_, i) => i !== selected))
  for (const [id] of toolButtons) if (key === tools[id][2]) choose(id)
}
window.onkeyup = (e) => {
  if (e.code === 'Space') {
    spacePan = false
    air.spaceKey(false, e.shiftKey)
  }
}
window.onblur = () => {
  spacePan = false
  end()
}

async function addImages(input: File[]) {
  if (!ready) return
  const target = board
  const images = input.filter((f) => f.type.startsWith('image/'))
  if (!images.length) return notify('Choose an image file to add.')
  for (const file of images) {
    try {
      const image = await loadImage(file)
      if (target !== board) return
      air.block()
      choose('pen')
      const scale =
        Math.min(1, (innerWidth - 80) / image.width, Math.max(100, innerHeight - 260) / image.height) /
        zoom
      const w = image.width * scale,
        h = image.height * scale
      const at = world(center())
      let x = at.x - w / 2
      const y = at.y - h / 2
      for (const item of board.items) {
        if (
          item.kind === 'image' &&
          x + w > item.x &&
          x < item.x + item.w &&
          y + h > item.y &&
          y < item.y + item.h
        ) {
          x = extent(board.items).x + extent(board.items).w + 32 / zoom
          break
        }
      }
      replace([{ kind: 'image', x, y, w, h, file }, ...board.items])
      pan = { ...pan, x: innerWidth / 2 - (x + w / 2) * zoom }
      render()
    } catch {
      notify('Could not open that image. Try PNG or JPEG.')
    }
  }
}
window.addEventListener('paste', (e) => {
  if (document.querySelector('dialog[open]')) return
  const input = Array.from(e.clipboardData?.files ?? [])
  if (input.length) {
    e.preventDefault()
    void addImages(input)
  } else notify('Copy an image or screenshot first.')
})
window.ondragover = (e) => {
  e.preventDefault()
  document.body.classList.add('drag')
}
window.ondragleave = () => document.body.classList.remove('drag')
window.ondrop = (e) => {
  e.preventDefault()
  document.body.classList.remove('drag')
  if (!document.querySelector('dialog[open]')) void addImages(Array.from(e.dataTransfer?.files ?? []))
}
el('browse').onclick = () => files.click()
files.onchange = () => {
  void addImages(Array.from(files.files ?? []))
  files.value = ''
}
async function output(copy: boolean) {
  el('sharing').hidePopover()
  if (!board.items.length) return notify('Add an image or draw something first.')
  try {
    const b = extent(board.items)
    const image = document.createElement('canvas')
    const scale = Math.min(
      2,
      8000 / (b.w + 32),
      8000 / (b.h + 32),
      Math.sqrt(20000000 / ((b.w + 32) * (b.h + 32))),
    )
    image.width = Math.ceil((b.w + 32) * scale)
    image.height = Math.ceil((b.h + 32) * scale)
    const c = image.getContext('2d')!
    c.fillStyle = '#ffffff'
    c.fillRect(0, 0, image.width, image.height)
    c.scale(scale, scale)
    c.translate(16 - b.x, 16 - b.y)
    paint(c, board.items)
    const png = new Promise<Blob>((resolve, reject) => image.toBlob((b) => (b ? resolve(b) : reject())))
    if (copy) {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
      notify('Copied to clipboard')
    } else {
      const link = document.createElement('a')
      link.download = board.name + '.png'
      link.href = URL.createObjectURL(await png)
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 30000)
    }
  } catch {
    notify(copy ? 'Clipboard unavailable. Try Save PNG.' : 'Could not export this board.')
  }
}
el('copy').onclick = () => output(true)
el('download').onclick = () => output(false)
function menu() {
  el('name').textContent = board.name
  el('list').replaceChildren()
  for (const b of boards) {
    const row = document.createElement('div')
    row.className = 'row'
    el('list').append(row)
    const title = button(row, b.name, () => open(b))
    title.textContent = b.name
    title.setAttribute('aria-current', String(b === board))
    button(
      row,
      'Rename',
      () => {
        const name = prompt('Board name', b.name)?.trim()
        if (name) {
          b.name = name
          persist(b)
          menu()
        }
      },
      PenLine,
    )
    button(
      row,
      'Delete',
      () => {
        if (!confirm('Delete “' + b.name + '” and all its content? This cannot be undone.')) return
        air.block()
        end()
        boards = boards.filter((other) => other !== b)
        persist(b, true)
        if (b === board) {
          if (!boards.length) {
            boards.push(fresh())
            persist(boards[0])
          }
          void open(boards[0])
        } else menu()
      },
      Trash2,
    )
  }
}
async function open(b: Board) {
  air.block()
  end()
  el('library').hidePopover()
  ready = false
  board = b
  undo = []
  redo = []
  choose('pen')
  menu()
  try {
    localStorage.setItem('lastBoard', b.id)
  } catch {}
  try {
    await Promise.all(b.items.map((i) => (i.kind === 'image' ? loadImage(i.file) : null)))
  } catch {
    notify('An image could not be loaded.')
  }
  if (board !== b) return
  ready = true
  fit()
}
el('new').onclick = () => {
  const name = prompt('Board name', 'Board ' + (boards.length + 1))?.trim()
  if (name) {
    const b = fresh(name)
    boards.push(b)
    persist(b)
    void open(b)
  }
}
function clear(inkOnly: boolean) {
  el('library').hidePopover()
  air.block()
  end()
  replace(inkOnly ? board.items.filter((i) => i.kind === 'image') : [])
}
el('clear').onclick = () => clear(true)
el('reset').onclick = () => clear(false)
async function init() {
  try {
    boards = await all()
    el('save').textContent = 'Saved locally'
  } catch {
    notify('Storage unavailable. Export your work before closing.')
  }
  if (!boards.length) boards = [board]
  let last = null
  try {
    last = localStorage.getItem('lastBoard')
  } catch {}
  await open(boards.find((b) => b.id === last) ?? boards[0])
}
void init()
