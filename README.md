# Airink

[Try the one-minute study](https://airink.keananwongso.com/) · [Open the whiteboard](https://airink.keananwongso.com/whiteboard)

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

Open the localhost URL printed by Vite for the study or append `/whiteboard` for the board. Camera access requires localhost or HTTPS. The first development run or build downloads the [MediaPipe Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker) model from Google and verifies its SHA-256 checksum. Airink serves the model from the same origin as the app.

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

## One-minute study

Send participants [the study link](https://airink.keananwongso.com/). Each visitor practices with a fingertip dot, points and draws over the same two routes, writes 12 and corrects an equation. Three extra tasks with Space are optional. Review opens with the camera off. Visitors can exclude paths or discard everything. Practice and unfinished attempts are excluded. Changing the selection clears consent.

The browser only sends motion after an explicit agreement and a separate share action. The private Vercel Blob store is connected to production only. The Vercel project owner can inspect JSON under **Storage → airink-study → sessions**. There is no public read route. Vite and static deployments only run the exercises. They cannot accept submissions. To host your own study, update the privacy copy and preview URL for your project and connect a private Blob store to Vercel production. Change the version in `src/study/consent.json` when changing the terms.

Each record contains the accepted wording, version, receipt time and selected trials. There is no automatic expiry. A participant's private link carries a random secret in its fragment. The server hashes that secret to locate the record for deletion. Keep any exports out of the repo and respect deletions before running training. Deleting a record cannot reverse training already completed.

### Reading the data

- Treat each session as a group when splitting training and evaluation. No participant identifier links multiple visits.
- The camera-only tasks have **task-level prompts**. Their `keys` value is null. A line prompt can include pauses and repositioning. Never label the entire clip as ink. No Auto output is used for labels.
- The optional round has `bonus: true`. Each `keys` pair gives milliseconds and a Space-down boolean. Empty arrays mean no observed press. Check for missed key presses and releases before scoring. The review flags likely misses and leaves them unchecked by default.
- `cue`, `route`, `reverse` and `order` identify the prompt and target layout in `src/study/protocol.ts`. Each frame contains elapsed milliseconds, a gap marker, the displayed cursor on a 1000 × 500 surface and 21 MediaPipe xyz triples. Coordinates use the Motion Lab convention with mirrored x and y relative to the first index tip, scaled to 720 camera-height units. Z is wrist-relative. Split trajectories at gaps and never interpolate across them.
