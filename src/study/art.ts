// Pointer parallax uses a damped spring. It sleeps at rest.
export function animateInk(art: HTMLElement) {
  const layers = art.querySelectorAll<SVGGElement>('.layer')
  const reduce = matchMedia('(prefers-reduced-motion: reduce)')
  let x = 0,
    y = 0,
    vx = 0,
    vy = 0,
    tx = 0,
    ty = 0,
    frame = 0
  function update() {
    vx = (vx + (tx - x) * 0.095) * 0.78
    vy = (vy + (ty - y) * 0.095) * 0.78
    x += vx
    y += vy
    const done = Math.abs(vx) + Math.abs(vy) + Math.abs(x - tx) + Math.abs(y - ty) < 0.002
    layers.forEach((layer, i) => {
      const k = [-18, 10, -13, 16, 22][i]
      layer.setAttribute(
        'transform',
        'translate(' + x * k + ' ' + y * k + ') rotate(' + (y * k) / 6 + ' 330 165)',
      )
    })
    frame = done ? 0 : requestAnimationFrame(update)
  }
  function aim(a: number, b: number) {
    if (reduce.matches) return
    tx = a
    ty = b
    if (!frame) frame = requestAnimationFrame(update)
  }
  art.onpointermove = (e) => {
    const r = art.getBoundingClientRect()
    aim((2 * (e.clientX - r.left)) / r.width - 1, (2 * (e.clientY - r.top)) / r.height - 1)
  }
  art.onpointerleave = () => aim(0, 0)
  function draw() {
    if (reduce.matches) return
    art.querySelectorAll('path').forEach((p, i) => {
      const length = p.getTotalLength() + 100
      p.style.strokeDasharray = String(length)
      p.getAnimations().forEach((a) => a.cancel())
      p.animate([{ strokeDashoffset: length }, { strokeDashoffset: 0 }], {
        duration: i === 3 ? 1250 : 740,
        easing: 'cubic-bezier(.4,0,.2,1)',
        delay: i * 120,
        fill: 'backwards',
      })
    })
  }
  art.onclick = draw
  draw()
}
