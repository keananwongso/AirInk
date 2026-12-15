# Airink

[Open the whiteboard](https://airink-board.keananwongso.workers.dev)

Paste a screenshot and draw over it with your webcam, mouse or touch screen. Airink tracks your index finger and shows a cyan dot where the next stroke will start.

## Try it

1. Paste or drop an image onto the board. Choose the pen and turn on **Air draw**.
2. Rest your elbow. Press **C** to recenter or **Option/Alt + click** to place the dot.
3. Hold **Space** while drawing. Release it to reposition. For handwriting, try **Write in place** to advance after each letter. Hold Shift as you release Space to add another stroke to the same letter.

**Pinch** uses your thumb and index finger. **Auto** estimates drawing intent from finger and wrist motion. In Auto, pause until the cursor turns green, draw, then pause briefly to lift. Auto is experimental and can miss strokes or connect separate marks.

## Run locally

Use Node.js 24 or newer and npm.

```sh
npm ci
npm run dev
```

Open the localhost URL printed by Vite. Camera access requires localhost or HTTPS. The first development run or build downloads the [MediaPipe Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker) model from Google and verifies its SHA-256 checksum. Airink serves the model from the same origin as the app.

```sh
npm test
npm run build
```

The static site is in `dist/`. For an optional Cloudflare Workers deployment, copy `wrangler.example.jsonc` to `wrangler.jsonc`, set your own Worker name and account ID, check `npx wrangler whoami`, then run `npm run deploy`. Keep your local config out of Git.

## Motion Lab

MediaPipe estimates hand landmarks in the browser. Auto uses rules to decide when to leave ink. Choose **Air draw → Auto → Test Auto in Motion Lab** and hold Space during intended strokes to compare your timing with Auto. Export JSON before closing or retrying.

Replay one or more Motion Lab files locally to compare the recorded predictions with the current rules.

```sh
node scripts/replay.mjs ~/Downloads/airink-auto-*.json
```

The app processes video on your device and stores boards in your browser. **Save motion** is optional. It keeps up to 40 local clips with hand landmarks, cursor paths and pen decisions. Treat exports as private and keep them outside `public/`.
