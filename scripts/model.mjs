import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const file = new URL('../public/hand_landmarker.task', import.meta.url)
const url =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'
const sha256 = 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1'
const digest = (data) => createHash('sha256').update(data).digest('hex')

if (existsSync(file)) {
  if (digest(readFileSync(file)) !== sha256)
    throw Error('Unexpected hand model. Move public/hand_landmarker.task aside and rerun this command.')
} else {
  console.log('Downloading the MediaPipe hand model…')
  const response = await fetch(url, { signal: AbortSignal.timeout(60000) })
  if (!response.ok) throw Error('MediaPipe model download failed with HTTP ' + response.status)
  const data = new Uint8Array(await response.arrayBuffer())
  if (digest(data) !== sha256) throw Error('Downloaded hand model failed SHA-256 verification.')
  writeFileSync(file, data, { flag: 'wx' })
}
