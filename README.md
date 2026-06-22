# NARUTO JUTSU — Trainable 12 Hand Seals

Real-time **hand-seal recognition** in the browser. It uses
[MediaPipe Hands](https://developers.google.com/mediapipe) to extract hand
landmarks and a **TensorFlow.js KNN classifier** you train yourself, so it can
learn all **12 Naruto zodiac seals** (Rat, Ox, Tiger, Hare, Dragon, Snake,
Horse, Ram, Monkey, Bird, Dog, Boar). Recognized seals trigger animated jutsu
effects.

Everything runs client-side in a single `index.html` — no build step, no Python.

## Why landmark-based (not Teachable Machine)?

The classifier is trained on **hand landmark coordinates**, not raw pixels.
That makes it invariant to background, lighting, clothing, and where you stand —
unlike an image model (e.g. Teachable Machine), which learns the whole picture
and overfits to your room. Landmark vectors are also tiny and fast.

> ⚠️ **Caveat:** many seals are two-handed and interlocked (Tiger, Ram, Snake,
> Dragon…). MediaPipe can struggle to track overlapping hands, so those seals
> need more training samples and may be less reliable than open one-hand poses.

## Run it

The camera requires `https://` or `localhost`:

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

## Train your seals

1. In the **Seal Trainer** panel (top-right), click a seal to select it.
2. **Hold Capture** (button or `Space`) while making that seal in front of the
   camera. Grab **40–80 samples** each, varying angle and distance. The count
   updates live.
3. Repeat for every seal you want.
4. Click **Recognize** (or press `R`). The detected seal and a confidence bar
   show in the top-left; a stable, confident match fires its effect.

**Persistence:** `Save`/`Load` keep your dataset in this browser's
localStorage; `Export`/`Import` move it as a JSON file (great for backing up or
sharing a trained set).

| Key | Action |
|-----|--------|
| `Space` | Toggle Capture |
| `R` | Toggle Recognize |
| `H` | Show/hide panel |

## Effects

Each recognized seal maps to an effect (`EFFECT` map in `index.html` — easy to
edit):

- **Tiger / Dragon / Snake → Fire Style:** flame + spark particles.
- **Ram / Bird → Shadow Clone:** ghost skeleton clones, smoke puff, and the
  `assets/naruto.mp4` overlay.
- **Everything else → Chakra burst:** a coloured spark ring (hue per seal).

## How it works

- `normalizeHand()` translates landmarks to the wrist and scales by hand size →
  position/scale-invariant features (21 × xyz = 63 per hand).
- `featureVector()` packs both hands by handedness + presence flags → 128 dims.
- A **KNN classifier** (`@tensorflow-models/knn-classifier`) stores your samples
  and predicts via nearest neighbours; predictions are smoothed over recent
  frames before firing an effect.
- A `requestAnimationFrame` canvas particle system renders effects independently
  of the detection rate, so animations stay smooth.

## Files

- `index.html` — entire app: detection, training, effects.
- `assets/naruto.mp4` — overlay used by the Shadow Clone effect.
- `assets/sasuke.mp4` — spare asset (unused by default; map it in `EFFECT` if you like).
