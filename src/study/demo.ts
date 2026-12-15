// Gesture walkthrough over the paused calibration. Selecting a pose pauses the sequence for inspection.
export function gestureDemo() {
  const demo = document.getElementById('demo')!
  const steps = demo.querySelectorAll<HTMLButtonElement>('[data-pose]')
  const hints = [
    'Point with your index finger. Keep your thumb apart to move without ink.',
    'Touch the side of your index finger near the last crease. Keep pointing as you draw.',
    'Lift your thumb slightly to stop drawing. You’ll practice three taps before you start.',
  ]
  let timer = 0
  function show(i: number, play = false) {
    clearTimeout(timer)
    demo.dataset.pose = steps[i].dataset.pose
    steps.forEach((b, j) => b.setAttribute('aria-pressed', String(i === j)))
    document.getElementById('demo-hint')!.textContent = hints[i]
    if (play && i < steps.length - 1) timer = window.setTimeout(() => show(i + 1, true), 3200)
  }
  let selected = false
  function select(i: number) {
    selected = true
    show(i)
  }
  steps.forEach((button, i) => (button.onclick = () => select(i)))
  return {
    open() {
      selected = false
      show(0)
    },
    play() {
      if (!selected && !matchMedia('(prefers-reduced-motion: reduce)').matches) show(0, true)
    },
    stop() {
      clearTimeout(timer)
    },
  }
}
