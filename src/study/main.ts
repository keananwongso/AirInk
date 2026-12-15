import { animateInk } from './art.ts'
import { runSession } from './session.ts'
import { warning, type Trial } from './protocol.ts'
import consent from './consent.json'

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const dialog = document.querySelector('dialog')!
const agree = el<HTMLInputElement>('agree')
const send = el<HTMLButtonElement>('send')
const link = el<HTMLInputElement>('link')
let results: Trial[] = []
const selected = new Set<Trial>()
let receipt = ''

function show(id: string) {
  for (const page of document.querySelectorAll<HTMLElement>('.page')) page.hidden = page.id !== id
  document.querySelector('nav')!.hidden = id === 'live'
  el('exit').hidden = id !== 'live'
  const heading = el(id).querySelector('h1')!
  heading.tabIndex = -1
  heading.focus({ preventScroll: true })
  window.scrollTo(0, 0)
}
function info(title: string, text: string[]) {
  el('modal-title').textContent = title
  el('info').replaceChildren(
    ...text.map((line) => {
      const p = document.createElement('p')
      p.textContent = line
      return p
    }),
  )
  dialog.showModal()
}
el('how').onclick = () =>
  info('How it works', [
    'Sit in front of a webcam and move one index finger. A blue dot follows your fingertip. Practice is just for you.',
    'In six short tasks, you’ll point, draw lines and write numbers. You’ll see the same dot each time. No keys or pinching required.',
    'Review your paths afterwards. If you have a keyboard, you can add three tasks using Space to mark exactly when you meant to draw.',
  ])
el('privacy').onclick = el('details').onclick = () =>
  info('Your data', [
    'Keanan Wongso runs this experiment to train and test Airink’s model for telling drawing from pointing.',
    'Your browser tracks 21 points on your hand. Camera images stay on your device. The microphone stays off.',
    'Only if you agree and share, Airink receives the selected tasks, relative hand coordinates, cursor paths and timing, including Space presses in the optional round. Movement patterns can be distinctive.',
    'Keanan stores these records privately on Vercel in the US. No name or email is requested. Vercel may process standard request information such as your IP address.',
    'There is no scheduled expiry. Keep your deletion link to remove your record. Deletion can’t reverse training already completed.',
  ])
el('close').onclick = () => dialog.close()
el('agreement').textContent = consent.agreement
el('start').onclick = () => show('setup')
el('back').onclick = () => show('intro')
el('enable').onclick = () => begin(false)
el('extra').onclick = () =>
  message(
    'Optional · about 30 seconds',
    'Mark your strokes.',
    'Use your other hand to hold Space only when you mean to draw. Release it while pointing or moving between strokes. This gives us a timing reference.',
    [
      ['Start Space round', () => begin(true)],
      ['Back to review', review],
    ],
  )

type Choice = [string, () => void]
function message(tag: string, title: string, body: string, choices: Choice[]) {
  el('tag').textContent = tag
  el('title').textContent = title
  el('body').textContent = body
  el('feedback').textContent = ''
  el('receipt').hidden = true
  el('choices').replaceChildren(
    ...choices.map(([label, action], index) => {
      const b = document.createElement('button')
      b.textContent = label
      b.className = index === 0 ? 'primary' : 'secondary'
      b.onclick = action
      return b
    }),
  )
  show('message')
}
const home: Choice = ['Back to start', () => location.replace('/study/')]
const board: Choice = ['Try the whiteboard ↗', () => location.assign('/')]
function begin(bonus: boolean) {
  show('live')
  runSession(bonus, (trials, error) => {
    for (const trial of trials) {
      if (!warning(trial)) selected.add(trial)
      results.push(trial)
    }
    if (error) {
      const choices: Choice[] = results.length
        ? [
            ['Review finished tasks', review],
            ['Discard all', discard],
          ]
        : [['Try again', () => begin(bonus)], home]
      message('Camera off', 'Let’s pause here.', error, choices)
    } else if (!results.length) {
      message('Camera off', 'No tasks completed.', 'Nothing was shared.', [home, board])
    } else review()
  })
}

const names = { point: 'Point', line: 'Line', digits: 'Write 12', sum: 'Find the mistake' }
function pathPreview(trial: Trial, i: number) {
  const item = document.createElement('div')
  item.className = 'path'
  const name = names[trial.cue] + (trial.bonus ? ' · Space' : '')
  item.innerHTML = `<button aria-label="Replay path ${i + 1}">
    <svg viewBox="0 0 1000 500" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="13">
    <path stroke="${['#315cff', '#e44030', '#191917'][i % 3]}"/></svg></button>
    <label><input type="checkbox" aria-label="Include task ${i + 1}, ${name}"/>${name}</label><small>${trial.order + 1}</small>`
  const issue = warning(trial)
  if (issue) {
    const note = document.createElement('span')
    note.className = 'issue'
    note.textContent = issue
    item.append(note)
  }
  const path = item.querySelector('path')!
  path.setAttribute(
    'd',
    trial.frames
      .map(({ x, y, gap }) => (gap ? 'M' + x + ' ' + y + 'l0.01 0' : 'L' + x + ' ' + y))
      .join(' '),
  )
  function replay() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const length = path.getTotalLength() + 10
    path.style.strokeDasharray = String(length)
    path.getAnimations().forEach((a) => a.cancel())
    path.animate([{ strokeDashoffset: length }, { strokeDashoffset: 0 }], {
      duration: 1200,
      easing: 'ease-out',
    })
  }
  item.querySelector('button')!.onclick = replay
  const box = item.querySelector('input')!
  box.checked = selected.has(trial)
  box.onchange = () => {
    if (box.checked) selected.add(trial)
    else selected.delete(trial)
    agree.checked = false
    update()
  }
  return item
}
function review() {
  el('paths').replaceChildren(...results.map(pathPreview))
  el('review-note').textContent =
    'Paths include pointing and drawing. ' +
    (results.some(warning)
      ? 'We left possible misses unchecked. Choose the paths you want to share.'
      : 'Uncheck any you’d like to leave out. Tap a path to replay it.')
  el('extra').hidden = results.some((r) => r.bonus)
  agree.checked = false
  update()
  show('review')
}
function update() {
  send.disabled = !selected.size || !agree.checked
  agree.disabled = !selected.size
  send.textContent = 'Share ' + selected.size + (selected.size === 1 ? ' path' : ' paths')
}
agree.onchange = update
function clear() {
  results = []
  selected.clear()
  el('paths').replaceChildren()
  agree.checked = false
}
function discard() {
  clear()
  message('Camera off', 'Session discarded.', 'Nothing was shared. Thanks for trying Airink.', [
    board,
    home,
  ])
}
el('discard').onclick = discard

// The secret stays in the URL fragment and the request body, never a query or storage path.
function showReceipt() {
  link.value = location.origin + '/study/#delete=' + receipt
  el('receipt').hidden = false
  el('copy').textContent = 'Copy'
}
el('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(link.value)
    el('copy').textContent = 'Copied'
  } catch {
    link.select()
    el('feedback').textContent = 'Copy the selected link to save it.'
  }
}
async function request(method: 'POST' | 'DELETE', data = {}) {
  const response = await fetch('/api/study', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ receipt, ...data }),
    credentials: 'omit',
    signal: AbortSignal.timeout(30000),
  })
  if (response.status !== 204) throw new Error('Unconfirmed')
}
function confirmDelete() {
  message(
    'Private link',
    'Delete this session?',
    'This permanently removes the saved motion data. It can’t undo any training already completed.',
    [
      ['Delete my data', remove],
      ['Cancel', home[1]],
    ],
  )
}
async function remove() {
  message('Private link', 'Deleting…', 'Please keep this tab open.', [])
  try {
    await request('DELETE')
    clear()
    history.replaceState(null, '', '/study/')
    link.value = receipt = ''
    message(
      'Private link',
      'Data removed.',
      'This session is no longer in Airink’s study storage.',
      [home],
    )
  } catch {
    message(
      'Private link',
      'Couldn’t confirm deletion.',
      'Keep the link and try again when you’re connected.',
      [['Try again', remove]],
    )
    showReceipt()
  }
}
async function share() {
  if (!agree.checked || !selected.size || send.disabled) return
  send.disabled = true
  receipt ||= Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
  const trials = results.filter((trial) => selected.has(trial))
  message('Camera off', 'Sharing your paths…', 'Please keep this tab open.', [])
  showReceipt()
  try {
    await request('POST', { consent: true, version: consent.version, trials })
    clear()
    message(
      'Shared privately',
      'Thank you.',
      'Your movements will help us study when people mean to draw. Anyone with your link can delete the record.',
      [board, ['Delete my data', confirmDelete]],
    )
  } catch {
    send.disabled = false
    message(
      'Camera off',
      'Couldn’t confirm sharing.',
      'Retry with the same paths or use this link to delete any copy that reached Airink.',
      [
        ['Retry sharing', share],
        ['Delete my data', confirmDelete],
      ],
    )
  }
  showReceipt()
}
send.onclick = share
if (location.hash.startsWith('#delete=')) {
  receipt = location.hash.slice(8)
  if (/^[a-f0-9]{64}$/.test(receipt)) confirmDelete()
  else
    message('Private link', 'Incomplete link.', 'Open the full deletion link from your session.', [
      home,
    ])
} else animateInk(el('art'))
