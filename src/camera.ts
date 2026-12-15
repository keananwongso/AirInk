import type { Point } from './motion.ts'

export type Landmark = Point & { z: number }

// Each call owns one stream and one tracker. Cancelling during the permission
// prompt also closes a stream that arrives after the user has left.
export function startCamera(
  video: HTMLVideoElement,
  callbacks: {
    loading: () => void
    ready: () => void
    track: (hand: Landmark[] | undefined, t: number) => void
    error: (message: string) => void
  },
) {
  let stopped = false
  let worker: Worker | undefined
  let stream: MediaStream | undefined
  let raf = 0

  function stop() {
    if (stopped) return
    stopped = true
    cancelAnimationFrame(raf)
    worker?.terminate()
    stream?.getTracks().forEach((track) => track.stop())
    video.srcObject = null
  }
  function fail(message: string) {
    if (stopped) return
    stop()
    callbacks.error(message)
  }
  async function start() {
    try {
      const feed = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      })
      if (stopped) {
        feed.getTracks().forEach((t) => t.stop())
        return
      }
      stream = feed
      feed.getVideoTracks()[0].onended = () => fail('Camera disconnected')
      video.srcObject = feed
      await video.play()
      if (stopped) return
      callbacks.loading()
      const tracker = (worker = new Worker(new URL('./tracker.ts', import.meta.url), {
        type: 'module',
      }))
      const failed = () =>
        fail('Tracking failed. Try the latest Chrome with hardware acceleration.')
      tracker.onerror = failed
      let last = -1
      // Only one frame in flight. Never build up a queue of old gestures.
      async function capture() {
        if (stopped) return
        const frame = video.getVideoPlaybackQuality?.().totalVideoFrames || video.currentTime
        if (video.readyState < 2 || frame === last) {
          raf = requestAnimationFrame(capture)
          return
        }
        last = frame
        try {
          const t = performance.now()
          const image = await createImageBitmap(video)
          if (stopped) return image.close()
          tracker.postMessage({ image, t }, [image])
        } catch {
          failed()
        }
      }
      tracker.onmessage = ({ data }) => {
        if (stopped) return
        if (data.error) return failed()
        if (data.ready) callbacks.ready()
        else callbacks.track(data.hand, data.t)
        if (!stopped) raf = requestAnimationFrame(capture)
      }
    } catch (e) {
      fail(
        e instanceof DOMException && e.name === 'NotAllowedError'
          ? 'Allow camera access in browser settings to use Air draw.'
          : 'Could not open the camera. Check your device and try again.',
      )
    }
  }
  queueMicrotask(() => {
    if (!stopped) void start()
  })
  return stop
}
