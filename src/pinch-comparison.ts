import { cameraPoint, type Point, type Profile, type Sample } from './motion.ts'
import { SideSetup } from './side-pinch.ts'
import { SideAim, type Aim } from './side-aim.ts'
import { PinchSetup } from './study/pinch-setup.ts'
import styles from './side-guide.css?inline'

const steps = {
  open: ['Open', 'Open your hand', 'Rest your elbow. Point at one spot and spread your thumb.'],
  touch: ['Touch', 'Pinch from the side', 'Touch your thumb to the side of your index finger just below the tip. Hold the orange dot on the light-blue bar.'],
  release: ['Lift', 'Lift your thumb', 'Leave a small gap, just like you would between letters. Hold it there.'],
  verify: ['Check', 'Try three taps', 'Touch and lift at writing speed. Practice taps leave no ink.'],
}

// Only mounted by the local comparison link. Never persist the experiment's profiles.
export function pinchComparison(mode: (input: 'side' | 'space') => void, stop: () => void) {
  const selectSide = () => mode('side')
  const tip = document.getElementById('pinch')!
  tip.textContent = 'Tip'
  tip.title = 'Fingertip pinch'
  const button = document.createElement('button')
  button.textContent = 'Side'
  button.title = 'Touch the side of your index finger'
  button.onclick = selectSide
  tip.after(button)

  const label = document.createElement('label')
  label.className = 'row'
  label.style.cssText = 'grid-column:1/-1;justify-content:space-between;margin:8px 0'
  label.textContent = 'Side aim'
  const select = document.createElement('select')
  select.style.cssText = 'font:inherit;color:inherit;background:white;padding:6px;border:1px solid var(--line);border-radius:8px'
  const methods: Aim[] = ['Fingertip', 'Stabilized', 'Compensated']
  for (const name of methods) select.add(new Option(name))
  select.onkeydown = e => e.stopPropagation()
  select.onchange = selectSide
  label.append(select)
  document.getElementById('prompt')!.after(label)

  const overlay = document.createElement('div')
  overlay.style.cssText = 'position:absolute;inset:0;pointer-events:none'
  overlay.setAttribute('aria-hidden', 'true')
  overlay.innerHTML = `<svg width="100%" height="100%">
    <line stroke="#62efff" stroke-width="5" stroke-linecap="round" />
    <circle r="5" fill="#ffb332" stroke="white" stroke-width="2" />
  </svg>`
  const line = overlay.querySelector('line')!
  const dot = overlay.querySelector('circle')!
  const feed = document.getElementById('feed')!
  const preview = document.getElementById('preview')!
  overlay.hidden = true
  feed.append(overlay)

  function sideSetup() {
    const aim = new SideAim()
    return Object.assign(new SideSetup(), { aim, onCalibrated: aim.fit.bind(aim) })
  }
  const setups = { side: sideSetup(), pinch: undefined as PinchSetup | undefined }
  let previous: typeof setups.side | undefined
  const restore = document.createElement('button')
  restore.textContent = 'Restore previous calibration'
  restore.style.cssText = 'grid-column:1/-1;width:100%;font-size:13px;margin-bottom:8px'
  function restorePrevious() {
    if (!previous) return
    setups.side = previous
    previous = undefined
    selectSide()
  }
  restore.onclick = restorePrevious
  label.after(restore)
  const guide = document.createElement('dialog')
  guide.id = 'sideGuide'
  guide.setAttribute('aria-labelledby', 'sideTitle')
  guide.setAttribute('aria-describedby', 'sideHint')
  guide.innerHTML = `<style>${styles}</style>
    <div class="guide-heading">
      <strong>Side pinch setup</strong>
      <button aria-label="Close calibration" title="Close calibration">×</button>
    </div>
    <ol>${Object.values(steps).map(([name], i) => `<li><span>${i + 1}</span>${name}</li>`).join('')}</ol>
    <div aria-live="polite" aria-atomic="true">
      <h2 id="sideTitle"></h2>
      <p id="sideHint"></p>
    </div>
    <div class="guide-camera"><output role="status"></output></div>
    <div class="guide-actions">
      <button class="reset">Start over</button>
      <button class="cancel"></button>
      <button class="stop">Stop camera</button>
    </div>`
  document.body.append(guide)
  const camera = guide.querySelector<HTMLElement>('.guide-camera')!
  const cue = guide.querySelector('output')!
  const title = guide.querySelector('h2')!
  const hint = guide.querySelector('p')!
  const cancel = guide.querySelector<HTMLButtonElement>('.cancel')!
  const items = guide.querySelectorAll('li')

  function closeGuide() {
    if (!guide.open) return
    if (preview.moveBefore) preview.moveBefore(feed, preview.firstChild)
    else preview.prepend(feed)
    guide.close()
  }

  function cancelGuide() {
    closeGuide()
    if (previous) restorePrevious()
    else {
      setups.side = sideSetup()
      mode('space')
    }
  }
  guide.oncancel = e => {
    e.preventDefault()
    cancelGuide()
  }
  guide.querySelector('button')!.onclick = cancel.onclick = cancelGuide
  guide.querySelector<HTMLButtonElement>('.stop')!.onclick = stop
  guide.querySelector<HTMLButtonElement>('.reset')!.onclick = () => {
    setups.side = sideSetup()
    updateGuide('Show your hand')
  }

  function updateGuide(message?: string) {
    const { phase, taps, detector } = setups.side
    if (phase === 'done') {
      closeGuide()
      return
    }
    const [, heading, detail] = steps[phase]
    if (title.textContent !== heading) {
      title.textContent = heading
      hint.textContent = detail
      const step = Object.keys(steps).indexOf(phase)
      items.forEach((item, i) => {
        item.classList.toggle('complete', i < step)
        item.querySelector('span')!.textContent = i < step ? '✓' : String(i + 1)
        if (i === step) item.setAttribute('aria-current', 'step')
        else item.removeAttribute('aria-current')
      })
    }
    const feedback = message || setups.side.hint || (phase === 'verify'
      ? (detector.down ? 'Lift' : detector.armed ? 'Touch' : 'Open your hand') + ' · ' + taps + '/3 complete'
      : 'Hold steady')
    if (cue.textContent !== feedback) cue.textContent = feedback
    cue.classList.toggle('waiting', !!message)
  }

  function openGuide() {
    if (setups.side.phase === 'done' || guide.open) return
    cancel.textContent = previous ? 'Restore previous calibration' : 'Use Space'
    updateGuide('Show your hand')
    guide.showModal()
    if (camera.moveBefore) camera.moveBefore(feed, cue)
    else camera.prepend(feed)
  }

  return {
    openGuide,
    closeGuide,
    setSide(active: boolean, ready: boolean) {
      button.setAttribute('aria-pressed', String(active))
      label.hidden = !active
      restore.hidden = !active || !previous
      if (active && ready) openGuide()
      else closeGuide()
    },
    get method() {
      return methods[select.selectedIndex]
    },
    point(tip: Sample, hand: Point[], aspect: number) {
      return setups.side.aim.point(this.method, tip, hand, aspect)
    },
    hide() {
      overlay.hidden = true
      setups.side.interrupt()
      if (guide.open) updateGuide('Show your hand')
    },
    restart(mode: 'side' | 'pinch') {
      if (mode === 'side') {
        if (setups.side.phase === 'done') previous = setups.side
        setups.side = sideSetup()
      } else setups.pinch = new PinchSetup()
    },
    prompt(mode: 'side' | 'pinch') {
      if (mode === 'side') return 'Touch the side of your index finger to draw. Lift your thumb to move.'
      switch (setups.pinch?.phase) {
        case 'open':
          return 'Use your writing posture. Point at one spot with your thumb open.'
        case 'touch':
          return 'Touch your thumb to your index fingertip and hold.'
        case 'release':
          return 'Move your thumb away to finish calibration.'
        case 'retry':
          return 'Poses too similar. Choose Calibrate and open wider.'
        default:
          return 'Touch fingertips to draw. Separate to move.'
      }
    },
    frame(mode: 'side' | 'pinch', hand: Point[], aspect: number, sample: Sample, profile: Profile) {
      overlay.hidden = false
      const x = (i: number) => (1 - hand[i].x) * 100 + '%'
      const y = (i: number) => hand[i].y * 100 + '%'
      dot.setAttribute('cx', x(4))
      dot.setAttribute('cy', y(4))
      line.style.display = mode === 'side' ? '' : 'none'
      line.setAttribute('x1', x(6))
      line.setAttribute('y1', y(6))
      line.setAttribute('x2', x(7))
      line.setAttribute('y2', y(7))

      const setup = setups[mode]
      if (!setup) return profile
      if (setup.phase !== 'done') {
        if (setup instanceof SideSetup) {
          setup.next(sample, cameraPoint(hand[5], aspect))
          updateGuide(sample.palm < 18 ? 'Move closer' : undefined)
          return setup.status
        }
        setup.next(sample)
        const prompt = document.getElementById('prompt')!
        const text = this.prompt(mode)
        if (prompt.textContent !== text) prompt.textContent = text
        if (setup.phase === 'retry') return 'Try again'
        if (sample.palm < 18) return 'Move closer'
        return 'Setup · ' + Math.round(setup.progress * 100) + '%'
      }
      // Calibration may change the switch thresholds, never the cursor's noise radius.
      return { ...setup.profile, tremor: profile.tremor }
    },
  }
}
