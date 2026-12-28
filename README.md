# Naruto Jutsu

Make a hand seal at your webcam and cast the jutsu. Clones of you step out of
the smoke, you breathe fire, or you vanish from your room and land somewhere
else. It runs in the browser, and the video never leaves your device.

## Run it

1. On GitHub, choose **Code → Download ZIP**, then unzip it.
2. Double-click `index.html` to open it in Chrome or Edge.
3. Press **Start camera** and allow the camera.

The first start downloads the hand tracker, about 18 MB. Your browser keeps a
copy for next time.

**To get a link you can share,** turn on GitHub Pages: **Settings → Pages →
Deploy from a branch**, then pick the branch and `/ (root)`. Browsers only allow
the camera on `https` pages, on `localhost`, and on pages opened from your own
computer.

## The jutsu

Hold a seal until the ring around your hands is full.

| Jutsu | Seal | What happens |
|---|---|---|
| **Shadow clone** 影分身の術 | Cross two fingers of each hand | Six clones of you appear and copy your moves a moment later |
| **Great fireball** 豪火球の術 | Clasp both hands, index fingers up | You breathe fire for as long as you hold the seal, up to seven seconds |
| **Flying thunder god** 飛雷神の術 | Raise two fingers of one hand | You vanish, your empty room stays behind, and you land in the next place |
| **Rasengan** 螺旋丸 | Open your right palm | It spins in your hand, and grows if you hold it |
| **Chidori** 千鳥 | Open your left palm | Lightning follows your hand |

You can also click a jutsu, or use the keyboard:

| Key | Action |
|---|---|
| `1` to `5` | Cast a jutsu |
| `0` | Teleport home |
| `T` | Open the seal trainer |
| `H` | Hide the panels, so only the picture is left |
| `M` | Sound on or off |
| `Esc` | Back |

## Teleporting

Each teleport takes you to the next place: the village rooftops, a bamboo grove,
a valley of waterfalls, a snowy shrine, and then home. Click a door under the
picture to go straight to one. Every jutsu works there too.

**Step out of view for a second after you start.** The app then sees what is
behind you, so your room is truly empty when you vanish, and your clones get
cleaner outlines. If you skip this, it guesses the part it has not seen.

## Train your own seals

The five seals above work without training. To add any of the twelve zodiac
seals:

1. Press **Train seals** and pick one.
2. Press **Record**, make the seal while it counts down, and hold it.
3. Choose what it casts.

Record a seal again from another angle to make it surer. Your seals are saved in
this browser. **Save to a file** makes a copy that you can open on another
computer. Seals you trained with the first version of this app are carried over.

## If something is off

- **A seal is not recognised.** Face the camera, hold your hands in front of your
  chest, and keep both of them visible. The tracker sometimes loses a hand when
  two overlap.
- **Boar does not train.** The hand tracker usually cannot see two fists pressed
  together. Use another seal.
- **It is slow.** Check that graphics acceleration is on in your browser's
  settings. The app also lowers its picture size by itself when it falls behind.
- **Too much flashing.** Teleports flash and Chidori flickers. Turn on "reduce
  motion" in your system settings to tone them down.

## Files

| File | What it does |
|---|---|
| `index.html`, `css/` | The page. The fonts are included |
| `js/app.js` | Camera, main loop, panels and trainer |
| `js/vision.js` | Loads and runs the hand and person models |
| `js/seals.js` | Turns hand positions into seals, built in and trained |
| `js/cutout.js` | Cuts you out of the picture and remembers the empty room |
| `js/effects.js` | Clones, fire, teleport, Rasengan and Chidori |
| `js/places.js` | The four places you can teleport to |
| `js/sound.js` | All sounds, made in the browser with Web Audio |
| `js/seal-art.js` | The drawings of the hand seals |
| `assets/` | The Rasengan and Chidori footage |

There is no build step. Edit a file and reload the page.

## Credits

- Hand and person tracking: [MediaPipe Tasks Vision](https://www.npmjs.com/package/@mediapipe/tasks-vision),
  Apache 2.0. It stays on version 0.10.21 because newer releases send usage
  statistics to Google.
- Fonts: Dela Gothic One and M PLUS 1p, SIL Open Font License (`css/OFL.txt`).
