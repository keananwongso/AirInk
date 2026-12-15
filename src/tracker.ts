import { HandLandmarker } from '@mediapipe/tasks-vision'
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_module_internal.js?url'
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url'

async function init() {
  const tracker = await HandLandmarker.createFromOptions(
    { wasmLoaderPath, wasmBinaryPath },
    {
      baseOptions: { modelAssetPath: '/hand_landmarker.task' },
      runningMode: 'VIDEO',
      numHands: 1,
      minHandDetectionConfidence: 0.6,
      minTrackingConfidence: 0.6,
    },
  )
  self.onmessage = ({ data }: { data: { image: ImageBitmap; t: number } }) => {
    try {
      const result = tracker.detectForVideo(data.image, data.t)
      self.postMessage({ hand: result.landmarks[0], t: data.t })
    } catch {
      self.postMessage({ error: true })
    } finally {
      data.image.close()
    }
  }
  self.postMessage({ ready: true })
}
init().catch((error) => {
  console.error(error)
  self.postMessage({ error: true })
})
