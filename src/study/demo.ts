// Gesture walkthrough over the paused calibration. Selecting a pose pauses the sequence for inspection.
export function gestureDemo() {
  const demo = document.getElementById('demo')!
  const steps = demo.querySelectorAll<HTMLButtonElement>('[data-pose]')
  const hints = [
    'Make an L with your thumb and index finger. The dot moves without drawing a line.',
    'Touch your thumb to your index fingertip. Move while pinching to see a line.',
    'Open back into an L to lift the pen. Now you can move without leaving ink.',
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
  function select(i: number, replay = false) {
    selected = true
    show(i, replay)
  }
  steps.forEach((button, i) => (button.onclick = () => select(i)))
  document.getElementById('replay-demo')!.onclick = () => select(0, true)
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
