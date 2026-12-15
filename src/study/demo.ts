// Camera-free walkthrough. Selecting a pose pauses the sequence for inspection.
export function gestureDemo() {
  const demo = document.getElementById('demo')!
  const steps = demo.querySelectorAll<HTMLButtonElement>('[data-pose]')
  const hints = [
    'Make an L with your thumb and index finger. Move your hand to point the blue dot.',
    'Touch your thumb to your index fingertip. Keep them together as you move to draw.',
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
  steps.forEach((button, i) => (button.onclick = () => show(i)))
  document.getElementById('replay-demo')!.onclick = () => show(0, true)
  return (active: boolean) => {
    clearTimeout(timer)
    if (active) show(0, !matchMedia('(prefers-reduced-motion: reduce)').matches)
  }
}
