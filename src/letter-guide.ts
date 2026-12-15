import { pointBounds, type Point } from './motion.ts'

// Board units. After a letter, park the hovering pen at the next column.
// Space still controls every stroke. Shift on release keeps the column open
// and frees the cursor so a second stroke can cross or dot the first.
export class LetterSpacing {
  nextX?: number
  private right = -Infinity
  private height = 0

  reset() {
    this.nextX = undefined
    this.right = -Infinity
    this.height = 0
  }

  finish(points: Point[], width: number, more: boolean): Point[] {
    const { left, right, top, bottom } = pointBounds(points)
    // Loops can start partway across a letter. Space the visible edges,
    // regardless of the direction in which the letter was drawn.
    const shift = (this.nextX ?? left) - left
    this.right = Math.max(this.right, right + shift)
    this.height = Math.max(this.height, bottom - top)
    this.nextX = undefined
    if (!more) {
      this.nextX = this.right + Math.max(width * 2.5, this.height * 0.29)
      this.right = -Infinity
    }
    return shift ? points.map(({ x, y }) => ({ x: x + shift, y })) : points
  }
}

// Work on completed strokes, leaving the measured cursor and pen timing intact.
// Scale all tolerances to the writer's letter height, independently of board zoom.
export class LetterGuide {
  private line?: { bottom: number; height: number; right: number; time: number }

  reset() {
    this.line = undefined
  }

  finish(points: Point[], time: number): Point[] {
    if (points.length < 4) return points
    const { left, right, top, bottom } = pointBounds(points)
    const height = bottom - top
    if (!height || right - left > 2.3 * height) return points
    const prev = this.line
    const adjacent =
      prev &&
      time - prev.time < 2800 &&
      left >= prev.right - prev.height * 0.15 &&
      left - prev.right < prev.height * 1.4 &&
      height >= prev.height * 0.36 &&
      height <= prev.height * 2.5 &&
      Math.abs(bottom - prev.bottom) < Math.max(height, prev.height) * 0.36
    const base = adjacent ? prev.bottom : bottom
    this.line = { bottom: base, height: adjacent ? Math.max(height, prev.height) : height, right, time }

    // A nearly straight descent can stand alone or lead into a curved shoulder.
    // A loop, wide diagonal or returning stroke must keep its own shape.
    // Key-down can precede the top of a stroke by a few hovering frames.
    let start = 0,
      end = 0
    for (let i = 1; i < points.length; i++) {
      if (points[i].y < points[end].y - height * 0.09) break
      if (points[i].y < points[start].y) start = i
      if (points[i].y > points[end].y) end = i
    }
    const a = points[start],
      b = points[end],
      dy = b.y - a.y,
      dx = b.x - a.x
    const solo = right - left <= height * 0.38
    // A narrow loop can start with an almost straight descent.
    if (points.at(-1)!.y < top + height * 0.55)
      return base === bottom ? points : points.map((p) => ({ x: p.x, y: p.y + base - bottom }))
    const stem =
      end >= 3 &&
      dy >= height * 0.8 &&
      Math.abs(dx) <= dy * (solo ? 0.38 : 0.58) &&
      points
        .slice(0, end + 1)
        .every((p) => Math.abs(p.x - a.x - (dx * (p.y - a.y)) / dy) <= height * 0.11) &&
      (solo ||
        (right - b.x > height * 0.25 && points.slice(end).every((p) => p.x >= b.x - height * 0.1)))
    const offset = base - bottom
    if (!stem && !offset) return points
    if (!stem) return points.map((p) => ({ x: p.x, y: p.y + offset }))
    if (solo && points.every((p) => Math.abs(p.x - a.x - (dx * (p.y - a.y)) / dy) <= height * 0.13)) {
      const x = (a.x + b.x) / 2
      return [
        { x, y: top + offset },
        { x, y: base },
      ]
    }
    return [{ x: b.x, y: top + offset }, ...points.slice(end).map((p) => ({ x: p.x, y: p.y + offset }))]
  }
}
