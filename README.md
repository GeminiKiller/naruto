# NARUTO JUTSU — Hand-Seal Gesture Detection

Real-time **hand-seal recognition** in the browser using [MediaPipe Hands](https://developers.google.com/mediapipe).
Form Naruto-style finger seals in front of your webcam and the matching jutsu
triggers an animated effect.

## How to use

Open `index.html` in a browser (Chrome recommended) and allow camera access.
Hold a seal for a moment to charge it — the meter at the bottom fills, then the
jutsu fires.

> It's a webpage that uses your camera, so it must be served over `https://` or
> `http://localhost`. The quickest local way:
> ```bash
> python3 -m http.server 8000
> # then open http://localhost:8000
> ```

## Jutsu / Gestures

| Seal | How to form it | Effect |
|------|----------------|--------|
| **Clone Seal** | Both hands, index + middle fingers up (✌ + ✌), hands close together | **Shadow Clone Jutsu** — shimmering ghost copies of your hand skeleton + a smoke puff |
| **Tiger Seal** | Both hands together, only index fingers up (☝ ☝) | **Fire Style** — animated flame + spark particles erupt between your fingertips |
| **Open Palm** | One open hand | **Summoning** — a Naruto / Sasuke chakra video appears at your hand |

The blue skeleton overlay shows the live hand tracking so you know detection is
working.

## How it works

- **MediaPipe Hands** returns 21 landmarks per hand each frame.
- `fingerStates()` decides which fingers are extended (tip farther from the
  wrist than the PIP joint).
- `classify()` maps the finger pattern to a seal; `detectJutsu()` combines both
  hands (and their proximity) into a jutsu.
- Effects are drawn with a `requestAnimationFrame` particle system on a canvas,
  independent of the detection frame rate, so animations stay smooth.

## Files

- `index.html` — the entire app (detection + effects, no build step).
- `assets/naruto.mp4`, `assets/sasuke.mp4` — summon clips for the Open Palm gesture.
