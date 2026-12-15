import { distance, pointBounds, type Point } from './motion.ts'
export const chalk = '#f7f5f2'
export type Ink = {
  kind: 'pen' | 'marker' | 'arrow' | 'box' | 'text'
  points: Point[]
  color: string
  width: number
  text?: string
}
export type Photo = Point & { kind: 'image'; w: number; h: number; file: Blob }
export type Item = Ink | Photo
export type Scene = Item[]
export type Board = { id: string; name: string; items: Scene; revision: number }
export const bitmaps = new WeakMap<Blob, ImageBitmap>()
export async function loadImage(file: Blob) {
  let image = bitmaps.get(file)
  if (!image) {
    image = await createImageBitmap(file)
    bitmaps.set(file, image)
  }
  return image
}
const measure = document.createElement('canvas').getContext('2d')!
function font(ink: Ink) {
  return '500 ' + (16 + 2 * ink.width) + 'px "DM Sans Variable", sans-serif'
}
export function bounds(item: Item) {
  if (item.kind === 'image') return { x: item.x, y: item.y, w: item.w, h: item.h }
  const first = item.points[0]
  if (item.kind === 'text') {
    measure.font = font(item)
    return { ...first, w: measure.measureText(item.text!).width, h: 20 + item.width * 2 }
  }
  const { left: x, top: y, right: r, bottom: b } = pointBounds(item.points)
  const pad = item.kind === 'arrow' ? item.width * 4 : item.width / 2
  return { x: x - pad, y: y - pad, w: r - x + 2 * pad, h: b - y + 2 * pad }
}
export function extent(items: Scene) {
  const boxes = items.map(bounds)
  const x = Math.min(...boxes.map((b) => b.x)),
    y = Math.min(...boxes.map((b) => b.y))
  return {
    x,
    y,
    w: Math.max(...boxes.map((b) => b.x + b.w)) - x,
    h: Math.max(...boxes.map((b) => b.y + b.h)) - y,
  }
}
function path(ink: Ink) {
  const line = new Path2D()
  const points = ink.points,
    a = points[0],
    b = points.at(-1)!
  line.moveTo(a.x, a.y)
  if (ink.kind === 'box') line.rect(a.x, a.y, b.x - a.x, b.y - a.y)
  else if (ink.kind === 'arrow') {
    line.lineTo(b.x, b.y)
    const angle = Math.atan2(b.y - a.y, b.x - a.x)
    const length = Math.min(distance(a, b) * 0.5, Math.max(12, ink.width * 4))
    for (const theta of [angle - 0.55, angle + 0.55]) {
      line.moveTo(b.x, b.y)
      line.lineTo(b.x - length * Math.cos(theta), b.y - length * Math.sin(theta))
    }
  } else {
    for (let i = 1; i < points.length - 1; i++) {
      const p = points[i],
        q = points[i + 1]
      line.quadraticCurveTo(p.x, p.y, (p.x + q.x) / 2, (p.y + q.y) / 2)
    }
    line.lineTo(b.x + 0.001, b.y)
  }
  return line
}
export function hit(item: Item, p: Point, tolerance: number) {
  const b = bounds(item)
  if (
    p.x < b.x - tolerance ||
    p.x > b.x + b.w + tolerance ||
    p.y < b.y - tolerance ||
    p.y > b.y + b.h + tolerance
  )
    return false
  if (item.kind === 'image' || item.kind === 'text') return true
  measure.lineWidth = item.width + tolerance * 2
  measure.lineCap = 'round'
  return measure.isPointInStroke(path(item), p.x, p.y)
}
export function paint(ctx: CanvasRenderingContext2D, items: Scene) {
  ctx.lineJoin = ctx.lineCap = 'round'
  for (const item of items) {
    if (item.kind === 'image') {
      const img = bitmaps.get(item.file)
      if (img) ctx.drawImage(img, item.x, item.y, item.w, item.h)
      continue
    }
    // Keep chalk legible on white without changing stored colors, even on older boards.
    const outline = item.color === chalk ? 2.5 / ctx.getTransform().a : 0
    if (item.kind === 'text') {
      const { x, y } = item.points[0]
      ctx.textBaseline = 'top'
      ctx.font = font(item)
      if (outline) {
        ctx.strokeStyle = '#777773'
        ctx.lineWidth = outline
        ctx.strokeText(item.text!, x, y)
      }
      ctx.fillStyle = item.color
      ctx.fillText(item.text!, x, y)
    } else {
      const line = path(item)
      ctx.globalAlpha = item.kind === 'marker' ? 0.38 : 1
      if (outline) {
        ctx.strokeStyle = '#777773'
        ctx.lineWidth = item.width + outline
        ctx.stroke(line)
      }
      ctx.lineWidth = item.width
      ctx.strokeStyle = item.color
      ctx.stroke(line)
      ctx.globalAlpha = 1
    }
  }
}
export function transform(item: Item, origin: Point, delta: Point, scale: number): Item {
  const move = (p: Point) => ({
    x: origin.x + (p.x - origin.x) * scale + delta.x,
    y: origin.y + (p.y - origin.y) * scale + delta.y,
  })
  if (item.kind === 'image') return { ...item, ...move(item), w: item.w * scale, h: item.h * scale }
  return {
    ...item,
    points: item.points.map(move),
    width: item.kind === 'text' ? ((16 + 2 * item.width) * scale - 16) / 2 : item.width * scale,
  }
}
