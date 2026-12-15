# Airink

[Try the one-minute study](https://airink.keananwongso.com/) · [Open the whiteboard](https://airink.keananwongso.com/whiteboard)

Paste a screenshot and draw over it with your webcam, mouse or touch screen. Airink tracks your index finger and shows a cyan dot where the next stroke will start.

## Try it

1. Paste or drop an image onto the board. Choose the pen and turn on **Air draw**.
2. Rest your elbow. Press **C** to recenter or **Option/Alt + click** to place the dot.
3. Hold **Space** while drawing. Release it to reposition. For handwriting, try **Settings → Write in place** to advance after each letter. Hold Shift as you release Space to add another stroke to the same letter.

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

### Compare pinch gestures locally

With `npm run dev` running, open `/whiteboard.html?pinch=side` on the local server and choose **Air draw**. Keep pointing at one spot while you touch and lift your thumb, then verify three taps. **Tip** uses fingertip contact. **Side** uses the side of the index finger.

Under **Side aim**, compare **Fingertip** (index tip), **Stabilized** (a blend of the tip and two index joints) and **Compensated** (subtracts the fingertip shift measured during calibration). Switch between them without recalibrating. Try two separate lines and the same word at the same camera angle. The comparison controls are development-only, and Side calibration lasts until you reload the page.

## Motion Lab

MediaPipe estimates hand landmarks in the browser. Auto uses rules to decide when to leave ink. Choose **Air draw → Auto → Test Auto in Motion Lab** and hold Space during intended strokes to compare your timing with Auto. Export JSON before closing or retrying.

Replay one or more Motion Lab files locally to compare the recorded predictions with the current rules.

```sh
node scripts/replay.mjs ~/Downloads/airink-auto-*.json
```

The app processes video on your device and stores boards in your browser. **Air draw → Settings → Save motion locally** is optional. It keeps up to 40 local clips with hand landmarks, cursor paths and pen decisions. Treat exports as private and keep them outside `public/`.

## One-minute study

The [study](https://airink.keananwongso.com/) starts with a local calibration. Point with the index extended, touch the thumb to the side of the index near the last crease, then demonstrate a small lift. Verify three touch-and-lift cycles without ink. Retry or skip to use default thresholds. Move the blue dot to the moon with fingers apart. Keep them apart to point, pinch to draw and release to lift. Visitors point and draw on matched star routes, write 12, then point at + before circling 6. Three extra tasks use Space alone. Review opens with the camera off. Visitors can exclude paths or discard everything. Video, audio, calibration samples and unfinished attempts are excluded. Changing the selection clears consent.

The browser only sends motion after an explicit agreement and a separate share action. The private Vercel Blob store is connected to production only. The Vercel project owner can inspect JSON under **Storage → airink-study → sessions**. There is no public read route. Vite and static deployments only run the exercises. They cannot accept submissions. To host your own study, update the privacy copy and preview URL for your project and connect a private Blob store to Vercel production. Change the version in `src/study/consent.json` when changing the terms.

Each record contains the accepted wording, version, receipt time and selected trials. There is no automatic expiry. A participant's private link carries a random secret in its fragment. The server hashes that secret to locate the record for deletion. Keep any exports out of the repo and respect deletions before running training. Deleting a record cannot reverse training already completed.

### Reading the data

- Treat each session as a group when splitting training and evaluation. No participant identifier links multiple visits.
- Check the stored consent version first. Legacy `airink-2` frames have no pinch field. Keep those records separate. `airink-3` used fingertip contact. New `airink-4` submissions use thumb contact along the middle segment of the index finger. Keep these cohorts separate. Receipt-based deletion works across versions.
- Main frames carry observed `pinch` (true for down, false for up, null for unknown). The first frame marks a segment start after open dwell. Later gaps start unknown until a tracked open state. Keep transitions even inside the normal 25 ms sampling interval. Ignore unknown states for supervision.
- The camera-only tasks have **task-level prompts**. Their `keys` value is null. A line prompt can include pauses and repositioning. Never label the entire clip as ink. No Auto output is used for labels.
- The optional round has `bonus: true` and `pinch: null` throughout. Each `keys` pair gives milliseconds and a Space-down boolean. Empty arrays mean no observed press. Check for missed key presses and releases before scoring. The review flags likely misses and leaves them unchecked by default.
- `cue`, `route`, `reverse` and `order` identify the prompt and target layout in `src/study/protocol.ts`. Each frame contains elapsed milliseconds, a gap marker, the displayed cursor on a 1000 × 500 surface and 21 MediaPipe xyz triples. Coordinates use the Motion Lab convention with mirrored x and y relative to the first index tip, scaled to 720 camera-height units. Z is wrist-relative. Split trajectories at gaps and never interpolate across them.

### Evaluating intent

Pinch is a noisy proxy for intent. Occlusion, finger motion during closure and delayed release can shift stroke boundaries. Training against pinch with thumb–index distance, the underlying landmarks (4 and 8 for tip, 4 and 6–7 for side), threshold state or a reconstruction of those inputs risks learning the detector itself. Exclude these features, the task identity and screen targets. Use the independent Space round to check transfer to unpinched writing, allowing for key timing errors.

For a future baseline, hold out entire sessions before making windows or fitting normalization. Start with logistic regression on trailing motion features such as speed, direction changes and wrist-relative displacement. Compare false ink while pointing, missed ink, and onset and lift delay on held-out sessions. Only then consider a causal 1D CNN using past and current samples with the same split and gap boundaries. No model is trained by the study.

### Quest and webcam aiming

[Meta’s XrHandsFB sample](https://github.com/meta-quest/Meta-OpenXR-SDK/blob/main/Samples/XrSamples/XrHandsFB/Src/main.cpp) uses a hand aim pose for a ray and detects the index pinch edge separately. The [OpenXR aim extension](https://github.com/KhronosGroup/OpenXR-Docs/blob/main/specification/sources/chapters/extensions/fb/fb_hand_tracking_aim.adoc) exposes system-computed aim, status flags and per-finger pinch strength. Neither source specifies the internal stabilization filter.

A single RGB webcam lacks that headset aim pose. Airink estimates relative 2D motion and uses palm-normalized finger separation with separate close and release thresholds. The [One Euro filter](https://gery.casiez.net/1euro/) reduces slow jitter and raises the cutoff during fast strokes to limit lag. More smoothing can round corners or delay the start of a mark. Finger closure itself can shift the tip even when the wrist is steady. Airink waits for two closed frames and starts ink at the current dot, so the approach stays uninked. Residual shifts can still move the start. A future test could compare a short pre-pinch aim hold against wrist-compensated onset, measuring both target error and lost initial stroke length.
